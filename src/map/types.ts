export type TrackId = 'danan-guangfeng' | 'bade-pond';

export interface GeoOrigin {
  lat: number;
  lon: number;
}

export interface Point2D {
  x: number;
  z: number;
}

export type RoadClass = 'primary' | 'secondary' | 'tertiary' | 'residential';

export interface RoadSegment {
  id: string;
  name: string;
  roadClass: RoadClass;
  /** Already widened by track scale factor (1.25~1.35x) */
  width: number;
  lanes: number;
  isCircuit: boolean;
  points: Point2D[];
}

export type BuildingStyle = 'commercial' | 'residential' | 'arcade' | 'landmark';

export interface BuildingFootprint {
  id: string;
  height: number;
  style: BuildingStyle;
  polygon: Point2D[];
}

export interface WaterPolygon {
  id: string;
  name: string;
  polygon: Point2D[];
}

export interface ParkPolygon {
  id: string;
  name: string;
  polygon: Point2D[];
}

export type LandmarkKind =
  | 'plaza'
  | 'pond-park'
  | 'night-market'
  | 'mrt-zone'
  | 'park-pavilion';

export interface LandmarkSpec {
  id: string;
  name: string;
  kind: LandmarkKind;
  x: number;
  z: number;
  rotationY: number;
  scaleX: number;
  scaleZ: number;
}

export interface SpeedCameraSpec {
  id: string;
  roadName: string;
  x: number;
  z: number;
  /** Direction vector along road for camera orientation */
  dirX: number;
  dirZ: number;
  limitKmh: number;
}

export interface CheckpointSpec {
  index: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  width: number;
  roadName: string;
}

export interface BadeMapData {
  id: TrackId;
  title: string;
  subtitle: string;
  district: string;
  attribution: string;
  origin: GeoOrigin;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  /** Closed circuit racing centerline in local meters */
  circuitPath: Point2D[];
  circuitLengthMeters: number;
  checkpoints: CheckpointSpec[];
  startGrid: {
    x: number;
    z: number;
    headingRad: number;
  };
  roads: RoadSegment[];
  buildings: BuildingFootprint[];
  waters: WaterPolygon[];
  parks: ParkPolygon[];
  landmarks: LandmarkSpec[];
  speedCameras: SpeedCameraSpec[];
}
