import * as THREE from 'three';
import type { PlateStyle } from './VehicleSpecs';

/**
 * Sanitizes a user-entered Taiwan license plate (up to 8 chars, e.g. BADE-888).
 */
export function sanitizeLicensePlate(input: string, fallback = 'BADE-888'): string {
  const cleaned = input
    .toUpperCase()
    .replace(/[^A-Z0-9\-]/g, '')
    .slice(0, 8);
  return cleaned.length >= 3 ? cleaned : fallback;
}

/**
 * Renders a crisp procedural Taiwan-style license plate onto a CanvasTexture:
 *  - standard: white background, crisp black text
 *  - ev: white background with emerald green top/bottom border & "電動車" header
 *  - taxi: white background, red text (Taiwan commercial taxi plate style)
 */
export function createTaiwanPlateTexture(
  plateText: string,
  style: PlateStyle
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Base white metallic plate
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle metallic sheen
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0, 'rgba(255,255,255,0.6)');
    grad.addColorStop(1, 'rgba(203,213,225,0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Outer frame border
    if (style === 'ev') {
      ctx.fillStyle = '#059669';
      ctx.fillRect(0, 0, canvas.width, 34);
      ctx.fillRect(0, canvas.height - 22, canvas.width, 22);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('電動車 · FORMOSA', canvas.width / 2, 18);
    } else {
      ctx.strokeStyle = style === 'taxi' ? '#b91c1c' : '#1e293b';
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
    }

    // Mounting bolts
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(110, 42, 7, 0, Math.PI * 2);
    ctx.arc(canvas.width - 110, 42, 7, 0, Math.PI * 2);
    ctx.fill();

    // Plate number text
    const safeText = sanitizeLicensePlate(plateText);
    ctx.fillStyle = style === 'taxi' ? '#dc2626' : '#0f172a';
    ctx.font = '900 92px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(safeText, canvas.width / 2, style === 'ev' ? 142 : 138);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
