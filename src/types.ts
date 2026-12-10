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
  kind: 'parking' | 'tennis' | 'baseball' | 'grass_pitch' | 'wildflower' | 'park' | 'pool' | 'wetland';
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
  elevation: ElevationGrid;
  olinBoundary: Vec2[];
  buildings: BuildingData[];
  roads: RoadData[];
  paths: PathData[];
  areas: AreaData[];
  landmarks: LandmarkData[];
  hoppers: HopperData[];
}

export type TimePreset = 'golden' | 'day' | 'morning' | 'night';
export type SeasonPreset = 'autumn' | 'spring' | 'winter';
export type VehicleMode = 'walk' | 'longboard' | 'baja';
export type CameraMode = 'third' | 'first' | 'drone';

export interface CollisionPoly {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  polygon: Vec2[];
}
