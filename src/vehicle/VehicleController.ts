import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { BuiltVehicleModel } from './VehicleModelBuilder';
import type { VehicleSpec } from './VehicleSpecs';

export interface VehicleInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  nitro: boolean;
  reset: boolean;
}

export interface VehicleTelemetry {
  speedKmh: number;
  rpm: number;
  gear: number;
  isDrifting: boolean;
  isNitro: boolean;
  nitroFuel: number;
  justShifted: boolean;
  brakeHeat: number;
  driftScoreDelta: number;
  steerAngle: number;
  braking: boolean;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  headingRad: number;
}

/**
 * Pure helper for unit testing speed/gear/RPM calculation safely without NaN.
 */
export function computeEngineRpmAndGear(
  speedKmh: number,
  maxSpeedKmh: number,
  isEv: boolean
): { gear: number; rpm: number } {
  const safeSpeed = Math.max(0, Number.isFinite(speedKmh) ? speedKmh : 0);
  if (isEv) {
    const ratio = Math.min(1, safeSpeed / Math.max(1, maxSpeedKmh));
    return { gear: 1, rpm: Math.round(1200 + ratio * 13800) };
  }
  const gearThresholds = [0, 48, 88, 132, 178, 224, 360];
  let gear = 1;
  for (let i = 1; i < gearThresholds.length; i++) {
    if (safeSpeed >= gearThresholds[i]) gear = Math.min(6, i + 1);
  }
  const low = gearThresholds[gear - 1] ?? 0;
  const high = gearThresholds[gear] ?? maxSpeedKmh;
  const norm = Math.max(0, Math.min(1, (safeSpeed - low) / Math.max(12, high - low)));
  const rpm = Math.round(1250 + norm * 7250);
  return { gear, rpm };
}

/**
 * Pure Nitro fuel & acceleration multiplier helper (unit-testable).
 */
export function stepNitroState(
  currentFuel: number,
  nitroRequested: boolean,
  throttle: number,
  isDrifting: boolean,
  dt: number
): { nextFuel: number; active: boolean; accelMultiplier: number; topSpeedBonusKmh: number } {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  const active = nitroRequested && throttle > 0.1 && currentFuel > 2.0;
  let nextFuel = currentFuel;
  if (active) {
    nextFuel = Math.max(0, currentFuel - 26 * safeDt);
  } else {
    const recharge = 7.5 + (isDrifting ? 24 : 0);
    nextFuel = Math.min(100, currentFuel + recharge * safeDt);
  }
  return {
    nextFuel,
    active,
    accelMultiplier: active ? 1.44 : 1.0,
    topSpeedBonusKmh: active ? 32 : 0,
  };
}

/**
 * Sim-cade Rapier3D dynamic vehicle controller v2.0:
 * - Punchy launch torque + Nitro boost (+44% accel, +32 km/h burst)
 * - Gear-shift exhaust backfire + glowing orange brake rotors under hard braking
 * - Rain wet-asphalt grip scaling & responsive drift control
 */
export class VehicleController {
  public rigidBody: RAPIER.RigidBody;
  public spec: VehicleSpec;
  public model: BuiltVehicleModel;

  private wheelSpinAngle = 0;
  private currentSteer = 0;
  private visualRoll = 0;
  private visualPitch = 0;
  private lastSpeedMs = 0;
  private prevGear = 1;
  private backfireTimer = 0;
  private brakeHeat = 0;
  public nitroFuel = 100;

  private spawnPos = new THREE.Vector3();
  private spawnHeading = 0;

  public driftTune = 0.45;
  public surfaceGripMultiplier = 1.0;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();

  constructor(
    world: RAPIER.World,
    spec: VehicleSpec,
    model: BuiltVehicleModel,
    spawnX: number,
    spawnZ: number,
    headingRad: number
  ) {
    this.spec = spec;
    this.model = model;
    this.spawnPos.set(spawnX, 0.65, spawnZ);
    this.spawnHeading = headingRad;

    const qy = Math.sin(headingRad * 0.5);
    const qw = Math.cos(headingRad * 0.5);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawnX, 0.65, spawnZ)
      .setRotation({ x: 0, y: qy, z: 0, w: qw })
      .setLinearDamping(0.2)
      .setAngularDamping(3.8)
      .enabledRotations(false, true, false);

