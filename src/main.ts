import * as THREE from 'three';
import './style.css';
import rawCampusData from './data/campusData.json';
import type { CampusData, LandmarkData, TraditionData } from './types';
import { CampusGeo } from './scene/geo';
import { SkyAndLighting } from './scene/skyAndLighting';
import { CampusTerrain } from './scene/terrain';
import { CampusBuildings } from './scene/buildings';
import { CampusLandscape } from './scene/pathsAndLandscape';
import { CampusTraditions } from './scene/traditions';
import { PlayerController } from './gameplay/player';
import { CampusLife, type CampusNPC } from './gameplay/npcsAndProps';
import { SoundEngine } from './gameplay/audio';
import { CampusHUD } from './ui/hud';
import { TouchControls, isTouchDevice } from './ui/touchControls';
import { PauseMenu } from './ui/pauseMenu';
import { Settings } from './ui/settings';
// hi sa
const campusData = rawCampusData as unknown as CampusData;

function init() {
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
  const geo = new CampusGeo(campusData);
  const sky = new SkyAndLighting(scene, renderer);
  if (touchDevice) sky.sun.shadow.mapSize.set(1024, 1024);
  const terrain = new CampusTerrain(geo);
  const buildings = new CampusBuildings(geo);
  const landscape = new CampusLandscape(geo);
  const life = new CampusLife(geo);
  const traditions = new CampusTraditions(geo);
  const sound = new SoundEngine();

  scene.add(terrain.group, buildings.group, landscape.group, life.group, traditions.group);

  // 3. Player & Vehicles
  const player = new PlayerController(geo, renderer.domElement);
  scene.add(player.root);
  player.dynamicObstacles = () => life.getObstacles();

  let playing = false;
  let paused = false;
  const settings = new Settings();
  let signsVisible = true;
  let activeLandmarkTarget: LandmarkData | null = null;
  let activeNPCTarget: CampusNPC | null = null;
  let activeTraditionTarget: TraditionData | null = null;

  const triggerInteract = () => {
    if (activeNPCTarget) {
      hud.showNPCDialogue(activeNPCTarget);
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
      // Mark The Oval discovered silently on arrival
      const oval = campusData.landmarks.find((l) => l.id === 'oval');
      if (oval) {
        hud.markLandmarkDiscovered(oval, true);
        life.markLandmarkDiscovered(oval.id);
      }
    },
    onTimeChange: (preset) => {
      sky.setPreset(preset);
      buildings.setNightFactor(sky.nightFactor);
      landscape.setNightFactor(sky.nightFactor);
      traditions.setNightFactor(sky.nightFactor);
      player.setNightFactor(sky.nightFactor);
    },
    onSeasonChange: (season) => {
      terrain.setSeason(season);
      buildings.setSeason(season);
      landscape.setSeason(season);
      traditions.setSeason(season);
    },
    onVehicleChange: (mode) => {
      player.setVehicleMode(mode);
    },
    onCameraChange: (mode) => {
      player.setCameraMode(mode);
    },
    onTeleport: (x, z, lx, lz) => {
      player.teleport(x, z, lx, lz);
    },
    onToggleSound: () => sound.toggle(),
    onToggleSigns: () => {
      signsVisible = !signsVisible;
      buildings.setSignsVisible(signsVisible);
      return signsVisible;
    },
    onInteractClick: triggerInteract,
    onPause: () => pauseMenu.open(),
    onOpenSettings: () => pauseMenu.openSettings(),
  });

  // After the HUD: it replaces ui-root's contents when it renders
  const touch = touchDevice ? new TouchControls(uiRoot, player) : null;

  // Pause menu, Settings and the reset-hopper confirm (Esc, or the ❚❚ toolbar button)
  const pauseMenu = new PauseMenu(uiRoot, campusData, settings, {
    canOpen: () => playing && !hud.hasOpenOverlay(),
    onOpenChange: (open) => {
      paused = open;
      player.releaseInput();
      // A gameplay toast from before the pause would sit on top of the menu; menu toasts come after
      if (open) hud.hideToast();
      touch?.setVisible(playing && !open);
      // Let the Baja / longboard hum fade out while paused
      if (open) sound.updateMovement(0.016, 0, 'walk', false);
    },
    onOpenGuide: () => hud.toggleDrawer('landmarks'),
    onPhotoMode: () => hud.togglePhotoMode(),
    onBackToTitle: () => {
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
    toast: (msg) => hud.showToast(msg),
    ui: (kind, opts) => sound.playUi(kind, { ...opts, volume: settings.state.uiVolume / 5 }),
  });

  settings.subscribe((s) => {
    player.lookSensitivity = s.lookSensitivity / 5;
    player.invertY = s.invertY;
    hud.setKeyHintsAlways(s.keyHintsAlways);
  });

  // Switching tabs or apps mid-walk pauses the game
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseMenu.open();
  });

  player.onVehicleChange = (mode) => {
    hud.syncVehicleUI(mode);
    const label = mode === 'baja' ? 'Olin Baja SAE Buggy' : mode === 'longboard' ? 'Electric Longboard' : 'On Foot';
    if (playing) hud.showToast(`Mode: ${label}`);
  };
  player.onCameraChange = (mode) => {
    hud.syncCameraUI(mode);
    touch?.syncCamera(mode);
    if (playing) {
      const label = mode === 'drone' ? 'Free Aerial Drone (WASD + Space/F)' : mode === 'first' ? 'First-Person View' : 'Third-Person View';
      hud.showToast(`Camera: ${label}`);
    }
  };

  // Apply initial Golden Hour lighting to buildings & lamps
  buildings.setNightFactor(sky.nightFactor);
  landscape.setNightFactor(sky.nightFactor);
  traditions.setNightFactor(sky.nightFactor);

  // Resize handler
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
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
    if (pos.z < -105) return { zoneName: 'Babson College Border', nearestLandmark: null };
    if (pos.x > 145) return { zoneName: 'Parcel B Campus Woods', nearestLandmark: null };
    if (pos.z > 250) return { zoneName: 'Olin Way Hillside', nearestLandmark: null };
    return { zoneName: 'Olin College Campus', nearestLandmark: null };
  }

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());

    // Paused: the scene stays on screen behind the menu but time stands still
    if (paused) {
      hud.tickToast(dt);
      renderer.render(scene, camera);
      return;
    }
    elapsed += dt;

    player.update(dt, camera, playing, elapsed, sky.nightFactor);

    const focusPos = player.cameraMode === 'drone' ? player.dronePos : player.position;
    sky.update(dt, focusPos);
    landscape.update(elapsed, sky.nightFactor);
    traditions.update(elapsed);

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

      // Context interaction prompt (NPC first, then the tradition you're standing at, then the landmark)
      const nearNPC = life.getNearestNPC(player.position, 5.2);
      activeNPCTarget = nearNPC;
      activeTraditionTarget = nearTradition;
      activeLandmarkTarget = nearestLandmark;

      if (nearNPC) {
        hud.setInteractPrompt(`Talk to ${nearNPC.name}`);
      } else if (nearTradition) {
        hud.setInteractPrompt(`Learn about ${nearTradition.name}`);
      } else if (nearestLandmark) {
        hud.setInteractPrompt(`Inspect ${nearestLandmark.shortName}`);
      } else {
        hud.setInteractPrompt(null);
      }
      // Settings can hide prompts on desktop (E still works); on touch they're the only way to interact
      if (!touchDevice && !settings.state.showPrompts) hud.setInteractPrompt(null);

      const absElev = geo.getAbsoluteElevationMeters(focusPos.x, focusPos.z);
      hud.update(dt, focusPos, player.cameraMode === 'drone' ? player.camYaw : player.yaw, player.speed, absElev, zoneName, life.getUncollectedHoppers());
    }

    renderer.render(scene, camera);
  }

  // Dev-only screenshot hook: ?shot=x,z,lookX,lookZ[,pitch]&time=day&season=winter&hud=0
  if (import.meta.env.DEV) {
    const q = new URLSearchParams(location.search);
    const shot = q.get('shot');
    if (shot) {
      const [x, z, lx, lz, pitch] = shot.split(',').map(Number);
      (document.getElementById('start-btn') as HTMLButtonElement | null)?.click();
      const t = q.get('time');
      if (t) {
        sky.setPreset(t as Parameters<typeof sky.setPreset>[0]);
        buildings.setNightFactor(sky.nightFactor);
        landscape.setNightFactor(sky.nightFactor);
        traditions.setNightFactor(sky.nightFactor);
      }
      const season = q.get('season');
      if (season) {
        const s = season as Parameters<typeof terrain.setSeason>[0];
        terrain.setSeason(s);
        buildings.setSeason(s);
        landscape.setSeason(s);
        traditions.setSeason(s);
      }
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
      if (q.get('world') === '1') (document.getElementById('more-btn') as HTMLButtonElement | null)?.click();
      const menu = q.get('menu');
      if (menu) setTimeout(() => pauseMenu.devOpen(menu as 'pause' | 'settings' | 'confirm', q.get('tab') ?? undefined), 300);
    }
  }

  animate();
}

// Wait for the web fonts so canvas-drawn signs and banners use them
document.fonts.ready.then(init, init);
