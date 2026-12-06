import * as THREE from 'three';
import type { BadeMapData } from '../map/types';

export interface StreetPropsResult {
  group: THREE.Group;
  signMaterials: THREE.MeshStandardMaterial[];
  lampBulbMaterial: THREE.MeshStandardMaterial;
}

/**
 * 100% original fictional Taiwanese shop signs (zero real commercial trademarks).
 */
const ORIGINAL_SHOP_SIGNS = [
  { text: '24H 便利坊', bg: '#059669', fg: '#ffffff' },
  { text: '埤塘手搖茶', bg: '#0284c7', fg: '#fef08a' },
  { text: '八德牛肉麵', bg: '#b91c1c', fg: '#fef08a' },
  { text: '桃園滷肉飯', bg: '#ea580c', fg: '#ffffff' },
  { text: '大湳豆花冰', bg: '#7c3aed', fg: '#ffffff' },
  { text: '在地咖啡館', bg: '#1e293b', fg: '#38bdf8' },
];

function createRoadSignTexture(roadName: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  // Classic Taiwan blue-background white-text road sign
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 56px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(roadName, 256, 82);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createVerticalShopSignTexture(
  text: string,
  bg: string,
  fg: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 128, 512);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 116, 500);
  ctx.fillStyle = fg;
  ctx.font = '900 54px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...text];
  const step = 440 / Math.max(1, chars.length);
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, 64, 52 + idx * step);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildTaiwanStreetProps(map: BadeMapData): StreetPropsResult {
  const group = new THREE.Group();
  const signMaterials: THREE.MeshStandardMaterial[] = [];

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.65,
    roughness: 0.4,
  });
  const lampBulbMaterial = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfde047,
    emissiveIntensity: 0.4,
    roughness: 0.2,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 });

  const path = map.circuitPath;
  const roadW = map.roads[0]?.width ?? 18;
  const curbOffset = roadW * 0.5 + 3.8;

  const poleMatrices: THREE.Matrix4[] = [];
  const bulbMatrices: THREE.Matrix4[] = [];
  const trunkMatrices: THREE.Matrix4[] = [];
  const leafMatrices: THREE.Matrix4[] = [];

  const dummy = new THREE.Object3D();

  // 1. Street lamps & roadside trees along circuit using InstancedMesh
  for (let i = 0; i < path.length; i += 2) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const side = i % 4 === 0 ? 1 : -1;

    // Street lamp
    const lx = a.x + nx * side * curbOffset;
    const lz = a.z + nz * side * curbOffset;
    dummy.position.set(lx, 4.2, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleMatrices.push(dummy.matrix.clone());

    dummy.position.set(lx - nx * side * 1.4, 8.2, lz - nz * side * 1.4);
    dummy.updateMatrix();
    bulbMatrices.push(dummy.matrix.clone());

    // Roadside tree on opposite side
    const tx = a.x - nx * side * (curbOffset + 2.4);
    const tz = a.z - nz * side * (curbOffset + 2.4);
    dummy.position.set(tx, 1.8, tz);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    trunkMatrices.push(dummy.matrix.clone());

    dummy.position.set(tx, 4.4, tz);
    dummy.scale.set(1, 1.15, 1);
    dummy.updateMatrix();
    leafMatrices.push(dummy.matrix.clone());
  }

  const poleGeo = new THREE.CylinderGeometry(0.14, 0.18, 8.4, 8);
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, poleMatrices.length);
  poleMatrices.forEach((m, i) => poleInst.setMatrixAt(i, m));
  poleInst.instanceMatrix.needsUpdate = true;

  const bulbGeo = new THREE.BoxGeometry(0.9, 0.22, 0.4);
  const bulbInst = new THREE.InstancedMesh(bulbGeo, lampBulbMaterial, bulbMatrices.length);
  bulbMatrices.forEach((m, i) => bulbInst.setMatrixAt(i, m));
  bulbInst.instanceMatrix.needsUpdate = true;

  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.34, 3.6, 7);
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trunkMatrices.length);
  trunkMatrices.forEach((m, i) => trunkInst.setMatrixAt(i, m));
  trunkInst.instanceMatrix.needsUpdate = true;

  const leafGeo = new THREE.DodecahedronGeometry(2.2, 0);
  const leafInst = new THREE.InstancedMesh(leafGeo, leafMat, leafMatrices.length);
  leafMatrices.forEach((m, i) => leafInst.setMatrixAt(i, m));
  leafInst.instanceMatrix.needsUpdate = true;

  group.add(poleInst, bulbInst, trunkInst, leafInst);

  // 2. Taiwan Traffic Lights + Blue Road Name Signs at key checkpoints
  for (let i = 0; i < map.checkpoints.length; i += 2) {
    const cp = map.checkpoints[i];
    const nx = -cp.dirZ;
    const nz = cp.dirX;
    const yaw = Math.atan2(cp.dirX, cp.dirZ);

    const tlGroup = new THREE.Group();
    tlGroup.position.set(cp.x + nx * (curbOffset + 0.5), 0, cp.z + nz * (curbOffset + 0.5));
    tlGroup.rotation.y = yaw;

    // Vertical post + horizontal traffic light arm
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 6.8, 8), poleMat);
    post.position.y = 3.4;
    tlGroup.add(post);

    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 6.2, 8), poleMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(-3.0, 6.2, 0);
    tlGroup.add(arm);

    // Traffic signal box (red/yellow/green)
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.55, 0.35),
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.5 })
    );
    box.position.set(-4.6, 6.2, 0.2);
    tlGroup.add(box);

    const greenBulb = new THREE.Mesh(
      new THREE.CircleGeometry(0.16, 12),
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x22c55e,
        emissiveIntensity: 2.0,
      })
    );
    greenBulb.position.set(-4.15, 6.2, 0.39);
    tlGroup.add(greenBulb);

    // Classic Taiwan blue road name sign
    const signTex = createRoadSignTexture(cp.roadName);
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.25,
      roughness: 0.4,
    });
    signMaterials.push(signMat);
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 0.12), signMat);
    signBoard.position.set(-2.4, 6.2, 0.18);
    tlGroup.add(signBoard);

    group.add(tlGroup);
  }

  // 3. Original vertical glowing Taiwanese shop signs along street sides
  const shopSignMats = ORIGINAL_SHOP_SIGNS.map((s) => {
    const tex = createVerticalShopSignTexture(s.text, s.bg, s.fg);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(s.bg),
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    signMaterials.push(mat);
    return mat;
  });

  const shopGeo = new THREE.BoxGeometry(0.24, 3.6, 1.0);
  for (let i = 1; i < path.length; i += 4) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const side = i % 8 === 1 ? 1 : -1;
    const mat = shopSignMats[i % shopSignMats.length];
    const sign = new THREE.Mesh(shopGeo, mat);
    sign.position.set(
      a.x + nx * side * (curbOffset + 4.8),
      5.2,
      a.z + nz * side * (curbOffset + 4.8)
    );
    sign.rotation.y = Math.atan2(dx, dz);
    group.add(sign);
  }

  // 4. Bade Speed Camera Poles (測速照相機彩蛋點)
  for (const cam of map.speedCameras) {
    const len = Math.hypot(cam.dirX, cam.dirZ) || 1;
    const nx = -cam.dirZ / len;
    const nz = cam.dirX / len;
    const camGroup = new THREE.Group();
    camGroup.position.set(
      cam.x + nx * (roadW * 0.5 + 3.2),
      0,
      cam.z + nz * (roadW * 0.5 + 3.2)
    );
    camGroup.rotation.y = Math.atan2(cam.dirX, cam.dirZ);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.2, 8), poleMat);
    pole.position.y = 2.1;
    camGroup.add(pole);

    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.95, 0.55),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 })
    );
    housing.position.set(0, 4.3, 0);
    camGroup.add(housing);

    // Warning triangle emblem + lens
    const lens = new THREE.Mesh(
      new THREE.CircleGeometry(0.16, 12),
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0xef4444,
        emissiveIntensity: 0.8,
      })
    );
    lens.position.set(0, 4.45, -0.29);
    lens.rotation.y = Math.PI;
    camGroup.add(lens);

    group.add(camGroup);
  }

  return { group, signMaterials, lampBulbMaterial };
}
