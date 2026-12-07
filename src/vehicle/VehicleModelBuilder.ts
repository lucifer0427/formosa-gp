import * as THREE from 'three';
import { createTaiwanPlateTexture } from './LicensePlateTexture';
import { buildCockpit } from './CockpitBuilder';
import type { BodySilhouette, PlateStyle, VehicleSpec } from './VehicleSpecs';

export interface BuiltVehicleModel {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  brakeLightMaterial: THREE.MeshStandardMaterial;
  rotorMaterials: THREE.MeshStandardMaterial[];
  headLightSpots: THREE.SpotLight[];
  paintMaterials: THREE.MeshPhysicalMaterial[];
  plateMaterials: THREE.MeshStandardMaterial[];
  nitroFlames: THREE.Mesh[];
  cockpitOffsets: { driverX: number; eyeY: number; eyeZ: number };
  setPaintColor(hex: string): void;
  setLicensePlate(text: string, style?: PlateStyle): void;
  setBraking(braking: boolean): void;
  setBrakeHeat(heat01: number): void;
  setHeadlights(on: boolean): void;
  setSpotlightsEnabled(enabled: boolean): void;
  flashHighBeams(active: boolean): void;
  setCockpitView(active: boolean): void;
  updateCockpit(speedKmh: number, steerAngle: number, nitroActive: boolean, limitKmh: number): void;
  setNitro(active: boolean, intensity?: number): void;
  setGhostOpacity(opacity: number): void;
}

export interface VehicleBuildOptions {
  paintColor?: string;
  plateText?: string;
  streetLegendKit?: 'taxi' | 'keitruck';
  withSpotlights?: boolean;
}

let cachedCarbonTex: THREE.CanvasTexture | null = null;
let cachedShadowTex: THREE.CanvasTexture | null = null;
const cachedLowerGeos = new Map<string, THREE.BufferGeometry>();
const cachedGlassGeos = new Map<string, THREE.BufferGeometry>();
const cachedRoofGeos = new Map<string, THREE.BufferGeometry>();

function getCarbonTexture(): THREE.CanvasTexture {
  if (cachedCarbonTex) return cachedCarbonTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#111317';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      ctx.fillStyle = ((x + y) / 8) % 2 === 0 ? '#1f242c' : '#0b0d10';
      ctx.fillRect(x, y, 7, 4);
      ctx.fillStyle = '#29303b';
      ctx.fillRect(x + 2, y + 4, 5, 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  cachedCarbonTex = tex;
  return tex;
}

function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedShadowTex) return cachedShadowTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);
  const grad = ctx.createRadialGradient(128, 256, 30, 128, 256, 225);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
  grad.addColorStop(0.58, 'rgba(0, 0, 0, 0.44)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.save();
  ctx.translate(128, 256);
  ctx.scale(0.56, 1.0);
  ctx.translate(-128, -256);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  cachedShadowTex = tex;
  return tex;
}

function getBeltAndRoofHeights(silhouette: BodySilhouette, height: number): {
  beltH: number;
  roofH: number;
  hoodEndRatio: number;
  glassStartRatio: number;
  roofPeakRatio: number;
  roofRearRatio: number;
} {
  const isSuv = silhouette === 'suv' || silhouette === 'evsuv';
  const isHatch = silhouette === 'hothatch' || silhouette === 'rallyhatch';
  const isSuper = silhouette === 'supercar' || silhouette === 'coupe';

  const beltH = isSuper ? 0.52 : isSuv ? 0.68 : 0.58;
  const roofH = Math.max(beltH + 0.34, height - 0.34);

  if (silhouette === 'keitruck') {
    return {
      beltH: 0.56,
      roofH: roofH + 0.08,
      hoodEndRatio: 0.94,
      glassStartRatio: 0.24,
      roofPeakRatio: 0.72,
      roofRearRatio: 0.28,
    };
  }
  if (isSuper) {
    return {
      beltH,
      roofH,
      hoodEndRatio: 0.34,
      glassStartRatio: -0.68,
      roofPeakRatio: -0.02,
      roofRearRatio: -0.34,
    };
  }
  if (isHatch || isSuv) {
    return {
      beltH,
      roofH,
      hoodEndRatio: 0.36,
      glassStartRatio: -0.78,
      roofPeakRatio: 0.0,
      roofRearRatio: -0.64,
    };
  }
  // Sedan / Eurosedan / Taxi
  return {
    beltH,
    roofH,
    hoodEndRatio: 0.34,
    glassStartRatio: -0.62,
    roofPeakRatio: -0.02,
    roofRearRatio: -0.38,
  };
}

