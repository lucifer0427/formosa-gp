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
    speedKmh: number
  ): void {
    this.tmpForward.set(0, 0, 1).applyQuaternion(carQuat).normalize();

    if (this.mode === 'chase') {
      const dist = 7.4 + Math.min(2.2, speedKmh / 140);
      const height = 2.95 + Math.min(0.45, speedKmh / 240);
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpForward, -dist)
        .add(new THREE.Vector3(0, height, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpForward, 10)
        .add(new THREE.Vector3(0, 1.15, 0));
    } else if (this.mode === 'hood') {
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpForward, 0.7)
        .add(new THREE.Vector3(0, 1.55, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpForward, 26)
        .add(new THREE.Vector3(0, 1.15, 0));
    } else {
      // Low bumper cam for intense speed sensation
      this.tmpTargetPos
        .copy(carPos)
        .addScaledVector(this.tmpForward, 2.2)
        .add(new THREE.Vector3(0, 0.72, 0));
      this.tmpLook
        .copy(carPos)
        .addScaledVector(this.tmpForward, 30)
        .add(new THREE.Vector3(0, 0.7, 0));
    }

    if (!this.initialized) {
      this.currentPos.copy(this.tmpTargetPos);
      this.currentLookAt.copy(this.tmpLook);
      this.initialized = true;
    } else {
      const lerpPos = this.mode === 'chase' ? Math.min(1, dt * 8.5) : 1;
      const lerpLook = this.mode === 'chase' ? Math.min(1, dt * 12) : 1;
      this.currentPos.lerp(this.tmpTargetPos, lerpPos);
      this.currentLookAt.lerp(this.tmpLook, lerpLook);
    }

    // Dynamic FOV punch with speed
    const targetFov = 58 + Math.min(22, (speedKmh / 260) * 22);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }

    // Subtle speed / impact camera shake
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.5);
    const speedJitter = speedKmh > 170 ? ((speedKmh - 170) / 140) * 0.04 : 0;
    const totalShake = this.shakeIntensity * 0.22 + speedJitter;

    this.camera.position.set(
      this.currentPos.x + (Math.random() - 0.5) * totalShake,
      this.currentPos.y + (Math.random() - 0.5) * totalShake,
      this.currentPos.z + (Math.random() - 0.5) * totalShake
    );
    this.camera.lookAt(this.currentLookAt);
  }
}
