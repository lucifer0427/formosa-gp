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
  { text: '八德藥局', bg: '#15803d', fg: '#ffffff' },
  { text: '機車行', bg: '#1d4ed8', fg: '#fde047' },
  { text: '平價剪髮', bg: '#db2777', fg: '#ffffff' },
  { text: '活力早餐', bg: '#d97706', fg: '#ffffff' },
];

function createRoadSignTexture(roadName: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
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

function createBusShelterTexture(roadName: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#065f46';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#fde047';
  ctx.fillRect(0, 0, 512, 18);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`八德公車站 · ${roadName}`, 256, 72);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildTaiwanStreetProps(map: BadeMapData): StreetPropsResult {
  const group = new THREE.Group();
  const signMaterials: THREE.MeshStandardMaterial[] = [];

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.7,
    roughness: 0.35,
  });
  const lampBulbMaterial = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfde047,
    emissiveIntensity: 0.45,
    roughness: 0.2,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 });

  const path = map.circuitPath;
  const roadW = map.roads[0]?.width ?? 18;
  const sidewalkInner = roadW * 0.5 + 0.8;
  const sidewalkMid = roadW * 0.5 + 2.2;
  const curbOuter = roadW * 0.5 + 3.6;

  const poleMatrices: THREE.Matrix4[] = [];
  const armMatrices: THREE.Matrix4[] = [];
  const bulbMatrices: THREE.Matrix4[] = [];
  const trunkMatrices: THREE.Matrix4[] = [];
  const leafMatrices: THREE.Matrix4[] = [];
  const scooterMatrices: THREE.Matrix4[] = [];
  const transformerMatrices: THREE.Matrix4[] = [];

  const dummy = new THREE.Object3D();

  // 1. High-density Street Lamps, Trees, Utility Boxes & Parked Taiwanese Scooters
  for (let i = 0; i < path.length; i++) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const yaw = Math.atan2(dx, dz);

    // Street lamps on both sides alternating every segment -> intense speed parallax!
    const lampSide = i % 2 === 0 ? 1 : -1;
    const lx = a.x + nx * lampSide * sidewalkMid;
    const lz = a.z + nz * lampSide * sidewalkMid;
    dummy.position.set(lx, 4.2, lz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleMatrices.push(dummy.matrix.clone());

    dummy.position.set(lx - nx * lampSide * 1.1, 8.2, lz - nz * lampSide * 1.1);
    dummy.rotation.set(0, yaw, 0);
    dummy.updateMatrix();
    armMatrices.push(dummy.matrix.clone());

    dummy.position.set(lx - nx * lampSide * 1.8, 8.15, lz - nz * lampSide * 1.8);
    dummy.updateMatrix();
    bulbMatrices.push(dummy.matrix.clone());

    // Roadside trees
    if (i % 2 === 1) {
      const tx = a.x - nx * lampSide * (sidewalkMid + 0.4);
      const tz = a.z - nz * lampSide * (sidewalkMid + 0.4);
      dummy.position.set(tx, 1.8, tz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunkMatrices.push(dummy.matrix.clone());

      dummy.position.set(tx, 4.4, tz);
      dummy.scale.set(1, 1.2, 1);
      dummy.updateMatrix();
      leafMatrices.push(dummy.matrix.clone());
    }

    // Green utility transformer box (台式綠色變電箱) every 7 segments
    if (i % 7 === 2) {
      const ux = a.x + nx * sidewalkMid;
      const uz = a.z + nz * sidewalkMid;
      dummy.position.set(ux, 0.82, uz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      transformerMatrices.push(dummy.matrix.clone());
    }

    // Parked rows of Taiwanese scooters along sidewalks
    if (i % 2 === 0) {
      const scSide = i % 4 === 0 ? 1 : -1;
      for (let k = 0; k < 3; k++) {
        const along = (k - 1) * 1.45;
        const sx = a.x + (dx / len) * along + nx * scSide * (sidewalkInner + 0.45);
        const sz = a.z + (dz / len) * along + nz * scSide * (sidewalkInner + 0.45);
        dummy.position.set(sx, 0.62, sz);
        dummy.rotation.set(0, yaw + (scSide > 0 ? -0.45 : 0.45), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        scooterMatrices.push(dummy.matrix.clone());
      }
    }
  }

  const poleInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.13, 0.17, 8.4, 8),
    poleMat,
    poleMatrices.length
  );
  poleMatrices.forEach((m, i) => poleInst.setMatrixAt(i, m));
  poleInst.instanceMatrix.needsUpdate = true;

  const armInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(2.2, 0.14, 0.16),
    poleMat,
    armMatrices.length
  );
  armMatrices.forEach((m, i) => armInst.setMatrixAt(i, m));
  armInst.instanceMatrix.needsUpdate = true;

  const bulbInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.85, 0.2, 0.42),
    lampBulbMaterial,
    bulbMatrices.length
  );
  bulbMatrices.forEach((m, i) => bulbInst.setMatrixAt(i, m));
  bulbInst.instanceMatrix.needsUpdate = true;

  const trunkInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.24, 0.34, 3.6, 7),
    trunkMat,
    trunkMatrices.length
  );
  trunkMatrices.forEach((m, i) => trunkInst.setMatrixAt(i, m));
  trunkInst.instanceMatrix.needsUpdate = true;

  const leafInst = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(2.25, 1),
    leafMat,
    leafMatrices.length
  );
  leafMatrices.forEach((m, i) => leafInst.setMatrixAt(i, m));
  leafInst.instanceMatrix.needsUpdate = true;

  group.add(poleInst, armInst, bulbInst, trunkInst, leafInst);

  // Parked scooters InstancedMesh
  if (scooterMatrices.length > 0) {
    const scGeo = new THREE.BoxGeometry(0.62, 0.85, 1.55);
    const scMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.45,
      roughness: 0.38,
    });
    const scInst = new THREE.InstancedMesh(scGeo, scMat, scooterMatrices.length);
    scooterMatrices.forEach((m, i) => scInst.setMatrixAt(i, m));
    scInst.instanceMatrix.needsUpdate = true;
    group.add(scInst);
  }

  // Green utility transformer boxes InstancedMesh
  if (transformerMatrices.length > 0) {
    const txGeo = new THREE.BoxGeometry(1.35, 1.35, 1.65);
    const txMat = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.6 });
    const txInst = new THREE.InstancedMesh(txGeo, txMat, transformerMatrices.length);
    transformerMatrices.forEach((m, i) => txInst.setMatrixAt(i, m));
    txInst.instanceMatrix.needsUpdate = true;
    group.add(txInst);
  }

  // 2. Taiwan Traffic Lights + Blue Road Signs + Green Bus Shelters at key checkpoints
  for (let i = 0; i < map.checkpoints.length; i += 2) {
    const cp = map.checkpoints[i];
    const nx = -cp.dirZ;
    const nz = cp.dirX;
    const yaw = Math.atan2(cp.dirX, cp.dirZ);

    const tlGroup = new THREE.Group();
    tlGroup.position.set(cp.x + nx * (curbOuter + 0.2), 0, cp.z + nz * (curbOuter + 0.2));
    tlGroup.rotation.y = yaw;

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 6.8, 8), poleMat);
    post.position.y = 3.4;
    tlGroup.add(post);

    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 6.2, 8), poleMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(-3.0, 6.2, 0);
    tlGroup.add(arm);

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
        emissiveIntensity: 2.2,
      })
    );
    greenBulb.position.set(-4.15, 6.2, 0.39);
    tlGroup.add(greenBulb);

    const signTex = createRoadSignTexture(cp.roadName);
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    signMaterials.push(signMat);
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 0.12), signMat);
    signBoard.position.set(-2.4, 6.2, 0.18);
    tlGroup.add(signBoard);

    group.add(tlGroup);

    // Taiwan green bus shelter on opposite sidewalk every 4th checkpoint
    if (i % 4 === 0) {
      const busGroup = new THREE.Group();
      busGroup.position.set(
        cp.x - nx * (sidewalkMid + 0.4),
        0.15,
        cp.z - nz * (sidewalkMid + 0.4)
      );
      busGroup.rotation.y = yaw;
      const shelterRoof = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 0.16, 4.8),
        new THREE.MeshStandardMaterial({ color: 0x065f46, roughness: 0.45 })
      );
      shelterRoof.position.y = 2.65;
      const backGlass = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 2.4, 4.6),
        new THREE.MeshPhysicalMaterial({
          color: 0x94a3b8,
          transparent: true,
          opacity: 0.45,
          roughness: 0.1,
        })
      );
      backGlass.position.set(-0.8, 1.35, 0);
      const busBanner = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.65, 3.6),
        new THREE.MeshStandardMaterial({
          map: createBusShelterTexture(cp.roadName),
          emissive: 0x10b981,
          emissiveIntensity: 0.45,
        })
      );
      busBanner.position.set(0.75, 2.35, 0);
      busGroup.add(shelterRoof, backGlass, busBanner);
      group.add(busGroup);
    }
  }

  // 3. Dense Glowing Vertical Taiwanese Shop Signs protruding over sidewalks facing oncoming traffic
  const shopSignMats = ORIGINAL_SHOP_SIGNS.map((s) => {
    const tex = createVerticalShopSignTexture(s.text, s.bg, s.fg);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(s.bg),
      emissiveMap: tex,
      emissiveIntensity: 0.72,
      roughness: 0.25,
    });
    signMaterials.push(mat);
    return mat;
  });

  const shopGeo = new THREE.BoxGeometry(1.12, 3.6, 0.24);
  const bracketGeo = new THREE.BoxGeometry(1.6, 0.14, 0.14);
  for (let i = 0; i < path.length; i += 2) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const side = i % 4 === 0 ? 1 : -1;
    const signY = 4.9 + (i % 3) * 0.75;
    const overhangDist = roadW * 0.5 + 2.25;

    const mat = shopSignMats[i % shopSignMats.length];
    const sign = new THREE.Mesh(shopGeo, mat);
    sign.position.set(
      a.x + nx * side * overhangDist,
      signY,
      a.z + nz * side * overhangDist
    );
    sign.rotation.y = Math.atan2(dx, dz);
    group.add(sign);

    const bracket = new THREE.Mesh(bracketGeo, poleMat);
    bracket.position.set(
      a.x + nx * side * (overhangDist + 0.9),
      signY + 0.8,
      a.z + nz * side * (overhangDist + 0.9)
    );
    bracket.rotation.y = Math.atan2(dx, dz);
    group.add(bracket);
  }

  // 4. Bade Speed Camera Poles (測速照相機彩蛋點)
  for (const cam of map.speedCameras) {
    const len = Math.hypot(cam.dirX, cam.dirZ) || 1;
    const nx = -cam.dirZ / len;
    const nz = cam.dirX / len;
    const camGroup = new THREE.Group();
    camGroup.position.set(
      cam.x + nx * (roadW * 0.5 + 3.4),
      0,
      cam.z + nz * (roadW * 0.5 + 3.4)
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

    const lens = new THREE.Mesh(
      new THREE.CircleGeometry(0.16, 12),
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0xef4444,
        emissiveIntensity: 1.4,
      })
    );
    lens.position.set(0, 4.45, -0.29);
    lens.rotation.y = Math.PI;
    camGroup.add(lens);

    group.add(camGroup);
  }

  return { group, signMaterials, lampBulbMaterial };
}
