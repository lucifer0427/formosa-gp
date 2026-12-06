import * as THREE from 'three';

interface SmokeParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  active: boolean;
}

export class ParticleSystem {
  public group = new THREE.Group();
  private pool: SmokeParticle[] = [];
  private cursor = 0;
  private emitAcc = 0;

  constructor(poolSize = 90) {
    const geo = new THREE.DodecahedronGeometry(0.42, 0);
    for (let i = 0; i < poolSize; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.pool.push({
        mesh,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.7,
        active: false,
      });
    }
  }

  public emitTireEffect(
    dt: number,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
    isDrifting: boolean,
    isRain: boolean,
    speedKmh: number
  ): void {
    const shouldEmit = isDrifting || (isRain && speedKmh > 65);
    if (!shouldEmit) return;

    this.emitAcc += dt;
    const rate = isDrifting ? 0.025 : 0.055;
    if (this.emitAcc < rate) return;
    this.emitAcc = 0;

    const back = new THREE.Vector3(0, 0, -1.55).applyQuaternion(carQuat);
    const right = new THREE.Vector3(0.75, 0, 0).applyQuaternion(carQuat);

    for (const side of [-1, 1]) {
      const p = this.pool[this.cursor];
      this.cursor = (this.cursor + 1) % this.pool.length;

      p.active = true;
      p.age = 0;
      p.maxAge = isDrifting ? 0.72 : 0.42;
      p.mesh.visible = true;
      p.mesh.position
        .copy(carPos)
        .add(back)
        .addScaledVector(right, side);
      p.mesh.position.y = 0.25;
      p.mesh.scale.setScalar(isDrifting ? 0.65 : 0.45);
      p.vx = (Math.random() - 0.5) * 1.6;
      p.vy = isDrifting ? 1.2 + Math.random() * 0.8 : 2.1 + Math.random() * 1.2;
      p.vz = (Math.random() - 0.5) * 1.6;

      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(isDrifting ? 0xf1f5f9 : 0xbae6fd);
      mat.opacity = isDrifting ? 0.48 : 0.32;
    }
  }

  public update(dt: number): void {
    for (const p of this.pool) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const ratio = p.age / p.maxAge;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(0.55 + ratio * 1.9);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - ratio) * 0.42;
    }
  }
}
