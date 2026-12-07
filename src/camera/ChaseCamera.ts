import * as THREE from 'three';

export type CameraMode = 'chase' | 'far-chase' | 'hood' | 'bumper' | 'cockpit';

export interface CockpitCameraOffsets {
  driverX: number;
  eyeY: number;
  eyeZ: number;
}

export class ChaseCamera {
  public mode: CameraMode = 'chase';
  private currentPos = new THREE.Vector3();
  private currentLookAt = new THREE.Vector3();
  private initialized = false;
  private shakeIntensity = 0;

  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();

  constructor(private camera: THREE.PerspectiveCamera) {}

  public setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  public cycleMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'far-chase', 'hood', 'bumper', 'cockpit'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    return this.mode;
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(1, this.shakeIntensity + amount);
  }

  public reset(): void {
    this.initialized = false;
  }

  public update(
    dt: number,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
    speedKmh: number,
    isNitro = false,
    lookBack = false,
    cockpitOffsets?: CockpitCameraOffsets
  ): void {
    this.tmpForward.set(0, 0, 1).applyQuaternion(carQuat).normalize();
    this.tmpRight.set(1, 0, 0).applyQuaternion(carQuat).normalize();

    if (lookBack) {
      // Rear-view check (key B held or touch REAR button) across any camera mode
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpForward, 0.35)
        .add(new THREE.Vector3(0, 1.92, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpForward, -26)
        .add(new THREE.Vector3(0, 0.9, 0));
    } else if (this.mode === 'chase') {
      const nitroPull = isNitro ? 0.85 : 0;
      const dist = 5.2 + Math.min(1.4, speedKmh / 180) + nitroPull;
      const height = 1.85 + Math.min(0.28, speedKmh / 260);
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpForward, -dist)
        .add(new THREE.Vector3(0, height, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpForward, 12)
        .add(new THREE.Vector3(0, 1.05, 0));
    } else if (this.mode === 'far-chase') {
      const nitroPull = isNitro ? 1.15 : 0;
      const dist = 7.9 + Math.min(1.8, speedKmh / 155) + nitroPull;
      const height = 2.7 + Math.min(0.35, speedKmh / 240);
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpForward, -dist)
        .add(new THREE.Vector3(0, height, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpForward, 15)
        .add(new THREE.Vector3(0, 1.1, 0));
    } else if (this.mode === 'hood') {
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpForward, 0.72)
        .add(new THREE.Vector3(0, 1.48, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpForward, 28)
        .add(new THREE.Vector3(0, 1.05, 0));
    } else if (this.mode === 'cockpit') {
      const driverX = cockpitOffsets?.driverX ?? 0.34;
      const eyeY = cockpitOffsets?.eyeY ?? 1.16;
      const eyeZ = cockpitOffsets?.eyeZ ?? 0.02;
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpRight, driverX)
        .addScaledVector(this.tmpForward, eyeZ)
        .add(new THREE.Vector3(0, eyeY, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpRight, driverX * 0.55)
        .addScaledVector(this.tmpForward, 28)
        .add(new THREE.Vector3(0, eyeY - 0.16, 0));
    } else {
      // Bumper cam
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpForward, 2.25)
        .add(new THREE.Vector3(0, 0.62, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpForward, 32)
        .add(new THREE.Vector3(0, 0.62, 0));
    }

    if (!this.initialized || lookBack) {
      this.currentPos.copy(this.tmpTargetPos);
      this.currentLookAt.copy(this.tmpLook);
      this.initialized = true;
    } else {
      const isChase = this.mode === 'chase' || this.mode === 'far-chase';
      const lerpPos = isChase ? Math.min(1, dt * 11) : 1;
      const lerpLook = isChase ? Math.min(1, dt * 14) : 1;
      this.currentPos.lerp(this.tmpTargetPos, lerpPos);
      this.currentLookAt.lerp(this.tmpLook, lerpLook);
    }

    // Dynamic FOV punch: wide in cockpit / chase -> extra burst during Nitro
    const baseFov = this.mode === 'cockpit' ? 74 : this.mode === 'far-chase' ? 66 : 62;
    const targetFov =
      baseFov +
      Math.min(28, (speedKmh / 250) * 28) +
      (isNitro ? 6 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 7);
      this.camera.updateProjectionMatrix();
    }

    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.5);
    const camShakeScale = this.mode === 'cockpit' ? 0.45 : 1.0;
    const speedJitter =
      speedKmh > 130 ? ((speedKmh - 130) / 140) * 0.055 * camShakeScale : 0;
    const nitroJitter = isNitro ? 0.045 * camShakeScale : 0;
    const totalShake = (this.shakeIntensity * 0.22 + speedJitter + nitroJitter);

    this.camera.position.set(
      this.currentPos.x + (Math.random() - 0.5) * totalShake,
      this.currentPos.y + (Math.random() - 0.5) * totalShake,
      this.currentPos.z + (Math.random() - 0.5) * totalShake
    );
    this.camera.lookAt(this.currentLookAt);
  }
}
