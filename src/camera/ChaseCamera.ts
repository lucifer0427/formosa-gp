import * as THREE from 'three';

export type CameraMode = 'chase' | 'hood' | 'bumper';

export class ChaseCamera {
  public mode: CameraMode = 'chase';
  private currentPos = new THREE.Vector3();
  private currentLookAt = new THREE.Vector3();
  private initialized = false;
  private shakeIntensity = 0;

  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();

  constructor(private camera: THREE.PerspectiveCamera) {}

  public cycleMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'hood', 'bumper'];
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
    isNitro = false
  ): void {
    this.tmpForward.set(0, 0, 1).applyQuaternion(carQuat).normalize();

    if (this.mode === 'chase') {
      // Road-hugging low & close camera for visceral sense of speed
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
    } else if (this.mode === 'hood') {
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpForward, 0.72)
        .add(new THREE.Vector3(0, 1.48, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpForward, 28)
        .add(new THREE.Vector3(0, 1.05, 0));
    } else {
      // Ultra-low bumper cam skimming inches off Bade asphalt
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpForward, 2.25)
        .add(new THREE.Vector3(0, 0.62, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpForward, 32)
        .add(new THREE.Vector3(0, 0.62, 0));
    }

    if (!this.initialized) {
      this.currentPos.copy(this.tmpTargetPos);
      this.currentLookAt.copy(this.tmpLook);
      this.initialized = true;
    } else {
      const lerpPos = this.mode === 'chase' ? Math.min(1, dt * 11) : 1;
      const lerpLook = this.mode === 'chase' ? Math.min(1, dt * 14) : 1;
      this.currentPos.lerp(this.tmpTargetPos, lerpPos);
      this.currentLookAt.lerp(this.tmpLook, lerpLook);
    }

    // Wide dynamic FOV punch: 62 deg at rest -> up to 92 deg + 6 deg Nitro burst
    const targetFov =
      62 +
      Math.min(30, (speedKmh / 250) * 30) +
      (isNitro ? 6 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 7);
      this.camera.updateProjectionMatrix();
    }

    // High-speed aerodynamic shudder + Nitro vibration
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.5);
    const speedJitter =
      speedKmh > 130 ? ((speedKmh - 130) / 140) * 0.055 : 0;
    const nitroJitter = isNitro ? 0.045 : 0;
    const totalShake = this.shakeIntensity * 0.22 + speedJitter + nitroJitter;

    this.camera.position.set(
      this.currentPos.x + (Math.random() - 0.5) * totalShake,
      this.currentPos.y + (Math.random() - 0.5) * totalShake,
      this.currentPos.z + (Math.random() - 0.5) * totalShake
    );
    this.camera.lookAt(this.currentLookAt);
  }
}
