import * as THREE from 'three';
import { cutOpenings, dropInnerWalls } from './openings';
import type { BuildingData, SeasonPreset } from '../types';
import { CampusGeo } from './geo';
import {
  createContextFacade,
  createOlinCurtainWall,
  createOlinDarkBrick,
  createSignTexture,
  OLIN_PALETTE,
  type FacadeTextureSet,
} from './textures';
import { LANDMARK_BUILDERS } from './landmarks';
import { buildContextBuildings, ContextMaterials, type ContextBuilding } from './contextBuildings';
import { INTERIORS } from '../data/interiors';
import type { LandmarkContext, SharedMaterials } from './landmarks/types';
import { computeEdges, createGroupedWallsGeometry, createPolygonSlab, ensureClockwiseXZ, offsetPolygonOutward } from './landmarks/util';

/** From the room side, an outside wall is plaster, whatever it is faced with. */
function plasterBack(mat: THREE.MeshStandardMaterial) {
  if ((mat as unknown as { baseKey?: string }).baseKey) return;
  mat.side = THREE.DoubleSide;
  const hook = (shader: { fragmentShader: string }) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = vec3(0.62, 0.60, 0.56);');
  };
  mat.onBeforeCompile = hook as never;
  mat.customProgramCacheKey = () => 'olin-wall';
  Object.assign(mat, { baseHook: hook, baseKey: 'olin-wall' });
}

/**
 * A wall with see-through windows is drawn twice from the same triangles: the masonry and frames as a solid surface
 * with the panes cut out (so rooms show through and daylight falls in), then the panes alone as thin tinted glass
 * that mirrors more of the sky the flatter you look at it.
 */
function splitGlass(mat: THREE.MeshStandardMaterial) {
  mat.alphaTest = 0.62;
  plasterBack(mat);

  const glass = new THREE.MeshStandardMaterial({ map: mat.map, roughness: 0.05, metalness: 0.15, transparent: true, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 });
  const pane = (shader: { fragmentShader: string }) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <alphatest_fragment>', 'if (diffuseColor.a > 0.62) discard;')
      .replace(
        '#include <opaque_fragment>',
        `float facing = abs(dot(normalize(vViewPosition), normalize(vNormal)));
diffuseColor.a = 0.15 + 0.6 * pow(1.0 - facing, 3.0) + 0.5 * smoothstep(${GLASS_CLEAR_M.toFixed(1)} * 0.6, ${GLASS_CLEAR_M.toFixed(1)}, length(vViewPosition));
#include <opaque_fragment>`
      );
  };
  glass.onBeforeCompile = pane as never;
  glass.customProgramCacheKey = () => 'olin-glass';
  Object.assign(glass, { baseHook: pane, baseKey: 'olin-glass' });
  mat.userData.glassPass = glass;
}

/** Beyond this the rooms are not drawn, so the glass turns to plain reflection. */
export const GLASS_CLEAR_M = 260;

const NOTHING = new THREE.MeshBasicMaterial({ visible: false });

function addGlassPass(root: THREE.Object3D) {
  const found: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && (Array.isArray(m.material) ? m.material : [m.material]).some((x) => x.userData.glassPass)) found.push(m);
  });
  for (const m of found) {
    const pass = (x: THREE.Material) => (x.userData.glassPass as THREE.Material | undefined) ?? NOTHING;
    const glass = new THREE.Mesh(m.geometry, Array.isArray(m.material) ? m.material.map(pass) : pass(m.material));
    glass.position.copy(m.position);
    glass.quaternion.copy(m.quaternion);
    glass.scale.copy(m.scale);
    glass.renderOrder = 2;
    m.parent!.add(glass);
  }
}

export class CampusBuildings {
  public readonly group = new THREE.Group();
  public readonly signsGroup = new THREE.Group();
  /** Shared with the region's buildings, so night windows and snow reach them too. */
  public readonly contextMats: ContextMaterials;
  private readonly emissiveMaterials: { mat: THREE.MeshStandardMaterial; maxIntensity: number }[] = [];
  private readonly snowRoofMaterials: { mat: THREE.MeshStandardMaterial; baseColor: THREE.Color; map: THREE.Texture | null }[] = [];

