import type { GeoOrigin, Point2D } from './types';

const EARTH_RADIUS_M = 6_378_137;
const DEG_TO_RAD = Math.PI / 180;

/**
 * Tangent-plane equirectangular projection from WGS84 (lat, lon)
 * into local right-handed Three.js meters:
 *   +X = East, -Z = North (+Z = South)
 * Accurate to < 0.2m across a 5km x 5km Bade District zone.
 */
export function projectToLocal(
  lat: number,
  lon: number,
  origin: GeoOrigin
): Point2D {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  const x = (lon - origin.lon) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat;
  const z = -(lat - origin.lat) * DEG_TO_RAD * EARTH_RADIUS_M;
  return { x, z };
}

/**
 * Inverse projection from local meters (x, z) back to WGS84 (lat, lon).
 */
export function unprojectToGeo(
  point: Point2D,
  origin: GeoOrigin
): { lat: number; lon: number } {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  const lat = origin.lat - point.z / (DEG_TO_RAD * EARTH_RADIUS_M);
  const lon = origin.lon + point.x / (DEG_TO_RAD * EARTH_RADIUS_M * cosLat);
  return { lat, lon };
}

/**
 * Haversine great-circle distance in meters (used for projection accuracy tests).
 */
export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) *
      Math.cos(lat2 * DEG_TO_RAD) *
      Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Widens real-world road widths by 1.25~1.35x for exhilarating
 * high-speed overtaking & drifting while preserving real OSM road geometry.
 */
export function computeTrackRoadWidth(
  lanes: number,
  roadClass: 'primary' | 'secondary' | 'tertiary' | 'residential',
  scaleFactor = 1.3
): number {
  const baseLaneWidth =
    roadClass === 'primary'
      ? 3.5
      : roadClass === 'secondary'
      ? 3.3
      : roadClass === 'tertiary'
      ? 3.1
      : 2.9;
  const effectiveLanes = Math.max(2, Math.min(6, lanes));
  return Number((effectiveLanes * baseLaneWidth * scaleFactor).toFixed(2));
}

/**
 * Computes total closed polyline length in meters.
 */
export function computePathLength(points: Point2D[], closed = true): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(
      points[i + 1].x - points[i].x,
      points[i + 1].z - points[i].z
    );
  }
  if (closed) {
    const first = points[0];
    const last = points[points.length - 1];
    total += Math.hypot(first.x - last.x, first.z - last.z);
  }
  return total;
}
