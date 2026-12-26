import { placeName } from '../data/interiors';
import { farText } from './mapView';
import type { UiSoundKind } from '../gameplay/audio';
import type { Multiplayer, Person } from '../multiplayer/multiplayer';
import { MAX_CHAT_LENGTH, MAX_NAME_LENGTH, PHRASES } from '../multiplayer/protocol';
import { bindSheetDrag, isTextEntry, personPin, type CampusHUD, type HudOverlay, type MapPerson } from './hud';

/**
 * Everything on screen for multiplayer (the logic lives in src/multiplayer):
 *
 *  - the dock under the location card: one pill that says whether you are online and how many
 *    people are here, and a Say pill once you are;
 *  - the People panel: a side panel on a laptop, a bottom sheet on a phone, in the Campus
 *    Guide's place (one of the two is open at a time). Name, outfit, room and who is here;
 *  - the say bar: gestures and preset lines for any room, and a text box in private rooms;
 *  - the feed: the last few things people said, for when the speaker is out of view, and who
 *    came or went.
 *
 * Built with the olin-menu-ui skill: HUD pieces on the hud-light glass with navy controls, the
 * panel as a c1-light sheet over the guide's scrim. The quick lines borrow the idea of Apex
 * Legends' ping wheel (talk without typing) but as a row of chips, which a thumb hits more
 * easily than a wheel; the pinned full-width button at the foot of the sheet is from Roblox's
 * app shell; the six-character room code is how Among Us shares a lobby.
 */
export interface PeopleCallbacks {
  /** Past the title screen: T opens the say bar only then. */
  isPlaying(): boolean;
  toast(msg: string): void;
  ui(kind: UiSoundKind, opts?: { pointerType?: string }): void;
}

const ICON = {
  // Two people, drawn from circles and arcs; the heads fill in once you are online
  together:
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle class="head" cx="8.5" cy="8" r="3.3"/><path d="M2.6 19.2c0-3.4 2.6-5.6 5.9-5.6s5.9 2.2 5.9 5.6"/><circle class="head" cx="17" cy="9.2" r="2.6"/><path d="M17.2 14.3c2.6 0 4.5 1.8 4.5 4.4"/></svg>',
  // Loading: a dotted ring that turns
  ring: '<svg class="spin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-dasharray="2.2 4.4" stroke-linecap="round"/></svg>',
};

const MODE_LABEL = { walk: 'On foot', scooter: 'On a scooter', baja: 'In the Baja', jetpack: 'Flying', web: 'Swinging' } as const;
const GESTURES = [
  ['wave', 'Wave'],
  ['cheer', 'Cheer'],
  ['point', 'Point'],
] as const;

interface Row {
  el: HTMLElement;
  name: HTMLElement;
  sub: HTMLElement;
  go: HTMLButtonElement;
  hide: HTMLButtonElement;
}

export class PeopleUI implements HudOverlay {
  private readonly touch: boolean;
  private readonly dock: HTMLElement;
  private readonly pill: HTMLButtonElement;
  private readonly sayPill: HTMLButtonElement;
  private readonly sayBar: HTMLElement;
  private readonly sayForm: HTMLFormElement;
  private readonly sayInput: HTMLInputElement;
  private readonly feed: HTMLElement;
  private readonly backdrop: HTMLElement;
  private readonly rows = new Map<string, Row>();
  private refreshTimer = 0;
  private readonly el: Record<
    'body' | 'state' | 'detail' | 'you' | 'outfitNote' | 'room' | 'roomTitle' | 'roomNote' | 'invite' | 'link' | 'roomSwitch' | 'here' | 'list' | 'go' | 'leave' | 'note' | 'tags' | 'name' | 'film',
    HTMLElement
  >;

