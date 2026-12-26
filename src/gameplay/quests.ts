import * as THREE from 'three';
import type { DynamicObstacle, SeasonPreset, TimePreset, Vec2, VehicleMode } from '../types';
import type { CampusGeo } from '../scene/geo';
import { mulberry32 } from '../scene/geo';
import { Kit } from '../scene/lowpoly';
import { createSignTexture } from '../scene/textures';
import type { CampusHUD, QuestListItem } from '../ui/hud';
import type { PlayerController } from './player';
import type { CampusLife, CampusNPC } from './npcsAndProps';
import type { SoundEngine } from './audio';
import { beachLook, buildCharacter, poseCheer, poseIdle, poseThrow, poseWalk, poseWave, type CharacterLook, type CharacterRig } from './characters';

/**
 * Quests: short missions that play out a real Olin tradition, staged like an early-2000s
 * open-world game. Walk into a pink ring, hear the brief in yellow subtitles, then chase the
 * yellow markers against the clock. Every fact a quest states comes from the traditions already
 * in campusData.json; the errands themselves are made up.
 *
 * A quest is a list of steps. The step kinds are the whole vocabulary:
 *   collect  pick up every item at a set of spots, in any order
 *   goto     reach a spot (optionally dropping what you carry there)
 *   race     ride through labelled gates in order
 *   hit      land snowballs on running targets
 *   tag      get close to a number of the Oliners walking campus
 */

type IconKind = 'card' | 'crate' | 'bag' | 'speaker' | 'pizza' | 'part' | 'project' | 'lumber' | 'flyer';

type Step =
  | { kind: 'collect'; text: string; noun: string; icon: IconKind; spots: Vec2[]; carry?: boolean }
  | { kind: 'goto'; text: string; at: Vec2; radius?: number; drop?: boolean; leave?: IconKind }
  | { kind: 'race'; text: string; gates: { at: Vec2; label: string }[] }
  | { kind: 'hit'; text: string; noun: string; count: number; center: Vec2; radius: number; runners: number }
  | { kind: 'tag'; text: string; noun: string; count: number; icon: IconKind };

interface QuestDef {
  id: string;
  title: string;
  /** id of the tradition in campusData.json that this quest plays out */
  tradition: string;
  traditionName: string;
  blurb: string;
  giver: { name: string; look: CharacterLook };
  /** The start ring, where the giver stands, and where the Campus Guide drops you. */
  ring: Vec2;
  giverAt: Vec2;
  spawn: Vec2;
  /** The brief, one yellow subtitle per line. */
  intro: string[];
  /** The real tradition, in a sentence, shown when the quest is passed. */
  fact: string;
  /** Seconds for the whole quest. */
  timeLimit?: number;
  /** Finish within [gold, silver] seconds for those medals; anything slower is bronze. */
  medals?: [number, number];
  setup?: { time?: TimePreset; season?: SeasonPreset; vehicle?: VehicleMode };
  steps: Step[];
  /** Handled outside this system: the Shop tour, which happens indoors. */
  external?: 'shop';
}

/** What the quest system needs from the rest of the game. */
export interface QuestHost {
  geo: CampusGeo;
  hud: CampusHUD;
  player: PlayerController;
  sound: SoundEngine;
  life: CampusLife;
  getTime(): TimePreset;
  setTime(t: TimePreset): void;
  getSeason(): SeasonPreset;
  setSeason(s: SeasonPreset): void;
  /** Count the tradition behind a quest as found. */
  learnTradition(id: string): void;
  /** Phones: show a quest action button (Throw) beside Jump, or hide it with null. */
  setAction(label: string | null, run?: () => void): void;
  /** Step into the Shop; `tour` starts the guided tour. */
  enterShop(tour: boolean): void;
}

const PINK = '#ff3d9a';
const YELLOW = '#ffd400';

const look = (l: Partial<CharacterLook>): CharacterLook => ({
  skin: '#eabf9c',
  hair: '#3a2a22',
  hairStyle: 'short',
  top: '#5f7399',
  topStyle: 'hoodie',
  bottom: '#6f86a8',
  bottomStyle: 'pants',
  shoes: '#e6dfd0',
  pack: null,
  bottle: null,
  face: 1,
  ...l,
});

/** Marcus, the Shop Assistant who gives the tour (the same person outside the door and inside). */
export const SHOP_GUIDE_LOOK: CharacterLook = look({ top: '#4f8d9a', topStyle: 'tee', hair: '#2e241f', hairStyle: 'short', skin: '#b9825c', face: 2 });

