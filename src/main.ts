import * as THREE from 'three';
import './styles.css';
import { AIRacerManager } from './ai/AIRacer';
import { TrafficManager } from './ai/TrafficManager';
import { SoundEngine } from './audio/SoundEngine';
import { ChaseCamera } from './camera/ChaseCamera';
import { formatLapTime, RaceManager, type GameMode } from './game/RaceManager';
import { SpeedCameraSystem } from './game/SpeedCameraSystem';
import { InputManager } from './input/InputManager';
import type { BadeMapData, TrackId } from './map/types';
import {
  generateRoomCode,
  MultiplayerManager,
  type CollisionMode,
  type PeerProfile,
  type PeerStatePacket,
} from './net/MultiplayerManager';
import { RemoteVehicle } from './net/RemoteVehicle';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { Minimap, type MinimapEntity } from './ui/Minimap';
import {
  downloadSouvenirCardPng,
  type SouvenirCardPayload,
} from './ui/ShareCardGenerator';
import { VehicleController, type VehicleTelemetry } from './vehicle/VehicleController';
import { sanitizeLicensePlate } from './vehicle/LicensePlateTexture';
import { buildVehicleModel, type BuiltVehicleModel } from './vehicle/VehicleModelBuilder';
import {
  getVehicleSpecById,
  PAINT_PRESETS,
  VEHICLE_SPECS,
} from './vehicle/VehicleSpecs';
import { buildBadeBuildings } from './world/BuildingBuilder';
import {
  EnvironmentManager,
  type QualityPreset,
  type WeatherMode,
} from './world/EnvironmentManager';
import { buildBadeLandmarks } from './world/LandmarksBuilder';
import { PostProcessingPipeline } from './world/PostProcessing';
import { buildBadeRoadsAndTerrain } from './world/RoadBuilder';
import { buildTaiwanStreetProps } from './world/StreetPropsBuilder';
import { ParticleSystem } from './vfx/ParticleSystem';

const QUICK_CHAT_MESSAGES = [
  '借過！八德飆起來！',
  '八德埤塘集合車聚！',
  '前方測速照相小心！',
  '這台車烤漆超帥！',
];

class FormosaGpApp {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private env: EnvironmentManager;
  private postProcessing: PostProcessingPipeline;
  private physics = new PhysicsWorld();
  private chaseCam: ChaseCamera;
  private input: InputManager;
  private sound = new SoundEngine();
  private race = new RaceManager();
  private speedCams = new SpeedCameraSystem();
  private aiManager = new AIRacerManager();
  private trafficManager = new TrafficManager();
  private particles = new ParticleSystem();
  private minimap: Minimap;
  private mp: MultiplayerManager;

  // World groups
  private worldGroup = new THREE.Group();
  private garageGroup = new THREE.Group();
  private remoteGroup = new THREE.Group();
  private garageModel: BuiltVehicleModel | null = null;
  private ghostModel: BuiltVehicleModel | null = null;
  private playerController: VehicleController | null = null;
  private remoteVehicles = new Map<string, RemoteVehicle>();

  // Weather material references
  private weatherTargets: {
    roadMaterial?: THREE.MeshStandardMaterial;
    windowMaterials?: THREE.MeshStandardMaterial[];
    signMaterials?: THREE.MeshStandardMaterial[];
    lampBulbMaterial?: THREE.MeshStandardMaterial;
    landmarkEmissives?: THREE.MeshStandardMaterial[];
  } = {};

  // Current user configuration
  private selectedTrack: TrackId = 'danan-guangfeng';
  private selectedMode: GameMode = 'race';
  private selectedWeather: WeatherMode = 'sunset';
  private selectedQuality: QualityPreset = 'high';
  private selectedVehicleId = VEHICLE_SPECS[0].id;
  private selectedPaint = VEHICLE_SPECS[0].defaultColor;
  private selectedPlate = VEHICLE_SPECS[0].defaultPlate;
  private streetLegendKit: 'taxi' | 'keitruck' = 'taxi';
  private driftTune = 0.45;
  private trafficEnabled = true;
  private nickname = '八德車手';
  private collisionMode: CollisionMode = 'ghost';

