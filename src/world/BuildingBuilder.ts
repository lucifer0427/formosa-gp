import * as THREE from 'three';
import type { BadeMapData, BuildingStyle } from '../map/types';

export interface BuildingBuildResult {
  group: THREE.Group;
  windowMaterials: THREE.MeshStandardMaterial[];
}

/**
 * High-detail 512x1024 procedural Taiwanese urban facades:
 * - Ground floor recessed arcade (騎樓) with concrete pillars & metal rolling shutters
 * - Upper ceramic tile / washed-pebble concrete / curtain glass + window grilles & AC units
 */
function createFacadeTexture(style: BuildingStyle): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W;
  colorCanvas.height = H;
  const ctx = colorCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = W;
  emCanvas.height = H;
  const ectx = emCanvas.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, W, H);

  if (style === 'commercial') {
    ctx.fillStyle = '#263244';
    ctx.fillRect(0, 0, W, H);
    // Curtain wall mullions & varied office bays
    for (let y = 24; y < H - 160; y += 56) {
      for (let x = 20; x < W - 24; x += 52) {
        const lit = ((x * 7 + y * 13) % 7) < 3;
        ctx.fillStyle = lit ? '#475569' : '#162030';
        ctx.fillRect(x, y, 40, 38);
        if (lit) {
          ectx.fillStyle = (x + y) % 3 === 0 ? '#785a28' : '#3b6491';
          ectx.fillRect(x + 2, y + 2, 36, 34);
        }
      }
    }
    // Ground floor dark framed modern retail lobby
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, H - 150, W, 150);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(24, H - 122, W - 48, 108);
    ectx.fillStyle = '#1d4ed8';
    ectx.fillRect(24, H - 124, W - 48, 14);
    for (let mx = 38; mx < W - 40; mx += 72) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(mx - 4, H - 122, 8, 108);
      ctx.fillStyle = '#927042';
      ctx.fillRect(mx + 10, H - 84, 52, 46);
      ectx.fillStyle = '#6b4f26';
      ectx.fillRect(mx + 10, H - 84, 52, 46);
    }
  } else if (style === 'arcade') {
    // Classic Taiwan 騎樓 shophouse apartment (washed-pebble cream + ceramic trim)
    ctx.fillStyle = '#b9ae9c';
    ctx.fillRect(0, 0, W, H);

    // Subtle tile grid lines
    ctx.fillStyle = '#8e8373';
    for (let y = 0; y < H - 180; y += 84) {
      ctx.fillRect(0, y, W, 6);
    }

    // Upper apartment windows + AC condenser boxes + window iron grilles
    for (let y = 22; y < H - 190; y += 84) {
      for (let x = 28; x < W - 36; x += 92) {
        const lit = ((x * 3 + y * 11) % 7) < 3;
        ctx.fillStyle = lit ? '#8a7a52' : '#242d3b';
        ctx.fillRect(x, y, 56, 46);
        if (lit) {
          ectx.fillStyle = '#7c622b';
          ectx.fillRect(x, y, 56, 46);
        }
        // Aluminum window grille bars
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(x + 14, y, 3, 46);
        ctx.fillRect(x + 38, y, 3, 46);
        // External AC unit mounted beside window
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(x + 60, y + 22, 22, 18);
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.arc(x + 69, y + 31, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Ground floor Taiwan Arcade (騎樓) recessed shadow, concrete pillars, rolling shutter, & framed glass door
    ctx.fillStyle = '#141820';
    ctx.fillRect(0, H - 175, W, 175);
    // Concrete arcade pillars
    ctx.fillStyle = '#7c8798';
    ctx.fillRect(0, H - 175, 34, 175);
    ctx.fillRect(W / 2 - 17, H - 175, 34, 175);
    ctx.fillRect(W - 34, H - 175, 34, 175);
    // Rolling steel shutter (left bay)
    ctx.fillStyle = '#475569';
    ctx.fillRect(42, H - 130, W / 2 - 66, 130);
    ctx.fillStyle = '#334155';
    for (let sy = H - 122; sy < H; sy += 14) {
      ctx.fillRect(42, sy, W / 2 - 66, 3);
    }
    // Warm shop glass bay with interior dark doorway & shelving mullions (right bay)
    ctx.fillStyle = '#292524';
    ctx.fillRect(W / 2 + 24, H - 130, W / 2 - 66, 124);
    ctx.fillStyle = '#85652c';
    ctx.fillRect(W / 2 + 34, H - 116, W / 2 - 86, 86);
    ectx.fillStyle = '#715321';
    ectx.fillRect(W / 2 + 34, H - 116, W / 2 - 86, 86);
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(W / 2 + 95, H - 118, 8, 110);
    // Horizontal shop fascia sign
    ctx.fillStyle = '#c2410c';
    ctx.fillRect(20, H - 172, W - 40, 32);
    ectx.fillStyle = '#7c2d12';
    ectx.fillRect(20, H - 172, W - 40, 32);
  } else {
    // Residential Taiwan apartment (warm beige/terracotta tile + AC units)
    ctx.fillStyle = '#b49f88';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#8d7863';
    for (let y = 0; y < H; y += 92) {
      ctx.fillRect(0, y, W, 6);
    }
    for (let y = 26; y < H - 70; y += 92) {
      for (let x = 34; x < W - 44; x += 104) {
        const lit = ((x * 5 + y * 9) % 6) < 2;
        ctx.fillStyle = lit ? '#8c7647' : '#202836';
        ctx.fillRect(x, y, 64, 50);
        if (lit) {
          ectx.fillStyle = '#7c622b';
          ectx.fillRect(x, y, 64, 50);
        }
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(x + 68, y + 26, 22, 18);
      }
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;

  return { map, emissiveMap };
}

/**
 * Computes true oriented center, width, depth, and Y-rotation from polygon's first edge
 * so buildings align parallel to angled Bade District streets.
 */
function extractOrientedFootprint(poly: Array<{ x: number; z: number }>): {
  cx: number;
  cz: number;
  w: number;
  d: number;
  yaw: number;
} {
  let cx = 0;
  let cz = 0;
  for (const p of poly) {
    cx += p.x;
    cz += p.z;
  }
  cx /= poly.length;
  cz /= poly.length;

  const e0 = poly[0];
  const e1 = poly[1];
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
  for (const p of poly) {
    const rx = p.x - cx;
    const rz = p.z - cz;
    const u = rx * ux + rz * uz;
    const v = rx * nx + rz * nz;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  return {
    cx,
    cz,
    w: Math.max(5, maxU - minU),
    d: Math.max(5, maxV - minV),
    yaw: Math.atan2(-uz, ux),
  };
}

export function buildBadeBuildings(map: BadeMapData): BuildingBuildResult {
  const group = new THREE.Group();
  const styles: BuildingStyle[] = ['commercial', 'arcade', 'residential'];
  const matByStyle = new Map<BuildingStyle, THREE.MeshStandardMaterial>();
  const windowMaterials: THREE.MeshStandardMaterial[] = [];

  for (const s of styles) {
    const { map: diff, emissiveMap } = createFacadeTexture(s);
    const mat = new THREE.MeshStandardMaterial({
      map: diff,
      emissive: new THREE.Color(0xffffff),
      emissiveMap,
      emissiveIntensity: 0.35,
      roughness: s === 'commercial' ? 0.32 : 0.78,
      metalness: s === 'commercial' ? 0.38 : 0.06,
    });
    matByStyle.set(s, mat);
    windowMaterials.push(mat);
  }

  const boxesByStyle = new Map<BuildingStyle, THREE.Matrix4[]>();
  for (const s of styles) boxesByStyle.set(s, []);

  const waterTowerMatrices: THREE.Matrix4[] = [];
  const tinRoofMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  map.buildings.forEach((b, idx) => {
    if (b.polygon.length < 3) return;
    const { cx, cz, w, d, yaw } = extractOrientedFootprint(b.polygon);
    const h = Math.max(6, b.height);

    dummy.position.set(cx, h * 0.5, cz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();

    const styleKey: BuildingStyle =
      b.style === 'landmark' ? 'commercial' : b.style;
    boxesByStyle.get(styleKey)?.push(dummy.matrix.clone());

    // Authentic Taiwan rooftop details: stainless-steel water towers & corrugated sheet-metal penthouses
    if (styleKey !== 'commercial' || idx % 3 === 0) {
      dummy.position.set(cx + (idx % 2 === 0 ? 1.8 : -1.8), h + 1.4, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      waterTowerMatrices.push(dummy.matrix.clone());
    }
    if (styleKey !== 'commercial' && idx % 2 === 0) {
      dummy.position.set(cx, h + 1.25, cz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(w * 0.62, 2.5, d * 0.62);
      dummy.updateMatrix();
      tinRoofMatrices.push(dummy.matrix.clone());
    }
  });

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  for (const s of styles) {
    const matrices = boxesByStyle.get(s) ?? [];
    if (matrices.length === 0) continue;
    const inst = new THREE.InstancedMesh(unitBox, matByStyle.get(s)!, matrices.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    matrices.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }

  // Stainless steel cylindrical water towers (台灣不鏽鋼水塔)
  if (waterTowerMatrices.length > 0) {
    const towerGeo = new THREE.CylinderGeometry(0.95, 0.95, 2.4, 12);
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.92,
      roughness: 0.22,
    });
    const towerInst = new THREE.InstancedMesh(
      towerGeo,
      towerMat,
      waterTowerMatrices.length
    );
    waterTowerMatrices.forEach((m, i) => towerInst.setMatrixAt(i, m));
    towerInst.instanceMatrix.needsUpdate = true;
    group.add(towerInst);
  }

  // Corrugated green/slate rooftop extensions (鐵皮頂樓加蓋)
  if (tinRoofMatrices.length > 0) {
    const tinMat = new THREE.MeshStandardMaterial({
      color: 0x2f5d50,
      roughness: 0.6,
      metalness: 0.3,
    });
    const tinInst = new THREE.InstancedMesh(unitBox, tinMat, tinRoofMatrices.length);
    tinRoofMatrices.forEach((m, i) => tinInst.setMatrixAt(i, m));
    tinInst.instanceMatrix.needsUpdate = true;
    group.add(tinInst);
  }

  return { group, windowMaterials };
}
