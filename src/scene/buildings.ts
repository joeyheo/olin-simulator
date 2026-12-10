import * as THREE from 'three';
import type { BuildingData, SeasonPreset, Vec2 } from '../types';
import { CampusGeo } from './geo';
import {
  createContextFacade,
  createLPBFacade,
  createOlinAcademicFacade,
  createOlinDormFacade,
  createSignTexture,
  type FacadeTextureSet,
} from './textures';

function signedAreaXZ(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    a += x1 * z2 - x2 * z1;
  }
  return a * 0.5;
}

function ensureClockwiseXZ(poly: Vec2[]): Vec2[] {
  return signedAreaXZ(poly) < 0 ? [...poly].reverse() : [...poly];
}

function offsetPolygonOutward(polyCW: Vec2[], offset: number): Vec2[] {
  const n = polyCW.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = polyCW[(i - 1 + n) % n];
    const curr = polyCW[i];
    const next = polyCW[(i + 1) % n];

    // Outward normals for CW polygon in XZ: (dz, -dx)
    let n1x = curr[1] - prev[1];
    let n1z = -(curr[0] - prev[0]);
    const l1 = Math.hypot(n1x, n1z) || 1;
    n1x /= l1;
    n1z /= l1;

    let n2x = next[1] - curr[1];
    let n2z = -(next[0] - curr[0]);
    const l2 = Math.hypot(n2x, n2z) || 1;
    n2x /= l2;
    n2z /= l2;

    let bx = n1x + n2x;
    let bz = n1z + n2z;
    const bl = Math.hypot(bx, bz);
    if (bl < 0.25) {
      out.push([curr[0] + n2x * offset, curr[1] + n2z * offset]);
    } else {
      bx /= bl;
      bz /= bl;
      const dot = Math.max(0.65, bx * n2x + bz * n2z);
      const scale = Math.min(Math.abs(offset) * 1.28, Math.abs(offset) / dot) * Math.sign(offset);
      out.push([curr[0] + bx * scale, curr[1] + bz * scale]);
    }
  }
  return out;
}

