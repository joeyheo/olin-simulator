import * as THREE from 'three';
import { mulberry32 } from './geo';

export interface FacadeTextureSet {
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
 * Perry Dean Rogers Olin Architectural Facade:
 * Warm terracotta-red brick + floor-to-ceiling anodized glass curtain walls + limestone spandrel bands.
 * One tile = ~6m wide x 1 floor (3.8m) tall.
 */
export function createOlinAcademicFacade(seed = 42, glassRatio = 0.62, brickBase = '#a85a44'): FacadeTextureSet {
  const w = 512;
  const h = 512;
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

  // Base brick background
  ctx.fillStyle = brickBase;
  ctx.fillRect(0, 0, w, h);

  // Draw crisp running-bond New England brick courses
  const brickH = 12;
  const brickW = 32;
  for (let row = 0; row < h / brickH; row++) {
    const y = row * brickH;
    const offset = (row % 2) * (brickW / 2);
    for (let col = -1; col < w / brickW + 1; col++) {
      const x = col * brickW + offset;
      const shade = (rng() - 0.5) * 26;
      ctx.fillStyle = shadeColor(brickBase, shade);
      ctx.fillRect(x + 1, y + 1, brickW - 2, brickH - 2);
    }
  }

  // Limestone floor spandrel & overhang cornice lines (2 floors per tile for richness)
  const floors = 2;
  const floorH = h / floors;
  const bays = 3;
  const bayW = w / bays;

  for (let f = 0; f < floors; f++) {
    const fy = f * floorH;

    // Precast limestone floor slab trim
    ctx.fillStyle = '#cfc5b4';
    ctx.fillRect(0, fy, w, 22);
    ctx.fillStyle = '#b4a896';
    ctx.fillRect(0, fy + 22, w, 4);

    // Subtle metallic shading louver line
    ctx.fillStyle = '#5c6670';
    ctx.fillRect(0, fy + 26, w, 5);

    for (let b = 0; b < bays; b++) {
      const bx = b * bayW;
      const winW = bayW * glassRatio;
      const winX = bx + (bayW - winW) / 2;
      const winY = fy + 38;
      const winH = floorH - 58;

      // Dark anodized aluminum window frame
      ctx.fillStyle = '#333b42';
      ctx.fillRect(winX - 4, winY - 4, winW + 8, winH + 8);

      // Reflective sky-tinted architectural glass gradient
      const grad = ctx.createLinearGradient(winX, winY, winX + winW, winY + winH);
      grad.addColorStop(0, '#5a7d96');
      grad.addColorStop(0.5, '#3b586e');
      grad.addColorStop(1, '#263a49');
      ctx.fillStyle = grad;
      ctx.fillRect(winX, winY, winW, winH);

      // Subtle diagonal glass highlight reflection
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.moveTo(winX, winY);
      ctx.lineTo(winX + winW * 0.45, winY);
      ctx.lineTo(winX, winY + winH * 0.55);
      ctx.closePath();
      ctx.fill();

      // Interior blinds / lab shelves hint
      ctx.fillStyle = 'rgba(235, 228, 210, 0.16)';
      ctx.fillRect(winX + 4, winY + 4, winW - 8, winH * (0.18 + rng() * 0.25));

      // Night window glow (most academic studios & labs glowing warmly at Olin!)
      const litRoll = rng();
      if (litRoll < 0.78) {
        const warm = litRoll < 0.25 ? '#ffe7b3' : (litRoll < 0.55 ? '#ffca72' : '#d6ebff');
        ectx.fillStyle = warm;
        ectx.fillRect(winX + 2, winY + 2, winW - 4, winH - 4);
      }

      // Aluminum mullions (vertical + transom)
      ctx.fillStyle = '#3a434a';
      ctx.fillRect(winX + winW * 0.5 - 2, winY, 4, winH);
      ctx.fillRect(winX, winY + winH * 0.34 - 2, winW, 4);

      ectx.fillStyle = '#000000';
      ectx.fillRect(winX + winW * 0.5 - 2, winY, 4, winH);
      ectx.fillRect(winX, winY + winH * 0.34 - 2, winW, 4);

      // Limestone sill
      ctx.fillStyle = '#d4cbb9';
      ctx.fillRect(winX - 6, winY + winH + 2, winW + 12, 8);
    }
  }

  return {
    map: makeTexture(albedo, 1, 1, true),
    emissiveMap: makeTexture(emissive, 1, 1, true),
  };
}

/**
 * Olin Residence Hall (West & East Hall) Facade:
 * Warm buff-red brick with crisp paired dorm windows & precast concrete bands.
 */
export function createOlinDormFacade(seed = 108): FacadeTextureSet {
  const w = 512;
  const h = 512;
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

  const brickBase = '#b46a4e';
  ctx.fillStyle = brickBase;
  ctx.fillRect(0, 0, w, h);

  const brickH = 12;
  const brickW = 30;
  for (let row = 0; row < h / brickH; row++) {
    const y = row * brickH;
    const offset = (row % 2) * (brickW / 2);
    for (let col = -1; col < w / brickW + 1; col++) {
      const x = col * brickW + offset;
      ctx.fillStyle = shadeColor(brickBase, (rng() - 0.5) * 24);
      ctx.fillRect(x + 1, y + 1, brickW - 2, brickH - 2);
    }
  }

  const floors = 2;
  const floorH = h / floors;
  const bays = 4;
  const bayW = w / bays;

  for (let f = 0; f < floors; f++) {
    const fy = f * floorH;
    // Horizontal concrete belt course
    ctx.fillStyle = '#dad1c0';
    ctx.fillRect(0, fy, w, 16);
    ctx.fillStyle = '#bfb4a0';
    ctx.fillRect(0, fy + 16, w, 4);

    for (let b = 0; b < bays; b++) {
      const bx = b * bayW;
      const winW = bayW * 0.54;
      const winH = floorH * 0.54;
      const winX = bx + (bayW - winW) / 2;
      const winY = fy + 48;

      // Crisp off-white/gray residential frame
      ctx.fillStyle = '#e2dfd8';
      ctx.fillRect(winX - 4, winY - 4, winW + 8, winH + 8);

      // Glass
      const grad = ctx.createLinearGradient(winX, winY, winX, winY + winH);
      grad.addColorStop(0, '#557389');
      grad.addColorStop(1, '#2b3e4f');
      ctx.fillStyle = grad;
      ctx.fillRect(winX, winY, winW, winH);

      // Cozy lit dorm rooms at night (~65%)
      const r = rng();
      if (r < 0.65) {
        ectx.fillStyle = r < 0.45 ? '#ffd485' : (r < 0.56 ? '#ffaa66' : '#a8d4ff');
        ectx.fillRect(winX + 2, winY + 2, winW - 4, winH - 4);
      }

      // Sash divider
      ctx.fillStyle = '#d7d3ca';
      ctx.fillRect(winX, winY + winH * 0.5 - 2, winW, 4);
      ctx.fillRect(winX + winW * 0.5 - 1.5, winY, 3, winH);
      ectx.fillStyle = '#000000';
      ectx.fillRect(winX, winY + winH * 0.5 - 2, winW, 4);
      ectx.fillRect(winX + winW * 0.5 - 1.5, winY, 3, winH);

      // Precast sill
      ctx.fillStyle = '#d9d0be';
      ctx.fillRect(winX - 6, winY + winH + 4, winW + 12, 9);
    }
  }

  return {
    map: makeTexture(albedo, 1, 1, true),
    emissiveMap: makeTexture(emissive, 1, 1, true),
  };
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
  ctx.fillStyle = '#0072ce';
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
export function createSignTexture(title: string, subtitle: string, accent = '#0072ce'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 144;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, c.width, c.height);

  // Glassy dark slate pill
  roundRect(ctx, 12, 16, 488, 112, 24);
  ctx.fillStyle = 'rgba(13, 23, 38, 0.88)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = accent;
  ctx.stroke();

  // Accent bar
  roundRect(ctx, 28, 36, 10, 72, 5);
  ctx.fillStyle = accent;
  ctx.fill();

  // Title
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 34px "Space Grotesk", "Inter", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 56, 58);

