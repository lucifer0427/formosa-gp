import * as THREE from 'three';
import type { VehicleSpec } from './VehicleSpecs';

export interface BuiltCockpit {
  group: THREE.Group;
  driverX: number;
  eyeY: number;
  eyeZ: number;
  update(speedKmh: number, steerAngle: number, nitroActive: boolean, limitKmh: number): void;
}

/**
 * Builds a sleek LHD 3D cockpit interior (dashboard, live digital cluster,
 * rotating 3-spoke steering wheel, A-pillars, sun-strip & mirror frame)
 * positioned inside the vehicle's bodyGroup.
 */
export function buildCockpit(spec: VehicleSpec): BuiltCockpit {
  const group = new THREE.Group();
  group.name = 'CockpitInterior';
  group.visible = false;

  const driverX = Math.min(0.36, spec.width * 0.18);
  const dashY = spec.height * 0.50;
  const dashZ = spec.wheelBase * 0.28;
  const eyeY = spec.height * 0.72;
  const eyeZ = -0.06;

  const dashMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.78,
    metalness: 0.15,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.4,
    metalness: 0.65,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x090d16,
    roughness: 0.65,
    metalness: 0.1,
  });

  // Main upper dashboard deck
  const dashWidth = spec.width * 0.76;
  const dash = new THREE.Mesh(new THREE.BoxGeometry(dashWidth, 0.22, 0.42), dashMat);
  dash.position.set(0, dashY, dashZ);
  group.add(dash);

  // Instrument binnacle cowl
  const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.16), dashMat);
  cowl.position.set(driverX, dashY + 0.14, dashZ - 0.10);
  group.add(cowl);

  // Live digital gauge cluster canvas
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 224;
  const ctx = canvas.getContext('2d')!;
  const clusterTex = new THREE.CanvasTexture(canvas);
  clusterTex.colorSpace = THREE.SRGBColorSpace;
  const clusterMat = new THREE.MeshBasicMaterial({ map: clusterTex });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.15), clusterMat);
  screen.position.set(driverX, dashY + 0.14, dashZ - 0.185);
  screen.rotation.y = Math.PI; // Faces rear (-Z) toward driver eye
  group.add(screen);

  // Rotating 3-spoke steering wheel + center hub
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(driverX, dashY + 0.05, dashZ - 0.30);
  wheelPivot.rotation.x = 0.28; // Tilted ergonomically toward driver

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.019, 10, 28), leatherMat);
  const topMarker = new THREE.Mesh(
    new THREE.BoxGeometry(0.026, 0.028, 0.044),
    new THREE.MeshStandardMaterial({ color: spec.accentColor, emissive: spec.accentColor, emissiveIntensity: 0.5 })
  );
  topMarker.position.set(0, 0.165, 0);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.036, 16), trimMat);
  hub.rotation.x = Math.PI / 2;

  const spokeLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.028, 0.018), trimMat);
  spokeLeft.position.set(0.075, -0.01, 0);
  const spokeRight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.028, 0.018), trimMat);
  spokeRight.position.set(-0.075, -0.01, 0);
  const spokeBottom = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.018), trimMat);
  spokeBottom.position.set(0, -0.075, 0);

  wheelPivot.add(rim, topMarker, hub, spokeLeft, spokeRight, spokeBottom);
  group.add(wheelPivot);

  // A-pillars & subtle top visor framing the unobstructed forward windshield
  const pillarGeo = new THREE.BoxGeometry(0.055, spec.height * 0.42, 0.065);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, dashMat);
    pillar.position.set(side * (dashWidth * 0.49), dashY + 0.28, dashZ + 0.06);
    pillar.rotation.x = -0.58;
    pillar.rotation.z = side * 0.12;
    group.add(pillar);
  }

  const sunStrip = new THREE.Mesh(new THREE.BoxGeometry(dashWidth * 0.96, 0.04, 0.1), dashMat);
  sunStrip.position.set(0, dashY + 0.46, dashZ - 0.12);
  const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.04), trimMat);
  mirror.position.set(0, dashY + 0.4, dashZ - 0.15);
  group.add(sunStrip, mirror);

  let lastDrawSpeed = -999;
  let lastDrawNitro = false;
  let frameCounter = 0;

  const drawCluster = (speedKmh: number, nitroActive: boolean, limitKmh: number) => {
    const rounded = Math.round(speedKmh);
    frameCounter += 1;
    if (
      Math.abs(rounded - lastDrawSpeed) < 1 &&
      nitroActive === lastDrawNitro &&
      frameCounter % 6 !== 0
    ) {
      return;
    }
    lastDrawSpeed = rounded;
    lastDrawNitro = nitroActive;

    ctx.fillStyle = '#060c18';
    ctx.fillRect(0, 0, 512, 224);

    // Subtle scan frame
    ctx.strokeStyle = nitroActive ? '#38bdf8' : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, 496, 208);

    // RPM arc bar across top
    const pct = Math.min(1, Math.max(0.08, speedKmh / Math.max(120, spec.maxSpeedKmh)));
    const barW = 460;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(26, 24, barW, 18);
    const grad = ctx.createLinearGradient(26, 0, 26 + barW, 0);
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(0.68, '#10b981');
    grad.addColorStop(1, '#ef4444');
    ctx.fillStyle = grad;
    ctx.fillRect(26, 24, barW * pct, 18);

    // Digital speed readout
    ctx.fillStyle = rounded > limitKmh + 10 ? '#f87171' : '#f8fafc';
    ctx.font = 'bold 104px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(rounded), 256, 152);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('KM/H', 256, 188);

    // Gear & Limit pills
    const gear = rounded < 5 ? 'N' : String(Math.min(7, Math.max(1, Math.ceil(rounded / 34))));
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`G${gear}`, 32, 146);

    ctx.fillStyle = nitroActive ? '#38bdf8' : '#f59e0b';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(nitroActive ? 'N2O ON' : `速限 ${limitKmh}`, 478, 146);

    clusterTex.needsUpdate = true;
  };

  drawCluster(0, false, 50);

  return {
    group,
    driverX,
    eyeY,
    eyeZ,
    update(speedKmh: number, steerAngle: number, nitroActive: boolean, limitKmh: number) {
      // Positive steerAngle turns left in physics (+Z look -> +Z rotation is counter-clockwise!)
      wheelPivot.rotation.z = -steerAngle * 2.2;
      drawCluster(speedKmh, nitroActive, limitKmh);
    },
  };
}
