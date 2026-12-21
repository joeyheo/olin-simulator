import * as THREE from 'three';
import type { CameraMode, DynamicObstacle, VehicleMode } from '../types';
import { CampusGeo } from '../scene/geo';
import { buildCharacter, PLAYER_LOOK, poseCheer, poseIdle, poseScooter, poseSeated, poseThrow, poseWalk, type CharacterRig } from './characters';

/**
 * Somewhere other than the open campus that the player can walk around in (the Shop inside the
 * MAC). While one is set, it answers the questions the terrain normally answers.
 */
export interface MoveSpace {
  /** Floor height under (x, z). */
  floorY(x: number, z: number): number;
  /** Push a circle of `radius` out of walls and furniture. */
  resolve(x: number, z: number, radius: number): { x: number; z: number; collided: boolean };
  /** Pull the third-person camera in until nothing stands between it and the player. Edits `cam`. */
  clampCamera(pivot: THREE.Vector3, cam: THREE.Vector3): void;
  /** The longest third-person camera distance that works in here. */
  maxCamDistance: number;
}

export class PlayerController {
  public readonly root = new THREE.Group();
  public position = new THREE.Vector3();
  public yaw = 0; // Direction facing (radians, 0 = -Z North)
  public speed = 0;
  public grounded = true;
  public vehicleMode: VehicleMode = 'walk';
  public cameraMode: CameraMode = 'third';

  // Camera orbit state
  public camYaw = 0.42;
  public camPitch = 0.28;
  public camDistance = 13.5;

  // Drone free-cam position
  public dronePos = new THREE.Vector3(22, 52, 130);

  /** On-screen touch controls: analog stick (-1..1) and held buttons */
  public readonly touchInput = { forward: 0, strafe: 0, jump: false, sprint: false, down: false };

  /** Indoors (the Shop): walls, floor and camera limits come from here instead of the terrain. */
  public space: MoveSpace | null = null;
  /** Lets a quest veto a change of wheels; return why not, or null to allow it. */
  public vehicleGuard: (mode: VehicleMode) => string | null = () => null;
  /** Freezes movement and looking (dialogue, a quest banner). */
  public frozen = false;

  // Key state
  private keys = new Set<string>();
  /** Look speed multiplier from Settings (1 = original feel) */
  public lookSensitivity = 1;
  /** Settings: drag up to look down */
  public invertY = false;
  /** Moving things the player can bump into (NPCs, the rover); wired up by main. */
  public dynamicObstacles: () => readonly DynamicObstacle[] = () => [];
  private dragging = false;
  private dragPointerId: number | null = null;
  /** Touch pointers on the canvas, for one-finger look and two-finger pinch zoom */
  private canvasTouches = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLocked = false;
  private vy = 0;
  private walkCycle = 0;
  private moveDir = new THREE.Vector3();
  private steerAngle = 0;
  private lean = 0;
  private throwT = 1;
  private cheerUntil = 0;
  private geo: CampusGeo;

  // Visual sub-meshes
  private studentGroup!: THREE.Group;
  private rig!: CharacterRig;
  private carryMount!: THREE.Group;
  private scooterGroup!: THREE.Group;
  private scooterWheels: THREE.Mesh[] = [];
  private scooterSteer!: THREE.Group;
  private bajaGroup!: THREE.Group;
  private bajaWheels: THREE.Mesh[] = [];
  private bajaHeadlights: THREE.SpotLight[] = [];

  public onInteract?: () => void;
  public onVehicleChange?: (mode: VehicleMode) => void;
  public onCameraChange?: (mode: CameraMode) => void;
  /** A change of wheels was refused (indoors, or a quest needs what you are on). */
  public onVehicleDenied?: (reason: string) => void;

  constructor(geo: CampusGeo, domElement: HTMLElement) {
    this.geo = geo;
    // Start on the south rim of The Oval (between Milas Hall and the Campus Center),
    // looking across the lawn toward the Academic Center.
    const [ovalX, ovalZ] = geo.data.ovalCenter;
    const startX = ovalX + 18.0;
    const startZ = ovalZ + 28.0;
    const startY = geo.getElevation(startX, startZ);
    this.position.set(startX, startY, startZ);
    const startYaw = Math.atan2(-(ovalX - 10 - startX), -(ovalZ - 8 - startZ));
    this.yaw = startYaw;
    this.camYaw = startYaw;
    this.camPitch = 0.23;
    this.dronePos.set(ovalX, 52, ovalZ + 80);

    this.buildCharacterAndVehicles();
    this.root.position.copy(this.position);
    this.bindInputs(domElement);
  }

