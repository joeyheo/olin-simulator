import * as THREE from 'three';
import { mulberry32 } from './geo';

export interface FacadeTextureSet {
  /** Painted with clearPane: the panes are holes to look through. */
  glass?: boolean;
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
}

function makeTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Large Project Building (LPB): Corrugated steel high-bay shop with roll-up doors & clerestory lights.
 */
export function createLPBFacade(): FacadeTextureSet {
  const w = 512;
  const h = 256;
  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const ctx = albedo.getContext('2d')!;

  const emissive = document.createElement('canvas');
  emissive.width = w;
  emissive.height = h;
  const ectx = emissive.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  // Corrugated steel vertical ribs
  ctx.fillStyle = '#8b959e';
  ctx.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 8) {
    ctx.fillStyle = x % 16 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(x, 0, 4, h);
  }

  // Concrete base apron
  ctx.fillStyle = '#9b9a94';
  ctx.fillRect(0, h - 42, w, 42);

  // Olin blue industrial accent stripe
  ctx.fillStyle = '#009bdf';
  ctx.fillRect(0, 48, w, 12);

  // Clerestory ribbon windows along top
  for (let x = 24; x < w - 24; x += 72) {
    ctx.fillStyle = '#334655';
    ctx.fillRect(x, 14, 52, 26);
    ectx.fillStyle = '#ffe9b8';
    ectx.fillRect(x + 2, 16, 48, 22);
  }

  // Two big roll-up bay doors for Baja / Formula SAE!
  for (const dx of [58, 290]) {
    ctx.fillStyle = '#4c565e';
    ctx.fillRect(dx - 6, 86, 162, h - 86);
    ctx.fillStyle = '#c4cbd0';
    ctx.fillRect(dx, 92, 150, h - 92);
    for (let y = 108; y < h; y += 22) {
      ctx.fillStyle = '#8b939a';
      ctx.fillRect(dx, y, 150, 3);
    }
    // Small garage vision lites
    for (let gx = dx + 14; gx < dx + 135; gx += 34) {
      ctx.fillStyle = '#2d4152';
      ctx.fillRect(gx, 118, 24, 14);
      ectx.fillStyle = '#ffdf9a';
      ectx.fillRect(gx + 1, 119, 22, 12);
    }
  }

  return {
    map: makeTexture(albedo, 1, 1, true),
    emissiveMap: makeTexture(emissive, 1, 1, true),
  };
}

/**
 * Babson & Neighboring New England Brick Context Facade
 */
export function createContextFacade(seed = 202, baseColor = '#8c4e44'): FacadeTextureSet {
  const w = 256;
  const h = 256;
  const rng = mulberry32(seed);

  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const ctx = albedo.getContext('2d')!;

  const emissive = document.createElement('canvas');
  emissive.width = w;
  emissive.height = h;
  const ectx = emissive.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle stone/brick texture
  for (let y = 0; y < h; y += 16) {
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.fillRect(0, y, w, 2);
  }

  const floors = 2;
  const bays = 4;
  for (let f = 0; f < floors; f++) {
    for (let b = 0; b < bays; b++) {
      const wx = b * (w / bays) + 14;
      const wy = f * (h / floors) + 26;
      const ww = 34;
      const wh = 68;
      ctx.fillStyle = '#dfd8cc';
      ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      ctx.fillStyle = '#3a4f61';
      ctx.fillRect(wx, wy, ww, wh);
      if (rng() < 0.35) {
        ectx.fillStyle = '#ffd592';
        ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }
      ctx.fillStyle = '#dfd8cc';
      ctx.fillRect(wx, wy + wh / 2 - 1.5, ww, 3);
      ctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
    }
  }

  return {
    map: makeTexture(albedo, 1, 1, true),
    emissiveMap: makeTexture(emissive, 1, 1, true),
  };
}

/** Crisp Asphalt Road Texture */
export function createAsphaltTexture(withCenterLine = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(99);

  ctx.fillStyle = '#3c4047';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 2400; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const v = 45 + Math.floor(rng() * 35);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Crisp light curb edges
  ctx.fillStyle = '#9aa0a6';
  ctx.fillRect(0, 0, 8, 256);
  ctx.fillRect(248, 0, 8, 256);

  if (withCenterLine) {
    ctx.fillStyle = '#e5bd4b';
    ctx.fillRect(125, 20, 6, 96);
    ctx.fillRect(125, 148, 6, 96);
  }

  return makeTexture(c, 1, 1, true);
}

