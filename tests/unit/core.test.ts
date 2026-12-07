import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatLapTime, RaceManager } from '../../src/game/RaceManager';
import { computeNearMissReward } from '../../src/ai/TrafficManager';
import {
  BADE_PASSPORT_SPOTS,
  PassportStore,
  type StorageLike,
} from '../../src/game/BadePassportSystem';
import { createInitialPoliceHeatState, stepPoliceHeat } from '../../src/game/PoliceChaseSystem';
import { stepSpDuelBars } from '../../src/game/RivalDuelSystem';
import { computeSectionAverageKmh, getRoadLimitKmh } from '../../src/game/RoadWardenSystem';
import { SpeedCameraSystem } from '../../src/game/SpeedCameraSystem';
import {
  computePathLength,
  computeTrackRoadWidth,
  haversineMeters,
  projectToLocal,
  unprojectToGeo,
} from '../../src/map/projection';
import {
  deserializeStatePacket,
  serializeStatePacket,
} from '../../src/net/MultiplayerManager';
import { interpolatePeerTransform } from '../../src/net/RemoteVehicle';
import { buildSouvenirCardSummary } from '../../src/ui/ShareCardGenerator';
import { computeEngineRpmAndGear, stepNitroState } from '../../src/vehicle/VehicleController';
import { sanitizeLicensePlate } from '../../src/vehicle/LicensePlateTexture';

describe('Bade District Map Projection & Road Scaling', () => {
  it('projects Bade District WGS84 coordinates within < 1m accuracy vs Haversine', () => {
    const origin = { lat: 24.9655, lon: 121.2985 };
    const pondLat = 24.94233;
    const pondLon = 121.31125;

    const local = projectToLocal(pondLat, pondLon, origin);
    const euclideanDist = Math.hypot(local.x, local.z);
    const geoDist = haversineMeters(origin.lat, origin.lon, pondLat, pondLon);
    expect(Math.abs(euclideanDist - geoDist)).toBeLessThan(1.0);

    const roundtrip = unprojectToGeo(local, origin);
    expect(roundtrip.lat).toBeCloseTo(pondLat, 5);
    expect(roundtrip.lon).toBeCloseTo(pondLon, 5);
  });

  it('widens real lanes by 1.3x for high-speed overtaking & drifting', () => {
    const width = computeTrackRoadWidth(4, 'primary', 1.3);
    expect(width).toBeCloseTo(18.2, 1);
  });

  it('computes closed path length accurately', () => {
    const square = [
      { x: 0, z: 0 },
      { x: 100, z: 0 },
      { x: 100, z: 100 },
      { x: 0, z: 100 },
    ];
    expect(computePathLength(square, true)).toBeCloseTo(400, 3);
  });
});

describe('RaceManager Anti-Shortcut Checkpoints & Timing', () => {
  const checkpoints = [
    { index: 0, x: 0, z: 0, dirX: 0, dirZ: 1, width: 20, roadName: '介壽路一段' },
    { index: 1, x: 0, z: 100, dirX: 1, dirZ: 0, width: 20, roadName: '廣豐路' },
    { index: 2, x: 100, z: 100, dirX: 0, dirZ: -1, width: 20, roadName: '義勇街' },
  ];

  it('prevents lap completion when skipping checkpoints and completes lap sequentially', () => {
    const rm = new RaceManager();
    rm.startSession('danan-guangfeng', 'race', checkpoints, 2);

    // Finish countdown (3s)
    rm.update(3.1, { x: 0, z: 0 }, 0, 0, 0);
    expect(rm.state.phase).toBe('racing');

    // Trying to cross start line immediately should NOT count as a lap
    const skipEvt = rm.update(0.5, { x: 0, z: 0 }, 0, 120, 0);
    expect(skipEvt.lapCompleted).toBe(false);
    expect(rm.state.lap).toBe(1);

    // Cross CP 1 -> CP 2 -> CP 0 (Lap 1 complete!)
    rm.update(1.0, { x: 0, z: 100 }, 0, 140, 20);
    expect(rm.state.nextCheckpointIndex).toBe(2);
    rm.update(1.0, { x: 100, z: 100 }, 0, 150, 30);
    expect(rm.state.nextCheckpointIndex).toBe(0);
    const lapEvt = rm.update(1.0, { x: 0, z: 0 }, 0, 160, 0);
    expect(lapEvt.lapCompleted).toBe(true);
    expect(rm.state.lap).toBe(2);
    expect(rm.state.bestLapMs).not.toBeNull();
  });

  it('formats lap times cleanly', () => {
    expect(formatLapTime(null)).toBe('--:--.--');
    expect(formatLapTime(65430)).toBe('01:05.43');
  });
});

