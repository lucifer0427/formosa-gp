import * as THREE from 'three';
import type { BadeMapData, Point2D } from '../map/types';
import type { MinimapEntity } from '../ui/Minimap';

export type PoliceStatus = 'idle' | 'pursuit' | 'evading' | 'busted' | 'escaped';

export interface PoliceHeatState {
  heatLevel: 0 | 1 | 2 | 3;
  heatProgress: number;
  status: PoliceStatus;
  evadeTimerSec: number;
  bustProgressSec: number;
  cooldownSec: number;
}

export function createInitialPoliceHeatState(): PoliceHeatState {
  return {
    heatLevel: 0,
    heatProgress: 0,
    status: 'idle',
    evadeTimerSec: 0,
    bustProgressSec: 0,
    cooldownSec: 0,
  };
}

/**
 * Pure police heat progression step (unit-tested).
 */
export function stepPoliceHeat(
  prev: PoliceHeatState,
  params: {
    dt: number;
    speedKmh: number;
    speedLimitKmh: number;
    roadViolation: boolean;
    nearestPoliceDist: number;
    inPitStop: boolean;
  }
): PoliceHeatState {
  const { dt, speedKmh, speedLimitKmh, roadViolation, nearestPoliceDist, inPitStop } = params;
  const next: PoliceHeatState = { ...prev };

  if (next.cooldownSec > 0) {
    next.cooldownSec = Math.max(0, next.cooldownSec - dt);
  }

  // Trigger or escalate heat when breaking road speed limits by >= 30 km/h
  const overspeed = speedKmh - speedLimitKmh;
  if (next.heatLevel === 0) {
    if (next.cooldownSec <= 0 && (roadViolation || overspeed >= 32)) {
      next.heatProgress += (roadViolation ? 0.85 : 0.34) * dt;
      if (next.heatProgress >= 1 || roadViolation) {
        next.heatLevel = 1;
        next.heatProgress = 0.2;
        next.status = 'pursuit';
        next.evadeTimerSec = 0;
        next.bustProgressSec = 0;
      }
    } else {
      next.heatProgress = Math.max(0, next.heatProgress - 0.18 * dt);
    }
    return next;
  }

  // Escalate during ongoing pursuit
  if (roadViolation || overspeed >= 45) {
    next.heatProgress += (roadViolation ? 0.65 : 0.18) * dt;
    if (next.heatProgress >= 1 && next.heatLevel < 3) {
      next.heatLevel = (next.heatLevel + 1) as 1 | 2 | 3;
      next.heatProgress = 0.25;
    }
  }

  // Busted check: cornered near police cruiser at very low speed
  if (nearestPoliceDist < 12.5 && speedKmh < 16 && !inPitStop) {
    next.bustProgressSec += dt;
    next.evadeTimerSec = 0;
    next.status = 'pursuit';
    if (next.bustProgressSec >= 3.2) {
      next.heatLevel = 0;
      next.heatProgress = 0;
      next.bustProgressSec = 0;
      next.evadeTimerSec = 0;
      next.cooldownSec = 10;
      next.status = 'busted';
      return next;
    }
  } else {
    next.bustProgressSec = Math.max(0, next.bustProgressSec - dt * 1.6);
  }

  // Escape check: pull away beyond 155m or pull cleanly into a pit-stop sanctuary
  if (nearestPoliceDist > 155 || inPitStop) {
    next.status = 'evading';
    next.evadeTimerSec += dt * (inPitStop ? 2.2 : 1.0);
    if (next.evadeTimerSec >= 5.5) {
      next.heatLevel = 0;
      next.heatProgress = 0;
      next.bustProgressSec = 0;
      next.evadeTimerSec = 0;
      next.cooldownSec = 10;
      next.status = 'escaped';
    }
  } else {
    next.status = 'pursuit';
    next.evadeTimerSec = Math.max(0, next.evadeTimerSec - dt * 0.7);
  }

  return next;
}

interface PoliceUnit {
  mesh: THREE.Group;
  redLight: THREE.Mesh;
  blueLight: THREE.Mesh;
  x: number;
  z: number;
  yaw: number;
  speedMs: number;
  pathIndex: number;
  laneOffset: number;
}