/** Builds clean perimeter wall geometry with metric UVs (tileWidth m wide x tileHeight m high). */
function createWallsGeometry(
  polyCW: Vec2[],
  yBottom: number,
  yTop: number,
  tileWidth: number,
  tileHeight: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const wallH = Math.max(0.5, yTop - yBottom);
  const vMax = wallH / tileHeight;
  let uCursor = 0;

  for (let i = 0; i < polyCW.length; i++) {
    const [x0, z0] = polyCW[i];
    const [x1, z1] = polyCW[(i + 1) % polyCW.length];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const edgeLen = Math.hypot(dx, dz);
    if (edgeLen < 0.05) continue;

    // Outward normal for CW in XZ
    const nx = dz / edgeLen;
    const nz = -dx / edgeLen;

    const u0 = uCursor;
    const u1 = uCursor + edgeLen / tileWidth;
    uCursor = u1;

    // Two triangles facing outward: (v0, v2, v1) & (v0, v3, v2)
    // v0=(x0,yBottom,z0), v1=(x1,yBottom,z1), v2=(x1,yTop,z1), v3=(x0,yTop,z0)
    positions.push(
      x0, yBottom, z0,
      x1, yTop, z1,
      x1, yBottom, z1,

      x0, yBottom, z0,
      x0, yTop, z0,
      x1, yTop, z1
    );

    for (let k = 0; k < 6; k++) normals.push(nx, 0, nz);

    uvs.push(
      u0, 0,
      u1, vMax,
      u1, 0,

      u0, 0,
      u0, vMax,
      u1, vMax
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

/** Builds flat polygon slab extruded upward from yBase by thickness (correct XZ mapping). */
function createPolygonSlab(polyCW: Vec2[], yBase: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  polyCW.forEach(([x, z], idx) => {
    if (idx === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 1,
  });
  // ExtrudeGeometry extrudes along +Z. RotateX(-PI/2) sends (x, y, z) -> (x, z, -y)
  // So shape (x, -z) at extrude [0..thickness] maps to world (x, [0..thickness], z)!
  extrude.rotateX(-Math.PI / 2);
  extrude.translate(0, yBase, 0);
  extrude.computeVertexNormals();
  return extrude;
}

export class CampusBuildings {
  public readonly group = new THREE.Group();
  public readonly signsGroup = new THREE.Group();
  private readonly emissiveMaterials: { mat: THREE.MeshStandardMaterial; maxIntensity: number }[] = [];
  private readonly snowRoofMaterials: { mat: THREE.MeshStandardMaterial; baseColor: THREE.Color }[] = [];

  constructor(geo: CampusGeo) {
    // Shared procedural architectural textures
    const texMilas = createOlinAcademicFacade(11, 0.66, '#a95843');
    const texAC = createOlinAcademicFacade(23, 0.68, '#9f523e');
    const texCC = createOlinAcademicFacade(37, 0.72, '#a85a44');
    const texDorm = createOlinDormFacade(108);
    const texLPB = createLPBFacade();
    const texOlinSouth = createContextFacade(155, '#9d6852');
    const texBabson = createContextFacade(202, '#8b4942');
    const texNeighbor = createContextFacade(303, '#8e8a80');

    const makeWallMat = (tex: FacadeTextureSet, roughness: number, nightGlow: number) => {
      const mat = new THREE.MeshStandardMaterial({
        map: tex.map,
        emissive: new THREE.Color('#ffda99'),
        emissiveMap: tex.emissiveMap,
        emissiveIntensity: nightGlow * 0.25,
        roughness,
        metalness: 0.08,
      });
      this.emissiveMaterials.push({ mat, maxIntensity: nightGlow });
      return mat;
    };

    const mats = {
      milas: makeWallMat(texMilas, 0.62, 1.35),
      ac: makeWallMat(texAC, 0.58, 1.65),
      cc: makeWallMat(texCC, 0.55, 1.55),
      dorm: makeWallMat(texDorm, 0.68, 1.35),
      lpb: makeWallMat(texLPB, 0.55, 1.2),
      olinSouth: makeWallMat(texOlinSouth, 0.78, 0.65),
      babson: makeWallMat(texBabson, 0.8, 0.55),
      neighbor: makeWallMat(texNeighbor, 0.86, 0.4),
    };

    const plinthMat = new THREE.MeshStandardMaterial({ color: '#c4baa7', roughness: 0.9, metalness: 0.04 });
    const metalTrimMat = new THREE.MeshStandardMaterial({ color: '#45515c', roughness: 0.42, metalness: 0.55 });
    const copperAccentMat = new THREE.MeshStandardMaterial({ color: '#5b726a', roughness: 0.48, metalness: 0.35 });
    const solarMat = new THREE.MeshStandardMaterial({ color: '#1b3556', roughness: 0.25, metalness: 0.65 });
    const glassCanopyMat = new THREE.MeshStandardMaterial({
      color: '#93bdd9',
      roughness: 0.15,
      metalness: 0.2,
      transparent: true,
      opacity: 0.72,
    });

    const makeRoofMat = (hex: string, roughness = 0.72, metalness = 0.22) => {
      const mat = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
      this.snowRoofMaterials.push({ mat, baseColor: new THREE.Color(hex) });
      return mat;
    };

    const roofOlinMetal = makeRoofMat('#6d7982', 0.52, 0.38);
    const roofOlinFlat = makeRoofMat('#7f8384', 0.84, 0.08);
    const roofDormSlate = makeRoofMat('#5c636b', 0.65, 0.22);
    const roofLPB = makeRoofMat('#8b969f', 0.48, 0.46);
    const roofBabson = makeRoofMat('#555a60', 0.78, 0.12);
    const roofNeighbor = makeRoofMat('#6b635c', 0.85, 0.06);

    for (const b of geo.data.buildings) {
      const poly = ensureClockwiseXZ(b.polygon);
      if (poly.length < 3) continue;

      const minGround = geo.getPolygonMinElevation(poly);
      const avgGround = geo.getPolygonAvgElevation(poly);
      const yFoundation = minGround - 3.0;
      const yGroundTop = avgGround + 1.1;
      const yRoof = avgGround + b.height;

      const isOlinCore =
        b.category === 'olin_milas' ||
        b.category === 'olin_ac' ||
        b.category === 'olin_cc' ||
        b.category === 'olin_dorm' ||
        b.category === 'olin_lpb';

      // Select wall material & tiling scale
      let wallMat = mats.neighbor;
      let roofMat = roofNeighbor;
      let tileW = 11.0;
      let tileH = 7.4;

      switch (b.category) {
        case 'olin_milas':
          wallMat = mats.milas;
          roofMat = roofOlinMetal;
          tileW = 10.5;
          tileH = 7.6;
          break;
        case 'olin_ac':
          wallMat = mats.ac;
          roofMat = roofOlinMetal;
          tileW = 10.5;
          tileH = 7.8;
          break;
        case 'olin_cc':
          wallMat = mats.cc;
          roofMat = roofOlinMetal;
          tileW = 10.0;
          tileH = 7.5;
          break;
        case 'olin_dorm':
          wallMat = mats.dorm;
          roofMat = roofDormSlate;
          tileW = 11.5;
          tileH = 7.2;
          break;
        case 'olin_lpb':
          wallMat = mats.lpb;
          roofMat = roofLPB;
          tileW = 16.0;
          tileH = 7.2;
          break;
        case 'olin_south':
          wallMat = mats.olinSouth;
          roofMat = roofOlinFlat;
          tileW = 9.5;
          tileH = 6.8;
          break;
        case 'babson':
        case 'babson_arena':
          wallMat = mats.babson;
          roofMat = roofBabson;
          tileW = 10.5;
          tileH = 7.2;
          break;
        default:
          wallMat = mats.neighbor;
          roofMat = roofNeighbor;
          tileW = 9.0;
          tileH = 6.5;
      }

      const bGroup = new THREE.Group();

      // 1. Precast limestone ground plinth / foundation (extends deep into sloped terrain)
      const plinthGeo = createPolygonSlab(poly, yFoundation, Math.max(2.2, yGroundTop - yFoundation));
      const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
      plinthMesh.castShadow = isOlinCore;
      plinthMesh.receiveShadow = true;
      bGroup.add(plinthMesh);

      // 2. Main UV-mapped perimeter walls
      const wallGeo = createWallsGeometry(poly, yGroundTop - 0.15, yRoof, tileW, tileH);
      const wallMesh = new THREE.Mesh(wallGeo, wallMat);
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      bGroup.add(wallMesh);

      // 3. Roof & Architectural Detailing
      if (isOlinCore && b.category !== 'olin_lpb') {
        // Signature Perry Dean Rogers cantilevered overhanging roof fascia!
        const eavePoly = offsetPolygonOutward(poly, 0.85);
        const eaveGeo = createPolygonSlab(eavePoly, yRoof - 0.25, 0.68);
        const eaveMesh = new THREE.Mesh(eaveGeo, metalTrimMat);
        eaveMesh.castShadow = true;
        eaveMesh.receiveShadow = true;
        bGroup.add(eaveMesh);

        // Main roof deck
        const roofDeckGeo = createPolygonSlab(poly, yRoof + 0.38, 0.45);
        const roofDeck = new THREE.Mesh(roofDeckGeo, roofMat);
        roofDeck.receiveShadow = true;
        bGroup.add(roofDeck);

        // Clean architectural clerestory lantern / skylight penthouse centered on the roof (no concave artifacts!)
        const [cx, cz] = b.center;
        if (b.category === 'olin_milas' || b.category === 'olin_ac' || b.category === 'olin_cc') {
          const crownH = b.category === 'olin_milas' ? 2.2 : b.category === 'olin_ac' ? 2.5 : 2.0;
          const cw = b.category === 'olin_cc' ? 18 : 22;
          const cd = b.category === 'olin_milas' ? 14 : 18;
          const crownMesh = new THREE.Mesh(
            new THREE.BoxGeometry(cw, crownH, cd),
            b.category === 'olin_cc' ? copperAccentMat : roofMat
          );
          crownMesh.position.set(cx, yRoof + 0.8 + crownH * 0.5, cz);
          crownMesh.rotation.y = b.category === 'olin_milas' ? -0.35 : 0.15;
          crownMesh.castShadow = true;
          crownMesh.receiveShadow = true;
          bGroup.add(crownMesh);

          const capMesh = new THREE.Mesh(new THREE.BoxGeometry(cw + 1.2, 0.34, cd + 1.2), metalTrimMat);
          capMesh.position.set(cx, yRoof + 0.8 + crownH + 0.16, cz);
          capMesh.rotation.y = crownMesh.rotation.y;
          bGroup.add(capMesh);

          // Rooftop solar panel array on AC & CC
          if (b.category === 'olin_ac' || b.category === 'olin_cc') {
            for (let r = -1; r <= 1; r++) {
              for (let c = -1; c <= 1; c++) {
                const panel = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.14, 2.8), solarMat);
                panel.position.set(cx + c * 6.0, yRoof + 0.8 + crownH + 0.72, cz + r * 4.4);
                panel.rotation.x = 0.24;
                bGroup.add(panel);
              }
            }
          }
        }

        // Glass entrance canopy facing The Oval
        this.addOvalEntranceCanopy(b, yGroundTop, geo.data.ovalCenter, glassCanopyMat, metalTrimMat, bGroup);
      } else if (b.category === 'olin_lpb') {
        // High-bay industrial overhanging metal roof + ridge vent
        const eavePoly = offsetPolygonOutward(poly, 0.9);
        const roofGeo = createPolygonSlab(eavePoly, yRoof - 0.1, 0.65);
        const roofMesh = new THREE.Mesh(roofGeo, roofMat);
        roofMesh.castShadow = true;
        roofMesh.receiveShadow = true;
        bGroup.add(roofMesh);

        // Industrial ridge skylight
        const [cx, cz] = b.center;
        const ridge = new THREE.Mesh(new THREE.BoxGeometry(16, 1.4, 5.5), metalTrimMat);
        ridge.position.set(cx, yRoof + 1.1, cz);
        ridge.castShadow = true;
        bGroup.add(ridge);
      } else if (b.category === 'babson_arena') {
        // Babson Skating Center curved roof cap
        const roofGeo = createPolygonSlab(poly, yRoof - 0.1, 1.6);
        const roofMesh = new THREE.Mesh(roofGeo, roofMat);
        roofMesh.castShadow = true;
        bGroup.add(roofMesh);
      } else {
        // Standard crisp roof + slight parapet overhang
        const eavePoly = offsetPolygonOutward(poly, 0.45);
        const roofGeo = createPolygonSlab(eavePoly, yRoof - 0.1, 0.55);
        const roofMesh = new THREE.Mesh(roofGeo, roofMat);
        roofMesh.castShadow = false;
        roofMesh.receiveShadow = true;
        bGroup.add(roofMesh);

        if (b.roofStyle === 'hip' && b.area > 80 && b.area < 900) {
          const [cx, cz] = b.center;
          const side = Math.sqrt(b.area) * 0.55;
          const peak = new THREE.Mesh(new THREE.BoxGeometry(side, 1.4, side), roofMat);
          peak.position.set(cx, yRoof + 1.1, cz);
          bGroup.add(peak);
        }
      }

      this.group.add(bGroup);

      // 4. Floating crisp building signage for iconic Olin + Babson buildings
      this.maybeAddBuildingSign(b, yRoof + (isOlinCore ? 6.5 : 4.2));
    }

    this.group.add(this.signsGroup);
  }

  private addOvalEntranceCanopy(
    b: BuildingData,
    yGroundTop: number,
    ovalCenter: Vec2,
    glassMat: THREE.Material,
    metalMat: THREE.Material,
    parent: THREE.Group
  ) {
    // Find vertex/midpoint closest to The Oval
    let bestDist = Infinity;
    let bx = b.center[0];
    let bz = b.center[1];
    for (let i = 0; i < b.polygon.length; i++) {
      const p0 = b.polygon[i];
      const p1 = b.polygon[(i + 1) % b.polygon.length];
      const mx = (p0[0] + p1[0]) * 0.5;
      const mz = (p0[1] + p1[1]) * 0.5;
      const d = Math.hypot(mx - ovalCenter[0], mz - ovalCenter[1]);
      if (d < bestDist) {
        bestDist = d;
        bx = mx;
        bz = mz;
      }
    }
    const dirX = ovalCenter[0] - bx;
    const dirZ = ovalCenter[1] - bz;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;

    const canopy = new THREE.Group();
    canopy.position.set(bx + nx * 2.2, yGroundTop + 2.8, bz + nz * 2.2);
    canopy.rotation.y = Math.atan2(nx, nz);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.16, 4.2), glassMat);
    canopy.add(glass);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.24, 0.28), metalMat);
    frame.position.z = 2.05;
    canopy.add(frame);

    for (const px of [-4.2, 4.2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.8, 8), metalMat);
      col.position.set(px, -1.9, 1.85);
      canopy.add(col);
    }

    parent.add(canopy);
  }

  private maybeAddBuildingSign(b: BuildingData, yPos: number) {
    const labels: Record<string, [string, string, string]> = {
      'Milas Hall': ['MILAS HALL', 'Admissions • Auditorium • Mezzanine', '#0072ce'],
      'Miller Academic Center': ['ACADEMIC CENTER', 'Machine Shop • Studios • PoE Labs', '#0072ce'],
      'Campus Center': ['CAMPUS CENTER', 'Dining Hall • Olin Library • SLAC', '#0072ce'],
      'West Hall': ['WEST HALL', 'First-Year Residence • Lounges', '#e09f3e'],
      'East Hall': ['EAST HALL', 'Upperclass Suites • Parcel B Edge', '#e09f3e'],
      'Large Project Building': ['LPB', 'Baja SAE • Formula Electric • High Bay', '#e05a2b'],
      'Mandell Family Hall': ['BABSON COLLEGE', 'BOW Three-College Neighbor', '#1e7a46'],
      'Babson Skating Center': ['BABSON RINK', 'Ice Skating & Athletics', '#1e7a46'],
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
    const scale = b.category.startsWith('olin_') ? 18 : 14;
    sprite.scale.set(scale, scale * (144 / 512), 1);
    this.signsGroup.add(sprite);
  }

  setNightFactor(nightFactor: number) {
    for (const item of this.emissiveMaterials) {
      // Subtle glow even at golden hour, brilliant warm glow at 2 AM Night!
      const intensity = item.maxIntensity * (nightFactor > 0.5 ? nightFactor * 1.15 : nightFactor * 0.45);
      item.mat.emissiveIntensity = intensity;
    }
  }

  setSeason(season: SeasonPreset) {
    const snowColor = new THREE.Color('#dce5ef');
    for (const item of this.snowRoofMaterials) {
      if (season === 'winter') {
        item.mat.color.copy(item.baseColor).lerp(snowColor, 0.72);
      } else {
        item.mat.color.copy(item.baseColor);
      }
    }
  }

  setSignsVisible(visible: boolean) {
    this.signsGroup.visible = visible;
  }
}
