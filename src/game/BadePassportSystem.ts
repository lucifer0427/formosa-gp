import * as THREE from 'three';
import type { BadeMapData, TrackId } from '../map/types';
import type { MinimapEntity } from '../ui/Minimap';

export interface PassportSpotSpec {
  id: string;
  mapId: TrackId;
  name: string;
  subtitle: string;
  roadName: string;
  checkpointIndex: number;
  x: number;
  z: number;
}

export const BADE_PASSPORT_SPOTS: PassportSpotSpec[] = [
  {
    id: 'bade-guangfeng-mall',
    mapId: 'danan-guangfeng',
    name: '大湳星光商業站',
    subtitle: '介壽路一段 · 商業旗艦補給點',
    roadName: '介壽路一段',
    checkpointIndex: 1,
    x: 119.6,
    z: 99.01,
  },
  {
    id: 'bade-ecological-park',
    mapId: 'danan-guangfeng',
    name: '廣豐生態公園站',
    subtitle: '廣豐路 · 八德綠意休憩站',
    roadName: '廣豐路',
    checkpointIndex: 6,
    x: -290.3,
    z: -325.17,
  },
  {
    id: 'bade-danan-station',
    mapId: 'danan-guangfeng',
    name: '義勇大湳街站',
    subtitle: '義勇街 · 在地人文市集補給點',
    roadName: '義勇街',
    checkpointIndex: 11,
    x: -191.74,
    z: 322.83,
  },
  {
    id: 'bade-pond-pavilion',
    mapId: 'bade-pond',
    name: '八德埤塘景觀站',
    subtitle: '興豐路埤塘段 · 水岸觀景打卡站',
    roadName: '興豐路（埤塘段）',
    checkpointIndex: 4,
    x: 1098.86,
    z: -746.28,
  },
  {
    id: 'bade-fengde-plaza',
    mapId: 'bade-pond',
    name: '豐德重劃區站',
    subtitle: '豐德路 · 八德新都心停靠區',
    roadName: '豐德路',
    checkpointIndex: 9,
    x: 555.19,
    z: 434.15,
  },
  {
    id: 'bade-night-market',
    mapId: 'bade-pond',
    name: '八德觀光夜市站',
    subtitle: '長興路夜市段 · 霓虹宵夜驛站',
    roadName: '長興路（夜市段）',
    checkpointIndex: 14,
    x: -610.68,
    z: 284.83,
  },
];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface PassportProgressData {
  walletNtd: number;
  visitedSpotIds: string[];
  totalNearMisses: number;
  duelWins: number;
  bustedCount: number;
  cameraFlashes: number;
}

const DEFAULT_PASSPORT_DATA: PassportProgressData = {
  walletNtd: 3000,
  visitedSpotIds: [],
  totalNearMisses: 0,
  duelWins: 0,
  bustedCount: 0,
  cameraFlashes: 0,
};

export const PASSPORT_STORAGE_KEY = 'formosa_gp_v3_passport';

export class PassportStore {
  private data: PassportProgressData;

  constructor(private storage?: StorageLike | null) {
    if (this.storage === undefined && typeof window !== 'undefined') {
      try {
        this.storage = window.localStorage;
      } catch {
        this.storage = null;
      }
    }
    this.data = this.load();
  }

  private load(): PassportProgressData {
    if (!this.storage) return { ...DEFAULT_PASSPORT_DATA, visitedSpotIds: [] };
    try {
      const raw = this.storage.getItem(PASSPORT_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PASSPORT_DATA, visitedSpotIds: [] };
      const parsed = JSON.parse(raw) as Partial<PassportProgressData>;
      return {
        walletNtd: typeof parsed.walletNtd === 'number' ? Math.max(0, parsed.walletNtd) : 3000,
        visitedSpotIds: Array.isArray(parsed.visitedSpotIds) ? [...parsed.visitedSpotIds] : [],
        totalNearMisses: typeof parsed.totalNearMisses === 'number' ? parsed.totalNearMisses : 0,
        duelWins: typeof parsed.duelWins === 'number' ? parsed.duelWins : 0,
        bustedCount: typeof parsed.bustedCount === 'number' ? parsed.bustedCount : 0,
        cameraFlashes: typeof parsed.cameraFlashes === 'number' ? parsed.cameraFlashes : 0,
      };
    } catch {
      return { ...DEFAULT_PASSPORT_DATA, visitedSpotIds: [] };
    }
  }

