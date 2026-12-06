import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { BuiltVehicleModel } from './VehicleModelBuilder';
import type { VehicleSpec } from './VehicleSpecs';

export interface VehicleInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  reset: boolean;
}

export interface VehicleTelemetry {
  speedKmh: number;
  rpm: number;
  gear: number;
  isDrifting: boolean;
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
  const gearThresholds = [0, 48, 88, 132, 178, 224, 340];
  let gear = 1;
  for (let i = 1; i < gearThresholds.length; i++) {
    if (safeSpeed >= gearThresholds[i]) gear = Math.min(6, i + 1);
  }
  const low = gearThresholds[gear - 1] ?? 0;
  const high = gearThresholds[gear] ?? maxSpeedKmh;
  const norm = Math.max(0, Math.min(1, (safeSpeed - low) / Math.max(12, high - low)));
  const rpm = Math.round(1150 + norm * 7250);
  return { gear, rpm };
}

/**
 * Sim-cade Rapier3D dynamic vehicle controller:
 * combines real rigid-body collisions & momentum with tuned lateral grip,
 * speed-sensitive steering, controllable handbrake drifting, rain grip scaling,
 * and dynamic suspension roll/pitch visual feedback.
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
  private spawnPos = new THREE.Vector3();
  private spawnHeading = 0;

  /** Garage tuning slider: 0 (max grip) .. 1 (max drift) */
  public driftTune = 0.45;
  /** Weather surface grip multiplier (1.0 dry, 0.78 rain) */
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
      .setLinearDamping(0.22)
      .setAngularDamping(3.8)
      .enabledRotations(false, true, false); // Keep car upright for smooth Sim-cade racing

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
    this.syncVisuals(0.016, 0, 0, false);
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

    // Smooth steering with speed sensitivity
    const speedFactor = Math.max(0.32, 1 - speedKmh / (this.spec.maxSpeedKmh * 1.15));
    const targetSteer = allowDrive ? input.steer * 0.56 * speedFactor : 0;
    this.currentSteer += (targetSteer - this.currentSteer) * Math.min(1, safeDt * 12);

    const maxSpeedMs = this.spec.maxSpeedKmh / 3.6;
    const throttle = allowDrive ? input.throttle : 0;
    const brake = allowDrive ? input.brake : 0;
    const handbrake = allowDrive && input.handbrake;

    // 1. Longitudinal acceleration / braking / reverse
    let driveAccel = 0;
    if (throttle > 0.01) {
      const topSpeedTaper = Math.max(0, 1 - Math.max(0, forwardSpeed) / maxSpeedMs);
      const evBoost = this.spec.drivetrain === 'EV' ? 1.24 : 1.0;
      driveAccel =
        (this.spec.engineForce / this.spec.massKg) *
        throttle *
        (0.35 + 0.65 * topSpeedTaper) *
        evBoost *
        2.95;
    }

    let isBrakingVisual = false;
    if (brake > 0.01) {
      isBrakingVisual = true;
      if (forwardSpeed > 1.5) {
        driveAccel -= (this.spec.brakeForce / this.spec.massKg) * brake * 2.6;
      } else {
        // Reverse gear
        if (forwardSpeed > -14) {
          driveAccel -= (this.spec.engineForce / this.spec.massKg) * brake * 1.35;
        }
      }
    }

    if (handbrake) {
      isBrakingVisual = true;
      driveAccel -= Math.sign(forwardSpeed) * Math.min(Math.abs(forwardSpeed), 12) * 0.7;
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

    // 3. Yaw turning rate (scales with speed & handbrake drift boost)
    const moveDir = forwardSpeed >= -0.3 ? 1 : -1;
    const turnAuthority = Math.min(1, speedMs / 5.5);
    const driftTurnBoost = handbrake ? 1.48 * this.spec.driftFactor : 1.0;
    const desiredYawRate =
      this.currentSteer * 3.15 * turnAuthority * moveDir * driftTurnBoost;
    const nextYaw = av.y + (desiredYawRate - av.y) * Math.min(1, safeDt * 10);

    // Combine updated forward & lateral velocity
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

    // Detect drift state for smoke/skidmarks/score
    const slipRatio = Math.abs(lateralSpeed) / Math.max(6, speedMs);
    const isDrifting = speedKmh > 35 && (slipRatio > 0.22 || (handbrake && Math.abs(this.currentSteer) > 0.1));
    const driftScoreDelta = isDrifting ? Math.round(speedKmh * slipRatio * safeDt * 14) : 0;

    // Visual body suspension roll & pitch
    const accelDelta = (speedMs - this.lastSpeedMs) / Math.max(0.008, safeDt);
    this.lastSpeedMs = speedMs;
    this.syncVisuals(safeDt, forwardSpeed, accelDelta, isBrakingVisual);

    const { gear, rpm } = computeEngineRpmAndGear(
      speedKmh,
      this.spec.maxSpeedKmh,
      this.spec.drivetrain === 'EV'
    );

    const headingRad = Math.atan2(this.tmpForward.x, this.tmpForward.z);

    return {
      speedKmh: Math.round(speedKmh),
      rpm,
      gear,
      isDrifting,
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
    braking: boolean
  ): void {
    const t = this.rigidBody.translation();
    const r = this.rigidBody.rotation();
    this.model.root.position.set(t.x, Math.max(0.04, t.y - 0.56), t.z);
    this.model.root.quaternion.set(r.x, r.y, r.z, r.w);

    // Suspension pitch (squat under accel, nose-dive under brake) & roll in turns
    const targetPitch = Math.max(-0.045, Math.min(0.045, -accelDelta * 0.0022));
    const targetRoll = Math.max(
      -0.065,
      Math.min(0.065, -this.currentSteer * Math.min(1, Math.abs(forwardSpeed) / 25) * 0.14)
    );
    this.visualPitch += (targetPitch - this.visualPitch) * Math.min(1, dt * 8);
    this.visualRoll += (targetRoll - this.visualRoll) * Math.min(1, dt * 8);
    this.model.bodyGroup.rotation.x = this.visualPitch;
    this.model.bodyGroup.rotation.z = this.visualRoll;

    // Wheel spin & front wheel steering pivots
    this.wheelSpinAngle += (forwardSpeed / Math.max(0.25, this.spec.wheelRadius)) * dt;
    for (const w of this.model.wheels) {
      w.rotation.x = this.wheelSpinAngle;
    }
    for (const p of this.model.frontWheelPivots) {
      p.rotation.y = this.currentSteer * 1.15;
    }

    this.model.setBraking(braking);
  }
}
