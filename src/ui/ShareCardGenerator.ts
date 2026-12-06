import { formatLapTime } from '../game/RaceManager';

export interface SouvenirCardPayload {
  nickname: string;
  plateText: string;
  vehicleName: string;
  trackTitle: string;
  roadName: string;
  topSpeedKmh: number;
  bestLapMs: number | null;
  driftScore: number;
  recordedAt: string;
}

export const SOUVENIR_DISCLAIMER =
  'FORMOSA GP 遊戲趣味速度紀念卡 · 僅供娛樂分享，非真實交通舉發單';

/**
 * Pure helper to build formatted lines for unit-testing the souvenir card payload.
 */
export function buildSouvenirCardSummary(payload: SouvenirCardPayload): {
  header: string;
  disclaimer: string;
  plate: string;
  speedLine: string;
  lapLine: string;
} {
  return {
    header: `FORMOSA GP · 桃園市八德區`,
    disclaimer: SOUVENIR_DISCLAIMER,
    plate: payload.plateText,
    speedLine: `${payload.roadName} 實測極速 ${Math.round(payload.topSpeedKmh)} KM/H`,
    lapLine: `最佳單圈 ${formatLapTime(payload.bestLapMs)} · 甩尾積分 ${payload.driftScore}`,
  };
}

/**
 * Generates a high-resolution downloadable PNG souvenir card via Canvas 2D.
 * Explicitly labeled as a fictional game souvenir card (IP & legal compliant).
 */
export function renderSouvenirCardDataUrl(payload: SouvenirCardPayload): string {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d')!;
  const summary = buildSouvenirCardSummary(payload);

  // Dark motorsport card background
  const bg = ctx.createLinearGradient(0, 0, 960, 540);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(0.55, '#1e293b');
  bg.addColorStop(1, '#090d1a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 960, 540);

  // Accent stripe
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 960, 14);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, 14, 960, 6);

  // Header
  ctx.fillStyle = '#facc15';
  ctx.font = '900 32px system-ui, sans-serif';
  ctx.fillText(summary.header, 48, 72);

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(`${payload.trackTitle} · ${payload.recordedAt}`, 48, 108);

  // Simulated Taiwan License Plate badge
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.roundRect(620, 42, 290, 96, 12);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 46px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(summary.plate, 765, 105);
  ctx.textAlign = 'left';

  // Speed trap highlight box
  ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
  ctx.beginPath();
  ctx.roundRect(48, 156, 864, 152, 18);
  ctx.fill();
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#fca5a5';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(`測速路段：${payload.roadName}`, 78, 204);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 72px ui-monospace, monospace';
  ctx.fillText(`${Math.round(payload.topSpeedKmh)} KM/H`, 78, 282);

  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText(`駕駛：${payload.nickname}`, 540, 214);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(`座駕：${payload.vehicleName}`, 540, 264);

  // Lap & Drift stats
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText(summary.lapLine, 48, 368);

  // Clear legal disclaimer banner
  ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
  ctx.beginPath();
  ctx.roundRect(48, 422, 864, 68, 12);
  ctx.fill();
  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(summary.disclaimer, 480, 464);

  return canvas.toDataURL('image/png');
}

export function downloadSouvenirCardPng(payload: SouvenirCardPayload): void {
  const dataUrl = renderSouvenirCardDataUrl(payload);
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `formosa-gp-bade-${payload.plateText}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