/** Tan concrete paver walkway (the paving around the O). Pavers run in a running bond. */
export function createWalkwayTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(77);
  const base = '#c9b58f';
  ctx.fillStyle = '#a89676';
  ctx.fillRect(0, 0, 256, 256);
  const pw = 32;
  const ph = 16;
  for (let row = 0; row * ph < 256; row++) {
    const off = (row % 2) * (pw / 2);
    for (let col = -1; col * pw < 256 + pw; col++) {
      ctx.fillStyle = shadeColor(base, (rng() - 0.5) * 22);
      ctx.fillRect(col * pw + off + 1, row * ph + 1, pw - 2, ph - 2);
    }
  }
  // Soldier-course edge in a slightly darker paver
  ctx.fillStyle = '#ae9a76';
  ctx.fillRect(0, 0, 12, 256);
  ctx.fillRect(244, 0, 12, 256);
  return makeTexture(c, 1, 1, true);
}

/** Floating crisp building signboard texture */
export function createSignTexture(title: string, subtitle: string, accent = '#009bdf'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 144;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, c.width, c.height);

  // Olin-style name band: navy panel, white DIN-like caps, Olin Blue rule
  roundRect(ctx, 12, 20, 488, 104, 6);
  ctx.fillStyle = 'rgba(0, 46, 94, 0.92)';
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.fillRect(12, 112, 488, 8);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 36px "Barlow Semi Condensed", "Barlow", sans-serif';
  let size = 36;
  while (ctx.measureText(title).width > 450 && size > 20) {
    size -= 2;
    ctx.font = `700 ${size}px "Barlow Semi Condensed", "Barlow", sans-serif`;
  }
  ctx.fillText(title, 32, 56);

  ctx.fillStyle = '#c9dcef';
  ctx.font = '500 21px "Barlow", sans-serif';
  ctx.fillText(subtitle, 32, 92);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function shadeColor(hex: string, amt: number): string {
  const num = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((num >> 16) & 255) + amt));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (num & 255) + amt));
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

// ---------------------------------------------------------------------------
// Olin campus palette, read from Perry Dean Rogers project photos and Wikimedia
// Commons images of the campus: buff/cream masonry as the main field colour, dark
// red-brown brick bases and towers, silver aluminium frames and curtain walls,
// light-grey standing-seam metal roofs, and tan concrete pavers.
// ---------------------------------------------------------------------------
export const OLIN_PALETTE = {
  buff: '#d9c9a8',
  buffDark: '#cbb995',
  brick: '#6e3a30',
  silver: '#c3c8cc',
  silverDark: '#8e959b',
  glassTop: '#b4ccdb',
  glassBottom: '#6d8ba1',
  roofMetal: '#a9b0b5',
  fascia: '#6d757c',
  paver: '#c8b48e',
  granite: '#bdb8ae',
  olinBlue: '#009bdf',
  olinNavy: '#00458c',
};

function newCanvasPair(w: number, h: number) {
  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const emissive = document.createElement('canvas');
  emissive.width = w;
  emissive.height = h;
  const ectx = emissive.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);
  return { albedo, ctx: albedo.getContext('2d')!, emissive, ectx };
}

function paintMasonry(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  base: string,
  unitW: number,
  unitH: number,
  rng: () => number,
  jitter: number,
  mortar = 'rgba(0,0,0,0.10)'
) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (let row = 0; row * unitH < h; row++) {
    const y = row * unitH;
    const offset = (row % 2) * (unitW / 2);
    for (let col = -1; col * unitW < w + unitW; col++) {
      const x = col * unitW + offset;
      ctx.fillStyle = shadeColor(base, (rng() - 0.5) * jitter);
      ctx.fillRect(x + 1, y + 1, unitW - 1.5, unitH - 1.5);
    }
    ctx.fillStyle = mortar;
    ctx.fillRect(0, y, w, 1);
  }
}

/**
 * One pane of see-through glass: the canvas is cut away and only a thin tint is left, so the room behind shows.
 * Textures painted with it must be flagged `glass: true`, which gives the wall a separate glass pass (buildings.ts).
 */
export function clearPane(ctx: CanvasRenderingContext2D, ectx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.clearRect(x, y, w, h);
  ctx.fillStyle = 'rgba(150,180,192,0.3)';
  ctx.fillRect(x, y, w, h);
  // The rooms behind bring their own light at night
  ectx.fillStyle = '#000';
  ectx.fillRect(x, y, w, h);
}

function paintGlassPane(ctx: CanvasRenderingContext2D, ectx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, _rng: () => number, _lit: number) {
  clearPane(ctx, ectx, x, y, w, h);
}

/**
 * Buff/cream masonry walls with silver-framed windows. One tile = 2 floors.
 *  - 'ribbon'  : long horizontal window bands (Academic Center, Campus Center)
 *  - 'fins'    : ribbon windows behind vertical silver sun fins
 *  - 'glassband': near floor-to-ceiling glass bands between thin buff spandrels (Milas Hall)
 *  - 'punched' : pairs of tall punched windows (West & East Hall)
 */
