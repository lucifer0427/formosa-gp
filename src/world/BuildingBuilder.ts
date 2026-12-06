import * as THREE from 'three';
import type { BadeMapData, BuildingStyle } from '../map/types';

export interface BuildingBuildResult {
  group: THREE.Group;
  windowMaterials: THREE.MeshStandardMaterial[];
}

/**
 * Generates original procedural Taiwan urban building facade textures
 * (washed-pebble / ceramic tile apartments, commercial glass towers, arcade ground floors).
 */
function createFacadeTexture(style: BuildingStyle): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = 256;
  colorCanvas.height = 512;
  const ctx = colorCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = 256;
  emCanvas.height = 512;
  const ectx = emCanvas.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 256, 512);

  if (style === 'commercial') {
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, 256, 512);
    for (let y = 16; y < 480; y += 32) {
      for (let x = 12; x < 244; x += 28) {
        const lit = ((x * 7 + y * 13) % 5) < 3;
        ctx.fillStyle = lit ? '#60a5fa' : '#1e293b';
        ctx.fillRect(x, y, 20, 20);
        if (lit) {
          ectx.fillStyle = ((x + y) % 3 === 0) ? '#fde68a' : '#93c5fd';
          ectx.fillRect(x, y, 20, 20);
        }
      }
    }
  } else if (style === 'arcade') {
    // Taiwan tile apartment with ground-floor arcade shopfront (騎樓)
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 256, 512);
    // Tile horizontal trim bands
    ctx.fillStyle = '#94a3b8';
    for (let y = 0; y < 410; y += 44) {
      ctx.fillRect(0, y, 256, 4);
    }
    // Apartment windows
    for (let y = 14; y < 400; y += 44) {
      for (let x = 16; x < 240; x += 46) {
        const lit = ((x * 3 + y * 11) % 7) < 3;
        ctx.fillStyle = lit ? '#fef3c7' : '#334155';
        ctx.fillRect(x, y, 28, 24);
        if (lit) {
          ectx.fillStyle = '#fcd34d';
          ectx.fillRect(x, y, 28, 24);
        }
      }
    }
    // Ground floor arcade awning + glowing local shopfront
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 420, 256, 92);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(10, 434, 236, 26);
    ectx.fillStyle = '#fbbf24';
    ectx.fillRect(10, 434, 236, 26);
  } else {
    // Residential warm beige / terracotta Taiwan apartment
    ctx.fillStyle = '#d6c7b2';
    ctx.fillRect(0, 0, 256, 512);
    for (let y = 18; y < 490; y += 48) {
      for (let x = 18; x < 238; x += 54) {
        const lit = ((x * 5 + y * 9) % 6) < 2;
        ctx.fillStyle = lit ? '#fef08a' : '#27303f';
        ctx.fillRect(x, y, 32, 26);
        if (lit) {
          ectx.fillStyle = '#fde047';
          ectx.fillRect(x, y, 32, 26);
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;

  return { map, emissiveMap };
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
      roughness: s === 'commercial' ? 0.35 : 0.78,
      metalness: s === 'commercial' ? 0.35 : 0.05,
    });
    matByStyle.set(s, mat);
    windowMaterials.push(mat);
  }

  // Group buildings by bounding box as InstancedMesh per style for blazing-fast 60 FPS!
  const boxesByStyle = new Map<BuildingStyle, THREE.Matrix4[]>();
  for (const s of styles) boxesByStyle.set(s, []);

  const dummy = new THREE.Object3D();
  for (const b of map.buildings) {
    if (b.polygon.length < 3) continue;
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const p of b.polygon) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const w = Math.max(5, maxX - minX);
    const d = Math.max(5, maxZ - minZ);
    const h = Math.max(6, b.height);

    dummy.position.set((minX + maxX) * 0.5, h * 0.5, (minZ + maxZ) * 0.5);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();

    const styleKey: BuildingStyle =
      b.style === 'landmark' ? 'commercial' : b.style;
    boxesByStyle.get(styleKey)?.push(dummy.matrix.clone());
  }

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

  return { group, windowMaterials };
}