describe('Speed Camera, Engine Telemetry, Plate & Multiplayer Serialization', () => {
  it('triggers Bade speed camera when exceeding limit and enforces cooldown', () => {
    const sc = new SpeedCameraSystem();
    sc.loadCameras([
      { id: 'c1', roadName: '介壽路一段', x: 50, z: 50, dirX: 0, dirZ: 1, limitKmh: 50 },
    ]);
    const snap1 = sc.update(0.1, { x: 50, z: 52 }, 142);
    expect(snap1?.recordedKmh).toBe(142);
    const snap2 = sc.update(0.5, { x: 50, z: 52 }, 150);
    expect(snap2).toBeNull(); // Cooldown active
  });

  it('computes NaN-safe engine RPM and gears for ICE and EV vehicles', () => {
    const ice = computeEngineRpmAndGear(145, 250, false);
    expect(Number.isFinite(ice.rpm)).toBe(true);
    expect(ice.gear).toBeGreaterThanOrEqual(3);

    const ev = computeEngineRpmAndGear(NaN, 240, true);
    expect(ev.gear).toBe(1);
    expect(Number.isFinite(ev.rpm)).toBe(true);
  });

  it('sanitizes Taiwan license plates and builds souvenir summary', () => {
    expect(sanitizeLicensePlate('bade-888!!')).toBe('BADE-888');
    const summary = buildSouvenirCardSummary({
      nickname: '八德車手',
      plateText: 'BADE-888',
      vehicleName: '紅頭飛影 K5',
      trackTitle: '大湳廣豐都會大獎賽',
      roadName: '介壽路一段',
      topSpeedKmh: 218,
      bestLapMs: 74200,
      driftScore: 1200,
      recordedAt: '2026/12/05',
    });
    expect(summary.speedLine).toContain('218 KM/H');
    expect(summary.disclaimer).toContain('非真實交通舉發單');
  });

  it('serializes/deserializes multiplayer packets and interpolates smoothly', () => {
    const encoded = serializeStatePacket({
      peerId: 'p1',
      x: 12.345,
      y: 0.65,
      z: -42.1,
      qx: 0,
      qy: 0.5,
      qz: 0,
      qw: 0.866,
      speedKmh: 188,
      steerAngle: -0.25,
      braking: true,
      isDrifting: true,
      progressScore: 3400,
      ts: 123456,
    });
    const decoded = deserializeStatePacket('p1', encoded);
    expect(decoded.speedKmh).toBe(188);
    expect(decoded.braking).toBe(true);
    expect(decoded.isDrifting).toBe(true);

    const interp = interpolatePeerTransform(
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 20 },
      0.05,
      10
    );
    expect(interp.x).toBeCloseTo(5, 2);
    expect(interp.z).toBeCloseTo(10, 2);
  });

  it('activates Nitro boost cleanly and recharges faster while drifting', () => {
    const boost = stepNitroState(80, true, 1.0, false, 0.5);
    expect(boost.active).toBe(true);
    expect(boost.accelMultiplier).toBeGreaterThan(1.3);
    expect(boost.topSpeedBonusKmh).toBeGreaterThan(20);
    expect(boost.nextFuel).toBeLessThan(80);

    const driftCharge = stepNitroState(40, false, 1.0, true, 0.5);
    const normalCharge = stepNitroState(40, false, 1.0, false, 0.5);
    expect(driftCharge.nextFuel).toBeGreaterThan(normalCharge.nextFuel);
  });

  it('bakes dense Taiwanese streetwalls (>= 200 buildings) in both Bade District maps', () => {
    for (const file of ['danan-guangfeng.json', 'bade-pond.json']) {
      const fullPath = path.resolve(process.cwd(), 'public/maps', file);
      const map = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as {
        buildings: unknown[];
      };
      expect(map.buildings.length).toBeGreaterThanOrEqual(200);
    }
  });
});

