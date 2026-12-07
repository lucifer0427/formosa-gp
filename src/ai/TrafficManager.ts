import * as THREE from 'three';
import type { BadeMapData, Point2D } from '../map/types';
import type { MinimapEntity } from '../ui/Minimap';

export type TrafficVehicleClass = 'scooter' | 'sedan' | 'suv' | 'bus' | 'truck';

export interface NearMissEvent {
  classType: TrafficVehicleClass;
  speedKmh: number;
  clearanceM: number;
  combo: number;
  bonusCash: number;
  nitroGain: number;
}

export interface TrafficStepResult {
  nearMiss: NearMissEvent | null;
  bumped: boolean;
  comboCount: number;
  comboTimerSec: number;
  pushX: number;
  pushZ: number;
}

/**
 * Pure reward calculation for near-miss high-speed overtakes (unit-tested).
 */
export function computeNearMissReward(
  speedKmh: number,
  combo: number
): { bonusCash: number; nitroGain: number } {
  const clampedCombo = Math.max(1, Math.min(10, Math.round(combo)));
  const speedBonus = Math.max(0, Math.round((speedKmh - 75) * 4));
  const bonusCash = Math.min(4000, (120 + speedBonus) * clampedCombo);
  const nitroGain = Number(Math.min(0.3, 0.08 + clampedCombo * 0.016).toFixed(3));
  return { bonusCash, nitroGain };
}

interface TrafficAgent {
  classType: TrafficVehicleClass;
  mesh: THREE.Group;
  blinkerLeft: THREE.Mesh;
  blinkerRight: THREE.Mesh;
  pathIndex: number;
  segmentT: number;
  direction: 1 | -1;
  laneOffset: number;
  targetLaneOffset: number;
  laneSwitchTimer: number;
  speedMs: number;
  halfWidth: number;
  halfLength: number;
  nearMissCooldown: number;
  bumpCooldown: number;
  x: number;
  z: number;
  yaw: number;
}

const SEDAN_COLORS = [0xf8fafc, 0x94a3b8, 0x1e293b, 0xfacc15, 0xdc2626, 0x2563eb];
const SUV_COLORS = [0x334155, 0xe2e8f0, 0x0f172a, 0x1e3a8a, 0x475569];
const SCOOTER_COLORS = [0xf8fafc, 0x38bdf8, 0xef4444, 0x334155, 0xf59e0b, 0x10b981];

export class TrafficManager {
  private group = new THREE.Group();
  private agents: TrafficAgent[] = [];
  private path: Point2D[] = [];
  private enabled = true;
  private comboCount = 0;
  private comboTimerSec = 0;
  private animClock = 0;