  constructor(geo: CampusGeo) {
    const oval = geo.data.ovalCenter;

    const wallMat = (tex: FacadeTextureSet, roughness: number, nightGlow: number, side: THREE.Side = THREE.FrontSide) => {
      // PS2 look: masonry leans toward the film's tan sandstone (which also greys the glass), and lit panes toward amber
      tex.map.userData.retroTone ??= { tint: [0.95, 0.87, 0.78] };
      tex.emissiveMap.userData.retroTone ??= { tint: [1, 0.94, 0.82] };
      const mat = new THREE.MeshStandardMaterial({
        map: tex.map,
        emissive: new THREE.Color('#ffda99'),
        emissiveMap: tex.emissiveMap,
        emissiveIntensity: nightGlow * 0.25,
        roughness,
        metalness: 0.05,
        side,
      });
      if (tex.glass) splitGlass(mat);
      this.emissiveMaterials.push({ mat, maxIntensity: nightGlow });
      return mat;
    };
    const roofMat = (hex: string, roughness = 0.72, metalness = 0.22, map?: THREE.Texture) => {
      const mat = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness, map: map ?? null, side: THREE.DoubleSide });
      this.snowRoofMaterials.push({ mat, baseColor: new THREE.Color(hex), map: mat.map });
      return mat;
    };

    const shared: SharedMaterials = {
      plinth: new THREE.MeshStandardMaterial({ color: '#b9b2a4', roughness: 0.9, metalness: 0.04, userData: { retroColor: '#b0a28c' } }),
      fascia: new THREE.MeshStandardMaterial({ color: OLIN_PALETTE.fascia, roughness: 0.45, metalness: 0.5 }),
      buff: new THREE.MeshStandardMaterial({ color: OLIN_PALETTE.buff, roughness: 0.8, userData: { retroColor: '#ceb690' } }),
      silver: new THREE.MeshStandardMaterial({ color: OLIN_PALETTE.silver, roughness: 0.35, metalness: 0.6 }),
      glass: wallMat(createOlinCurtainWall(5), 0.12, 1.8),
      brick: wallMat(createOlinDarkBrick(9), 0.85, 0),
      door: new THREE.MeshStandardMaterial({ color: '#56697a', roughness: 0.25, metalness: 0.15, emissive: new THREE.Color('#ffd9a0'), emissiveIntensity: 0 }),
    };
    this.emissiveMaterials.push({ mat: shared.door, maxIntensity: 0.6 });
    shared.glass.roughness = 0.08;
    shared.glass.metalness = 0.32;
    shared.glass.envMapIntensity = 1.45;
    shared.silver.roughness = 0.28;
    shared.silver.metalness = 0.78;
    shared.silver.envMapIntensity = 1.15;
    shared.fascia.roughness = 0.42;
    shared.fascia.metalness = 0.45;

    // Seen from inside as well now
    for (const m of [shared.plinth, shared.buff, shared.brick]) plasterBack(m);
    const roofs = { has: (m: THREE.Material) => this.snowRoofMaterials.some((r) => r.mat === m) };
    shared.door.transparent = true;
    shared.door.opacity = 0.5;
    shared.door.depthWrite = false;
    const seeThrough = new Set<THREE.Material>([shared.silver, shared.door, shared.glass]);

    // Neighbouring (non-Olin) buildings are built together, merged by material, in contextBuildings.ts
    const contextList: ContextBuilding[] = [];

    for (const b of geo.data.buildings) {
      const poly = ensureClockwiseXZ(b.polygon);
      if (poly.length < 3) continue;

      const minGround = geo.getPolygonMinElevation(poly);
      const avgGround = geo.getPolygonAvgElevation(poly);
      const yFoundation = minGround - 3.0;
      const yGroundTop = avgGround + 1.1;
      const yRoof = avgGround + b.height;

      const landmark = LANDMARK_BUILDERS[b.name];
      if (landmark) {
        const ctx: LandmarkContext = {
          geo, b, poly, edges: computeEdges(poly, oval), oval,
          minGround, avgGround, yFoundation, yGroundTop, yRoof,
          shared, wallMat, roofMat,
        };
        try {
          const built = landmark(ctx);
          built.userData.landmark = b.name;
          dropInnerWalls(built, seeThrough);
          cutOpenings(built, seeThrough, shared.door);
          built.traverse((o) => {
            const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
            if (m?.isMeshStandardMaterial && m.map && !m.transparent && !roofs.has(m)) plasterBack(m);
          });
          addGlassPass(built);
          this.group.add(built);
        } catch (err) {
          console.error(`Landmark builder for ${b.name} failed`, err);
        }
        this.maybeAddBuildingSign(b, yRoof + 4.5);
        continue;
      }

      const door = INTERIORS.find((s) => s.id === b.id)?.door;
      // Weissman Foundry: glass, grey masonry and flat roofs in photographs; its height is an estimate
      contextList.push(door ? { ...b, doors: [door.at], ...(b.id === '1097340491' ? { style: { kind: 'glass', storeys: 1, storeyH: 5.5, roof: 'flat' } as const } : {}) } : b);
      this.maybeAddBuildingSign(b, yRoof + 3.2);
    }

    this.contextMats = new ContextMaterials({ wallMat, roofMat });
    this.group.add(buildContextBuildings(geo, contextList, this.contextMats));
    this.group.add(this.signsGroup);
  }

  private maybeAddBuildingSign(b: BuildingData, yPos: number) {
    const labels: Record<string, [string, string, string]> = {
      'Milas Hall': ['MILAS HALL', 'Library • Norden Auditorium • Offices', '#009bdf'],
      'Miller Academic Center': ['MILLER ACADEMIC CENTER', 'Studios • Labs • Machine Shop', '#009bdf'],
      'Campus Center': ['CAMPUS CENTER', 'Dining Hall • Mailroom • Jam Room', '#009bdf'],
      'West Hall': ['WEST HALL', 'Residence Hall • Mostly 1st & 2nd Years', '#26aaa5'],
      'East Hall': ['EAST HALL', 'Residence Hall • Upperclass Suites', '#26aaa5'],
      'Large Project Building': ['LARGE PROJECT BUILDING', 'High Bays • Baja • Electric Motorsports', '#f47920'],
      'Mandell Family Hall': ['BABSON COLLEGE', 'BOW Three-College Neighbor', '#00653e'],
      'Babson Skating Center': ['BABSON RINK', 'Ice Skating & Athletics', '#00653e'],
    };

    const spec = labels[b.name];
    if (!spec) return;

    const tex = createSignTexture(spec[0], spec[1], spec[2]);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(b.center[0], yPos, b.center[1]);
    const scale = b.category.startsWith('olin_') ? 13 : 10;
    sprite.scale.set(scale, scale * (144 / 512), 1);
    this.signsGroup.add(sprite);
  }

  /**
   * `windowGlow` is given by the PS2 look, which sets how strongly lit windows show itself (warm
   * amber, never blown out to white); without it the standard look's curve applies.
   */
  setNightFactor(nightFactor: number, windowGlow?: number) {
    for (const item of this.emissiveMaterials) {
      if (windowGlow !== undefined) {
        item.mat.emissiveIntensity = Math.min(1, item.maxIntensity * 0.6) * windowGlow;
        continue;
      }
      // Subtle glow even at golden hour, brilliant warm glow at 2 AM Night!
      const intensity = item.maxIntensity * (nightFactor > 0.5 ? nightFactor * 1.15 : nightFactor * 0.45);
      item.mat.emissiveIntensity = intensity;
    }
  }

  setSeason(season: SeasonPreset) {
    const snowColor = new THREE.Color('#dce5ef');
    for (const item of this.snowRoofMaterials) {
      // A textured roof would stay grey under snow (the map multiplies the colour), so drop the map in winter
      if (season === 'winter') {
        item.mat.color.copy(item.baseColor).lerp(snowColor, 0.72);
        item.mat.map = null;
      } else {
        item.mat.color.copy(item.baseColor);
        item.mat.map = item.map;
      }
      item.mat.needsUpdate = true;
    }
  }

  setSignsVisible(visible: boolean) {
    this.signsGroup.visible = visible;
  }
}
