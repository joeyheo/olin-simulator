import type { Object3D } from 'three';

export type Vec2 = [number, number];

export interface ElevationGrid {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cols: number;
  rows: number;
  baseElev: number;
  values: number[];
}

export type BuildingCategory =
  | 'olin_milas'
  | 'olin_ac'
  | 'olin_cc'
  | 'olin_dorm'
  | 'olin_lpb'
  | 'olin_south'
  | 'babson'
  | 'babson_arena'
  | 'neighbor'
  | 'neighbor_commercial'
  | 'shed';

export interface BuildingData {
  id: string;
  name: string;
  category: BuildingCategory;
  levels: number;
  height: number;
  roofStyle: string;
  center: Vec2;
  area: number;
  polygon: Vec2[];
}

export interface RoadData {
  id: string;
  name: string;
  kind: string;
  width: number;
  points: Vec2[];
}

export interface PathData {
  id: string;
  name: string;
  kind: string;
  width: number;
  points: Vec2[];
}

export interface AreaData {
  id: string;
  name: string;
  kind: 'parking' | 'tennis' | 'baseball' | 'basketball' | 'grass_pitch' | 'wildflower' | 'park' | 'pool' | 'wetland';
  sport: string;
  center: Vec2;
  area: number;
  polygon: Vec2[];
}

export interface LandmarkData {
  id: string;
  name: string;
  shortName: string;
  category: string;
  position: Vec2;
  spawn: Vec2;
  radius: number;
  tagline: string;
  description: string;
  funFact: string;
  /** Babson and Wellesley places; Olin's own leave it out. */
  campus?: 'babson' | 'wellesley';
}

export interface OTerrace {
  /** OSM ids of the stair flights the terrace drops down */
  wayIds: string[];
  /** Midpoint of the stair tops */
  top: Vec2;
  /** Unit vector pointing up the stairs (bottom → top) */
  axis: Vec2;
  /** Horizontal length of the stair run, meters */
  run: number;
  /** Extra height of the O side, meters */
  lift: number;
  center: Vec2;
  /** Lift fades to zero between these distances from center */
  fade: [number, number];
}

export interface HopperData {
  id: string;
  name: string;
  hint: string;
  position: Vec2;
}

export interface CampusData {
  origin: { lat: number; lon: number };
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  ovalCenter: Vec2;
  /** Closed outline of the real paving-stone footway ring around The Oval */
  ovalRing: Vec2[];
  /** Outline of the open lawn / fields south of the residence halls */
  greatLawn: Vec2[];
  elevation: ElevationGrid;
  /** Terrace lift that gives the O its real drop down the twin stairs (the DEM is too coarse) */
  oTerrace: OTerrace | null;
  olinBoundary: Vec2[];
  buildings: BuildingData[];
  roads: RoadData[];
  paths: PathData[];
  areas: AreaData[];
  landmarks: LandmarkData[];
  hoppers: HopperData[];
  traditions: TraditionData[];
}

export interface TraditionData {
  id: string;
  name: string;
  /** When it happens in the Olin year, e.g. "Every May" */
  when: string;
  /** Where on campus it happens */
  where: string;
  position: Vec2;
  spawn: Vec2;
  radius: number;
  /** Which in-world set piece to build for it */
  prop: string;
  description: string;
  funFact: string;
}

export type TimePreset = 'golden' | 'day' | 'morning' | 'night';
export type SeasonPreset = 'autumn' | 'spring' | 'winter';
export type VehicleMode = 'walk' | 'scooter' | 'baja' | 'jetpack' | 'web';
export type CameraMode = 'third' | 'first' | 'drone';

export interface CollisionPoly {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  polygon: Vec2[];
  /**
   * Absolute world height of the collider's top. Buildings leave this unset (infinitely tall);
   * props set it so the player can jump onto or over low things like benches.
   */
  topY?: number;
  /**
   * Optional bottom elevation of an elevated barrier (e.g. balcony guardrail). Movers whose head
   * (`feetY + 1.8`) is at or below `minY` pass underneath freely.
   */
  minY?: number;
  /** Scene object the collider came from; the collider is ignored while it is hidden. */
  source?: Object3D;
}

/** A moving circular obstacle (NPCs, the PoE rover) the player can't pass through. */
export interface DynamicObstacle {
  x: number;
  z: number;
  radius: number;
  /** Absolute world height of its top; a player whose feet are above it can jump over. */
  topY: number;
}
