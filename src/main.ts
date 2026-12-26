import { RoofMap } from './scene/roofs';
import { RealisticLook } from './scene/realistic';
import { setGroundReal } from './scene/groundPaint';
import { setLeavesReal } from './scene/foliage';
import * as THREE from 'three';
import './style.css';
import rawCampusData from './data/campusData.json';
import type { CampusData, DynamicObstacle, LandmarkData, SeasonPreset, TimePreset, TraditionData, VehicleMode } from './types';
import { CampusGeo } from './scene/geo';
import { SkyAndLighting } from './scene/skyAndLighting';
import { CampusTerrain } from './scene/terrain';
import { CampusBuildings } from './scene/buildings';
import { applyBakedShading } from './scene/bakedShading';
import { CampusLandscape } from './scene/pathsAndLandscape';
import { CampusTraditions } from './scene/traditions';
import { PlayerController } from './gameplay/player';
import { CampusLife, type CampusNPC } from './gameplay/npcsAndProps';
import { SoundEngine } from './gameplay/audio';
import { CampusHUD } from './ui/hud';
import { TouchControls, isTouchDevice } from './ui/touchControls';
import { PauseMenu } from './ui/pauseMenu';
import { Settings } from './ui/settings';
import { RetroLook } from './scene/retro';
import { FallenLeaves } from './scene/fallenLeaves';
import { ShopInterior } from './scene/shopInterior';
import { QuestSystem, SHOP_GUIDE_LOOK } from './gameplay/quests';
import { ShopTour } from './gameplay/shopTour';
import { Multiplayer, type FrameState } from './multiplayer/multiplayer';
import { PeopleUI } from './ui/people';
import { loadRegion, type Region } from './scene/region';
import { RegionWorld } from './scene/regionWorld';
import { OlinInteriors } from './scene/olinInterior';
import { BuildingVisits, findDoors, type Door } from './gameplay/buildingVisits';
import { Shuttle, SEATS, nextRealDeparture, seatPose } from './gameplay/shuttle';
import { campusLandmarks } from './data/campusLandmarks';
import { REGION_LANDMARKS } from './scene/regionLandmarks';
// hi sa
const campusData = rawCampusData as unknown as CampusData;

