import OLIN_LOGO from '../assets/olin-logo.svg?raw';
import OLIN_LOGO_WHITE from '../assets/olin-logo-white.svg?raw';
import type { CampusData } from '../types';
import type { UiSoundKind } from '../gameplay/audio';
import type { Settings, SettingsState } from './settings';

/**
 * Pause menu, Settings and the "reset hopper progress" confirm.
 * Built with the olin-menu-ui skill (.claude/skills/olin-menu-ui):
 *  - Layout: centered stack + progress side panel (bottom sheet on phones in portrait),
 *    borrowed from Hollow Knight / Celeste / A Short Hike pause menus; settings as a top tab bar
 *    (Ghost of Tsushima, Forza Horizon 5); confirm states the consequence with numbers (Elden Ring, No Man's Sky).
 *  - Scheme: menu-over-scene-light (default) or c1-dark ("Navy"); both pass check_contrast.py.
 *  - Layers stack (pause → settings → confirm). The top layer owns input: game keys are blocked
 *    in the capture phase, held keys are released, the canvas and HUD are inert behind it.
 */
export interface PauseCallbacks {
  /** True when the player is exploring and no other overlay is open */
  canOpen: () => boolean;
  /** Called when the first layer opens / the last one closes */
  onOpenChange: (open: boolean) => void;
  onOpenGuide: () => void;
  /** Phones: the People panel, and the time, season and camera card, live in this menu */
  onOpenPeople?: () => void;
  onOpenWorld: () => void;
  onPhotoMode: () => void;
  onBackToTitle: () => void;
  onResetHoppers: () => void;
  getProgress: () => { landmarks: [number, number]; traditions: [number, number]; hoppers: [number, number] };
  getZone: () => string;
  isSoundOn: () => boolean;
  onToggleSound: () => boolean;
  /** Rewrites key mentions ("Press [V]") into what to tap on a phone; returns the text unchanged on a laptop. */
  say: (text: string) => string;
  /** `action` turns the toast into a button (so Undo works without a keyboard). */
  toast: (msg: string, action?: { label: string; run: () => void }) => void;
  ui: (kind: UiSoundKind, opts?: { pointerType?: string; step?: number }) => void;
}

type LayerId = 'pm-pause' | 'pm-settings' | 'pm-confirm';
interface Layer {
  el: HTMLElement;
  returnTo: HTMLElement | null;
  lastFocus: HTMLElement | null;
}

const ICON = {
  play: '<svg viewBox="0 0 16 16"><path d="M5 3l7 5-7 5z" fill="currentColor"/></svg>',
  guide: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="2 2"/></svg>',
  people: '<svg viewBox="0 0 16 16"><circle cx="8" cy="5" r="2.600" fill="currentColor"/><path d="M3 13.500c0-3 2.200-4.500 5-4.500s5 1.500 5 4.500z" fill="currentColor"/></svg>',
  sun: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="3" fill="currentColor"/><path d="M8 1v2.500M8 12.500V15M1 8h2.500M12.500 8H15" stroke="currentColor" stroke-width="1.800"/></svg>',
  photo: '<svg viewBox="0 0 16 16"><rect x="2" y="4" width="12" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  arrow: '<svg viewBox="0 0 16 16"><path d="M2 8h9M8 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  back: '<svg width="18" height="18" viewBox="0 0 16 16"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>',
  reset: '<svg width="22" height="22" viewBox="0 0 16 16"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2v3h-3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
};

export class PauseMenu {
  private readonly el: HTMLElement;
  private readonly stack: Layer[] = [];
  private ignorePops = 0;
  private undoState: SettingsState | null = null;
  private undoUntil = 0;
  private readonly tips: string[];

  constructor(
    private readonly root: HTMLElement,
    private readonly data: CampusData,
    private readonly settings: Settings,
    private readonly cb: PauseCallbacks
  ) {
    this.tips = [...data.landmarks.filter((l) => !l.campus).map((l) => l.funFact), ...data.traditions.map((t) => t.funFact)].filter(Boolean);
    this.el = document.createElement('div');
    this.el.className = 'pause-root';
    this.el.innerHTML = this.markup();
    root.appendChild(this.el);
    this.bind();
    settings.subscribe((s) => this.applySettings(s));
  }

