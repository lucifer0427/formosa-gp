import * as THREE from 'three';
import type { BadeMapData, Point2D, TrackId } from '../map/types';
import { getVehicleSpecById } from '../vehicle/VehicleSpecs';
import { buildVehicleModel, type BuiltVehicleModel } from '../vehicle/VehicleModelBuilder';
import type { MinimapEntity } from '../ui/Minimap';

export interface BadeRivalSpec {
  id: string;
  name: string;
  title: string;
  plate: string;
  specId: string;
  color: string;
  neonHex: number;
  cruiseKmh: number;
  duelTopKmh: number;
  spawnIndex: number;
}

export const BADE_RIVALS: Record<TrackId, BadeRivalSpec[]> = {
  'danan-guangfeng': [
    {
      id: 'rival-danan-shadow',
      name: '大湳黑隼',
      title: '介壽夜影領航員',
      plate: 'BAD-7777',
      specId: 'b40-bavaria',
      color: '#0f172a',
      neonHex: 0x38bdf8,
      cruiseKmh: 68,
      duelTopKmh: 152,
      spawnIndex: 12,
    },
    {
      id: 'rival-guangfeng-blaze',
      name: '廣豐赤狐',
      title: '廣豐街區甩尾好手',
      plate: 'TWN-0888',
      specId: 'r8-touge',
      color: '#dc2626',
      neonHex: 0xf97316,
      cruiseKmh: 74,
      duelTopKmh: 168,
      spawnIndex: 38,
    },
  ],
  'bade-pond': [
    {
      id: 'rival-pond-azure',
      name: '埤塘青嵐',
      title: '興豐直線領航員',
      plate: 'TYC-6688',
      specId: 'e7-formosa',
      color: '#0284c7',
      neonHex: 0x22d3ee,
      cruiseKmh: 76,
      duelTopKmh: 175,
      spawnIndex: 10,
    },
    {
      id: 'rival-xingfeng-jade',
      name: '八德翠嵐',
      title: '長興夜跑王',
      plate: 'BAD-9988',
      specId: 'f9-blackforest',
      color: '#059669',
      neonHex: 0x10b981,
      cruiseKmh: 78,
      duelTopKmh: 182,
      spawnIndex: 44,
    },
  ],
};

/**
 * Pure Shutokou-style SP Duel bar solver (unit-tested).
 * Whoever trails by more than 6m drains SP proportional to the gap.
 */
export function stepSpDuelBars(
  playerSp: number,
  rivalSp: number,
  leadMeters: number,
  dt: number
): { playerSp: number; rivalSp: number; outcome: 'ongoing' | 'win' | 'lose' } {
  let nextPlayer = playerSp;
  let nextRival = rivalSp;

  const absLead = Math.abs(leadMeters);
  if (absLead > 6) {
    const drain = Math.min(22, 4.5 + (absLead - 6) * 0.42) * dt;
    if (leadMeters > 0) {
      nextRival = Math.max(0, nextRival - drain);
    } else {
      nextPlayer = Math.max(0, nextPlayer - drain);
    }
  }

  let outcome: 'ongoing' | 'win' | 'lose' = 'ongoing';
  if (nextRival <= 0.001) {
    nextRival = 0;
    outcome = 'win';
  } else if (nextPlayer <= 0.001) {
    nextPlayer = 0;
    outcome = 'lose';
  }

  return {
    playerSp: Number(nextPlayer.toFixed(2)),
    rivalSp: Number(nextRival.toFixed(2)),
    outcome,
  };
}

interface RivalInstance {
  spec: BadeRivalSpec;
  model: BuiltVehicleModel;
  pathIndex: number;
  segmentT: number;
  laneOffset: number;
  speedMs: number;
  x: number;
  z: number;
  yaw: number;
  defeated: boolean;
}

export interface RivalDuelHudState {
  nearbyRival: { id: string; name: string; title: string; distanceM: number } | null;
  activeDuel: {
    rivalId: string;
    rivalName: string;
    rivalTitle: string;
    playerSp: number;
    rivalSp: number;
    leadMeters: number;
  } | null;
  lastOutcome: 'none' | 'win' | 'lose';
  lastRivalName: string;
}