  constructor(
    private readonly root: HTMLElement,
    private readonly hud: CampusHUD,
    private readonly mp: Multiplayer,
    private readonly cb: PeopleCallbacks
  ) {
    this.touch = hud.isTouch;

    // ---- the dock, the say bar and the feed: under the location card
    this.dock = document.createElement('div');
    this.dock.className = 'people-dock';
    this.dock.innerHTML = `
      <div class="people-pills">
        <button class="icon-btn people-pill" id="people-pill" aria-haspopup="dialog">
          <span class="people-ico" aria-hidden="true"></span><span class="people-pill-label"></span>
        </button>
        <button class="icon-btn say-pill" id="say-pill" aria-expanded="false" aria-controls="say-bar" hidden>
          <kbd aria-hidden="true">T</kbd><span>Say</span>
        </button>
      </div>
      <div class="say-bar hidden" id="say-bar" role="group" aria-label="Say something">
        <div class="say-row" role="group" aria-label="Gestures">
          <span class="say-label">Gesture</span>
          ${GESTURES.map(([id, label]) => `<button class="say-chip" data-emote="${id}">${label}</button>`).join('')}
        </div>
        <div class="say-row" role="group" aria-label="Quick lines">
          <span class="say-label">Say</span>
          ${PHRASES.map((p, i) => `<button class="say-chip" data-phrase="${i}">${p}</button>`).join('')}
        </div>
        <form class="say-form" hidden>
          <input class="say-input" type="text" maxlength="${MAX_CHAT_LENGTH}" autocomplete="off" enterkeyhint="send" placeholder="Type to your room…" aria-label="Message to your room" />
          <button class="say-send" type="submit">Send</button>
        </form>
      </div>
      <div class="chat-feed" role="log" aria-live="polite" aria-label="What people said"></div>`;
    root.querySelector('.top-left-hud')!.appendChild(this.dock);
    this.pill = this.dock.querySelector('#people-pill')!;
    this.sayPill = this.dock.querySelector('#say-pill')!;
    this.sayBar = this.dock.querySelector('#say-bar')!;
    this.sayForm = this.dock.querySelector('.say-form')!;
    this.sayInput = this.dock.querySelector('.say-input')!;
    this.feed = this.dock.querySelector('.chat-feed')!;

    // ---- the People panel: the Campus Guide's chrome (side panel / bottom sheet), its own content
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'drawer-backdrop people-backdrop hidden';
    this.backdrop.innerHTML = `
      <div class="drawer-panel people-panel" role="dialog" aria-labelledby="people-title">
        <div class="drawer-grip" aria-hidden="true"></div>
        <div class="drawer-head">
          <h2 id="people-title">Play together</h2>
          <button class="drawer-close" id="people-close" aria-label="Close"><span aria-hidden="true">✕</span><span class="drawer-close-label"> Close</span></button>
        </div>
        <div class="people-body">
          <div class="people-status" role="status">
            <b id="pp-state"></b>
            <span id="pp-detail"></span>
          </div>

          <section class="people-you" id="pp-you" aria-labelledby="pp-you-h">
            <h3 class="people-head" id="pp-you-h">You</h3>
            <label class="people-field">
              <span>Your name</span>
              <input id="pp-name" type="text" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" />
            </label>
            <div class="people-row">
              <div class="people-lab"><b>Your outfit</b><span id="pp-outfit-note"></span></div>
              <div class="people-actions">
                <button class="people-btn" id="pp-shuffle">Shuffle</button>
                <button class="people-btn quiet" id="pp-film">Film student</button>
              </div>
            </div>
            <div class="people-row">
              <div class="people-lab"><b>Name tags</b><span>Names over other players' heads.</span></div>
              <button class="people-switch" role="switch" id="pp-tags" aria-label="Name tags"><span class="st"></span></button>
            </div>
          </section>

          <section class="people-room" id="pp-room" aria-labelledby="pp-room-title">
            <div class="people-lab"><b id="pp-room-title"></b><span id="pp-room-note"></span></div>
            <div class="people-invite" id="pp-invite">
              <input class="people-link" id="pp-link" type="text" readonly aria-label="Invite link" />
              <button class="people-btn" id="pp-copy">Copy link</button>
            </div>
            <button class="people-btn" id="pp-room-switch"></button>
          </section>

          <section class="people-here" id="pp-here" aria-labelledby="pp-list-head">
            <h3 class="people-head" id="pp-list-head">Here now</h3>
            <div class="people-list" id="pp-list"></div>
          </section>
        </div>
        <div class="people-foot">
          <button class="people-primary" id="pp-go"></button>
          <button class="people-btn" id="pp-leave">Go offline</button>
          <p class="people-note" id="pp-note">Other players see your name, your outfit and where you are on campus.</p>
        </div>
      </div>`;
    root.appendChild(this.backdrop);
    const q = <T extends HTMLElement>(sel: string) => this.backdrop.querySelector<T>(sel)!;
    this.el = {
      body: q('.people-body'),
      state: q('#pp-state'),
      detail: q('#pp-detail'),
      you: q('#pp-you'),
      outfitNote: q('#pp-outfit-note'),
      room: q('#pp-room'),
      roomTitle: q('#pp-room-title'),
      roomNote: q('#pp-room-note'),
      invite: q('#pp-invite'),
      link: q('#pp-link'),
      roomSwitch: q('#pp-room-switch'),
      here: q('#pp-here'),
      list: q('#pp-list'),
      go: q('#pp-go'),
      leave: q('#pp-leave'),
      note: q('#pp-note'),
      tags: q('#pp-tags'),
      name: q('#pp-name'),
      film: q('#pp-film'),
    };

    this.bind();
    hud.addOverlay(this);
    hud.setPeople(() => this.mapPeople());
    mp.onChange = () => this.render();
    mp.onSay = (who, text, mine) => this.addLine(mine ? 'You' : who, text);
    mp.onNotice = (text) => this.addLine(null, text);
    // The card above the dock can grow (a long place name, a quest's tracker): keep the measure current
    new ResizeObserver(() => this.syncDock()).observe(root.querySelector('.top-left-hud')!);
    this.render();
  }