  isOpen(): boolean {
    return this.stack.length > 0;
  }

  open() {
    if (this.isOpen() || !this.cb.canOpen()) return;
    this.renderProgress();
    this.cb.ui('select');
    this.push('pm-pause', document.activeElement as HTMLElement | null);
  }

  /** Settings straight from the title screen (no pause layer underneath). */
  openSettings(returnTo: HTMLElement | null = null) {
    if (this.isOpen()) return;
    this.cb.ui('select');
    this.push('pm-settings', returnTo ?? (document.activeElement as HTMLElement | null));
  }

  /** Dev-only: jump straight to a screen for screenshots (?menu=pause|settings|confirm&tab=data). */
  devOpen(which: 'pause' | 'settings' | 'confirm', tab?: string) {
    this.open();
    if (which === 'pause') return;
    this.push('pm-settings', null);
    const t = this.el.querySelector<HTMLElement>(`#pm-t-${which === 'confirm' ? 'data' : tab || 'gameplay'}`);
    if (t) this.selectTab(t);
    if (which === 'confirm') {
      const n = Math.max(1, this.cb.getProgress().hoppers[0]);
      this.el.querySelector('#pm-c-count')!.textContent = `${n} hopper${n === 1 ? '' : 's'}`;
      this.push('pm-confirm', null);
    }
  }

