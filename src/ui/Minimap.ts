import type { BadeMapData, Point2D } from '../map/types';

export interface MinimapEntity {
  x: number;
  z: number;
  color: string;
  size: number;
  shape?: 'dot' | 'ring' | 'star';
}

export class Minimap {
  private ctx: CanvasRenderingContext2D | null;
  private map: BadeMapData | null = null;
  private scale = 0.1;
  private offsetX = 0;
  private offsetZ = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d');
  }

  public setMap(map: BadeMapData): void {
    this.map = map;
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const pt of map.circuitPath) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
    }
    const pad = 45;
    const spanX = Math.max(100, maxX - minX + pad * 2);
    const spanZ = Math.max(100, maxZ - minZ + pad * 2);
    this.scale = Math.min(this.canvas.width / spanX, this.canvas.height / spanZ);
    this.offsetX = (minX + maxX) * 0.5;
    this.offsetZ = (minZ + maxZ) * 0.5;
  }

  private toCanvas(pt: Point2D): { cx: number; cy: number } {
    return {
      cx: this.canvas.width * 0.5 + (pt.x - this.offsetX) * this.scale,
      cy: this.canvas.height * 0.5 + (pt.z - this.offsetZ) * this.scale,
    };
  }

  public render(
    playerPos: Point2D,
    playerHeading: number,
    nextCheckpoint: Point2D | null,
    others: MinimapEntity[],
    distLabel?: string
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.map) return;

    const W = this.canvas.width;
    const H = this.canvas.height;
    const cxCenter = W * 0.5;
    const cyCenter = H * 0.5;
    const radius = Math.min(W, H) * 0.5 - 3;

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cxCenter, cyCenter, radius, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = 'rgba(10, 17, 32, 0.88)';
    ctx.fillRect(0, 0, W, H);

    // Subtle radar guide rings & crosshair
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cxCenter, cyCenter, radius * 0.58, 0, Math.PI * 2);
    ctx.moveTo(cxCenter, 6);
    ctx.lineTo(cxCenter, H - 6);
    ctx.moveTo(6, cyCenter);
    ctx.lineTo(W - 6, cyCenter);
    ctx.stroke();

    // Draw ponds
    ctx.fillStyle = 'rgba(14, 165, 233, 0.48)';
    for (const w of this.map.waters) {
      if (w.polygon.length < 3) continue;
      ctx.beginPath();
      const p0 = this.toCanvas(w.polygon[0]);
      ctx.moveTo(p0.cx, p0.cy);
      for (let i = 1; i < w.polygon.length; i++) {
        const p = this.toCanvas(w.polygon[i]);
        ctx.lineTo(p.cx, p.cy);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Draw side roads
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 2;
    for (const r of this.map.roads) {
      if (r.isCircuit || r.points.length < 2) continue;
      ctx.beginPath();
      const p0 = this.toCanvas(r.points[0]);
      ctx.moveTo(p0.cx, p0.cy);
      for (let i = 1; i < r.points.length; i++) {
        const p = this.toCanvas(r.points[i]);
        ctx.lineTo(p.cx, p.cy);
      }
      ctx.stroke();
    }

    // Draw main Bade circuit outline
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    this.map.circuitPath.forEach((pt, idx) => {
      const { cx, cy } = this.toCanvas(pt);
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.closePath();
    ctx.stroke();

    // Next checkpoint marker
    if (nextCheckpoint) {
      const cp = this.toCanvas(nextCheckpoint);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(cp.cx, cp.cy, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Traffic / Rivals / Police / Landmarks / Peers
    for (const o of others) {
      const p = this.toCanvas(o);
      if (o.shape === 'ring') {
        ctx.strokeStyle = o.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.cx, p.cy, o.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (o.shape === 'star') {
        ctx.fillStyle = o.color;
        ctx.beginPath();
        ctx.moveTo(p.cx, p.cy - o.size);
        ctx.lineTo(p.cx + o.size * 0.75, p.cy);
        ctx.lineTo(p.cx, p.cy + o.size);
        ctx.lineTo(p.cx - o.size * 0.75, p.cy);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = o.color;
        ctx.beginPath();
        ctx.arc(p.cx, p.cy, o.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Local player directional arrow
    const me = this.toCanvas(playerPos);
    ctx.save();
    ctx.translate(me.cx, me.cy);
    ctx.rotate(-playerHeading + Math.PI);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // North badge
    ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', cxCenter, 15);

    if (distLabel) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fillRect(cxCenter - 32, H - 22, 64, 16);
      ctx.fillStyle = '#facc15';
      ctx.font = '800 10px ui-monospace, monospace';
      ctx.fillText(distLabel, cxCenter, H - 10);
    }

    ctx.restore();

    // Outer cyan radar rim
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cxCenter, cyCenter, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
}