function buildQuests(geo: CampusGeo): QuestDef[] {
  const [ox, oz] = geo.data.ovalCenter;
  const ring = geo.data.ovalRing;
  // Fifteen word cards: ten just inside the paving ring, five out on the lawn
  const cards: Vec2[] = [];
  for (let i = 0; i < 10; i++) {
    const p = ring[Math.floor((i * ring.length) / 10) % ring.length];
    const dx = ox - p[0];
    const dz = oz - p[1];
    const d = Math.hypot(dx, dz) || 1;
    cards.push([p[0] + (dx / d) * 5, p[1] + (dz / d) * 5]);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.35;
    cards.push([ox + Math.cos(a) * 12, oz + Math.sin(a) * 9.5]);
  }

  return [
    {
      id: 'fifteen_words',
      title: 'Fifteen Words',
      tradition: 'tent_on_the_o',
      traditionName: 'Commencement & the 15 Words',
      blurb: 'The wind took the graduates\' statements. Get all fifteen back before the ceremony.',
      giver: { name: 'Noah', look: look({ top: '#474f5e', topStyle: 'jacket', hair: '#2e241f', hairStyle: 'curly', skin: '#93633f', face: 0 }) },
      ring: [-16.5, -32.0],
      giverAt: [-14.0, -35.4],
      spawn: [-13.5, -30.0],
      intro: [
        'Commencement starts in a minute and the wind just took the fifteen-word statements.',
        'Every graduate writes one. Fifteen words, read out loud as they cross the stage.',
        'They are all over the O. Grab all fifteen and get them to the tent!',
      ],
      fact: 'At every Olin Commencement since the first in May 2006, each graduate writes a 15-word statement, read aloud as they cross the stage.',
      timeLimit: 80,
      medals: [45, 60],
      steps: [
        { kind: 'collect', text: 'Grab the [[fifteen-word statements]] scattered on the O', noun: 'Words', icon: 'card', spots: cards, carry: true },
        { kind: 'goto', text: 'Get them to the [[tent]] on the O', at: [-20.4, -34.4], drop: true },
      ],
    },
    {
      id: 'sibb_run',
      title: 'SIBB Supply Run',
      tradition: 'sibb',
      traditionName: 'SIBB Barbecue',
      blurb: 'The grill is hot and empty. Fetch three things before the first-years arrive.',
      giver: { name: 'Sofia', look: look({ top: '#c77a4d', topStyle: 'tee', hair: '#5c3d29', hairStyle: 'pony', skin: '#d5a078', face: 3 }) },
      ring: [-53.0, -12.5],
      giverAt: [-51.2, -11.0],
      spawn: [-55.0, -9.0],
      intro: [
        'SIBB is tonight: the barbecue where we welcome the first-years, out here on the O.',
        'The grill is hot. I have nothing to put on it and nothing to play music on.',
        'Buns from the Campus Center, charcoal from West Hall, a speaker from Milas. One at a time. Go!',
      ],
      fact: 'During orientation each August, returning students welcome the new first-years with a family-style barbecue dinner out on the O.',
      timeLimit: 95,
      medals: [55, 72],
      steps: [
        { kind: 'collect', text: 'Pick up the [[buns]] at the Campus Center', noun: 'Supplies', icon: 'crate', spots: [[-11.8, -19.9]], carry: true },
        { kind: 'goto', text: 'Bring the buns to [[the grill]]', at: [-51.0, -7.0], drop: true },
        { kind: 'collect', text: 'Pick up the [[charcoal]] by West Hall', noun: 'Supplies', icon: 'bag', spots: [[20.5, 5.3]], carry: true },
        { kind: 'goto', text: 'Bring the charcoal to [[the grill]]', at: [-51.0, -7.0], drop: true },
        { kind: 'collect', text: 'Pick up the [[speaker]] at Milas Hall', noun: 'Supplies', icon: 'speaker', spots: [[-38.4, 0.3]], carry: true },
        { kind: 'goto', text: 'Bring the speaker to [[the grill]]', at: [-51.0, -7.0], drop: true },
      ],
    },
    {
      id: 'first_snow',
      title: 'First Snow',
      tradition: 'snowball_fight',
      traditionName: 'First-Snow Beach Snowball Fight',
      blurb: 'First real snow of the year. Beach clothes, the O, and ten clean hits.',
      giver: { name: 'Hannah', look: look({ top: '#ffd23f', topStyle: 'tee', bottom: '#3ec1d3', bottomStyle: 'shorts', hair: '#d3ad66', hairStyle: 'long', skin: '#f4d0b0', face: 3 }) },
      ring: [-33.0, -5.5],
      giverAt: [-34.6, -4.0],
      spawn: [-38.5, 3.4],
      intro: [
        'It is snowing. Properly snowing. You know what that means.',
        'Beach clothes. The O. Everybody.',
        'Land ten snowballs and you are a legend. Careful: they throw back.',
      ],
      fact: 'When the first proper snow of the year lands, Oliners run out onto the O in beach clothes for a giant snowball fight.',
      timeLimit: 75,
      medals: [35, 52],
      setup: { season: 'winter', vehicle: 'walk' },
      steps: [{ kind: 'hit', text: 'Hit [[ten Oliners]] with snowballs', noun: 'Hits', count: 10, center: [ox + 1, oz + 1], radius: 17, runners: 7 }],
    },
    {
      id: 'do_something',
      title: 'Do Something',
      tradition: 'honor_code',
      traditionName: 'The Honor Code',
      blurb: 'Five clauses, five gates, one scooter. Riley is timing you.',
      giver: { name: 'Riley', look: look({ top: '#55876b', hair: '#80392a', hairStyle: 'bun', skin: '#f8e0ca', face: 2, pack: '#74423c' }) },
      ring: [36.0, -3.5],
      giverAt: [37.6, -5.0],
      spawn: [37.4, -0.9],
      intro: [
        'I signed the Honor Code last week. Five clauses.',
        'Integrity. Respect for Others. Passion for the Welfare of Olin. Openness to Change.',
        'And my favourite: Do Something. So do something. Scooter, five gates. I am timing you.',
      ],
      fact: 'Every student signs the Honor Code in their first year. Its five clauses: Integrity, Respect for Others, Passion for the Welfare of Olin, Openness to Change, and Do Something.',
      timeLimit: 85,
      medals: [48, 64],
      setup: { vehicle: 'scooter' },
      steps: [
        {
          kind: 'race',
          text: 'Ride through [[{label}]]',
          gates: [
            { at: [68.0, 48.0], label: 'Integrity' },
            { at: [68.8, 171.5], label: 'Respect for Others' },
            { at: [13.0, 76.0], label: 'Passion for the Welfare of Olin' },
            { at: [-38.4, 0.3], label: 'Openness to Change' },
            { at: [-27.4, -20.0], label: 'Do Something' },
          ],
        },
      ],
    },
    {
      id: 'build_week',
      title: 'Build Week',
      tradition: 'build_week',
      traditionName: 'Build Week',
      blurb: 'January, a week before classes. Three lumber drops in the Baja.',
      giver: { name: 'Liam', look: look({ top: '#d6a54e', topStyle: 'jacket', hair: '#3a2a22', hairStyle: 'beanie', skin: '#eabf9c', face: 1 }) },
      ring: [-121.0, -50.0],
      giverAt: [-119.5, -51.5],
      spawn: [-123.9, -55.7],
      intro: [
        'Build Week. We come back a week early in January and build things that make campus better.',
        'The lumber is here at the LPB. The build sites are not.',
        'Take the Baja. Three drops: Milas, the Great Lawn, Parcel B. Try to keep the plywood on board.',
      ],
      fact: 'Since January 2020, students have come back a week before classes for Build Week, to work on projects that improve campus and screen-print the Build Week T-shirt.',
      timeLimit: 90,
      medals: [45, 62],
      setup: { season: 'winter', vehicle: 'baja' },
      steps: [
        { kind: 'goto', text: 'Drop lumber at the build site [[west of Milas Hall]]', at: [-80.7, 55.9], radius: 4.5, leave: 'lumber' },
        { kind: 'goto', text: 'Drop lumber on the [[Great Lawn]]', at: [68.8, 171.5], radius: 4.5, leave: 'lumber' },
        { kind: 'goto', text: 'Drop the last load at the [[Parcel B]] fire ring', at: [210.0, 138.0], radius: 4.5, leave: 'lumber' },
      ],
    },
    {
      id: 'slac_run',
      title: 'Stay Late and Create',
      tradition: 'slac',
      traditionName: 'SLAC: Stay Late and Create',
      blurb: 'SLAC starts at eight. Three pickups, then the Library.',
      giver: { name: 'Devon', look: look({ top: '#8271a8', hair: '#2e241f', hairStyle: 'buzz', skin: '#74492f', face: 2, pack: '#454c57' }) },
      ring: [-2.0, 42.5],
      giverAt: [-7.5, 44.4],
      spawn: [-3.3, 38.7],
      intro: [
        'SLAC starts at eight. Stay Late and Create, every Wednesday night in the Library.',
        'We have music. We do not have snacks, solder, or my project, which is still in West Hall.',
        'Three pickups, any order, then back here before eight.',
      ],
      fact: 'Every Wednesday at 8 PM the Library in Milas Hall turns into SLAC, Stay Late and Create: maker workshops, music, food and whatever side project you bring.',
      timeLimit: 70,
      medals: [38, 52],
      setup: { time: 'night' },
      steps: [
        { kind: 'collect', text: 'Collect the [[pizza]], the [[solder]] and Devon\'s [[project]]', noun: 'Pickups', icon: 'pizza', spots: [[-11.8, -19.9], [-40.0, -37.8], [20.5, 5.3]], carry: true },
        { kind: 'goto', text: 'Get back to [[the Library]] before eight', at: [-4.5, 38.5], drop: true },
      ],
    },
    {
      id: 'club_fair',
      title: 'Club Fair',
      tradition: 'club_fair',
      traditionName: 'Club Fair',
      blurb: 'The tables are up and nobody has a flyer. Hand out six.',
      giver: { name: 'Chloe', look: look({ top: '#bd6885', topStyle: 'jacket', hair: '#2e241f', hairStyle: 'scarf', skin: '#b9825c', face: 1 }) },
      ring: [-10.5, -53.0],
      giverAt: [-12.0, -51.5],
      spawn: [-13.9, -55.7],
      intro: [
        'Club Fair. Every club has a table around the O and nobody has a flyer.',
        'Rocketry, Baja, Combat Robotics, FWOP, the Unicycle Club. We need people.',
        'Find six Oliners out walking and hand each one a flyer. Any wheels you like.',
      ],
      fact: 'At the start of each semester, club tables line the O: Olin Rocketry, Olin Electric Motorsports, Baja, Combat Robotics, FWOP, the Unicycle Club, Fire Arts, the Blacksmithing Club and many more.',
      timeLimit: 100,
      medals: [50, 72],
      steps: [{ kind: 'tag', text: 'Hand a flyer to [[six Oliners]] walking campus', noun: 'Flyers', count: 6, icon: 'flyer' }],
    },
    {
      id: 'shop_tour',
      title: 'Olin Shop Tours',
      tradition: 'expo',
      traditionName: 'The Shop, in the MAC',
      blurb: 'Twelve stops on the ground floor of the MAC, from lasers to lathes.',
      giver: { name: 'Marcus', look: SHOP_GUIDE_LOOK },
      ring: [-59.6, -23.4],
      giverAt: [-61.2, -21.6],
      spawn: [-55.5, -22.0],
      intro: [
        'Welcome to the Shop. Safety glasses on, hair tied back.',
        'Lasers, welders, mills, lathes, routers, printers: it is all on this floor.',
        'Stay close. I will walk you through every room.',
      ],
      fact: 'The Shop is charged with bringing Olin\'s fabrication resources into the curriculum, for every student, faculty and staff member who wants to learn to make things.',
      steps: [],
      external: 'shop',
    },
  ];
}

