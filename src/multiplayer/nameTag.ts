import * as THREE from 'three';

/**
 * The label that floats over a player's head: their name on a navy plate (the same plate as the
 * building signs), and, for a few seconds after they say something, a speech bubble above it.
 * The plate is navy and white only: a player is told apart by their name, not by a colour.
 *
 * It is one sprite, drawn at a constant size on screen and anchored by its bottom edge, so the
 * name and the bubble never drift apart or shrink into the distance. It is depth-tested, so a
 * building between you and another player hides their label.
 */

const FONT_NAME = '700 30px "Barlow Semi Condensed", "Barlow", sans-serif';
const FONT_SAY = '600 27px "Barlow", sans-serif';
const PLATE_H = 46;
const PAD_X = 16;
const BUBBLE_LINE_H = 34;
const BUBBLE_PAD = 13;
const BUBBLE_MAX_W = 430;
const GAP = 12;
/** Canvas pixels per unit of sprite height: every tag is scaled so its text is the same size on screen. */
const PX_PER_UNIT = PLATE_H;

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Break `text` into at most `maxLines` lines no wider than `maxW`; the last one ends in an ellipsis if it had to be cut. */
function wrap(g: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  const fits = (s: string) => g.measureText(s).width <= maxW;
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    // A single word wider than the bubble is cut by characters
    let rest = word;
    while (!fits(rest) && rest.length > 1) {
      let cut = rest.length - 1;
      while (cut > 1 && !fits(rest.slice(0, cut))) cut--;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last.length > 1 && !fits(`${last}…`)) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

interface TagContent {
  /** Empty for the player's own tag, which only ever shows what they said. */
  name: string;
  away: boolean;
  /** What they just said, if anything. */
  say: string | null;
}

export class NameTag {
  public readonly sprite: THREE.Sprite;
  private readonly material: THREE.SpriteMaterial;
  private content: TagContent = { name: '', away: false, say: null };
  /** Settings: name tags off hides the plate; what people say still shows. */
  public showName = true;
  private sayUntil = 0;
  private drawn = '';
  /** Canvas size of the current texture, in pixels. */
  private w = 1;
  private h = 1;

  constructor() {
    this.material = new THREE.SpriteMaterial({
      transparent: true,
      depthWrite: false,
      // The size on screen is set by `layout`, not by distance; the haze would grey the plate out
      sizeAttenuation: false,
      fog: false,
      toneMapped: false,
    });
    this.sprite = new THREE.Sprite(this.material);
    this.sprite.center.set(0.5, 0);
    this.sprite.renderOrder = 20;
    this.sprite.visible = false;
  }

  setName(name: string) {
    this.content.name = name;
  }

  setAway(away: boolean) {
    this.content.away = away;
  }

  /** Show `text` in a bubble for a while (longer for longer lines). `now` in milliseconds. */
  say(text: string, now: number) {
    this.content.say = text;
    this.sayUntil = now + Math.min(8000, 3200 + text.length * 55);
  }

  /**
   * Call every frame. `size` is the plate's height as a fraction of the screen's height;
   * `opacity` fades the whole tag (0 hides it).
   */
  layout(now: number, size: number, opacity: number, fovDeg: number) {
    if (this.content.say && now > this.sayUntil) this.content.say = null;
    const c = this.content;
    const name = this.showName ? c.name : '';
    const key = `${name}|${c.away ? 1 : 0}|${c.say ?? ''}`;
    if (key !== this.drawn) {
      this.drawn = key;
      this.redraw(name);
    }
    const show = opacity > 0.02 && (name !== '' || c.say !== null);
    this.sprite.visible = show;
    if (!show) return;
    this.material.opacity = opacity;
    // With sizeAttenuation off, a scale of 1 is what a 1 m object looks like from 1 m away
    const unit = size * 2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
    this.sprite.scale.set((this.w / PX_PER_UNIT) * unit, (this.h / PX_PER_UNIT) * unit, 1);
  }

  dispose() {
    this.material.map?.dispose();
    this.material.dispose();
    this.sprite.removeFromParent();
  }

  private redraw(name: string) {
    const c = this.content;
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d')!;

    // Measure first: the canvas is exactly as big as what it shows
    g.font = FONT_NAME;
    const label = c.away ? `${name} · away` : name;
    const plateW = name ? Math.ceil(g.measureText(label).width) + PAD_X * 2 : 0;
    g.font = FONT_SAY;
    const lines = c.say ? wrap(g, c.say, BUBBLE_MAX_W - BUBBLE_PAD * 2, 2) : [];
    const bubbleW = lines.length ? Math.ceil(Math.max(...lines.map((l) => g.measureText(l).width))) + BUBBLE_PAD * 2 : 0;
    const bubbleH = lines.length ? lines.length * BUBBLE_LINE_H + BUBBLE_PAD * 2 - 6 : 0;
    const plateH = name ? PLATE_H : 0;
    const gap = lines.length ? GAP : 0;

    this.w = Math.max(plateW, bubbleW, 2) + 4;
    this.h = Math.max(plateH + gap + bubbleH, 2) + 4;
    canvas.width = this.w;
    canvas.height = this.h;
    const cx = this.w / 2;

    if (lines.length) {
      const x = cx - bubbleW / 2;
      const y = 2;
      // The bubble: white with ink text, a small tail pointing down at whoever said it
      g.fillStyle = 'rgba(255, 255, 255, 0.97)';
      g.strokeStyle = 'rgba(0, 46, 94, 0.9)';
      g.lineWidth = 2.5;
      roundRect(g, x, y, bubbleW, bubbleH, 14);
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(cx - 9, y + bubbleH - 1.5);
      g.lineTo(cx, y + bubbleH + GAP - 2);
      g.lineTo(cx + 9, y + bubbleH - 1.5);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(cx - 9, y + bubbleH);
      g.lineTo(cx, y + bubbleH + GAP - 2);
      g.lineTo(cx + 9, y + bubbleH);
      g.stroke();
      g.font = FONT_SAY;
      g.fillStyle = '#0d2a4a';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      lines.forEach((l, i) => g.fillText(l, cx, y + BUBBLE_PAD - 3 + BUBBLE_LINE_H * (i + 0.5)));
    }

    if (name) {
      // The plate: navy with white lettering and an Olin Blue rule, like the building signs
      const x = cx - plateW / 2;
      const y = this.h - 2 - PLATE_H;
      g.globalAlpha = c.away ? 0.62 : 1;
      g.save();
      roundRect(g, x, y, plateW, PLATE_H, 7);
      g.clip();
      g.fillStyle = 'rgba(0, 46, 94, 0.92)';
      g.fillRect(x, y, plateW, PLATE_H);
      g.fillStyle = '#009bdf';
      g.fillRect(x, y + PLATE_H - 5, plateW, 5);
      g.restore();
      g.font = FONT_NAME;
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, cx, y + PLATE_H / 2 - 1);
      g.globalAlpha = 1;
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    this.material.map?.dispose();
    this.material.map = tex;
    this.material.needsUpdate = true;
  }
}
