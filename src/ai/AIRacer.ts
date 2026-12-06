import * as THREE from 'three';
import type { Point2D } from '../map/types';
import { buildVehicleModel, type BuiltVehicleModel } from '../vehicle/VehicleModelBuilder';
import { VEHICLE_SPECS, type VehicleSpec } from '../vehicle/VehicleSpecs';

export interface AIRacerInstance {
  id: string;
  name: string;
  spec: VehicleSpec;
  model: BuiltVehicleModel;
  pathIndex: number;
  segmentT: number;
  laneOffset: number;
  speedMs: number;
  baseSpeedMs: number;
  lap: number;
  position: THREE.Vector3;
  headingRad: number;
}

export class AIRacerManager {
  public group = new THREE.Group();
  public racers: AIRacerInstance[] = [];
  private circuitPath: Point2D[] = [];

  public spawnRacers(
    circuitPath: Point2D[],
    playerVehicleId: string,
    count = 4
  ): void {
    this.clear();
    this.circuitPath = circuitPath;
    if (circuitPath.length < 4) return;

    const candidates = VEHICLE_SPECS.filter((v) => v.id !== playerVehicleId);
    const aiNames = ['八德阿豪', '大湳小美', '埤塘車神', '桃園傑哥', '介壽阿明'];

    for (let i = 0; i < count; i++) {
      const spec = candidates[i % candidates.length];
      const model = buildVehicleModel(spec, {
        paintColor: spec.defaultColor,
        plateText: spec.defaultPlate,
        streetLegendKit: i % 2 === 0 ? 'taxi' : 'keitruck',
      });
      const laneOffset = (i % 2 === 0 ? -1 : 1) * 3.4;
      const startIdx = (circuitPath.length - 1 - Math.floor(i / 2)) % circuitPath.length;
      const p = circuitPath[startIdx];
      const next = circuitPath[(startIdx + 1) % circuitPath.length];
      const heading = Math.atan2(next.x - p.x, next.z - p.z);
      const nx = -Math.cos(heading);
      const nz = Math.sin(heading);

      const x = p.x + nx * laneOffset;
      const z = p.z + nz * laneOffset;
      model.root.position.set(x, 0.05, z);
      model.root.rotation.y = heading;
      this.group.add(model.root);

      this.racers.push({
        id: `ai-${i}`,
        name: aiNames[i % aiNames.length],
        spec,
        model,
        pathIndex: startIdx,
        segmentT: 0,
        laneOffset,
        speedMs: 0,
        baseSpeedMs: 36 + i * 2.4, // ~130-165 km/h balanced Sim-cade pace
        lap: 1,
        position: new THREE.Vector3(x, 0.05, z),
        headingRad: heading,
      });
    }
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.racers = [];
  }

  public setHeadlights(on: boolean): void {
    for (const r of this.racers) r.model.setHeadlights(on);
  }

  public update(dt: number, racingActive: boolean, playerProgressScore: number): void {
    if (!racingActive || this.circuitPath.length < 4) return;
    const n = this.circuitPath.length;

    for (const r of this.racers) {
      const curr = this.circuitPath[r.pathIndex];
      const next = this.circuitPath[(r.pathIndex + 1) % n];
      const next2 = this.circuitPath[(r.pathIndex + 2) % n];

      const dx = next.x - curr.x;
      const dz = next.z - curr.z;
      const segLen = Math.max(0.5, Math.hypot(dx, dz));

      // Corner anticipation slowdown
      const dx2 = next2.x - next.x;
      const dz2 = next2.z - next.z;
      const len2 = Math.max(0.5, Math.hypot(dx2, dz2));
      const dot = (dx * dx2 + dz * dz2) / (segLen * len2);
      const cornerFactor = dot < 0.85 ? 0.72 : 1.0;

      // Gentle rubber-banding to keep races exciting
      const aiProgress = r.lap * n * 1000 + r.pathIndex * 1000;
      const delta = playerProgressScore - aiProgress;
      const rubberBand = Math.max(0.84, Math.min(1.18, 1 + delta / 22000));

      const targetSpeed = r.baseSpeedMs * cornerFactor * rubberBand;
      r.speedMs += (targetSpeed - r.speedMs) * Math.min(1, dt * 1.8);

      r.segmentT += (r.speedMs * dt) / segLen;
      while (r.segmentT >= 1) {
        r.segmentT -= 1;
        const prevIdx = r.pathIndex;
        r.pathIndex = (r.pathIndex + 1) % n;
        if (r.pathIndex < prevIdx) r.lap += 1;
      }

      const a = this.circuitPath[r.pathIndex];
      const b = this.circuitPath[(r.pathIndex + 1) % n];
      const segDx = b.x - a.x;
      const segDz = b.z - a.z;
      const len = Math.max(0.5, Math.hypot(segDx, segDz));
      const nx = -segDz / len;
      const nz = segDx / len;

      const x = a.x + segDx * r.segmentT + nx * r.laneOffset;
      const z = a.z + segDz * r.segmentT + nz * r.laneOffset;
      const targetHeading = Math.atan2(segDx, segDz);

      r.position.set(x, 0.05, z);
      r.headingRad = targetHeading;
      r.model.root.position.copy(r.position);
      r.model.root.rotation.y = targetHeading;
      r.model.setBraking(cornerFactor < 0.8);

      for (const w of r.model.wheels) {
        w.rotation.x += (r.speedMs / 0.35) * dt;
      }
    }
  }
}