// ---------------------------------------------------------------- small props

/** A floating pickup icon, drawn unlit so it reads at 2 AM. About half a metre across. */
function makeIcon(kind: IconKind): THREE.Mesh {
  const k = new Kit(true);
  switch (kind) {
    case 'card':
      k.box(0, 0, 0, 0.5, 0.68, 0.03, '#fffdf5');
      k.box(0, 0.26, 0, 0.5, 0.14, 0.035, '#009bdf');
      for (let i = 0; i < 3; i++) k.box(-0.04, 0.06 - i * 0.14, 0, 0.34, 0.035, 0.035, '#3b4147');
      break;
    case 'crate':
      k.box(0, 0, 0, 0.6, 0.5, 0.6, '#d9ae6b');
      k.box(0, 0.12, 0, 0.62, 0.06, 0.62, '#a67a3e');
      k.box(0, -0.12, 0, 0.62, 0.06, 0.62, '#a67a3e');
      k.box(0, 0.3, 0, 0.44, 0.12, 0.34, '#f1d9a0'); // buns peeking out
      break;
    case 'bag':
      k.box(0, 0, 0, 0.5, 0.7, 0.28, '#3b4147');
      k.box(0, 0.05, 0, 0.52, 0.2, 0.3, '#c8402e');
      k.box(0, 0.38, 0, 0.4, 0.06, 0.2, '#23272b');
      break;
    case 'speaker':
      k.box(0, 0, 0, 0.44, 0.7, 0.36, '#23272b');
      k.tube([0, 0.14, -0.19], [0, 0.14, -0.2], 0.14, 0.14, 10, '#8b949b');
      k.tube([0, -0.16, -0.19], [0, -0.16, -0.2], 0.1, 0.1, 10, '#8b949b');
      k.box(0, 0.39, 0, 0.3, 0.06, 0.08, '#8b949b');
      break;
    case 'pizza':
      k.box(0, 0, 0, 0.7, 0.07, 0.7, '#e6d2a8');
      k.box(0, 0.08, 0, 0.7, 0.07, 0.7, '#dcc696');
      k.box(0, 0.125, 0, 0.3, 0.012, 0.3, '#c8402e');
      break;
    case 'part':
      k.box(0, 0, 0, 0.56, 0.04, 0.4, '#2f8f5b');
      k.box(-0.1, 0.05, 0, 0.16, 0.06, 0.16, '#23272b');
      k.box(0.16, 0.05, 0.08, 0.1, 0.05, 0.08, '#23272b');
      k.box(0, 0.03, -0.17, 0.4, 0.04, 0.03, '#f2b705');
      k.tube([0.2, 0.02, -0.1], [0.2, 0.2, -0.1], 0.03, 0.03, 6, '#c9ced4'); // a spool of solder
      break;
    case 'project':
      k.box(0, 0, 0, 0.6, 0.36, 0.44, '#c9a66b');
      k.box(0, 0.26, 0, 0.3, 0.16, 0.24, '#009bdf');
      k.tube([-0.31, -0.1, 0.12], [-0.33, -0.1, 0.12], 0.12, 0.12, 8, '#23272b');
      k.tube([0.31, -0.1, 0.12], [0.33, -0.1, 0.12], 0.12, 0.12, 8, '#23272b');
      k.tube([0.1, 0.34, 0], [0.1, 0.56, 0], 0.012, 0.012, 4, '#c8402e');
      break;
    case 'lumber':
      for (let i = 0; i < 5; i++) k.box((i % 2) * 0.04, -0.12 + Math.floor(i / 2) * 0.1, -0.18 + (i % 2) * 0.24 + (i === 4 ? 0.06 : 0), 1.9, 0.09, 0.22, i % 2 ? '#d9b477' : '#c9a264');
      break;
    case 'flyer':
      k.box(0, 0, 0, 0.36, 0.48, 0.02, '#fff7d6');
      k.box(0, 0.12, 0, 0.3, 0.16, 0.025, PINK);
      break;
  }
  return k.mesh();
}

