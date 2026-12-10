import * as THREE from 'three';
import './style.css';
import rawCampusData from './data/campusData.json';
import type { CampusData, LandmarkData } from './types';
import { CampusGeo } from './scene/geo';
import { SkyAndLighting } from './scene/skyAndLighting';
import { CampusTerrain } from './scene/terrain';
import { CampusBuildings } from './scene/buildings';
import { CampusLandscape } from './scene/pathsAndLandscape';
import { PlayerController } from './gameplay/player';
import { CampusLife, type CampusNPC } from './gameplay/npcsAndProps';
import { SoundEngine } from './gameplay/audio';
import { CampusHUD } from './ui/hud';

const campusData = rawCampusData as unknown as CampusData;

function init() {
  const canvasRoot = document.getElementById('canvas-root')!;
  const uiRoot = document.getElementById('ui-root')!;

  // 1. Renderer & Scene
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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
  const terrain = new CampusTerrain(geo);
  const buildings = new CampusBuildings(geo);
  const landscape = new CampusLandscape(geo);
  const life = new CampusLife(geo);
  const sound = new SoundEngine();

  scene.add(terrain.group, buildings.group, landscape.group, life.group);

  // 3. Player & Vehicles
  const player = new PlayerController(geo, renderer.domElement);
  scene.add(player.root);

  let playing = false;
  let signsVisible = true;
  let activeLandmarkTarget: LandmarkData | null = null;
  let activeNPCTarget: CampusNPC | null = null;

  const triggerInteract = () => {
    if (activeNPCTarget) {
      hud.showNPCDialogue(activeNPCTarget);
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
      player.setNightFactor(sky.nightFactor);
    },
    onSeasonChange: (season) => {
      terrain.setSeason(season);
      buildings.setSeason(season);
      landscape.setSeason(season);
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
  });

  player.onVehicleChange = (mode) => {
    hud.syncVehicleUI(mode);
    const label = mode === 'baja' ? 'Olin Baja SAE Buggy' : mode === 'longboard' ? 'Electric Longboard' : 'On Foot';
    if (playing) hud.showToast(`Mode: ${label}`);
  };
  player.onCameraChange = (mode) => {
    hud.syncCameraUI(mode);
    if (playing) {
      const label = mode === 'drone' ? 'Free Aerial Drone (WASD + Space/F)' : mode === 'first' ? 'First-Person View' : 'Third-Person View';
      hud.showToast(`Camera: ${label}`);
    }
  };

  // Apply initial Golden Hour lighting to buildings & lamps
  buildings.setNightFactor(sky.nightFactor);
  landscape.setNightFactor(sky.nightFactor);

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
    elapsed += dt;

    player.update(dt, camera, playing, elapsed, sky.nightFactor);

    const focusPos = player.cameraMode === 'drone' ? player.dronePos : player.position;
    sky.update(dt, focusPos);
    landscape.update(elapsed, sky.nightFactor);

    life.update(dt, elapsed, player.position, (hopper) => {
      hud.markHopperCollected(hopper);
      sound.playHopperPickup();
    });

    if (playing) {
      sound.updateMovement(dt, Math.abs(player.speed), player.vehicleMode, player.grounded);

      const { zoneName, nearestLandmark } = computeCurrentZone(player.position);

      // Auto-discover landmark on arrival!
      if (nearestLandmark && !hud.hasDiscoveredLandmark(nearestLandmark.id)) {
        hud.markLandmarkDiscovered(nearestLandmark);
        life.markLandmarkDiscovered(nearestLandmark.id);
        sound.playDiscoveryChime();
      }

      // Context interaction prompt (NPC takes priority if close, else Landmark inspect)
      const nearNPC = life.getNearestNPC(player.position, 5.2);
      activeNPCTarget = nearNPC;
      activeLandmarkTarget = nearestLandmark;

      if (nearNPC) {
        hud.setInteractPrompt(`Talk to ${nearNPC.name}`);
      } else if (nearestLandmark) {
        hud.setInteractPrompt(`Inspect ${nearestLandmark.shortName}`);
      } else {
        hud.setInteractPrompt(null);
      }

      const absElev = geo.getAbsoluteElevationMeters(focusPos.x, focusPos.z);
      hud.update(dt, focusPos, player.cameraMode === 'drone' ? player.camYaw : player.yaw, player.speed, absElev, zoneName, life.getUncollectedHoppers());
    }

    renderer.render(scene, camera);
  }

  animate();
}

init();
