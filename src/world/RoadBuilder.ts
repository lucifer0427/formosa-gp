import * as THREE from 'three';
import type { BadeMapData, Point2D, RoadSegment } from '../map/types';

export interface RoadBuildResult {
  group: THREE.Group;
  roadMaterial: THREE.MeshStandardMaterial;
}

/**
 * Generates procedural Taiwan asphalt PBR texture with double yellow centerline,
 * white dashed lane dividers, red/white curb lines, and subtle aggregate grain.
 */
function createTaiwanRoadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich dark Taiwan asphalt base
    ctx.fillStyle = '#262930';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle asphalt aggregate noise
    for (let i = 0; i < 6000; i++) {
      const x = (i * 73) % 512;
      const y = (i * 197 + Math.floor(i / 512) * 31) % 512;
      const v = 30 + (i % 24);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Curb shoulder strips + Taiwan red no-parking lines near edges
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, 18, 512);
    ctx.fillRect(494, 0, 18, 512);

    ctx.fillStyle = '#dc2626';
    ctx.fillRect(20, 0, 8, 512);
    ctx.fillRect(484, 0, 8, 512);

    // White slow-lane edge lines (機慢車道線)
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(92, 0, 7, 512);
    ctx.fillRect(413, 0, 7, 512);

    // White dashed lane dividers
    ctx.fillStyle = '#e2e8f0';
    for (let y = 24; y < 512; y += 128) {
      ctx.fillRect(172, y, 6, 68);
      ctx.fillRect(334, y, 6, 68);
    }

    // Classic Taiwan double yellow centerline (雙黃實線)
    ctx.fillStyle = '#facc15';
    ctx.fillRect(247, 0, 7, 512);
    ctx.fillRect(258, 0, 7, 512);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates Taiwan scooter two-stage left-turn box (機車待轉區) + zebra crosswalk decal.
 */
function createIntersectionDecalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512);
    // Zebra crosswalk stripes
    ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
    for (let x = 40; x < 472; x += 48) {
      ctx.fillRect(x, 36, 26, 110);
    }
    // Taiwan scooter waiting box (機車待轉區)
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.lineWidth = 10;
    ctx.strokeRect(320, 220, 150, 180);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('機慢車', 395, 290);
    ctx.fillText('待轉區', 395, 336);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRibbonGeometry(points: Point2D[], width: number, yOffset: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const halfW = width * 0.5;
  let distAcc = 0;

  for (let i = 0; i < points.length; i++) {
    const curr = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];

    if (i > 0) {
      distAcc += Math.hypot(curr.x - prev.x, curr.z - prev.z);
    }

    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;

    const nx = -dz;
    const nz = dx;

    positions.push(curr.x - nx * halfW, yOffset, curr.z - nz * halfW);
    positions.push(curr.x + nx * halfW, yOffset, curr.z + nz * halfW);

    normals.push(0, 1, 0, 0, 1, 0);
    const vCoord = distAcc / 18;
    uvs.push(0, vCoord, 1, vCoord);

    if (i < points.length - 1) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function buildPolygonMesh(
  polygon: Point2D[],
  y: number,
  material: THREE.Material
): THREE.Mesh | null {
  if (polygon.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(polygon[0].x, -polygon[0].z);
  for (let i = 1; i < polygon.length; i++) {
    shape.lineTo(polygon[i].x, -polygon[i].z);
  }
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.y = y;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildBadeRoadsAndTerrain(
  map: BadeMapData,
  closedCircuitMode: boolean
): RoadBuildResult {
  const group = new THREE.Group();

  // 1. Base Taoyuan urban ground plane
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x3b4248,
    roughness: 0.95,
    metalness: 0.02,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.04;
  ground.receiveShadow = true;
  group.add(ground);

  // 2. Public Parks (Green grass polygons)
  const parkMat = new THREE.MeshStandardMaterial({
    color: 0x2f6f3e,
    roughness: 0.92,
    metalness: 0.0,
  });
  for (const park of map.parks) {
    const mesh = buildPolygonMesh(park.polygon, 0.01, parkMat);
    if (mesh) group.add(mesh);
  }

  // 3. Taoyuan Ponds & Canals (Reflective PBR water)
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e5a78,
    roughness: 0.09,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 0.9,
  });
  for (const water of map.waters) {
    const mesh = buildPolygonMesh(water.polygon, 0.04, waterMat);
    if (mesh) group.add(mesh);
  }

  // 4. Roads with Taiwan markings PBR material
  const roadTex = createTaiwanRoadTexture();
  const roadMaterial = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughness: 0.78,
    metalness: 0.06,
  });

  const buildRoad = (road: RoadSegment, yOffset: number) => {
    if (road.points.length < 2) return;
    const geo = buildRibbonGeometry(road.points, road.width, yOffset);
    const mesh = new THREE.Mesh(geo, roadMaterial);
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  for (const road of map.roads) {
    buildRoad(road, road.isCircuit ? 0.05 : 0.03);
  }

  // 5. Start/Finish Gantry + Checkered Line
  const start = map.startGrid;
  const startGeo = new THREE.PlaneGeometry(map.roads[0]?.width ?? 18, 4.2);
  const startCanvas = document.createElement('canvas');
  startCanvas.width = 256;
  startCanvas.height = 64;
  const sctx = startCanvas.getContext('2d');
  if (sctx) {
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 8; c++) {
        sctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#0f172a';
        sctx.fillRect(c * 32, r * 32, 32, 32);
      }
    }
  }
  const startTex = new THREE.CanvasTexture(startCanvas);
  startTex.colorSpace = THREE.SRGBColorSpace;
  const startLine = new THREE.Mesh(
    startGeo,
    new THREE.MeshStandardMaterial({ map: startTex, roughness: 0.6 })
  );
  startLine.rotation.x = -Math.PI / 2;
  startLine.rotation.z = -start.headingRad;
  startLine.position.set(start.x, 0.075, start.z);
  group.add(startLine);

  // Start/Finish overhead gantry arch
  const gantry = buildStartGantry(map.roads[0]?.width ?? 18, map.title);
  gantry.position.set(start.x, 0, start.z);
  gantry.rotation.y = start.headingRad;
  group.add(gantry);

  // 6. Taiwan Zebra Crosswalk + Scooter Box decals at checkpoints
  const decalTex = createIntersectionDecalTexture();
  const decalMat = new THREE.MeshStandardMaterial({
    map: decalTex,
    transparent: true,
    roughness: 0.75,
    depthWrite: false,
  });
  const decalGeo = new THREE.PlaneGeometry(14, 14);
  for (let i = 1; i < map.checkpoints.length; i += 3) {
    const cp = map.checkpoints[i];
    const decal = new THREE.Mesh(decalGeo, decalMat);
    decal.rotation.x = -Math.PI / 2;
    decal.rotation.z = -Math.atan2(cp.dirX, cp.dirZ);
    decal.position.set(cp.x, 0.072, cp.z);
    group.add(decal);
  }

  // 7. Closed-Circuit Racing Barriers (Red/White FIA-style curb barriers)
  if (closedCircuitMode) {
    const barriers = buildCircuitBarrierMeshes(map);
    group.add(barriers);
  }

  return { group, roadMaterial };
}