const ringMat = (color: string, opacity: number) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, fog: false });

/** A ring of light on the ground with a short glowing wall: the classic "stand here" marker. */
class Marker {
  public readonly group = new THREE.Group();
  private readonly wall: THREE.Mesh;
  private readonly arrow: THREE.Mesh | null = null;
  constructor(x: number, y: number, z: number, radius: number, color: string, beam: boolean) {
    this.group.position.set(x, y, z);
    const flat = new THREE.Mesh(new THREE.RingGeometry(radius * 0.82, radius, 28), ringMat(color, 0.9));
    flat.rotation.x = -Math.PI / 2;
    flat.position.y = 0.12;
    this.group.add(flat);
    this.wall = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1.1, 28, 1, true), ringMat(color, 0.34));
    this.wall.position.y = 0.62;
    this.group.add(this.wall);
    if (beam) {
      // A tall faint column so the target shows from across campus, and an arrow bobbing over it
      const col = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.32, radius * 0.32, 34, 10, 1, true), ringMat(color, 0.16));
      col.position.y = 17;
      this.group.add(col);
      this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.4, 4), new THREE.MeshBasicMaterial({ color, fog: false }));
      this.arrow.rotation.x = Math.PI;
      this.group.add(this.arrow);
    }
  }
  update(t: number) {
    const s = 1 + Math.sin(t * 4) * 0.05;
    this.wall.scale.set(s, 1 + Math.sin(t * 4) * 0.12, s);
    if (this.arrow) {
      this.arrow.position.y = 4.4 + Math.sin(t * 3) * 0.35;
      this.arrow.rotation.y = t * 2;
    }
  }
  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
  }
}

interface Pickup {
  group: THREE.Group;
  x: number;
  z: number;
  baseY: number;
  taken: boolean;
  phase: number;
}

interface Runner {
  rig: CharacterRig;
  x: number;
  z: number;
  tx: number;
  tz: number;
  speed: number;
  phase: number;
  /** Seconds left of "you got me". */
  hitT: number;
  throwCd: number;
  throwT: number;
}

interface Ball {
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  alive: boolean;
  mine: boolean;
}

interface StartPoint {
  def: QuestDef;
  marker: Marker;
  giver: CharacterRig;
  gem: THREE.Mesh;
  baseY: number;
}

type State = 'idle' | 'intro' | 'running' | 'external';

export class QuestSystem {
  public readonly group = new THREE.Group();
  private readonly defs: QuestDef[];
  private readonly starts: StartPoint[] = [];
  private readonly obstacles: DynamicObstacle[] = [];
  private readonly results = new Map<string, string>();
  private readonly rng = mulberry32(2006); // the first graduating class

  private state: State = 'idle';
  private active: QuestDef | null = null;
  private stepIdx = 0;
  private introLine = 0;
  private clock = 0;
  private nearStart: StartPoint | null = null;
  private saved: { time: TimePreset; season: SeasonPreset; vehicle: VehicleMode } | null = null;
  private elapsed = 0;
  private lastTracker = '';

  // Step state
  private stepGroup = new THREE.Group();
  private pickups: Pickup[] = [];
  private marker: Marker | null = null;
  private gateIdx = 0;
  private gateSigns: THREE.Sprite[] = [];
  private count = 0;
  private runners: Runner[] = [];
  private balls: Ball[] = [];
  private throwCooldown = 0;
  private tagged = new Set<CampusNPC>();
  private tagIcons: THREE.Object3D[] = [];
  private left: THREE.Object3D[] = [];