export class PoliceChaseSystem {
  private group = new THREE.Group();
  private units: PoliceUnit[] = [];
  private path: Point2D[] = [];
  private state: PoliceHeatState = createInitialPoliceHeatState();
  private strobeClock = 0;
  private enabled = true;

  constructor(private scene: THREE.Scene) {
    this.group.name = 'PoliceChaseGroup';
    this.scene.add(this.group);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.resetHeat();
    }
  }

  public reset(map: BadeMapData): void {
    this.clear();
    this.path = map.circuitPath;
    this.state = createInitialPoliceHeatState();
  }

  public resetHeat(): void {
    this.state = createInitialPoliceHeatState();
    for (const u of this.units) {
      this.group.remove(u.mesh);
    }
    this.units = [];
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.units = [];
    this.state = createInitialPoliceHeatState();
  }

  private buildPoliceCruiser(): {
    mesh: THREE.Group;
    redLight: THREE.Mesh;
    blueLight: THREE.Mesh;
  } {
    const g = new THREE.Group();
    const blackMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.25,
      metalness: 0.65,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.28,
      metalness: 0.35,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x090d16,
      roughness: 0.1,
      metalness: 0.85,
    });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.8 });

    // Front & rear black fuselage
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.56, 4.55), blackMat);
    chassis.position.y = 0.52;
    // White police doors & roof
    const whiteDoors = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.54, 1.85), whiteMat);
    whiteDoors.position.set(0, 0.52, 0.05);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.45, 2.15), glassMat);
    cabin.position.set(0, 1.0, -0.1);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.08, 1.75), whiteMat);
    roof.position.set(0, 1.24, -0.12);

    // Lightbar base + alternating LEDs
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.08, 0.26), blackMat);
    barBase.position.set(0, 1.32, -0.02);
    const redLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.12, 0.24),
      new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xef4444,
        emissiveIntensity: 3.5,
      })
    );
    redLight.position.set(-0.29, 1.34, -0.02);
    const blueLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.12, 0.24),
      new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        emissive: 0x3b82f6,
        emissiveIntensity: 3.5,
      })
    );
    blueLight.position.set(0.29, 1.34, -0.02);

    // Bright headlights & taillights
    const hlMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe0f2fe,
      emissiveIntensity: 2.5,
    });
    const tlMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 2.1,
    });
    for (const sx of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.08), hlMat);
      hl.position.set(sx, 0.56, 2.28);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.08), tlMat);
      tl.position.set(sx, 0.58, -2.28);
      g.add(hl, tl);
    }

    const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 12);
    wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [
      [-0.88, 1.42],
      [0.88, 1.42],
      [-0.88, -1.42],
      [0.88, -1.42],
    ]) {
      const w = new THREE.Mesh(wGeo, wheelMat);
      w.position.set(wx, 0.32, wz);
      g.add(w);
    }

    g.add(chassis, whiteDoors, cabin, roof, barBase, redLight, blueLight);
    return { mesh: g, redLight, blueLight };
  }

  private findNearestPathIndex(x: number, z: number): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.path.length; i++) {
      const d = (this.path[i].x - x) ** 2 + (this.path[i].z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  private ensurePoliceUnits(targetCount: number, playerPos: THREE.Vector3): void {
    while (this.units.length < targetCount && this.path.length >= 4) {
      const pIdx = this.findNearestPathIndex(playerPos.x, playerPos.z);
      const offsetSteps = this.units.length === 0 ? -5 : 6;
      const idx = (pIdx + offsetSteps + this.path.length) % this.path.length;
      const pt = this.path[idx];
      const next = this.path[(idx + 1) % this.path.length];
      const built = this.buildPoliceCruiser();
      built.mesh.position.set(pt.x, 0.04, pt.z);
      const yaw = Math.atan2(next.x - pt.x, next.z - pt.z);
      built.mesh.rotation.y = yaw;
      this.group.add(built.mesh);
      this.units.push({
        mesh: built.mesh,
        redLight: built.redLight,
        blueLight: built.blueLight,
        x: pt.x,
        z: pt.z,
        yaw,
        speedMs: 24,
        pathIndex: idx,
        laneOffset: this.units.length % 2 === 0 ? -2.2 : 2.2,
      });
    }
    while (this.units.length > targetCount) {
      const u = this.units.pop()!;
      this.group.remove(u.mesh);
    }
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerSpeedKmh: number,
    speedLimitKmh: number,
    roadViolation: boolean,
    inPitStop: boolean
  ): PoliceHeatState & { sirenActive: boolean; outcomeEvent: 'none' | 'escaped' | 'busted' } {
    this.strobeClock += dt;
    if (!this.enabled || this.path.length < 4) {
      return { ...this.state, sirenActive: false, outcomeEvent: 'none' };
    }

    let nearestDist = Infinity;
    for (const u of this.units) {
      const d = Math.hypot(u.x - playerPos.x, u.z - playerPos.z);
      if (d < nearestDist) nearestDist = d;
    }

    const stepped = stepPoliceHeat(this.state, {
      dt,
      speedKmh: playerSpeedKmh,
      speedLimitKmh,
      roadViolation,
      nearestPoliceDist: nearestDist,
      inPitStop,
    });

    let outcomeEvent: 'none' | 'escaped' | 'busted' = 'none';
    if (stepped.status === 'escaped') {
      outcomeEvent = 'escaped';
      stepped.status = 'idle';
    } else if (stepped.status === 'busted') {
      outcomeEvent = 'busted';
      stepped.status = 'idle';
    }
    this.state = stepped;

    const desiredUnits = this.state.heatLevel === 0 ? 0 : this.state.heatLevel >= 2 ? 2 : 1;
    this.ensurePoliceUnits(desiredUnits, playerPos);

    const strobePhase = Math.floor(this.strobeClock * 9) % 2 === 0;
    const maxChaseMs = 28 + this.state.heatLevel * 6.5;

    for (const u of this.units) {
      const redMat = u.redLight.material as THREE.MeshStandardMaterial;
      const blueMat = u.blueLight.material as THREE.MeshStandardMaterial;
      redMat.emissiveIntensity = strobePhase ? 4.2 : 0.2;
      blueMat.emissiveIntensity = strobePhase ? 0.2 : 4.2;

      // Steer toward player directly if close or follow road corridor
      const toPlayerX = playerPos.x - u.x;
      const toPlayerZ = playerPos.z - u.z;
      const dist = Math.hypot(toPlayerX, toPlayerZ);

      // Respawn ahead if way behind (> 240m) while pursuit is hot
      if (dist > 250 && this.state.status === 'pursuit') {
        const pIdx = this.findNearestPathIndex(playerPos.x, playerPos.z);
        const spawnIdx = (pIdx + 5) % this.path.length;
        u.x = this.path[spawnIdx].x;
        u.z = this.path[spawnIdx].z;
      }

      const targetSpeed = dist > 40 ? maxChaseMs : Math.max(12, (playerSpeedKmh / 3.6) * 1.06);
      u.speedMs += (targetSpeed - u.speedMs) * Math.min(1, dt * 2.5);

      const dirX = toPlayerX / Math.max(0.1, dist);
      const dirZ = toPlayerZ / Math.max(0.1, dist);
      const rightX = -dirZ;
      const rightZ = dirX;
      const lateralFactor = dist > 14 ? u.laneOffset * 0.08 : 0;

      u.x += (dirX + rightX * lateralFactor) * u.speedMs * dt;
      u.z += (dirZ + rightZ * lateralFactor) * u.speedMs * dt;
      u.yaw = Math.atan2(dirX, dirZ);

      u.mesh.position.set(u.x, 0.04, u.z);
      u.mesh.rotation.y = u.yaw;
    }

    return {
      ...this.state,
      sirenActive: this.state.heatLevel > 0,
      outcomeEvent,
    };
  }

  public getMinimapEntities(): MinimapEntity[] {
    if (this.units.length === 0) return [];
    const strobe = Math.floor(this.strobeClock * 6) % 2 === 0;
    return this.units.map((u) => ({
      x: u.x,
      z: u.z,
      color: strobe ? '#ef4444' : '#3b82f6',
      size: 5,
      shape: 'ring',
    }));
  }
}
