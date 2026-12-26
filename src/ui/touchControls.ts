import type { PlayerController } from '../gameplay/player';
import type { VehicleMode } from '../types';

/** True on phones and tablets (a coarse primary pointer, or touch without a mouse). */
export function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const noHover = window.matchMedia?.('(hover: none)').matches ?? false;
  return coarse || (navigator.maxTouchPoints > 0 && noHover);
}

/**
 * On-screen controls for touch devices: a floating joystick on the left half of the
 * screen and Jump / Boost / Down buttons on the right. One-finger drag on the scene
 * still orbits the camera, and two fingers pinch to zoom (handled by PlayerController).
 */
export class TouchControls {
  private readonly root: HTMLElement;
  private readonly stickBase: HTMLElement;
  private readonly stickKnob: HTMLElement;
  private readonly downBtn: HTMLElement;
  private readonly actBtn: HTMLElement;
  private readonly jumpBtn: HTMLElement;
  private camera = 'third';
  private vehicle: VehicleMode = 'walk';
  private actRun: (() => void) | null = null;
  private stickPointer: number | null = null;
  private stickCenter = { x: 0, y: 0 };
  private readonly radius = 52;

  constructor(parent: HTMLElement, private readonly player: PlayerController) {
    this.root = document.createElement('div');
    this.root.className = 'touch-controls';
    this.root.innerHTML = `
      <div class="touch-stick-zone" id="touch-stick-zone">
        <div class="touch-stick-base"><div class="touch-stick-knob"></div></div>
      </div>
      <div class="touch-buttons">
        <button class="touch-btn touch-btn-act" hidden></button>
        <button class="touch-btn" data-hold="sprint" aria-label="Boost">Boost</button>
        <button class="touch-btn touch-btn-big" data-hold="jump" aria-label="Jump">Jump</button>
        <button class="touch-btn touch-btn-down" data-hold="down" aria-label="Fly down">Down</button>
      </div>
    `;
    // First child, so the HUD's own buttons stack above the stick zone
    parent.prepend(this.root);

    const zone = this.root.querySelector<HTMLElement>('#touch-stick-zone')!;
    this.stickBase = this.root.querySelector('.touch-stick-base')!;
    this.stickKnob = this.root.querySelector('.touch-stick-knob')!;
    this.downBtn = this.root.querySelector('.touch-btn-down')!;
    this.actBtn = this.root.querySelector('.touch-btn-act')!;
    this.jumpBtn = this.root.querySelector('[data-hold="jump"]')!;
    // The quest action (Throw): fires on press, like a game button, not on release
    this.actBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.actBtn.classList.add('pressed');
      this.actRun?.();
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) this.actBtn.addEventListener(ev, () => this.actBtn.classList.remove('pressed'));
    this.actBtn.addEventListener('contextmenu', (e) => e.preventDefault());

    zone.addEventListener('pointerdown', (e) => this.stickStart(e));
    window.addEventListener('pointermove', (e) => this.stickMove(e));
    window.addEventListener('pointerup', (e) => this.stickEnd(e));
    window.addEventListener('pointercancel', (e) => this.stickEnd(e));

    for (const btn of this.root.querySelectorAll<HTMLElement>('[data-hold]')) {
      const key = btn.dataset.hold as 'jump' | 'sprint' | 'down';
      const set = (on: boolean) => {
        this.player.touchInput[key] = on;
        btn.classList.toggle('pressed', on);
      };
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        set(true);
      });
      btn.addEventListener('pointerup', () => set(false));
      btn.addEventListener('pointercancel', () => set(false));
      btn.addEventListener('lostpointercapture', () => set(false));
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    // The stick doubles as a vertical control in drone mode, so show Down only there
    this.syncCamera(this.player.cameraMode);
  }

  /** Show controls only while exploring (not on the splash or in photo mode). */
  setVisible(visible: boolean) {
    this.root.classList.toggle('visible', visible);
    if (!visible) this.release();
  }

  /** Show a quest action button above Boost and Jump (e.g. "Throw"), or hide it with null. */
  setAction(label: string | null, run?: () => void) {
    this.actRun = label ? run ?? null : null;
    this.actBtn.hidden = !label;
    this.actBtn.textContent = label ?? '';
    if (label) this.actBtn.setAttribute('aria-label', label);
  }

  syncCamera(mode: string) {
    this.camera = mode;
    this.syncButtons();
  }

  syncVehicle(mode: VehicleMode) {
    this.vehicle = mode;
    this.syncButtons();
  }

  /** Down only where there is a down to go; the big button says what it does in each mode. */
  private syncButtons() {
    const drone = this.camera === 'drone';
    const jet = this.vehicle === 'jetpack';
    this.downBtn.style.display = drone || jet ? '' : 'none';
    const label = drone || jet ? 'Up' : this.vehicle === 'web' ? 'Swing' : 'Jump';
    this.jumpBtn.textContent = label;
    this.jumpBtn.setAttribute('aria-label', label === 'Up' ? 'Fly up' : label === 'Swing' ? 'Jump, and hold to swing' : 'Jump');
  }

  private stickStart(e: PointerEvent) {
    if (this.stickPointer !== null) return;
    e.preventDefault();
    this.stickPointer = e.pointerId;
    // Floating stick: it appears under the thumb wherever it lands
    this.stickCenter = { x: e.clientX, y: e.clientY };
    this.stickBase.style.left = `${e.clientX}px`;
    this.stickBase.style.top = `${e.clientY}px`;
    this.stickBase.classList.add('active');
    this.stickMove(e);
  }

  private stickMove(e: PointerEvent) {
    if (e.pointerId !== this.stickPointer) return;
    let dx = e.clientX - this.stickCenter.x;
    let dy = e.clientY - this.stickCenter.y;
    const len = Math.hypot(dx, dy);
    if (len > this.radius) {
      dx = (dx / len) * this.radius;
      dy = (dy / len) * this.radius;
    }
    this.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    // Small dead zone so a resting thumb doesn't drift
    const dead = 0.12;
    const nx = dx / this.radius;
    const ny = dy / this.radius;
    const shape = (v: number) => (Math.abs(v) < dead ? 0 : Math.sign(v) * ((Math.abs(v) - dead) / (1 - dead)));
    this.player.touchInput.strafe = shape(nx);
    this.player.touchInput.forward = -shape(ny);
  }

  private stickEnd(e: PointerEvent) {
    if (e.pointerId !== this.stickPointer) return;
    this.releaseStick();
  }

  private releaseStick() {
    this.stickPointer = null;
    this.player.touchInput.forward = 0;
    this.player.touchInput.strafe = 0;
    this.stickKnob.style.transform = '';
    this.stickBase.style.left = '';
    this.stickBase.style.top = '';
    this.stickBase.classList.remove('active');
  }

  private release() {
    this.releaseStick();
    this.player.touchInput.jump = false;
    this.player.touchInput.sprint = false;
    this.player.touchInput.down = false;
    for (const b of this.root.querySelectorAll('.pressed')) b.classList.remove('pressed');
  }
}