  constructor(private readonly host: QuestHost) {
    this.defs = buildQuests(host.geo);
    this.group.add(this.stepGroup);
    for (const def of this.defs) {
      const y = host.geo.getElevation(def.ring[0], def.ring[1]);
      const marker = new Marker(def.ring[0], y, def.ring[1], 1.9, PINK, false);
      this.group.add(marker.group);
      // Simple rigs: the givers only stand, wave and turn, and there are eight of them
      const giver = buildCharacter(def.giver.look, { simple: true });
      const gy = host.geo.getElevation(def.giverAt[0], def.giverAt[1]);
      giver.root.position.set(def.giverAt[0], gy, def.giverAt[1]);
      giver.root.rotation.y = Math.atan2(-(def.ring[0] - def.giverAt[0]), -(def.ring[1] - def.giverAt[1]));
      this.group.add(giver.root);
      // A pink gem over the giver: the quest's version of a landmark's blue crystal
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), new THREE.MeshBasicMaterial({ color: PINK, fog: false }));
      gem.position.set(def.giverAt[0], gy + 2.55, def.giverAt[1]);
      this.group.add(gem);
      this.starts.push({ def, marker, giver, gem, baseY: gy });
    }
    this.publishList();
  }

  // ---------------------------------------------------------------- queries

  isActive(): boolean {
    return this.state !== 'idle';
  }

  /** True while a quest's own clock and markers are running (not in dialogue, not indoors). */
  isRunning(): boolean {
    return this.state === 'running';
  }

  /** Quest givers stand still, so the player walks around them. */
  getObstacles(): readonly DynamicObstacle[] {
    this.obstacles.length = 0;
    for (const s of this.starts) this.obstacles.push({ x: s.def.giverAt[0], z: s.def.giverAt[1], radius: 0.42, topY: s.baseY + 1.85 });
    return this.obstacles;
  }

  /** The prompt to show, if the player can do something quest-related right now. */
  getPrompt(): string | null {
    if (this.state === 'running') {
      const st = this.active!.steps[this.stepIdx];
      return st && st.kind === 'hit' ? 'Throw a snowball' : null;
    }
    if (this.state === 'idle' && this.nearStart) {
      const d = this.nearStart.def;
      if (d.external === 'shop') return this.results.has(d.id) ? 'Go into the Shop' : 'Take the Shop tour';
      return `${this.results.has(d.id) ? 'Replay' : 'Start'} quest: ${d.title}`;
    }
    return null;
  }

  /** E, or a tap on the prompt. Returns true when a quest used it. */
  interact(): boolean {
    if (this.state === 'intro') {
      this.nextLine();
      return true;
    }
    if (this.state === 'running') {
      const st = this.active!.steps[this.stepIdx];
      if (st && st.kind === 'hit') {
        this.throwBall();
        return true;
      }
      return false;
    }
    if (this.state === 'idle' && this.nearStart) {
      const d = this.nearStart.def;
      // Once the tour is done, the ring is just the door
      if (d.external === 'shop' && this.results.has(d.id)) this.host.enterShop(false);
      else this.start(d);
      return true;
    }
    return false;
  }

  /** A tap on the subtitles. */
  nextLine() {
    if (this.state !== 'intro' || !this.active) return;
    this.introLine++;
    if (this.introLine < this.active.intro.length) {
      this.host.hud.showSubtitle(this.active.giver.name, this.active.intro[this.introLine]);
      this.host.sound.playQuestBlip(0);
    } else {
      this.begin();
    }
  }

  // ---------------------------------------------------------------- lifecycle

  private start(def: QuestDef) {
    const { hud, player, sound } = this.host;
    this.active = def;
    this.state = 'intro';
    this.introLine = 0;
    player.frozen = true;
    hud.hideInfoCard();
    hud.showQuestTitle(def.title, `Quest · ${def.traditionName}`);
    hud.showSubtitle(def.giver.name, def.intro[0]);
    sound.playQuestStart();
    this.publishList();
  }

  private begin() {
    const def = this.active!;
    const { hud, player } = this.host;
    hud.hideSubtitle();
    player.frozen = false;

    if (def.external === 'shop') {
      this.state = 'external';
      this.host.enterShop(true);
      return;
    }

    this.saved = { time: this.host.getTime(), season: this.host.getSeason(), vehicle: player.vehicleMode };
    if (def.setup?.time) this.host.setTime(def.setup.time);
    if (def.setup?.season) this.host.setSeason(def.setup.season);
    const need = def.setup?.vehicle;
    if (need) {
      if (player.vehicleMode !== need) player.setVehicleMode(need, true);
      const what = need === 'walk' ? 'on foot' : need === 'scooter' ? 'a scooter run' : 'a Baja job';
      player.vehicleGuard = (m) => (m === need ? null : `This quest is ${what}. Quit it with the ✕ on the quest bar to switch.`);
    } else {
      // Quests are laid out for the ground: no flying over the course
      const grounded = (m: VehicleMode) => m !== 'jetpack' && m !== 'web';
      if (!grounded(player.vehicleMode)) player.setVehicleMode('walk', true);
      player.vehicleGuard = (m) => (grounded(m) ? null : 'No flying or swinging during a quest. Quit it with the ✕ on the quest bar to switch.');
    }

    this.state = 'running';
    this.stepIdx = 0;
    this.clock = 0;
    this.count = 0;
    this.lastTracker = '';
    for (const s of this.starts) s.marker.group.visible = false;
    this.beginStep();
  }

  /** The ✕ on the quest bar. */
  quit() {
    if (this.state === 'idle') return;
    if (this.state === 'external') {
      this.finish();
      return;
    }
    if (this.state === 'intro') {
      this.host.hud.hideSubtitle();
      this.host.player.frozen = false;
      this.finish();
      return;
    }
    this.host.hud.showToast('Quest dropped. Walk back into its pink ring to try again.');
    this.finish();
  }

  /** The Shop tour ended: `result` is what to remember ("12 of 12 stops"), or null if it was abandoned. */
  completeExternal(result: string | null) {
    if (this.state !== 'external' || !this.active) return;
    const def = this.active;
    if (result) {
      this.results.set(def.id, result);
      this.host.hud.showQuestBanner(true, def.title, def.fact);
      this.host.sound.playQuestPassed();
    }
    this.finish();
  }

  private pass() {
    const def = this.active!;
    const t = this.clock;
    const medal = !def.medals ? '' : t <= def.medals[0] ? 'Gold' : t <= def.medals[1] ? 'Silver' : 'Bronze';
    const time = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const result = medal ? `${medal} · ${time}` : time;
    // Keep the best medal across replays
    const rank = (r?: string) => (!r ? 0 : r.startsWith('Gold') ? 3 : r.startsWith('Silver') ? 2 : 1);
    if (rank(result) >= rank(this.results.get(def.id))) this.results.set(def.id, result);
    this.host.hud.showQuestBanner(true, `${def.title} · ${result}`, def.fact);
    this.host.sound.playQuestPassed();
    this.host.player.playCheer(3.2, this.elapsed);
    this.host.learnTradition(def.tradition);
    this.finish();
  }

  private fail(why: string) {
    const def = this.active!;
    this.host.hud.showQuestBanner(false, def.title, why);
    this.host.sound.playQuestFailed();
    this.finish();
  }

  /** Put the world back the way the quest found it. */
  private finish() {
    const { hud, player } = this.host;
    this.endStep();
    for (const o of this.left) o.removeFromParent();
    this.left = [];
    if (this.saved) {
      if (this.host.getTime() !== this.saved.time) this.host.setTime(this.saved.time);
      if (this.host.getSeason() !== this.saved.season) this.host.setSeason(this.saved.season);
      this.saved = null;
    }
    player.vehicleGuard = () => null;
    player.setCarry(null);
    player.frozen = false;
    this.host.setAction(null);
    hud.setQuestTracker(null);
    hud.setObjective(null);
    hud.setQuestTargets([]);
    for (const s of this.starts) s.marker.group.visible = true;
    this.active = null;
    this.state = 'idle';
    this.publishList();
  }

  private publishList() {
    const items: QuestListItem[] = this.defs.map((d) => ({
      id: d.id,
      title: d.title,
      tradition: d.traditionName,
      blurb: d.blurb,
      status: this.active === d ? 'active' : this.results.has(d.id) ? 'passed' : 'open',
      result: this.results.get(d.id),
      position: d.ring,
      spawn: d.spawn,
    }));
    this.host.hud.setQuests(items);
  }

  // ---------------------------------------------------------------- steps

  private groundY(x: number, z: number): number {
    return this.host.geo.getElevation(x, z);
  }

  private beginStep() {
    const def = this.active!;
    const st = def.steps[this.stepIdx];
    const { hud } = this.host;
    hud.setObjective(st.text.replace('{label}', st.kind === 'race' ? st.gates[0].label : ''));

    if (st.kind === 'collect') {
      this.pickups = st.spots.map((p, i) => {
        const g = new THREE.Group();
        // In a mixed pickup step each spot shows what it actually is
        const kinds: IconKind[] = def.id === 'slac_run' ? ['pizza', 'part', 'project'] : [st.icon];
        const icon = makeIcon(kinds[i % kinds.length]);
        icon.scale.setScalar(1.5);
        g.add(icon);
        const halo = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 20), ringMat(YELLOW, 0.8));
        halo.rotation.x = -Math.PI / 2;
        halo.position.y = -0.95;
        g.add(halo);
        const baseY = this.groundY(p[0], p[1]) + 1.1;
        g.position.set(p[0], baseY, p[1]);
        this.stepGroup.add(g);
        return { group: g, x: p[0], z: p[1], baseY, taken: false, phase: i * 1.7 };
      });
      this.count = st.spots.length > 1 ? 0 : this.count;
    } else if (st.kind === 'goto') {
      const r = st.radius ?? 2.6;
      this.marker = new Marker(st.at[0], this.groundY(st.at[0], st.at[1]), st.at[1], r, YELLOW, true);
      this.stepGroup.add(this.marker.group);
    } else if (st.kind === 'race') {
      this.gateIdx = 0;
      this.gateSigns = st.gates.map((gate, i) => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: createSignTexture(gate.label.toUpperCase(), `Gate ${i + 1} of ${st.gates.length} · The Honor Code`, '#b0156f'), transparent: true, depthWrite: false, fog: false }));
        sp.position.set(gate.at[0], this.groundY(gate.at[0], gate.at[1]) + 7.4, gate.at[1]);
        sp.scale.set(11, 11 * (144 / 512), 1);
        this.stepGroup.add(sp);
        return sp;
      });
      this.placeGate(st);
    } else if (st.kind === 'hit') {
      this.count = 0;
      this.spawnRunners(st);
      this.host.setAction('Throw', () => this.throwBall());
    } else if (st.kind === 'tag') {
      this.count = 0;
      this.tagged.clear();
    }
  }

  private placeGate(st: Extract<Step, { kind: 'race' }>) {
    this.marker?.dispose();
    const g = st.gates[this.gateIdx];
    this.marker = new Marker(g.at[0], this.groundY(g.at[0], g.at[1]), g.at[1], 3.6, YELLOW, true);
    this.stepGroup.add(this.marker.group);
    this.host.hud.setObjective(st.text.replace('{label}', g.label));
  }

  private endStep() {
    this.marker?.dispose();
    this.marker = null;
    for (const p of this.pickups) p.group.removeFromParent();
    this.pickups = [];
    for (const s of this.gateSigns) {
      s.removeFromParent();
      s.material.map?.dispose();
      s.material.dispose();
    }
    this.gateSigns = [];
    for (const r of this.runners) r.rig.root.removeFromParent();
    this.runners = [];
    for (const b of this.balls) b.mesh.removeFromParent();
    this.balls = [];
    for (const o of this.tagIcons) o.removeFromParent();
    this.tagIcons = [];
    this.tagged.clear();
    this.host.setAction(null);
  }

  private nextStep() {
    this.endStep();
    this.stepIdx++;
    if (this.stepIdx >= this.active!.steps.length) this.pass();
    else {
      this.host.sound.playQuestBlip(2);
      this.beginStep();
    }
  }

  // ---------------------------------------------------------------- snowball fight

  private spawnRunners(st: Extract<Step, { kind: 'hit' }>) {
    for (let i = 0; i < st.runners; i++) {
      const rig = buildCharacter(beachLook(this.rng), { simple: true });
      const a = (i / st.runners) * Math.PI * 2;
      const x = st.center[0] + Math.cos(a) * st.radius * 0.6;
      const z = st.center[1] + Math.sin(a) * st.radius * 0.6;
      rig.root.position.set(x, this.groundY(x, z), z);
      this.stepGroup.add(rig.root);
      this.runners.push({ rig, x, z, tx: x, tz: z, speed: 3.6 + this.rng() * 1.6, phase: this.rng() * 6, hitT: 0, throwCd: 1.5 + this.rng() * 3, throwT: 1 });
    }
    const geo = new THREE.SphereGeometry(0.13, 6, 5);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.stepGroup.add(mesh);
      this.balls.push({ mesh, v: new THREE.Vector3(), alive: false, mine: false });
    }
  }

  private launch(from: THREE.Vector3, to: THREE.Vector3, speed: number, mine: boolean) {
    const b = this.balls.find((x) => !x.alive);
    if (!b) return;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const d = Math.max(0.5, Math.hypot(dx, dz));
    const t = d / speed;
    b.mesh.position.copy(from);
    // Lob it so it arrives at the target's height
    b.v.set((dx / d) * speed, (to.y - from.y + 0.5 * 16 * t * t) / t, (dz / d) * speed);
    b.alive = true;
    b.mine = mine;
    b.mesh.visible = true;
  }

  private throwBall() {
    if (this.state !== 'running' || this.throwCooldown > 0) return;
    const { player, sound } = this.host;
    this.throwCooldown = 0.38;
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    // A little aim help: the nearest runner roughly ahead, led by where they are running to
    let best: Runner | null = null;
    let bestScore = 0.72;
    for (const r of this.runners) {
      const dx = r.x - player.position.x;
      const dz = r.z - player.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 30 || d < 0.5) continue;
      const along = (dx * fx + dz * fz) / d;
      if (along > bestScore) {
        bestScore = along;
        best = r;
      }
    }
    const from = player.getThrowOrigin();
    const to = new THREE.Vector3();
    if (best) {
      const d = Math.hypot(best.x - from.x, best.z - from.z);
      const lead = best.hitT > 0 ? 0 : d / 21;
      const mx = best.tx - best.x;
      const mz = best.tz - best.z;
      const ml = Math.hypot(mx, mz) || 1;
      to.set(best.x + (mx / ml) * best.speed * lead, this.groundY(best.x, best.z) + 1.2, best.z + (mz / ml) * best.speed * lead);
      player.yaw = Math.atan2(-(to.x - player.position.x), -(to.z - player.position.z));
    } else {
      to.set(from.x + fx * 16, this.groundY(from.x + fx * 16, from.z + fz * 16) + 0.6, from.z + fz * 16);
    }
    player.playThrow();
    this.launch(from, to, 21, true);
    sound.playThrow();
  }

  private updateSnow(dt: number, st: Extract<Step, { kind: 'hit' }>) {
    const { player, geo, hud, sound } = this.host;
    this.throwCooldown = Math.max(0, this.throwCooldown - dt);

    for (const r of this.runners) {
      if (r.hitT > 0) {
        r.hitT -= dt;
        poseCheer(r.rig, this.elapsed + r.phase);
        r.rig.root.rotation.y += dt * 7;
        continue;
      }
      const dx = r.tx - r.x;
      const dz = r.tz - r.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.8) {
        // Pick a new spot on the lawn
        const a = this.rng() * Math.PI * 2;
        const rad = Math.sqrt(this.rng()) * st.radius;
        r.tx = st.center[0] + Math.cos(a) * rad;
        r.tz = st.center[1] + Math.sin(a) * rad;
      } else {
        const nx = r.x + (dx / d) * r.speed * dt;
        const nz = r.z + (dz / d) * r.speed * dt;
        const res = geo.resolveCollisions(nx, nz, 0.4);
        r.x = res.x;
        r.z = res.z;
        if (res.collided) {
          // Ran into a tent pole or a bench: head somewhere else
          const a = this.rng() * Math.PI * 2;
          const rad = Math.sqrt(this.rng()) * st.radius;
          r.tx = st.center[0] + Math.cos(a) * rad;
          r.tz = st.center[1] + Math.sin(a) * rad;
        }
        r.rig.root.rotation.y = Math.atan2(-dx, -dz);
      }
      r.rig.root.position.set(r.x, geo.getElevation(r.x, r.z), r.z);
      r.phase += dt * r.speed * 2.4;
      poseWalk(r.rig, r.phase, 1.45);

      // They throw back
      r.throwCd -= dt;
      if (r.throwT < 1) {
        r.throwT = Math.min(1, r.throwT + dt / 0.4);
        poseThrow(r.rig, r.throwT);
      }
      const pd = Math.hypot(player.position.x - r.x, player.position.z - r.z);
      if (r.throwCd <= 0 && pd < 24 && pd > 3) {
        r.throwCd = 2.6 + this.rng() * 3.4;
        r.throwT = 0;
        r.rig.root.rotation.y = Math.atan2(-(player.position.x - r.x), -(player.position.z - r.z));
        const from = new THREE.Vector3(r.x, geo.getElevation(r.x, r.z) + 1.7, r.z);
        const aim = new THREE.Vector3(player.position.x + (this.rng() - 0.5) * 2.6, player.position.y + 1.1, player.position.z + (this.rng() - 0.5) * 2.6);
        this.launch(from, aim, 15, false);
      }
    }

    for (const b of this.balls) {
      if (!b.alive) continue;
      b.v.y -= 16 * dt;
      b.mesh.position.addScaledVector(b.v, dt);
      const p = b.mesh.position;
      let done = p.y <= geo.getElevation(p.x, p.z) + 0.05;
      if (!done && b.mine) {
        for (const r of this.runners) {
          const gy = geo.getElevation(r.x, r.z);
          if (r.hitT <= 0 && Math.hypot(p.x - r.x, p.z - r.z) < 0.75 && p.y > gy && p.y < gy + 2.0) {
            r.hitT = 1.3;
            this.count++;
            sound.playSplat();
            sound.playQuestBlip(1);
            done = true;
            break;
          }
        }
      } else if (!done && Math.hypot(p.x - player.position.x, p.z - player.position.z) < 0.6 && p.y > player.position.y && p.y < player.position.y + 1.95) {
        hud.splat();
        sound.playSplat();
        done = true;
      }
      if (done) {
        b.alive = false;
        b.mesh.visible = false;
      }
    }

    hud.setQuestTargets(this.runners.filter((r) => r.hitT <= 0).map((r) => ({ x: r.x, z: r.z })));
    if (this.count >= st.count) this.nextStep();
  }

  // ---------------------------------------------------------------- per frame

  /** Runs every frame while the player is out on campus. */
  update(dt: number, elapsed: number, pos: THREE.Vector3, playing: boolean) {
    this.elapsed = elapsed;
    const { hud, player, sound } = this.host;

    // Start rings and their givers
    this.nearStart = null;
    for (const s of this.starts) {
      s.marker.update(elapsed);
      s.gem.rotation.y = elapsed * 1.6;
      s.gem.position.y = s.baseY + 2.55 + Math.sin(elapsed * 2.2 + s.baseY) * 0.12;
      const d = Math.hypot(pos.x - s.def.ring[0], pos.z - s.def.ring[1]);
      const talkingToMe = this.state === 'intro' && this.active === s.def;
      if (playing && this.state === 'idle' && d < 16) poseWave(s.giver, elapsed);
      else poseIdle(s.giver, elapsed, s.baseY);
      if (talkingToMe) s.giver.root.rotation.y = Math.atan2(-(pos.x - s.def.giverAt[0]), -(pos.z - s.def.giverAt[1]));
      if (playing && this.state === 'idle' && d < 2.3) this.nearStart = s;
    }
    if (!playing || this.state !== 'running' || !this.active) return;

    const def = this.active;
    const st = def.steps[this.stepIdx];
    this.clock += dt;
    const reach = player.vehicleMode === 'walk' ? 0 : 0.9;
    let countText = '';

    if (st.kind === 'collect') {
      let leftN = 0;
      for (const p of this.pickups) {
        if (p.taken) continue;
        p.group.rotation.y = elapsed * 2 + p.phase;
        p.group.position.y = p.baseY + Math.sin(elapsed * 3 + p.phase) * 0.14;
        if (Math.hypot(pos.x - p.x, pos.z - p.z) < 2.1 + reach) {
          p.taken = true;
          p.group.visible = false;
          this.count++;
          sound.playQuestBlip(1);
          if (st.carry) {
            const cargo = makeIcon(def.id === 'slac_run' ? 'crate' : st.icon);
            cargo.scale.setScalar(0.85);
            player.setCarry(cargo);
          }
        } else leftN++;
      }
      hud.setQuestTargets(this.pickups.filter((p) => !p.taken).map((p) => ({ x: p.x, z: p.z })));
      if (st.spots.length > 1) countText = `${st.noun} ${st.spots.length - leftN}/${st.spots.length}`;
      if (leftN === 0) this.nextStep();
    } else if (st.kind === 'goto') {
      this.marker?.update(elapsed);
      hud.setQuestTargets([{ x: st.at[0], z: st.at[1] }]);
      if (Math.hypot(pos.x - st.at[0], pos.z - st.at[1]) < (st.radius ?? 2.6) + reach * 0.5) {
        if (st.drop) player.setCarry(null);
        if (st.leave) {
          const prop = makeIcon(st.leave);
          prop.scale.setScalar(1.6);
          prop.position.set(st.at[0], this.groundY(st.at[0], st.at[1]) + 0.35, st.at[1]);
          prop.rotation.y = this.rng() * 3;
          this.group.add(prop);
          this.left.push(prop);
        }
        this.nextStep();
      }
    } else if (st.kind === 'race') {
      this.marker?.update(elapsed);
      const g = st.gates[this.gateIdx];
      hud.setQuestTargets(st.gates.slice(this.gateIdx, this.gateIdx + 2).map((x) => ({ x: x.at[0], z: x.at[1] })));
      countText = `Gate ${this.gateIdx + 1}/${st.gates.length}`;
      if (Math.hypot(pos.x - g.at[0], pos.z - g.at[1]) < 4.2) {
        this.gateSigns[this.gateIdx].visible = false;
        this.gateIdx++;
        if (this.gateIdx >= st.gates.length) this.nextStep();
        else {
          sound.playQuestBlip(2);
          this.placeGate(st);
        }
      }
    } else if (st.kind === 'hit') {
      this.updateSnow(dt, st);
      countText = `${st.noun} ${Math.min(this.count, st.count)}/${st.count}`;
    } else if (st.kind === 'tag') {
      const open: { x: number; z: number; d: number }[] = [];
      for (const npc of this.host.life.npcs) {
        if (npc.isPhoenix || this.tagged.has(npc)) continue;
        const p = npc.mesh.position;
        const d = Math.hypot(pos.x - p.x, pos.z - p.z);
        if (d < 2.7 + reach) {
          this.tagged.add(npc);
          this.count++;
          sound.playQuestBlip(1);
          // The flyer they are now holding up
          const f = makeIcon(st.icon);
          f.position.set(0, 2.25, 0);
          npc.mesh.add(f);
          this.tagIcons.push(f);
        } else open.push({ x: p.x, z: p.z, d });
      }
      open.sort((a, b) => a.d - b.d);
      hud.setQuestTargets(open.slice(0, 4));
      countText = `${st.noun} ${Math.min(this.count, st.count)}/${st.count}`;
      for (const f of this.tagIcons) f.rotation.y = elapsed * 3;
      if (this.count >= st.count) this.nextStep();
    }

    // The step above may have ended the quest
    if (this.state !== 'running' || this.active !== def) return;

    const left = def.timeLimit !== undefined ? def.timeLimit - this.clock : undefined;
    const key = `${countText}|${left === undefined ? '' : Math.ceil(left)}`;
    if (key !== this.lastTracker) {
      this.lastTracker = key;
      hud.setQuestTracker({ title: def.title, timer: left, count: countText || undefined });
      if (left !== undefined && left <= 10 && left > 0) sound.playQuestBlip(3);
    }
    if (left !== undefined && left <= 0) this.fail('Out of time. Walk back into the pink ring to try again.');
  }

  /** While something other than this system has the player (the Shop), keep nothing running. */
  getActiveId(): string | null {
    return this.active?.id ?? null;
  }

  // ---------------------------------------------------------------- testing (dev only)

  /** Start a quest by id and skip its brief. Used by automated play-tests. */
  debugStart(id: string) {
    const def = this.defs.find((d) => d.id === id);
    if (!def) return false;
    if (this.state !== 'idle') this.quit();
    this.start(def);
    while (this.state === 'intro') this.nextLine();
    return true;
  }

  /** Where the current step wants the player (first target), for automated play-tests. */
  debugTargets(): Vec2[] {
    if (this.state !== 'running' || !this.active) return [];
    const st = this.active.steps[this.stepIdx];
    if (st.kind === 'collect') return this.pickups.filter((p) => !p.taken).map((p) => [p.x, p.z]);
    if (st.kind === 'goto') return [st.at];
    if (st.kind === 'race') return [st.gates[this.gateIdx].at];
    if (st.kind === 'hit') return this.runners.map((r) => [r.x, r.z]);
    return this.host.life.npcs.filter((n) => !n.isPhoenix && !this.tagged.has(n)).map((n) => [n.mesh.position.x, n.mesh.position.z]);
  }

  debugState() {
    return { state: this.state, id: this.active?.id ?? null, step: this.stepIdx, count: this.count, clock: this.clock, results: Object.fromEntries(this.results) };
  }
}
