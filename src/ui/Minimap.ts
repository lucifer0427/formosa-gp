import type { BadeMapData, Point2D } from '../map/types';

export interface MinimapEntity {
  x: number;
  z: number;
  color: string;
  size: number;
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
    others: MinimapEntity[]
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.map) return;

    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Draw ponds
    ctx.fillStyle = 'rgba(14, 165, 233, 0.45)';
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
    ctx.lineWidth = 4;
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

    // AI / Remote players
    for (const o of others) {
      const p = this.toCanvas(o);
      ctx.fillStyle = o.color;
      ctx.beginPath();
      ctx.arc(p.cx, p.cy, o.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // Local player arrow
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
  }
}