  // ------------------------------------------------------------------ markup
  private markup(): string {
    return `
      <div class="pm-layer hidden" id="pm-pause" role="dialog" aria-modal="true" aria-labelledby="pm-pause-title">
        <div class="pm-scrim" data-back></div>
        <svg class="pm-rings" viewBox="0 0 200 200" aria-hidden="true"><g>
          <circle cx="100" cy="100" r="70"/><circle class="r2" cx="118" cy="88" r="62"/>
          <circle class="r3" cx="86" cy="112" r="80"/><circle class="r4" cx="104" cy="96" r="92"/></g></svg>
        <div class="pm-pause">
          <div class="pm-title pm-in">
            <span class="olin-logo on-light" role="img" aria-label="Olin College of Engineering">${OLIN_LOGO}</span>
            <span class="olin-logo on-dark" role="img" aria-label="Olin College of Engineering">${OLIN_LOGO_WHITE}</span>
            <div class="pm-title-text"><h1 id="pm-pause-title">Paused</h1><span class="pm-where" id="pm-where"></span></div>
          </div>
          <div class="pm-card pm-menu-card pm-in">
            <nav class="pm-menu" aria-label="Pause menu">
              <button class="pm-item primary" data-act="resume" data-default>
                <span class="pm-ico" aria-hidden="true">${ICON.play}</span>Jump back in<span class="pm-kbd" aria-hidden="true">Esc</span></button>
              <button class="pm-item" data-act="guide">
                <span class="pm-ico" aria-hidden="true">${ICON.guide}</span>Campus Guide<span class="pm-kbd" aria-hidden="true">M</span></button>
              ${this.cb.onOpenPeople ? `<button class="pm-item pm-touch-only" data-act="people">
                <span class="pm-ico" aria-hidden="true">${ICON.people}</span>Play together</button>` : ''}
              <button class="pm-item pm-touch-only" data-act="world">
                <span class="pm-ico" aria-hidden="true">${ICON.sun}</span>Time, season and camera</button>
              <button class="pm-item" data-act="photo">
                <span class="pm-ico" aria-hidden="true">${ICON.photo}</span>Photo mode<span class="pm-kbd" aria-hidden="true">P</span></button>
              <button class="pm-item" data-act="settings">
                <span class="pm-ico" aria-hidden="true">${ICON.arrow}</span>Settings</button>
              <div class="pm-gap" role="presentation"></div>
              <button class="pm-item leave" data-act="title">Back to title screen</button>
            </nav>
          </div>
          <div class="pm-side">
            <section class="pm-card pm-progress pm-in" aria-labelledby="pm-prog-h">
              <h2 id="pm-prog-h">Your progress</h2>
              <div class="pm-stats" id="pm-stats"></div>
            </section>
            <section class="pm-card pm-tip pm-in" aria-labelledby="pm-tip-h">
              <h2 id="pm-tip-h">Did you know?</h2>
              <p id="pm-tip"></p>
            </section>
          </div>
        </div>
      </div>

      <div class="pm-layer hidden" id="pm-settings" role="dialog" aria-modal="true" aria-labelledby="pm-set-title">
        <div class="pm-scrim" data-back></div>
        <div class="pm-card pm-settings pm-in">
          <div class="pm-head">
            <button class="pm-back" data-back aria-label="Back to the pause menu">${ICON.back}Back</button>
            <h2 id="pm-set-title">Settings</h2>
          </div>
          <div class="pm-tabs" role="tablist" aria-label="Settings groups">
            ${(['Gameplay', 'Display', 'Audio', 'Accessibility', 'Data'] as const)
              .map(
                (t, i) =>
                  `<button class="pm-tab" role="tab" id="pm-t-${t.toLowerCase()}" aria-controls="pm-p-${t.toLowerCase()}" aria-selected="${i === 0}" ${i ? 'tabindex="-1"' : ''}>${t}</button>`
              )
              .join('')}
            <span class="pm-tabhint" aria-hidden="true">Q / E to switch</span>
          </div>
          <div class="pm-pane" role="tabpanel" id="pm-p-gameplay" aria-labelledby="pm-t-gameplay">
            <div class="pm-row"><div class="pm-lab"><b>Look sensitivity</b><span>How fast dragging turns the camera.</span></div>
              <input type="range" min="1" max="10" step="1" data-set="lookSensitivity" aria-label="Look sensitivity" /></div>
            <div class="pm-row"><div class="pm-lab"><b>Invert vertical look</b><span>Drag up to look down.</span></div>
              <button class="pm-switch" role="switch" data-set="invertY" aria-label="Invert vertical look"><span class="st"></span></button></div>
            <div class="pm-row pm-desktop-only"><div class="pm-lab"><b>Always show key hints</b><span>Otherwise the key list in the corner fades after your first minute.</span></div>
              <button class="pm-switch" role="switch" data-set="keyHintsAlways" aria-label="Always show key hints"><span class="st"></span></button></div>
            <div class="pm-row pm-desktop-only"><div class="pm-lab"><b>Show interact prompts</b><span>The “E Inspect…” hints near people and places. On touch they're always on, since they're how you interact.</span></div>
              <button class="pm-switch" role="switch" data-set="showPrompts" aria-label="Show interact prompts"><span class="st"></span></button></div>
          </div>
          <div class="pm-pane" role="tabpanel" id="pm-p-display" aria-labelledby="pm-t-display" hidden>
            <div class="pm-row"><div class="pm-lab"><b>Graphics style</b><span>PS2: low-res, dithered and hazy, like an early-2000s console cutscene (and lighter on phones). Standard: the clean original.</span></div>
              <div class="pm-seg" role="radiogroup" aria-label="Graphics style">
                <button role="radio" data-set="graphics" data-val="ps2">PS2</button>
                <button role="radio" data-set="graphics" data-val="standard">Standard</button></div></div>
            <div class="pm-row"><div class="pm-lab"><b>Menu style</b><span>Light or navy menus. Changes apply right away.</span></div>
              <div class="pm-seg" role="radiogroup" aria-label="Menu style">
                <button role="radio" data-set="menuStyle" data-val="light">Light</button>
                <button role="radio" data-set="menuStyle" data-val="navy">Navy</button></div></div>
            <div class="pm-row"><div class="pm-lab"><b>Menu size</b><span>Makes the pause menu and settings bigger.</span></div>
              <div class="pm-seg" role="radiogroup" aria-label="Menu size">
                <button role="radio" data-set="uiScale" data-val="1">100%</button>
                <button role="radio" data-set="uiScale" data-val="1.25">125%</button>
                <button role="radio" data-set="uiScale" data-val="1.5">150%</button></div></div>
          </div>
          <div class="pm-pane" role="tabpanel" id="pm-p-audio" aria-labelledby="pm-t-audio" hidden>
            <div class="pm-row"><div class="pm-lab"><b>Sound</b><span>Off by default. Turns on the breeze, footsteps, chimes and menu clicks.</span></div>
              <button class="pm-switch" role="switch" data-act="sound" aria-label="Sound"><span class="st"></span></button></div>
            <div class="pm-row"><div class="pm-lab"><b>Menu sounds</b><span>Little ticks and chimes when you move around menus.</span></div>
              <input type="range" min="0" max="5" step="1" data-set="uiVolume" aria-label="Menu sounds volume" /></div>
          </div>
          <div class="pm-pane" role="tabpanel" id="pm-p-accessibility" aria-labelledby="pm-t-accessibility" hidden>
            <div class="pm-row"><div class="pm-lab"><b>Reduce motion</b><span>Swaps slides and spins for quick fades. Starts from your system setting.</span></div>
              <button class="pm-switch" role="switch" data-set="reduceMotion" aria-label="Reduce motion"><span class="st"></span></button></div>
            <div class="pm-row"><div class="pm-lab"><b>Menu size</b><span>Same as under Display, here so it's easy to find.</span></div>
              <div class="pm-seg" role="radiogroup" aria-label="Menu size">
                <button role="radio" data-set="uiScale" data-val="1">100%</button>
                <button role="radio" data-set="uiScale" data-val="1.25">125%</button>
                <button role="radio" data-set="uiScale" data-val="1.5">150%</button></div></div>
          </div>
          <div class="pm-pane" role="tabpanel" id="pm-p-data" aria-labelledby="pm-t-data" hidden>
            <div class="pm-group-h">Progress</div>
            <div class="pm-row"><div class="pm-lab"><b>Reset hopper progress</b><span>Puts every hopper back where it was. Landmarks and traditions stay found.</span></div>
              <button class="pm-btn danger" data-act="ask-reset">↺ Reset hoppers…</button></div>
            <p class="pm-note">Progress isn't saved yet: reloading the page starts a fresh walk around campus.</p>
            <div class="pm-group-h">Settings</div>
            <div class="pm-row"><div class="pm-lab"><b>Reset all settings</b><span>Back to defaults. You can undo for a few seconds.</span></div>
              <button class="pm-btn outline" data-act="reset-settings">Reset settings</button></div>
          </div>
        </div>
      </div>

      <div class="pm-layer hidden" id="pm-confirm" role="alertdialog" aria-modal="true" aria-labelledby="pm-c-title" aria-describedby="pm-c-body">
        <div class="pm-scrim" data-back></div>
        <div class="pm-card pm-confirm pm-in">
          <div class="pm-badge" aria-hidden="true">${ICON.reset}</div>
          <h2 id="pm-c-title">Reset hopper progress?</h2>
          <div id="pm-c-body">
            <p>You'll lose the <strong id="pm-c-count"></strong> you've found. They'll hop back to their spots around campus.</p>
            <p>Landmarks and traditions stay found. This can't be undone.</p>
          </div>
          <div class="pm-actions">
            <button class="pm-btn outline" data-back data-default>Keep my hoppers</button>
            <button class="pm-btn danger-fill" data-act="do-reset">↺ Reset hoppers</button>
          </div>
        </div>
      </div>`;
  }