  // ---------------------------------------------------------------- the panel

  isOpen(): boolean {
    return !this.backdrop.classList.contains('hidden');
  }

  open() {
    if (this.isOpen()) return;
    this.hud.closeGuide();
    this.closeSay();
    this.backdrop.classList.remove('hidden');
    this.render();
    // Distances change as people walk: keep the list fresh while it is on screen
    this.refreshTimer = window.setInterval(() => this.renderList(), 1000);
    this.cb.ui('select');
  }

  close() {
    if (!this.isOpen()) return;
    window.clearInterval(this.refreshTimer);
    // A name still being typed is kept
    this.commitName();
    // Back in the game: nothing in the panel keeps focus, or Space (jump) would press it
    if (this.backdrop.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.backdrop.classList.add('hidden');
    this.cb.ui('back');
  }

  /** True while the gestures-and-lines bar is open (Esc closes it before it pauses the game). */
  isSayOpen(): boolean {
    return !this.sayBar.classList.contains('hidden');
  }

  private bind() {
    this.pill.addEventListener('click', () => (this.isOpen() ? this.close() : this.open()));
    this.backdrop.querySelector('#people-close')!.addEventListener('click', () => this.close());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    if (this.touch) {
      const panel = this.backdrop.querySelector<HTMLElement>('.drawer-panel')!;
      bindSheetDrag(panel, [this.backdrop.querySelector<HTMLElement>('.drawer-grip')!, this.backdrop.querySelector<HTMLElement>('.drawer-head')!], () => this.close());
    }

    this.el.go.addEventListener('click', () => {
      this.commitName();
      this.cb.ui('select');
      this.mp.goOnline();
    });
    this.el.leave.addEventListener('click', () => {
      this.cb.ui('back');
      this.mp.goOffline();
    });

    // Name: saved when the field is left or Enter is pressed. Keys typed here never reach the game.
    const name = this.el.name as HTMLInputElement;
    name.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Escape') name.blur();
    });
    name.addEventListener('change', () => this.commitName());
    name.addEventListener('blur', () => this.commitName());

    this.backdrop.querySelector('#pp-shuffle')!.addEventListener('click', () => {
      this.cb.ui('select');
      this.mp.shuffleOutfit();
    });
    this.el.film.addEventListener('click', () => {
      this.cb.ui('select');
      this.mp.useFilmOutfit();
    });
    this.el.tags.addEventListener('click', () => {
      const on = !this.mp.nameTags;
      this.mp.setNameTags(on);
      this.cb.ui(on ? 'toggleOn' : 'toggleOff');
    });

    this.backdrop.querySelector('#pp-copy')!.addEventListener('click', () => void this.copyInvite());
    this.el.link.addEventListener('keydown', (e) => e.stopPropagation());
    this.el.link.addEventListener('focus', () => (this.el.link as HTMLInputElement).select());
    this.el.roomSwitch.addEventListener('click', () => {
      this.cb.ui('select');
      if (this.mp.invite) this.mp.joinPublic();
      else this.mp.startPrivateRoom();
    });