function buildStartGantry(roadWidth: number, title: string): THREE.Group {
  const g = new THREE.Group();
  const half = roadWidth * 0.5 + 1.4;
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.6,
    roughness: 0.3,
  });
  for (const sx of [-half, half]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8.5, 0.9), pillarMat);
    p.position.set(sx, 4.25, 0);
    p.castShadow = true;
    g.add(p);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 1024, 0);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.5, '#1e3a8a');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 192);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, 1024, 14);
    ctx.fillRect(0, 178, 1024, 14);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 56px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`FORMOSA GP · ${title}`, 512, 98);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(roadWidth + 3.6, 2.2, 0.9),
    new THREE.MeshStandardMaterial({
      map: tex,
      emissive: 0x1e40af,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    })
  );
  banner.position.set(0, 7.8, 0);
  g.add(banner);

  return g;
}

function buildCircuitBarrierMeshes(map: BadeMapData): THREE.Group {
  const g = new THREE.Group();
  const path = map.circuitPath;
  const roadWidth = map.roads[0]?.width ?? 18;
  const halfOffset = roadWidth * 0.5 + 2.8;

  const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.55 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 });
  const unitGeo = new THREE.BoxGeometry(0.65, 1.05, 1);

  const redMatrices: THREE.Matrix4[] = [];
  const whiteMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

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

    for (const side of [-1, 1]) {
      dummy.position.set(
        (a.x + b.x) * 0.5 + nx * side * halfOffset,
        0.52,
        (a.z + b.z) * 0.5 + nz * side * halfOffset
      );
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, len * 0.96);
      dummy.updateMatrix();
      if ((i + (side > 0 ? 1 : 0)) % 2 === 0) {
        redMatrices.push(dummy.matrix.clone());
      } else {
        whiteMatrices.push(dummy.matrix.clone());
      }
    }
  }

  const redInst = new THREE.InstancedMesh(unitGeo, redMat, redMatrices.length);
  redMatrices.forEach((m, idx) => redInst.setMatrixAt(idx, m));
  redInst.instanceMatrix.needsUpdate = true;

  const whiteInst = new THREE.InstancedMesh(unitGeo, whiteMat, whiteMatrices.length);
  whiteMatrices.forEach((m, idx) => whiteInst.setMatrixAt(idx, m));
  whiteInst.instanceMatrix.needsUpdate = true;

  g.add(redInst, whiteInst);
  return g;
}
