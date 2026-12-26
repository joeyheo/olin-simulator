/**
 * Player settings, saved to localStorage under one versioned key.
 * Read once at boot (before the first frame) and applied live on every change.
 */
export interface SettingsState {
  version: 1;
  /** 1–10, 5 = the original drag speed */
  lookSensitivity: number;
  invertY: boolean;
  showPrompts: boolean;
  /** Keep the key-hint bar on screen (otherwise it fades after the first minute) */
  keyHintsAlways: boolean;
  menuStyle: 'light' | 'navy';
  uiScale: 1 | 1.25 | 1.5;
  reduceMotion: boolean;
  /** 0–5, menu tick/chime volume (only heard when Sound is on) */
  uiVolume: number;
  /** 'ps2': the low-res, dithered, foggy early-2000s console look. 'standard': the original clean render. */
  graphics: 'ps2' | 'standard';
}

const KEY = 'olin-sim:settings:v2';

function defaults(): SettingsState {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  return {
    version: 1,
    lookSensitivity: 5,
    invertY: false,
    showPrompts: true,
    keyHintsAlways: false,
    menuStyle: 'light',
    uiScale: 1,
    reduceMotion: !!reduce,
    uiVolume: 3,
    graphics: 'standard',
  };
}

export class Settings {
  private current: SettingsState;
  private readonly listeners = new Set<(s: SettingsState) => void>();

  constructor() {
    this.current = defaults();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<SettingsState>;
        if (saved && saved.version === 1) this.current = { ...this.current, ...saved };
      }
    } catch {
      // Private mode or blocked storage: keep defaults silently
    }
  }

  get state(): Readonly<SettingsState> {
    return this.current;
  }

  set<K extends keyof SettingsState>(key: K, value: SettingsState[K]) {
    this.current = { ...this.current, [key]: value };
    this.commit();
  }

  /** Replace everything (used by undo). */
  replace(state: SettingsState) {
    this.current = { ...state };
    this.commit();
  }

  /** Back to defaults; returns the previous state so the caller can offer undo. */
  reset(): SettingsState {
    const prev = { ...this.current };
    this.current = defaults();
    this.commit();
    return prev;
  }

  subscribe(fn: (s: SettingsState) => void) {
    this.listeners.add(fn);
    fn(this.current);
  }

  private commit() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.current));
    } catch {
      /* storage unavailable: settings still apply for this session */
    }
    for (const fn of this.listeners) fn(this.current);
  }
}