  // ------------------------------------------------------------------ layers
  private layer(id: LayerId): HTMLElement {
    return this.el.querySelector(`#${id}`)!;
  }

  private focusables(el: HTMLElement): HTMLElement[] {
    return [...el.querySelectorAll<HTMLElement>('button:not([disabled]), input, [tabindex]:not([tabindex="-1"])')].filter(
      (x) => !x.closest('[hidden]') && x.offsetParent !== null
    );
  }

  private push(id: LayerId, returnTo: HTMLElement | null) {
    const el = this.layer(id);
    const top = this.stack.at(-1);
    if (top) {
      top.lastFocus = document.activeElement as HTMLElement | null;
      top.el.inert = true;
    } else {
      this.cb.onOpenChange(true);
      document.body.classList.add('menu-open');
      this.setBackgroundInert(true);
    }
    this.stack.push({ el, returnTo, lastFocus: null });
    el.inert = false;
    el.classList.remove('hidden');
    history.pushState({ olinMenu: this.stack.length }, '');
    requestAnimationFrame(() => {
      const first = el.querySelector<HTMLElement>('[data-default]') ?? this.focusables(el)[0];
      first?.focus({ preventScroll: true });
    });
  }

  /** Close the top layer. fromHistory = triggered by the browser back gesture. */
  private back(fromHistory = false) {
    const top = this.stack.pop();
    if (!top) return;
    if (!fromHistory) {
      this.ignorePops++;
      history.back();
    }
    top.el.classList.add('hidden');
    this.cb.ui('back');
    const prev = this.stack.at(-1);
    if (prev) {
      prev.el.inert = false;
      (prev.lastFocus ?? this.focusables(prev.el)[0])?.focus({ preventScroll: true });
      if (prev.el.id === 'pm-pause') this.renderProgress();
    } else {
      document.body.classList.remove('menu-open');
      this.setBackgroundInert(false);
      if (top.returnTo?.closest('.splash-backdrop')) {
        // Opened from the title screen: go back to the button that opened it
        top.returnTo.focus({ preventScroll: true });
      } else {
        // Back in the game: don't leave focus on a button, or Space (jump) would click it
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
      this.cb.onOpenChange(false);
    }
  }

  private closeAll() {
    const n = this.stack.length;
    if (!n) return;
    // One history step back for every layer we pushed, consumed as a single popstate
    this.ignorePops++;
    history.go(-n);
    while (this.stack.length) this.back(true);
  }

  private setBackgroundInert(on: boolean) {
    for (const child of [...this.root.children, document.getElementById('canvas-root')]) {
      if (child && child !== this.el) (child as HTMLElement).inert = on;
    }
  }

  // ------------------------------------------------------------------ content
  private renderProgress() {
    const p = this.cb.getProgress();
    const rows: [keyof typeof p, string, string, string][] = [
      ['landmarks', 'Landmarks', 'var(--cat-landmark)', '●'],
      ['traditions', 'Traditions', 'var(--cat-tradition)', '■'],
      ['hoppers', 'Hoppers', 'var(--cat-hopper)', '★'],
    ];
    const C = 2 * Math.PI * 30;
    this.el.querySelector('#pm-stats')!.innerHTML = rows
      .map(([k, label, color, shape]) => {
        const [n, t] = p[k];
        const off = C * (1 - (t ? n / t : 0));
        return `<div class="pm-stat" aria-label="${n} of ${t} ${label.toLowerCase()}">
          <svg viewBox="0 0 76 76" aria-hidden="true"><circle class="track" cx="38" cy="38" r="30"/>
          <circle class="val" cx="38" cy="38" r="30" style="stroke:${color}" stroke-dasharray="${C}" stroke-dashoffset="${off}"/>
          <text x="38" y="44" text-anchor="middle">${n}/${t}</text></svg>
          <span aria-hidden="true">${shape} <b class="pm-n">${n}/${t}</b> <span class="pm-l">${label}</span></span></div>`;
      })
      .join('');
    this.el.querySelector('#pm-where')!.textContent = `You're at ${this.cb.getZone()}`;
    const tip = this.tips.length ? this.tips[Math.floor(Math.random() * this.tips.length)] : '';
    this.el.querySelector('#pm-tip')!.textContent = this.cb.say(tip);
    (this.el.querySelector('.pm-tip') as HTMLElement).hidden = !tip;
  }

  private applySettings(s: SettingsState) {
    this.el.classList.toggle('scheme-c1-dark', s.menuStyle === 'navy');
    this.el.classList.toggle('scheme-menu-over-scene-light', s.menuStyle !== 'navy');
    this.el.style.setProperty('--ui-user', String(s.uiScale));
    document.body.classList.toggle('reduce-motion', s.reduceMotion);
    for (const sw of this.el.querySelectorAll<HTMLElement>('.pm-switch[data-set]')) {
      const key = sw.dataset.set as keyof SettingsState;
      this.setSwitch(sw, Boolean(s[key]));
    }
    for (const r of this.el.querySelectorAll<HTMLInputElement>('input[type=range][data-set]')) {
      r.value = String(s[r.dataset.set as keyof SettingsState]);
      r.setAttribute('aria-valuetext', r.dataset.set === 'uiVolume' ? `${Math.round((Number(r.value) / 5) * 100)}%` : r.value);
    }
    for (const b of this.el.querySelectorAll<HTMLElement>('[role=radio][data-set]')) {
      const on = String(s[b.dataset.set as keyof SettingsState]) === b.dataset.val;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    this.setSwitch(this.el.querySelector('[data-act=sound]')!, this.cb.isSoundOn());
  }

  private setSwitch(sw: HTMLElement, on: boolean) {
    sw.setAttribute('aria-checked', String(on));
    sw.querySelector('.st')!.textContent = on ? 'On' : 'Off';
  }

  private selectTab(tab: HTMLElement) {
    const list = tab.closest('[role=tablist]')!;
    for (const t of list.querySelectorAll<HTMLElement>('[role=tab]')) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      (this.el.querySelector(`#${t.getAttribute('aria-controls')}`) as HTMLElement).hidden = !on;
    }
    this.cb.ui('tab');
  }

  // ------------------------------------------------------------------ events
  private bind() {
    // Capture phase on window: runs before the HUD's and the player's own key listeners
    window.addEventListener('keydown', (e) => this.onKey(e), true);
    window.addEventListener('popstate', () => {
      if (this.ignorePops > 0) {
        this.ignorePops--;
        return;
      }
      if (this.isOpen()) this.back(true);
    });

    this.el.addEventListener('pointerover', (e) => {
      const t = (e.target as HTMLElement).closest?.('.pm-item, .pm-tab, .pm-btn, .pm-switch, .pm-seg button, .pm-back');
      if (t) this.cb.ui('move', { pointerType: e.pointerType });
    });

    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('button, .pm-scrim');
      if (!t) return;
      if (t.hasAttribute('data-back')) return this.back();
      if (t.getAttribute('role') === 'tab') return this.selectTab(t);
      if (t.getAttribute('role') === 'radio' && t.dataset.set) {
        const key = t.dataset.set as 'menuStyle' | 'uiScale' | 'graphics';
        if (key === 'uiScale') this.settings.set('uiScale', Number(t.dataset.val) as SettingsState['uiScale']);
        else if (key === 'graphics') this.settings.set('graphics', t.dataset.val as SettingsState['graphics']);
        else this.settings.set('menuStyle', t.dataset.val as SettingsState['menuStyle']);
        this.cb.ui('toggleOn');
        return;
      }
      if (t.classList.contains('pm-switch') && t.dataset.set) {
        const key = t.dataset.set as 'invertY' | 'showPrompts' | 'reduceMotion' | 'keyHintsAlways';
        const on = !this.settings.state[key];
        this.settings.set(key, on);
        this.cb.ui(on ? 'toggleOn' : 'toggleOff');
        return;
      }
      this.act(t.dataset.act, t);
    });

