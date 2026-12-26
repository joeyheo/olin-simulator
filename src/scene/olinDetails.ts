import * as THREE from 'three';
import type { Vec2 } from '../types';
import { CampusGeo, markSolid } from './geo';
import { makeOrganicCrown } from './foliage';
import { Kit } from './lowpoly';
import { makeLimb } from './pathsAndLandscape';

/**
 * Small things round the Campus Center that a walking-tour video of Olin shows close up: the direction sign with its
 * hydrant and birches by the north porch, and the hoop racks on the lane behind. What they look like is from the
 * video; where they stand is read off the same frames against the buildings, so good to a metre or two.
 */
export function buildCampusCenterDetails(geo: CampusGeo, birchLeaves: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Campus Center details';
  directionSign(g, geo, -2.6, -75.6, Math.PI + 2.85);
  hydrant(g, geo, -7.05, -72.25);
  hydrant(g, geo, 37.2, -3.2); // on the grass off West Hall's west end
  birches(g, geo, birchLeaves, [[1.4, -80.6, 1.05], [4.6, -84.4, 0.95], [-1.6, -84.2, 1], [8, -81.6, 1.1], [15.6, -89.6, 1], [-9.6, -83.6, 1.35]]);
  hoopRacks(g, geo, [49.9, -35], [50.9, -45.5], 11);
  return g;
}

function directionSign(g: THREE.Group, geo: CampusGeo, x: number, z: number, yaw: number) {
  const W = 0.78, H = 2.3, c = document.createElement('canvas');
  c.width = 384;
  c.height = 1132;
  const q = c.getContext('2d')!;
  q.fillStyle = '#5d6b69';
  q.fillRect(0, 0, 384, 720);
  const fade = q.createLinearGradient(0, 720, 0, 1132);
  fade.addColorStop(0, '#75848b');
  fade.addColorStop(1, '#94a2ad');
  q.fillStyle = fade;
  q.fillRect(0, 720, 384, 412);
  q.fillStyle = '#cfd6d2';
  q.font = '600 30px "Crimson Pro", Georgia, serif';
  [...'OLIN COLLEGE'].reduce((at, ch) => (q.fillText(ch, at, 54), at + q.measureText(ch).width + 7), 24);
  q.fillStyle = '#f1efe6';
  q.font = '600 33px "Barlow", Helvetica, sans-serif';
  const arrow = (y: number, a: number) => {
    q.save();
    q.translate(44, y);
    q.rotate(a);
    q.strokeStyle = '#f1efe6';
    q.lineWidth = 7;
    q.beginPath();
    q.moveTo(-17, 0); q.lineTo(16, 0); q.moveTo(2, -14); q.lineTo(16, 0); q.lineTo(2, 14);
    q.stroke();
    q.restore();
  };
  arrow(104, Math.PI);
  q.fillText('Academic Center', 26, 158);
  arrow(212, 0);
  q.fillText('Campus Center', 26, 266);
  arrow(320, -Math.PI / 2);
  q.fillText('Babson College', 26, 376);
  q.fillText('Campus', 26, 416);
  // The green map: a loose sketch of the roads and buildings, not a copy
  q.fillStyle = '#2c5a4b';
  q.fillRect(8, 470, 368, 250);
  q.strokeStyle = '#c9d8c4';
  q.lineWidth = 4;
  q.beginPath();
  q.moveTo(24, 500); q.quadraticCurveTo(60, 600, 84, 704); q.moveTo(66, 612); q.quadraticCurveTo(170, 640, 262, 596);
  q.moveTo(170, 628); q.quadraticCurveTo(160, 560, 226, 536);
  q.stroke();
  q.beginPath();
  q.ellipse(270, 540, 40, 24, 0.2, 0, 7);
  q.stroke();
  q.fillStyle = '#c4553f';
  for (const [a, b, w, h] of [[214, 512, 26, 12], [262, 498, 34, 12], [304, 520, 14, 22], [250, 570, 30, 12], [296, 566, 24, 12]]) q.fillRect(a, b, w, h);
  q.fillStyle = '#c9d8c4';
  for (const [a, b] of [[104, 598], [132, 652], [190, 600], [92, 664]]) q.fillRect(a, b, 18, 12);
  for (let i = 0; i < 5; i++) q.fillRect(236, 626 + i * 16, 60 - (i % 2) * 18, 5);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.userData.keepSize = true;

  const y = geo.getElevation(x, z), post = new THREE.Group();
  post.position.set(x, y, z);
  post.rotation.y = yaw;
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.18), new THREE.MeshStandardMaterial({ color: '#586468', roughness: 0.45, metalness: 0.45 }));
  body.position.y = H / 2;
  body.castShadow = true;
  markSolid(body);
  post.add(body);
  const face = new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.15 });
  for (const s of [1, -1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.02, H - 0.02), face);
    m.position.set(0, H / 2, s * 0.093);
    if (s < 0) m.rotation.y = Math.PI;
    post.add(m);
  }
  g.add(post);
  const dx = (Math.cos(yaw) * W) / 2, dz = (-Math.sin(yaw) * W) / 2;
  geo.addSegmentCollider([x - dx, z - dz], [x + dx, z + dz], 0.22, H, 'Direction sign');
}

