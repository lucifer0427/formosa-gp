import fs from 'node:fs';
import path from 'node:path';
import {
  computePathLength,
  computeTrackRoadWidth,
  projectToLocal,
} from '../src/map/projection.ts';
import type {
  BadeMapData,
  BuildingFootprint,
  BuildingStyle,
  CheckpointSpec,
  GeoOrigin,
  LandmarkSpec,
  ParkPolygon,
  Point2D,
  RoadClass,
  RoadSegment,
  SpeedCameraSpec,
  TrackId,
  WaterPolygon,
} from '../src/map/types.ts';

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

const ALLOWED_PUBLIC_ROAD_PATTERN =
  /^[\u4e00-\u9fff0-9A-Za-z\s\-]+(路|街|大道|巷|段|一|二|三|四|五|六|七|八|九|十)$/;

function sanitizePublicRoadName(raw?: string): string {
  if (!raw) return '八德區街道';
  const trimmed = raw.trim();
  if (ALLOWED_PUBLIC_ROAD_PATTERN.test(trimmed) && trimmed.length <= 14) {
    return trimmed;
  }
  return '八德區街道';
}

function distPointToSegment(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

function isNearAnyRoad(
  poly: Point2D[],
  roads: RoadSegment[],
  extraClearance = 3.5
): boolean {
  for (const pt of poly) {
    for (const road of roads) {
      const minDist = road.width * 0.5 + extraClearance;
      for (let i = 0; i < road.points.length - 1; i++) {
        if (distPointToSegment(pt, road.points[i], road.points[i + 1]) < minDist) {
          return true;
        }
      }
    }
  }
  // Also check polygon centroid
  const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
  const cz = poly.reduce((s, p) => s + p.z, 0) / poly.length;
  const center = { x: cx, z: cz };
  for (const road of roads) {
    const minDist = road.width * 0.5 + extraClearance + 2;
    for (let i = 0; i < road.points.length - 1; i++) {
      if (distPointToSegment(center, road.points[i], road.points[i + 1]) < minDist) {
        return true;
      }
    }
  }
  return false;
}

function catmullRomClosed(controlPts: Point2D[], samplesPerSeg = 6): Point2D[] {
  const n = controlPts.length;
  const result: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = controlPts[(i - 1 + n) % n];
    const p1 = controlPts[i];
    const p2 = controlPts[(i + 1) % n];
    const p3 = controlPts[(i + 2) % n];
    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const z =
        0.5 *
        (2 * p1.z +
          (-p0.z + p2.z) * t +
          (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
          (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
      result.push({ x: Number(x.toFixed(2)), z: Number(z.toFixed(2)) });
    }
  }
  return result;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

async function queryOverpass(
  south: number,
  west: number,
  north: number,
  east: number
): Promise<OverpassResponse | null> {
  const query = `
[out:json][timeout:18];
(
  way["highway"~"primary|secondary|tertiary|residential"](${south},${west},${north},${east});
  way["building"](${south},${west},${north},${east});
  way["natural"="water"](${south},${west},${north},${east});
  way["leisure"="park"](${south},${west},${north},${east});
);
out body;
>;
out skel qt;
`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as OverpassResponse;
  } catch {
    return null;
  }
}

function parseOverpassAdditions(
  data: OverpassResponse,
  origin: GeoOrigin,
  existingRoads: RoadSegment[],
  maxBuildings = 260
): {
  extraRoads: RoadSegment[];
  buildings: BuildingFootprint[];
  waters: WaterPolygon[];
  parks: ParkPolygon[];
} {
  const elements = data.elements ?? [];
  const nodeMap = new Map<number, Point2D>();
  for (const el of elements) {
    if (el.type === 'node' && el.lat !== undefined && el.lon !== undefined) {
      const pt = projectToLocal(el.lat, el.lon, origin);
      nodeMap.set(el.id, {
        x: Number(pt.x.toFixed(2)),
        z: Number(pt.z.toFixed(2)),
      });
    }
  }

  const extraRoads: RoadSegment[] = [];
  const buildings: BuildingFootprint[] = [];
  const waters: WaterPolygon[] = [];
  const parks: ParkPolygon[] = [];

  for (const el of elements) {
    if (el.type !== 'way' || !el.nodes || el.nodes.length < 2 || !el.tags) continue;
    const pts: Point2D[] = [];
    for (const nid of el.nodes) {
      const p = nodeMap.get(nid);
      if (p) pts.push(p);
    }
    if (pts.length < 2) continue;

    if (el.tags.highway) {
      const hw = el.tags.highway;
      const roadClass: RoadClass =
        hw === 'primary'
          ? 'primary'
          : hw === 'secondary'
          ? 'secondary'
          : hw === 'tertiary'
          ? 'tertiary'
          : 'residential';
      const lanes = Number(el.tags.lanes) || (roadClass === 'primary' ? 4 : 2);
      extraRoads.push({
        id: `osm-road-${el.id}`,
        name: sanitizePublicRoadName(el.tags.name),
        roadClass,
        width: computeTrackRoadWidth(lanes, roadClass, 1.28),
        lanes,
        isCircuit: false,
        points: pts,
      });
    } else if (el.tags.building && pts.length >= 4 && buildings.length < maxBuildings) {
      const poly = pts.slice(0, -1);
      if (poly.length >= 3 && !isNearAnyRoad(poly, existingRoads, 4.5)) {
        const levels = Number(el.tags['building:levels']) || 0;
        const height =
          levels > 0 ? Math.min(48, Math.max(7, levels * 3.4)) : 10 + (el.id % 5) * 3.5;
        const style: BuildingStyle =
          height >= 24 ? 'commercial' : height >= 14 ? 'arcade' : 'residential';
        buildings.push({
          id: `osm-bldg-${el.id}`,
          height: Number(height.toFixed(1)),
          style,
          polygon: poly,
        });
      }
    } else if (el.tags.natural === 'water' && pts.length >= 4) {
      waters.push({
        id: `osm-water-${el.id}`,
        name: '桃園埤塘水圳',
        polygon: pts.slice(0, -1),
      });
    } else if (el.tags.leisure === 'park' && pts.length >= 4) {
      parks.push({
        id: `osm-park-${el.id}`,
        name: '八德區公園綠地',
        polygon: pts.slice(0, -1),
      });
    }
  }

  return { extraRoads, buildings, waters, parks };
}

function generateProceduralBadeBuildings(
  roads: RoadSegment[],
  waters: WaterPolygon[],
  parks: ParkPolygon[],
  landmarks: LandmarkSpec[],
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  seed: number,
  targetCount: number
): BuildingFootprint[] {
  const rng = seededRandom(seed);
  const result: BuildingFootprint[] = [];
  const placedCenters: Array<{ x: number; z: number; r: number }> = [];
  const frontStyles: BuildingStyle[] = ['arcade', 'arcade', 'residential', 'commercial'];

  const isInsidePoly = (pt: Point2D, poly: Point2D[]): boolean => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x,
        zi = poly[i].z;
      const xj = poly[j].x,
        zj = poly[j].z;
      const intersect =
        zi > pt.z !== zj > pt.z &&
        pt.x < ((xj - xi) * (pt.z - zi)) / (zj - zi + 1e-6) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  };

  const tryPlace = (
    cx: number,
    cz: number,
    ux: number,
    uz: number,
    nx: number,
    nz: number,
    w: number,
    d: number,
    style: BuildingStyle,
    height: number
  ): void => {
    if (result.length >= targetCount) return;
    if (
      cx < bounds.minX + 12 ||
      cx > bounds.maxX - 12 ||
      cz < bounds.minZ + 12 ||
      cz > bounds.maxZ - 12
    ) {
      return;
    }

    const radius = Math.hypot(w * 0.48, d * 0.48);
    // Avoid overlapping already placed buildings
    for (const prev of placedCenters) {
      if (Math.hypot(cx - prev.x, cz - prev.z) < (radius + prev.r) * 0.78) {
        return;
      }
    }
    // Avoid overlapping custom landmarks
    for (const lm of landmarks) {
      const lmRadius = Math.hypot(lm.scaleX * 0.52, lm.scaleZ * 0.52) + radius * 0.5;
      if (Math.hypot(cx - lm.x, cz - lm.z) < lmRadius) {
        return;
      }
    }

    const hw = w * 0.5;
    const hd = d * 0.5;
    const poly: Point2D[] = [
      { x: Number((cx - ux * hw - nx * hd).toFixed(2)), z: Number((cz - uz * hw - nz * hd).toFixed(2)) },
      { x: Number((cx + ux * hw - nx * hd).toFixed(2)), z: Number((cz + uz * hw - nz * hd).toFixed(2)) },
      { x: Number((cx + ux * hw + nx * hd).toFixed(2)), z: Number((cz + uz * hw + nz * hd).toFixed(2)) },
      { x: Number((cx - ux * hw + nx * hd).toFixed(2)), z: Number((cz - uz * hw + nz * hd).toFixed(2)) },
    ];

    const center = { x: cx, z: cz };
    if (waters.some((wt) => isInsidePoly(center, wt.polygon))) return;
    if (parks.some((pk) => isInsidePoly(center, pk.polygon))) return;
    if (isNearAnyRoad(poly, roads, 2.7)) return;

    placedCenters.push({ x: cx, z: cz, r: radius });
    result.push({
      id: `bade-bldg-${seed}-${result.length}`,
      height: Number(height.toFixed(1)),
      style,
      polygon: poly,
    });
  };

  // Pass 1: Continuous Taiwanese arcade & shophouse streetwalls along both sides of sidewalks
  for (const road of roads) {
    for (let i = 0; i < road.points.length - 1; i++) {
      if (result.length >= targetCount) break;
      const a = road.points[i];
      const b = road.points[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (segLen < 2) continue;
      const ux = (b.x - a.x) / segLen;
      const uz = (b.z - a.z) / segLen;
      const nx = -uz;
      const nz = ux;

      const steps = Math.max(1, Math.round(segLen / 16));
      for (let s = 0; s < steps; s++) {
        if (result.length >= targetCount) break;
        const t = (s + 0.5) / steps;
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;

        for (const side of [-1, 1]) {
          if (rng() < 0.08) continue; // Rare alley gap
          const w = 11 + rng() * 5.5;
          const d = 10 + rng() * 6;
          // Sit cleanly behind the 3.2m raised sidewalk
          const offset = road.width * 0.5 + 4.0 + d * 0.5 + rng() * 1.6;
          const cx = px + nx * side * offset;
          const cz = pz + nz * side * offset;

          const style = frontStyles[Math.floor(rng() * frontStyles.length)];
          const height =
            style === 'commercial'
              ? 18 + rng() * 16
              : style === 'arcade'
              ? 10.5 + rng() * 7.5
              : 9 + rng() * 9;

          tryPlace(cx, cz, ux, uz, nx, nz, w, d, style, height);
        }
      }
    }
  }

  // Pass 2: Second-row high-rise residential & commercial urban blocks behind streetwalls
  for (const road of roads) {
    for (let i = 0; i < road.points.length - 1; i++) {
      if (result.length >= targetCount) break;
      const a = road.points[i];
      const b = road.points[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (segLen < 4) continue;
      const ux = (b.x - a.x) / segLen;
      const uz = (b.z - a.z) / segLen;
      const nx = -uz;
      const nz = ux;

      const steps = Math.max(1, Math.round(segLen / 28));
      for (let s = 0; s < steps; s++) {
        if (result.length >= targetCount) break;
        const t = (s + 0.5) / steps;
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;

        for (const side of [-1, 1]) {
          if (rng() < 0.25) continue;
          const w = 16 + rng() * 12;
          const d = 14 + rng() * 10;
          const offset = road.width * 0.5 + 22 + d * 0.5 + rng() * 10;
          const cx = px + nx * side * offset;
          const cz = pz + nz * side * offset;

          const style: BuildingStyle = rng() < 0.45 ? 'commercial' : 'residential';
          const height = 22 + rng() * 24;
          tryPlace(cx, cz, ux, uz, nx, nz, w, d, style, height);
        }
      }
    }
  }

  return result;
}

function buildCheckpoints(
  circuitPath: Point2D[],
  segmentLabels: Array<{ startRatio: number; roadName: string }>,
  roadWidth: number,
  count = 14
): CheckpointSpec[] {
  const checkpoints: CheckpointSpec[] = [];
  const total = circuitPath.length;
  for (let i = 0; i < count; i++) {
    const idx = Math.floor((i / count) * total) % total;
    const nextIdx = (idx + 1) % total;
    const p = circuitPath[idx];
    const next = circuitPath[nextIdx];
    const dx = next.x - p.x;
    const dz = next.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const ratio = i / count;
    let roadName = segmentLabels[0].roadName;
    for (const seg of segmentLabels) {
      if (ratio >= seg.startRatio) roadName = seg.roadName;
    }
    checkpoints.push({
      index: i,
      x: p.x,
      z: p.z,
      dirX: Number((dx / len).toFixed(4)),
      dirZ: Number((dz / len).toFixed(4)),
      width: roadWidth + 6,
      roadName,
    });
  }
  return checkpoints;
}

async function buildDananGuangfengMap(): Promise<BadeMapData> {
  // Real WGS84 origin near Jieshou Rd Sec. 1 & Guangfeng Rd in Bade District, Taoyuan
  const origin: GeoOrigin = { lat: 24.9655, lon: 121.2985 };

  // Real WGS84 control points following:
  // 介壽路一段 -> 廣豐路 -> 公園路 -> 大智路 -> 義勇街 -> 忠勇街 -> 介壽路一段
  const circuitGeo: Array<{ lat: number; lon: number; roadName: string }> = [
    { lat: 24.9628, lon: 121.2994, roadName: '介壽路一段' },
    { lat: 24.9658, lon: 121.2998, roadName: '介壽路一段' },
    { lat: 24.9686, lon: 121.3002, roadName: '介壽路一段' },
    { lat: 24.9693, lon: 121.2974, roadName: '廣豐路' },
    { lat: 24.9680, lon: 121.2952, roadName: '公園路' },
    { lat: 24.9660, lon: 121.2946, roadName: '大智路' },
    { lat: 24.9642, lon: 121.2958, roadName: '義勇街' },
    { lat: 24.9626, lon: 121.2966, roadName: '義勇街' },
    { lat: 24.9616, lon: 121.2982, roadName: '忠勇街' },
  ];

  const controlLocal = circuitGeo.map((p) => projectToLocal(p.lat, p.lon, origin));
  const circuitPath = catmullRomClosed(controlLocal, 8);
  const circuitWidth = computeTrackRoadWidth(4, 'primary', 1.3); // ~18.2m

  // Build named circuit road segments + cross streets for Free Roam
  const circuitRoads: RoadSegment[] = [
    {
      id: 'dg-jieshou',
      name: '介壽路一段',
      roadClass: 'primary',
      width: circuitWidth,
      lanes: 4,
      isCircuit: true,
      points: [...circuitPath, circuitPath[0]],
    },
    // Extra real cross-streets for Free Roam exploration
    {
      id: 'dg-guangfeng-ext',
      name: '廣豐路',
      roadClass: 'secondary',
      width: computeTrackRoadWidth(3, 'secondary', 1.3),
      lanes: 3,
      isCircuit: false,
      points: [
        projectToLocal(24.9662, 121.2998, origin),
        projectToLocal(24.9662, 121.2970, origin),
        projectToLocal(24.9660, 121.2946, origin),
      ],
    },
    {
      id: 'dg-dazhi-ext',
      name: '大智路',
      roadClass: 'secondary',
      width: computeTrackRoadWidth(2, 'secondary', 1.3),
      lanes: 2,
      isCircuit: false,
      points: [
        projectToLocal(24.9688, 121.2972, origin),
        projectToLocal(24.9650, 121.2972, origin),
        projectToLocal(24.9620, 121.2974, origin),
      ],
    },
    {
      id: 'dg-yiyong-ext',
      name: '義勇街',
      roadClass: 'tertiary',
      width: computeTrackRoadWidth(2, 'tertiary', 1.3),
      lanes: 2,
      isCircuit: false,
      points: [
        projectToLocal(24.9642, 121.2996, origin),
        projectToLocal(24.9642, 121.2958, origin),
        projectToLocal(24.9642, 121.2932, origin),
      ],
    },
  ];

  // Guangfeng Park & Taoyuan Canal
  const parks: ParkPolygon[] = [
    {
      id: 'dg-guangfeng-park',
      name: '廣豐公園',
      polygon: [
        projectToLocal(24.9675, 121.2960, origin),
        projectToLocal(24.9675, 121.2982, origin),
        projectToLocal(24.9656, 121.2982, origin),
        projectToLocal(24.9656, 121.2960, origin),
      ],
    },
  ];

  const waters: WaterPolygon[] = [
    {
      id: 'dg-taoyuan-canal',
      name: '桃園大圳',
      polygon: [
        projectToLocal(24.9673, 121.2962, origin),
        projectToLocal(24.9673, 121.2976, origin),
        projectToLocal(24.9665, 121.2976, origin),
        projectToLocal(24.9665, 121.2962, origin),
      ],
    },
  ];

  const plazaPos = projectToLocal(24.9664, 121.2988, origin);
  const mrtPos = projectToLocal(24.9646, 121.3008, origin);
  const parkPavPos = projectToLocal(24.9666, 121.2970, origin);

  const landmarks: LandmarkSpec[] = [
    {
      id: 'lm-bade-plaza',
      name: '八德光影生活廣場',
      kind: 'plaza',
      x: Number((plazaPos.x - 36).toFixed(2)),
      z: Number(plazaPos.z.toFixed(2)),
      rotationY: 0,
      scaleX: 46,
      scaleZ: 34,
    },
    {
      id: 'lm-mrt-jieshou',
      name: '捷運綠線施工意象區',
      kind: 'mrt-zone',
      x: Number((mrtPos.x + 28).toFixed(2)),
      z: Number(mrtPos.z.toFixed(2)),
      rotationY: 0.08,
      scaleX: 16,
      scaleZ: 95,
    },
    {
      id: 'lm-guangfeng-pavilion',
      name: '廣豐公園景觀涼亭',
      kind: 'park-pavilion',
      x: Number(parkPavPos.x.toFixed(2)),
      z: Number(parkPavPos.z.toFixed(2)),
      rotationY: 0.4,
      scaleX: 14,
      scaleZ: 14,
    },
  ];

  // Try live Overpass API for real OSM buildings & extra streets, fallback smoothly
  const osmRaw = await queryOverpass(24.9608, 121.2928, 24.9702, 121.3022);
  let buildings: BuildingFootprint[] = [];
  if (osmRaw && osmRaw.elements && osmRaw.elements.length > 20) {
    const parsed = parseOverpassAdditions(osmRaw, origin, circuitRoads, 220);
    buildings = parsed.buildings;
    console.log(`[OSM] danan-guangfeng loaded ${buildings.length} real OSM buildings`);
  }
  const bounds = { minX: -520, maxX: 420, minZ: -520, maxZ: 520 };
  if (buildings.length < 220) {
    const proc = generateProceduralBadeBuildings(
      circuitRoads,
      waters,
      parks,
      landmarks,
      bounds,
      202601,
      320
    );
    buildings = [...buildings, ...proc];
    console.log(`[OSM] danan-guangfeng supplemented to ${buildings.length} buildings`);
  }

  const startPt = circuitPath[0];
  const nextPt = circuitPath[1];
  const headingRad = Math.atan2(nextPt.x - startPt.x, nextPt.z - startPt.z);

  const camIdx1 = Math.floor(circuitPath.length * 0.14);
  const camIdx2 = Math.floor(circuitPath.length * 0.62);
  const speedCameras: SpeedCameraSpec[] = [
    {
      id: 'cam-jieshou-1',
      roadName: '介壽路一段',
      x: circuitPath[camIdx1].x,
      z: circuitPath[camIdx1].z,
      dirX: circuitPath[camIdx1 + 1].x - circuitPath[camIdx1].x,
      dirZ: circuitPath[camIdx1 + 1].z - circuitPath[camIdx1].z,
      limitKmh: 50,
    },
    {
      id: 'cam-yiyong-1',
      roadName: '義勇街',
      x: circuitPath[camIdx2].x,
      z: circuitPath[camIdx2].z,
      dirX: circuitPath[camIdx2 + 1].x - circuitPath[camIdx2].x,
      dirZ: circuitPath[camIdx2 + 1].z - circuitPath[camIdx2].z,
      limitKmh: 40,
    },
  ];

  const checkpoints = buildCheckpoints(
    circuitPath,
    [
      { startRatio: 0.0, roadName: '介壽路一段' },
      { startRatio: 0.3, roadName: '廣豐路' },
      { startRatio: 0.45, roadName: '公園路' },
      { startRatio: 0.56, roadName: '大智路' },
      { startRatio: 0.68, roadName: '義勇街' },
      { startRatio: 0.86, roadName: '忠勇街' },
    ],
    circuitWidth,
    14
  );

  return {
    id: 'danan-guangfeng',
    title: '大湳廣豐都會大獎賽',
    subtitle: '介壽路一段 · 廣豐路 · 義勇街高速市街環線',
    district: '桃園市八德區',
    attribution: 'Map data © OpenStreetMap contributors (ODbL 1.0)',
    origin,
    bounds,
    circuitPath,
    circuitLengthMeters: Math.round(computePathLength(circuitPath, true)),
    checkpoints,
    startGrid: {
      x: startPt.x,
      z: startPt.z,
      headingRad: Number(headingRad.toFixed(4)),
    },
    roads: circuitRoads,
    buildings,
    waters,
    parks,
    landmarks,
    speedCameras,
  };
}

async function buildBadePondMap(): Promise<BadeMapData> {
  // Real WGS84 origin centered between Bade Pond Ecology Park & Bade Redevelopment Zone
  const origin: GeoOrigin = { lat: 24.9345, lon: 121.2985 };

  // Real WGS84 control points following:
  // 興豐路 -> 八德埤塘自然生態公園 -> 豐德路 -> 建德路 -> 長興路 -> 興豐路
  const circuitGeo: Array<{ lat: number; lon: number; roadName: string }> = [
    { lat: 24.9332, lon: 121.2965, roadName: '興豐路' },
    { lat: 24.9378, lon: 121.3025, roadName: '興豐路' },
    { lat: 24.9412, lon: 121.3082, roadName: '興豐路（埤塘段）' },
    { lat: 24.9395, lon: 121.3118, roadName: '八德埤塘環道' },
    { lat: 24.9348, lon: 121.3095, roadName: '豐德路' },
    { lat: 24.9306, lon: 121.3040, roadName: '豐德路' },
    { lat: 24.9285, lon: 121.2968, roadName: '建德路' },
    { lat: 24.9296, lon: 121.2912, roadName: '長興路' },
    { lat: 24.9322, lon: 121.2928, roadName: '興豐路' },
  ];

  const controlLocal = circuitGeo.map((p) => projectToLocal(p.lat, p.lon, origin));
  const circuitPath = catmullRomClosed(controlLocal, 8);
  const circuitWidth = computeTrackRoadWidth(4, 'primary', 1.32); // ~18.5m wide boulevard

  const circuitRoads: RoadSegment[] = [
    {
      id: 'bp-main-loop',
      name: '興豐路 / 豐德路環線',
      roadClass: 'primary',
      width: circuitWidth,
      lanes: 4,
      isCircuit: true,
      points: [...circuitPath, circuitPath[0]],
    },
    {
      id: 'bp-fengde-cross',
      name: '豐德路',
      roadClass: 'secondary',
      width: computeTrackRoadWidth(3, 'secondary', 1.3),
      lanes: 3,
      isCircuit: false,
      points: [
        projectToLocal(24.9378, 121.3025, origin),
        projectToLocal(24.9340, 121.3015, origin),
        projectToLocal(24.9295, 121.2995, origin),
      ],
    },
    {
      id: 'bp-jiande-cross',
      name: '建德路',
      roadClass: 'secondary',
      width: computeTrackRoadWidth(3, 'secondary', 1.3),
      lanes: 3,
      isCircuit: false,
      points: [
        projectToLocal(24.9348, 121.3095, origin),
        projectToLocal(24.9336, 121.3010, origin),
        projectToLocal(24.9322, 121.2928, origin),
      ],
    },
  ];

  // Iconic Bade Pond Ecology Park (24.9423°N, 121.3113°E) & Jiande Park
  const parks: ParkPolygon[] = [
    {
      id: 'bp-pond-park-green',
      name: '八德埤塘自然生態公園',
      polygon: [
        projectToLocal(24.9434, 121.3078, origin),
        projectToLocal(24.9436, 121.3125, origin),
        projectToLocal(24.9408, 121.3128, origin),
        projectToLocal(24.9404, 121.3088, origin),
      ],
    },
    {
      id: 'bp-jiande-park',
      name: '建德公園',
      polygon: [
        projectToLocal(24.9316, 121.2962, origin),
        projectToLocal(24.9316, 121.2992, origin),
        projectToLocal(24.9298, 121.2992, origin),
        projectToLocal(24.9298, 121.2962, origin),
      ],
    },
  ];

  const waters: WaterPolygon[] = [
    {
      id: 'bp-bade-pond-water',
      name: '八德生態大埤塘',
      polygon: [
        projectToLocal(24.9430, 121.3085, origin),
        projectToLocal(24.9431, 121.3118, origin),
        projectToLocal(24.9412, 121.3120, origin),
        projectToLocal(24.9410, 121.3092, origin),
      ],
    },
  ];

  const pondCenter = projectToLocal(24.9421, 121.3103, origin);
  const nightMarketPos = projectToLocal(24.9288, 121.2932, origin);
  const jiandeMrtPos = projectToLocal(24.9308, 121.2975, origin);

  const landmarks: LandmarkSpec[] = [
    {
      id: 'lm-bade-pond-park',
      name: '八德埤塘自然生態公園',
      kind: 'pond-park',
      x: Number(pondCenter.x.toFixed(2)),
      z: Number(pondCenter.z.toFixed(2)),
      rotationY: -0.25,
      scaleX: 70,
      scaleZ: 45,
    },
    {
      id: 'lm-bade-night-market',
      name: '八德夜市美食街',
      kind: 'night-market',
      x: Number((nightMarketPos.x - 28).toFixed(2)),
      z: Number((nightMarketPos.z + 24).toFixed(2)),
      rotationY: 0.35,
      scaleX: 52,
      scaleZ: 36,
    },
    {
      id: 'lm-jiande-mrt',
      name: '重劃區捷運站意象',
      kind: 'mrt-zone',
      x: Number(jiandeMrtPos.x.toFixed(2)),
      z: Number(jiandeMrtPos.z.toFixed(2)),
      rotationY: 1.4,
      scaleX: 18,
      scaleZ: 60,
    },
  ];

  const osmRaw = await queryOverpass(24.9270, 121.2895, 24.9445, 121.3140);
  let buildings: BuildingFootprint[] = [];
  if (osmRaw && osmRaw.elements && osmRaw.elements.length > 20) {
    const parsed = parseOverpassAdditions(osmRaw, origin, circuitRoads, 220);
    buildings = parsed.buildings;
    console.log(`[OSM] bade-pond loaded ${buildings.length} real OSM buildings`);
  }
  const bounds = { minX: -950, maxX: 1550, minZ: -1150, maxZ: 850 };
  if (buildings.length < 220) {
    const proc = generateProceduralBadeBuildings(
      circuitRoads,
      waters,
      parks,
      landmarks,
      bounds,
      202602,
      340
    );
    buildings = [...buildings, ...proc];
    console.log(`[OSM] bade-pond supplemented to ${buildings.length} buildings`);
  }

  const startPt = circuitPath[0];
  const nextPt = circuitPath[1];
  const headingRad = Math.atan2(nextPt.x - startPt.x, nextPt.z - startPt.z);

  const camIdx1 = Math.floor(circuitPath.length * 0.16);
  const camIdx2 = Math.floor(circuitPath.length * 0.54);
  const speedCameras: SpeedCameraSpec[] = [
    {
      id: 'cam-xingfeng-1',
      roadName: '興豐路',
      x: circuitPath[camIdx1].x,
      z: circuitPath[camIdx1].z,
      dirX: circuitPath[camIdx1 + 1].x - circuitPath[camIdx1].x,
      dirZ: circuitPath[camIdx1 + 1].z - circuitPath[camIdx1].z,
      limitKmh: 60,
    },
    {
      id: 'cam-fengde-1',
      roadName: '豐德路',
      x: circuitPath[camIdx2].x,
      z: circuitPath[camIdx2].z,
      dirX: circuitPath[camIdx2 + 1].x - circuitPath[camIdx2].x,
      dirZ: circuitPath[camIdx2 + 1].z - circuitPath[camIdx2].z,
      limitKmh: 50,
    },
  ];

  const checkpoints = buildCheckpoints(
    circuitPath,
    [
      { startRatio: 0.0, roadName: '興豐路' },
      { startRatio: 0.22, roadName: '興豐路（埤塘段）' },
      { startRatio: 0.36, roadName: '八德埤塘環道' },
      { startRatio: 0.48, roadName: '豐德路' },
      { startRatio: 0.68, roadName: '建德路' },
      { startRatio: 0.82, roadName: '長興路（夜市段）' },
    ],
    circuitWidth,
    16
  );

  return {
    id: 'bade-pond',
    title: '八德埤塘重劃區大獎賽',
    subtitle: '興豐路 · 八德埤塘生態公園 · 豐德路寬敞林蔭環線',
    district: '桃園市八德區',
    attribution: 'Map data © OpenStreetMap contributors (ODbL 1.0)',
    origin,
    bounds,
    circuitPath,
    circuitLengthMeters: Math.round(computePathLength(circuitPath, true)),
    checkpoints,
    startGrid: {
      x: startPt.x,
      z: startPt.z,
      headingRad: Number(headingRad.toFixed(4)),
    },
    roads: circuitRoads,
    buildings,
    waters,
    parks,
    landmarks,
    speedCameras,
  };
}

async function main(): Promise<void> {
  const outDir = path.resolve(process.cwd(), 'public/maps');
  fs.mkdirSync(outDir, { recursive: true });

  const danan = await buildDananGuangfengMap();
  fs.writeFileSync(
    path.join(outDir, 'danan-guangfeng.json'),
    JSON.stringify(danan),
    'utf-8'
  );
  console.log(
    `[Maps] Wrote danan-guangfeng.json (${danan.circuitLengthMeters}m, ${danan.buildings.length} buildings)`
  );

  const pond = await buildBadePondMap();
  fs.writeFileSync(
    path.join(outDir, 'bade-pond.json'),
    JSON.stringify(pond),
    'utf-8'
  );
  console.log(
    `[Maps] Wrote bade-pond.json (${pond.circuitLengthMeters}m, ${pond.buildings.length} buildings)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