  // Subtitle
  ctx.fillStyle = '#b9d2ea';
  ctx.font = '500 21px "Inter", sans-serif';
  ctx.fillText(subtitle, 56, 98);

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
  buff: '#d6c3a0',
  buffDark: '#c2ad88',
  brick: '#6e3a30',
  silver: '#c3c8cc',
  silverDark: '#8e959b',
  glassTop: '#7f9fb5',
  glassBottom: '#38536a',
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

function paintGlassPane(
  ctx: CanvasRenderingContext2D,
  ectx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rng: () => number,
  litChance: number
) {
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, OLIN_PALETTE.glassTop);
  grad.addColorStop(1, OLIN_PALETTE.glassBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w * 0.4, y);
  ctx.lineTo(x, y + h * 0.5);
  ctx.closePath();
  ctx.fill();
  const r = rng();
  if (r < litChance) {
    ectx.fillStyle = r < litChance * 0.4 ? '#ffe9bd' : r < litChance * 0.8 ? '#ffd08a' : '#dcecff';
    ectx.fillRect(x + 1, y + 1, w - 2, h - 2);
  }
}

/**
 * Buff/cream masonry walls with silver-framed windows. One tile = 2 floors.
 *  - 'ribbon'  : long horizontal window bands (Academic Center, Campus Center)
 *  - 'fins'    : ribbon windows behind vertical silver sun fins (Milas Hall's long facade)
 *  - 'punched' : pairs of tall punched windows (West & East Hall)
 */