  private readonly blinkerGeo = new THREE.BoxGeometry(0.16, 0.12, 0.14);
  private readonly blinkerOffMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0,
  });
  private readonly blinkerOnMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 2.2,
  });
  private readonly sharedGlassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.14,
    metalness: 0.78,
  });
  private readonly sharedWheelMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.85,
  });
  private readonly sharedHeadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfef08a,
    emissiveIntensity: 2.0,
  });
  private readonly sharedTailMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 1.9,
  });
  private readonly busOrangeMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.45,
    metalness: 0.2,
  });
  private readonly busWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.42,
    metalness: 0.15,
  });
  private readonly busAcMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.55 });
  private readonly busLedMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.8,
  });
  private readonly truckCabMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    roughness: 0.38,
    metalness: 0.35,
  });
  private readonly truckBoxMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.5,
    metalness: 0.1,
  });
  private readonly busWheelGeo = (() => {
    const g = new THREE.CylinderGeometry(0.46, 0.46, 0.3, 12);
    g.rotateZ(Math.PI / 2);
    return g;
  })();
  private readonly truckWheelGeo = (() => {
    const g = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 12);
    g.rotateZ(Math.PI / 2);
    return g;
  })();
  private readonly carPaintCache = new Map<number, THREE.MeshStandardMaterial>();

  constructor(private scene: THREE.Scene) {
    this.group.name = 'TrafficGroup';
    this.scene.add(this.group);
  }

  private getCarPaintMat(color: number): THREE.MeshStandardMaterial {
    let mat = this.carPaintCache.get(color);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color, roughness: 0.36, metalness: 0.45 });
      this.carPaintCache.set(color, mat);
    }
    return mat;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
    if (!enabled) {
      this.comboCount = 0;
      this.comboTimerSec = 0;
    }
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.agents = [];
    this.comboCount = 0;
    this.comboTimerSec = 0;
  }

  public spawnTraffic(map: BadeMapData, count = 22): void {
    this.clear();
    this.path = map.circuitPath;
    if (this.path.length < 4) return;

    const classDistribution: TrafficVehicleClass[] = [
      'scooter',
      'scooter',
      'scooter',
      'scooter',
      'sedan',
      'sedan',
      'sedan',
      'sedan',
      'suv',
      'suv',
      'bus',
      'truck',
    ];

    for (let i = 0; i < count; i++) {
      const classType = classDistribution[i % classDistribution.length];
      const built = this.createTrafficMesh(classType, i);
      const direction: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const laneOffset = this.pickLaneOffset(classType, i);

      // Avoid spawning right on top of the start grid at index 0
      const rawIndex = Math.floor(((i + 1) / (count + 1)) * this.path.length);
      const pathIndex = Math.max(2, Math.min(this.path.length - 2, rawIndex));

      const speedMs = this.pickSpeedMs(classType, i);
      const agent: TrafficAgent = {
        classType,
        mesh: built.mesh,
        blinkerLeft: built.blinkerLeft,
        blinkerRight: built.blinkerRight,
        pathIndex,
        segmentT: (i * 0.37) % 1,
        direction,
        laneOffset,
        targetLaneOffset: laneOffset,
        laneSwitchTimer: 4 + (i % 7) * 1.6,
        speedMs,
        halfWidth: built.halfWidth,
        halfLength: built.halfLength,
        nearMissCooldown: 0,
        bumpCooldown: 0,
        x: 0,
        z: 0,
        yaw: 0,
      };
      this.group.add(built.mesh);
      this.agents.push(agent);
    }
  }

  private pickLaneOffset(classType: TrafficVehicleClass, seed: number): number {
    if (classType === 'scooter') return 5.0 + (seed % 3) * 0.45; // Outer scooter lane
    if (classType === 'bus' || classType === 'truck') return 4.3;
    return seed % 3 === 0 ? 2.15 : 4.15;
  }

  private pickSpeedMs(classType: TrafficVehicleClass, seed: number): number {
    switch (classType) {
      case 'scooter':
        return 10.5 + (seed % 4) * 1.4; // 38-53 km/h
      case 'bus':
        return 9.8 + (seed % 3) * 1.1; // 35-43 km/h
      case 'truck':
        return 11.0 + (seed % 3) * 1.3; // 40-49 km/h
      case 'suv':
        return 13.5 + (seed % 4) * 1.6; // 49-66 km/h
      case 'sedan':
      default:
        return 13.0 + (seed % 5) * 1.7; // 47-71 km/h
    }
  }

  private createTrafficMesh(
    classType: TrafficVehicleClass,
    seed: number
  ): {
    mesh: THREE.Group;
    blinkerLeft: THREE.Mesh;
    blinkerRight: THREE.Mesh;
    halfWidth: number;
    halfLength: number;
  } {
    if (classType === 'scooter') {
      return this.buildScooter(seed);
    }
    if (classType === 'bus') {
      return this.buildBus();
    }
    if (classType === 'truck') {
      return this.buildTruck();
    }
    return this.buildCar(classType, seed);
  }

  private createBlinkers(width: number, height: number, length: number): {
    blinkerLeft: THREE.Mesh;
    blinkerRight: THREE.Mesh;
  } {
    const geo = this.blinkerGeo;
    const leftMat = this.blinkerOffMat;
    const rightMat = this.blinkerOffMat;
    const blinkerLeft = new THREE.Mesh(geo, leftMat);
    blinkerLeft.position.set(width * 0.46, height, -length * 0.49);
    const blinkerRight = new THREE.Mesh(geo, rightMat);
    blinkerRight.position.set(-width * 0.46, height, -length * 0.49);
    return { blinkerLeft, blinkerRight };
  }

  private buildCar(
    classType: 'sedan' | 'suv',
    seed: number
  ): {
    mesh: THREE.Group;
    blinkerLeft: THREE.Mesh;
    blinkerRight: THREE.Mesh;
    halfWidth: number;
    halfLength: number;
  } {
    const g = new THREE.Group();
    const isSuv = classType === 'suv';
    const width = isSuv ? 1.88 : 1.76;
    const length = isSuv ? 4.45 : 4.25;
    const palette = isSuv ? SUV_COLORS : SEDAN_COLORS;
    const color = palette[seed % palette.length];
    const isTaxi = !isSuv && color === 0xfacc15;

    const bodyMat = this.getCarPaintMat(color);
    const glassMat = this.sharedGlassMat;
    const wheelMat = this.sharedWheelMat;

    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(width, isSuv ? 0.72 : 0.56, length),
      bodyMat
    );
    chassis.position.y = isSuv ? 0.64 : 0.52;
    g.add(chassis);

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.84, isSuv ? 0.58 : 0.44, isSuv ? 2.55 : 2.1),
      glassMat
    );
    cabin.position.set(0, isSuv ? 1.24 : 0.98, isSuv ? -0.15 : -0.1);
    g.add(cabin);

    if (isTaxi) {
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.16, 0.22),
        new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: 0xfacc15,
          emissiveIntensity: 1.4,
        })
      );
      sign.position.set(0, 1.28, 0.1);
      g.add(sign);
    }

    const headMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfef9c3,
      emissiveIntensity: 2.0,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.85,
    });
    for (const sx of [-width * 0.34, width * 0.34]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.08), headMat);
      hl.position.set(sx, isSuv ? 0.68 : 0.54, length * 0.5);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.08), tailMat);
      tl.position.set(sx, isSuv ? 0.72 : 0.58, -length * 0.5);
      g.add(hl, tl);
    }

    const wGeo = new THREE.CylinderGeometry(isSuv ? 0.34 : 0.3, isSuv ? 0.34 : 0.3, 0.22, 12);
    wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [
      [-width * 0.48, length * 0.31],
      [width * 0.48, length * 0.31],
      [-width * 0.48, -length * 0.31],
      [width * 0.48, -length * 0.31],
    ]) {
      const w = new THREE.Mesh(wGeo, wheelMat);
      w.position.set(wx, isSuv ? 0.34 : 0.3, wz);
      g.add(w);
    }

    const { blinkerLeft, blinkerRight } = this.createBlinkers(width, 0.66, length);
    g.add(blinkerLeft, blinkerRight);
    return {
      mesh: g,
      blinkerLeft,
      blinkerRight,
      halfWidth: width * 0.5,
      halfLength: length * 0.5,
    };
  }

  private buildBus(): {
    mesh: THREE.Group;
    blinkerLeft: THREE.Mesh;
    blinkerRight: THREE.Mesh;
    halfWidth: number;
    halfLength: number;
  } {
    const g = new THREE.Group();
    const width = 2.38;
    const length = 8.6;
    const orangeMat = this.busOrangeMat;
    const whiteMat = this.busWhiteMat;
    const glassMat = this.sharedGlassMat;

    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(width, 1.35, length), orangeMat);
    lowerBody.position.y = 1.05;
    const upperBody = new THREE.Mesh(new THREE.BoxGeometry(width - 0.06, 1.35, length - 0.12), whiteMat);
    upperBody.position.y = 2.35;
    const windowStrip = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.02, 0.92, length - 0.4),
      glassMat
    );
    windowStrip.position.y = 2.22;
    const roofAc = new THREE.Mesh(
      new THREE.BoxGeometry(1.35, 0.28, 3.2),
      this.busAcMat
    );
    roofAc.position.set(0, 3.16, -0.4);
    const ledSign = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.24, 0.08),
      this.busLedMat
    );
    ledSign.position.set(0, 2.78, length * 0.5 - 0.02);

    const headMat = this.sharedHeadMat;
    const tailMat = this.sharedTailMat;
    for (const sx of [-0.88, 0.88]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), headMat);
      hl.position.set(sx, 0.78, length * 0.5);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.08), tailMat);
      tl.position.set(sx, 1.15, -length * 0.5);
      g.add(hl, tl);
    }

    const wGeo = this.busWheelGeo;
    const wheelMat = this.sharedWheelMat;
    for (const [wx, wz] of [
      [-1.08, 2.7],
      [1.08, 2.7],
      [-1.08, -2.5],
      [1.08, -2.5],
    ]) {
      const w = new THREE.Mesh(wGeo, wheelMat);
      w.position.set(wx, 0.46, wz);
      g.add(w);
    }

    g.add(lowerBody, upperBody, windowStrip, roofAc, ledSign);
    const { blinkerLeft, blinkerRight } = this.createBlinkers(width, 0.95, length);
    g.add(blinkerLeft, blinkerRight);
    return {
      mesh: g,
      blinkerLeft,
      blinkerRight,
      halfWidth: width * 0.5,
      halfLength: length * 0.5,
    };
  }

  private buildTruck(): {
    mesh: THREE.Group;
    blinkerLeft: THREE.Mesh;
    blinkerRight: THREE.Mesh;
    halfWidth: number;
    halfLength: number;
  } {
    const g = new THREE.Group();
    const width = 1.95;
    const length = 5.4;
    const cabMat = this.truckCabMat;
    const boxMat = this.truckBoxMat;
    const glassMat = this.sharedGlassMat;

    const cab = new THREE.Mesh(new THREE.BoxGeometry(width - 0.14, 1.42, 1.55), cabMat);
    cab.position.set(0, 1.08, length * 0.5 - 0.85);
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(width - 0.22, 0.62, 0.12), glassMat);
    windshield.position.set(0, 1.38, length * 0.5 - 0.1);
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(width, 1.78, 3.55), boxMat);
    cargo.position.set(0, 1.36, -0.78);

    const headMat = this.sharedHeadMat;
    const tailMat = this.sharedTailMat;
    for (const sx of [-0.72, 0.72]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.08), headMat);
      hl.position.set(sx, 0.68, length * 0.5);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.08), tailMat);
      tl.position.set(sx, 0.62, -length * 0.5 + 0.12);
      g.add(hl, tl);
    }

    const wGeo = this.truckWheelGeo;
    const wheelMat = this.sharedWheelMat;
    for (const [wx, wz] of [
      [-0.86, 1.75],
      [0.86, 1.75],
      [-0.86, -1.65],
      [0.86, -1.65],
    ]) {
      const w = new THREE.Mesh(wGeo, wheelMat);
      w.position.set(wx, 0.36, wz);
      g.add(w);
    }

    g.add(cab, windshield, cargo);
    const { blinkerLeft, blinkerRight } = this.createBlinkers(width, 0.64, length - 0.2);
    g.add(blinkerLeft, blinkerRight);
    return {
      mesh: g,
      blinkerLeft,
      blinkerRight,
      halfWidth: width * 0.5,
      halfLength: length * 0.5,
    };
  }

  private buildScooter(seed: number): {
    mesh: THREE.Group;
    blinkerLeft: THREE.Mesh;
    blinkerRight: THREE.Mesh;
    halfWidth: number;
    halfLength: number;
  } {
    const g = new THREE.Group();
    const color = SCOOTER_COLORS[seed % SCOOTER_COLORS.length];
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.4 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.78 });

    const wheelGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.12, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const fWheel = new THREE.Mesh(wheelGeo, darkMat);
    fWheel.position.set(0, 0.22, 0.55);
    const rWheel = new THREE.Mesh(wheelGeo, darkMat);
    rWheel.position.set(0, 0.22, -0.58);
    g.add(fWheel, rWheel);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 1.35), mat);
    deck.position.set(0, 0.48, -0.05);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.62, 0.28), mat);
    shield.position.set(0, 0.72, 0.52);
    shield.rotation.x = -0.18;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.65), darkMat);
    seat.position.set(0, 0.71, -0.22);
    const handlebar = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 0.1), darkMat);
    handlebar.position.set(0, 1.05, 0.46);
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.12, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfef9c3, emissiveIntensity: 2.1 })
    );
    head.position.set(0, 0.88, 0.65);
    const tail = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.1, 0.06),
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.8 })
    );
    tail.position.set(0, 0.68, -0.74);

    const rider = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.68, 0.36),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 })
    );
    rider.position.set(0, 1.08, -0.18);
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25 })
    );
    helmet.position.set(0, 1.54, -0.12);
    g.add(deck, shield, seat, handlebar, head, tail, rider, helmet);

    const { blinkerLeft, blinkerRight } = this.createBlinkers(0.56, 0.68, 1.5);
    g.add(blinkerLeft, blinkerRight);
    return { mesh: g, blinkerLeft, blinkerRight, halfWidth: 0.36, halfLength: 0.85 };
  }

  public update(
    dt: number,
    playerPos?: THREE.Vector3,
    playerSpeedKmh = 0
  ): TrafficStepResult {
    this.animClock += dt;
    if (this.comboTimerSec > 0) {
      this.comboTimerSec = Math.max(0, this.comboTimerSec - dt);
      if (this.comboTimerSec === 0) {
        this.comboCount = 0;
      }
    }

    const result: TrafficStepResult = {
      nearMiss: null,
      bumped: false,
      comboCount: this.comboCount,
      comboTimerSec: this.comboTimerSec,
      pushX: 0,
      pushZ: 0,
    };

    if (!this.enabled || this.path.length < 4) return result;
    const n = this.path.length;

    for (const a of this.agents) {
      if (a.nearMissCooldown > 0) a.nearMissCooldown = Math.max(0, a.nearMissCooldown - dt);
      if (a.bumpCooldown > 0) a.bumpCooldown = Math.max(0, a.bumpCooldown - dt);

      // Periodic subtle lane change for passenger vehicles
      if (a.classType === 'sedan' || a.classType === 'suv') {
        a.laneSwitchTimer -= dt;
        if (a.laneSwitchTimer <= 0) {
          a.targetLaneOffset = a.targetLaneOffset < 3.1 ? 4.25 : 2.15;
          a.laneSwitchTimer = 6.5 + Math.random() * 6.0;
        }
      }
      const laneDiff = a.targetLaneOffset - a.laneOffset;
      const switchingLane = Math.abs(laneDiff) > 0.08;
      if (switchingLane) {
        a.laneOffset += Math.sign(laneDiff) * Math.min(Math.abs(laneDiff), dt * 1.35);
      }

      const blinkOn = Math.floor(this.animClock * 4.5) % 2 === 0;
      const targetLeftMat = blinkOn && switchingLane && laneDiff < 0 ? this.blinkerOnMat : this.blinkerOffMat;
      const targetRightMat = blinkOn && switchingLane && laneDiff > 0 ? this.blinkerOnMat : this.blinkerOffMat;
      if (a.blinkerLeft.material !== targetLeftMat) a.blinkerLeft.material = targetLeftMat;
      if (a.blinkerRight.material !== targetRightMat) a.blinkerRight.material = targetRightMat;

      const nextIdx = (a.pathIndex + a.direction + n) % n;
      const p0 = this.path[a.pathIndex];
      const p1 = this.path[nextIdx];
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const len = Math.max(0.5, Math.hypot(dx, dz));

      a.segmentT += (a.speedMs * dt) / len;
      if (a.segmentT >= 1) {
        a.segmentT -= 1;
        a.pathIndex = nextIdx;
      }

      const nx = -dz / len;
      const nz = dx / len;
      const x = p0.x + dx * a.segmentT + nx * a.laneOffset;
      const z = p0.z + dz * a.segmentT + nz * a.laneOffset;
      const yaw = Math.atan2(dx, dz);

      a.x = x;
      a.z = z;
      a.yaw = yaw;
      a.mesh.position.set(x, 0.04, z);
      a.mesh.rotation.y = yaw;

      // Player proximity check: collision bounce + Near-Miss high-speed close pass
      if (playerPos) {
        const relX = playerPos.x - x;
        const relZ = playerPos.z - z;
        const fwdX = Math.sin(yaw);
        const fwdZ = Math.cos(yaw);
        const rightX = Math.cos(yaw);
        const rightZ = -Math.sin(yaw);

        const fwdDist = relX * fwdX + relZ * fwdZ;
        const sideDist = relX * rightX + relZ * rightZ;

        const absFwd = Math.abs(fwdDist);
        const absSide = Math.abs(sideDist);

        if (absFwd < a.halfLength + 1.85 && absSide < a.halfWidth + 0.92) {
          if (a.bumpCooldown <= 0) {
            a.bumpCooldown = 0.65;
            this.comboCount = 0;
            this.comboTimerSec = 0;
            result.bumped = true;
            const pushDir = sideDist >= 0 ? 1 : -1;
            result.pushX += rightX * pushDir * 6.5;
            result.pushZ += rightZ * pushDir * 6.5;
          }
        } else if (
          playerSpeedKmh > 75 &&
          a.nearMissCooldown <= 0 &&
          absFwd < a.halfLength + 2.1 &&
          absSide < a.halfWidth + 2.55
        ) {
          a.nearMissCooldown = 3.0;
          this.comboCount = Math.min(10, this.comboCount + 1);
          this.comboTimerSec = 4.5;
          const clearanceM = Math.max(0.15, absSide - (a.halfWidth + 0.92));
          const { bonusCash, nitroGain } = computeNearMissReward(playerSpeedKmh, this.comboCount);
          result.nearMiss = {
            classType: a.classType,
            speedKmh: Math.round(playerSpeedKmh),
            clearanceM: Number(clearanceM.toFixed(2)),
            combo: this.comboCount,
            bonusCash,
            nitroGain,
          };
        }
      }
    }

    result.comboCount = this.comboCount;
    result.comboTimerSec = this.comboTimerSec;
    return result;
  }

  public getComboState(): { comboCount: number; comboTimerSec: number } {
    return { comboCount: this.comboCount, comboTimerSec: this.comboTimerSec };
  }

  public getMinimapEntities(): MinimapEntity[] {
    if (!this.enabled) return [];
    return this.agents.map((a) => ({
      x: a.x,
      z: a.z,
      color:
        a.classType === 'bus'
          ? '#fb923c'
          : a.classType === 'truck'
            ? '#60a5fa'
            : a.classType === 'scooter'
              ? '#cbd5e1'
              : '#94a3b8',
      size: a.classType === 'bus' ? 4.2 : a.classType === 'scooter' ? 2.2 : 3.2,
      shape: 'dot',
    }));
  }
}
