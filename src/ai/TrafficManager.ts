import * as THREE from 'three';
import type { Point2D } from '../map/types';

interface TrafficAgent {
  mesh: THREE.Group;
  pathIndex: number;
  segmentT: number;
  direction: 1 | -1;
  laneOffset: number;
  speedMs: number;
  isScooter: boolean;
}

/**
 * Toggleable "Bade Daily Traffic" for Free Roam mode:
 * spawns original civilian sedans & iconic Taiwanese scooters cruising along Bade streets.
 */
export class TrafficManager {
  public group = new THREE.Group();
  private agents: TrafficAgent[] = [];
  private path: Point2D[] = [];
  private enabled = false;

  public configure(circuitPath: Point2D[], enabled: boolean): void {
    this.clear();
    this.path = circuitPath;
    this.enabled = enabled;
    this.group.visible = enabled;
    if (!enabled || circuitPath.length < 4) return;

    const colors = [0xe2e8f0, 0x475569, 0x94a3b8, 0x1e293b, 0x2563eb, 0xfacc15];
    const total = 14;
    for (let i = 0; i < total; i++) {
      const isScooter = i % 3 === 0;
      const mesh = isScooter
        ? this.buildScooterMesh(colors[i % colors.length])
        : this.buildCivilianCarMesh(colors[i % colors.length]);
      this.group.add(mesh);

      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      this.agents.push({
        mesh,
        pathIndex: Math.floor((i / total) * circuitPath.length),
        segmentT: 0,
        direction: dir,
        laneOffset: dir * (isScooter ? 6.2 : 3.8),
        speedMs: isScooter ? 11 + (i % 4) : 14 + (i % 5) * 1.4,
        isScooter,
      });
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.agents = [];
  }

  private buildCivilianCarMesh(colorHex: number): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.4, metalness: 0.3 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.72, 4.1), mat);
    body.position.y = 0.56;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.55, 2.0),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2 })
    );
    cabin.position.set(0, 1.12, -0.15);
    g.add(body, cabin);
    return g;
  }

  private buildScooterMesh(colorHex: number): THREE.Group {
    const g = new THREE.Group();
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.75 });
    const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.25 });

    const wheelGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const wz of [0.58, -0.58]) {
      const w = new THREE.Mesh(wheelGeo, darkMat);
      w.position.set(0, 0.22, wz);
      g.add(w);
    }

    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 1.35), mat);
    deck.position.set(0, 0.48, -0.05);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.62, 0.28), mat);
    shield.position.set(0, 0.72, 0.52);
    shield.rotation.x = -0.18;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.65), darkMat);
    seat.position.set(0, 0.71, -0.22);
    const handlebar = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 0.1), darkMat);
    handlebar.position.set(0, 1.05, 0.46);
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
    g.add(deck, shield, seat, handlebar, tail, rider, helmet);
    return g;
  }

  public update(dt: number): void {
    if (!this.enabled || this.path.length < 4) return;
    const n = this.path.length;

    for (const a of this.agents) {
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

      a.mesh.position.set(x, 0.05, z);
      a.mesh.rotation.y = Math.atan2(dx, dz);
    }
  }
}