function hydrant(g: THREE.Group, geo: CampusGeo, x: number, z: number) {
  const k = new Kit(true), RED = '#d8371f', DEEP = '#b92b17', y = geo.getElevation(x, z);
  k.place(x, y - 0.03, z, 0.5);
  k.post(0, 0, 0, 0.19, 0.07, DEEP, 12);
  k.post(0, 0.07, 0, 0.12, 0.42, RED, 12);
  k.post(0, 0.36, 0, 0.16, 0.05, DEEP, 12);
  k.tube([0, 0.52, 0], [0, 0.66, 0], 0.15, 0.13, 12, RED);
  k.post(0, 0.5, 0, 0.18, 0.035, DEEP, 12);
  k.tube([0, 0.66, 0], [0, 0.76, 0], 0.13, 0.05, 12, RED);
  k.post(0, 0.76, 0, 0.035, 0.06, DEEP, 6);
  k.tube([-0.25, 0.44, 0], [0.25, 0.44, 0], 0.055, 0.055, 10, RED);
  for (const s of [-1, 1]) k.tube([s * 0.21, 0.44, 0], [s * 0.27, 0.44, 0], 0.075, 0.075, 8, DEEP);
  k.tube([0, 0.42, 0], [0, 0.42, 0.22], 0.08, 0.08, 10, RED);
  k.tube([0, 0.42, 0.17], [0, 0.42, 0.24], 0.1, 0.1, 8, DEEP);
  const m = new THREE.Mesh(k.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 }));
  m.castShadow = true;
  g.add(m);
  geo.addSegmentCollider([x - 0.12, z], [x + 0.12, z], 0.3, 0.8, 'Hydrant');
}

/** River birches: several pale peeling trunks from one root, leaning apart. */
function birches(g: THREE.Group, geo: CampusGeo, leaf: THREE.MeshStandardMaterial, spots: [number, number, number][]) {
  const bark = new THREE.MeshStandardMaterial({ color: '#cbb294', roughness: 0.9 });
  const crown = makeOrganicCrown(
    [[0, 6.4, 0, 1.3, 1.5, 1.3], [1.5, 5, 0.5, 0.85, 1.2, 0.85], [-1.4, 5.4, 0.7, 0.9, 1.3, 0.9], [0.5, 5.2, -1.5, 0.85, 1.2, 0.85], [-1.1, 7.3, -0.5, 0.9, 1.2, 0.9], [1, 7.5, 0.5, 0.9, 1.2, 0.9], [0, 8.9, 0, 0.75, 1.2, 0.75], [-0.6, 4.2, -1.1, 0.5, 0.8, 0.5], [1.1, 3.9, -0.6, 0.5, 0.8, 0.5]],
    733
  );
  spots.forEach(([x, z, scale], n) => {
    const t = new THREE.Group();
    t.position.set(x, geo.getElevation(x, z) - 0.1, z);
    t.scale.setScalar(scale);
    t.rotation.y = n * 1.9;
    const stems = 3 + (n % 3);
    for (let i = 0; i < stems; i++) {
      const a = (i * Math.PI * 2) / stems + 0.4, lean = 0.9 + (i % 2) * 0.5;
      const knee = [Math.cos(a) * 0.35 * lean, 3, Math.sin(a) * 0.35 * lean];
      for (const limb of [
        makeLimb(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12, knee[0], knee[1], knee[2], 0.12, 0.085, 7),
        makeLimb(knee[0], knee[1], knee[2], Math.cos(a + 0.2) * 1.35 * lean, 6.6, Math.sin(a + 0.2) * 1.35 * lean, 0.085, 0.03, 6),
      ]) {
        const m = new THREE.Mesh(limb, bark);
        m.castShadow = true;
        t.add(m);
      }
    }
    const c = new THREE.Mesh(crown, leaf);
    c.castShadow = c.receiveShadow = true;
    t.add(c);
    g.add(t);
    geo.addSegmentCollider([x - 0.15, z], [x + 0.15, z], 0.4, 2.6, 'Birch');
  });
}

/** A row of tall steel hoops on a concrete strip along the lane. */
function hoopRacks(g: THREE.Group, geo: CampusGeo, a: Vec2, b: Vec2, n: number) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
  const at = (t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const steel = new THREE.MeshStandardMaterial({ color: '#59606a', roughness: 0.5, metalness: 0.5 });
  const slab = new THREE.MeshStandardMaterial({ color: '#bdb8ae', roughness: 0.92 });
  // The strip follows the slope in short lengths
  const m = 8;
  for (let i = 0; i < m; i++) {
    const p = at((i + 0.5) / m), y0 = geo.getElevation(...at(i / m)), y1 = geo.getElevation(...at((i + 1) / m));
    const s = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.3, (L + 1) / m + 0.04), slab);
    s.position.set(p[0], (y0 + y1) / 2 - 0.09, p[1]);
    s.rotation.set(-Math.atan2(y1 - y0, L / m), yaw, 0, 'YXZ');
    s.receiveShadow = true;
    g.add(s);
  }
  const R = 0.31, path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.LineCurve3(new THREE.Vector3(-R, 0, 0), new THREE.Vector3(-R, 0.62, 0)));
  path.add(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => new THREE.Vector3(-R * Math.cos((i * Math.PI) / 8), 0.62 + R * Math.sin((i * Math.PI) / 8), 0))));
  path.add(new THREE.LineCurve3(new THREE.Vector3(R, 0.62, 0), new THREE.Vector3(R, 0, 0)));
  const hoops = new THREE.InstancedMesh(new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, 36, 0.03, 7), steel, n);
  for (let i = 0; i < n; i++) {
    const p = at(i / (n - 1));
    hoops.setMatrixAt(i, new THREE.Matrix4().makeRotationY(yaw).setPosition(p[0], geo.getElevation(...p) + 0.05, p[1]));
  }
  hoops.castShadow = true;
  g.add(hoops);
  geo.addSegmentCollider(a, b, 0.75, 0.95, 'BikeRacks');
}
