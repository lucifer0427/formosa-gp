import './styles.css';
import * as THREE from 'three';
import { AIRacerManager } from './ai/AIRacer';
import { TrafficManager } from './ai/TrafficManager';
import { SoundEngine } from './audio/SoundEngine';
import { ChaseCamera, type CameraMode } from './camera/ChaseCamera';
import {
  BADE_PASSPORT_SPOTS,
  BadePitStopRenderer,
  PassportStore,
  type PassportSpotSpec,
} from './game/BadePassportSystem';
import { PoliceChaseSystem } from './game/PoliceChaseSystem';
import { formatLapTime, RaceManager, type GameMode } from './game/RaceManager';
import { RivalDuelSystem, type RivalDuelHudState } from './game/RivalDuelSystem';
import { RoadWardenSystem, type RoadWardenHudState } from './game/RoadWardenSystem';
import { InputManager } from './input/InputManager';
import type { BadeMapData, Point2D, TrackId } from './map/types';
import {
  generateRoomCode,
  MultiplayerManager,
  type CollisionMode,
  type PeerProfile,
  type PeerStatePacket,
  type QuickChatPacket,
} from './net/MultiplayerManager';
import { RemoteVehicle } from './net/RemoteVehicle';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { Minimap, type MinimapEntity } from './ui/Minimap';
import { renderSouvenirCardDataUrl, type SouvenirCardPayload } from './ui/ShareCardGenerator';
import { VehicleController, type VehicleTelemetry } from './vehicle/VehicleController';
import { buildVehicleModel, type BuiltVehicleModel } from './vehicle/VehicleModelBuilder';
import { getVehicleSpecById, PAINT_PRESETS, VEHICLE_SPECS } from './vehicle/VehicleSpecs';
import { ParticleSystem } from './vfx/ParticleSystem';
import { buildBadeBuildings } from './world/BuildingBuilder';
import { EnvironmentManager, type QualityPreset, type WeatherMode } from './world/EnvironmentManager';
import { buildBadeLandmarks } from './world/LandmarksBuilder';
import { PostProcessingPipeline } from './world/PostProcessing';
import { buildBadeRoadsAndTerrain } from './world/RoadBuilder';
import { buildTaiwanStreetProps } from './world/StreetPropsBuilder';

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: '近距追尾',
  'far-chase': '遠距寬景',
  hood: '引擎蓋',
  bumper: '貼地保險桿',
  cockpit: '3D 駕駛艙',
};

const WEATHER_ORDER: WeatherMode[] = ['day', 'sunset', 'night', 'rain'];
const WEATHER_LABELS: Record<WeatherMode, string> = {
  day: '晴朗白天',
  sunset: '夕陽黃昏',
  night: '霓虹夜晚',
  rain: '雨夜濕地',
};

const QUICK_CHATS = [
  '讓一下!',
  '介壽路直路拼了!',
  '小心路守測速!',
  '雙層尾翼太帥了!',
];