  private currentMap: BadeMapData | null = null;
  private mapCache = new Map<TrackId, BadeMapData>();
  private inMenu = true;
  private lastTelemetry: VehicleTelemetry | null = null;
  private lastTime = performance.now();
  private fpsFrames = 0;
  private fpsAcc = 0;
  private currentFps = 60;

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / window.innerHeight,
      0.4,
      3600
    );

    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '') : '';
    if (/swiftshader|llvmpipe|software/i.test(gpuName)) {
      this.selectedQuality = 'low';
    }

    this.env = new EnvironmentManager(this.scene, this.renderer);
    this.env.applyQuality(this.selectedQuality);
    this.env.setSkylineVisible(false);
    this.postProcessing = new PostProcessingPipeline(this.renderer, this.scene, this.camera);
    this.postProcessing.setQuality(this.selectedQuality);
    this.chaseCam = new ChaseCamera(this.camera);

    this.scene.add(
      this.worldGroup,
      this.garageGroup,
      this.remoteGroup,
      this.aiManager.group,
      this.trafficManager.group,
      this.particles.group
    );

    this.minimap = new Minimap(
      document.getElementById('minimap-canvas') as HTMLCanvasElement
    );

    this.input = new InputManager({
      onCycleCamera: () => {
        if (this.inMenu) return;
        const m = this.chaseCam.cycleMode();
        const names = { chase: '動態追尾', hood: '引擎蓋', bumper: '低角度保險桿' };
        this.setText('hud-cam-label', `視角：${names[m]} (C)`);
      },
      onHorn: () => {
        if (this.inMenu) return;
        this.sound.init();
        this.sound.playHorn();
        this.mp.sendQuickChat('叭叭！', true);
        this.showToast('叭叭！(H)');
      },
      onQuickChat: (idx) => {
        if (this.inMenu) return;
        const msg = QUICK_CHAT_MESSAGES[idx] ?? QUICK_CHAT_MESSAGES[0];
        this.mp.sendQuickChat(msg, false);
        this.showToast(`${this.nickname}：${msg}`);
      },
      onToggleMenu: () => {
        if (!this.inMenu) this.returnToGarage();
      },
    });

    this.mp = new MultiplayerManager(
      {
        nickname: this.nickname,
        vehicleId: this.selectedVehicleId,
        paintColor: this.selectedPaint,
        plateText: this.selectedPlate,
        streetLegendKit: this.streetLegendKit,
      },
      {
        onPeersChanged: (peers) => this.syncRemotePeers(peers),
        onPeerState: (pkt) => this.handleRemoteState(pkt),
        onRoomSettings: (settings) => {
          this.selectedTrack = settings.trackId;
          this.selectedMode = settings.gameMode;
          this.selectedWeather = settings.weather;
          this.collisionMode = settings.collisionMode;
          this.syncMenuButtons();
          if (settings.startRaceAt && this.inMenu) {
            void this.startDrivingSession();
          }
        },
        onQuickChat: (chat) => {
          if (chat.horn) this.sound.playHorn();
          const rv = this.remoteVehicles.get(chat.peerId);
          rv?.showQuickChat(chat.message);
          this.showToast(`${chat.nickname}：${chat.message}`);
        },
        onStatusChanged: (status, code) => {
          this.setText('mp-status', `狀態：${status}`);
          const badge = document.getElementById('hud-mp-badge');
          if (badge) {
            badge.classList.toggle('hidden', !code);
            if (code) badge.textContent = `連線房間 ${code} · ${this.mp.getPeers().length + 1} 人`;
          }
        },
      }
    );

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.postProcessing.setSize(window.innerWidth, window.innerHeight);
    });

    this.setupUI();
    this.syncMenuButtons();
    this.setupGarageStage();
    this.exposeTestHook();

    // Auto-join room from URL query string (?room=BADE42)
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    if (urlRoom) {
      const input = document.getElementById('room-code-input') as HTMLInputElement | null;
      if (input) input.value = urlRoom.toUpperCase();
      this.mp.join(urlRoom, false);
    }

    void this.bootstrap();
  }

  private async bootstrap(): Promise<void> {
    await this.physics.init();
    await this.loadMapData(this.selectedTrack);
    this.env.applyWeather(this.selectedWeather, this.weatherTargets);
    requestAnimationFrame(this.loop);
  }

  private async loadMapData(trackId: TrackId): Promise<BadeMapData> {
    const cached = this.mapCache.get(trackId);
    if (cached) {
      this.currentMap = cached;
      return cached;
    }
    const base = import.meta.env.BASE_URL || '/';
    const url = `${base}maps/${trackId}.json`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to load map ${url}: ${res.status}`);
    }
    const data = (await res.json()) as BadeMapData;
    this.mapCache.set(trackId, data);
    this.currentMap = data;
    return data;
  }

  private setupGarageStage(): void {
    // Sleek dark reflective showroom pedestal for 3D rotating vehicle preview
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(5.8, 6.2, 0.25, 36),
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.55,
        roughness: 0.25,
      })
    );
    floor.position.y = -0.125;
    floor.receiveShadow = true;
    this.garageGroup.add(floor);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.6, 4.9, 48),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    this.garageGroup.add(ring);

    this.rebuildGarageVehicle();
  }

  private rebuildGarageVehicle(): void {
    if (this.garageModel) {
      this.garageGroup.remove(this.garageModel.root);
    }
    const spec = getVehicleSpecById(this.selectedVehicleId);
    this.garageModel = buildVehicleModel(spec, {
      paintColor: this.selectedPaint,
      plateText: this.selectedPlate,
      streetLegendKit: this.streetLegendKit,
    });
    this.garageModel.setHeadlights(true);
    this.garageGroup.add(this.garageModel.root);

    this.mp.updateLocalProfile({
      vehicleId: this.selectedVehicleId,
      paintColor: this.selectedPaint,
      plateText: this.selectedPlate,
      streetLegendKit: this.streetLegendKit,
    });
  }

  private setupUI(): void {
    // 1. Populate 9 original Taiwan-street vehicles
    const listEl = document.getElementById('vehicle-list')!;
    const renderVehicleCards = () => {
      listEl.innerHTML = '';
      for (const spec of VEHICLE_SPECS) {
        const btn = document.createElement('button');
        btn.className = `vehicle-card ${spec.id === this.selectedVehicleId ? 'active' : ''}`;
        btn.dataset.vehicleId = spec.id;
        btn.innerHTML = `
          <div>
            <strong>${spec.name}</strong>
            <small>${spec.brand} · ${spec.category}</small>
          </div>
          <span style="font-size:11px; color:#facc15; font-weight:800;">${spec.drivetrain}</span>
        `;
        btn.addEventListener('click', () => {
          this.selectedVehicleId = spec.id;
          this.selectedPaint = spec.defaultColor;
          this.selectedPlate = spec.defaultPlate;
          const plateInput = document.getElementById('plate-input') as HTMLInputElement;
          if (plateInput) plateInput.value = this.selectedPlate;
          renderVehicleCards();
          this.updateCarDetailsUI();
          this.rebuildGarageVehicle();
        });
        listEl.appendChild(btn);
      }
    };
    renderVehicleCards();
    this.updateCarDetailsUI();

    // 2. Paint color swatches
    const paintRow = document.getElementById('paint-row')!;
    for (const p of PAINT_PRESETS) {
      const dot = document.createElement('button');
      dot.className = 'paint-dot';
      dot.title = p.name;
      dot.style.background = p.hex;
      dot.addEventListener('click', () => {
        this.selectedPaint = p.hex;
        this.garageModel?.setPaintColor(p.hex);
        this.mp.updateLocalProfile({ paintColor: p.hex });
      });
      paintRow.appendChild(dot);
    }

    // 3. Street legend kit toggle (Taxi vs Kei Truck)
    document.querySelectorAll<HTMLButtonElement>('[data-kit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.streetLegendKit = btn.dataset.kit as 'taxi' | 'keitruck';
        document.querySelectorAll('[data-kit]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedPaint = this.streetLegendKit === 'keitruck' ? '#1d4ed8' : '#facc15';
        this.rebuildGarageVehicle();
      });
    });

    // 4. Custom 7-char Taiwan license plate
    const plateInput = document.getElementById('plate-input') as HTMLInputElement;
    plateInput.addEventListener('input', () => {
      this.selectedPlate = sanitizeLicensePlate(plateInput.value, 'BADE-888');
      this.garageModel?.setLicensePlate(this.selectedPlate);
      this.mp.updateLocalProfile({ plateText: this.selectedPlate });
    });

    // 5. Drift vs Grip slider
    const driftSlider = document.getElementById('drift-slider') as HTMLInputElement;
    driftSlider.addEventListener('input', () => {
      this.driftTune = Number(driftSlider.value) / 100;
    });

    // 6. Track / Mode / Weather / Quality / Collision buttons
    document.querySelectorAll<HTMLButtonElement>('[data-track]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedTrack = btn.dataset.track as TrackId;
        this.syncMenuButtons();
        void this.loadMapData(this.selectedTrack);
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedMode = btn.dataset.mode as GameMode;
        this.syncMenuButtons();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedWeather = btn.dataset.weather as WeatherMode;
        this.syncMenuButtons();
        this.env.applyWeather(this.selectedWeather, this.weatherTargets);
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedQuality = btn.dataset.quality as QualityPreset;
        this.syncMenuButtons();
        this.env.applyQuality(this.selectedQuality);
        this.postProcessing.setQuality(this.selectedQuality);
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-collision]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.collisionMode = btn.dataset.collision as CollisionMode;
        this.mp.collisionMode = this.collisionMode;
        this.syncMenuButtons();
      });
    });

    const trafficToggle = document.getElementById('traffic-toggle') as HTMLInputElement;
    trafficToggle.addEventListener('change', () => {
      this.trafficEnabled = trafficToggle.checked;
      this.trafficManager.setEnabled(this.trafficEnabled && this.selectedMode === 'free-roam');
    });

    // 7. Multiplayer Room Controls
    const nickInput = document.getElementById('nickname-input') as HTMLInputElement;
    nickInput.addEventListener('input', () => {
      this.nickname = nickInput.value.trim() || '八德車手';
      this.mp.updateLocalProfile({ nickname: this.nickname });
    });

    const roomInput = document.getElementById('room-code-input') as HTMLInputElement;
    document.getElementById('btn-create-room')?.addEventListener('click', () => {
      const code = this.mp.join(generateRoomCode(), true);
      roomInput.value = code;
      this.showToast(`已建立房間 ${code}，快複製連結邀請朋友！`);
    });
    document.getElementById('btn-join-room')?.addEventListener('click', () => {
      const code = roomInput.value.trim();
      if (!code) {
        this.showToast('請輸入 6 碼房間代碼');
        return;
      }
      this.mp.join(code, false);
      this.showToast(`已加入房間 ${code.toUpperCase()}`);
    });
    document.getElementById('btn-copy-invite')?.addEventListener('click', () => {
      const code = this.mp.roomCode ?? this.mp.join(generateRoomCode(), true);
      roomInput.value = code;
      const url = `${window.location.origin}${window.location.pathname}?room=${code}`;
      void navigator.clipboard?.writeText(url);
      this.showToast(`邀請連結已複製：?room=${code}`);
    });

    // 8. Start Game & HUD Buttons
    document.getElementById('btn-start-game')?.addEventListener('click', () => {
      if (this.mp.isConnected() && this.mp.isHost) {
        this.mp.broadcastRoomSettings({
          trackId: this.selectedTrack,
          gameMode: this.selectedMode,
          weather: this.selectedWeather,
          collisionMode: this.collisionMode,
          startRaceAt: Date.now(),
        });
      }
      void this.startDrivingSession();
    });

    document.getElementById('btn-hud-menu')?.addEventListener('click', () => {
      this.returnToGarage();
    });
    document.getElementById('btn-hud-weather')?.addEventListener('click', () => {
      const order: WeatherMode[] = ['sunset', 'night', 'rain'];
      this.selectedWeather = order[(order.indexOf(this.selectedWeather) + 1) % order.length];
      this.applyWeatherAndGrip();
      this.syncMenuButtons();
    });
    document.getElementById('btn-hud-mute')?.addEventListener('click', (e) => {
      this.sound.init();
      const next = !this.sound.isMuted();
      this.sound.setMuted(next);
      (e.target as HTMLElement).textContent = next ? '音效：關' : '音效：開';
    });
    document.getElementById('btn-hud-souvenir')?.addEventListener('click', () => {
      downloadSouvenirCardPng(this.buildSouvenirPayload());
      this.showToast('已下載八德趣味速度紀念卡 PNG！');
    });
    document.getElementById('btn-hud-horn')?.addEventListener('click', () => {
      this.sound.init();
      this.sound.playHorn();
      this.mp.sendQuickChat('叭叭！', true);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-chat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.chat);
        const msg = QUICK_CHAT_MESSAGES[idx] ?? QUICK_CHAT_MESSAGES[0];
        this.mp.sendQuickChat(msg, false);
        this.showToast(`${this.nickname}：${msg}`);
      });
    });

    // Finish modal buttons
    document.getElementById('btn-download-souvenir')?.addEventListener('click', () => {
      downloadSouvenirCardPng(this.buildSouvenirPayload());
    });
    document.getElementById('btn-finish-restart')?.addEventListener('click', () => {
      document.getElementById('finish-modal')?.classList.add('hidden');
      void this.startDrivingSession();
    });
    document.getElementById('btn-finish-menu')?.addEventListener('click', () => {
      document.getElementById('finish-modal')?.classList.add('hidden');
      this.returnToGarage();
    });

    // Mobile Touch Controls binding & iOS native callout suppression
    for (const id of ['game-canvas', 'hud-overlay', 'touch-controls']) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.addEventListener('selectstart', (e) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') e.preventDefault();
      });
    }
    this.input.bindTouchButton(document.getElementById('touch-left'), 'left');
    this.input.bindTouchButton(document.getElementById('touch-right'), 'right');
    this.input.bindTouchButton(document.getElementById('touch-gas'), 'throttle');
    this.input.bindTouchButton(document.getElementById('touch-brake'), 'brake');
    this.input.bindTouchButton(document.getElementById('touch-drift'), 'handbrake');
    this.input.bindTouchButton(document.getElementById('touch-nitro'), 'nitro');
  }

  private syncMenuButtons(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-track]').forEach((b) =>
      b.classList.toggle('active', b.dataset.track === this.selectedTrack)
    );
    document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
      b.classList.toggle('active', b.dataset.mode === this.selectedMode)
    );
    document.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((b) =>
      b.classList.toggle('active', b.dataset.weather === this.selectedWeather)
    );
    document.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((b) =>
      b.classList.toggle('active', b.dataset.quality === this.selectedQuality)
    );
    document.querySelectorAll<HTMLButtonElement>('[data-collision]').forEach((b) =>
      b.classList.toggle('active', b.dataset.collision === this.collisionMode)
    );
  }

  private updateCarDetailsUI(): void {
    const spec = getVehicleSpecById(this.selectedVehicleId);
    const info = document.getElementById('selected-car-info');
    if (info) {
      info.innerHTML = `<strong style="color:#facc15">${spec.name}</strong> · ${spec.tagline}`;
    }
    const statsEl = document.getElementById('car-stats');
    if (statsEl) {
      const rows = [
        ['極速', spec.stats.speed],
        ['加速', spec.stats.accel],
        ['操控', spec.stats.handling],
        ['甩尾', spec.stats.drift],
      ];
      statsEl.innerHTML = rows
        .map(
          ([label, val]) =>
            `<span>${label}</span><div class="stat-track"><div class="stat-fill" style="width:${val}%"></div></div>`
        )
        .join('');
    }
    const kitBox = document.getElementById('street-kit-box');
    if (kitBox) {
      kitBox.classList.toggle('hidden', spec.id !== 'bade-street-legend');
    }
  }

  private async startDrivingSession(): Promise<void> {
    this.sound.init();
    const map = await this.loadMapData(this.selectedTrack);
    const closedCircuit = this.selectedMode !== 'free-roam';

    // Clear previous world meshes
    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children[0]);
    }
    if (this.playerController) {
      this.scene.remove(this.playerController.model.root);
      this.playerController = null;
    }
    if (this.ghostModel) {
      this.scene.remove(this.ghostModel.root);
      this.ghostModel = null;
    }

    // Build 3D Bade District world
    const roadRes = buildBadeRoadsAndTerrain(map, closedCircuit);
    const bldgRes = buildBadeBuildings(map);
    const propsRes = buildTaiwanStreetProps(map);
    const lmRes = buildBadeLandmarks(map);

    this.worldGroup.add(roadRes.group, bldgRes.group, propsRes.group, lmRes.group);
    this.weatherTargets = {
      roadMaterial: roadRes.roadMaterial,
      windowMaterials: bldgRes.windowMaterials,
      signMaterials: propsRes.signMaterials,
      lampBulbMaterial: propsRes.lampBulbMaterial,
      landmarkEmissives: lmRes.emissiveMaterials,
    };

    // Reset Rapier physics & add static map colliders
    this.physics.reset();
    this.physics.addStaticMapColliders(map, closedCircuit);

    // Spawn player vehicle
    const spec = getVehicleSpecById(this.selectedVehicleId);
    const playerModel = buildVehicleModel(spec, {
      paintColor: this.selectedPaint,
      plateText: this.selectedPlate,
      streetLegendKit: this.streetLegendKit,
      withSpotlights: this.selectedQuality !== 'low',
    });
    this.scene.add(playerModel.root);

    this.playerController = new VehicleController(
      this.physics.world,
      spec,
      playerModel,
      map.startGrid.x,
      map.startGrid.z,
      map.startGrid.headingRad
    );
    this.playerController.driftTune = this.driftTune;
    this.sound.setProfile(spec.soundProfile);

    // Ghost car model for Time Attack / Race best-lap comparison
    this.ghostModel = buildVehicleModel(spec, {
      paintColor: '#38bdf8',
      plateText: 'GHOST',
    });
    this.ghostModel.setGhostOpacity(0.35);
    this.ghostModel.root.visible = false;
    this.scene.add(this.ghostModel.root);

    // Spawn AI opponents in Race mode, or Bade Daily Traffic in Free Roam
    if (this.selectedMode === 'race') {
      this.aiManager.spawnRacers(map.circuitPath, spec.id, 4);
      this.trafficManager.configure(map.circuitPath, false);
    } else if (this.selectedMode === 'free-roam') {
      this.aiManager.clear();
      this.trafficManager.configure(map.circuitPath, this.trafficEnabled);
    } else {
      this.aiManager.clear();
      this.trafficManager.configure(map.circuitPath, false);
    }

    this.speedCams.loadCameras(map.speedCameras);
    this.minimap.setMap(map);
    this.race.startSession(map.id, this.selectedMode, map.checkpoints, 2);
    this.chaseCam.reset();
    this.applyWeatherAndGrip();

    // Switch UI to HUD
    this.inMenu = false;
    this.garageGroup.visible = false;
    this.worldGroup.visible = true;
    this.env.setSkylineVisible(true);
    document.getElementById('menu-overlay')?.classList.add('hidden');
    document.getElementById('hud-overlay')?.classList.remove('hidden');
    document.getElementById('touch-controls')?.classList.remove('hidden');
    document.getElementById('finish-modal')?.classList.add('hidden');
    this.setText('hud-plate', this.selectedPlate);
    this.setText('hud-road', map.checkpoints[0]?.roadName ?? '介壽路一段');
  }

  private applyWeatherAndGrip(): void {
    this.env.applyWeather(this.selectedWeather, this.weatherTargets);
    const headlightsOn = this.selectedWeather !== 'sunset';
    this.playerController?.model.setHeadlights(headlightsOn);
    this.aiManager.setHeadlights(headlightsOn);
    if (this.playerController) {
      this.playerController.surfaceGripMultiplier =
        this.selectedWeather === 'rain' ? 0.78 : 1.0;
    }
  }

  private returnToGarage(): void {
    this.inMenu = true;
    this.garageGroup.visible = true;
    this.worldGroup.visible = false;
    this.env.setSkylineVisible(false);
    this.input.clearTouchControls();
    this.aiManager.clear();
    this.trafficManager.clear();
    if (this.playerController) {
      this.scene.remove(this.playerController.model.root);
      this.playerController = null;
    }
    this.sound.updateEngine(1000, 0, false, false);
    document.getElementById('menu-overlay')?.classList.remove('hidden');
    document.getElementById('hud-overlay')?.classList.add('hidden');
    document.getElementById('touch-controls')?.classList.add('hidden');
    document.getElementById('countdown-banner')?.classList.add('hidden');
    this.rebuildGarageVehicle();
  }

  private syncRemotePeers(peers: PeerProfile[]): void {
    const activeIds = new Set(peers.map((p) => p.peerId));
    for (const [id, rv] of this.remoteVehicles.entries()) {
      if (!activeIds.has(id)) {
        this.remoteGroup.remove(rv.model.root);
        this.remoteVehicles.delete(id);
      }
    }
    for (const p of peers) {
      if (!this.remoteVehicles.has(p.peerId)) {
        const rv = new RemoteVehicle(p);
        this.remoteVehicles.set(p.peerId, rv);
        this.remoteGroup.add(rv.model.root);
      }
    }

    const listEl = document.getElementById('mp-peer-list');
    if (listEl) {
      listEl.textContent =
        peers.length > 0
          ? `房間內玩家 (${peers.length + 1})：${this.nickname}, ${peers.map((p) => `${p.nickname}[${p.plateText}]`).join(', ')}`
          : this.mp.isConnected()
          ? `房間內玩家 (1)：${this.nickname}（等待朋友加入...）`
          : '';
    }
    const badge = document.getElementById('hud-mp-badge');
    if (badge && this.mp.roomCode) {
      badge.textContent = `房間 ${this.mp.roomCode} · ${peers.length + 1} 人連線`;
    }
  }

  private handleRemoteState(pkt: PeerStatePacket): void {
    const rv = this.remoteVehicles.get(pkt.peerId);
    rv?.applyState(pkt);
  }

  private buildSouvenirPayload(): SouvenirCardPayload {
    const spec = getVehicleSpecById(this.selectedVehicleId);
    const snap = this.speedCams.bestSnap;
    return {
      nickname: this.nickname,
      plateText: this.selectedPlate,
      vehicleName: spec.name,
      trackTitle: this.currentMap?.title ?? '大湳廣豐都會大獎賽',
      roadName: snap?.roadName ?? this.race.state.currentRoadName,
      topSpeedKmh: Math.max(snap?.recordedKmh ?? 0, this.race.state.topSpeedKmh),
      bestLapMs: this.race.state.bestLapMs,
      driftScore: this.race.state.driftScore,
      recordedAt: snap?.timestamp ?? new Date().toLocaleString('zh-TW', { hour12: false }),
    };
  }

  private triggerSpeedCameraFlash(roadName: string, speedKmh: number): void {
    const flash = document.getElementById('camera-flash');
    if (flash) {
      flash.classList.add('flash');
      setTimeout(() => flash.classList.remove('flash'), 60);
    }
    this.sound.playCameraFlash();
    this.chaseCam.addShake(0.35);
    this.showToast(`📸 測速照相閃光！${roadName} 實測 ${speedKmh} KM/H`);
  }

  private showToast(message: string): void {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  private setText(id: string, value: string): void {
    const el = document.getElementById(id);
    if (el && el.textContent !== value) el.textContent = value;
  }

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    // FPS counter
    this.fpsFrames += 1;
    this.fpsAcc += dt;
    if (this.fpsAcc >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAcc);
      this.fpsFrames = 0;
      this.fpsAcc = 0;
      this.setText('hud-fps', `${this.currentFps} FPS`);
    }

    if (this.inMenu) {
      // Smooth 3D rotating showroom camera around sculpted car
      const angle = 0.68 + now * 0.00035;
      this.camera.fov = 48;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(Math.sin(angle) * 5.8, 1.85, Math.cos(angle) * 5.8);
      this.camera.lookAt(0, 0.72, 0);
      this.postProcessing.render({
        speedKmh: 0,
        nitroActive: false,
        weather: this.selectedWeather,
        elapsedSec: now * 0.001,
      });
      return;
    }

    if (!this.playerController || !this.currentMap) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // 1. Sample input & step Rapier3D physics
    const inputState = this.input.sample();
    const allowDrive = this.race.state.phase === 'racing';
    const telemetry = this.playerController.update(dt, inputState, allowDrive);
    this.physics.step(dt);
    this.lastTelemetry = telemetry;

    if (telemetry.justShifted && allowDrive) {
      this.sound.playBackfirePop();
    }

    // 2. Update race state, checkpoints & countdown
    const raceEvt = this.race.update(
      dt,
      { x: telemetry.position.x, z: telemetry.position.z },
      telemetry.headingRad,
      telemetry.speedKmh,
      telemetry.driftScoreDelta
    );

    const cdBanner = document.getElementById('countdown-banner');
    if (this.race.state.phase === 'countdown') {
      cdBanner?.classList.remove('hidden');
      if (cdBanner) cdBanner.textContent = String(Math.max(1, this.race.state.countdownValue));
      if (raceEvt.countdownTick !== undefined) {
        this.sound.playCountdownBeep(raceEvt.countdownTick === 0);
      }
    } else if (raceEvt.countdownTick === 0) {
      if (cdBanner) {
        cdBanner.textContent = 'GO!';
        setTimeout(() => cdBanner.classList.add('hidden'), 650);
      }
      this.sound.playCountdownBeep(true);
    }

    if (raceEvt.lapCompleted && !raceEvt.raceFinished) {
      this.showToast(`完成第 ${this.race.state.lap - 1} 圈！`);
    }
    if (raceEvt.raceFinished) {
      const modal = document.getElementById('finish-modal');
      const summary = document.getElementById('finish-summary');
      if (summary) {
        summary.innerHTML = `
          <div>賽道：<strong>${this.currentMap.title}</strong></div>
          <div>最佳單圈：<strong>${formatLapTime(this.race.state.bestLapMs)}</strong></div>
          <div>最高時速：<strong>${this.race.state.topSpeedKmh} KM/H</strong></div>
          <div>總甩尾積分：<strong>${this.race.state.driftScore}</strong></div>
        `;
      }
      modal?.classList.remove('hidden');
    }

    // 3. Bade Speed Camera easter egg
    const snap = this.speedCams.update(
      dt,
      { x: telemetry.position.x, z: telemetry.position.z },
      telemetry.speedKmh
    );
    if (snap) {
      this.triggerSpeedCameraFlash(snap.roadName, snap.recordedKmh);
    }

    // 4. Ghost car playback
    if (this.ghostModel && this.race.state.phase === 'racing') {
      const gSample = this.race.getGhostSample(this.race.state.currentLapMs);
      if (gSample) {
        this.ghostModel.root.visible = true;
        this.ghostModel.root.position.set(gSample.x, 0.03, gSample.z);
        this.ghostModel.root.rotation.y = gSample.headingRad;
      } else {
        this.ghostModel.root.visible = false;
      }
    }

    // 5. AI racers, Bade daily traffic, and Multiplayer P2P sync
    const playerProgress = this.race.getProgressScore({
      x: telemetry.position.x,
      z: telemetry.position.z,
    });
    this.aiManager.update(dt, allowDrive, playerProgress);
    this.trafficManager.update(dt);

    this.mp.tickSendState(dt, {
      x: telemetry.position.x,
      y: telemetry.position.y,
      z: telemetry.position.z,
      qx: telemetry.quaternion.x,
      qy: telemetry.quaternion.y,
      qz: telemetry.quaternion.z,
      qw: telemetry.quaternion.w,
      speedKmh: telemetry.speedKmh,
      steerAngle: telemetry.steerAngle,
      braking: telemetry.braking,
      isDrifting: telemetry.isDrifting,
      progressScore: playerProgress,
    });

    for (const rv of this.remoteVehicles.values()) {
      rv.update(dt, telemetry.position, this.collisionMode, (dx, dz) => {
        this.playerController?.applySoftRepulsion(dx, dz, 320);
      });
    }

    // 6. VFX, Audio, Camera, Environment
    this.particles.emitTireEffect(
      dt,
      telemetry.position,
      telemetry.quaternion,
      telemetry.headingRad,
      telemetry.isDrifting,
      telemetry.braking,
      this.selectedWeather === 'rain',
      telemetry.speedKmh,
      this.selectedWeather === 'night' || telemetry.isNitro
    );
    this.particles.update(dt);
    this.sound.updateEngine(
      telemetry.rpm,
      inputState.throttle,
      telemetry.isDrifting,
      allowDrive,
      telemetry.isNitro
    );
    this.chaseCam.update(
      dt,
      telemetry.position,
      telemetry.quaternion,
      telemetry.speedKmh,
      telemetry.isNitro
    );
    this.env.update(dt, telemetry.position);

    // 7. HUD & Minimap updates
    this.setText('hud-speed', String(telemetry.speedKmh));
    this.setText('hud-gear', this.playerController.spec.drivetrain === 'EV' ? 'EV' : `G${telemetry.gear}`);
    this.setText('hud-road', this.race.state.currentRoadName);
    this.setText('hud-time', formatLapTime(this.race.state.currentLapMs));
    this.setText('hud-best', formatLapTime(this.race.state.bestLapMs));
    this.setText('hud-drift', String(this.race.state.driftScore));
    this.setText(
      'hud-lap',
      this.selectedMode === 'free-roam'
        ? '漫遊'
        : `${this.race.state.lap}/${this.race.state.totalLaps}`
    );

    const rpmFill = document.getElementById('rpm-fill');
    if (rpmFill) {
      const pct = Math.min(100, Math.max(8, (telemetry.rpm / 8500) * 100));
      rpmFill.style.width = `${pct}%`;
    }

    const nitroFill = document.getElementById('nitro-fill');
    if (nitroFill) {
      nitroFill.style.width = `${Math.max(0, Math.min(100, telemetry.nitroFuel))}%`;
    }

    // Compute live race rank across AI + remote players
    let rank = 1;
    const minimapOthers: MinimapEntity[] = [];
    for (const r of this.aiManager.racers) {
      const aiScore = r.lap * this.currentMap.checkpoints.length * 1000 + r.pathIndex * 1000;
      if (aiScore > playerProgress) rank += 1;
      minimapOthers.push({ x: r.position.x, z: r.position.z, color: '#facc15', size: 3.5 });
    }
    for (const rv of this.remoteVehicles.values()) {
      if (rv.progressScore > playerProgress) rank += 1;
      minimapOthers.push({
        x: rv.model.root.position.x,
        z: rv.model.root.position.z,
        color: '#22c55e',
        size: 4.5,
      });
    }
    this.setText('hud-pos', `P${rank}`);

    const nextCp =
      this.selectedMode === 'free-roam'
        ? null
        : this.currentMap.checkpoints[this.race.state.nextCheckpointIndex] ?? null;
    this.minimap.render(
      { x: telemetry.position.x, z: telemetry.position.z },
      telemetry.headingRad,
      nextCp,
      minimapOthers
    );

    this.postProcessing.render({
      speedKmh: telemetry.speedKmh,
      nitroActive: telemetry.isNitro,
      weather: this.selectedWeather,
      elapsedSec: now * 0.001,
    });
  };

  private exposeTestHook(): void {
    (window as unknown as Record<string, unknown>).__FORMOSA_GP__ = {
      getState: () => ({
        inMenu: this.inMenu,
        track: this.selectedTrack,
        mode: this.selectedMode,
        weather: this.selectedWeather,
        vehicleId: this.selectedVehicleId,
        plate: this.selectedPlate,
        speedKmh: this.lastTelemetry?.speedKmh ?? 0,
        nitroFuel: this.lastTelemetry?.nitroFuel ?? 100,
        buildingCount: this.currentMap?.buildings.length ?? 0,
        roomCode: this.mp.roomCode,
        peerCount: this.mp.getPeers().length,
        racePhase: this.race.state.phase,
      }),
    };
  }
}

new FormosaGpApp();
