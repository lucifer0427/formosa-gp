import * as THREE from 'three';
import { createTaiwanPlateTexture } from './LicensePlateTexture';
import type { PlateStyle, VehicleSpec } from './VehicleSpecs';

export interface BuiltVehicleModel {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  brakeLightMaterial: THREE.MeshStandardMaterial;
  headLightSpots: THREE.SpotLight[];
  paintMaterials: THREE.MeshPhysicalMaterial[];
  plateMaterials: THREE.MeshStandardMaterial[];
  setPaintColor(hex: string): void;
  setLicensePlate(text: string, style?: PlateStyle): void;
  setBraking(braking: boolean): void;
  setHeadlights(on: boolean): void;
  setGhostOpacity(opacity: number): void;
}

export interface VehicleBuildOptions {
  paintColor?: string;
  plateText?: string;
  /** For the 9th easter-egg vehicle: toggle between 'taxi' and 'keitruck' kit */
  streetLegendKit?: 'taxi' | 'keitruck';
  withSpotlights?: boolean;
}

/**
 * 100% original procedural PBR modular vehicle builder covering all 9 Taiwan-street
 * archetypes with clearcoat metallic paint, tinted glass cabin, brake calipers,
 * LED head/taillights, independent steering front wheels, and live Taiwan license plates.
 */
