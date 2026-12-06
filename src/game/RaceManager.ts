import type { CheckpointSpec, Point2D } from '../map/types';

export type GameMode = 'race' | 'time-attack' | 'free-roam';

export interface GhostFrame {
  t: number;
  x: number;
  z: number;
  headingRad: number;
}

export interface RaceState {
  phase: 'menu' | 'countdown' | 'racing' | 'finished';
  countdownValue: number;
  lap: number;
  totalLaps: number;
  nextCheckpointIndex: number;
  currentLapMs: number;
  totalRaceMs: number;
  bestLapMs: number | null;
  currentRoadName: string;
  driftScore: number;
  topSpeedKmh: number;
}

/**
 * Pure checkpoint anti-shortcut state machine (fully unit-testable).
 */
export class RaceManager {
  public state: RaceState;
  private checkpoints: CheckpointSpec[] = [];
  private mode: GameMode = 'race';
  private trackId = 'danan-guangfeng';
  private countdownTimer = 0;

  // Ghost recording
  private recordingFrames: GhostFrame[] = [];
  private bestGhostFrames: GhostFrame[] = [];
  private recordAcc = 0;

  constructor() {
    this.state = {
      phase: 'menu',
      countdownValue: 3,
      lap: 1,
      totalLaps: 2,
      nextCheckpointIndex: 1,
      currentLapMs: 0,
      totalRaceMs: 0,
      bestLapMs: null,
      currentRoadName: '介壽路一段',
      driftScore: 0,
      topSpeedKmh: 0,
    };
  }

  public startSession(
    trackId: string,
    mode: GameMode,
    checkpoints: CheckpointSpec[],
    totalLaps = 2
  ): void {
    this.trackId = trackId;
    this.mode = mode;
    this.checkpoints = checkpoints;
    this.recordingFrames = [];
    this.recordAcc = 0;
    this.loadBestFromStorage();

    this.countdownTimer = mode === 'free-roam' ? 0 : 3.0;
    this.state = {
      phase: mode === 'free-roam' ? 'racing' : 'countdown',
      countdownValue: mode === 'free-roam' ? 0 : 3,
      lap: 1,
      totalLaps: mode === 'free-roam' ? 99 : totalLaps,
      nextCheckpointIndex: checkpoints.length > 1 ? 1 : 0,
      currentLapMs: 0,
      totalRaceMs: 0,
      bestLapMs: this.state.bestLapMs,
      currentRoadName: checkpoints[0]?.roadName ?? '八德區街道',
      driftScore: 0,
      topSpeedKmh: 0,
    };
  }

