import * as THREE from 'three';
import type { BadeMapData, LandmarkSpec } from '../map/types';

export interface LandmarksResult {
  group: THREE.Group;
  emissiveMaterials: THREE.MeshStandardMaterial[];
}

function createBannerTexture(title: string, bg: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 500, 116);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 66);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildPlazaLandmark(lm: LandmarkSpec, emissives: THREE.MeshStandardMaterial[]): THREE.Group {
  const g = new THREE.Group();
  // Modern glass curtain-wall shopping & cinema plaza (100% original design)
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e3a5f,
    metalness: 0.45,
    roughness: 0.14,
    clearcoat: 1.0,
  });
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(lm.scaleX, 22, lm.scaleZ),
    glassMat
  );
  base.position.y = 11;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  const crownMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.65,
    roughness: 0.25,
  });
  emissives.push(crownMat);
  const crown = new THREE.Mesh(
    new THREE.BoxGeometry(lm.scaleX + 1.2, 1.4, lm.scaleZ + 1.2),
    crownMat
  );
  crown.position.y = 22.2;
  g.add(crown);

  const bannerTex = createBannerTexture(lm.name, '#0f172a', '#38bdf8');
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.5,
    roughness: 0.25,
  });
  emissives.push(bannerMat);
  const banner = new THREE.Mesh(new THREE.BoxGeometry(22, 4.8, 0.6), bannerMat);
  banner.position.set(0, 17, lm.scaleZ * 0.5 + 0.4);
  g.add(banner);
  return g;
}

function buildPondParkLandmark(lm: LandmarkSpec): THREE.Group {
  const g = new THREE.Group();
  // Wooden boardwalk & elevated eco-pavilion inspired by Bade Pond Ecology Park
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x065f46, roughness: 0.6 });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(24, 0.5, 6), woodMat);
  deck.position.set(0, 0.4, 0);
  g.add(deck);

  for (const sx of [-4, 4]) {
    for (const sz of [-2.4, 2.4]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 4.2, 8), woodMat);
      post.position.set(sx, 2.5, sz);
      g.add(post);
    }
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 2.6, 4), roofMat);
  roof.rotation.y = Math.PI / 4;
  roof.position.set(0, 5.8, 0);
  roof.castShadow = true;
  g.add(roof);

  const signTex = createBannerTexture(lm.name, '#065f46', '#fde047');
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(12, 2.6, 0.4),
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.5 })
  );
  sign.position.set(0, 2.4, 8);
  g.add(sign);
  return g;
}

function buildNightMarketLandmark(lm: LandmarkSpec, emissives: THREE.MeshStandardMaterial[]): THREE.Group {
  const g = new THREE.Group();
  // Glowing neon archway + warm festival lantern strings for Bade Night Market
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.45,
  });
  for (const sx of [-11, 11]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(1.4, 9.5, 1.4), pillarMat);
    p.position.set(sx, 4.75, 0);
    g.add(p);
  }
  const archTex = createBannerTexture(lm.name, '#7f1d1d', '#facc15');
  const archMat = new THREE.MeshStandardMaterial({
    map: archTex,
    emissive: 0xf97316,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  emissives.push(archMat);
  const arch = new THREE.Mesh(new THREE.BoxGeometry(24, 3.6, 1.2), archMat);
  arch.position.set(0, 9.2, 0);
  g.add(arch);

  // Warm lantern row
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf97316,
    emissiveIntensity: 1.5,
  });
  emissives.push(lanternMat);
  const lanternGeo = new THREE.SphereGeometry(0.55, 8, 8);
  for (let i = -9; i <= 9; i += 3) {
    const l = new THREE.Mesh(lanternGeo, lanternMat);
    l.position.set(i, 6.8, -6);
    g.add(l);
  }
  return g;
}

function buildMrtZoneLandmark(lm: LandmarkSpec, emissives: THREE.MeshStandardMaterial[]): THREE.Group {
  const g = new THREE.Group();
  // Iconic Taoyuan elevated transit piers + yellow/black safety fencing
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 });
  const fenceMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xca8a04,
    emissiveIntensity: 0.25,
    roughness: 0.6,
  });
  emissives.push(fenceMat);

  const count = Math.max(2, Math.floor(lm.scaleZ / 24));
  for (let i = 0; i < count; i++) {
    const zPos = -lm.scaleZ * 0.5 + i * 24;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 10, 2.6), concreteMat);
    pier.position.set(0, 5, zPos);
    pier.castShadow = true;
    g.add(pier);
  }

  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(8.5, 1.8, lm.scaleZ),
    concreteMat
  );
  deck.position.set(0, 10.6, 0);
  deck.castShadow = true;
  g.add(deck);

  const fence = new THREE.Mesh(
    new THREE.BoxGeometry(lm.scaleX * 0.6, 2.2, lm.scaleZ),
    fenceMat
  );
  fence.position.set(0, 1.1, 0);
  g.add(fence);

  return g;
}

export function buildBadeLandmarks(map: BadeMapData): LandmarksResult {
  const group = new THREE.Group();
  const emissiveMaterials: THREE.MeshStandardMaterial[] = [];

  for (const lm of map.landmarks) {
    let sub: THREE.Group;
    if (lm.kind === 'plaza') {
      sub = buildPlazaLandmark(lm, emissiveMaterials);
    } else if (lm.kind === 'pond-park' || lm.kind === 'park-pavilion') {
      sub = buildPondParkLandmark(lm);
    } else if (lm.kind === 'night-market') {
      sub = buildNightMarketLandmark(lm, emissiveMaterials);
    } else {
      sub = buildMrtZoneLandmark(lm, emissiveMaterials);
    }
    sub.position.set(lm.x, 0, lm.z);
    sub.rotation.y = lm.rotationY;
    group.add(sub);
  }

  return { group, emissiveMaterials };
}