export function buildVehicleModel(
  spec: VehicleSpec,
  options: VehicleBuildOptions = {}
): BuiltVehicleModel {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const isKeiTruck =
    spec.id === 'bade-street-legend' && options.streetLegendKit === 'keitruck';
  const effectiveSilhouette = isKeiTruck ? 'keitruck' : spec.silhouette;
  const effectivePlateStyle: PlateStyle = isKeiTruck ? 'standard' : spec.plateStyle;

  const baseHex =
    options.paintColor ??
    (isKeiTruck ? '#1d4ed8' : spec.defaultColor);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(baseHex),
    metalness: 0.42,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    metalness: 0.35,
    roughness: 0.55,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    metalness: 0.1,
    roughness: 0.08,
    transmission: 0.25,
    transparent: true,
    opacity: 0.88,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.9,
    roughness: 0.15,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.accentColor),
    metalness: 0.4,
    roughness: 0.35,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 1.6,
    roughness: 0.1,
  });

  const brakeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xef4444,
    emissiveIntensity: 0.5,
    roughness: 0.2,
  });

  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  const chassisY = spec.wheelRadius + 0.16;

  // 1. Lower sculpted chassis / side skirts
  const lowerH = effectiveSilhouette === 'supercar' ? 0.42 : 0.52;
  const lowerChassis = new THREE.Mesh(
    new THREE.BoxGeometry(W, lowerH, L),
    paintMat
  );
  lowerChassis.position.set(0, chassisY + lowerH * 0.5, 0);
  lowerChassis.castShadow = true;
  lowerChassis.receiveShadow = true;
  bodyGroup.add(lowerChassis);

  // Front splitter & rear diffuser
  const splitter = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.98, 0.09, 0.32),
    trimMat
  );
  splitter.position.set(0, chassisY + 0.06, L * 0.5 + 0.05);
  bodyGroup.add(splitter);

  const diffuser = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.94, 0.18, 0.26),
    trimMat
  );
  diffuser.position.set(0, chassisY + 0.12, -L * 0.5 - 0.02);
  bodyGroup.add(diffuser);

  // Dual or quad exhaust tips (skip for EV)
  if (spec.drivetrain !== 'EV') {
    const tipGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.22, 10);
    tipGeo.rotateX(Math.PI / 2);
    for (const sx of [-W * 0.3, W * 0.3]) {
      const tip = new THREE.Mesh(tipGeo, chromeMat);
      tip.position.set(sx, chassisY + 0.1, -L * 0.5 - 0.08);
      bodyGroup.add(tip);
    }
  }

  // 2. Cabin / Greenhouse tailored to each silhouette
  if (effectiveSilhouette === 'keitruck') {
    // Classic Taiwan blue mini-truck cab at front + open flatbed cargo + double GT wing!
    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.94, 1.02, L * 0.36),
      paintMat
    );
    cab.position.set(0, chassisY + lowerH + 0.46, L * 0.28);
    cab.castShadow = true;
    bodyGroup.add(cab);

    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.86, 0.52, 0.08),
      glassMat
    );
    windshield.position.set(0, chassisY + lowerH + 0.62, L * 0.465);
    windshield.rotation.x = -0.15;
    bodyGroup.add(windshield);

    // Cargo bed walls + "八德直送" painted cargo box
    const bedWallMat = paintMat;
    const bedFloor = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.94, 0.12, L * 0.56),
      trimMat
    );
    bedFloor.position.set(0, chassisY + lowerH + 0.04, -L * 0.2);
    bodyGroup.add(bedFloor);

    const cargoTex = createCargoBannerTexture('八德直送 · 飆速鮮果');
    const cargoBox = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.82, 0.65, L * 0.44),
      new THREE.MeshStandardMaterial({ map: cargoTex, roughness: 0.7 })
    );
    cargoBox.position.set(0, chassisY + lowerH + 0.42, -L * 0.18);
    cargoBox.castShadow = true;
    bodyGroup.add(cargoBox);

    // Outrageous double-deck GT spoiler on the kei truck!
    addBigWing(bodyGroup, W * 0.96, chassisY + lowerH + 0.88, -L * 0.44, trimMat, caliperMat, true);
  } else {
    const isSuv = effectiveSilhouette === 'suv' || effectiveSilhouette === 'evsuv';
    const isHatch =
      effectiveSilhouette === 'hothatch' || effectiveSilhouette === 'rallyhatch';
    const isSupercar = effectiveSilhouette === 'supercar';
    const cabinH = isSuv ? 0.66 : isSupercar ? 0.44 : 0.52;
    const cabinL = isSuv ? L * 0.62 : isHatch ? L * 0.58 : isSupercar ? L * 0.44 : L * 0.5;
    const cabinZ = isSuv ? -0.1 : isHatch ? -0.16 : isSupercar ? -0.08 : -0.06;

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.84, cabinH, cabinL),
      glassMat
    );
    cabin.position.set(0, chassisY + lowerH + cabinH * 0.46, cabinZ);
    cabin.castShadow = true;
    bodyGroup.add(cabin);

    // Painted roof panel
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.82, 0.08, cabinL * 0.88),
      paintMat
    );
    roof.position.set(0, chassisY + lowerH + cabinH * 0.94, cabinZ);
    bodyGroup.add(roof);

    // Sloped hood detail
    const hood = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.9, 0.12, L * 0.34),
      paintMat
    );
    hood.position.set(0, chassisY + lowerH + 0.03, L * 0.31);
    hood.rotation.x = 0.07;
    bodyGroup.add(hood);

    // Optional big rear wing
    if (spec.hasBigWing) {
      addBigWing(
        bodyGroup,
        W * 0.92,
        chassisY + lowerH + (isHatch ? 0.52 : 0.34),
        -L * 0.45,
        trimMat,
        caliperMat,
        false
      );
    }

    // Taxi glowing roof sign for Bade Taxi
    if (spec.hasRoofTaxiSign && !isKeiTruck) {
      const signTex = createTaxiSignTexture();
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.2, 0.24),
        new THREE.MeshStandardMaterial({
          map: signTex,
          emissive: 0xfde047,
          emissiveIntensity: 1.4,
          roughness: 0.2,
        })
      );
      sign.position.set(0, chassisY + lowerH + cabinH + 0.1, cabinZ + 0.1);
      bodyGroup.add(sign);
    }
  }

  // Side mirrors
  for (const sx of [-1, 1]) {
    const mirror = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.1, 0.14),
      paintMat
    );
    mirror.position.set(sx * (W * 0.5 + 0.07), chassisY + lowerH + 0.12, L * 0.14);
    bodyGroup.add(mirror);
  }

  // Front grille & LED headlights
  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.52, 0.22, 0.08),
    trimMat
  );
  grille.position.set(0, chassisY + 0.24, L * 0.5 + 0.01);
  bodyGroup.add(grille);

  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.13, 0.08),
      headlightMat
    );
    hl.position.set(sx * (W * 0.36), chassisY + 0.34, L * 0.5 + 0.02);
    bodyGroup.add(hl);

    // Rear LED taillight bar segment
    const tl = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.12, 0.08),
      brakeLightMaterial
    );
    tl.position.set(sx * (W * 0.34), chassisY + 0.36, -L * 0.5 - 0.02);
    bodyGroup.add(tl);
  }

  // Center rear LED strip for modern EV / Euro / Sport feel
  const centerStrip = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.42, 0.05, 0.06),
    brakeLightMaterial
  );
  centerStrip.position.set(0, chassisY + 0.36, -L * 0.5 - 0.02);
  bodyGroup.add(centerStrip);

  // 3. Taiwan front & rear license plates
  const plateTex = createTaiwanPlateTexture(
    options.plateText ?? spec.defaultPlate,
    effectivePlateStyle
  );
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    roughness: 0.35,
    metalness: 0.2,
  });
  const plateGeo = new THREE.PlaneGeometry(0.48, 0.22);

  const rearPlate = new THREE.Mesh(plateGeo, plateMat);
  rearPlate.position.set(0, chassisY + 0.22, -L * 0.5 - 0.035);
  rearPlate.rotation.y = Math.PI;
  bodyGroup.add(rearPlate);

  const frontPlate = new THREE.Mesh(plateGeo, plateMat);
  frontPlate.position.set(0, chassisY + 0.16, L * 0.5 + 0.055);
  bodyGroup.add(frontPlate);

  // 4. Independent 4 wheels (front wheels in steering pivots)
  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x141417,
    roughness: 0.85,
    metalness: 0.08,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.85,
    roughness: 0.22,
  });

  const halfBase = spec.wheelBase * 0.5;
  const halfTrack = spec.trackWidth * 0.5;
  const wheelCoords: Array<{ x: number; z: number; isFront: boolean }> = [
    { x: -halfTrack, z: halfBase, isFront: true },
    { x: halfTrack, z: halfBase, isFront: true },
    { x: -halfTrack, z: -halfBase, isFront: false },
    { x: halfTrack, z: -halfBase, isFront: false },
  ];

  const tireGeo = new THREE.CylinderGeometry(
    spec.wheelRadius,
    spec.wheelRadius,
    0.26,
    20
  );
  tireGeo.rotateZ(Math.PI / 2);

  const rimGeo = new THREE.CylinderGeometry(
    spec.wheelRadius * 0.66,
    spec.wheelRadius * 0.66,
    0.27,
    12
  );
  rimGeo.rotateZ(Math.PI / 2);

  const spokeGeo = new THREE.BoxGeometry(0.28, spec.wheelRadius * 1.15, 0.05);

  for (const wc of wheelCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(wc.x, spec.wheelRadius, wc.z);

    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    const spoke1 = new THREE.Mesh(spokeGeo, trimMat);
    const spoke2 = new THREE.Mesh(spokeGeo, trimMat);
    spoke2.rotation.x = Math.PI / 2;

    spinGroup.add(tire, rim, spoke1, spoke2);
    pivot.add(spinGroup);

    // Brake caliper visible inside wheel
    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.14, 0.12),
      caliperMat
    );
    caliper.position.set(wc.x > 0 ? -0.06 : 0.06, 0.06, -0.06);
    pivot.add(caliper);

    root.add(pivot);
    wheels.push(spinGroup);
    if (wc.isFront) frontWheelPivots.push(pivot);
  }

  // 5. Optional real SpotLights for night/rain driving (player vehicle only)
  const headLightSpots: THREE.SpotLight[] = [];
  if (options.withSpotlights) {
    for (const sx of [-W * 0.32, W * 0.32]) {
      const spot = new THREE.SpotLight(0xfffbeb, 0, 75, Math.PI / 5.5, 0.45, 1.4);
      spot.position.set(sx, chassisY + 0.42, L * 0.5 + 0.1);
      const target = new THREE.Object3D();
      target.position.set(sx * 0.5, 0, L * 0.5 + 26);
      bodyGroup.add(target);
      spot.target = target;
      bodyGroup.add(spot);
      headLightSpots.push(spot);
    }
  }

  return {
    root,
    bodyGroup,
    wheels,
    frontWheelPivots,
    brakeLightMaterial,
    headLightSpots,
    paintMaterials: [paintMat],
    plateMaterials: [plateMat],
    setPaintColor(hex: string) {
      paintMat.color.set(hex);
    },
    setLicensePlate(text: string, style?: PlateStyle) {
      const nextTex = createTaiwanPlateTexture(text, style ?? effectivePlateStyle);
      plateMat.map?.dispose();
      plateMat.map = nextTex;
      plateMat.needsUpdate = true;
    },
    setBraking(braking: boolean) {
      brakeLightMaterial.emissiveIntensity = braking ? 2.8 : 0.55;
    },
    setHeadlights(on: boolean) {
      headlightMat.emissiveIntensity = on ? 2.6 : 1.0;
      for (const s of headLightSpots) {
        s.intensity = on ? 42 : 0;
      }
    },
    setGhostOpacity(opacity: number) {
      const transparent = opacity < 0.99;
      paintMat.transparent = transparent;
      paintMat.opacity = opacity;
    },
  };
}

