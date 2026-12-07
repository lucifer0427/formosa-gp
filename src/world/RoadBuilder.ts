import * as THREE from 'three';
import type { BadeMapData, Point2D, RoadSegment } from '../map/types';

export interface RoadBuildResult {
  group: THREE.Group;
  roadMaterial: THREE.MeshStandardMaterial;
}

/**
 * Generates a 1024x1024 Taiwan asphalt PBR texture trio:
 * - Diffuse map: rich dark asphalt, wheel wear tracks, irregular asphalt repair patches,
 *   manhole covers, double yellow centerline, white dashed lane lines, slow-lane lines,
 *   red curb lines, and white forward/turn arrows + "慢" markings.
 * - Normal map: procedural aggregate stone bump + patch seam edges.
 * - Roughness map: smoother tire tracks & reflective wet puddle zones for Rain mode.
 */
let cachedRoadTextures: {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null = null;

function createTaiwanRoadTextures(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  if (cachedRoadTextures) return cachedRoadTextures;

  const S = 1024;
  const diffC = document.createElement('canvas');
  diffC.width = S;
  diffC.height = S;
  const ctx = diffC.getContext('2d')!;

  const RS = 512;
  const roughC = document.createElement('canvas');
  roughC.width = RS;
  roughC.height = RS;
  const rctx = roughC.getContext('2d')!;

  const heightBuf = new Float32Array(RS * RS);

  // Base dark asphalt
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#d4d4d4';
  rctx.fillRect(0, 0, RS, RS);

  // Subtle tire wear wheel tracks in each lane
  const laneTrackXs = [150, 230, 340, 420, 604, 684, 794, 874];
  for (const tx of laneTrackXs) {
    const grad = ctx.createLinearGradient(tx - 24, 0, tx + 24, 0);
    grad.addColorStop(0, 'rgba(15,17,21,0)');
    grad.addColorStop(0.5, 'rgba(15,17,21,0.32)');
    grad.addColorStop(1, 'rgba(15,17,21,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(tx - 24, 0, 48, S);

    rctx.fillStyle = 'rgba(135,135,135,0.45)';
    rctx.fillRect(tx * 0.5 - 8, 0, 16, RS);
  }

  // Fine asphalt aggregate grain + 512x512 height buffer for fast Sobel normal map
  for (let i = 0; i < 24000; i++) {
    const x = (i * 173 + (i % 97) * 19) % S;
    const y = (i * 317 + Math.floor(i / 180) * 43) % S;
    const grain = ((i * 53) % 28) - 14;
    const v = 38 + grain;
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
    heightBuf[(y >> 1) * RS + (x >> 1)] = 0.5 + grain * 0.025;
  }

  // Authentic Taiwan darker asphalt repair patches & hairline tar cracks
  const patches = [
    { x: 145, y: 180, w: 96, h: 170 },
    { x: 640, y: 540, w: 130, h: 110 },
    { x: 310, y: 780, w: 85, h: 145 },
  ];
  for (const p of patches) {
    ctx.fillStyle = 'rgba(16, 18, 23, 0.72)';
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.strokeStyle = 'rgba(10, 12, 16, 0.9)';
    ctx.lineWidth = 4;
    ctx.strokeRect(p.x, p.y, p.w, p.h);

    rctx.fillStyle = '#9a9a9a';
    rctx.fillRect(p.x * 0.5, p.y * 0.5, p.w * 0.5, p.h * 0.5);
  }

  // Irregular wet puddle zones in roughnessMap
  const puddles = [
    { x: 110, y: 180, rx: 38, ry: 55 },
    { x: 380, y: 105, rx: 45, ry: 65 },
    { x: 290, y: 370, rx: 40, ry: 48 },
  ];
  for (const pd of puddles) {
    const pgrad = rctx.createRadialGradient(pd.x, pd.y, 6, pd.x, pd.y, pd.ry);
    pgrad.addColorStop(0, '#222222');
    pgrad.addColorStop(0.7, '#555555');
    pgrad.addColorStop(1, 'rgba(200,200,200,0)');
    rctx.fillStyle = pgrad;
    rctx.beginPath();
    rctx.ellipse(pd.x, pd.y, pd.rx, pd.ry, 0.2, 0, Math.PI * 2);
    rctx.fill();
  }

  // Metallic street manhole covers (人孔蓋)
  for (const [mx, my] of [
    [290, 280],
    [735, 680],
  ]) {
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.arc(mx, my, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3;
    ctx.stroke();
    rctx.fillStyle = '#555555';
    rctx.beginPath();
    rctx.arc(mx * 0.5, my * 0.5, 9, 0, Math.PI * 2);
    rctx.fill();
  }

  // Curb shoulders + Taiwan red no-parking lines
  ctx.fillStyle = '#47505a';
  ctx.fillRect(0, 0, 26, S);
  ctx.fillRect(S - 26, 0, 26, S);

  ctx.fillStyle = '#c81e1e';
  ctx.fillRect(28, 0, 12, S);
  ctx.fillRect(S - 40, 0, 12, S);

  // White slow-lane edge lines
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(154, 0, 11, S);
  ctx.fillRect(S - 165, 0, 11, S);

  // High-frequency white dashed lane dividers
  ctx.fillStyle = '#cbd5e1';
  for (let y = 24; y < S; y += 256) {
    ctx.fillRect(336, y, 10, 130);
    ctx.fillRect(678, y, 10, 130);
  }

  // Classic Taiwan double yellow centerline
  ctx.fillStyle = '#eab308';
  ctx.fillRect(498, 0, 11, S);
  ctx.fillRect(515, 0, 11, S);

  // Crisp painted road arrows & Taiwan "慢" marking (Right-hand drive: left lane points opposite)
  ctx.fillStyle = 'rgba(210, 218, 228, 0.9)';
  drawRoadArrow(ctx, 252, 620, true);
  drawRoadArrow(ctx, 772, 360, false);

  ctx.font = '900 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('慢', S - 95, 512);
  ctx.save();
  ctx.translate(95, 512);
  ctx.rotate(Math.PI);
  ctx.fillText('慢', 0, 0);
  ctx.restore();

  // Fast 512x512 Sobel normal map
  const normC = document.createElement('canvas');
  normC.width = RS;
  normC.height = RS;
  const nctx = normC.getContext('2d')!;
  const imgData = nctx.createImageData(RS, RS);
  const d = imgData.data;
  for (let y = 0; y < RS; y++) {
    const ym = (y - 1 + RS) % RS;
    const yp = (y + 1) % RS;
    for (let x = 0; x < RS; x++) {
      const xm = (x - 1 + RS) % RS;
      const xp = (x + 1) % RS;
      const dx = (heightBuf[y * RS + xp] - heightBuf[y * RS + xm]) * 1.4;
      const dy = (heightBuf[yp * RS + x] - heightBuf[ym * RS + x]) * 1.4;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, nz);
      const idx = (y * RS + x) * 4;
      d[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  nctx.putImageData(imgData, 0, 0);

  const map = new THREE.CanvasTexture(diffC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 16;

  const normalMap = new THREE.CanvasTexture(normC);
  normalMap.wrapS = THREE.ClampToEdgeWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  cachedRoadTextures = { map, normalMap, roughnessMap };
  return cachedRoadTextures;
}

function drawRoadArrow(ctx: CanvasRenderingContext2D, cx: number, cy: number, flip = false): void {
  const dir = flip ? -1 : 1;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 68 * dir);
  ctx.lineTo(cx + 28, cy - 22 * dir);
  ctx.lineTo(cx + 10, cy - 22 * dir);
  ctx.lineTo(cx + 10, cy + 56 * dir);
  ctx.lineTo(cx - 10, cy + 56 * dir);
  ctx.lineTo(cx - 10, cy - 22 * dir);
  ctx.lineTo(cx - 28, cy - 22 * dir);
  ctx.closePath();
  ctx.fill();
}

function createSidewalkBrickTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  // Classic Taiwanese terracotta red-brick sidewalk + concrete edge curb
  ctx.fillStyle = '#9a4f3d';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    const shift = (y / 32) % 2 === 0 ? 0 : 16;
    for (let x = -16; x < 256; x += 32) {
      ctx.fillStyle = ((x + y) % 64 === 0) ? '#884232' : '#a85a46';
      ctx.fillRect(x + shift + 2, y + 2, 28, 28);
    }
  }
  // Concrete curb strips on borders
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 26, 256);
  ctx.fillRect(230, 0, 26, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createIntersectionDecalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);
  ctx.fillStyle = 'rgba(205, 214, 224, 0.88)';
  for (let x = 40; x < 472; x += 48) {
    ctx.fillRect(x, 36, 26, 110);
  }
  ctx.strokeStyle = 'rgba(205, 214, 224, 0.9)';
  ctx.lineWidth = 10;
  ctx.strokeRect(320, 220, 150, 180);
  ctx.fillStyle = 'rgba(205, 214, 224, 0.9)';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('機慢車', 395, 290);
  ctx.fillText('待轉區', 395, 336);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRibbonGeometry(
  points: Point2D[],
  width: number,
  yOffset: number,
  uvTileLength = 7.5,
  lateralShift = 0
): THREE.BufferGeometry {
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
    const cx = curr.x + nx * lateralShift;
    const cz = curr.z + nz * lateralShift;

    positions.push(cx - nx * halfW, yOffset, cz - nz * halfW);
    positions.push(cx + nx * halfW, yOffset, cz + nz * halfW);

    normals.push(0, 1, 0, 0, 1, 0);
    const vCoord = distAcc / uvTileLength;
    uvs.push(0, vCoord, 1, vCoord);

    if (i < points.length - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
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

  // 1. Base Taoyuan urban ground plane (subdivided + lowered + polygonOffset pushed back to prevent z-fighting)
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f36,
    roughness: 0.95,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: 4,
    polygonOffsetUnits: 4,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(5400, 5400, 24, 24), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.25;
  ground.receiveShadow = true;
  group.add(ground);

  // 2. Public Parks
  const parkMat = new THREE.MeshStandardMaterial({
    color: 0x2d6a3e,
    roughness: 0.9,
    metalness: 0.0,
  });
  for (const park of map.parks) {
    const mesh = buildPolygonMesh(park.polygon, 0.02, parkMat);
    if (mesh) group.add(mesh);
  }

  // 3. Reflective Taoyuan Ponds & Canals
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c4a6e,
    roughness: 0.06,
    metalness: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 0.95,
    envMapIntensity: 1.65,
  });
  for (const water of map.waters) {
    const mesh = buildPolygonMesh(water.polygon, 0.04, waterMat);
    if (mesh) group.add(mesh);
  }

  // 4. 1024px Taiwan Asphalt PBR Roads (high-frequency 7.5m UV repeat for speed sense!)
  const { map: diffMap, normalMap, roughnessMap } = createTaiwanRoadTextures();
  const roadMaterial = new THREE.MeshStandardMaterial({
    map: diffMap,
    normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap,
    roughness: 0.72,
    metalness: 0.08,
    envMapIntensity: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const sidewalkTex = createSidewalkBrickTexture();
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    roughness: 0.86,
    metalness: 0.04,
  });

  const buildRoad = (road: RoadSegment, yOffset: number) => {
    if (road.points.length < 2) return;
    const geo = buildRibbonGeometry(road.points, road.width, yOffset, 7.5, 0);
    const mesh = new THREE.Mesh(geo, roadMaterial);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);

    // Raised Taiwanese red-brick sidewalks along main circuit edges (avoids cutting across junctions)
    if (road.isCircuit) {
      const swWidth = 3.2;
      const swOffset = road.width * 0.5 + swWidth * 0.5;
      for (const side of [-1, 1]) {
        const swGeo = buildRibbonGeometry(
          road.points,
          swWidth,
          yOffset + 0.04,
          4.2,
          side * swOffset
        );
        const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
        swMesh.receiveShadow = true;
        swMesh.frustumCulled = false;
        group.add(swMesh);
      }
    }
  };

  for (const road of map.roads) {
    buildRoad(road, road.isCircuit ? 0.05 : 0.03);
  }

  // 5. Glowing Amber Cat's-Eye Centerline Reflectors (InstancedMesh)
  const path = map.circuitPath;
  const studMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const studGeo = new THREE.BoxGeometry(0.18, 0.045, 0.18);
  const studMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < path.length; i++) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const steps = Math.max(1, Math.floor(len / 12));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dummy.position.set(a.x + dx * t, 0.068, a.z + dz * t);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      studMatrices.push(dummy.matrix.clone());
    }
  }
  const studInst = new THREE.InstancedMesh(studGeo, studMat, studMatrices.length);
  studMatrices.forEach((m, idx) => studInst.setMatrixAt(idx, m));
  studInst.instanceMatrix.needsUpdate = true;
  group.add(studInst);

  // 6. Start/Finish Checkered Line & Overhead Gantry
  const start = map.startGrid;
  const startGeo = new THREE.PlaneGeometry(map.roads[0]?.width ?? 18, 4.2);
  const startCanvas = document.createElement('canvas');
  startCanvas.width = 256;
  startCanvas.height = 64;
  const sctx = startCanvas.getContext('2d');
  if (sctx) {
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 8; c++) {
        sctx.fillStyle = (r + c) % 2 === 0 ? '#cbd5e1' : '#0f172a';
        sctx.fillRect(c * 32, r * 32, 32, 32);
      }
    }
  }
  const startTex = new THREE.CanvasTexture(startCanvas);
  startTex.colorSpace = THREE.SRGBColorSpace;
  const startLine = new THREE.Mesh(
    startGeo,
    new THREE.MeshStandardMaterial({
      map: startTex,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  startLine.rotation.x = -Math.PI / 2;
  startLine.rotation.z = -start.headingRad;
  startLine.position.set(start.x, 0.075, start.z);
  group.add(startLine);

  const gantry = buildStartGantry(map.roads[0]?.width ?? 18, map.title);
  gantry.position.set(start.x, 0, start.z);
  gantry.rotation.y = start.headingRad;
  group.add(gantry);

  // 7. Taiwan Zebra Crosswalk + Scooter Box decals
  const decalTex = createIntersectionDecalTexture();
  const decalMat = new THREE.MeshStandardMaterial({
    map: decalTex,
    transparent: true,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.35,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const decalGeo = new THREE.PlaneGeometry(14, 14);
  for (let i = 1; i < map.checkpoints.length; i += 2) {
    const cp = map.checkpoints[i];
    const decal = new THREE.Mesh(decalGeo, decalMat);
    decal.rotation.x = -Math.PI / 2;
    decal.rotation.z = -Math.atan2(cp.dirX, cp.dirZ);
    decal.position.set(cp.x, 0.072, cp.z);
    group.add(decal);
  }

  // 8. Outer Street Containment Barriers (matching PhysicsWorld barriers)
  const barriers = buildCircuitBarrierMeshes(map, closedCircuitMode);
  group.add(barriers);

  return { group, roadMaterial };
}

function buildStartGantry(roadWidth: number, title: string): THREE.Group {
  const g = new THREE.Group();
  const half = roadWidth * 0.5 + 1.8;
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.65,
    roughness: 0.28,
  });
  for (const sx of [-half, half]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.95, 8.8, 0.95), pillarMat);
    p.position.set(sx, 4.4, 0);
    p.castShadow = true;
    g.add(p);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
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

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(roadWidth + 4.4, 2.2, 0.9),
    new THREE.MeshStandardMaterial({
      map: tex,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.8,
      roughness: 0.25,
    })
  );
  banner.position.set(0, 8.0, 0);
  g.add(banner);

  return g;
}

function buildCircuitBarrierMeshes(map: BadeMapData, closedCircuitMode: boolean): THREE.Group {
  const g = new THREE.Group();
  const path = map.circuitPath;
  const roadWidth = map.roads[0]?.width ?? 18;
  const halfOffset = roadWidth * 0.5 + (closedCircuitMode ? 3.1 : 4.1);

  const redMat = new THREE.MeshStandardMaterial({
    color: closedCircuitMode ? 0xdc2626 : 0x334155,
    roughness: 0.45,
    metalness: closedCircuitMode ? 0.1 : 0.6,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: closedCircuitMode ? 0xf1f5f9 : 0x64748b,
    roughness: 0.45,
    metalness: closedCircuitMode ? 0.1 : 0.65,
  });
  const unitGeo = new THREE.BoxGeometry(0.42, closedCircuitMode ? 0.98 : 0.72, 1);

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
      dummy.scale.set(1, 1, len * 0.97);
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
