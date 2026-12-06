import type { Point2D, SpeedCameraSpec } from '../map/types';

export interface SpeedCameraSnap {
  cameraId: string;
  roadName: string;
  recordedKmh: number;
  limitKmh: number;
  timestamp: string;
}

/**
 * Bade District Speed Camera Easter Egg:
 * Triggers a dramatic white camera flash + shutter sound when speeding past
 * iconic Jieshou Rd / Xingfeng Rd / Fengde Rd speed traps, recording the player's
 * highest speed for the humorous non-official Formosa GP Souvenir Card.
 */
export class SpeedCameraSystem {
  private cameras: SpeedCameraSpec[] = [];
  private cooldownByCam = new Map<string, number>();
  public bestSnap: SpeedCameraSnap | null = null;

  public loadCameras(cameras: SpeedCameraSpec[]): void {
    this.cameras = cameras;
    this.cooldownByCam.clear();
    this.bestSnap = null;
  }

  public update(
    dt: number,
    playerPos: Point2D,
    speedKmh: number
  ): SpeedCameraSnap | null {
    for (const [id, cd] of this.cooldownByCam.entries()) {
      if (cd > 0) this.cooldownByCam.set(id, Math.max(0, cd - dt));
    }

    for (const cam of this.cameras) {
      if ((this.cooldownByCam.get(cam.id) ?? 0) > 0) continue;
      const dist = Math.hypot(playerPos.x - cam.x, playerPos.z - cam.z);
      if (dist < 15 && speedKmh > cam.limitKmh + 10) {
        this.cooldownByCam.set(cam.id, 12);
        const snap: SpeedCameraSnap = {
          cameraId: cam.id,
          roadName: cam.roadName,
          recordedKmh: Math.round(speedKmh),
          limitKmh: cam.limitKmh,
          timestamp: new Date().toLocaleString('zh-TW', { hour12: false }),
        };
        if (!this.bestSnap || snap.recordedKmh > this.bestSnap.recordedKmh) {
          this.bestSnap = snap;
        }
        return snap;
      }
    }
    return null;
  }
}
