import type { TrackId } from '../map/types';
import type { BadeMapData, SpeedCameraSpec } from '../map/types';
import type { SpeedCameraSnap } from './SpeedCameraSystem';

export const ROAD_SPEED_LIMITS: Record<string, number> = {
  '介壽路一段': 50,
  '興豐路': 60,
  '興豐路（埤塘段）': 60,
  '廣豐路': 50,
  '豐德路': 50,
  '建德路': 50,
  '八德埤塘環道': 40,
  '大智路': 40,
  '義勇街': 40,
  '忠勇街': 40,
  '公園路': 40,
  '長興路（夜市段）': 40,
};

export interface SectionSpeedZoneSpec {
  id: string;
  label: string;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  lengthMeters: number;
  limitKmh: number;
}

export const SECTION_ZONES: Record<TrackId, SectionSpeedZoneSpec> = {
  'danan-guangfeng': {
    id: 'sec-jieshou',
    label: '介壽路一段 區間測速',
    startX: 90.83,
    startZ: 300.56,
    endX: 181.97,
    endZ: -317.47,
    lengthMeters: 625,
    limitKmh: 50,
  },
  'bade-pond': {
    id: 'sec-xingfeng',
    label: '興豐路 區間測速',
    startX: -201.89,
    startZ: 144.72,
    endX: 780.24,
    endZ: -651.36,
    lengthMeters: 1265,
    limitKmh: 60,
  },
};

export function getRoadLimitKmh(roadName: string): number {
  return ROAD_SPEED_LIMITS[roadName] ?? 50;
}

export function computeSectionAverageKmh(distanceMeters: number, elapsedSec: number): number {
  if (distanceMeters <= 0 || elapsedSec <= 0.1) return 0;
  return Number(((distanceMeters / elapsedSec) * 3.6).toFixed(1));
}

export interface RoadWardenHudState {
  currentLimitKmh: number;
  nearestCameraDistM: number | null;
  nearestCameraLimitKmh: number | null;
  nearestCameraRoad: string | null;
  alertLevel: 'safe' | 'warn' | 'danger' | 'flash';
  sectionZoneActive: boolean;
  sectionLabel: string;
  sectionAvgKmh: number;
  sectionLimitKmh: number;
  snappedThisFrame: SpeedCameraSnap | null;
  sectionViolation: SpeedCameraSnap | null;
  bestSnap: SpeedCameraSnap | null;
  flashCount: number;
}

export class RoadWardenSystem {
  private cameras: SpeedCameraSpec[] = [];
  private sectionZone: SectionSpeedZoneSpec | null = null;
  private cooldowns = new Map<string, number>();
  private bestSnap: SpeedCameraSnap | null = null;
  private flashCount = 0;

  private sectionActive = false;
  private sectionElapsedSec = 0;
  private sectionCooldownSec = 0;
  private recentFlashTimerSec = 0;
  private voiceAlertCooldownSec = 0;
  private voiceEnabled = true;

  public reset(map: BadeMapData): void {
    this.cameras = map.speedCameras;
    this.sectionZone = SECTION_ZONES[map.id] ?? null;
    this.cooldowns.clear();
    this.bestSnap = null;
    this.flashCount = 0;
    this.sectionActive = false;
    this.sectionElapsedSec = 0;
    this.sectionCooldownSec = 0;
    this.recentFlashTimerSec = 0;
    this.voiceAlertCooldownSec = 0;
  }

  public setVoiceEnabled(enabled: boolean): void {
    this.voiceEnabled = enabled;
  }