export function createOlinBuffFacade(seed: number, style: 'ribbon' | 'fins' | 'glassband' | 'punched'): FacadeTextureSet {
  const w = 512;
  const h = 512;
  const rng = mulberry32(seed);
  const { albedo, ctx, emissive, ectx } = newCanvasPair(w, h);
  paintMasonry(ctx, w, h, OLIN_PALETTE.buff, 40, 16, rng, 5, 'rgba(90,70,40,0.05)');

  const floorH = h / 2;
  for (let f = 0; f < 2; f++) {
    const fy = f * floorH;
    // Thin precast band at each floor line
    ctx.fillStyle = OLIN_PALETTE.buffDark;
    ctx.fillRect(0, fy, w, 8);

    if (style === 'punched') {
      const bays = 3;
      const bayW = w / bays;
      for (let b = 0; b < bays; b++) {
        const winW = bayW * 0.3;
        const winH = floorH * 0.55;
        const gap = 0;
        const x0 = b * bayW + (bayW - winW) / 2;
        const wy = fy + floorH * 0.2;
        for (let k = 0; k < 1; k++) {
          const wx = x0 + k * (winW + gap);
          ctx.fillStyle = OLIN_PALETTE.silver;
          ctx.fillRect(wx - 4, wy - 4, winW + 8, winH + 8);
          paintGlassPane(ctx, ectx, wx, wy, winW, winH, rng, 0.62);
          ctx.fillStyle = OLIN_PALETTE.silver;
          ctx.fillRect(wx, wy + winH * 0.62, winW, 4);
          ectx.fillStyle = '#000';
          ectx.fillRect(wx, wy + winH * 0.62, winW, 4);
        }
      }
    } else {
      // Continuous ribbon window with silver mullions
      const tall = style === 'glassband';
      const wy = fy + floorH * (tall ? 0.12 : 0.24);
      const winH = floorH * (tall ? 0.76 : 0.5);
      ctx.fillStyle = OLIN_PALETTE.silver;
      ctx.fillRect(0, wy - 5, w, winH + 10);
      const panes = tall ? 6 : 8;
      const paneW = w / panes;
      for (let p = 0; p < panes; p++) {
        paintGlassPane(ctx, ectx, p * paneW + 3, wy, paneW - 6, winH, rng, 0.72);
      }
      if (tall) {
        // Transom bar across the upper third of each band
        ctx.fillStyle = OLIN_PALETTE.silver;
        ctx.fillRect(0, wy + winH * 0.3, w, 5);
        ectx.fillStyle = '#000';
        ectx.fillRect(0, wy + winH * 0.3, w, 5);
      }
      if (style === 'fins') {
        // Vertical sunshade fins in front of the glass
        for (let x = 16; x < w; x += 64) {
          ctx.fillStyle = 'rgba(120,128,134,0.5)';
          ctx.fillRect(x + 6, wy - 2, 3, winH + 4);
          ctx.fillStyle = '#dde1e4';
          ctx.fillRect(x, wy - 2, 6, winH + 4);
          ectx.fillStyle = '#000';
          ectx.fillRect(x, wy - 2, 9, winH + 4);
        }
      }
    }
  }

  return { glass: true, map: makeTexture(albedo), emissiveMap: makeTexture(emissive) };
}

/** Dark red-brown brick used for bases, stair towers and end walls. One tile = 4 m x 4 m. */
export function createOlinDarkBrick(seed = 7): FacadeTextureSet {
  const w = 256;
  const h = 256;
  const rng = mulberry32(seed);
  const { albedo, ctx, emissive } = newCanvasPair(w, h);
  paintMasonry(ctx, w, h, OLIN_PALETTE.brick, 14, 5, rng, 18, 'rgba(200,190,175,0.18)');
  return { map: makeTexture(albedo), emissiveMap: makeTexture(emissive) };
}

/** Floor-to-ceiling glass curtain wall with a silver mullion grid. One tile = 2 floors. */
export function createOlinCurtainWall(seed = 3): FacadeTextureSet {
  const w = 512;
  const h = 512;
  const rng = mulberry32(seed);
  const { albedo, ctx, emissive, ectx } = newCanvasPair(w, h);
  ctx.fillStyle = OLIN_PALETTE.silver;
  ctx.fillRect(0, 0, w, h);
  const cols = 4;
  const rows = 2;
  const cw = w / cols;
  const rh = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      paintGlassPane(ctx, ectx, c * cw + 2, r * rh + 2, cw - 4, rh - 4, rng, 0.85);
    }
  }
  // Slim floor-slab band
  for (let f = 0; f < 2; f++) {
    ctx.fillStyle = '#d4d8db';
    ctx.fillRect(0, f * (h / 2), w, 6);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, f * (h / 2), w, 6);
  }
  return { glass: true, map: makeTexture(albedo), emissiveMap: makeTexture(emissive) };
}

/** Light-grey standing-seam metal roofing (seams run along U). */
export function createStandingSeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = OLIN_PALETTE.roofMetal;
  ctx.fillRect(0, 0, 256, 64);
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x, 0, 2, 64);
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(x + 2, 0, 2, 64);
  }
  return makeTexture(c);
}