function init(region: Region | null) {
  const canvasRoot = document.getElementById('canvas-root')!;
  const uiRoot = document.getElementById('ui-root')!;
  // Dev-only ?touch=1 forces the phone/tablet layout (for screenshots in a desktop browser)
  const touchDevice = isTouchDevice() || (import.meta.env.DEV && new URLSearchParams(location.search).get('touch') === '1');
  document.body.classList.toggle('touch', touchDevice);

  // 1. Renderer & Scene
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  // Phones have very dense screens; 1.5× keeps them sharp without cooking the GPU
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touchDevice ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  canvasRoot.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.35, 2200);

  // 2. Geospatial Core & 1:1 Campus World
  const geo = new CampusGeo(campusData, region);
  // Every door you can walk up to, and the Babson and Wellesley places those doors belong to
  const doors = findDoors(geo);
  if (region) {
    const doorOf = (id: string) => doors.find((d) => d.id === id) ?? null;
    campusData.landmarks.push(...campusLandmarks(doorOf, REGION_LANDMARKS.find((l) => l.name === 'Babson World Globe')?.at ?? null));
  }
  const sky = new SkyAndLighting(scene, renderer);
  if (touchDevice) sky.sun.shadow.mapSize.set(1024, 1024);
  const terrain = new CampusTerrain(geo);
  const buildings = new CampusBuildings(geo);
  const landscape = new CampusLandscape(geo);
  // Autumn leaves on the lawns (PS2 look only); part of the landscape, so they hide with it indoors
  const leaves = new FallenLeaves(geo);
  landscape.group.add(leaves.mesh);
  const life = new CampusLife(geo);
  const traditions = new CampusTraditions(geo);
  // Babson, Wellesley and the roads between, streamed in around the player
  const world = region ? new RegionWorld(geo, terrain.material, buildings.contextMats, touchDevice, terrain.paver) : null;
  const sound = new SoundEngine();
  // How high every roof is, for the jet pack and the web
  geo.roofs = new RoofMap(geo, () => (world ? [buildings.group, ...world.tileGroups()] : [buildings.group]));

  // The hand-built interior: the Shop on the MAC's ground floor (hidden until you walk in)
  const shop = new ShopInterior();

  scene.add(terrain.group, buildings.group, landscape.group, life.group, traditions.group, shop.group);
  if (world) scene.add(world.group);

  // Soft shading baked in Blender for the Olin buildings (public/baked/, made by scripts/bake_shading.py).
  // Without the files nothing changes. Dev only: ?bake=0 leaves it off (for before/after pictures),
  // ?bake=<number> sets its strength, ?bake=dump leaves it off and downloads what the bake script reads.
  const bakeArg = import.meta.env.DEV ? new URLSearchParams(location.search).get('bake') : null;
  const bakeStrength = bakeArg && Number.isFinite(Number(bakeArg)) ? Number(bakeArg) : undefined;
  const bakedShading = bakeArg === '0' || bakeArg === 'dump' ? Promise.resolve<string[]>([]) : applyBakedShading(buildings.group, scene, bakeStrength);

  // The PS2 look (Settings → Display → Graphics style): low-res buffer, dither, glow, chunky textures
  const retro = new RetroLook(renderer, renderer.getPixelRatio());
  retro.setSize(window.innerWidth, window.innerHeight);
  // The standard look: high-range picture, contact shading, soft glow and a film-like finish
  const real = new RealisticLook(renderer, touchDevice);
  const draw = () => {
    if (retro.enabled) retro.render(scene, camera);
    else real.render(scene, camera);
  };

  // 3. Player & Vehicles
  const player = new PlayerController(geo, renderer.domElement);
  scene.add(player.root);

  let playing = false;
  let paused = false;
  /** Inside the Shop or another building: the campus is hidden and the indoor walls and floor apply. */
  let indoors = false;
  /** The shuttle seat we are in */
  let riding: { van: number; seat: number } | null = null;
  let currentTime: TimePreset = 'golden';
  let currentSeason: SeasonPreset = 'autumn';
  const settings = new Settings();
  let signsVisible = true;
  let activeLandmarkTarget: LandmarkData | null = null;
  let activeNPCTarget: CampusNPC | null = null;
  let activeTraditionTarget: TraditionData | null = null;
  let activeDoor: Door | null = null;
  let activeStop = -1;
  let activeVan = -1;

  /** Push the sky's state (after a change of time, look or indoors) to everything that glows or is graded by it. */
  const syncLight = () => {
    buildings.setNightFactor(sky.nightFactor, retro.enabled ? sky.windowGlow : undefined);
    landscape.setNightFactor(sky.nightFactor);
    world?.setNightFactor(sky.nightFactor);
    traditions.setNightFactor(sky.nightFactor);
    player.setNightFactor(sky.nightFactor);
    retro.setGrade(sky.grade);
    real.night = sky.nightFactor;
  };
  const applyTime = (preset: TimePreset) => {
    currentTime = preset;
    sky.setPreset(preset);
    syncLight();
  };
  /** The standard look or the PS2 look: resolution, textures, grain, light and grade switch together. */
  const applyLook = (ps2: boolean) => {
    retro.setEnabled(ps2);
    sky.setRetro(ps2);
    setGroundReal(!ps2);
    setLeavesReal(!ps2);
    terrain.setRetro(ps2);
    leaves.setRetro(ps2);
    world?.setRetro(ps2);
    syncLight();
  };
  const applySeason = (season: SeasonPreset) => {
    currentSeason = season;
    terrain.setSeason(season);
    buildings.setSeason(season);
    landscape.setSeason(season);
    leaves.setSeason(season);
    world?.setSeason(season);
    traditions.setSeason(season);
  };

  const triggerInteract = () => {
    // Indoors the building answers; outdoors a quest gets first say (start, next line, throw)
    if (visits.inside || visits.olin) {
      visits.interact();
      return;
    }
    if (indoors) {
      tour.interact();
      return;
    }
    if (riding) {
      getOff();
      return;
    }
    const up = player.position.y > geo.getElevation(player.position.x, player.position.z) + 3.2;
    if (up && !quests.isRunning()) return;
    if (quests.interact()) return;
    if (activeNPCTarget) {
      hud.showNPCDialogue(activeNPCTarget);
      return;
    }
    if (activeVan >= 0) {
      board(activeVan);
      return;
    }
    if (activeStop >= 0) {
      showStopCard(activeStop);
      return;
    }
    if (activeDoor) {
      visits.use(activeDoor);
      return;
    }
    if (activeTraditionTarget) {
      hud.showTraditionCard(activeTraditionTarget);
      hud.markTraditionDiscovered(activeTraditionTarget);
      traditions.markDiscovered(activeTraditionTarget.id);
      return;
    }
    if (activeLandmarkTarget) {
      hud.showLandmarkCard(activeLandmarkTarget);
      hud.markLandmarkDiscovered(activeLandmarkTarget);
      life.markLandmarkDiscovered(activeLandmarkTarget.id);
    }
  };

  player.onInteract = triggerInteract;

  // 4. HUD & Controls
  const hud = new CampusHUD(uiRoot, campusData, {
    onStart: () => {
      playing = true;
      touch?.setVisible(true);
      // Back online if they were last time, or if they came by an invite link
      multiplayer.start();
      // Mark The Oval discovered silently on arrival
      const oval = campusData.landmarks.find((l) => l.id === 'oval');
      if (oval) {
        hud.markLandmarkDiscovered(oval, true);
        life.markLandmarkDiscovered(oval.id);
      }
    },
    onTimeChange: applyTime,
    onSeasonChange: applySeason,
    onVehicleChange: (mode) => {
      player.setVehicleMode(mode);
    },
    onCameraChange: (mode) => {
      player.setCameraMode(mode);
    },
    onTeleport: (x, z, lx, lz) => {
      // Fast travel from indoors walks you out of the door first; from the shuttle, off it
      leaveIndoors();
      riding = null;
      world?.prime(x, z);
      player.teleport(x, z, lx, lz);
    },
    onToggleSound: () => sound.toggle(),
    onToggleSigns: () => {
      signsVisible = !signsVisible;
      buildings.setSignsVisible(signsVisible);
      world?.setSignsVisible(signsVisible);
      return signsVisible;
    },
    onInteractClick: triggerInteract,
    onPause: () => pauseMenu.open(),
    onOpenSettings: () => pauseMenu.openSettings(),
    onQuestQuit: () => {
      if (tour.touring) tour.stop();
      else quests.quit();
    },
    onSubtitleNext: () => {
      if (indoors) {
        if (!visits.inside) tour.nextLine();
      }
      else quests.nextLine();
    },
  }, region);

  // After the HUD: it replaces ui-root's contents when it renders
  const touch = touchDevice ? new TouchControls(uiRoot, player) : null;

  // Quests (the pink rings) and the Shop tour
  const quests = new QuestSystem({
    geo,
    hud,
    player,
    sound,
    life,
    getTime: () => currentTime,
    setTime: (t) => {
      applyTime(t);
      hud.syncTimeUI(t);
    },
    getSeason: () => currentSeason,
    setSeason: (s) => {
      applySeason(s);
      hud.syncSeasonUI(s);
    },
    learnTradition: (id) => {
      const t = campusData.traditions.find((x) => x.id === id);
      if (!t) return;
      hud.markTraditionDiscovered(t, true);
      traditions.markDiscovered(id);
    },
    setAction: (label, run) => touch?.setAction(label, run),
    enterShop: (withTour) => enterShop(withTour),
  });
  scene.add(quests.group);

  const tour = new ShopTour(
    {
      hud,
      player,
      sound,
      shop,
      onDone: (result) => quests.completeExternal(result),
      onLeave: () => leaveShop(true),
    },
    SHOP_GUIDE_LOOK
  );
  scene.add(tour.group);

  const olinInteriors = new OlinInteriors(buildings.group);
  scene.add(olinInteriors.group);
  const visits = new BuildingVisits({
    geo,
    doors,
    hud,
    player,
    scene,
    olin: olinInteriors,
    adopt: (root) => retro.adopt(root, 'world'),
    setInside: (on) => setIndoors(on, false),
    enterShop: () => enterShop(false),
  });
  const shuttle = region ? new Shuttle(geo, region.data.shuttle) : null;
  if (shuttle) {
    scene.add(shuttle.group);
    hud.setShuttle({
      stops: shuttle.line.data.stops.map((s, i) => ({ name: s.name, x: shuttle.waits[i].x, z: shuttle.waits[i].z, spawn: [shuttle.waits[i].x, shuttle.waits[i].z] })),
      vans: () => shuttle.positions,
    });
  }
  scene.add(visits.rings);
  const stopName = (call: number) => shuttle!.line.data.stops[shuttle!.line.calls[call].stop].name;

  function board(van: number) {
    // Any seat nobody else is in
    const taken = new Set(multiplayer.people().map((p) => p.place));
    const free = SEATS.findIndex((_, i) => !taken.has(`bus:${van}:${i}`));
    if (free < 0) {
      hud.showToast('That shuttle is full. Another one is on its way.');
      return;
    }
    riding = { van, seat: free };
    player.startRide(() => seatPose(shuttle!.pose(van), free));
    hud.hideInfoCard();
    hud.showToast(`On board. Next stop: ${stopName(shuttle!.pose(van).next)}`);
  }

  /** Stopped: step off. Moving: skip ahead to the next stop, for anyone who would rather not sit through the drive. */
  function getOff() {
    const p = shuttle!.pose(riding!.van);
    const out = (call: number) => {
      const stop = shuttle!.line.calls[call].stop;
      const w = shuttle!.waits[stop];
      riding = null;
      world?.prime(w.x, w.z);
      player.endRide(w.x, w.z, w.yaw);
      hud.showToast(`You are at ${shuttle!.line.data.stops[stop].name}`);
    };
    if (p.atCall >= 0) out(p.atCall);
    else {
      const next = p.next;
      hud.fade(() => riding && out(next));
    }
  }

  function showStopCard(stop: number) {
    const s = shuttle!.line.data.stops[stop];
    const { wait } = shuttle!.line.soonest(stop, shuttle!.clock);
    hud.showCard(
      'BOW Shuttle stop',
      s.name,
      `In the game the next van is ${wait < 5 ? 'here now' : `about ${waitText(wait)} away`}. Vans come far more often here than in real life, and run all day. The loop is Wellesley campus center, Founders, Olin, Babson, Founders and back.`,
      `The real one: ${nextRealDeparture(stop)}, by Babson's 2025-26 timetable, the newest one we could read. Unverified: a newer Wellesley page may differ, and holidays are not known here. It is free with a college ID. The stop is documented; its exact curb, the streets driven and the van's look are our estimates.`
    );
  }
  const waitText = (s: number) => (s < 50 ? `${Math.max(5, Math.round(s / 5) * 5)} sec` : `${Math.max(1, Math.round(s / 60))} min`);

  const outdoorGroups = [terrain.group, buildings.group, olinInteriors.group, landscape.group, life.group, traditions.group, quests.group, visits.rings, ...(shuttle ? [shuttle.group] : [])];
  /** Olin's own detailed scene goes away when it is far behind the haze, so Wellesley doesn't pay for it. */
  let olinShown = true;
  function showOlin(on: boolean) {
    if (on === olinShown) return;
    olinShown = on;
    for (const g of [terrain.group, buildings.group, olinInteriors.group, landscape.group, life.group, traditions.group]) g.visible = on;
  }
  const shopDoor = campusData.landmarks.find((l) => l.id === 'ac');
  /** Where you come back out: on the O side of the MAC's west colonnade door, facing the O. */
  const shopDoorstep: [number, number] = [-55.5, -22.0];

  /** `theShop`: the hand-built Shop, as opposed to a building BuildingVisits draws. */
  function setIndoors(on: boolean, theShop = true) {
    indoors = on;
    for (const g of outdoorGroups) g.visible = !on;
    olinShown = !on;
    if (world) world.group.visible = !on;
    shop.group.visible = on && theShop;
    tour.group.visible = on && theShop;
    sky.setIndoor(on);
    syncLight();
    hud.setIndoorMap(on && theShop ? shop.plan : null);
    hud.setInteractPrompt(null);
    hud.hideInfoCard();
  }

  function enterShop(withTour: boolean) {
    hud.fade(() => {
      setIndoors(true);
      player.enterSpace(shop.space, shop.entry.x, shop.entry.z, shop.entry.yaw);
      tour.enter(withTour);
      if (shopDoor) {
        hud.markLandmarkDiscovered(shopDoor, true);
        life.markLandmarkDiscovered(shopDoor.id);
      }
      if (!withTour) hud.showToast('The Shop. Every door has a card; the way out is behind you.');
    });
  }

  /** Out of whatever building we are in, at once. */
  function leaveIndoors() {
    if (visits.inside || visits.olin) visits.leave(false);
    else if (indoors) leaveShop(false);
  }

  /** Back out to the O. `fade` dips to black on the way (skipped when fast travel is about to move you anyway). */
  function leaveShop(fade: boolean) {
    const out = () => {
      tour.leave();
      setIndoors(false);
      const [ox, oz] = campusData.ovalCenter;
      player.leaveSpace(shopDoorstep[0], shopDoorstep[1], Math.atan2(-(ox - shopDoorstep[0]), -(oz - shopDoorstep[1])));
    };
    if (fade) hud.fade(out);
    else out();
  }

  // Everything the player can bump into outdoors: Oliners, the rover, quest givers
  const obstacleList: DynamicObstacle[] = [];
  player.dynamicObstacles = () => {
    obstacleList.length = 0;
    if (indoors || visits.olin) return obstacleList;
    for (const o of life.getObstacles()) obstacleList.push(o);
    for (const o of quests.getObstacles()) obstacleList.push(o);
    if (shuttle && !riding) for (const o of shuttle.obstacles(player.position.x, player.position.z)) obstacleList.push(o);
    return obstacleList;
  };

  // Other players. Without a relay address (src/multiplayer/config.ts) this does nothing and there is no UI for it.
  const multiplayer = new Multiplayer({
    geo,
    player,
    scene,
    touch: touchDevice,
    adopt: (obj) => retro.adopt(obj, 'object'),
    toast: (msg) => hud.showToast(msg),
    seatAt: (place) => shuttle?.seatAt(place) ?? null,
  });
  const people = multiplayer.available
    ? new PeopleUI(uiRoot, hud, multiplayer, {
        isPlaying: () => playing && !paused,
        toast: (msg) => hud.showToast(msg),
        ui: (kind, opts) => sound.playUi(kind, { ...opts, volume: settings.state.uiVolume / 5 }),
      })
    : null;
  const frame: FrameState = { playing: false, paused: false, place: '', photoMode: false, retro: false, elapsed: 0 };
  const updateMultiplayer = (dt: number) => {
    frame.playing = playing;
    frame.paused = paused;
    frame.place = visits.inside || visits.olin ? visits.place : indoors ? 'shop' : riding ? `bus:${riding.van}:${riding.seat}` : '';
    frame.photoMode = hud.isPhotoMode();
    frame.retro = retro.enabled;
    frame.elapsed = elapsed;
    multiplayer.update(dt, camera, frame);
  };

  // Pause menu, Settings and the reset-hopper confirm (Esc, or the ❚❚ toolbar button)
  const pauseMenu = new PauseMenu(uiRoot, campusData, settings, {
    // Esc closes the say bar first, like the guide and the info card
    canOpen: () => playing && !hud.hasOpenOverlay() && !people?.isSayOpen(),
    onOpenChange: (open) => {
      paused = open;
      player.releaseInput();
      // A gameplay toast from before the pause would sit on top of the menu; menu toasts come after
      if (open) hud.hideToast();
      touch?.setVisible(playing && !open);
      // Let the Baja / scooter hum fade out while paused
      if (open) sound.updateMovement(0.016, 0, 'walk', false);
    },
    onOpenGuide: () => hud.toggleDrawer('landmarks'),
    // Absent when the build has no multiplayer server, which also leaves the row out of the menu
    onOpenPeople: people ? () => people.open() : undefined,
    onOpenWorld: () => hud.setWorldOpen(true),
    onPhotoMode: () => hud.togglePhotoMode(),
    onBackToTitle: () => {
      leaveIndoors();
      if (riding) {
        riding = null;
        player.endRide(player.position.x, player.position.z, player.yaw);
      }
      quests.quit();
      playing = false;
      touch?.setVisible(false);
      sound.updateMovement(0.016, 0, 'walk', false);
      hud.showSplash();
    },
    onResetHoppers: () => {
      life.resetHoppers();
      hud.resetHoppers();
    },
    getProgress: () => hud.getProgress(),
    getZone: () => hud.getZoneLabel(),
    isSoundOn: () => sound.isEnabled(),
    onToggleSound: () => {
      const on = sound.toggle();
      hud.syncSoundUI(on);
      return on;
    },
    say: (text) => hud.say(text),
    toast: (msg, action) => hud.showToast(msg, action),
    ui: (kind, opts) => sound.playUi(kind, { ...opts, volume: settings.state.uiVolume / 5 }),
  });

  // The campus never moves, so its grain is anchored to the world; everything else carries its own
  for (const g of [terrain.group, buildings.group, landscape.group, traditions.group]) retro.adopt(g, 'world');
  if (world) {
    world.onTile = (root) => retro.adopt(root, 'world');
    world.prime(player.position.x, player.position.z, 200);
    retro.adopt(world.group, 'world');
  }
  retro.adopt(scene, 'object');
  settings.subscribe((s) => {
    player.lookSensitivity = s.lookSensitivity / 5;
    player.invertY = s.invertY;
    hud.setKeyHintsAlways(s.keyHintsAlways);
    applyLook(s.graphics === 'ps2');
  });

  // Switching tabs or apps mid-walk pauses the game
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseMenu.open();
  });

  player.onVehicleChange = (mode) => {
    hud.syncVehicleUI(mode);
    touch?.syncVehicle(mode);
    if (playing) hud.showToast(travelTip(mode));
  };
  const travelTip = (mode: VehicleMode) => {
    const [jump, down] = touchDevice ? ['Up', 'Down'] : ['Space', 'F'];
    switch (mode) {
      case 'jetpack': return `Jet pack. Hold ${jump} to rise${touchDevice ? ' and' : ','} ${down} to sink.${touchDevice ? '' : ' Shift for speed.'}`;
      case 'web': return touchDevice ? 'Web swinging. Tap Swing to jump, hold it to swing, let go to fly.' : 'Web swinging. Hold Space to jump and swing, let go to fly.';
      case 'baja': return 'Olin Baja SAE buggy';
      case 'scooter': return 'Electric scooter';
      default: return 'On foot';
    }
  };
  player.onWeb = () => sound.playWeb();
  player.onWebMiss = () => hud.showToast('Nothing to swing from here. Head for a building or some trees.');
  player.onVehicleDenied = (why) => hud.showToast(why);
  player.onCameraChange = (mode) => {
    hud.syncCameraUI(mode);
    touch?.syncCamera(mode);
    if (playing) {
      const droneHow = touchDevice ? 'stick to fly, Jump to rise, Down to sink' : 'WASD + Space/F';
      const label = mode === 'drone' ? `Free Aerial Drone (${droneHow})` : mode === 'first' ? 'First-Person View' : 'Third-Person View';
      hud.showToast(`Camera: ${label}`);
    }
  };

  // Apply initial Golden Hour lighting to buildings & lamps
  syncLight();

  // Resize handler
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    retro.setSize(window.innerWidth, window.innerHeight);
  });

  // 5. Main 60fps Simulation Loop
  const clock = new THREE.Clock();
  let elapsed = 0;

  function computeCurrentZone(pos: THREE.Vector3): { zoneName: string; nearestLandmark: LandmarkData | null } {
    let bestLm: LandmarkData | null = null;
    let bestDist = Infinity;

    for (const lm of campusData.landmarks) {
      const d = Math.hypot(pos.x - lm.position[0], pos.z - lm.position[1]);
      if (d < lm.radius && d < bestDist) {
        bestDist = d;
        bestLm = lm;
      }
    }

    if (bestLm) return { zoneName: bestLm.name, nearestLandmark: bestLm };
    if (region) {
      if (pos.x < -2780) return { zoneName: 'Wellesley College', nearestLandmark: null };
      if (pos.z < -105 && pos.z > -790 && pos.x > -1030) return { zoneName: 'Babson College', nearestLandmark: null };
      if (pos.x < -380 || pos.z < -790 || pos.x > 480 || pos.z > 500) return { zoneName: 'Between campuses', nearestLandmark: null };
    }
    if (pos.z < -105) return { zoneName: 'Babson College Border', nearestLandmark: null };
    if (pos.x > 145) return { zoneName: 'Parcel B Campus Woods', nearestLandmark: null };
    if (pos.z > 250) return { zoneName: 'Olin Way Hillside', nearestLandmark: null };
    return { zoneName: 'Olin College Campus', nearestLandmark: null };
  }

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());

    // Paused: the scene stays on screen behind the menu but time stands still
    // (except for other players, who are real people and keep walking)
    if (shuttle) {
      shuttle.clockOffset = multiplayer.clockOffset;
      shuttle.update();
    }
    if (paused) {
      hud.tickToast(dt);
      updateMultiplayer(dt);
      draw();
      return;
    }
    elapsed += dt;

    player.update(dt, camera, playing, elapsed, sky.nightFactor);
    updateMultiplayer(dt);

    const focusPos = player.cameraMode === 'drone' ? player.dronePos : player.position;
    const camGround = indoors ? 0 : geo.getElevation(camera.position.x, camera.position.z);
    sky.update(dt, focusPos, indoors ? 0 : camera.position.y - camGround);
    retro.setMist(sky.mist, camGround, camera.position.y);

    // Inside the Shop nothing outdoors runs: the tour, the door cards and the floor plan take over
    if (visits.inside) {
      visits.update(player.position);
      if (playing) {
        sound.updateMovement(dt, Math.abs(player.speed), player.vehicleMode, player.grounded);
        hud.setInteractPrompt(visits.getPrompt());
        hud.update(dt, player.position, player.yaw, player.speed, 0, visits.zone, []);
      }
      draw();
      return;
    }
    if (indoors) {
      tour.update(dt, elapsed, player.position);
      if (playing) {
        sound.updateMovement(dt, Math.abs(player.speed), player.vehicleMode, player.grounded);
        hud.setInteractPrompt(tour.getPrompt());
        hud.update(dt, player.position, player.yaw, player.speed, 0, shop.roomAt(player.position.x, player.position.z), []);
      }
      draw();
      return;
    }

    world?.update(focusPos.x, focusPos.z);
    showOlin(Math.hypot(focusPos.x, focusPos.z) < (olinShown ? 1500 : 1350));

    olinInteriors.update(dt, camera.position, sky.nightFactor, visits.olin);
    if (visits.olin) visits.update(player.position);
    landscape.update(elapsed, sky.nightFactor);
    traditions.update(elapsed);
    quests.update(dt, elapsed, player.position, playing);

    life.update(
      dt,
      elapsed,
      player.position,
      (hopper) => {
        hud.markHopperCollected(hopper);
        sound.playHopperPickup();
      },
      playing ? player.collisionRadius : 0
    );

    if (playing) {
      sound.updateMovement(dt, Math.abs(player.speed), player.vehicleMode, player.grounded);

      const { zoneName, nearestLandmark } = computeCurrentZone(player.position);
      // On a roof or in the air, nothing at ground level is within reach
      const aloft = !riding && player.position.y > geo.getElevation(player.position.x, player.position.z) + 3.2;

      // Auto-discover landmark on arrival!
      if (nearestLandmark && !hud.hasDiscoveredLandmark(nearestLandmark.id)) {
        hud.markLandmarkDiscovered(nearestLandmark);
        life.markLandmarkDiscovered(nearestLandmark.id);
        sound.playDiscoveryChime();
      }

      // Walking up to a tradition's set piece discovers it
      const nearTradition = traditions.getTraditionAt(player.position.x, player.position.z);
      if (nearTradition && !hud.hasDiscoveredTradition(nearTradition.id)) {
        hud.markTraditionDiscovered(nearTradition);
        traditions.markDiscovered(nearTradition.id);
        sound.playDiscoveryChime();
      }

      // Inside one of Olin's buildings: the rooms and the way out take the prompt
      if (visits.olin) {
        activeNPCTarget = activeTraditionTarget = activeLandmarkTarget = null;
        activeVan = activeStop = -1;
        activeDoor = null;
        hud.setInteractPrompt(touchDevice || settings.state.showPrompts ? visits.getPrompt() : null);
        hud.setRiding(false);
        hud.update(dt, focusPos, player.yaw, player.speed, geo.getAbsoluteElevationMeters(focusPos.x, focusPos.z), visits.zone, life.getUncollectedHoppers());
        draw();
        return;
      }

      // Context interaction prompt (NPC first, then the tradition you're standing at, then the landmark)
      let nearNPC = life.getNearestNPC(player.position, 5.2);
      activeTraditionTarget = nearTradition;
      activeLandmarkTarget = nearestLandmark;
      activeVan = shuttle && player.vehicleMode === 'walk' ? shuttle.boardable(player.position.x, player.position.z) : -1;
      activeStop = shuttle ? shuttle.stopAt(player.position.x, player.position.z) : -1;
      activeDoor = visits.doorAt(player.position.x, player.position.z);
      // Standing on a door's ring, or beside a waiting van, a passer-by must not take the E key
      if (activeVan >= 0 || (activeDoor?.spec && Math.hypot(activeDoor.out[0] - player.position.x, activeDoor.out[1] - player.position.z) < 1.6)) nearNPC = null;
      activeNPCTarget = nearNPC;
      const van = riding ? shuttle!.pose(riding.van) : null;
      if (aloft) {
        activeNPCTarget = nearNPC = activeDoor = activeTraditionTarget = activeLandmarkTarget = null;
        activeVan = activeStop = -1;
      }
      if (quests.isRunning()) {
        activeDoor = null;
        activeVan = activeStop = -1;
      }

      const questPrompt = van || aloft ? null : quests.getPrompt();
      if (van) {
        hud.setInteractPrompt(van.atCall >= 0 ? `Get off at ${stopName(van.atCall)}` : `Skip ahead to ${stopName(van.next)}`);
      } else if (questPrompt) {
        hud.setInteractPrompt(questPrompt);
      } else if (quests.isRunning()) {
        // Mid-quest the markers do the talking; no "Inspect" prompts popping up as you race past
        hud.setInteractPrompt(null);
      } else if (nearNPC) {
        hud.setInteractPrompt(`Talk to ${nearNPC.name}`);
      } else if (activeVan >= 0) {
        hud.setInteractPrompt(`Board the shuttle to ${stopName(shuttle!.pose(activeVan).next)}`);
      } else if (activeStop >= 0) {
        hud.setInteractPrompt(`Shuttle stop: next van in ${waitText(shuttle!.line.soonest(activeStop, shuttle!.clock).wait)}`);
      } else if (activeDoor) {
        hud.setInteractPrompt(visits.doorPrompt(activeDoor));
      } else if (nearTradition && !aloft) {
        hud.setInteractPrompt(`Learn about ${nearTradition.name}`);
      } else if (nearestLandmark && !aloft) {
        hud.setInteractPrompt(`Inspect ${nearestLandmark.shortName}`);
      } else {
        hud.setInteractPrompt(null);
      }
      // Settings can hide prompts on desktop (E still works); on touch they're the only way to interact
      if (!touchDevice && !settings.state.showPrompts && !questPrompt) hud.setInteractPrompt(null);

      const absElev = geo.getAbsoluteElevationMeters(focusPos.x, focusPos.z);
      hud.setRiding(!!van);
      hud.update(dt, focusPos, player.cameraMode === 'drone' ? player.camYaw : player.yaw, van ? van.speed : player.speed, absElev, van ? 'BOW Shuttle' : zoneName, life.getUncollectedHoppers());
    }

    draw();
  }

  // Dev-only screenshot hook: ?shot=x,z,lookX,lookZ[,pitch]&time=day&season=winter&hud=0
  if (import.meta.env.DEV) {
    // Handles for automated play-testing from the browser console (never in a production build)
    // The bake's input: `await __sim.bakeDump()` from a script, or ?bake=dump to download it
    const worldGroups = { terrain: terrain.group, buildings: buildings.group, landscape: landscape.group };
    const bakeDump = () => import('./scene/bakeDump').then((m) => m.dumpForBake(worldGroups));
    if (bakeArg === 'dump') void import('./scene/bakeDump').then((m) => m.downloadBakeDump(worldGroups));
    (window as unknown as { __sim: unknown }).__sim = { player, hud, sky, life, traditions, scene, camera, renderer, geo, settings, quests, tour, shop, enterShop, leaveShop, retro, multiplayer, people, world, visits, olinInteriors, shuttle, doors, board, bakedShading, bakeDump, worldGroups };
    const q = new URLSearchParams(location.search);
    const shot = q.get('shot');
    if (shot) {
      const [x, z, lx, lz, pitch] = shot.split(',').map(Number);
      (document.getElementById('start-btn') as HTMLButtonElement | null)?.click();
      const t = q.get('time');
      if (t) {
        applyTime(t as TimePreset);
        hud.syncTimeUI(t as TimePreset);
      }
      // &gfx=standard|ps2 overrides the saved graphics style for this page load
      const gfx = q.get('gfx');
      if (gfx) applyLook(gfx === 'ps2');
      const season = q.get('season');
      if (season) {
        applySeason(season as SeasonPreset);
        hud.syncSeasonUI(season as SeasonPreset);
      }
      world?.prime(x, z, 600);
      player.teleport(x, z, lx, lz);
      if (!Number.isNaN(pitch) && pitch !== undefined) player.camPitch = pitch;
      // &drone=x,y,z,yaw,pitch puts the free-flying camera at an exact spot (for architecture shots)
      const drone = q.get('drone');
      if (drone) {
        const [dx, dy, dz, yaw, dp] = drone.split(',').map(Number);
        player.setCameraMode('drone');
        player.dronePos.set(dx, dy, dz);
        player.camYaw = yaw;
        player.camPitch = dp;
      }
      if (q.get('hud') === '0') uiRoot.style.display = 'none';
      // &vehicle=scooter|baja, &cam=distance,pitch[,yawOffset] for close-ups of the rider
      const veh = q.get('vehicle');
      if (veh) player.setVehicleMode(veh as Parameters<typeof player.setVehicleMode>[0]);
      const cam = q.get('cam');
      if (cam) {
        const [cd, cp, cyo] = cam.split(',').map(Number);
        player.camDistance = cd;
        if (!Number.isNaN(cp)) player.camPitch = cp;
        if (!Number.isNaN(cyo) && cyo !== undefined) player.camYaw += cyo;
      }
      // &stats=1 overlays draw calls and triangles, plus each landmark's own triangle and mesh count
      if (q.get('stats') === '1') {
        setTimeout(() => {
          const tri = (o: THREE.Object3D) => {
            let t = 0;
            let meshes = 0;
            o.traverse((c) => {
              const m = c as THREE.Mesh;
              if (!m.isMesh || !m.geometry) return;
              meshes++;
              const g = m.geometry;
              const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
              t += n * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1);
            });
            return `${Math.round(t)} tris / ${meshes} meshes`;
          };
          const lines = [`frame: ${renderer.info.render.calls} calls, ${renderer.info.render.triangles} tris, glErr ${renderer.getContext().getError()}`];
          buildings.group.children.forEach((c) => c.userData.landmark && lines.push(`${c.userData.landmark}: ${tri(c)}`));
          const el = document.createElement('pre');
          el.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99;background:#000c;color:#fff;font:12px monospace;padding:6px;margin:0';
          el.textContent = lines.join('\n');
          document.body.appendChild(el);
        }, 4000);
      }
      const drawer = q.get('drawer');
      if (drawer) hud.toggleDrawer(drawer as 'landmarks' | 'traditions' | 'hoppers');
      const card = q.get('card');
      const lm = card ? campusData.landmarks.find((l) => l.id === card) : undefined;
      if (lm) hud.showLandmarkCard(lm);
      const trad = card ? campusData.traditions.find((t) => t.id === card) : undefined;
      if (trad) hud.showTraditionCard(trad);
      // &quest=id starts a quest with its brief skipped; &shop=1 walks into the Shop, &shop=tour with the guide
      const questId = q.get('quest');
      if (questId) quests.debugStart(questId);
      const shopArg = q.get('shop');
      if (shopArg) enterShop(shopArg === 'tour');
      // &inside=<building id>[:floor] walks into a building
      const [insideId, insideFloor] = (q.get('inside') ?? '').split(':');
      const inDoor = doors.find((d) => d.id === insideId && d.spec);
      if (inDoor) visits.enter(inDoor, insideFloor ? Number(insideFloor) : undefined);
      if (q.get('world') === '1') (document.getElementById('more-btn') as HTMLButtonElement | null)?.click();
      // &mp=1 goes online at once (&name=Ada to pick a name); &people=1 opens the People panel, &say=1 the say bar
      if (q.get('mp') === '1') {
        const name = q.get('name');
        if (name) multiplayer.setName(name);
        multiplayer.goOnline();
      }
      if (q.get('people') === '1') people?.open();
      if (q.get('say') === '1') setTimeout(() => people?.openSay(), 1500);
      const menu = q.get('menu');
      if (menu) setTimeout(() => pauseMenu.devOpen(menu as 'pause' | 'settings' | 'confirm', q.get('tab') ?? undefined), 300);
    }
  }

  animate();
}

// Wait for the web fonts so canvas-drawn signs and banners use them
// and for the ground, roads and buildings of the wider world; without them the game is Olin alone, as before
void Promise.all([
  document.fonts.ready.catch(() => null),
  loadRegion().catch((err) => {
    console.error('Babson and Wellesley could not be loaded; playing on the Olin campus only', err);
    return null;
  }),
]).then(([, region]) => init(region));