describe('Bade Rush v3.0 Gameplay Mechanics (Traffic, Road Warden, Police, Rivals, Passport)', () => {
  it('computes Near-Miss combo cash and Nitro rewards capped at 10x combo', () => {
    const c1 = computeNearMissReward(100, 1);
    const c5 = computeNearMissReward(100, 5);
    const c15 = computeNearMissReward(100, 15);
    expect(c1.bonusCash).toBe(220);
    expect(c5.bonusCash).toBe(1100);
    expect(c15.bonusCash).toBe(2200); // clamped at combo=10 -> 220 * 10
    expect(c15.nitroGain).toBeGreaterThan(c1.nitroGain);
  });

  it('computes Road Warden street limits and section average speed accurately', () => {
    expect(getRoadLimitKmh('介壽路一段')).toBe(50);
    expect(getRoadLimitKmh('興豐路')).toBe(60);
    expect(getRoadLimitKmh('義勇街')).toBe(40);
    // 1000m in 36s => 100 km/h
    expect(computeSectionAverageKmh(1000, 36)).toBe(100);
    expect(computeSectionAverageKmh(0, 10)).toBe(0);
  });

  it('progresses Police Heat on violation, busts when cornered, and clears on evade', () => {
    let heat = createInitialPoliceHeatState();
    heat = stepPoliceHeat(heat, {
      dt: 0.5,
      speedKmh: 120,
      speedLimitKmh: 50,
      roadViolation: true,
      nearestPoliceDist: 20,
      inPitStop: false,
    });
    expect(heat.heatLevel).toBe(1);
    expect(heat.status).toBe('pursuit');

    // Simulate cornered for 3.5s -> busted
    let bustHeat = { ...heat };
    for (let i = 0; i < 8; i++) {
      bustHeat = stepPoliceHeat(bustHeat, {
        dt: 0.5,
        speedKmh: 5,
        speedLimitKmh: 50,
        roadViolation: false,
        nearestPoliceDist: 8,
        inPitStop: false,
      });
    }
    expect(bustHeat.status).toBe('busted');
    expect(bustHeat.heatLevel).toBe(0);

    // Simulate evading beyond 155m for 6s -> escaped
    let evadeHeat = { ...heat };
    for (let i = 0; i < 12; i++) {
      evadeHeat = stepPoliceHeat(evadeHeat, {
        dt: 0.5,
        speedKmh: 140,
        speedLimitKmh: 50,
        roadViolation: false,
        nearestPoliceDist: 180,
        inPitStop: false,
      });
    }
    expect(evadeHeat.status).toBe('escaped');
    expect(evadeHeat.heatLevel).toBe(0);
  });

  it('drains trailing driver SP health bars beyond 6m gap and declares winner', () => {
    // Within 6m deadzone -> no drain
    const deadzone = stepSpDuelBars(100, 100, 4.5, 1.0);
    expect(deadzone.playerSp).toBe(100);
    expect(deadzone.rivalSp).toBe(100);
    expect(deadzone.outcome).toBe('ongoing');

    // Leading by 30m drains rival SP to victory
    let pSp = 100;
    let rSp = 100;
    let outcome: 'ongoing' | 'win' | 'lose' = 'ongoing';
    for (let i = 0; i < 15; i++) {
      const next = stepSpDuelBars(pSp, rSp, 30, 0.5);
      pSp = next.playerSp;
      rSp = next.rivalSp;
      outcome = next.outcome;
      if (outcome !== 'ongoing') break;
    }
    expect(pSp).toBe(100);
    expect(rSp).toBe(0);
    expect(outcome).toBe('win');
  });

  it('persists Bade Passport stamps and wallet rewards in storage', () => {
    const mem = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => mem.set(k, v),
    };

    const store = new PassportStore(storage);
    expect(store.getData().walletNtd).toBe(3000);
    expect(BADE_PASSPORT_SPOTS).toHaveLength(6);

    const first = store.stampSpot(BADE_PASSPORT_SPOTS[0].id);
    expect(first.isNewStamp).toBe(true);
    expect(first.rewardNtd).toBe(2000);
    expect(first.visitedCount).toBe(1);

    const revisit = store.stampSpot(BADE_PASSPORT_SPOTS[0].id);
    expect(revisit.isNewStamp).toBe(false);
    expect(revisit.rewardNtd).toBe(500);

    const reloaded = new PassportStore(storage);
    expect(reloaded.getData().walletNtd).toBe(5500);
    expect(reloaded.getData().visitedSpotIds).toContain(BADE_PASSPORT_SPOTS[0].id);
  });
});