    // ---- say bar
    this.sayPill.addEventListener('click', () => this.toggleSay());
    this.sayBar.addEventListener('click', (e) => {
      const chip = (e.target as HTMLElement).closest<HTMLElement>('.say-chip');
      if (!chip) return;
      if (chip.dataset.emote) {
        if (!this.mp.emote(chip.dataset.emote as 'wave' | 'cheer' | 'point')) {
          this.cb.ui('error');
          this.cb.toast('Gestures are for when you are on foot. Hop off first.');
          return;
        }
      } else {
        this.mp.sayPhrase(Number(chip.dataset.phrase));
      }
      this.cb.ui('select');
      this.closeSay();
    });
    // A focused chip takes Space and Enter for itself: the player does not jump, dialogue does not advance
    this.sayBar.addEventListener('keydown', (e) => {
      if (e.target === this.sayInput) {
        e.stopPropagation();
        if (e.key === 'Escape') this.closeSay(true);
      } else if (e.code === 'Space' || e.code === 'Enter') {
        e.stopPropagation();
      }
    });
    this.sayForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.mp.sayText(this.sayInput.value)) {
        this.cb.ui('select');
        this.sayInput.value = '';
        this.closeSay();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (isTextEntry(e.target)) return;
      if (e.code === 'Escape' && this.isSayOpen()) {
        this.closeSay(true);
      } else if (e.code === 'KeyT' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && this.canSay()) {
        // Swallow the key: with the text box focused it would otherwise type a "t"
        e.preventDefault();
        this.toggleSay();
      }
    });
  }

  private commitName() {
    const input = this.el.name as HTMLInputElement;
    if (input.value.trim()) this.mp.setName(input.value);
    if (document.activeElement !== input) input.value = this.mp.name;
  }

  private async copyInvite() {
    const link = this.mp.inviteLink();
    try {
      await navigator.clipboard.writeText(link);
      this.cb.ui('select');
      this.cb.toast('Invite link copied. Send it to whoever you want in the room.');
    } catch {
      // No clipboard access (an older browser, or permission refused): select it so it can be copied by hand
      const field = this.el.link as HTMLInputElement;
      field.focus();
      field.select();
      this.cb.toast(this.touch ? 'Hold the link to copy it.' : 'Press Ctrl+C (or Cmd+C) to copy the link.');
    }
  }

  // ---------------------------------------------------------------- say bar and feed

  private canSay(): boolean {
    return this.mp.status === 'online' && this.cb.isPlaying() && !this.hud.hasOpenOverlay();
  }

  private toggleSay() {
    if (this.isSayOpen()) this.closeSay(true);
    else this.openSay();
  }

  /** Open the gestures-and-lines bar (only while online). */
  openSay() {
    if (this.isSayOpen() || this.mp.status !== 'online') return;
    this.sayForm.hidden = !this.mp.chatAllowed;
    this.sayBar.classList.remove('hidden');
    this.sayPill.setAttribute('aria-expanded', 'true');
    this.sayPill.classList.add('active');
    this.syncDock();
    this.cb.ui('select');
    // In a private room the text box is ready to type into (not on phones: that would throw the keyboard up)
    if (this.mp.chatAllowed && !this.touch) this.sayInput.focus({ preventScroll: true });
  }

  /** Close the bar. `discard` drops a half-typed line (the player backed out); otherwise it waits for next time. */
  private closeSay(discard = false) {
    if (!this.isSayOpen()) return;
    if (discard) this.sayInput.value = '';
    if (this.sayBar.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.sayBar.classList.add('hidden');
    this.sayPill.setAttribute('aria-expanded', 'false');
    this.sayPill.classList.remove('active');
    this.syncDock();
  }

  /**
   * One line in the feed: gone after a few seconds, never more than four. With a speaker it is
   * something they said; without one it is a note (who came, who went).
   */
  private addLine(who: string | null, text: string) {
    const line = document.createElement('div');
    line.className = who === null ? 'chat-line note' : 'chat-line';
    if (who !== null) {
      const b = document.createElement('b');
      b.textContent = who;
      line.append(b, ` ${text}`);
    } else {
      line.textContent = text;
    }
    this.feed.appendChild(line);
    while (this.feed.children.length > 4) this.feed.firstElementChild!.remove();
    this.syncDock();
    window.setTimeout(() => line.classList.add('out'), 8000);
    window.setTimeout(() => {
      line.remove();
      this.syncDock();
    }, 8500);
  }

  /**
   * Tell the stylesheet where the dock is while the say bar is open or the feed has lines: the
   * top of the pills and how far down the bar (or else the feed) reaches. On a phone that is
   * where toasts land, so they step around it instead of covering it (see style.css).
   */
  private syncDock() {
    const say = this.isSayOpen();
    const busy = say || this.feed.childElementCount > 0;
    this.root.classList.toggle('dock-busy', busy);
    if (!busy) return;
    this.root.style.setProperty('--dock-top', `${Math.round(this.pill.getBoundingClientRect().top)}px`);
    this.root.style.setProperty('--dock-bottom', `${Math.round((say ? this.sayBar : this.feed).getBoundingClientRect().bottom)}px`);
  }

  // ---------------------------------------------------------------- drawing

  private mapPeople(): MapPerson[] {
    return this.mp
      .people()
      .filter((p) => !p.hidden)
      .map((p) => this.asMapPerson(p));
  }

  private asMapPerson(p: Person): MapPerson {
    return { id: p.id, name: p.name, x: p.x, z: p.z, yaw: p.yaw, indoors: p.indoors, here: p.here, sub: p.place ? placeName(p.place) : MODE_LABEL[p.mode] };
  }

  private render() {
    const mp = this.mp;
    const status = mp.status;
    const online = status === 'online';
    const busy = status === 'connecting' || status === 'reconnecting';
    const others = mp.others;
    const privateRoom = mp.invite !== null;

    // ---- dock
    const label = online
      ? others === 0
        ? 'Online · just you'
        : `Online · ${others + 1} here`
      : status === 'reconnecting'
        ? 'Reconnecting…'
        : busy
          ? 'Going online…'
          : mp.idle
            ? 'Away'
            : privateRoom
              ? 'Join your room'
              : 'Play together';
    this.pill.querySelector('.people-pill-label')!.textContent = label;
    this.pill.querySelector('.people-ico')!.innerHTML = busy ? ICON.ring : ICON.together;
    this.pill.classList.toggle('online', online);
    this.pill.classList.toggle('busy', busy);
    this.pill.setAttribute('aria-label', `${label}. Open the People panel.`);
    this.sayPill.hidden = !online;
    if (!online) this.closeSay();
    else this.sayForm.hidden = !mp.chatAllowed;

    // ---- panel
    const fail = mp.failure;
    let state: string;
    let detail: string;
    if (online) {
      state = privateRoom ? 'Online in a private room' : 'Online in the public campus';
      detail = others === 0 ? 'Just you so far.' : `${others + 1} of ${mp.maxPlayers} people here.`;
    } else if (busy) {
      state = status === 'reconnecting' ? 'Reconnecting…' : 'Going online…';
      detail = 'One moment.';
    } else if (fail) {
      state = "Couldn't get online";
      detail =
        fail === 'full'
          ? privateRoom
            ? 'That room is full.'
            : 'Every room is full right now. Try again in a bit.'
          : fail === 'version'
            ? 'This page is out of date. Reload it, then try again.'
            : "The multiplayer server didn't answer. You can keep exploring solo.";
    } else if (mp.idle) {
      state = 'Away';
      detail = "You were away for a while, so you went offline. You'll be back as soon as you move.";
    } else if (privateRoom) {
      state = 'A private room';
      detail = 'For you and whoever else has the link. Go online to step into it.';
    } else {
      state = "You're exploring solo";
      detail = 'Go online to see who else is walking campus.';
    }
    this.el.state.textContent = state;
    this.el.detail.textContent = detail;

    const name = this.el.name as HTMLInputElement;
    if (document.activeElement !== name) name.value = mp.name;
    this.el.outfitNote.textContent = mp.hasOwnOutfit ? 'What other players see you wearing.' : "The student from the campus film. Shuffle for a look of your own.";
    this.el.film.hidden = !mp.hasOwnOutfit;
    this.el.tags.setAttribute('aria-checked', String(mp.nameTags));
    this.el.tags.querySelector('.st')!.textContent = mp.nameTags ? 'On' : 'Off';

    // Room: the invite link in a private room; the way into one from the public campus
    this.el.roomTitle.textContent = privateRoom ? 'Private room' : 'Just friends?';
    this.el.roomNote.textContent = privateRoom
      ? `Anyone with this link can join, up to ${mp.maxPlayers} of you, and you can type to each other.`
      : 'Start a private room and send the link to whoever you want in it.';
    (this.el.link as HTMLInputElement).value = privateRoom ? mp.inviteLink() : '';
    this.el.invite.hidden = !privateRoom;
    this.el.roomSwitch.textContent = privateRoom ? 'Back to the public campus' : 'Start a private room';
    this.el.roomSwitch.classList.toggle('quiet', privateRoom);

    // Offline, your name comes first (it is what you set before going in). Online and alone, the
    // invite link does; once there is company, the list of who is here
    const order = !online ? [this.el.you, this.el.room, this.el.here] : others > 0 ? [this.el.here, this.el.room, this.el.you] : [this.el.room, this.el.here, this.el.you];
    if (order.some((el, i) => this.el.body.children[i + 1] !== el)) this.el.body.append(...order);

    // Foot: the one main action while offline; a quiet way out while online
    const go = this.el.go as HTMLButtonElement;
    go.hidden = online;
    go.disabled = busy;
    go.textContent = busy ? 'Going online…' : fail ? 'Try again' : privateRoom ? 'Join the room' : 'Go online';
    this.el.leave.hidden = !online;
    this.el.note.hidden = online;

    this.renderList();
  }

  /** The list of who is here: rows are kept and updated in place, so nothing jumps under a finger. */
  private renderList() {
    const online = this.mp.status === 'online';
    const people = online ? this.mp.people() : [];
    this.el.here.hidden = !online;
    if (!online) {
      for (const row of this.rows.values()) row.el.remove();
      this.rows.clear();
      return;
    }
    const me = this.hud.playerSpot();
    const here = new Set(people.map((p) => p.id));
    for (const [id, row] of this.rows) {
      if (!here.has(id)) {
        row.el.remove();
        this.rows.delete(id);
      }
    }
    for (const p of people) {
      const row = this.rows.get(p.id) ?? this.addRow(p.id);
      const dist = farText(Math.hypot(p.x - me.x, p.z - me.z));
      row.name.textContent = p.name;
      row.sub.textContent = p.hidden
        ? 'Hidden on your screen'
        : p.place
          ? `${placeName(p.place)}${p.away ? ' · away' : ''}`
          : `${MODE_LABEL[p.mode]} · ${dist} away${p.away ? ' · away' : ''}`;
      row.el.classList.toggle('is-hidden', p.hidden);
      // No fast travel into a building or a moving van: the row says where they are instead
      row.go.disabled = p.place !== '' || p.hidden;
      row.go.title = p.place ? placeName(p.place) : '';
      row.hide.textContent = p.hidden ? 'Show' : 'Hide';
      row.hide.setAttribute('aria-pressed', String(p.hidden));
      row.hide.setAttribute('aria-label', `${p.hidden ? 'Show' : 'Hide'} ${p.name}`);
      row.go.setAttribute('aria-label', `Go to ${p.name}`);
    }
    let empty = this.el.list.querySelector<HTMLElement>('.people-empty');
    if (!people.length) {
      if (!empty) {
        empty = document.createElement('p');
        empty.className = 'people-empty';
        this.el.list.appendChild(empty);
      }
      empty.textContent = this.mp.invite ? 'Nobody else is here yet. Send someone the invite link.' : 'Nobody else is here yet. Stick around, or start a private room and invite a friend.';
    } else {
      empty?.remove();
    }
  }

  private addRow(id: string): Row {
    const el = document.createElement('div');
    el.className = 'lm-item people-item';
    el.innerHTML = `
      <button class="lm-main" title="Show on the map">
        <span class="shape shape-player" aria-hidden="true"></span>
        <span class="lm-text"><span class="lm-name"></span><span class="lm-sub"></span></span>
      </button>
      <button class="tp-btn people-go">Go →</button>
      <button class="tp-btn people-hide" aria-pressed="false">Hide</button>`;
    const row: Row = {
      el,
      name: el.querySelector('.lm-name')!,
      sub: el.querySelector('.lm-sub')!,
      go: el.querySelector('.people-go')!,
      hide: el.querySelector('.people-hide')!,
    };
    const person = () => this.mp.people().find((p) => p.id === id);
    el.querySelector('.lm-main')!.addEventListener('click', () => {
      const p = person();
      if (p && !p.indoors && !p.hidden) this.hud.showOnMap(personPin(this.asMapPerson(p)));
    });
    row.go.addEventListener('click', () => {
      const p = person();
      if (!p) return;
      const pin = personPin(this.asMapPerson(p));
      if (this.hud.travel({ x: pin.x, z: pin.z, label: pin.label, sub: pin.sub, pin })) this.close();
    });
    row.hide.addEventListener('click', () => {
      const p = person();
      if (!p) return;
      this.mp.setHidden(id, !p.hidden);
      this.cb.ui(p.hidden ? 'toggleOn' : 'toggleOff');
    });
    this.el.list.appendChild(el);
    this.rows.set(id, row);
    return row;
  }
}