  private buildCharacterAndVehicles() {
    // 1. The student: a low-poly Oliner in a faded navy hoodie, jeans and canvas sneakers, pack on their back
    // In the PS2 look the player wears the film's dark navy hoodie and dark jeans
    this.rig = buildCharacter(PLAYER_LOOK, { deepen: 1.7 });
    this.studentGroup = this.rig.root;
    // Whatever a quest hands the player rides on top of the pack, so it works on foot, on the scooter and in the Baja
    this.carryMount = new THREE.Group();
    this.carryMount.position.set(0, 0.66, 0.2);
    this.rig.hips.add(this.carryMount);
    this.root.rotation.order = 'YXZ'; // yaw first, then lean into turns
    this.root.add(this.studentGroup);

    // 2. Electric scooter: Olin-blue stem and deck, grip tape, a headlight and the old board's blue underglow
    this.scooterGroup = new THREE.Group();
    const frameBlue = new THREE.MeshStandardMaterial({ color: '#009bdf', roughness: 0.4, metalness: 0.45 });
    const gripMat = new THREE.MeshStandardMaterial({ color: '#20242a', roughness: 0.92 });
    const tire = new THREE.MeshStandardMaterial({ color: '#191b1f', roughness: 0.9 });
    const hub = new THREE.MeshStandardMaterial({ color: '#d5dbe2', roughness: 0.35, metalness: 0.7 });
    const glowMat = new THREE.MeshBasicMaterial({ color: '#29a8ff' });
    const lampMat = new THREE.MeshBasicMaterial({ color: '#fff6d8' });
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = this.scooterGroup, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = shadow;
      parent.add(m);
      return m;
    };
    const tubeBetween = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, parent: THREE.Object3D) => {
      const dir = new THREE.Vector3().subVectors(b, a);
      const m = part(new THREE.CylinderGeometry(r, r, dir.length(), 8), mat, parent);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      return m;
    };

    part(new THREE.BoxGeometry(0.17, 0.045, 0.66), frameBlue).position.set(0, 0.135, 0.02);
    part(new THREE.BoxGeometry(0.15, 0.012, 0.52), gripMat, this.scooterGroup, false).position.set(0, 0.164, 0.03);
    part(new THREE.BoxGeometry(0.13, 0.05, 0.42), gripMat, this.scooterGroup, false).position.set(0, 0.095, 0.03);
    part(new THREE.BoxGeometry(0.14, 0.012, 0.5), glowMat, this.scooterGroup, false).position.set(0, 0.066, 0.03);
    // Rear fender and tail light
    const fender = part(new THREE.BoxGeometry(0.075, 0.014, 0.24), frameBlue);
    fender.position.set(0, 0.245, 0.4);
    fender.rotation.x = 0.28;
    part(new THREE.BoxGeometry(0.05, 0.025, 0.012), new THREE.MeshBasicMaterial({ color: '#ff4b3a' }), this.scooterGroup, false).position.set(0, 0.215, 0.522);
    // Neck from the deck up to the steering head
    tubeBetween(new THREE.Vector3(0, 0.14, -0.3), new THREE.Vector3(0, 0.3, -0.455), 0.03, frameBlue, this.scooterGroup);

    // Everything that turns with the bars: stem, handlebar, fork and the front wheel
    this.scooterSteer = new THREE.Group();
    this.scooterSteer.position.set(0, 0, -0.47);
    this.scooterGroup.add(this.scooterSteer);
    // The bar sits at the standing rider's waist (about 1.1 m above the deck)
    const BAR_Y = 1.27;
    tubeBetween(new THREE.Vector3(0, 0.24, -0.02), new THREE.Vector3(0, BAR_Y, 0.07), 0.022, frameBlue, this.scooterSteer);
    const bar = part(new THREE.CylinderGeometry(0.017, 0.017, 0.52, 8), hub, this.scooterSteer);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, BAR_Y, 0.07);
    for (const sx of [-0.21, 0.21]) {
      const g = part(new THREE.CylinderGeometry(0.023, 0.023, 0.11, 8), gripMat, this.scooterSteer, false);
      g.rotation.z = Math.PI / 2;
      g.position.set(sx, BAR_Y, 0.07);
      tubeBetween(new THREE.Vector3(sx * 0.19, 0.26, -0.02), new THREE.Vector3(sx * 0.19, 0.115, -0.05), 0.012, hub, this.scooterSteer);
    }
    part(new THREE.BoxGeometry(0.09, 0.05, 0.035), gripMat, this.scooterSteer, false).position.set(0, BAR_Y + 0.01, 0.05);
    part(new THREE.BoxGeometry(0.06, 0.04, 0.02), lampMat, this.scooterSteer, false).position.set(0, 1.08, 0.035);

    const wheelGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.05, 14).rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.056, 8).rotateZ(Math.PI / 2);
    const front = part(wheelGeo, tire, this.scooterSteer);
    front.position.set(0, 0.115, -0.05);
    front.add(new THREE.Mesh(hubGeo, hub));
    const rear = part(wheelGeo, tire);
    rear.position.set(0, 0.115, 0.4);
    rear.add(new THREE.Mesh(hubGeo, hub));
    this.scooterWheels.push(front, rear);

    this.scooterGroup.visible = false;
    this.root.add(this.scooterGroup);

    // 3. Olin Baja SAE Off-Road Buggy! (Tubular roll cage, knobby tires, headlights)
    this.bajaGroup = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: '#009bdf', roughness: 0.35, metalness: 0.65 });
    const panelMat = new THREE.MeshStandardMaterial({ color: '#f4b41a', roughness: 0.42, metalness: 0.2 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: '#262b31', roughness: 0.55, metalness: 0.5 });
    const tireMat = new THREE.MeshStandardMaterial({ color: '#1b1e22', roughness: 0.92 });
    const rimMat = new THREE.MeshStandardMaterial({ color: '#c4cdd6', roughness: 0.35, metalness: 0.7 });

    // Lower chassis tub & nose cone
    const tub = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.42, 2.35), darkMetal);
    tub.position.set(0, 0.62, 0.05);
    tub.castShadow = true;
    this.bajaGroup.add(tub);

    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.38, 1.05), panelMat);
    nose.position.set(0, 0.72, -1.05);
    nose.rotation.x = 0.22;
    nose.castShadow = true;
    this.bajaGroup.add(nose);

    // Side body panels
    for (const sx of [-0.6, 0.6]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 1.45), panelMat);
      side.position.set(sx, 0.75, 0.05);
      this.bajaGroup.add(side);
    }

    // Rear engine bay + spoiler wing
    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.52, 0.75), darkMetal);
    engine.position.set(0, 0.92, 0.95);
    this.bajaGroup.add(engine);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.08, 0.38), frameMat);
    wing.position.set(0, 1.72, 1.15);
    wing.rotation.x = -0.18;
    wing.castShadow = true;
    this.bajaGroup.add(wing);

    // Tubular Olin Blue Roll Cage!
    const addBar = (a: THREE.Vector3, b: THREE.Vector3, radius = 0.048) => {
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 8), frameMat);
      bar.position.copy(a).add(b).multiplyScalar(0.5);
      bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      bar.castShadow = true;
      this.bajaGroup.add(bar);
    };

    const flBot = new THREE.Vector3(-0.52, 0.85, -0.78);
    const frBot = new THREE.Vector3(0.52, 0.85, -0.78);
    const flTop = new THREE.Vector3(-0.46, 1.68, -0.22);
    const frTop = new THREE.Vector3(0.46, 1.68, -0.22);
    const rlTop = new THREE.Vector3(-0.46, 1.72, 0.68);
    const rrTop = new THREE.Vector3(0.46, 1.72, 0.68);
    const rlBot = new THREE.Vector3(-0.52, 0.85, 0.95);
    const rrBot = new THREE.Vector3(0.52, 0.85, 0.95);

    addBar(flBot, flTop);
    addBar(frBot, frTop);
    addBar(flTop, frTop);
    addBar(flTop, rlTop);
    addBar(frTop, rrTop);
    addBar(rlTop, rrTop);
    addBar(rlTop, rlBot);
    addBar(rrTop, rrBot);
    addBar(rlTop, new THREE.Vector3(0, 1.15, 1.18));
    addBar(rrTop, new THREE.Vector3(0, 1.15, 1.18));

    // Four chunky off-road Baja wheels
    const wheelCoords: [number, number, number][] = [
      [-0.86, 0.42, -1.05],
      [0.86, 0.42, -1.05],
      [-0.9, 0.46, 0.95],
      [0.9, 0.46, 0.95],
    ];
    for (const [wx, wy, wz] of wheelCoords) {
      const wGroup = new THREE.Mesh(new THREE.CylinderGeometry(wy, wy, 0.34, 14), tireMat);
      wGroup.rotation.z = Math.PI / 2;
      wGroup.position.set(wx, wy, wz);
      wGroup.castShadow = true;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(wy * 0.55, wy * 0.55, 0.36, 10), rimMat);
      wGroup.add(rim);
      this.bajaGroup.add(wGroup);
      this.bajaWheels.push(wGroup);

      // Suspension A-arm strut
      addBar(new THREE.Vector3(wx * 0.45, 0.58, wz), new THREE.Vector3(wx * 0.88, wy, wz), 0.036);
    }

    // Twin LED Headlights (illuminated at night!)
    const hlMat = new THREE.MeshBasicMaterial({ color: '#fff8d6' });
    for (const hx of [-0.36, 0.36]) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 10), hlMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(hx, 0.88, -1.48);
      this.bajaGroup.add(lamp);

      const spot = new THREE.SpotLight('#fff0c4', 0, 46, Math.PI * 0.28, 0.45, 1.3);
      spot.position.set(hx, 0.95, -1.45);
      const target = new THREE.Object3D();
      target.position.set(hx * 1.4, 0.2, -14);
      this.bajaGroup.add(target);
      spot.target = target;
      this.bajaGroup.add(spot);
      this.bajaHeadlights.push(spot);
    }

    this.bajaGroup.visible = false;
    this.root.add(this.bajaGroup);
  }

  private bindInputs(dom: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      // Ignore keys if user is typing in an input
      if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      const code = e.code;
      this.keys.add(code);

      if (code === 'KeyB') {
        this.setVehicleMode(this.vehicleMode === 'scooter' ? 'walk' : 'scooter');
      } else if (code === 'KeyV') {
        this.setVehicleMode(this.vehicleMode === 'baja' ? 'walk' : 'baja');
      } else if (code === 'Digit1') {
        this.setVehicleMode('walk');
      } else if (code === 'Digit2') {
        this.setVehicleMode('scooter');
      } else if (code === 'Digit3') {
        this.setVehicleMode('baja');
      } else if (code === 'KeyC') {
        const order: CameraMode[] = ['third', 'first', 'drone'];
        const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
        this.setCameraMode(next);
      } else if (code === 'KeyE') {
        this.onInteract?.();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.dragging = false;
      this.dragPointerId = null;
      this.canvasTouches.clear();
    });

    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.pointerType === 'touch') {
        this.canvasTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.canvasTouches.size === 2) {
          // Second finger: switch from look to pinch zoom
          this.dragging = false;
          this.dragPointerId = null;
          const [a, b] = [...this.canvasTouches.values()];
          this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
          return;
        }
        if (this.canvasTouches.size > 2) return;
      }
      this.dragging = true;
      this.dragPointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' && this.canvasTouches.has(e.pointerId)) {
        this.canvasTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.canvasTouches.size === 2) {
          const [a, b] = [...this.canvasTouches.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (this.pinchDist > 0 && this.cameraMode === 'third') {
            this.camDistance = Math.max(5.5, Math.min(34, this.camDistance * (this.pinchDist / d)));
          }
          this.pinchDist = d;
          return;
        }
      }
      if (this.pointerLocked) {
        const inv = this.invertY ? -1 : 1;
        this.camYaw -= e.movementX * 0.0028 * this.lookSensitivity;
        this.camPitch = Math.max(-0.22, Math.min(1.22, this.camPitch + e.movementY * 0.0024 * this.lookSensitivity * inv));
      } else if (this.dragging && e.pointerId === this.dragPointerId) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        const inv = this.invertY ? -1 : 1;
        this.camYaw -= dx * 0.0055 * this.lookSensitivity;
        this.camPitch = Math.max(-0.22, Math.min(1.22, this.camPitch + dy * 0.0045 * this.lookSensitivity * inv));
      }
    });

    const endPointer = (e: PointerEvent) => {
      this.canvasTouches.delete(e.pointerId);
      if (e.pointerId === this.dragPointerId) {
        this.dragging = false;
        this.dragPointerId = null;
      }
      if (this.canvasTouches.size < 2) this.pinchDist = 0;
    };
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);

    dom.addEventListener(
      'wheel',
      (e) => {
        if (this.cameraMode === 'third') {
          this.camDistance = Math.max(5.5, Math.min(34, this.camDistance + e.deltaY * 0.012));
        }
      },
      { passive: true }
    );

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === dom;
    });
  }

  /** Drop every held key, drag and touch so nothing keeps moving behind an open menu. */
  releaseInput() {
    this.keys.clear();
    this.dragging = false;
    this.dragPointerId = null;
    this.canvasTouches.clear();
    this.pinchDist = 0;
    Object.assign(this.touchInput, { forward: 0, strafe: 0, jump: false, sprint: false, down: false });
  }

  /** `force` skips the indoor and quest checks (used when the game itself has to put you on foot). */
  setVehicleMode(mode: VehicleMode, force = false) {
    if (mode !== this.vehicleMode && !force) {
      // No wheels in the Shop, and a quest can insist on (or forbid) a ride
      const why = this.space && mode !== 'walk' ? 'No riding indoors. Walk the Shop floor.' : this.vehicleGuard(mode);
      if (why) {
        this.onVehicleDenied?.(why);
        // Re-announce the current mode so the HUD's buttons snap back
        this.onVehicleChange?.(this.vehicleMode);
        return;
      }
    }
    this.vehicleMode = mode;
    this.scooterGroup.visible = mode === 'scooter';
    this.bajaGroup.visible = mode === 'baja';
    this.lean = 0;
    this.root.rotation.z = 0;

    if (mode === 'baja') {
      // Seat the student inside the Baja roll cage
      this.studentGroup.position.set(0, 0.2, 0.2);
      this.studentGroup.scale.setScalar(0.86 * (PLAYER_LOOK.scale ?? 1));
    } else if (mode === 'scooter') {
      // Standing on the deck
      this.studentGroup.position.set(0, 0.17, 0.0);
      this.studentGroup.scale.setScalar(PLAYER_LOOK.scale ?? 1);
    } else {
      this.studentGroup.position.set(0, 0, 0);
      this.studentGroup.scale.setScalar(PLAYER_LOOK.scale ?? 1);
    }
    this.studentGroup.rotation.y = 0;

    this.onVehicleChange?.(mode);
  }

  setCameraMode(mode: CameraMode) {
    // The drone can't fly indoors
    if (this.space && mode === 'drone') mode = 'third';
    if (mode === 'drone' && this.cameraMode !== 'drone') {
      this.dronePos.set(this.position.x + Math.sin(this.camYaw) * 24, this.position.y + 34, this.position.z + Math.cos(this.camYaw) * 24);
      this.camPitch = 0.45;
    }
    this.cameraMode = mode;
    this.studentGroup.visible = mode !== 'first' || this.vehicleMode === 'baja';
    this.onCameraChange?.(mode);
  }

  teleport(x: number, z: number, lookAtX?: number, lookAtZ?: number) {
    const safe = this.geo.resolveCollisions(x, z, 1.2);
    const y = this.geo.getElevation(safe.x, safe.z);
    this.position.set(safe.x, y, safe.z);
    this.vy = 0;
    this.speed = 0;
    if (lookAtX !== undefined && lookAtZ !== undefined) {
      const ang = Math.atan2(-(lookAtX - safe.x), -(lookAtZ - safe.z));
      this.yaw = ang;
      this.camYaw = ang;
    }
    if (this.cameraMode === 'drone') {
      this.dronePos.set(safe.x, y + 48, safe.z + 42);
    }
    this.root.position.copy(this.position);
  }

  /** Step into an indoor space (on foot, third- or first-person) at a spot inside it. */
  enterSpace(space: MoveSpace, x: number, z: number, yaw: number) {
    if (this.vehicleMode !== 'walk') this.setVehicleMode('walk', true);
    if (this.cameraMode === 'drone') this.setCameraMode('third');
    this.space = space;
    this.placeAt(x, space.floorY(x, z), z, yaw);
  }

  /** Back out onto campus at (x, z), facing `yaw`. */
  leaveSpace(x: number, z: number, yaw: number) {
    this.space = null;
    const safe = this.geo.resolveCollisions(x, z, 0.8);
    this.placeAt(safe.x, this.geo.getElevation(safe.x, safe.z), safe.z, yaw);
  }

  private placeAt(x: number, y: number, z: number, yaw: number) {
    this.position.set(x, y, z);
    this.vy = 0;
    this.speed = 0;
    this.yaw = yaw;
    this.camYaw = yaw;
    this.camPitch = 0.2;
    this.snapCamera = true;
    this.root.position.copy(this.position);
    this.root.rotation.set(0, yaw, 0);
  }
  private snapCamera = false;

  /** Strap something to the top of the pack (a quest's cargo), or pass null to take it off. */
  setCarry(obj: THREE.Object3D | null) {
    this.carryMount.clear();
    if (obj) this.carryMount.add(obj);
  }

  /** Play the overarm throw once. */
  playThrow() {
    this.throwT = 0;
  }

  /** Arms up for a few seconds (a quest just passed). */
  playCheer(seconds: number, now: number) {
    this.cheerUntil = now + seconds;
  }

  /** World position of the right hand, roughly: where a thrown snowball leaves from. */
  getThrowOrigin(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(this.position.x - Math.sin(this.yaw) * 0.45 + Math.cos(this.yaw) * 0.25, this.position.y + 1.75, this.position.z - Math.cos(this.yaw) * 0.45 - Math.sin(this.yaw) * 0.25);
  }

  /** Horizontal hitbox radius for the current vehicle. */
  get collisionRadius(): number {
    return this.vehicleMode === 'baja' ? 1.55 : this.space ? 0.38 : 0.7;
  }

  /**
   * Push a proposed position out of any NPC / rover hitbox, then out of buildings and campus
   * bounds (static geometry wins, so bumping an NPC never shoves you into a wall).
   */
  private resolveMove(x: number, z: number, radius: number): { x: number; z: number; collided: boolean } {
    let hitObstacle = false;
    for (const o of this.dynamicObstacles()) {
      if (this.position.y >= o.topY) continue; // jumping over it
      const minD = o.radius + radius;
      let dx = x - o.x;
      let dz = z - o.z;
      const dSq = dx * dx + dz * dz;
      if (dSq >= minD * minD) continue;
      let d = Math.sqrt(dSq);
      if (d < 1e-4) {
        // Dead centre: push back the way we came
        dx = this.position.x - o.x;
        dz = this.position.z - o.z;
        d = Math.hypot(dx, dz);
        if (d < 1e-4) {
          dx = 1;
          dz = 0;
          d = 1;
        }
      }
      x = o.x + (dx / d) * minD;
      z = o.z + (dz / d) * minD;
      hitObstacle = true;
    }
    const res = this.space ? this.space.resolve(x, z, radius) : this.geo.resolveCollisions(x, z, radius);
    return { x: res.x, z: res.z, collided: res.collided || hitObstacle };
  }

  setNightFactor(nightFactor: number) {
    const inten = this.vehicleMode === 'baja' && nightFactor > 0.35 ? 38 * nightFactor : 0;
    for (const s of this.bajaHeadlights) s.intensity = inten;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, playing: boolean, elapsed: number, nightFactor: number) {
    // Update Baja headlights whenever night/vehicle changes
    this.setNightFactor(nightFactor);

    // Gentle cinematic orbit around Olin's Oval before clicking "Explore Campus"
    if (!playing) {
      const [ox, oz] = this.geo.data.ovalCenter;
      const oy = this.geo.getElevation(ox, oz);
      // High, wide aerial orbit for the title screen
      const ang = elapsed * 0.06 + 2.5;   // open looking across the Oval, not over Milas Hall's roof
      const rad = 175;
      camera.position.set(ox + Math.sin(ang) * rad, oy + 98 + Math.sin(elapsed * 0.2) * 5, oz + Math.cos(ang) * rad);
      camera.lookAt(ox, oy + 2, oz);
      poseIdle(this.rig, elapsed);
      return;
    }

    const t = this.touchInput;
    const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));
    const hold = this.frozen ? 0 : 1;
    const forwardIn =
      hold *
      clamp1((this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) + t.forward);
    const strafeIn =
      hold *
      clamp1((this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) + t.strafe);
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || t.sprint;
    const jumpPressed = !this.frozen && (this.keys.has('Space') || t.jump);

    // Keyboard camera look fallback (Q/R or J/L)
    if (this.keys.has('KeyQ')) this.camYaw += 1.8 * dt;

    // DRONE FREE-FLY CAMERA MODE
    if (this.cameraMode === 'drone') {
      const flySpeed = sprint ? 68 : 32;
      const fwd = new THREE.Vector3(-Math.sin(this.camYaw) * Math.cos(this.camPitch), -Math.sin(this.camPitch), -Math.cos(this.camYaw) * Math.cos(this.camPitch));
      const right = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      this.dronePos.addScaledVector(fwd, forwardIn * flySpeed * dt);
      this.dronePos.addScaledVector(right, strafeIn * flySpeed * dt);
      if (jumpPressed) this.dronePos.y += flySpeed * 0.7 * dt;
      if (this.keys.has('ControlLeft') || this.keys.has('KeyF') || t.down) this.dronePos.y -= flySpeed * 0.7 * dt;

      const b = this.geo.data.bounds;
      this.dronePos.x = Math.max(b.minX - 60, Math.min(b.maxX + 60, this.dronePos.x));
      this.dronePos.z = Math.max(b.minZ - 60, Math.min(b.maxZ + 60, this.dronePos.z));
      const groundH = this.geo.getElevation(this.dronePos.x, this.dronePos.z);
      this.dronePos.y = Math.max(groundH + 3.5, Math.min(220, this.dronePos.y));

      camera.position.copy(this.dronePos);
      const lookTarget = this.dronePos.clone().add(fwd.multiplyScalar(25));
      camera.lookAt(lookTarget);
      this.speed = 0;
      poseIdle(this.rig, elapsed);
      return;
    }

    // MOVEMENT PHYSICS BY VEHICLE MODE
    const radius = this.collisionRadius;
    const yawBefore = this.yaw;

    if (this.vehicleMode === 'baja') {
      // Car-like Baja SAE driving with smooth steering, acceleration & drift!
      const maxSpeed = sprint ? 27 : 20;
      const accel = forwardIn > 0 ? 22 : forwardIn < 0 ? 18 : 0;
      if (forwardIn !== 0) {
        this.speed += forwardIn * accel * dt;
      } else {
        this.speed *= Math.exp(-3.2 * dt);
      }
      this.speed = Math.max(-9, Math.min(maxSpeed, this.speed));

      const turnRate = (1.95 - Math.min(Math.abs(this.speed) / 36, 0.55)) * (this.speed >= -0.2 ? 1 : -1);
      if (Math.abs(this.speed) > 0.35) {
        this.yaw -= strafeIn * turnRate * dt;
      }
      this.steerAngle += (strafeIn * 0.35 - this.steerAngle) * Math.min(1, dt * 10);

      const vx = -Math.sin(this.yaw) * this.speed;
      const vz = -Math.cos(this.yaw) * this.speed;
      const res = this.resolveMove(this.position.x + vx * dt, this.position.z + vz * dt, radius);
      if (res.collided) this.speed *= 0.45;
      this.position.x = res.x;
      this.position.z = res.z;

      // Gently align third-person camera behind the Baja when driving forward without manual drag
      if (!this.dragging && !this.pointerLocked && Math.abs(this.speed) > 2.5) {
        const diff = normalizeAngle(this.yaw - this.camYaw);
        this.camYaw += diff * Math.min(1, dt * 2.4);
      }

      // Spin knobby wheels & add playful suspension bounce!
      for (const w of this.bajaWheels) {
        w.rotation.x -= (this.speed * dt) / 0.44;
      }
      this.bajaGroup.position.y = Math.sin(elapsed * 18) * Math.min(Math.abs(this.speed) / 24, 1) * 0.045;
      this.bajaGroup.rotation.z = this.steerAngle * Math.min(Math.abs(this.speed) / 14, 1) * 0.25;
    } else {
      // Walk or electric scooter: camera-relative, responsive movement
      const riding = this.vehicleMode === 'scooter';
      const maxSpeed = riding ? (sprint ? 16.5 : 12.5) : this.space ? (sprint ? 6.4 : 4.2) : sprint ? 10.5 : 6.2;

      const fwdX = -Math.sin(this.camYaw);
      const fwdZ = -Math.cos(this.camYaw);
      const rgtX = Math.cos(this.camYaw);
      const rgtZ = -Math.sin(this.camYaw);

      this.moveDir.set(fwdX * forwardIn + rgtX * strafeIn, 0, fwdZ * forwardIn + rgtZ * strafeIn);
      const hasInput = this.moveDir.lengthSq() > 0.001;
      if (hasInput) {
        this.moveDir.normalize();
        const accel = riding ? 15 : 36;
        // Analog stick: a partial push walks slower (keyboard input is always full)
        const targetMax = maxSpeed * Math.min(1, Math.hypot(forwardIn, strafeIn));
        this.speed = this.speed > targetMax ? Math.max(targetMax, this.speed - accel * dt) : Math.min(targetMax, this.speed + accel * dt);
        const targetYaw = Math.atan2(-this.moveDir.x, -this.moveDir.z);
        const diff = normalizeAngle(targetYaw - this.yaw);
        // A scooter carves; it can't spin on the spot once it is rolling
        this.yaw += diff * Math.min(1, dt * (riding ? (this.speed < 2 ? 9 : 5.2) : 13));
      } else {
        const drag = riding ? 2.6 : 14;
        this.speed *= Math.exp(-drag * dt);
        if (this.speed < 0.05) this.speed = 0;
      }

      const vx = -Math.sin(this.yaw) * this.speed;
      const vz = -Math.cos(this.yaw) * this.speed;
      const res = this.resolveMove(this.position.x + vx * dt, this.position.z + vz * dt, radius);
      if (riding && res.collided) this.speed *= 0.6;
      this.position.x = res.x;
      this.position.z = res.z;

      // Jump & gravity (a scooter only bunny-hops)
      if (jumpPressed && this.grounded) {
        this.vy = riding ? 5.4 : 7.6;
        this.grounded = false;
      }
    }

    // Terrain (or prop top, e.g. after jumping onto a bench) height & vertical gravity
    const groundY = this.space
      ? this.space.floorY(this.position.x, this.position.z)
      : this.vehicleMode === 'baja'
        ? this.geo.getElevation(this.position.x, this.position.z)
        : this.geo.getSupportHeight(this.position.x, this.position.z, this.position.y);
    if (this.vehicleMode === 'baja') {
      this.position.y = groundY;
      this.vy = 0;
      this.grounded = true;
    } else {
      this.vy -= 22 * dt;
      this.position.y += this.vy * dt;
      if (this.position.y <= groundY) {
        this.position.y = groundY;
        this.vy = 0;
        this.grounded = true;
      }
    }

    // Lean into turns on the scooter (positive roll = to the rider's left, the way a left turn leans)
    const yawRate = dt > 0 ? normalizeAngle(this.yaw - yawBefore) / dt : 0;
    const leanTarget = this.vehicleMode === 'scooter' ? Math.max(-0.34, Math.min(0.34, yawRate * 0.085 * Math.min(1, this.speed / 8))) : 0;
    this.lean += (leanTarget - this.lean) * Math.min(1, dt * 7);

    // Body animation: walking, standing, riding, sitting
    if (this.vehicleMode === 'scooter') {
      poseScooter(this.rig, this.lean, elapsed, Math.min(1, this.speed / 12));
      for (const w of this.scooterWheels) w.rotation.x -= (this.speed * dt) / 0.115;
      this.scooterSteer.rotation.y = Math.max(-0.5, Math.min(0.5, yawRate * 0.16));
    } else if (this.vehicleMode === 'baja') {
      poseSeated(this.rig, this.steerAngle / 0.35);
    } else if (!this.grounded) {
      // In the air: knees up, arms out
      poseWalk(this.rig, 0.9, 1.25);
      this.rig.hips.position.y -= 0.02;
    } else if (this.speed > 0.3) {
      // The default pace is a jog and Boost is a sprint, so the stride opens up with speed
      const run = this.speed > 7.5;
      this.walkCycle += dt * this.speed * (run ? 1.45 : 1.9);
      poseWalk(this.rig, this.walkCycle, run ? 1.7 : Math.min(1.25, 0.25 + this.speed / 6.2));
    } else {
      poseIdle(this.rig, elapsed);
    }
    if (this.throwT < 1) {
      this.throwT = Math.min(1, this.throwT + dt / 0.42);
      if (this.throwT < 1) poseThrow(this.rig, this.throwT);
    } else if (elapsed < this.cheerUntil && this.vehicleMode === 'walk' && this.speed < 0.3) {
      poseCheer(this.rig, elapsed);
    }

    // Apply transform + subtle slope tilt for Baja
    this.root.position.copy(this.position);
    this.root.rotation.set(0, this.yaw, this.lean);
    if (this.vehicleMode === 'baja') {
      const n = this.geo.getTerrainNormal(this.position.x, this.position.z);
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const pitchSlope = Math.asin(Math.max(-0.35, Math.min(0.35, fwd.dot(n))));
      this.bajaGroup.rotation.x = -pitchSlope;
    }

    // UPDATE CAMERA
    if (this.cameraMode === 'first') {
      const eyeH = this.vehicleMode === 'baja' ? 1.48 : this.vehicleMode === 'scooter' ? 1.8 : 1.64;
      camera.position.set(this.position.x, this.position.y + eyeH, this.position.z);
      const lookDir = new THREE.Vector3(
        -Math.sin(this.camYaw) * Math.cos(this.camPitch),
        -Math.sin(this.camPitch),
        -Math.cos(this.camYaw) * Math.cos(this.camPitch)
      );
      camera.lookAt(camera.position.clone().add(lookDir.multiplyScalar(15)));
    } else {
      // Smooth 3rd-person orbit camera
      let dist = this.vehicleMode === 'baja' ? Math.max(9.5, this.camDistance) : this.camDistance;
      if (this.space) dist = Math.min(dist, this.space.maxCamDistance);
      const pivotY = this.position.y + (this.vehicleMode === 'baja' ? 1.8 : this.space ? 1.5 : 1.65);
      const horiz = Math.cos(this.camPitch) * dist;
      const want = new THREE.Vector3(this.position.x + Math.sin(this.camYaw) * horiz, pivotY + Math.sin(this.camPitch) * dist, this.position.z + Math.cos(this.camYaw) * horiz);
      if (this.space) {
        this.space.clampCamera(new THREE.Vector3(this.position.x, pivotY, this.position.z), want);
      } else {
        want.y = Math.max(this.geo.getElevation(want.x, want.z) + 1.4, want.y);
      }

      if (this.snapCamera) {
        camera.position.copy(want);
        this.snapCamera = false;
      } else {
        camera.position.lerp(want, Math.min(1, dt * 14));
      }
      camera.lookAt(this.position.x, pivotY, this.position.z);
    }
  }
}

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}