function detectInitialQuality(): QualityPreset {
  if (typeof window !== 'undefined') {
    const qParam = new URLSearchParams(window.location.search).get('quality');
    if (qParam === 'high' || qParam === 'medium' || qParam === 'low') {
      return qParam;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.webdriver) {
    return 'low';
  }
  try {
    const testCanvas = document.createElement('canvas');
    const gl = testCanvas.getContext('webgl2') || testCanvas.getContext('webgl');
    if (!gl) return 'low';
    const baseRenderer = String(gl.getParameter(gl.RENDERER) || '');
    if (/swiftshader|llvmpipe|software/i.test(baseRenderer)) {
      return 'low';
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const rendererName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
      if (/swiftshader|llvmpipe|software/i.test(rendererName)) {
        return 'low';
      }
    }
  } catch {
    return 'medium';
  }
  return 'high';
}

function findNearestRoadName(map: BadeMapData, x: number, z: number): string {
  let bestDist = Infinity;
  let roadName = map.checkpoints[0]?.roadName ?? '介壽路一段';
  for (const cp of map.checkpoints) {
    const d = (cp.x - x) ** 2 + (cp.z - z) ** 2;
    if (d < bestDist) {
      bestDist = d;
      roadName = cp.roadName;
    }
  }
  return roadName;
}

class FormosaGpApp {
  private canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private envManager: EnvironmentManager;
  private postProcessing: PostProcessingPipeline;
  private physics = new PhysicsWorld();
  private chaseCamera: ChaseCamera;
  private sound = new SoundEngine();
  private particles: ParticleSystem;
  private minimap: Minimap;

  private raceManager = new RaceManager();
  private aiManager = new AIRacerManager();
  private trafficManager: TrafficManager;
  private roadWarden = new RoadWardenSystem();
  private policeChase: PoliceChaseSystem;
  private rivals: RivalDuelSystem;
  private passportStore = new PassportStore();
  private pitStops: BadePitStopRenderer;

  private worldGroup = new THREE.Group();
  private ghostModel: BuiltVehicleModel | null = null;
  private playerModel: BuiltVehicleModel | null = null;
  private playerController: VehicleController | null = null;

  private remoteVehicles = new Map<string, RemoteVehicle>();
  private multiplayer: MultiplayerManager;

  // Dynamic weather target materials from built world
  private roadMaterial: THREE.MeshStandardMaterial | undefined;
  private windowMaterials: THREE.MeshStandardMaterial[] = [];
  private signMaterials: THREE.MeshStandardMaterial[] = [];
  private lampBulbMaterial: THREE.MeshStandardMaterial | undefined;
  private landmarkEmissives: THREE.MeshStandardMaterial[] = [];

  // Active Game State
  private currentMap: BadeMapData | null = null;
  private selectedTrack: TrackId = 'danan-guangfeng';
  private selectedMode: GameMode = 'free-roam';
  private selectedWeather: WeatherMode = 'sunset';
  private selectedQuality: QualityPreset = detectInitialQuality();
  private selectedVehicleId = VEHICLE_SPECS[0].id;
  private customPaintColor = VEHICLE_SPECS[0].defaultColor;
  private plateText = VEHICLE_SPECS[0].defaultPlate;
  private nickname = '八德車手';
  private streetKit: 'taxi' | 'keitruck' = 'taxi';
  private trafficEnabled = true;
  private policeEnabled = true;
  private rivalsEnabled = true;
  private driftAssist = 0.45;
  private volumePct = 75;

  private inSplash = true;
  private isPaused = false;
  private pausedNeedsRender = true;
  private lowSplashRenderAcc = 99;
  private lowRenderAcc = 99;
  private minimapAcc = 99;
  private lastWardenAlert = '';
  private splashOrbitSec = 0;
  private elapsedSec = 0;
  private loadSeq = 0;
  private highBeamTimerSec = 0;
  private comboToastTimer = 0;
  private nearbyPitSpot: PassportSpotSpec | null = null;

  private currentRoadName = '介壽路一段';
  private lastTelemetry: VehicleTelemetry | null = null;
  private lastWardenState: RoadWardenHudState | null = null;
  private lastDuelState: RivalDuelHudState | null = null;
  private lastPoliceHeat = 0;
  private trafficComboCount = 0;

  private input: InputManager;
  private toastTimeout: number | null = null;

  // Cached DOM references
  private elSplash = document.getElementById('br-splash')!;
  private elHud = document.getElementById('hud-overlay')!;
  private elPauseModal = document.getElementById('pause-modal')!;
  private elFinishModal = document.getElementById('finish-modal')!;
  private elToast = document.getElementById('toast-banner')!;
  private elCameraFlash = document.getElementById('camera-flash-overlay')!;

  private elRoadName = document.getElementById('hud-road-name')!;
  private elModeLabel = document.getElementById('hud-mode-label')!;
  private elTrackLabel = document.getElementById('hud-track-label')!;
  private elWallet = document.getElementById('hud-wallet')!;
  private elPassportPill = document.getElementById('hud-passport-pill')!;
  private elSplashWallet = document.getElementById('splash-wallet-badge')!;
  private elHubSub = document.getElementById('hub-sub-summary')!;

  private elCountdown = document.getElementById('race-countdown')!;
  private elSpPanel = document.getElementById('sp-duel-panel')!;
  private elDuelPlayerName = document.getElementById('duel-player-name')!;
  private elDuelRivalName = document.getElementById('duel-rival-name')!;
  private elDuelLead = document.getElementById('duel-lead-badge')!;
  private elDuelPlayerBar = document.getElementById('duel-player-bar') as HTMLElement;
  private elDuelRivalBar = document.getElementById('duel-rival-bar') as HTMLElement;

  private elPolicePanel = document.getElementById('police-heat-panel')!;
  private elPoliceLabel = document.getElementById('police-heat-label')!;
  private elPoliceBar = document.getElementById('police-progress-bar') as HTMLElement;

  private elComboPill = document.getElementById('near-miss-combo')!;
  private elRivalPrompt = document.getElementById('rival-prompt') as HTMLButtonElement;
  private elPitPrompt = document.getElementById('pitstop-prompt') as HTMLButtonElement;

  private elWardenCard = document.getElementById('road-warden-card')!;
  private elWardenLimit = document.getElementById('warden-limit-circle')!;
  private elWardenDetail = document.getElementById('warden-detail')!;
  private elWardenSection = document.getElementById('warden-section-row')!;

  private elLapPos = document.getElementById('hud-lap-pos')!;
  private elLapTime = document.getElementById('hud-lap-time')!;
  private elDriftScore = document.getElementById('hud-drift-score')!;

  private elSpeed = document.getElementById('hud-speed')!;
  private elGear = document.getElementById('hud-gear')!;
  private elRpmFill = document.getElementById('hud-rpm-fill') as HTMLElement;
  private elNitroFill = document.getElementById('hud-nitro-fill') as HTMLElement;
  private elCamBadge = document.getElementById('hud-cam-badge')!;

  private elTouchInteract = document.getElementById('touch-interact') as HTMLButtonElement;
  private elTouchFlash = document.getElementById('touch-flash') as HTMLButtonElement;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.38,
      3600
    );

    this.envManager = new EnvironmentManager(this.scene, this.renderer);
    this.postProcessing = new PostProcessingPipeline(this.renderer, this.scene, this.camera);
    this.chaseCamera = new ChaseCamera(this.camera);
    this.particles = new ParticleSystem(90);
    this.scene.add(this.particles.group);
    this.minimap = new Minimap(document.getElementById('minimap-canvas') as HTMLCanvasElement);

    this.scene.add(this.worldGroup);
    this.scene.add(this.aiManager.group);
    this.trafficManager = new TrafficManager(this.scene);
    this.policeChase = new PoliceChaseSystem(this.scene);
    this.rivals = new RivalDuelSystem(this.scene);
    this.pitStops = new BadePitStopRenderer(this.scene);

    this.multiplayer = new MultiplayerManager(
      {
        nickname: this.nickname,
        vehicleId: this.selectedVehicleId,
        paintColor: this.customPaintColor,
        plateText: this.plateText,
        streetLegendKit: this.streetKit,
      },
      {
        onPeersChanged: (peers) => this.syncRemoteVehicles(peers),
        onPeerState: (pkt) => this.handlePeerState(pkt),
        onRoomSettings: (settings) => {
          this.updateCollisionButtons(settings.collisionMode);
          this.showToast(
            `房間碰撞規則更新：${settings.collisionMode === 'ghost' ? '半透明隱形' : '輕推擦撞'}`
          );
        },
        onQuickChat: (pkt) => this.handlePeerQuickChat(pkt),
        onStatusChanged: (status, roomCode) => this.updateMultiplayerStatus(status, roomCode),
      }
    );

    this.input = new InputManager({
      onCycleCamera: () => this.cycleCamera(),
      onHorn: () => this.sound.playHorn(),
      onFlashHighBeam: () => this.triggerHighBeamFlash(),
      onInteract: () => this.triggerPitStopInteract(),
      onQuickChat: (idx) => this.sendQuickChat(idx),
      onToggleMenu: () => {
        if (!this.inSplash && this.elFinishModal.classList.contains('hidden')) {
          this.togglePauseModal();
        }
      },
    });

    this.bindUiEvents();
    this.renderGarageUi();
    this.renderPassportUi();
    this.updateWalletAndBadges();
    this.applyQuality(this.selectedQuality);

    window.addEventListener('resize', this.onResize);
  }

  public async start(): Promise<void> {
    await this.physics.init();

    const urlParams = new URLSearchParams(window.location.search);
    const roomParam = urlParams.get('room');
    if (roomParam) {
      const code = roomParam.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (code) {
        const roomInput = document.getElementById('room-code-input') as HTMLInputElement | null;
        if (roomInput) roomInput.value = code;
        this.multiplayer.join(code, false);
      }
    }

    await this.loadTrackAndSession(this.selectedTrack, true);
    this.exposeTestApi();

    let prevMs = performance.now();
    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;
      this.stepFrame(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private onResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postProcessing.setSize(w, h);
    this.pausedNeedsRender = true;
  };

  private bindUiEvents(): void {
    // Touch controls
    this.input.bindTouchButton(document.getElementById('touch-left'), 'left');
    this.input.bindTouchButton(document.getElementById('touch-right'), 'right');
    this.input.bindTouchButton(document.getElementById('touch-lookback'), 'lookBack');
    this.input.bindTouchButton(document.getElementById('touch-throttle'), 'throttle');
    this.input.bindTouchButton(document.getElementById('touch-brake'), 'brake');
    this.input.bindTouchButton(document.getElementById('touch-handbrake'), 'handbrake');
    this.input.bindTouchButton(document.getElementById('touch-nitro'), 'nitro');

    this.elTouchFlash.addEventListener('click', () => {
      this.sound.init();
      this.sound.playHorn();
      this.triggerHighBeamFlash();
    });
    this.elTouchInteract.addEventListener('click', () => this.triggerPitStopInteract());
    this.elRivalPrompt.addEventListener('click', () => this.triggerHighBeamFlash());
    this.elPitPrompt.addEventListener('click', () => this.triggerPitStopInteract());

    // Splash buttons
    document.querySelectorAll<HTMLButtonElement>('.splash-track-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.track as TrackId;
        if (!next || next === this.selectedTrack) return;
        this.selectedTrack = next;
        this.syncTrackButtons();
        void this.loadTrackAndSession(next, this.inSplash);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('.splash-weather-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.weather as WeatherMode;
        if (!next) return;
        this.applyWeather(next);
      });
    });

    document.getElementById('btn-splash-start')?.addEventListener('click', () => {
      this.launchDriveFromSplash();
    });
    document.getElementById('btn-splash-resume')?.addEventListener('click', () => {
      this.launchDriveFromSplash();
    });
    document.getElementById('btn-splash-garage')?.addEventListener('click', () => {
      this.launchDriveFromSplash();
      this.openPauseModal('garage');
    });

    // HUD top bar quick pills
    document.getElementById('btn-open-pause')?.addEventListener('click', () => {
      this.openPauseModal('mode');
    });
    document.getElementById('btn-hud-cam')?.addEventListener('click', () => {
      this.cycleCamera();
    });
    document.getElementById('btn-hud-weather')?.addEventListener('click', () => {
      const next = WEATHER_ORDER[(WEATHER_ORDER.indexOf(this.selectedWeather) + 1) % WEATHER_ORDER.length];
      this.applyWeather(next);
      this.showToast(`切換天候：${WEATHER_LABELS[next]}`);
    });

    // Hub tabs & close
    document.querySelectorAll<HTMLButtonElement>('.hub-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const id = tab.dataset.hubTab || 'mode';
        this.activateHubTab(id);
      });
    });
    document.getElementById('btn-close-pause')?.addEventListener('click', () => this.closePauseModal());
    document.getElementById('btn-resume-drive')?.addEventListener('click', () => this.closePauseModal());
    document.getElementById('btn-restart-session')?.addEventListener('click', () => {
      this.closePauseModal();
      void this.loadTrackAndSession(this.selectedTrack, false);
    });

    // Hub Tab 1: Track / Mode / Weather / Cam / Toggles
    document.querySelectorAll<HTMLButtonElement>('#pause-modal [data-track]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.track as TrackId;
        if (!next) return;
        this.selectedTrack = next;
        this.syncTrackButtons();
        void this.loadTrackAndSession(next, false);
      });
    });
    document.querySelectorAll<HTMLButtonElement>('#pause-modal [data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.mode as GameMode;
        if (!next) return;
        this.selectedMode = next;
        this.syncModeButtons();
        void this.loadTrackAndSession(this.selectedTrack, false);
      });
    });
    document.querySelectorAll<HTMLButtonElement>('#pause-modal [data-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.weather as WeatherMode;
        if (next) this.applyWeather(next);
      });
    });
    document.querySelectorAll<HTMLButtonElement>('#pause-modal [data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.cam as CameraMode;
        if (next) this.setCameraMode(next);
      });
    });

    document.getElementById('toggle-traffic')?.addEventListener('change', (e) => {
      this.trafficEnabled = (e.target as HTMLInputElement).checked;
      this.trafficManager.setEnabled(this.trafficEnabled);
    });
    document.getElementById('toggle-police')?.addEventListener('change', (e) => {
      this.policeEnabled = (e.target as HTMLInputElement).checked;
      this.policeChase.setEnabled(this.policeEnabled);
    });
    document.getElementById('toggle-rivals')?.addEventListener('change', (e) => {
      this.rivalsEnabled = (e.target as HTMLInputElement).checked;
      this.rivals.setEnabled(this.rivalsEnabled);
    });

    // Hub Tab 2: Garage inputs
    const plateInput = document.getElementById('plate-input') as HTMLInputElement;
    const nickInput = document.getElementById('nickname-input') as HTMLInputElement;
    plateInput?.addEventListener('input', () => {
      this.plateText = plateInput.value.toUpperCase() || 'BADE-888';
      const spec = getVehicleSpecById(this.selectedVehicleId);
      this.playerModel?.setLicensePlate(this.plateText, spec.plateStyle);
      this.multiplayer.updateLocalProfile({ plateText: this.plateText });
    });
    nickInput?.addEventListener('input', () => {
      this.nickname = nickInput.value.trim() || '八德車手';
      this.multiplayer.updateLocalProfile({ nickname: this.nickname });
    });
    document.querySelectorAll<HTMLButtonElement>('#street-kit-row [data-kit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kit = btn.dataset.kit as 'taxi' | 'keitruck';
        this.streetKit = kit;
        document.querySelectorAll('#street-kit-row [data-kit]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        this.rebuildPlayerVehicleAtCurrentPose();
        this.multiplayer.updateLocalProfile({ streetLegendKit: kit });
      });
    });

    // Hub Tab 3: Passport & Souvenir Card Download
    document.getElementById('btn-download-card')?.addEventListener('click', () => {
      this.downloadSouvenirCard();
    });
    document.getElementById('btn-finish-download')?.addEventListener('click', () => {
      this.downloadSouvenirCard();
    });

    // Hub Tab 4: Multiplayer
    const roomInput = document.getElementById('room-code-input') as HTMLInputElement;
    document.getElementById('btn-create-room')?.addEventListener('click', () => {
      const code = roomInput.value.trim() || generateRoomCode();
      roomInput.value = code;
      this.multiplayer.join(code, true);
    });
    document.getElementById('btn-join-room')?.addEventListener('click', () => {
      const code = roomInput.value.trim() || 'BADE88';
      roomInput.value = code;
      this.multiplayer.join(code, false);
    });
    document.getElementById('btn-leave-room')?.addEventListener('click', () => {
      this.multiplayer.leave();
    });
    document.querySelectorAll<HTMLButtonElement>('[data-collision]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn.dataset.collision as CollisionMode) || 'ghost';
        this.updateCollisionButtons(mode);
        this.multiplayer.broadcastRoomSettings({
          trackId: this.selectedTrack,
          gameMode: this.selectedMode,
          weather: this.selectedWeather,
          collisionMode: mode,
        });
      });
    });
    document.querySelectorAll<HTMLButtonElement>('#quick-chat-row [data-chat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.chat || '1') - 1;
        this.sendQuickChat(idx);
      });
    });

    // Hub Tab 5: Quality, Volume, Drift Assist, Voice
    document.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.quality as QualityPreset;
        if (q) this.applyQuality(q);
      });
    });
    const volSlider = document.getElementById('volume-slider') as HTMLInputElement;
    const volLabel = document.getElementById('volume-val')!;
    volSlider?.addEventListener('input', () => {
      this.volumePct = Number(volSlider.value);
      volLabel.textContent = `${this.volumePct}%`;
      this.sound.setMasterVolume(this.volumePct / 100);
    });

    const driftSlider = document.getElementById('drift-assist-slider') as HTMLInputElement;
    const driftLabel = document.getElementById('drift-assist-val')!;
    driftSlider?.addEventListener('input', () => {
      const val = Number(driftSlider.value);
      driftLabel.textContent = `${val}%`;
      this.driftAssist = val / 100;
      if (this.playerController) this.playerController.driftTune = this.driftAssist;
    });

    document.getElementById('toggle-warden-voice')?.addEventListener('change', (e) => {
      this.roadWarden.setVoiceEnabled((e.target as HTMLInputElement).checked);
    });

    // Finish modal actions
    document.getElementById('btn-play-again')?.addEventListener('click', () => {
      this.elFinishModal.classList.add('hidden');
      void this.loadTrackAndSession(this.selectedTrack, false);
    });
    document.getElementById('btn-open-hub-from-finish')?.addEventListener('click', () => {
      this.elFinishModal.classList.add('hidden');
      this.openPauseModal('passport');
    });
  }

  private launchDriveFromSplash(): void {
    this.sound.init();
    this.sound.setMasterVolume(this.volumePct / 100);
    this.inSplash = false;
    this.elSplash.classList.add('hidden');
    this.elHud.classList.remove('hidden');
    this.chaseCamera.reset();

    if (this.selectedMode === 'race') {
      void this.loadTrackAndSession(this.selectedTrack, false);
    } else if (this.currentMap) {
      this.raceManager.startSession(
        this.selectedTrack,
        this.selectedMode,
        this.currentMap.checkpoints,
        3
      );
    }
    this.updateWalletAndBadges();
  }

  private activateHubTab(tabId: string): void {
    document.querySelectorAll<HTMLButtonElement>('.hub-tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.hubTab === tabId);
    });
    document.querySelectorAll<HTMLElement>('.hub-pane').forEach((p) => {
      p.classList.toggle('active', p.dataset.hubPane === tabId);
    });
    if (tabId === 'passport') {
      this.renderPassportUi();
    }
  }

  private openPauseModal(tabId = 'mode'): void {
    this.isPaused = true;
    this.pausedNeedsRender = true;
    this.input.clearTouchControls();
    this.activateHubTab(tabId);
    this.updateWalletAndBadges();
    this.elPauseModal.classList.remove('hidden');
  }

  private closePauseModal(): void {
    this.isPaused = false;
    this.elPauseModal.classList.add('hidden');
  }

  private togglePauseModal(): void {
    if (this.isPaused) {
      this.closePauseModal();
    } else {
      this.openPauseModal('mode');
    }
  }

  private setCameraMode(mode: CameraMode): void {
    this.chaseCamera.setMode(mode);
    const isCockpit = mode === 'cockpit';
    this.playerModel?.setCockpitView(isCockpit);
    this.camera.near = isCockpit ? 0.16 : 0.38;
    this.camera.updateProjectionMatrix();
    this.pausedNeedsRender = true;
    document.body.classList.toggle('cockpit-mode', isCockpit);
    this.elCamBadge.textContent = `視角: ${CAMERA_LABELS[mode]}`;
    document.querySelectorAll<HTMLButtonElement>('#pause-modal [data-cam]').forEach((b) => {
      b.classList.toggle('active', b.dataset.cam === mode);
    });
  }

  private cycleCamera(): void {
    const next = this.chaseCamera.cycleMode();
    this.setCameraMode(next);
    this.showToast(`攝影機：${CAMERA_LABELS[next]}`);
  }

  private applyWeather(mode: WeatherMode): void {
    this.selectedWeather = mode;
    this.envManager.applyWeather(mode, {
      roadMaterial: this.roadMaterial,
      windowMaterials: this.windowMaterials,
      signMaterials: this.signMaterials,
      lampBulbMaterial: this.lampBulbMaterial,
      landmarkEmissives: this.landmarkEmissives,
    });

    const isLowLight = mode === 'night' || mode === 'rain';
    this.playerModel?.setHeadlights(isLowLight);
    this.aiManager.setHeadlights(isLowLight);
    if (this.playerController) {
      this.playerController.surfaceGripMultiplier = mode === 'rain' ? 0.84 : 1.0;
    }

    document.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((b) => {
      b.classList.toggle('active', b.dataset.weather === mode);
    });
    this.pausedNeedsRender = true;
  }

  private applyQuality(preset: QualityPreset): void {
    const prevQuality = this.selectedQuality;
    this.selectedQuality = preset;
    document.body.classList.toggle('low-quality', preset === 'low');
    this.envManager.applyQuality(preset);
    this.postProcessing.setQuality(preset);
    this.playerModel?.setSpotlightsEnabled(preset !== 'low');
    if (this.currentMap && prevQuality !== preset) {
      this.trafficManager.spawnTraffic(this.currentMap, preset === 'low' ? 10 : 22);
      this.trafficManager.setEnabled(this.trafficEnabled);
    }
    this.lowRenderAcc = 99;
    this.pausedNeedsRender = true;
    document.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((b) => {
      b.classList.toggle('active', b.dataset.quality === preset);
    });
  }

  private syncTrackButtons(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-track]').forEach((b) => {
      b.classList.toggle('active', b.dataset.track === this.selectedTrack);
    });
    this.elTrackLabel.textContent =
      this.selectedTrack === 'danan-guangfeng' ? '大湳廣豐' : '興豐埤塘';
  }

  private syncModeButtons(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === this.selectedMode);
    });
    const modeNames: Record<GameMode, string> = {
      'free-roam': '自由飆街',
      race: '繞圈對戰',
      'time-attack': '計時幽靈車',
    };
    this.elModeLabel.textContent = modeNames[this.selectedMode];
  }

  private updateCollisionButtons(mode: CollisionMode): void {
    document.querySelectorAll<HTMLButtonElement>('[data-collision]').forEach((b) => {
      b.classList.toggle('active', b.dataset.collision === mode);
    });
  }

  private renderGarageUi(): void {
    const grid = document.getElementById('vehicle-grid');
    if (grid) {
      grid.innerHTML = '';
      for (const spec of VEHICLE_SPECS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `vehicle-item${spec.id === this.selectedVehicleId ? ' active' : ''}`;
        btn.dataset.vehicleId = spec.id;
        btn.innerHTML = `<strong>${spec.name}</strong><span>${spec.category}</span>`;
        btn.addEventListener('click', () => this.selectVehicle(spec.id));
        grid.appendChild(btn);
      }
    }

    const swatchContainer = document.getElementById('paint-swatches');
    if (swatchContainer) {
      swatchContainer.innerHTML = '';
      for (const preset of PAINT_PRESETS) {
        const sw = document.createElement('button');
        sw.type = 'button';
        sw.className = `swatch${preset.hex.toLowerCase() === this.customPaintColor.toLowerCase() ? ' active' : ''}`;
        sw.title = preset.name;
        sw.style.backgroundColor = preset.hex;
        sw.addEventListener('click', () => {
          this.customPaintColor = preset.hex;
          this.playerModel?.setPaintColor(preset.hex);
          this.multiplayer.updateLocalProfile({ paintColor: preset.hex });
          swatchContainer.querySelectorAll('.swatch').forEach((s) => s.classList.remove('active'));
          sw.classList.add('active');
        });
        swatchContainer.appendChild(sw);
      }
    }

    this.updateSelectedCarSummary();
  }

  private selectVehicle(id: string): void {
    this.selectedVehicleId = id;
    const spec = getVehicleSpecById(id);
    this.customPaintColor = spec.defaultColor;
    this.plateText = spec.defaultPlate;

    const plateInput = document.getElementById('plate-input') as HTMLInputElement;
    if (plateInput) plateInput.value = this.plateText;

    document.querySelectorAll<HTMLElement>('.vehicle-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.vehicleId === id);
    });

    const kitRow = document.getElementById('street-kit-row');
    kitRow?.classList.toggle('hidden', id !== 'bade-street-legend');

    this.updateSelectedCarSummary();
    this.rebuildPlayerVehicleAtCurrentPose();
    this.sound.setProfile(spec.soundProfile);
    this.multiplayer.updateLocalProfile({
      vehicleId: id,
      paintColor: this.customPaintColor,
      plateText: this.plateText,
    });
    this.updateWalletAndBadges();
  }

  private updateSelectedCarSummary(): void {
    const spec = getVehicleSpecById(this.selectedVehicleId);
    const box = document.getElementById('selected-car-summary');
    if (!box) return;
    box.innerHTML = `
      <strong>${spec.name}</strong> (${spec.brand} · ${spec.drivetrain})<br/>
      <span style="color:#94a3b8">${spec.tagline}</span><br/>
      <span style="color:#7dd3fc">極速 ${spec.maxSpeedKmh} km/h · 操控 ${spec.stats.handling} · 甩尾 ${spec.stats.drift}</span>
    `;
  }

  private renderPassportUi(): void {
    const data = this.passportStore.getData();
    const grid = document.getElementById('passport-grid');
    if (grid) {
      grid.innerHTML = '';
      for (const spot of BADE_PASSPORT_SPOTS) {
        const stamped = data.visitedSpotIds.includes(spot.id);
        const div = document.createElement('div');
        div.className = `passport-spot${stamped ? ' stamped' : ''}`;
        div.innerHTML = `
          <strong>${stamped ? '✓ 已集章 · ' : '○ 待探索 · '}${spot.name}</strong>
          <span style="color:#94a3b8">${spot.subtitle}</span>
        `;
        grid.appendChild(div);
      }
    }

    const stats = document.getElementById('passport-stats');
    if (stats) {
      stats.innerHTML = `
        <div class="stat-tile"><span>八德錢包</span><b>NT$ ${data.walletNtd.toLocaleString()}</b></div>
        <div class="stat-tile"><span>護照印章</span><b>${data.visitedSpotIds.length} / ${BADE_PASSPORT_SPOTS.length}</b></div>
        <div class="stat-tile"><span>近距離擦身</span><b>${data.totalNearMisses} 次</b></div>
        <div class="stat-tile"><span>對決勝場 / 測速閃燈</span><b>${data.duelWins} 勝 / ${data.cameraFlashes} 次</b></div>
      `;
    }
  }

  private updateWalletAndBadges(): void {
    const data = this.passportStore.getData();
    const spec = getVehicleSpecById(this.selectedVehicleId);
    const trackTitle = this.selectedTrack === 'danan-guangfeng' ? '大湳廣豐' : '興豐埤塘';
    this.elWallet.textContent = `NT$ ${data.walletNtd.toLocaleString()}`;
    this.elPassportPill.textContent = `護照 ${data.visitedSpotIds.length}/${BADE_PASSPORT_SPOTS.length}`;
    this.elSplashWallet.textContent = `NT$ ${data.walletNtd.toLocaleString()} · 護照 ${data.visitedSpotIds.length}/${BADE_PASSPORT_SPOTS.length}`;
    this.elHubSub.textContent = `${trackTitle} · ${spec.name} · NT$ ${data.walletNtd.toLocaleString()}`;
  }

  private rebuildPlayerVehicleAtCurrentPose(): void {
    const pos = this.playerController
      ? this.playerController.rigidBody.translation()
      : this.currentMap?.startGrid ?? { x: 0, z: 0 };
    const heading = this.lastTelemetry?.headingRad ?? this.currentMap?.startGrid.headingRad ?? 0;
    this.spawnPlayerVehicle(pos.x, pos.z, heading);
    this.pausedNeedsRender = true;
  }

  private spawnPlayerVehicle(x: number, z: number, headingRad: number): void {
    if (this.playerController) {
      try {
        this.physics.world.removeRigidBody(this.playerController.rigidBody);
      } catch {
        // Safe cleanup if world was just reset
      }
    }
    if (this.playerModel) {
      this.scene.remove(this.playerModel.root);
    }

    const spec = getVehicleSpecById(this.selectedVehicleId);
    const model = buildVehicleModel(spec, {
      paintColor: this.customPaintColor,
      plateText: this.plateText,
      streetLegendKit: spec.id === 'bade-street-legend' ? this.streetKit : undefined,
      withSpotlights: true,
    });

    const isLowLight = this.selectedWeather === 'night' || this.selectedWeather === 'rain';
    model.setHeadlights(isLowLight);
    model.setSpotlightsEnabled(this.selectedQuality !== 'low');
    model.setCockpitView(this.chaseCamera.mode === 'cockpit');
    this.scene.add(model.root);

    const ctrl = new VehicleController(this.physics.world, spec, model, x, z, headingRad);
    ctrl.driftTune = this.driftAssist;
    ctrl.surfaceGripMultiplier = this.selectedWeather === 'rain' ? 0.84 : 1.0;

    this.playerModel = model;
    this.playerController = ctrl;
    this.sound.setProfile(spec.soundProfile);
  }

  private async loadTrackAndSession(trackId: TrackId, skipCountdown: boolean): Promise<void> {
    const seq = ++this.loadSeq;
    const base = import.meta.env.BASE_URL || '/';
    const url = `${base}maps/${trackId}.json`;
    const res = await fetch(url);
    const map = (await res.json()) as BadeMapData;
    if (seq !== this.loadSeq) return;

    this.currentMap = map;
    const closedCircuit = this.selectedMode !== 'free-roam';

    // Clear previous world geometry cleanly
    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children[0]);
    }
    if (this.ghostModel) {
      this.scene.remove(this.ghostModel.root);
      this.ghostModel = null;
    }

    this.physics.reset();
    this.physics.addStaticMapColliders(map, closedCircuit);

    const roadRes = buildBadeRoadsAndTerrain(map, closedCircuit);
    const bldgRes = buildBadeBuildings(map);
    const propRes = buildTaiwanStreetProps(map);
    const lmRes = buildBadeLandmarks(map);

    this.roadMaterial = roadRes.roadMaterial;
    this.windowMaterials = bldgRes.windowMaterials;
    this.signMaterials = propRes.signMaterials;
    this.lampBulbMaterial = propRes.lampBulbMaterial;
    this.landmarkEmissives = lmRes.emissiveMaterials;

    this.worldGroup.add(roadRes.group, bldgRes.group, propRes.group, lmRes.group);

    this.playerController = null;
    this.spawnPlayerVehicle(map.startGrid.x, map.startGrid.z, map.startGrid.headingRad);

    // AI opponents only appear during active Race mode
    this.aiManager.clear();
    if (this.selectedMode === 'race') {
      this.aiManager.spawnRacers(map.circuitPath, this.selectedVehicleId, 4);
    }

    // Time-Attack semi-transparent ghost car
    if (this.selectedMode === 'time-attack') {
      const spec = getVehicleSpecById(this.selectedVehicleId);
      const gm = buildVehicleModel(spec, { paintColor: '#38bdf8', plateText: 'GHOST' });
      gm.setGhostOpacity(0.45);
      gm.root.visible = false;
      this.scene.add(gm.root);
      this.ghostModel = gm;
    }

    // v3 Systems setup
    this.trafficManager.spawnTraffic(map, this.selectedQuality === 'low' ? 10 : 22);
    this.trafficManager.setEnabled(this.trafficEnabled);

    this.roadWarden.reset(map);
    this.policeChase.reset(map);
    this.policeChase.setEnabled(this.policeEnabled);

    this.rivals.spawnForMap(map);
    this.rivals.setEnabled(this.rivalsEnabled);

    this.pitStops.buildForMap(map);
    this.minimap.setMap(map);

    this.raceManager.startSession(trackId, this.selectedMode, map.checkpoints, 3);
    if (skipCountdown) {
      this.raceManager.state.phase = 'racing';
    }

    this.syncTrackButtons();
    this.syncModeButtons();
    this.applyWeather(this.selectedWeather);
    this.chaseCamera.reset();
    this.pausedNeedsRender = true;
    this.elFinishModal.classList.add('hidden');
  }

  private triggerHighBeamFlash(): void {
    this.highBeamTimerSec = 0.28;
    this.playerModel?.flashHighBeams(true);
    if (this.lastTelemetry) {
      const res = this.rivals.tryTriggerDuel(this.lastTelemetry.position);
      if (res.started) {
        this.sound.playDuelChime(false);
        this.showToast(`⚡ 高燈約戰開始！對決 ${res.rivalName}`);
      }
    }
  }

  private triggerPitStopInteract(): void {
    if (!this.nearbyPitSpot || !this.playerController) return;
    const spot = this.nearbyPitSpot;
    const res = this.passportStore.stampSpot(spot.id);
    this.playerController.nitroFuel = 100;
    this.sound.playStampChime();
    this.showToast(
      `📍 ${res.isNewStamp ? '全新護照集章' : '驛站補給'}「${spot.name}」 +NT$ ${res.rewardNtd.toLocaleString()} · 氮氣補滿`
    );
    this.updateWalletAndBadges();
    this.renderPassportUi();
  }

  private showToast(msg: string): void {
    this.elToast.textContent = msg;
    this.elToast.classList.remove('hidden');
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.elToast.classList.add('hidden');
    }, 3200);
  }

  private sendQuickChat(index: number): void {
    const text = QUICK_CHATS[index] ?? QUICK_CHATS[0];
    this.sound.playHorn();
    this.multiplayer.sendQuickChat(text, true);
    this.showToast(`${this.nickname}: ${text}`);
  }

  private syncRemoteVehicles(peers: PeerProfile[]): void {
    const peerIds = new Set(peers.map((p) => p.peerId));
    for (const [id, rv] of this.remoteVehicles.entries()) {
      if (!peerIds.has(id)) {
        this.scene.remove(rv.model.root);
        this.remoteVehicles.delete(id);
      }
    }
    for (const p of peers) {
      if (!this.remoteVehicles.has(p.peerId)) {
        const rv = new RemoteVehicle(p);
        this.scene.add(rv.model.root);
        this.remoteVehicles.set(p.peerId, rv);
      }
    }

    const listEl = document.getElementById('peer-list');
    if (listEl) {
      listEl.innerHTML =
        peers.length === 0
          ? '目前無連線車友'
          : peers.map((p) => `<div>• <b>${p.nickname}</b> [${p.plateText}]</div>`).join('');
    }
  }

  private handlePeerState(pkt: PeerStatePacket): void {
    const rv = this.remoteVehicles.get(pkt.peerId);
    if (rv) rv.applyState(pkt);
  }

  private handlePeerQuickChat(pkt: QuickChatPacket): void {
    const rv = this.remoteVehicles.get(pkt.peerId);
    if (rv) rv.showQuickChat(pkt.message);
    if (pkt.horn) this.sound.playHorn();
    this.showToast(`${pkt.nickname}: ${pkt.message}`);
  }

  private updateMultiplayerStatus(status: string, roomCode: string | null): void {
    const statusEl = document.getElementById('multiplayer-status');
    const leaveBtn = document.getElementById('btn-leave-room');
    if (statusEl) statusEl.textContent = status;
    leaveBtn?.classList.toggle('hidden', !roomCode);
  }

  private buildSouvenirPayload(): SouvenirCardPayload {
    const spec = getVehicleSpecById(this.selectedVehicleId);
    const snap = this.roadWarden.getBestSnap();
    const mapTitle = this.currentMap?.title ?? '桃園市八德區';
    return {
      nickname: this.nickname,
      plateText: this.plateText,
      vehicleName: spec.name,
      trackTitle: mapTitle,
      roadName: snap?.roadName ?? this.currentRoadName,
      topSpeedKmh: snap?.recordedKmh ?? Math.round(this.raceManager.state.topSpeedKmh),
      bestLapMs: this.raceManager.state.bestLapMs,
      driftScore: Math.round(this.raceManager.state.driftScore),
      recordedAt: new Date().toLocaleDateString('zh-TW'),
    };
  }

  private downloadSouvenirCard(): void {
    const dataUrl = renderSouvenirCardDataUrl(this.buildSouvenirPayload());
    const preview = document.getElementById('souvenir-preview');
    if (preview) {
      preview.innerHTML = `<img src="${dataUrl}" alt="八德紀念卡" />`;
    }
    const img = document.getElementById('souvenir-img') as HTMLImageElement | null;
    if (img) {
      img.src = dataUrl;
      img.classList.remove('hidden');
    }

    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `formosa-gp-bade-${this.plateText}.png`;
    a.click();
  }

  private stepFrame(dt: number): void {
    this.elapsedSec += dt;

    if (!this.currentMap || !this.playerController || !this.playerModel) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // High-beam auto reset
    if (this.highBeamTimerSec > 0) {
      this.highBeamTimerSec = Math.max(0, this.highBeamTimerSec - dt);
      if (this.highBeamTimerSec === 0) {
        this.playerModel.flashHighBeams(false);
      }
    }

    if (this.comboToastTimer > 0) {
      this.comboToastTimer = Math.max(0, this.comboToastTimer - dt);
      if (this.comboToastTimer === 0) {
        this.elComboPill.classList.add('hidden');
      }
    }

    // Live 3D Splash Orbit Mode
    if (this.inSplash) {
      this.splashOrbitSec += dt;
      if (this.selectedQuality === 'low') {
        this.lowSplashRenderAcc += dt;
        if (this.lowSplashRenderAcc < 0.5) {
          return;
        }
        this.lowSplashRenderAcc = 0;
      }
      const tPos = this.playerController.rigidBody.translation();
      const focus = new THREE.Vector3(tPos.x, tPos.y, tPos.z);
      const r = 16;
      const angle = this.splashOrbitSec * 0.22;
      this.camera.position.set(
        focus.x + Math.sin(angle) * r,
        5.2 + Math.sin(this.splashOrbitSec * 0.4) * 1.1,
        focus.z + Math.cos(angle) * r
      );
      this.camera.lookAt(focus.x, focus.y + 1.2, focus.z);
      this.envManager.update(dt, focus);
      this.trafficManager.update(dt);
      this.rivals.update(dt, focus);
      this.pitStops.update(dt, focus, this.passportStore.getData().visitedSpotIds);
      this.postProcessing.render({
        speedKmh: 45,
        nitroActive: false,
        weather: this.selectedWeather,
        elapsedSec: this.elapsedSec,
      });
      return;
    }

    if (this.isPaused) {
      this.sound.updateEngine(1200, 0, false, false, false);
      this.sound.setSirenActive(false);
      if (this.pausedNeedsRender) {
        this.pausedNeedsRender = false;
        this.postProcessing.render({
          speedKmh: 0,
          nitroActive: false,
          weather: this.selectedWeather,
          elapsedSec: this.elapsedSec,
        });
      }
      return;
    }

    // Active Gameplay Step
    const sampledInput = this.input.sample();
    const allowDrive = this.raceManager.state.phase === 'racing';
    const telemetry = this.playerController.update(dt, sampledInput, allowDrive);
    this.physics.step(dt);
    this.lastTelemetry = telemetry;

    if (telemetry.justShifted) {
      this.sound.playBackfirePop();
    }
    this.sound.updateEngine(
      telemetry.rpm,
      sampledInput.throttle,
      telemetry.isDrifting,
      true,
      telemetry.isNitro
    );

    // Nearest road lookup
    this.currentRoadName = findNearestRoadName(
      this.currentMap,
      telemetry.position.x,
      telemetry.position.z
    );

    // 1. Race / Time-Attack Checkpoint Progression
    const raceStep = this.raceManager.update(
      dt,
      { x: telemetry.position.x, z: telemetry.position.z },
      telemetry.headingRad,
      telemetry.speedKmh,
      telemetry.driftScoreDelta
    );
    if (raceStep.countdownTick !== undefined) {
      this.sound.playCountdownBeep(raceStep.countdownTick === 0);
    }

    if (raceStep.lapCompleted && this.selectedMode !== 'free-roam') {
      this.showToast(`完成單圈！目前最佳 ${formatLapTime(this.raceManager.state.bestLapMs)}`);
    }
    if (raceStep.raceFinished) {
      this.elFinishModal.classList.remove('hidden');
      const finishStats = document.getElementById('finish-stats');
      if (finishStats) {
        finishStats.innerHTML = `
          <div>最佳單圈：<b>${formatLapTime(this.raceManager.state.bestLapMs)}</b></div>
          <div>極速紀錄：<b>${Math.round(this.raceManager.state.topSpeedKmh)} KM/H</b></div>
          <div>甩尾積分：<b>${Math.round(this.raceManager.state.driftScore)}</b></div>
          <div>本場街頭錢包：<b>NT$ ${this.passportStore.getData().walletNtd.toLocaleString()}</b></div>
        `;
      }
    }

    // Time-Attack ghost sync
    if (this.ghostModel) {
      const sample = this.raceManager.getGhostSample(this.raceManager.state.currentLapMs);
      if (sample) {
        this.ghostModel.root.visible = true;
        this.ghostModel.root.position.set(sample.x, 0.05, sample.z);
        this.ghostModel.root.rotation.y = sample.headingRad;
      } else {
        this.ghostModel.root.visible = false;
      }
    }

    // AI racers (race mode)
    const pScore = this.raceManager.getProgressScore({
      x: telemetry.position.x,
      z: telemetry.position.z,
    });
    this.aiManager.update(dt, allowDrive && this.selectedMode === 'race', pScore);

    // 2. Traffic Manager + Near-Miss Combo + Soft Collision
    const trafficRes = this.trafficManager.update(dt, telemetry.position, telemetry.speedKmh);
    this.trafficComboCount = trafficRes.comboCount;
    if (trafficRes.bumped) {
      this.playerController.applySoftRepulsion(trafficRes.pushX, trafficRes.pushZ, 95);
      this.chaseCamera.addShake(0.42);
    }
    if (trafficRes.nearMiss) {
      const nm = trafficRes.nearMiss;
      this.passportStore.addCash(nm.bonusCash);
      this.passportStore.recordNearMiss();
      this.playerController.nitroFuel = Math.min(100, this.playerController.nitroFuel + nm.nitroGain * 100);
      this.sound.playNearMissWhoosh();
      this.elComboPill.textContent = `NEAR MISS ×${nm.combo} · +NT$ ${nm.bonusCash}`;
      this.elComboPill.classList.remove('hidden');
      this.comboToastTimer = 2.6;
      this.updateWalletAndBadges();
    }

    // 3. Road Warden Speed Cameras & Section Average Zones
    const wardenState = this.roadWarden.update(
      dt,
      telemetry.position.x,
      telemetry.position.z,
      telemetry.speedKmh,
      this.currentRoadName
    );
    this.lastWardenState = wardenState;

    const violationSnap = wardenState.snappedThisFrame || wardenState.sectionViolation;
    if (violationSnap) {
      this.sound.playCameraFlash();
      this.passportStore.recordCameraFlash();
      this.elCameraFlash.classList.remove('hidden');
      window.setTimeout(() => this.elCameraFlash.classList.add('hidden'), 650);
      this.showToast(`📸 路守測速 ${violationSnap.roadName} 實測 ${violationSnap.recordedKmh} KM/H！`);
    }

    // 4. Bade Pit Stops
    const visitedIds = this.passportStore.getData().visitedSpotIds;
    this.nearbyPitSpot = this.pitStops.update(dt, telemetry.position, visitedIds);

    // 5. Police Chase System
    const policeState = this.policeChase.update(
      dt,
      telemetry.position,
      telemetry.speedKmh,
      wardenState.currentLimitKmh,
      Boolean(violationSnap),
      this.nearbyPitSpot !== null
    );
    this.lastPoliceHeat = policeState.heatLevel;
    this.sound.setSirenActive(policeState.sirenActive);

    if (policeState.outcomeEvent === 'escaped') {
      this.passportStore.addCash(5000);
      this.showToast('🚨 成功甩開八德警網追緝！賞金 +NT$ 5,000');
      this.updateWalletAndBadges();
    } else if (policeState.outcomeEvent === 'busted') {
      this.passportStore.addCash(-1500);
      this.passportStore.recordBusted();
      this.playerController.resetToSpawn({
        x: telemetry.position.x,
        z: telemetry.position.z,
        headingRad: telemetry.headingRad,
      });
      this.showToast('🚓 遭到警方攔查開單！罰款 -NT$ 1,500');
      this.updateWalletAndBadges();
    }

    // 6. Rival SP Duel System
    const duelState = this.rivals.update(dt, telemetry.position);
    this.lastDuelState = duelState;
    if (duelState.lastOutcome === 'win') {
      this.passportStore.addCash(10000);
      this.passportStore.recordDuelWin();
      this.sound.playDuelChime(true);
      this.showToast(`🏆 擊敗八德勁敵「${duelState.lastRivalName}」！獎金 +NT$ 10,000`);
      this.updateWalletAndBadges();
    } else if (duelState.lastOutcome === 'lose') {
      this.showToast(`💨 被「${duelState.lastRivalName}」拉開距離 · 再次閃大燈可重戰！`);
    }

    // 7. Multiplayer Sync & Remote Vehicle Update
    this.multiplayer.tickSendState(dt, {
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
      progressScore: pScore,
    });

    for (const rv of this.remoteVehicles.values()) {
      rv.update(dt, telemetry.position, this.multiplayer.collisionMode, (dx, dz) => {
        this.playerController?.applySoftRepulsion(dx, dz, 75);
      });
    }

    // 8. VFX Particles, Environment, 3D Cockpit Update & Camera
    const isNightOrNitro =
      this.selectedWeather === 'night' || this.selectedWeather === 'rain' || telemetry.isNitro;
    this.particles.emitTireEffect(
      dt,
      telemetry.position,
      telemetry.quaternion,
      telemetry.headingRad,
      telemetry.isDrifting,
      telemetry.braking,
      this.selectedWeather === 'rain',
      telemetry.speedKmh,
      isNightOrNitro
    );
    this.particles.update(dt);

    if (this.chaseCamera.mode === 'cockpit') {
      this.playerModel.updateCockpit(
        telemetry.speedKmh,
        telemetry.steerAngle,
        telemetry.isNitro,
        wardenState.currentLimitKmh
      );
    }

    const camTargetPos =
      this.chaseCamera.mode === 'cockpit' && !this.input.isLookingBack()
        ? this.playerModel.root.position
        : telemetry.position;
    this.chaseCamera.update(
      dt,
      camTargetPos,
      telemetry.quaternion,
      telemetry.speedKmh,
      telemetry.isNitro,
      this.input.isLookingBack(),
      this.playerModel.cockpitOffsets
    );
    this.envManager.update(dt, telemetry.position);

    // 9. Update HUD & Minimap
    this.updateHud(telemetry, wardenState, policeState, duelState, dt);

    // 10. Render Frame + Post Processing
    if (this.selectedQuality === 'low') {
      this.lowRenderAcc += dt;
      if (this.lowRenderAcc < 0.08) return;
      this.lowRenderAcc = 0;
    }
    this.postProcessing.render({
      speedKmh: telemetry.speedKmh,
      nitroActive: telemetry.isNitro,
      weather: this.selectedWeather,
      elapsedSec: this.elapsedSec,
    });
  }

  private updateHud(
    t: VehicleTelemetry,
    warden: RoadWardenHudState,
    police: { heatLevel: 0 | 1 | 2 | 3; status: string; evadeTimerSec: number; bustProgressSec: number },
    duel: RivalDuelHudState,
    dt: number
  ): void {
    this.elRoadName.textContent = this.currentRoadName;
    this.elSpeed.textContent = String(t.speedKmh);
    this.elGear.textContent = t.speedKmh < 3 ? 'N' : `G${t.gear}`;
    const rpmPct = Math.max(8, Math.min(100, ((t.rpm - 1000) / 7600) * 100));
    this.elRpmFill.style.width = `${rpmPct}%`;
    this.elNitroFill.style.width = `${t.nitroFuel}%`;

    // Countdown banner
    if (this.raceManager.state.phase === 'countdown') {
      const val = Math.ceil(this.raceManager.state.countdownValue);
      this.elCountdown.textContent = val > 0 ? String(val) : 'GO!';
      this.elCountdown.classList.remove('hidden');
    } else {
      this.elCountdown.classList.add('hidden');
    }

    // Lap / Drift readout
    if (this.selectedMode === 'race') {
      this.elLapPos.textContent = `LAP ${this.raceManager.state.lap}/${this.raceManager.state.totalLaps}`;
    } else if (this.selectedMode === 'time-attack') {
      this.elLapPos.textContent = `BEST ${formatLapTime(this.raceManager.state.bestLapMs)}`;
    } else {
      this.elLapPos.textContent = `最高 ${Math.round(this.raceManager.state.topSpeedKmh)} KM/H`;
    }
    this.elLapTime.textContent = formatLapTime(this.raceManager.state.currentLapMs);
    this.elDriftScore.textContent = `甩尾 ${Math.round(this.raceManager.state.driftScore)}`;

    // Road Warden UI
    this.elWardenLimit.textContent = String(warden.currentLimitKmh);
    if (warden.alertLevel !== this.lastWardenAlert) {
      this.lastWardenAlert = warden.alertLevel;
      this.elWardenCard.classList.remove('state-safe', 'state-warn', 'state-danger', 'state-flash');
      this.elWardenCard.classList.add(`state-${warden.alertLevel}`);
    }

    if (warden.nearestCameraDistM !== null) {
      this.elWardenDetail.textContent = `前方 ${warden.nearestCameraDistM}m 固定照相 · 限 ${warden.nearestCameraLimitKmh}`;
    } else {
      this.elWardenDetail.textContent = '巡航監控中 · 八德路段安全';
    }
    if (warden.sectionZoneActive) {
      this.elWardenSection.textContent = `${warden.sectionLabel} 均速 ${Math.round(warden.sectionAvgKmh)}`;
      this.elWardenSection.classList.remove('hidden');
    } else {
      this.elWardenSection.classList.add('hidden');
    }

    // Police Heat UI
    if (police.heatLevel > 0) {
      this.elPolicePanel.classList.remove('hidden');
      this.elPoliceLabel.textContent =
        police.status === 'evading'
          ? `脫離警網中... Lv.${police.heatLevel}`
          : `八德警網追緝 Lv.${police.heatLevel}`;
      const barPct =
        police.status === 'evading'
          ? Math.min(100, (police.evadeTimerSec / 5.5) * 100)
          : Math.min(100, (police.bustProgressSec / 3.2) * 100);
      this.elPoliceBar.style.width = `${barPct}%`;
    } else {
      this.elPolicePanel.classList.add('hidden');
    }

    // SP Duel UI & Rival Prompt
    if (duel.activeDuel) {
      this.elSpPanel.classList.remove('hidden');
      this.elRivalPrompt.classList.add('hidden');
      this.elDuelPlayerName.textContent = this.nickname;
      this.elDuelRivalName.textContent = duel.activeDuel.rivalName;
      const sign = duel.activeDuel.leadMeters >= 0 ? '+' : '';
      this.elDuelLead.textContent = `${sign}${duel.activeDuel.leadMeters}m`;
      this.elDuelPlayerBar.style.width = `${duel.activeDuel.playerSp}%`;
      this.elDuelRivalBar.style.width = `${duel.activeDuel.rivalSp}%`;
    } else {
      this.elSpPanel.classList.add('hidden');
      if (duel.nearbyRival) {
        this.elRivalPrompt.textContent = `發現 ${duel.nearbyRival.name} (${duel.nearbyRival.distanceM}m) · 按 H/Q 閃大燈挑釁`;
        this.elRivalPrompt.classList.remove('hidden');
      } else {
        this.elRivalPrompt.classList.add('hidden');
      }
    }

    // Pit-Stop Interact Prompt
    if (this.nearbyPitSpot) {
      this.elPitPrompt.textContent = `抵達「${this.nearbyPitSpot.name}」· 按 E 打卡領 +NT$ 2,000`;
      this.elPitPrompt.classList.remove('hidden');
      this.elTouchInteract.classList.remove('hidden');
    } else {
      this.elPitPrompt.classList.add('hidden');
      this.elTouchInteract.classList.add('hidden');
    }

    // Minimap Entities
    const entities: MinimapEntity[] = [
      ...this.trafficManager.getMinimapEntities(),
      ...this.pitStops.getMinimapEntities(this.passportStore.getData().visitedSpotIds),
      ...this.rivals.getMinimapEntities(),
      ...this.policeChase.getMinimapEntities(),
    ];
    for (const r of this.aiManager.racers) {
      entities.push({ x: r.position.x, z: r.position.z, color: '#f59e0b', size: 4.5, shape: 'dot' });
    }
    for (const rv of this.remoteVehicles.values()) {
      entities.push({
        x: rv.model.root.position.x,
        z: rv.model.root.position.z,
        color: '#22d3ee',
        size: 5,
        shape: 'ring',
      });
    }

    const nextCp: Point2D | null =
      this.selectedMode !== 'free-roam' && this.currentMap
        ? this.currentMap.checkpoints[this.raceManager.state.nextCheckpointIndex] ?? null
        : null;
    const distHint = this.nearbyPitSpot
      ? this.nearbyPitSpot.name
      : duel.nearbyRival
        ? `${duel.nearbyRival.name} ${duel.nearbyRival.distanceM}m`
        : undefined;

    this.minimapAcc += dt;
    if (this.minimapAcc >= 0.066) {
      this.minimapAcc = 0;
      this.minimap.render(
        { x: t.position.x, z: t.position.z },
        t.headingRad,
        nextCp,
        entities,
        distHint
      );
    }
  }

  private exposeTestApi(): void {
    const win = window as unknown as { __FORMOSA_GP__?: Record<string, unknown> };
    win.__FORMOSA_GP__ = {
      getState: () => ({
        track: this.currentMap?.id ?? this.selectedTrack,
        mode: this.selectedMode,
        weather: this.selectedWeather,
        quality: this.selectedQuality,
        cameraMode: this.chaseCamera.mode,
        inSplash: this.inSplash,
        isPaused: this.isPaused,
        inMenu: this.inSplash || this.isPaused,
        vehicleId: this.selectedVehicleId,
        plateText: this.plateText,
        speedKmh: this.lastTelemetry?.speedKmh ?? 0,
        nitroFuel: Math.round(this.playerController?.nitroFuel ?? 100),
        buildingCount: this.currentMap?.buildings.length ?? 0,
        roomCode: this.multiplayer.roomCode,
        peerCount: this.multiplayer.getPeers().length,
        peersCount: this.multiplayer.getPeers().length,
        walletNtd: this.passportStore.getData().walletNtd,
        passportStamps: this.passportStore.getData().visitedSpotIds.length,
        nearMissCombo: this.trafficComboCount,
        heatLevel: this.lastPoliceHeat,
        activeDuel: Boolean(this.lastDuelState?.activeDuel),
        roadName: this.currentRoadName,
        bestSnap: this.lastWardenState?.bestSnap ?? null,
      }),
      launchNow: () => {
        if (this.inSplash) this.launchDriveFromSplash();
      },
      setCamera: (m: CameraMode) => {
        this.setCameraMode(m);
      },
      setWeather: (w: WeatherMode) => {
        this.applyWeather(w);
      },
      setQuality: (q: QualityPreset) => {
        this.applyQuality(q);
      },
      setSpeedTest: (speedMs: number) => {
        if (!this.playerController) return;
        const h = this.lastTelemetry?.headingRad ?? this.currentMap?.startGrid.headingRad ?? 0;
        this.playerController.rigidBody.setLinvel(
          { x: Math.sin(h) * speedMs, y: 0, z: Math.cos(h) * speedMs },
          true
        );
      },
    };
  }
}

const app = new FormosaGpApp();
void app.start();