/**
 * Layer 1: Sculpted Lower Body (from rocker sill up to beltline/hood).
 * Leaves the upper cabin open so the wraparound tinted glass greenhouse shines clearly!
 */
function getSculptedLowerBodyGeometry(
  silhouette: BodySilhouette,
  length: number,
  width: number,
  height: number
): THREE.BufferGeometry {
  const key = `${silhouette}-${length}-${width}-${height}`;
  const hit = cachedLowerGeos.get(key);
  if (hit) return hit;

  const hL = length * 0.47;
  const { beltH, hoodEndRatio } = getBeltAndRoofHeights(silhouette, height);
  const noseH = silhouette === 'supercar' ? 0.34 : silhouette === 'suv' || silhouette === 'evsuv' ? 0.54 : 0.44;
  const hoodEnd = hL * hoodEndRatio;

  const shape = new THREE.Shape();
  shape.moveTo(-hL, 0.05);
  shape.lineTo(hL - 0.14, 0.05);
  shape.quadraticCurveTo(hL + 0.04, noseH * 0.52, hL - 0.06, noseH);
  if (silhouette === 'keitruck') {
    shape.lineTo(hL - 0.06, beltH + 0.06);
    shape.lineTo(-hL, beltH - 0.02);
  } else {
    shape.bezierCurveTo(hL * 0.72, beltH * 0.88, hoodEnd + 0.2, beltH * 0.96, hoodEnd, beltH);
    shape.lineTo(-hL * 0.9, beltH + 0.04);
    shape.lineTo(-hL, beltH - 0.03);
  }
  shape.lineTo(-hL + 0.04, 0.05);

  const extrudeWidth = width * 0.86;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeWidth,
    bevelEnabled: true,
    bevelThickness: 0.095,
    bevelSize: 0.085,
    bevelSegments: 3,
    curveSegments: 12,
  });
  geo.translate(0, 0, -extrudeWidth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  cachedLowerGeos.set(key, geo);
  return geo;
}

/**
 * Layer 2: Wraparound Dark Tinted Glass Cabin sitting cleanly atop beltH with tapered tumblehome.
 */
function getSculptedGlassGeometry(
  silhouette: BodySilhouette,
  length: number,
  width: number,
  height: number
): THREE.BufferGeometry {
  const key = `${silhouette}-${length}-${width}-${height}`;
  const hit = cachedGlassGeos.get(key);
  if (hit) return hit;

  const hL = length * 0.47;
  const { beltH, roofH, hoodEndRatio, glassStartRatio, roofPeakRatio, roofRearRatio } =
    getBeltAndRoofHeights(silhouette, height);

  const shape = new THREE.Shape();
  if (silhouette === 'keitruck') {
    shape.moveTo(hL * glassStartRatio, beltH);
    shape.lineTo(hL - 0.1, beltH);
    shape.lineTo(hL - 0.24, roofH - 0.04);
    shape.lineTo(hL * glassStartRatio + 0.04, roofH - 0.04);
    shape.closePath();
  } else {
    const startX = hL * glassStartRatio;
    const endX = hL * hoodEndRatio;
    shape.moveTo(startX, beltH - 0.02);
    shape.lineTo(endX, beltH - 0.02);
    shape.quadraticCurveTo(hL * 0.16, roofH * 0.95, hL * roofPeakRatio, roofH - 0.02);
    shape.lineTo(hL * roofRearRatio, roofH - 0.04);
    shape.quadraticCurveTo((startX + hL * roofRearRatio) * 0.5, beltH + 0.25, startX, beltH - 0.02);
  }

  const glassW = width * 0.64;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: glassW,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.045,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -glassW * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  cachedGlassGeos.set(key, geo);
  return geo;
}