    for (const r of this.el.querySelectorAll<HTMLInputElement>('input[type=range][data-set]')) {
      r.addEventListener('input', () => {
        const key = r.dataset.set as 'lookSensitivity' | 'uiVolume';
        this.settings.set(key, Number(r.value));
        const step = Math.round(((Number(r.value) - Number(r.min)) / (Number(r.max) - Number(r.min))) * 5);
        this.cb.ui('slider', { step });
      });
    }
  }

  private act(act: string | undefined, btn: HTMLElement) {
    switch (act) {
      case 'resume':
        this.closeAll();
        break;
      case 'settings':
        this.cb.ui('select');
        this.push('pm-settings', btn);
        break;
      case 'guide':
        this.cb.ui('select');
        this.closeAll();
        this.cb.onOpenGuide();
        break;
      case 'people':
        this.cb.ui('select');
        this.closeAll();
        this.cb.onOpenPeople?.();
        break;
      case 'world':
        this.cb.ui('select');
        this.closeAll();
        this.cb.onOpenWorld();
        break;
      case 'photo':
        this.cb.ui('select');
        this.closeAll();
        this.cb.onPhotoMode();
        break;
      case 'title':
        this.cb.ui('select');
        this.closeAll();
        this.cb.onBackToTitle();
        break;
      case 'sound': {
        const on = this.cb.onToggleSound();
        this.setSwitch(btn, on);
        this.cb.ui(on ? 'toggleOn' : 'toggleOff');
        break;
      }
      case 'ask-reset': {
        const [n] = this.cb.getProgress().hoppers;
        if (n === 0) {
          this.cb.ui('error');
          this.cb.toast("No hoppers to reset yet. Go find some first!");
          return;
        }
        this.el.querySelector('#pm-c-count')!.textContent = `${n} hopper${n === 1 ? '' : 's'}`;
        this.cb.ui('select');
        this.push('pm-confirm', btn);
        break;
      }
      case 'do-reset':
        this.cb.onResetHoppers();
        this.back();
        this.cb.ui('select');
        this.cb.toast('Hoppers reset. They’re back out on campus');
        break;
      case 'reset-settings':
        this.undoState = this.settings.reset();
        this.undoUntil = performance.now() + 6000;
        this.cb.ui('select');
        // The toast is the Undo button on every device; Z still works on a keyboard
        this.cb.toast('Settings reset', { label: 'Undo', run: () => this.undoReset() });
        break;
    }
  }

  /** Put back the settings from before "Reset settings" (within a few seconds). */
  private undoReset(): boolean {
    if (!this.undoState || performance.now() >= this.undoUntil) return false;
    this.settings.replace(this.undoState);
    this.undoState = null;
    this.cb.toast('Settings restored');
    this.cb.ui('select');
    return true;
  }

  private onKey(e: KeyboardEvent) {
    const top = this.stack.at(-1);
    if (!top) {
      // Esc pauses only when nothing else is open (the HUD's own Esc closes the guide, card or photo mode)
      if (e.code === 'Escape' && this.cb.canOpen()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.open();
      }
      return;
    }
    // An open menu owns input: no game keys reach the player or the HUD
    e.stopImmediatePropagation();
    if (e.code === 'KeyZ' && this.undoReset()) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      this.back();
      return;
    }
    const f = this.focusables(top.el);
    const active = document.activeElement as HTMLElement | null;
    const i = active ? f.indexOf(active) : -1;
    if (e.key === 'Tab') {
      e.preventDefault();
      f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
      this.cb.ui('move');
      return;
    }
    const menu = active?.closest('.pm-menu');
    if (menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const items = [...menu.querySelectorAll<HTMLElement>('.pm-item')];
      const k = items.indexOf(active!);
      items[(k + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      this.cb.ui('move');
      return;
    }
    const group = active?.closest('[role=tablist], [role=radiogroup]');
    if (group && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      const items = [...group.querySelectorAll<HTMLElement>('[role=tab], [role=radio]')];
      const k = items.indexOf(active!);
      const next = items[(k + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
      next.focus();
      next.click();
      return;
    }
    if (top.el.id === 'pm-settings' && ['KeyQ', 'KeyE', 'BracketLeft', 'BracketRight'].includes(e.code) && !(active instanceof HTMLInputElement)) {
      e.preventDefault();
      const tabs = [...top.el.querySelectorAll<HTMLElement>('[role=tab]')];
      const k = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
      const dir = e.code === 'KeyE' || e.code === 'BracketRight' ? 1 : -1;
      const next = tabs[(k + dir + tabs.length) % tabs.length];
      this.selectTab(next);
      next.focus();
    }
  }
}