function addBigWing(
  parent: THREE.Group,
  width: number,
  y: number,
  z: number,
  wingMat: THREE.Material,
  endplateMat: THREE.Material,
  doubleDeck: boolean
): void {
  const blade = new THREE.Mesh(new THREE.BoxGeometry(width, 0.06, 0.24), wingMat);
  blade.position.set(0, y, z);
  blade.rotation.x = 0.12;
  blade.castShadow = true;
  parent.add(blade);

  if (doubleDeck) {
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(width * 0.96, 0.05, 0.2), wingMat);
    blade2.position.set(0, y + 0.24, z - 0.04);
    blade2.rotation.x = 0.16;
    parent.add(blade2);
  }

  for (const sx of [-width * 0.34, width * 0.34]) {
    const strut = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, doubleDeck ? 0.65 : 0.34, 0.16),
      wingMat
    );
    strut.position.set(sx, y - 0.14, z);
    parent.add(strut);
  }

  for (const sx of [-width * 0.5, width * 0.5]) {
    const endplate = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, doubleDeck ? 0.42 : 0.2, 0.3),
      endplateMat
    );
    endplate.position.set(sx, y + (doubleDeck ? 0.1 : 0), z);
    parent.add(endplate);
  }
}

function createTaxiSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 88);
    ctx.fillStyle = '#18181b';
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAXI', 128, 50);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCargoBannerTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 0, 512, 48);
    ctx.fillRect(0, 208, 512, 48);
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 48px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 256, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Extension hook for future drop-in GLB/Draco external vehicle models.
 * Keeps the codebase modular while maintaining 100% original procedural models by default.
 */
export async function loadExternalGlbVehicle(
  _url: string,
  fallbackSpec: VehicleSpec,
  options?: VehicleBuildOptions
): Promise<BuiltVehicleModel> {
  return buildVehicleModel(fallbackSpec, options);
}
