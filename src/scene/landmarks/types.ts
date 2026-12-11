import type * as THREE from 'three';
import type { BuildingData, Vec2 } from '../../types';
import type { CampusGeo } from '../geo';
import type { FacadeTextureSet } from '../textures';
import type { EdgeInfo } from './util';

/** Materials every landmark can share (one instance each, so draw calls batch and night/snow updates reach them). */
export interface SharedMaterials {
  /** Grey-beige concrete foundation plinth that runs into the slope. */
  plinth: THREE.MeshStandardMaterial;
  /** Dark charcoal metal: roof fascias, soffits, copings, frames. */
  fascia: THREE.MeshStandardMaterial;
  /** Buff brick in a plain colour (piers, columns, trim). */
  buff: THREE.MeshStandardMaterial;
  /** Brushed aluminium / stainless (mullions, railings, letters). */
  silver: THREE.MeshStandardMaterial;
  /** Glass curtain wall with mullion grid and lit-at-night panes. */
  glass: THREE.MeshStandardMaterial;
  /** Dark red-brown/maroon brick (dorm bases, stair towers). */
  brick: THREE.MeshStandardMaterial;
  /** Door glass in a dark frame, for entrances. */
  door: THREE.MeshStandardMaterial;
}

export interface LandmarkContext {
  geo: CampusGeo;
  /** The OpenStreetMap building this landmark replaces. */
  b: BuildingData;
  /** Footprint, clockwise in XZ. */
  poly: Vec2[];
  edges: EdgeInfo[];
  /** Centre of the O. */
  oval: Vec2;
  minGround: number;
  avgGround: number;
  /** Bottom of the foundation (below the lowest ground under the footprint). */
  yFoundation: number;
  /** Top of the plinth: the main ground-floor level. */
  yGroundTop: number;
  /** Top of the walls, from the data's height. A builder may use its own researched height instead. */
  yRoof: number;
  shared: SharedMaterials;
  /** A wall material whose emissive map glows at night (registered for the day/night cycle). */
  wallMat(tex: FacadeTextureSet, roughness: number, nightGlow: number, side?: THREE.Side): THREE.MeshStandardMaterial;
  /** A roof material that turns white in the snow season. */
  roofMat(hex: string, roughness?: number, metalness?: number, map?: THREE.Texture): THREE.MeshStandardMaterial;
}

/** Builds one hand-modelled landmark. Return a group; the caller adds it to the scene and the sign above it. */
export type LandmarkBuilder = (ctx: LandmarkContext) => THREE.Object3D;
