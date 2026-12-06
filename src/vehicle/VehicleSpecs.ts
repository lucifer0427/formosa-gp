export type Drivetrain = 'FWD' | 'RWD' | 'AWD' | 'EV';
export type BodySilhouette =
  | 'hothatch'
  | 'sedan'
  | 'suv'
  | 'rallyhatch'
  | 'coupe'
  | 'eurosedan'
  | 'supercar'
  | 'evsuv'
  | 'taxi'
  | 'keitruck';

export type PlateStyle = 'standard' | 'ev' | 'taxi';
export type EngineSoundProfile = 'highrev-fwd' | 'inline4' | 'inline6' | 'flat6' | 'ev' | 'utility';

export interface VehicleSpec {
  id: string;
  name: string;
  brand: string;
  category: string;
  tagline: string;
  drivetrain: Drivetrain;
  silhouette: BodySilhouette;
  plateStyle: PlateStyle;
  defaultPlate: string;
  defaultColor: string;
  accentColor: string;
  soundProfile: EngineSoundProfile;
  /** Visual dimensions in meters */
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  wheelBase: number;
  trackWidth: number;
  /** Sim-cade physics tuning */
  massKg: number;
  maxSpeedKmh: number;
  engineForce: number;
  brakeForce: number;
  gripFactor: number;
  driftFactor: number;
  suspensionStiffness: number;
  suspensionRestLength: number;
  /** Optional stat bars (1-100) for Garage UI */
  stats: {
    speed: number;
    accel: number;
    handling: number;
    drift: number;
  };
  hasBigWing?: boolean;
  hasRoofTaxiSign?: boolean;
  hasTruckCargoWing?: boolean;
}

/**
 * 9 100% original fictional Taiwan-street vehicle archetypes.
 * Zero real automaker trademarks, logos, or registered model codes.
 */
