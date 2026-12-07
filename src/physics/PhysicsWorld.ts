import RAPIER from '@dimforge/rapier3d-compat';
import type { BadeMapData, BuildingFootprint } from '../map/types';

export class PhysicsWorld {
  public world!: RAPIER.World;
  private initialized = false;

  public async init(): Promise<void> {
    if (!this.initialized) {
      await RAPIER.init();
      this.initialized = true;
    }
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.createGroundPlane();
  }

  public reset(): void {
    if (this.world) {
      this.world.free();
    }
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.createGroundPlane();
  }

  private createGroundPlane(): void {
    const groundBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const groundCollider = RAPIER.ColliderDesc.cuboid(3000, 0.5, 3000)
      .setTranslation(0, -0.5, 0)
      .setFriction(1.0)
      .setRestitution(0.05);
    this.world.createCollider(groundCollider, groundBody);
  }

  public addStaticMapColliders(map: BadeMapData, closedCircuitMode: boolean): void {
    // Add static AABB colliders for buildings so cars bounce off building walls realistically
    for (const b of map.buildings) {
      this.addBuildingCollider(b);
    }

    // Add outer world boundary walls
    const pad = 40;
    const minX = map.bounds.minX - pad;
    const maxX = map.bounds.maxX + pad;
    const minZ = map.bounds.minZ - pad;
    const maxZ = map.bounds.maxZ + pad;
    const midX = (minX + maxX) * 0.5;
    const midZ = (minZ + maxZ) * 0.5;
    const spanX = (maxX - minX) * 0.5;
    const spanZ = (maxZ - minZ) * 0.5;

    const wallSpecs = [
      { x: midX, z: minZ, hx: spanX, hz: 2 },
      { x: midX, z: maxZ, hx: spanX, hz: 2 },
      { x: minX, z: midZ, hx: 2, hz: spanZ },
      { x: maxX, z: midZ, hx: 2, hz: spanZ },
    ];
    for (const w of wallSpecs) {
      const rb = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(w.hx, 8, w.hz)
          .setTranslation(w.x, 4, w.z)
          .setRestitution(0.35),
        rb
      );
    }

    // Keep players safely on Bade streets in both closed-circuit and free-roam modes
    this.addCircuitBarriers(map, closedCircuitMode ? 3.2 : 4.2);
  }

  private addBuildingCollider(b: BuildingFootprint): void {
    if (b.polygon.length < 3) return;
    let cx = 0;
    let cz = 0;
    for (const p of b.polygon) {
      cx += p.x;
      cz += p.z;
    }
    cx /= b.polygon.length;
    cz /= b.polygon.length;

    const e0 = b.polygon[0];
    const e1 = b.polygon[1];
    const dx = e1.x - e0.x;
    const dz = e1.z - e0.z;
    const edgeLen = Math.hypot(dx, dz) || 1;
    const ux = dx / edgeLen;
    const uz = dz / edgeLen;
    const nx = -uz;
    const nz = ux;

    let minU = Infinity,
      maxU = -Infinity,
      minV = Infinity,
      maxV = -Infinity;
    for (const p of b.polygon) {
      const rx = p.x - cx;
      const rz = p.z - cz;
      const u = rx * ux + rz * uz;
      const v = rx * nx + rz * nz;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }

    const hx = Math.max(1.5, (maxU - minU) * 0.48);
    const hz = Math.max(1.5, (maxV - minV) * 0.48);
    const hy = Math.max(3, b.height * 0.5);
    const yaw = Math.atan2(-uz, ux);
    const qy = Math.sin(yaw * 0.5);
    const qw = Math.cos(yaw * 0.5);

    const rb = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(cx, hy, cz)
        .setRotation({ x: 0, y: qy, z: 0, w: qw })
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setFriction(0.25)
        .setRestitution(0.3),
      rb
    );
  }

  private addCircuitBarriers(map: BadeMapData, extraMargin = 3.2): void {
    const path = map.circuitPath;
    if (path.length < 4) return;
    const roadWidth = map.roads[0]?.width ?? 18;
    const halfOffset = roadWidth * 0.5 + extraMargin;

    for (let i = 0; i < path.length; i++) {
      const a = path[i];
      const b = path[(i + 1) % path.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const yaw = Math.atan2(dx, dz);
      const qy = Math.sin(yaw * 0.5);
      const qw = Math.cos(yaw * 0.5);

      for (const side of [-1, 1]) {
        const cx = (a.x + b.x) * 0.5 + nx * side * halfOffset;
        const cz = (a.z + b.z) * 0.5 + nz * side * halfOffset;
        const rb = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed()
            .setTranslation(cx, 0.9, cz)
            .setRotation({ x: 0, y: qy, z: 0, w: qw })
        );
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(0.45, 0.9, len * 0.52)
            .setFriction(0.15)
            .setRestitution(0.35),
          rb
        );
      }
    }
  }

  public step(dt: number): void {
    if (!this.world) return;
    this.world.timestep = Math.min(dt, 1 / 30);
    this.world.step();
  }
}