    this.rigidBody = world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      spec.width * 0.48,
      0.52,
      spec.length * 0.48
    )
      .setDensity(spec.massKg / (spec.width * spec.length * 1.04))
      .setFriction(0.08)
      .setRestitution(0.22);

    world.createCollider(colliderDesc, this.rigidBody);
    this.syncVisuals(0.016, 0, 0, false, false);
  }

  public setSpawnPoint(x: number, z: number, headingRad: number): void {
    this.spawnPos.set(x, 0.65, z);
    this.spawnHeading = headingRad;
  }

  public resetToSpawn(pos?: { x: number; z: number; headingRad?: number }): void {
    const x = pos?.x ?? this.spawnPos.x;
    const z = pos?.z ?? this.spawnPos.z;
    const heading = pos?.headingRad ?? this.spawnHeading;
    const qy = Math.sin(heading * 0.5);
    const qw = Math.cos(heading * 0.5);
    this.rigidBody.setTranslation({ x, y: 0.65, z }, true);
    this.rigidBody.setRotation({ x: 0, y: qy, z: 0, w: qw }, true);
    this.rigidBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.rigidBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.lastSpeedMs = 0;
    this.nitroFuel = 100;
    this.brakeHeat = 0;
  }

  public applySoftRepulsion(dx: number, dz: number, strength: number): void {
    this.rigidBody.applyImpulse({ x: dx * strength, y: 0, z: dz * strength }, true);
  }

  public update(dt: number, input: VehicleInputState, allowDrive: boolean): VehicleTelemetry {
    const safeDt = Math.min(dt, 0.05);
    if (input.reset) {
      this.resetToSpawn();
    }

    const t = this.rigidBody.translation();
    const r = this.rigidBody.rotation();
    const lv = this.rigidBody.linvel();
    const av = this.rigidBody.angvel();

    this.tmpPos.set(t.x, t.y, t.z);
    this.tmpQuat.set(r.x, r.y, r.z, r.w);
    this.tmpForward.set(0, 0, 1).applyQuaternion(this.tmpQuat).normalize();
    this.tmpRight.set(1, 0, 0).applyQuaternion(this.tmpQuat).normalize();
    this.tmpVel.set(lv.x, 0, lv.z);

    const forwardSpeed = this.tmpVel.dot(this.tmpForward);
    const lateralSpeed = this.tmpVel.dot(this.tmpRight);
    const speedMs = Math.hypot(lv.x, lv.z);
    const speedKmh = speedMs * 3.6;

    // Detect drift early so Nitro charges during drifting
    const slipRatio = Math.abs(lateralSpeed) / Math.max(6, speedMs);
    const handbrake = allowDrive && input.handbrake;
    const throttle = allowDrive ? input.throttle : 0;
    const brake = allowDrive ? input.brake : 0;

    // Smooth steering with speed sensitivity
    const speedFactor = Math.max(0.32, 1 - speedKmh / (this.spec.maxSpeedKmh * 1.18));
    const targetSteer = allowDrive ? input.steer * 0.56 * speedFactor : 0;
    this.currentSteer += (targetSteer - this.currentSteer) * Math.min(1, safeDt * 12);

    const isDrifting =
      speedKmh > 35 &&
      (slipRatio > 0.22 || (handbrake && Math.abs(this.currentSteer) > 0.1));
    const driftScoreDelta = isDrifting
      ? Math.round(speedKmh * slipRatio * safeDt * 15)
      : 0;

    // Nitro boost evaluation
    const nitroStep = stepNitroState(
      this.nitroFuel,
      allowDrive && input.nitro,
      throttle,
      isDrifting,
      safeDt
    );
    this.nitroFuel = nitroStep.nextFuel;
    const maxSpeedMs = (this.spec.maxSpeedKmh + nitroStep.topSpeedBonusKmh) / 3.6;

    // 1. Punchy longitudinal acceleration + Nitro + Braking
    let driveAccel = 0;
    if (throttle > 0.01) {
      const topSpeedTaper = Math.max(0, 1 - Math.max(0, forwardSpeed) / maxSpeedMs);
      const evBoost = this.spec.drivetrain === 'EV' ? 1.26 : 1.0;
      const launchPunch = forwardSpeed < 22 ? 1.24 : 1.0;
      driveAccel =
        (this.spec.engineForce / this.spec.massKg) *
        throttle *
        (0.42 + 0.58 * topSpeedTaper) *
        evBoost *
        launchPunch *
        nitroStep.accelMultiplier *
        3.25;
    }

    let isBrakingVisual = false;
    if (brake > 0.01) {
      isBrakingVisual = true;
      if (forwardSpeed > 1.5) {
        driveAccel -= (this.spec.brakeForce / this.spec.massKg) * brake * 2.75;
      } else if (forwardSpeed > -14) {
        driveAccel -= (this.spec.engineForce / this.spec.massKg) * brake * 1.35;
      }
    }

    if (handbrake) {
      isBrakingVisual = true;
      driveAccel -= Math.sign(forwardSpeed) * Math.min(Math.abs(forwardSpeed), 12) * 0.65;
    }

    // Brake rotor heat buildup under high-speed braking
    if (isBrakingVisual && speedKmh > 65) {
      this.brakeHeat = Math.min(1, this.brakeHeat + safeDt * 1.8);
    } else {
      this.brakeHeat = Math.max(0, this.brakeHeat - safeDt * 0.75);
    }

    // 2. Lateral tire grip & controllable drift
    const tuneGrip = 1.18 - this.driftTune * 0.36;
    const baseGrip =
      this.spec.gripFactor *
      tuneGrip *
      this.surfaceGripMultiplier *
      (handbrake ? 0.34 : 1.0);
    const lateralDamping = Math.min(1, baseGrip * 6.8 * safeDt);
    const nextLateral = lateralSpeed * (1 - lateralDamping);

    // 3. Yaw turning rate
    const moveDir = forwardSpeed >= -0.3 ? 1 : -1;
    const turnAuthority = Math.min(1, speedMs / 5.2);
    const driftTurnBoost = handbrake ? 1.48 * this.spec.driftFactor : 1.0;
    const desiredYawRate =
      this.currentSteer * 3.18 * turnAuthority * moveDir * driftTurnBoost;
    const nextYaw = av.y + (desiredYawRate - av.y) * Math.min(1, safeDt * 10);

    const nextForward = Math.max(-15, Math.min(maxSpeedMs, forwardSpeed + driveAccel * safeDt));
    const newVx =
      this.tmpForward.x * nextForward + this.tmpRight.x * nextLateral;
    const newVz =
      this.tmpForward.z * nextForward + this.tmpRight.z * nextLateral;

    this.rigidBody.setLinvel(
      {
        x: Number.isFinite(newVx) ? newVx : 0,
        y: Math.min(0, lv.y),
        z: Number.isFinite(newVz) ? newVz : 0,
      },
      true
    );
    this.rigidBody.setAngvel(
      { x: 0, y: Number.isFinite(nextYaw) ? nextYaw : 0, z: 0 },
      true
    );

    // Engine RPM, Gear & Backfire tracking
    const { gear, rpm } = computeEngineRpmAndGear(
      speedKmh,
      this.spec.maxSpeedKmh,
      this.spec.drivetrain === 'EV'
    );
    const justShifted = gear !== this.prevGear && this.spec.drivetrain !== 'EV';
    if (justShifted) {
      this.backfireTimer = 0.16;
      this.prevGear = gear;
    } else if (this.backfireTimer > 0) {
      this.backfireTimer = Math.max(0, this.backfireTimer - safeDt);
    }

    const accelDelta = (speedMs - this.lastSpeedMs) / Math.max(0.008, safeDt);
    this.lastSpeedMs = speedMs;
    this.syncVisuals(
      safeDt,
      forwardSpeed,
      accelDelta,
      isBrakingVisual,
      nitroStep.active || this.backfireTimer > 0
    );

    const headingRad = Math.atan2(this.tmpForward.x, this.tmpForward.z);

    return {
      speedKmh: Math.round(speedKmh),
      rpm,
      gear,
      isDrifting,
      isNitro: nitroStep.active,
      nitroFuel: Math.round(this.nitroFuel),
      justShifted,
      brakeHeat: this.brakeHeat,
      driftScoreDelta,
      steerAngle: this.currentSteer,
      braking: isBrakingVisual,
      position: this.tmpPos.clone(),
      quaternion: this.tmpQuat.clone(),
      headingRad,
    };
  }

  private syncVisuals(
    dt: number,
    forwardSpeed: number,
    accelDelta: number,
    braking: boolean,
    flameActive: boolean
  ): void {
    const t = this.rigidBody.translation();
    const r = this.rigidBody.rotation();
    this.model.root.position.set(t.x, Math.max(0.055, t.y - 0.465), t.z);
    this.model.root.quaternion.set(r.x, r.y, r.z, r.w);

    const targetPitch = Math.max(-0.055, Math.min(0.055, -accelDelta * 0.0025));
    const targetRoll = Math.max(
      -0.072,
      Math.min(0.072, -this.currentSteer * Math.min(1, Math.abs(forwardSpeed) / 22) * 0.15)
    );
    this.visualPitch += (targetPitch - this.visualPitch) * Math.min(1, dt * 8);
    this.visualRoll += (targetRoll - this.visualRoll) * Math.min(1, dt * 8);
    this.model.bodyGroup.rotation.x = this.visualPitch;
    this.model.bodyGroup.rotation.z = this.visualRoll;

    this.wheelSpinAngle += (forwardSpeed / Math.max(0.25, this.spec.wheelRadius)) * dt;
    for (const w of this.model.wheels) {
      w.rotation.x = this.wheelSpinAngle;
    }
    for (const p of this.model.frontWheelPivots) {
      p.rotation.y = this.currentSteer * 1.15;
    }

    this.model.setBraking(braking);
    this.model.setBrakeHeat(this.brakeHeat);
    this.model.setNitro(flameActive, 1.0);
  }
}