export function createOlinBuffFacade(seed: number, style: 'ribbon' | 'fins' | 'punched'): FacadeTextureSet {
  const w = 512;
  const h = 512;
  const rng = mulberry32(seed);
  const { albedo, ctx, emissive, ectx } = newCanvasPair(w, h);
  paintMasonry(ctx, w, h, OLIN_PALETTE.buff, 28, 12, rng, 10, 'rgba(90,70,40,0.10)');

  const floorH = h / 2;
  for (let f = 0; f < 2; f++) {
    const fy = f * floorH;
    // Thin precast band at each floor line
    ctx.fillStyle = OLIN_PALETTE.buffDark;
    ctx.fillRect(0, fy, w, 8);

    if (style === 'punched') {
      const bays = 4;
      const bayW = w / bays;
      for (let b = 0; b < bays; b++) {
        const winW = bayW * 0.26;
        const winH = floorH * 0.58;
        const gap = bayW * 0.08;
        const x0 = b * bayW + (bayW - (winW * 2 + gap)) / 2;
        const wy = fy + floorH * 0.2;
        for (let k = 0; k < 2; k++) {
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
      const wy = fy + floorH * 0.24;
      const winH = floorH * 0.5;
      ctx.fillStyle = OLIN_PALETTE.silver;
      ctx.fillRect(0, wy - 5, w, winH + 10);
      const panes = 8;
      const paneW = w / panes;
      for (let p = 0; p < panes; p++) {
        paintGlassPane(ctx, ectx, p * paneW + 3, wy, paneW - 6, winH, rng, 0.72);
      }
      if (style === 'fins') {
        // Vertical sunshade fins in front of the glass
        for (let x = 10; x < w; x += 32) {
          ctx.fillStyle = OLIN_PALETTE.silverDark;
          ctx.fillRect(x + 4, fy + 10, 5, floorH - 14);
          ctx.fillStyle = OLIN_PALETTE.silver;
          ctx.fillRect(x, fy + 10, 5, floorH - 14);
          ectx.fillStyle = '#000';
          ectx.fillRect(x, fy + 10, 9, floorH - 14);
        }
      }
    }
  }

  return { map: makeTexture(albedo), emissiveMap: makeTexture(emissive) };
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
  const cols = 6;
  const rows = 4;
  const cw = w / cols;
  const rh = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      paintGlassPane(ctx, ectx, c * cw + 3, r * rh + 3, cw - 6, rh - 6, rng, r % 2 === 0 ? 0.9 : 0.85);
    }
  }
  // Heavier transom at each floor slab
  for (let f = 0; f < 2; f++) {
    ctx.fillStyle = OLIN_PALETTE.silverDark;
    ctx.fillRect(0, f * (h / 2), w, 10);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, f * (h / 2), w, 10);
  }
  return { map: makeTexture(albedo), emissiveMap: makeTexture(emissive) };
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