/**
 * Layer 3: Painted Roof Cap crowning the tinted glass greenhouse.
 */
function getPaintedRoofGeometry(
  silhouette: BodySilhouette,
  length: number,
  width: number,
  height: number
): THREE.BufferGeometry {
  const key = `${silhouette}-${length}-${width}-${height}`;
  const hit = cachedRoofGeos.get(key);
  if (hit) return hit;

  const hL = length * 0.47;
  const { roofH, glassStartRatio, roofPeakRatio, roofRearRatio } =
    getBeltAndRoofHeights(silhouette, height);

  const shape = new THREE.Shape();
  if (silhouette === 'keitruck') {
    shape.moveTo(hL * glassStartRatio + 0.02, roofH - 0.06);
    shape.lineTo(hL - 0.22, roofH - 0.06);
    shape.lineTo(hL - 0.26, roofH + 0.02);
    shape.lineTo(hL * glassStartRatio + 0.02, roofH + 0.02);
    shape.closePath();
  } else {
    shape.moveTo(hL * roofRearRatio - 0.04, roofH - 0.06);
    shape.lineTo(hL * roofPeakRatio + 0.06, roofH - 0.04);
    shape.lineTo(hL * roofPeakRatio + 0.02, roofH + 0.03);
    shape.lineTo(hL * roofRearRatio, roofH + 0.01);
    shape.closePath();
  }

  const roofW = width * 0.58;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: roofW,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.translate(0, 0, -roofW * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  cachedRoofGeos.set(key, geo);
  return geo;
}

/**
 * 100% original sculpted 3-layer PBR vehicle builder:
 *  - Lower sculpted Bezier body + Wraparound tinted glass greenhouse + Painted roof cap & pillars
 *  - Ground Contact Shadow AO plane (eliminates floating)
 *  - Visible cabin interior (dashboard, steering wheel, racing bucket seats)
 *  - Procedural carbon-fiber aero trim + 10-spoke machined alloy rims + glowing brake rotors
 *  - Flush HDR LED DRLs, full-width taillight bar, Taiwan license plates & dual Nitro exhaust flames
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
  const effectiveSilhouette: BodySilhouette = isKeiTruck ? 'keitruck' : spec.silhouette;
  const effectivePlateStyle: PlateStyle = isKeiTruck ? 'standard' : spec.plateStyle;

  const baseHex =
    options.paintColor ?? (isKeiTruck ? '#1d4ed8' : spec.defaultColor);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(baseHex),
    metalness: 0.48,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.4,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    map: getCarbonTexture(),
    color: 0xffffff,
    metalness: 0.35,
    roughness: 0.38,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x07111f,
    metalness: 0.2,
    roughness: 0.05,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.82,
    envMapIntensity: 1.75,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.92,
    roughness: 0.14,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.accentColor),
    metalness: 0.45,
    roughness: 0.3,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.2,
    roughness: 0.08,
  });

  const brakeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xef4444,
    emissiveIntensity: 0.9,
    roughness: 0.18,
  });

  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  const bodyBottomY = spec.wheelRadius * 0.4;
  const frontZ = L * 0.47 + 0.085;
  const rearZ = -(L * 0.47 + 0.085);

  // 1. Ground Contact Shadow AO Plane (glues car visually onto asphalt)
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 1.38, L * 1.24),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.015;
  root.add(shadowPlane);

  // 2. Layer 1: Sculpted Lower Body
  const lowerBody = new THREE.Mesh(
    getSculptedLowerBodyGeometry(effectiveSilhouette, L, W, H),
    paintMat
  );
  lowerBody.position.y = bodyBottomY;
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  bodyGroup.add(lowerBody);

  // 3. Layer 2: Wraparound Dark Tinted Glass Cabin
  const cabinGlass = new THREE.Mesh(
    getSculptedGlassGeometry(effectiveSilhouette, L, W, H),
    glassMat
  );
  cabinGlass.position.y = bodyBottomY;
  bodyGroup.add(cabinGlass);

  // 4. Layer 3: Painted Roof Cap
  const roofCap = new THREE.Mesh(
    getPaintedRoofGeometry(effectiveSilhouette, L, W, H),
    paintMat
  );
  roofCap.position.y = bodyBottomY;
  bodyGroup.add(roofCap);

  // 5. Visible Cabin Interior Silhouette (Dashboard, Steering Wheel, Racing Bucket Seats)
  const interiorMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.85 });
  const dash = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, 0.22, 0.34), interiorMat);
  dash.position.set(0, bodyBottomY + 0.58, L * 0.14);
  bodyGroup.add(dash);

  const steeringWheel = new THREE.Mesh(
    new THREE.TorusGeometry(0.14, 0.025, 8, 16),
    carbonMat
  );
  steeringWheel.position.set(-W * 0.18, bodyBottomY + 0.68, L * 0.1);
  steeringWheel.rotation.x = 0.32;
  bodyGroup.add(steeringWheel);

  const seatBacks: THREE.Object3D[] = [];
  for (const sx of [-W * 0.19, W * 0.19]) {
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.52, 0.11), interiorMat);
    seatBack.position.set(sx, bodyBottomY + 0.68, -0.2);
    seatBack.rotation.x = -0.18;
    bodyGroup.add(seatBack);
    seatBacks.push(seatBack);
  }

  const cockpit = buildCockpit(spec);
  cockpit.group.position.y = bodyBottomY;
  bodyGroup.add(cockpit.group);
  const cockpitHideMeshes: THREE.Object3D[] = [
    cabinGlass,
    roofCap,
    dash,
    steeringWheel,
    ...seatBacks,
  ];

  // 6. Carbon-Fiber Aero Kit (Front Splitter, Side Skirts, Rear Diffuser & Fins)
  const splitter = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.96, 0.06, 0.32),
    carbonMat
  );
  splitter.position.set(0, bodyBottomY + 0.04, frontZ - 0.02);
  bodyGroup.add(splitter);

  for (const sx of [-1, 1]) {
    const skirt = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.07, spec.wheelBase * 0.72),
      carbonMat
    );
    skirt.position.set(sx * (W * 0.49), bodyBottomY + 0.04, 0);
    bodyGroup.add(skirt);
  }

  const diffuser = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.9, 0.14, 0.26),
    carbonMat
  );
  diffuser.position.set(0, bodyBottomY + 0.09, rearZ + 0.01);
  bodyGroup.add(diffuser);
  for (let fx = -W * 0.32; fx <= W * 0.33; fx += W * 0.16) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.22), carbonMat);
    fin.position.set(fx, bodyBottomY + 0.08, rearZ - 0.03);
    bodyGroup.add(fin);
  }

  // Flared wheel arch eyebrows
  const archGeo = new THREE.TorusGeometry(
    spec.wheelRadius + 0.08,
    0.055,
    8,
    16,
    Math.PI
  );
  archGeo.rotateY(Math.PI / 2);
  const halfBase = spec.wheelBase * 0.5;
  const halfTrack = spec.trackWidth * 0.5;
  for (const wz of [halfBase, -halfBase]) {
    for (const wx of [-halfTrack, halfTrack]) {
      const arch = new THREE.Mesh(archGeo, carbonMat);
      arch.position.set(wx > 0 ? W * 0.48 : -W * 0.48, spec.wheelRadius + 0.02, wz);
      bodyGroup.add(arch);
    }
  }

  // Side mirrors on aerodynamic stalks
  for (const sx of [-1, 1]) {
    const mirror = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.09, 0.13),
      carbonMat
    );
    mirror.position.set(sx * (W * 0.47 + 0.06), bodyBottomY + 0.65, L * 0.15);
    bodyGroup.add(mirror);
  }

  // Flush Front Intake Grille & HDR DRL LED Strips
  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.58, 0.2, 0.08),
    carbonMat
  );
  grille.position.set(0, bodyBottomY + 0.21, frontZ + 0.01);
  bodyGroup.add(grille);

  for (const sx of [-1, 1]) {
    const hlBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.075, 0.08),
      headlightMat
    );
    hlBar.position.set(sx * (W * 0.32), bodyBottomY + 0.34, frontZ);
    hlBar.rotation.y = sx * -0.14;
    bodyGroup.add(hlBar);

    const tlBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.095, 0.09),
      brakeLightMaterial
    );
    tlBar.position.set(sx * (W * 0.32), bodyBottomY + 0.44, rearZ - 0.01);
    bodyGroup.add(tlBar);
  }

  // Full-width sculpted rear LED light bar
  const rearStrip = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.52, 0.05, 0.08),
    brakeLightMaterial
  );
  rearStrip.position.set(0, bodyBottomY + 0.44, rearZ - 0.015);
  bodyGroup.add(rearStrip);

  // Dual Exhaust Tips + Synchronized Dual-Layer Nitro/Backfire Flame Cones
  const nitroFlames: THREE.Mesh[] = [];
  if (spec.drivetrain !== 'EV') {
    const tipGeo = new THREE.CylinderGeometry(0.06, 0.065, 0.24, 12);
    tipGeo.rotateX(Math.PI / 2);
    const flameGeo = new THREE.ConeGeometry(0.115, 0.82, 10);
    flameGeo.rotateX(-Math.PI / 2);
    const coreGeo = new THREE.ConeGeometry(0.058, 0.52, 8);
    coreGeo.rotateX(-Math.PI / 2);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    for (const sx of [-W * 0.28, W * 0.28]) {
      const tip = new THREE.Mesh(tipGeo, chromeMat);
      tip.position.set(sx, bodyBottomY + 0.1, rearZ - 0.06);
      bodyGroup.add(tip);

      const flameMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(sx, bodyBottomY + 0.1, rearZ - 0.54);
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.set(0, 0, 0.12);
      flame.add(core);
      flame.visible = false;
      bodyGroup.add(flame);
      nitroFlames.push(flame);
    }
  }

  // Optional Kei-truck cargo box + Double-Deck Wing OR Carbon GT Wing + Taxi Roof Sign
  const { roofH } = getBeltAndRoofHeights(effectiveSilhouette, H);
  if (effectiveSilhouette === 'keitruck') {
    const cargoTex = createCargoBannerTexture('八德直送 · 飆速鮮果');
    const cargoBox = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.82, 0.62, L * 0.44),
      new THREE.MeshStandardMaterial({ map: cargoTex, roughness: 0.65 })
    );
    cargoBox.position.set(0, bodyBottomY + 0.82, -L * 0.2);
    cargoBox.castShadow = true;
    bodyGroup.add(cargoBox);
    addCarbonWing(bodyGroup, W * 0.96, bodyBottomY + 1.34, -L * 0.43, carbonMat, caliperMat, true);
  } else if (spec.hasBigWing) {
    const isHatch = effectiveSilhouette === 'hothatch' || effectiveSilhouette === 'rallyhatch';
    addCarbonWing(
      bodyGroup,
      W * 0.92,
      bodyBottomY + (isHatch ? roofH + 0.08 : 0.78),
      -L * 0.43,
      carbonMat,
      caliperMat,
      false
    );
  }

  if (spec.hasRoofTaxiSign && !isKeiTruck) {
    const signTex = createTaxiSignTexture();
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.2, 0.24),
      new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: 0xfde047,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      })
    );
    sign.position.set(0, bodyBottomY + roofH + 0.12, -0.05);
    bodyGroup.add(sign);
  }

  // 7. Flush Taiwan Front & Rear License Plates
  const plateTex = createTaiwanPlateTexture(
    options.plateText ?? spec.defaultPlate,
    effectivePlateStyle
  );
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    roughness: 0.3,
    metalness: 0.25,
  });
  const plateGeo = new THREE.PlaneGeometry(0.5, 0.23);

  const rearPlate = new THREE.Mesh(plateGeo, plateMat);
  rearPlate.position.set(0, bodyBottomY + 0.27, rearZ - 0.025);
  rearPlate.rotation.y = Math.PI;
  bodyGroup.add(rearPlate);

  const frontPlate = new THREE.Mesh(plateGeo, plateMat);
  frontPlate.position.set(0, bodyBottomY + 0.15, frontZ + 0.03);
  bodyGroup.add(frontPlate);

  // 8. 10-Spoke Machined Alloy Wheels + Perforated Glowing Brake Rotors + Calipers
  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const rotorMaterials: THREE.MeshStandardMaterial[] = [];

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x13151a,
    roughness: 0.84,
    metalness: 0.08,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.92,
    roughness: 0.16,
  });
  const darkRimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.78,
    roughness: 0.28,
  });

  const tireGeo = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.28, 24);
  tireGeo.rotateZ(Math.PI / 2);

  const barrelGeo = new THREE.CylinderGeometry(
    spec.wheelRadius * 0.68,
    spec.wheelRadius * 0.68,
    0.29,
    20
  );
  barrelGeo.rotateZ(Math.PI / 2);

  const rotorGeo = new THREE.CylinderGeometry(
    spec.wheelRadius * 0.54,
    spec.wheelRadius * 0.54,
    0.05,
    18
  );
  rotorGeo.rotateZ(Math.PI / 2);

  const spokeGeo = new THREE.BoxGeometry(0.285, spec.wheelRadius * 1.24, 0.045);

  const wheelCoords: Array<{ x: number; z: number; isFront: boolean }> = [
    { x: -halfTrack, z: halfBase, isFront: true },
    { x: halfTrack, z: halfBase, isFront: true },
    { x: -halfTrack, z: -halfBase, isFront: false },
    { x: halfTrack, z: -halfBase, isFront: false },
  ];

  for (const wc of wheelCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(wc.x, spec.wheelRadius, wc.z);

    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const barrel = new THREE.Mesh(barrelGeo, darkRimMat);
    spinGroup.add(tire, barrel);

    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (s / 5) * Math.PI;
      spinGroup.add(spoke);
    }

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 0.3, 12).rotateZ(Math.PI / 2),
      caliperMat
    );
    spinGroup.add(hub);

    const rotorMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.88,
      roughness: 0.25,
      emissive: 0xff4500,
      emissiveIntensity: 0,
    });
    rotorMaterials.push(rotorMat);
    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.x = wc.x > 0 ? -0.04 : 0.04;
    spinGroup.add(rotor);

    pivot.add(spinGroup);

    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.18, 0.13),
      caliperMat
    );
    caliper.position.set(wc.x > 0 ? -0.05 : 0.05, 0.08, -spec.wheelRadius * 0.34);
    pivot.add(caliper);

    root.add(pivot);
    wheels.push(spinGroup);
    if (wc.isFront) frontWheelPivots.push(pivot);
  }

  const headLightSpots: THREE.SpotLight[] = [];
  if (options.withSpotlights) {
    for (const sx of [-W * 0.3, W * 0.3]) {
      const spot = new THREE.SpotLight(0xfffbeb, 0, 88, Math.PI / 5.2, 0.45, 1.3);
      spot.position.set(sx, bodyBottomY + 0.4, frontZ);
      const target = new THREE.Object3D();
      target.position.set(sx * 0.45, -0.1, frontZ + 30);
      bodyGroup.add(target);
      spot.target = target;
      bodyGroup.add(spot);
      headLightSpots.push(spot);
    }
  }

  let headlightsOn = false;
  let highBeamsOn = false;
  let spotlightsEnabled = true;
  const syncLights = () => {
    if (highBeamsOn) {
      headlightMat.emissiveIntensity = 5.2;
      for (const s of headLightSpots) {
        s.visible = spotlightsEnabled;
        s.intensity = spotlightsEnabled ? 120 : 0;
      }
    } else {
      headlightMat.emissiveIntensity = headlightsOn ? 3.0 : 1.3;
      for (const s of headLightSpots) {
        s.visible = spotlightsEnabled && headlightsOn;
        s.intensity = spotlightsEnabled && headlightsOn ? 56 : 0;
      }
    }
  };

  return {
    root,
    bodyGroup,
    wheels,
    frontWheelPivots,
    brakeLightMaterial,
    rotorMaterials,
    headLightSpots,
    paintMaterials: [paintMat],
    plateMaterials: [plateMat],
    nitroFlames,
    cockpitOffsets: {
      driverX: cockpit.driverX,
      eyeY: bodyBottomY + cockpit.eyeY,
      eyeZ: cockpit.eyeZ,
    },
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
      brakeLightMaterial.emissiveIntensity = braking ? 3.8 : 0.9;
    },
    setBrakeHeat(heat01: number) {
      const glow = Math.max(0, Math.min(1, heat01)) * 2.2;
      for (const rm of rotorMaterials) {
        rm.emissiveIntensity = glow;
      }
    },
    setHeadlights(on: boolean) {
      headlightsOn = on;
      syncLights();
    },
    setSpotlightsEnabled(enabled: boolean) {
      spotlightsEnabled = enabled;
      syncLights();
    },
    flashHighBeams(active: boolean) {
      highBeamsOn = active;
      syncLights();
    },
    setCockpitView(active: boolean) {
      cockpit.group.visible = active;
      for (const m of cockpitHideMeshes) {
        m.visible = !active;
      }
    },
    updateCockpit(speedKmh: number, steerAngle: number, nitroActive: boolean, limitKmh: number) {
      cockpit.update(speedKmh, steerAngle, nitroActive, limitKmh);
    },
    setNitro(active: boolean, intensity = 1) {
      const jitter = 0.85 + Math.random() * 0.35;
      const colorHex = active && Math.random() > 0.25 ? 0x38bdf8 : 0x60a5fa;
      for (const f of nitroFlames) {
        f.visible = active;
        if (active) {
          f.scale.set(
            0.9 + intensity * 0.25,
            0.9 + intensity * 0.25,
            jitter * (0.8 + intensity * 0.5)
          );
          const mat = f.material as THREE.MeshBasicMaterial;
          mat.color.setHex(colorHex);
        }
      }
    },
    setGhostOpacity(opacity: number) {
      const transparent = opacity < 0.99;
      paintMat.transparent = transparent;
      paintMat.opacity = opacity;
    },
  };
}

function addCarbonWing(
  parent: THREE.Group,
  width: number,
  y: number,
  z: number,
  wingMat: THREE.Material,
  endplateMat: THREE.Material,
  doubleDeck: boolean
): void {
  const blade = new THREE.Mesh(new THREE.BoxGeometry(width, 0.055, 0.26), wingMat);
  blade.position.set(0, y, z);
  blade.rotation.x = 0.14;
  blade.castShadow = true;
  parent.add(blade);

  if (doubleDeck) {
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(width * 0.95, 0.05, 0.22), wingMat);
    blade2.position.set(0, y + 0.24, z - 0.04);
    blade2.rotation.x = 0.18;
    parent.add(blade2);
  }

  for (const sx of [-width * 0.34, width * 0.34]) {
    const strut = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, doubleDeck ? 0.65 : 0.32, 0.18),
      wingMat
    );
    strut.position.set(sx, y - 0.14, z + 0.02);
    strut.rotation.x = -0.15;
    parent.add(strut);
  }

  for (const sx of [-width * 0.5, width * 0.5]) {
    const endplate = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, doubleDeck ? 0.44 : 0.22, 0.32),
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
  const ctx = canvas.getContext('2d')!;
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
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCargoBannerTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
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
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function loadExternalGlbVehicle(
  _url: string,
  fallbackSpec: VehicleSpec,
  options?: VehicleBuildOptions
): Promise<BuiltVehicleModel> {
  return buildVehicleModel(fallbackSpec, options);
}