export const VEHICLE_SPECS: VehicleSpec[] = [
  {
    id: 'k5-redhead',
    name: '紅頭飛影 K5',
    brand: '東瀛技研',
    category: '高轉前驅性能掀背',
    tagline: '冠軍白寬體、紅線二段高轉爆發與精準出彎抓地',
    drivetrain: 'FWD',
    silhouette: 'hothatch',
    plateStyle: 'standard',
    defaultPlate: 'BADE-888',
    defaultColor: '#f3f5f8',
    accentColor: '#dc2626',
    soundProfile: 'highrev-fwd',
    length: 4.52,
    width: 1.92,
    height: 1.38,
    wheelRadius: 0.35,
    wheelBase: 2.74,
    trackWidth: 1.62,
    massKg: 1380,
    maxSpeedKmh: 248,
    engineForce: 6800,
    brakeForce: 8200,
    gripFactor: 1.15,
    driftFactor: 0.85,
    suspensionStiffness: 36,
    suspensionRestLength: 0.34,
    stats: { speed: 84, accel: 83, handling: 94, drift: 76 },
    hasBigWing: true,
  },
  {
    id: 's1-shenxing',
    name: '神行房車 S1',
    brand: '寶島汽車',
    category: '國民運動房車',
    tagline: '台灣街頭最熟悉的神車比例，均衡穩健、新手首選',
    drivetrain: 'FWD',
    silhouette: 'sedan',
    plateStyle: 'standard',
    defaultPlate: 'TYN-0334',
    defaultColor: '#e2e8f0',
    accentColor: '#ef4444',
    soundProfile: 'inline4',
    length: 4.63,
    width: 1.84,
    height: 1.43,
    wheelRadius: 0.34,
    wheelBase: 2.7,
    trackWidth: 1.56,
    massKg: 1340,
    maxSpeedKmh: 222,
    engineForce: 5900,
    brakeForce: 7600,
    gripFactor: 1.08,
    driftFactor: 0.88,
    suspensionStiffness: 32,
    suspensionRestLength: 0.36,
    stats: { speed: 74, accel: 75, handling: 86, drift: 78 },
  },
  {
    id: 'v6-voyager',
    name: '山海旅者 V6',
    brand: '東瀛技研',
    category: '都會國民休旅',
    tagline: '高視野寬大車格、紮實底盤與全天候穩定操控',
    drivetrain: 'AWD',
    silhouette: 'suv',
    plateStyle: 'standard',
    defaultPlate: 'BADE-520',
    defaultColor: '#334155',
    accentColor: '#38bdf8',
    soundProfile: 'inline4',
    length: 4.68,
    width: 1.94,
    height: 1.66,
    wheelRadius: 0.39,
    wheelBase: 2.72,
    trackWidth: 1.64,
    massKg: 1640,
    maxSpeedKmh: 215,
    engineForce: 6600,
    brakeForce: 8400,
    gripFactor: 1.12,
    driftFactor: 0.78,
    suspensionStiffness: 30,
    suspensionRestLength: 0.42,
    stats: { speed: 70, accel: 74, handling: 82, drift: 68 },
  },
  {
    id: 'y3-gale',
    name: '疾風鋼砲 Y3',
    brand: '海島賽車部',
    category: '四驅拉力掀背',
    tagline: '短軸四驅狂暴加速，專剋大湳義勇街連續急彎',
    drivetrain: 'AWD',
    silhouette: 'rallyhatch',
    plateStyle: 'standard',
    defaultPlate: 'TYN-7777',
    defaultColor: '#dc2626',
    accentColor: '#111827',
    soundProfile: 'highrev-fwd',
    length: 4.05,
    width: 1.86,
    height: 1.44,
    wheelRadius: 0.35,
    wheelBase: 2.56,
    trackWidth: 1.6,
    massKg: 1280,
    maxSpeedKmh: 242,
    engineForce: 7000,
    brakeForce: 8400,
    gripFactor: 1.22,
    driftFactor: 0.92,
    suspensionStiffness: 38,
    suspensionRestLength: 0.35,
    stats: { speed: 82, accel: 88, handling: 95, drift: 88 },
    hasBigWing: true,
  },
  {
    id: 'r8-touge',
    name: '山道雙門 R8',
    brand: '東風車業',
    category: '日系後驅雙門跑車',
    tagline: '低重心長車頭後驅靈魂，專為豐德路華麗拉煙甩尾打造',
    drivetrain: 'RWD',
    silhouette: 'coupe',
    plateStyle: 'standard',
    defaultPlate: 'BADE-086',
    defaultColor: '#2563eb',
    accentColor: '#f8fafc',
    soundProfile: 'flat6',
    length: 4.32,
    width: 1.84,
    height: 1.3,
    wheelRadius: 0.34,
    wheelBase: 2.58,
    trackWidth: 1.58,
    massKg: 1270,
    maxSpeedKmh: 245,
    engineForce: 6700,
    brakeForce: 8000,
    gripFactor: 0.98,
    driftFactor: 1.24,
    suspensionStiffness: 35,
    suspensionRestLength: 0.33,
    stats: { speed: 83, accel: 82, handling: 88, drift: 98 },
    hasBigWing: true,
  },
  {
    id: 'b40-bavaria',
    name: '巴伐利亞 B40',
    brand: '萊茵動力',
    category: '歐系四門性能房車',
    tagline: '德系渾厚直六聲浪與高速巡航極致貼地穩定度',
    drivetrain: 'AWD',
    silhouette: 'eurosedan',
    plateStyle: 'standard',
    defaultPlate: 'BADE-340',
    defaultColor: '#1e3a5f',
    accentColor: '#60a5fa',
    soundProfile: 'inline6',
    length: 4.71,
    width: 1.9,
    height: 1.4,
    wheelRadius: 0.36,
    wheelBase: 2.84,
    trackWidth: 1.62,
    massKg: 1580,
    maxSpeedKmh: 266,
    engineForce: 7900,
    brakeForce: 9000,
    gripFactor: 1.16,
    driftFactor: 0.96,
    suspensionStiffness: 37,
    suspensionRestLength: 0.34,
    stats: { speed: 91, accel: 89, handling: 89, drift: 84 },
  },
  {
    id: 'f9-blackforest',
    name: '黑森林 F9',
    brand: '斯圖動能',
    category: '歐系旗艦雙門超跑',
    tagline: '寬體低趴與競技大尾翼，介壽路直線極速王者',
    drivetrain: 'RWD',
    silhouette: 'supercar',
    plateStyle: 'standard',
    defaultPlate: 'TYN-9999',
    defaultColor: '#f59e0b',
    accentColor: '#18181b',
    soundProfile: 'flat6',
    length: 4.56,
    width: 1.98,
    height: 1.24,
    wheelRadius: 0.36,
    wheelBase: 2.62,
    trackWidth: 1.7,
    massKg: 1420,
    maxSpeedKmh: 292,
    engineForce: 8900,
    brakeForce: 9800,
    gripFactor: 1.24,
    driftFactor: 1.04,
    suspensionStiffness: 42,
    suspensionRestLength: 0.3,
    stats: { speed: 98, accel: 95, handling: 96, drift: 86 },
    hasBigWing: true,
  },
  {
    id: 'e7-formosa',
    name: '福爾摩沙 E7',
    brand: '福爾摩沙電能',
    category: '台灣自主純電休旅',
    tagline: '零遲滯純電瞬間扭力爆發、專屬綠邊電動車牌與電機聲浪',
    drivetrain: 'EV',
    silhouette: 'evsuv',
    plateStyle: 'ev',
    defaultPlate: 'EAB-2026',
    defaultColor: '#0f766e',
    accentColor: '#2dd4bf',
    soundProfile: 'ev',
    length: 4.69,
    width: 1.92,
    height: 1.58,
    wheelRadius: 0.38,
    wheelBase: 2.9,
    trackWidth: 1.64,
    massKg: 1820,
    maxSpeedKmh: 240,
    engineForce: 8600,
    brakeForce: 9200,
    gripFactor: 1.18,
    driftFactor: 0.86,
    suspensionStiffness: 36,
    suspensionRestLength: 0.38,
    stats: { speed: 82, accel: 96, handling: 85, drift: 76 },
  },
  {
    id: 'bade-street-legend',
    name: '八德小黃 / 爆改貨卡',
    brand: '八德在地車坊',
    category: '台灣街頭雙彩蛋車型',
    tagline: '發光小黃營業車與雙層大尾翼「八德直送」小貨車，街頭最吸睛',
    drivetrain: 'RWD',
    silhouette: 'taxi',
    plateStyle: 'taxi',
    defaultPlate: 'TDE-5568',
    defaultColor: '#facc15',
    accentColor: '#1d4ed8',
    soundProfile: 'utility',
    length: 4.55,
    width: 1.82,
    height: 1.48,
    wheelRadius: 0.34,
    wheelBase: 2.66,
    trackWidth: 1.56,
    massKg: 1360,
    maxSpeedKmh: 238,
    engineForce: 6800,
    brakeForce: 8000,
    gripFactor: 1.04,
    driftFactor: 1.16,
    suspensionStiffness: 33,
    suspensionRestLength: 0.36,
    stats: { speed: 80, accel: 84, handling: 84, drift: 94 },
    hasRoofTaxiSign: true,
    hasTruckCargoWing: false,
  },
];

export const PAINT_PRESETS: Array<{ name: string; hex: string }> = [
  { name: '冠軍白', hex: '#f3f5f8' },
  { name: '烈焰紅', hex: '#dc2626' },
  { name: '寶島藍', hex: '#2563eb' },
  { name: '小黃亮黃', hex: '#facc15' },
  { name: '埤塘翠綠', hex: '#0f766e' },
  { name: '日落橘', hex: '#f97316' },
  { name: '消光鐵灰', hex: '#334155' },
  { name: '午夜黑', hex: '#111827' },
  { name: '櫻花粉', hex: '#ec4899' },
];

export function getVehicleSpecById(id: string): VehicleSpec {
  return VEHICLE_SPECS.find((v) => v.id === id) ?? VEHICLE_SPECS[0];
}
