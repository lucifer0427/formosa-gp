import * as THREE from 'three';

function createSoftMistTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.45, 'rgba(241, 245, 249, 0.34)');
  grad.addColorStop(1, 'rgba(241, 245, 249, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

interface SmokeParticle {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  baseSize: number;
  baseOpacity: number;
  active: boolean;
}

interface SkidMark {
  mesh: THREE.Mesh;
  age: number;
  active: boolean;
}

interface LightTrail {
  mesh: THREE.Mesh;
  age: number;
  active: boolean;
}

export class ParticleSystem {
  public group = new THREE.Group();
  private pool: SmokeParticle[] = [];
  private skids: SkidMark[] = [];
  private trails: LightTrail[] = [];
  private cursor = 0;
  private skidCursor = 0;
  private trailCursor = 0;
  private emitAcc = 0;
  private skidAcc = 0;
  private trailAcc = 0;

  private readonly tmpBack = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();

  constructor(poolSize = 90) {
    // 1. Soft radial mist sprites for tire drift smoke & fine rain wheel spray
    const mistTex = createSoftMistTexture();
    for (let i = 0; i < poolSize; i++) {
      const material = new THREE.SpriteMaterial({
        map: mistTex,
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      this.group.add(sprite);
      this.pool.push({
        sprite,
        material,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.7,
        baseSize: 0.55,
        baseOpacity: 0.35,
        active: false,
      });
    }

    // 2. Persistent Asphalt Skidmarks pool (ring buffer of 260 dark tire streaks)
    const skidGeo = new THREE.PlaneGeometry(0.32, 1.35);
    skidGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 260; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x090b0f,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const mesh = new THREE.Mesh(skidGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.skids.push({ mesh, age: 0, active: false });
    }

    // 3. Dynamic Red Taillight Light-Trails pool (ring buffer of 120 HDR red ribbons)
    const trailGeo = new THREE.BoxGeometry(0.14, 0.08, 1.6);
    for (let i = 0; i < 120; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff2a2a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(trailGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.trails.push({ mesh, age: 0, active: false });
    }
  }

  public emitTireEffect(
    dt: number,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
    headingRad: number,
    isDrifting: boolean,
    braking: boolean,
    isRain: boolean,
    speedKmh: number,
    isNightOrNitro: boolean
  ): void {
    this.tmpBack.set(0, 0, -1.55).applyQuaternion(carQuat);
    this.tmpRight.set(0.76, 0, 0).applyQuaternion(carQuat);

    // 1. Soft tire smoke / fine wheel water mist
    const shouldEmit = isDrifting || (isRain && speedKmh > 60);
    if (shouldEmit) {
      this.emitAcc += dt;
      const rate = isDrifting ? 0.025 : 0.045;
      if (this.emitAcc >= rate) {
        this.emitAcc = 0;
        for (const side of [-1, 1]) {
          const p = this.pool[this.cursor];
          this.cursor = (this.cursor + 1) % this.pool.length;

          p.active = true;
          p.age = 0;
          p.maxAge = isDrifting ? 0.65 : 0.36;
          p.baseSize = isDrifting ? 0.72 : 0.42;
          p.baseOpacity = isDrifting ? 0.38 : 0.22;
          p.sprite.visible = true;
          p.sprite.position
            .copy(carPos)
            .add(this.tmpBack)
            .addScaledVector(this.tmpRight, side);
          p.sprite.position.y = isDrifting ? 0.28 : 0.22;
          p.sprite.scale.set(p.baseSize, p.baseSize, 1);
          p.vx = (Math.random() - 0.5) * 1.3;
          p.vy = isDrifting ? 1.0 + Math.random() * 0.6 : 1.35 + Math.random() * 0.7;
          p.vz = (Math.random() - 0.5) * 1.3;

          p.material.color.setHex(isDrifting ? 0xe2e8f0 : 0xcbd5e1);
          p.material.opacity = p.baseOpacity;
        }
      }
    }

    // 2. Persistent Asphalt Skidmarks on Drift or Hard Braking
    if (isDrifting || (braking && speedKmh > 68)) {
      this.skidAcc += dt;
      if (this.skidAcc >= 0.022) {
        this.skidAcc = 0;
        for (const side of [-1, 1]) {
          const s = this.skids[this.skidCursor];
          this.skidCursor = (this.skidCursor + 1) % this.skids.length;
          s.active = true;
          s.age = 0;
          s.mesh.visible = true;
          s.mesh.position
            .copy(carPos)
            .addScaledVector(this.tmpBack, 0.85)
            .addScaledVector(this.tmpRight, side);
          s.mesh.position.y = 0.068;
          s.mesh.rotation.y = headingRad;
          (s.mesh.material as THREE.MeshBasicMaterial).opacity = isDrifting ? 0.56 : 0.4;
        }
      }
    }

    // 3. Red Taillight Light-Trails at high speed / night / braking
    if ((speedKmh > 110 && isNightOrNitro) || (braking && speedKmh > 90)) {
      this.trailAcc += dt;
      if (this.trailAcc >= 0.02) {
        this.trailAcc = 0;
        for (const side of [-1, 1]) {
          const tr = this.trails[this.trailCursor];
          this.trailCursor = (this.trailCursor + 1) % this.trails.length;
          tr.active = true;
          tr.age = 0;
          tr.mesh.visible = true;
          tr.mesh.position
            .copy(carPos)
            .addScaledVector(this.tmpBack, 1.35)
            .addScaledVector(this.tmpRight, side * 0.82);
          tr.mesh.position.y = 0.72;
          tr.mesh.rotation.y = headingRad;
          (tr.mesh.material as THREE.MeshBasicMaterial).opacity = braking ? 0.65 : 0.38;
        }
      }
    }
  }

  public update(dt: number): void {
    for (const p of this.pool) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const ratio = p.age / p.maxAge;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      const sz = p.baseSize + ratio * 0.85;
      p.sprite.scale.set(sz, sz, 1);
      p.material.opacity = (1 - ratio) * p.baseOpacity;
    }

    for (const s of this.skids) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= 12.0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      if (s.age > 8.0) {
        const fade = 1 - (s.age - 8.0) / 4.0;
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.5 * fade;
      }
    }

    for (const tr of this.trails) {
      if (!tr.active) continue;
      tr.age += dt;
      if (tr.age >= 0.28) {
        tr.active = false;
        tr.mesh.visible = false;
        continue;
      }
      const fade = 1 - tr.age / 0.28;
      (tr.mesh.material as THREE.MeshBasicMaterial).opacity = fade * 0.52;
    }
  }
}