export class RivalDuelSystem {
  private group = new THREE.Group();
  private rivals: RivalInstance[] = [];
  private path: Point2D[] = [];
  private cumDist: number[] = [];
  private totalLen = 1;

  private activeRival: RivalInstance | null = null;
  private playerSp = 100;
  private rivalSp = 100;
  private defeatedIds = new Set<string>();
  private enabled = true;

  constructor(private scene: THREE.Scene) {
    this.group.name = 'RivalDuelGroup';
    this.scene.add(this.group);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
    if (!enabled) {
      this.activeRival = null;
    }
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.rivals = [];
    this.activeRival = null;
  }

  public spawnForMap(map: BadeMapData): void {
    this.clear();
    this.path = map.circuitPath;
    if (this.path.length < 4) return;

    this.cumDist = [0];
    let acc = 0;
    for (let i = 0; i < this.path.length; i++) {
      const a = this.path[i];
      const b = this.path[(i + 1) % this.path.length];
      acc += Math.hypot(b.x - a.x, b.z - a.z);
      this.cumDist.push(acc);
    }
    this.totalLen = Math.max(1, acc);

    const specs = BADE_RIVALS[map.id] ?? BADE_RIVALS['danan-guangfeng'];
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      const vSpec = getVehicleSpecById(spec.specId);
      const model = buildVehicleModel(vSpec, {
        paintColor: spec.color,
        plateText: spec.plate,
        withSpotlights: false,
      });
      model.setHeadlights(true);

      // Add subtle neon underglow bar for street rival identity
      const underglow = new THREE.Mesh(
        new THREE.BoxGeometry(vSpec.width * 0.85, 0.04, vSpec.length * 0.72),
        new THREE.MeshStandardMaterial({
          color: spec.neonHex,
          emissive: spec.neonHex,
          emissiveIntensity: 2.2,
          roughness: 0.2,
        })
      );
      underglow.position.y = 0.08;
      model.bodyGroup.add(underglow);

      const pathIndex = spec.spawnIndex % this.path.length;
      const pt = this.path[pathIndex];
      model.root.position.set(pt.x, 0.02, pt.z);
      this.group.add(model.root);

      this.rivals.push({
        spec,
        model,
        pathIndex,
        segmentT: 0,
        laneOffset: 2.35,
        speedMs: spec.cruiseKmh / 3.6,
        x: pt.x,
        z: pt.z,
        yaw: 0,
        defeated: this.defeatedIds.has(spec.id),
      });
    }
  }

  private getProgressMeters(x: number, z: number): number {
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.path.length; i++) {
      const d = (this.path[i].x - x) ** 2 + (this.path[i].z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    return this.cumDist[bestIdx] ?? 0;
  }

  private computeSignedLead(playerX: number, playerZ: number, r: RivalInstance): number {
    const pS = this.getProgressMeters(playerX, playerZ);
    const rS = (this.cumDist[r.pathIndex] ?? 0) + r.segmentT * 20;
    let diff = pS - rS;
    if (diff > this.totalLen * 0.5) diff -= this.totalLen;
    if (diff < -this.totalLen * 0.5) diff += this.totalLen;
    return diff;
  }

  public tryTriggerDuel(playerPos: THREE.Vector3): { started: boolean; rivalName?: string } {
    if (!this.enabled || this.activeRival || this.rivals.length === 0) {
      return { started: false };
    }

    let closest: RivalInstance | null = null;
    let minD = Infinity;
    for (const r of this.rivals) {
      const d = Math.hypot(r.x - playerPos.x, r.z - playerPos.z);
      if (d < 48 && d < minD) {
        minD = d;
        closest = r;
      }
    }

    if (!closest) return { started: false };
    this.activeRival = closest;
    this.playerSp = 100;
    this.rivalSp = 100;
    return { started: true, rivalName: closest.spec.name };
  }

  public cancelActiveDuel(): void {
    this.activeRival = null;
  }

  public update(dt: number, playerPos: THREE.Vector3): RivalDuelHudState {
    if (!this.enabled || this.path.length < 4) {
      return {
        nearbyRival: null,
        activeDuel: null,
        lastOutcome: 'none',
        lastRivalName: '',
      };
    }

    const n = this.path.length;
    let nearbyRival: RivalDuelHudState['nearbyRival'] = null;
    let closestD = Infinity;

    for (const r of this.rivals) {
      const isDueling = this.activeRival?.spec.id === r.spec.id;
      const lead = isDueling ? this.computeSignedLead(playerPos.x, playerPos.z, r) : 0;

      // Rubber-band competitive duel speed when active
      let targetMs = r.spec.cruiseKmh / 3.6;
      if (isDueling) {
        const duelMax = r.spec.duelTopKmh / 3.6;
        const catchup = THREE.MathUtils.clamp(lead * 0.25, -4.5, 6.0);
        targetMs = Math.max(20, duelMax * 0.85 + catchup);
      }

      r.speedMs += (targetMs - r.speedMs) * Math.min(1, dt * 2.2);

      const nextIdx = (r.pathIndex + 1) % n;
      const p0 = this.path[r.pathIndex];
      const p1 = this.path[nextIdx];
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const len = Math.max(0.5, Math.hypot(dx, dz));

      r.segmentT += (r.speedMs * dt) / len;
      while (r.segmentT >= 1) {
        r.segmentT -= 1;
        r.pathIndex = (r.pathIndex + 1) % n;
      }

      const curP0 = this.path[r.pathIndex];
      const curP1 = this.path[(r.pathIndex + 1) % n];
      const cdx = curP1.x - curP0.x;
      const cdz = curP1.z - curP0.z;
      const clen = Math.max(0.5, Math.hypot(cdx, cdz));
      const nx = -cdz / clen;
      const nz = cdx / clen;

      r.x = curP0.x + cdx * r.segmentT + nx * r.laneOffset;
      r.z = curP0.z + cdz * r.segmentT + nz * r.laneOffset;
      r.yaw = Math.atan2(cdx, cdz);
      r.model.root.position.set(r.x, 0.02, r.z);
      r.model.root.rotation.y = r.yaw;

      for (const w of r.model.wheels) {
        w.rotation.x += r.speedMs * dt * 2.8;
      }

      const d = Math.hypot(r.x - playerPos.x, r.z - playerPos.z);
      if (!this.activeRival && d < 48 && d < closestD) {
        closestD = d;
        nearbyRival = {
          id: r.spec.id,
          name: r.spec.name,
          title: r.spec.title,
          distanceM: Math.round(d),
        };
      }
    }

    let lastOutcome: 'none' | 'win' | 'lose' = 'none';
    let lastRivalName = '';
    let activeDuel: RivalDuelHudState['activeDuel'] = null;

    if (this.activeRival) {
      const lead = this.computeSignedLead(playerPos.x, playerPos.z, this.activeRival);
      const stepped = stepSpDuelBars(this.playerSp, this.rivalSp, lead, dt);
      this.playerSp = stepped.playerSp;
      this.rivalSp = stepped.rivalSp;

      if (stepped.outcome !== 'ongoing') {
        lastOutcome = stepped.outcome;
        lastRivalName = this.activeRival.spec.name;
        if (stepped.outcome === 'win') {
          this.activeRival.defeated = true;
          this.defeatedIds.add(this.activeRival.spec.id);
        }
        this.activeRival = null;
      } else {
        activeDuel = {
          rivalId: this.activeRival.spec.id,
          rivalName: this.activeRival.spec.name,
          rivalTitle: this.activeRival.spec.title,
          playerSp: this.playerSp,
          rivalSp: this.rivalSp,
          leadMeters: Number(lead.toFixed(1)),
        };
      }
    }

    return {
      nearbyRival,
      activeDuel,
      lastOutcome,
      lastRivalName,
    };
  }

  public getMinimapEntities(): MinimapEntity[] {
    if (!this.enabled) return [];
    return this.rivals.map((r) => ({
      x: r.x,
      z: r.z,
      color: this.activeRival?.spec.id === r.spec.id ? '#f43f5e' : '#c084fc',
      size: 5.2,
      shape: 'star',
    }));
  }
}