  private speakAlert(text: string): void {
    if (!this.voiceEnabled || this.voiceAlertCooldownSec > 0) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const synth = window.speechSynthesis;
      if (synth.speaking) return;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-TW';
      u.rate = 1.12;
      u.volume = 0.72;
      synth.speak(u);
      this.voiceAlertCooldownSec = 7.0;
    } catch {
      // Ignore Web Speech errors in restricted environments
    }
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    speedKmh: number,
    currentRoadName: string
  ): RoadWardenHudState {
    if (this.recentFlashTimerSec > 0) {
      this.recentFlashTimerSec = Math.max(0, this.recentFlashTimerSec - dt);
    }
    if (this.voiceAlertCooldownSec > 0) {
      this.voiceAlertCooldownSec = Math.max(0, this.voiceAlertCooldownSec - dt);
    }
    if (this.sectionCooldownSec > 0) {
      this.sectionCooldownSec = Math.max(0, this.sectionCooldownSec - dt);
    }

    const currentLimitKmh = getRoadLimitKmh(currentRoadName);
    let nearestDist = Infinity;
    let nearestCam: SpeedCameraSpec | null = null;
    let snappedThisFrame: SpeedCameraSnap | null = null;

    const nowMs = Date.now();
    for (const cam of this.cameras) {
      const dist = Math.hypot(playerX - cam.x, playerZ - cam.z);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestCam = cam;
      }

      const nextReady = this.cooldowns.get(cam.id) ?? 0;
      if (dist < 19 && speedKmh > cam.limitKmh + 10 && nowMs >= nextReady) {
        this.cooldowns.set(cam.id, nowMs + 9000);
        this.flashCount += 1;
        this.recentFlashTimerSec = 1.5;
        const snap: SpeedCameraSnap = {
          cameraId: cam.id,
          roadName: cam.roadName,
          recordedKmh: Math.round(speedKmh),
          limitKmh: cam.limitKmh,
          timestamp: new Date(nowMs).toISOString(),
        };
        snappedThisFrame = snap;
        if (!this.bestSnap || snap.recordedKmh > this.bestSnap.recordedKmh) {
          this.bestSnap = snap;
        }
        this.speakAlert(`測速拍照，時速 ${Math.round(speedKmh)} 公里`);
      }
    }

    // Section average speed zone logic
    let sectionViolation: SpeedCameraSnap | null = null;
    let sectionAvgKmh = 0;
    if (this.sectionZone) {
      const sz = this.sectionZone;
      const dStart = Math.hypot(playerX - sz.startX, playerZ - sz.startZ);
      const dEnd = Math.hypot(playerX - sz.endX, playerZ - sz.endZ);

      if (!this.sectionActive && this.sectionCooldownSec <= 0 && dStart < 28) {
        this.sectionActive = true;
        this.sectionElapsedSec = 0.2;
        this.speakAlert(`進入${sz.label}，限速 ${sz.limitKmh}`);
      } else if (this.sectionActive) {
        this.sectionElapsedSec += dt;
        const distFromEntry = Math.hypot(playerX - sz.startX, playerZ - sz.startZ);
        sectionAvgKmh =
          this.sectionElapsedSec >= 0.8 && distFromEntry > 8
            ? computeSectionAverageKmh(distFromEntry, this.sectionElapsedSec)
            : Math.round(speedKmh);
        if (dEnd < 30) {
          const finalAvg = computeSectionAverageKmh(sz.lengthMeters, this.sectionElapsedSec);
          this.sectionActive = false;
          this.sectionCooldownSec = 14;
          if (finalAvg > sz.limitKmh + 8) {
            this.flashCount += 1;
            this.recentFlashTimerSec = 1.6;
            const secSnap: SpeedCameraSnap = {
              cameraId: sz.id,
              roadName: sz.label,
              recordedKmh: Math.round(finalAvg),
              limitKmh: sz.limitKmh,
              timestamp: new Date(nowMs).toISOString(),
            };
            sectionViolation = secSnap;
            if (!this.bestSnap || secSnap.recordedKmh > this.bestSnap.recordedKmh) {
              this.bestSnap = secSnap;
            }
          }
        } else if (this.sectionElapsedSec > 90) {
          this.sectionActive = false;
        }
      }
    }

    const nearestLimit = nearestCam?.limitKmh ?? currentLimitKmh;
    const isNearCam = Number.isFinite(nearestDist) && nearestDist < 175;
    if (isNearCam && nearestDist < 145 && speedKmh > nearestLimit + 8) {
      this.speakAlert(`前方固定測速照相，限速 ${nearestLimit} 公里`);
    }

    let alertLevel: RoadWardenHudState['alertLevel'] = 'safe';
    if (this.recentFlashTimerSec > 0) {
      alertLevel = 'flash';
    } else if (
      (isNearCam && speedKmh > nearestLimit + 8) ||
      (this.sectionActive && sectionAvgKmh > (this.sectionZone?.limitKmh ?? 50) + 6)
    ) {
      alertLevel = 'danger';
    } else if (isNearCam || speedKmh > currentLimitKmh + 5) {
      alertLevel = 'warn';
    }

    return {
      currentLimitKmh,
      nearestCameraDistM: Number.isFinite(nearestDist) && nearestDist < 420 ? Math.round(nearestDist) : null,
      nearestCameraLimitKmh: nearestCam ? nearestCam.limitKmh : null,
      nearestCameraRoad: nearestCam ? nearestCam.roadName : null,
      alertLevel,
      sectionZoneActive: this.sectionActive,
      sectionLabel: this.sectionZone?.label ?? '',
      sectionAvgKmh,
      sectionLimitKmh: this.sectionZone?.limitKmh ?? 50,
      snappedThisFrame,
      sectionViolation,
      bestSnap: this.bestSnap,
      flashCount: this.flashCount,
    };
  }

  public getBestSnap(): SpeedCameraSnap | null {
    return this.bestSnap;
  }

  public getFlashCount(): number {
    return this.flashCount;
  }
}