  private save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(PASSPORT_STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota errors
    }
  }

  public getData(): PassportProgressData {
    return { ...this.data, visitedSpotIds: [...this.data.visitedSpotIds] };
  }

  public addCash(amountNtd: number): number {
    this.data.walletNtd = Math.max(0, Math.round(this.data.walletNtd + amountNtd));
    this.save();
    return this.data.walletNtd;
  }

  public recordNearMiss(): void {
    this.data.totalNearMisses += 1;
    this.save();
  }

  public recordDuelWin(): void {
    this.data.duelWins += 1;
    this.save();
  }

  public recordBusted(): void {
    this.data.bustedCount += 1;
    this.save();
  }

  public recordCameraFlash(): void {
    this.data.cameraFlashes += 1;
    this.save();
  }

  public stampSpot(spotId: string): { isNewStamp: boolean; rewardNtd: number; visitedCount: number } {
    const isNewStamp = !this.data.visitedSpotIds.includes(spotId);
    if (isNewStamp) {
      this.data.visitedSpotIds.push(spotId);
    }
    const rewardNtd = isNewStamp ? 2000 : 500;
    this.data.walletNtd += rewardNtd;
    this.save();
    return {
      isNewStamp,
      rewardNtd,
      visitedCount: this.data.visitedSpotIds.length,
    };
  }
}

interface PitStopVisual {
  spec: PassportSpotSpec;
  worldX: number;
  worldZ: number;
  ringMesh: THREE.Mesh;
  crystalMesh: THREE.Mesh;
  beamMesh: THREE.Mesh;
}

export class BadePitStopRenderer {
  private group = new THREE.Group();
  private visuals: PitStopVisual[] = [];
  private animClock = 0;

  constructor(private scene: THREE.Scene) {
    this.group.name = 'BadePitStopGroup';
    this.scene.add(this.group);
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.visuals = [];
  }

  public buildForMap(map: BadeMapData): void {
    this.clear();
    const spots = BADE_PASSPORT_SPOTS.filter((s) => s.mapId === map.id);
    for (const spot of spots) {
      const cp = map.checkpoints[spot.checkpointIndex];
      let wx = spot.x;
      let wz = spot.z;
      if (cp) {
        const len = Math.max(0.1, Math.hypot(cp.dirX, cp.dirZ));
        const nx = -cp.dirZ / len;
        const nz = cp.dirX / len;
        // Position cleanly on the roadside curb/shoulder inside barrier containment
        wx = cp.x + nx * 6.0;
        wz = cp.z + nz * 6.0;
      }

      const ringGeo = new THREE.CylinderGeometry(3.8, 3.8, 0.14, 28, 1, true);
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 2.0,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.position.set(wx, 0.12, wz);

      const beamGeo = new THREE.CylinderGeometry(0.18, 1.8, 18, 16, 1, true);
      const beamMat = new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beamMesh = new THREE.Mesh(beamGeo, beamMat);
      beamMesh.position.set(wx, 9.0, wz);

      const crystalGeo = new THREE.OctahedronGeometry(0.85, 0);
      const crystalMat = new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x10b981,
        emissiveIntensity: 2.2,
        roughness: 0.15,
        metalness: 0.5,
      });
      const crystalMesh = new THREE.Mesh(crystalGeo, crystalMat);
      crystalMesh.position.set(wx, 2.8, wz);

      this.group.add(ringMesh, beamMesh, crystalMesh);
      this.visuals.push({
        spec: spot,
        worldX: wx,
        worldZ: wz,
        ringMesh,
        crystalMesh,
        beamMesh,
      });
    }
  }

  public update(dt: number, playerPos: THREE.Vector3, visitedIds: string[]): PassportSpotSpec | null {
    this.animClock += dt;
    let nearby: PassportSpotSpec | null = null;

    for (const v of this.visuals) {
      const visited = visitedIds.includes(v.spec.id);
      const hex = visited ? 0x38bdf8 : 0x10b981;
      (v.ringMesh.material as THREE.MeshStandardMaterial).color.setHex(hex);
      (v.ringMesh.material as THREE.MeshStandardMaterial).emissive.setHex(hex);
      (v.crystalMesh.material as THREE.MeshStandardMaterial).color.setHex(hex);
      (v.crystalMesh.material as THREE.MeshStandardMaterial).emissive.setHex(hex);
      (v.beamMesh.material as THREE.MeshBasicMaterial).color.setHex(hex);

      v.crystalMesh.rotation.y += dt * 1.4;
      v.crystalMesh.position.y = 2.8 + Math.sin(this.animClock * 2.5) * 0.35;

      const d = Math.hypot(playerPos.x - v.worldX, playerPos.z - v.worldZ);
      if (d < 8.5 && !nearby) {
        nearby = v.spec;
      }
    }
    return nearby;
  }

  public getMinimapEntities(visitedIds: string[]): MinimapEntity[] {
    return this.visuals.map((v) => ({
      x: v.worldX,
      z: v.worldZ,
      color: visitedIds.includes(v.spec.id) ? '#38bdf8' : '#10b981',
      size: 5.0,
      shape: 'star',
    }));
  }
}