  public update(
    dt: number,
    playerPos: Point2D,
    headingRad: number,
    speedKmh: number,
    driftScoreDelta: number
  ): { lapCompleted: boolean; raceFinished: boolean; countdownTick?: number } {
    let lapCompleted = false;
    let raceFinished = false;
    let countdownTick: number | undefined;

    if (this.state.phase === 'countdown') {
      const prevCeil = Math.ceil(this.countdownTimer);
      this.countdownTimer = Math.max(0, this.countdownTimer - dt);
      const nextCeil = Math.ceil(this.countdownTimer);
      this.state.countdownValue = nextCeil;
      if (nextCeil !== prevCeil) countdownTick = nextCeil;
      if (this.countdownTimer <= 0) {
        this.state.phase = 'racing';
        countdownTick = 0;
      }
      return { lapCompleted, raceFinished, countdownTick };
    }

    if (this.state.phase !== 'racing') {
      return { lapCompleted, raceFinished };
    }

    const dtMs = dt * 1000;
    this.state.currentLapMs += dtMs;
    this.state.totalRaceMs += dtMs;
    this.state.driftScore += driftScoreDelta;
    if (speedKmh > this.state.topSpeedKmh) {
      this.state.topSpeedKmh = Math.round(speedKmh);
    }

    // Update closest real Bade road name for HUD
    if (this.checkpoints.length > 0) {
      let bestDist = Infinity;
      let road = this.state.currentRoadName;
      for (const cp of this.checkpoints) {
        const d = Math.hypot(playerPos.x - cp.x, playerPos.z - cp.z);
        if (d < bestDist) {
          bestDist = d;
          road = cp.roadName;
        }
      }
      this.state.currentRoadName = road;
    }

    // Record ghost frames at 10Hz
    this.recordAcc += dt;
    if (this.recordAcc >= 0.1) {
      this.recordAcc = 0;
      this.recordingFrames.push({
        t: this.state.currentLapMs,
        x: Number(playerPos.x.toFixed(2)),
        z: Number(playerPos.z.toFixed(2)),
        headingRad: Number(headingRad.toFixed(3)),
      });
    }

    // Anti-shortcut sequential checkpoint verification
    if (this.mode !== 'free-roam' && this.checkpoints.length > 1) {
      const target = this.checkpoints[this.state.nextCheckpointIndex];
      const dist = Math.hypot(playerPos.x - target.x, playerPos.z - target.z);
      if (dist <= target.width * 0.72) {
        const nextIdx = (this.state.nextCheckpointIndex + 1) % this.checkpoints.length;
        // Crossing checkpoint 0 after passing all others completes a lap
        if (this.state.nextCheckpointIndex === 0) {
          lapCompleted = true;
          if (
            this.state.bestLapMs === null ||
            this.state.currentLapMs < this.state.bestLapMs
          ) {
            this.state.bestLapMs = Math.round(this.state.currentLapMs);
            this.bestGhostFrames = [...this.recordingFrames];
            this.saveBestToStorage();
          }
          this.recordingFrames = [];
          if (this.mode === 'race' && this.state.lap >= this.state.totalLaps) {
            this.state.phase = 'finished';
            raceFinished = true;
          } else {
            this.state.lap += 1;
            this.state.currentLapMs = 0;
            this.state.nextCheckpointIndex = 1;
          }
        } else {
          this.state.nextCheckpointIndex = nextIdx;
        }
      }
    }

    return { lapCompleted, raceFinished };
  }

  public getProgressScore(playerPos: Point2D): number {
    if (this.checkpoints.length === 0) return 0;
    const completedIdx =
      this.state.nextCheckpointIndex === 0
        ? this.checkpoints.length - 1
        : this.state.nextCheckpointIndex - 1;
    const target = this.checkpoints[this.state.nextCheckpointIndex];
    const dist = Math.hypot(playerPos.x - target.x, playerPos.z - target.z);
    return (
      this.state.lap * this.checkpoints.length * 1000 +
      completedIdx * 1000 -
      dist
    );
  }

  public getGhostSample(lapMs: number): GhostFrame | null {
    if (this.bestGhostFrames.length < 2) return null;
    for (let i = 0; i < this.bestGhostFrames.length - 1; i++) {
      const a = this.bestGhostFrames[i];
      const b = this.bestGhostFrames[i + 1];
      if (lapMs >= a.t && lapMs <= b.t) {
        const f = (lapMs - a.t) / Math.max(1, b.t - a.t);
        return {
          t: lapMs,
          x: a.x + (b.x - a.x) * f,
          z: a.z + (b.z - a.z) * f,
          headingRad: a.headingRad + (b.headingRad - a.headingRad) * f,
        };
      }
    }
    return null;
  }

  private storageKey(): string {
    return `formosa-gp:best:${this.trackId}`;
  }

  private loadBestFromStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(this.storageKey());
      if (!raw) {
        this.state.bestLapMs = null;
        this.bestGhostFrames = [];
        return;
      }
      const parsed = JSON.parse(raw) as {
        bestLapMs: number;
        ghost?: GhostFrame[];
      };
      this.state.bestLapMs = parsed.bestLapMs ?? null;
      this.bestGhostFrames = parsed.ghost ?? [];
    } catch {
      this.state.bestLapMs = null;
      this.bestGhostFrames = [];
    }
  }

  private saveBestToStorage(): void {
    try {
      if (typeof localStorage === 'undefined' || this.state.bestLapMs === null) return;
      localStorage.setItem(
        this.storageKey(),
        JSON.stringify({
          bestLapMs: this.state.bestLapMs,
          ghost: this.bestGhostFrames.slice(0, 1200),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function formatLapTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(
    hundredths
  ).padStart(2, '0')}`;
}
