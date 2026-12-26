import * as THREE from 'three';

/**
 * A tiny low-poly modelling kit: boxes and n-sided tubes with a flat colour each, gathered into
 * one geometry (one draw call). Used for the Shop interior and for quest props.
 *
 * With `bake` on, a fixed light is baked into the vertex colours (tops brightest, each wall
 * direction a different tone), so the result can be drawn unlit: classic vertex-lit level
 * geometry that looks the same at any hour. With it off, colours are stored plain for a lit material.
 */
export class Kit {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly c = new THREE.Color();
  private static readonly LIGHT = new THREE.Vector3(0.38, 0.86, 0.34).normalize();

  private frame: [number, number, number, number, number] | null = null;

  constructor(private readonly bake = false) {}

  /** Everything drawn from now on is turned by `yaw` and moved to (x, y, z). Without arguments: back to plain coordinates. */
  place(x?: number, y = 0, z = 0, yaw = 0) {
    this.frame = x === undefined ? null : [x, y, z, Math.cos(yaw), Math.sin(yaw)];
    return this;
  }

  private shade(nx: number, ny: number, nz: number): number {
    if (!this.bake) return 1;
    const d = nx * Kit.LIGHT.x + ny * Kit.LIGHT.y + nz * Kit.LIGHT.z;
    return 0.6 + 0.4 * Math.max(0, d) + (ny < -0.5 ? -0.12 : 0);
  }

  /** One flat quad a-b-c-d (counter-clockwise seen from the front). */
  quad(a: number[], b: number[], c: number[], d: number[], color: string, tint = 1) {
    if (this.frame) {
      const [x, y, z, cs, sn] = this.frame;
      const to = (p: number[]) => [x + p[0] * cs + p[2] * sn, y + p[1], z - p[0] * sn + p[2] * cs];
      a = to(a); b = to(b); c = to(c); d = to(d);
    }
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    this.c.set(color).multiplyScalar(this.shade(nx, ny, nz) * tint);
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
    return this;
  }

  /** An axis-aligned box centred at (x, y, z). `skip` leaves faces out: any of 'top', 'bottom'. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, skip = '') {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2, z0 = z - d / 2, z1 = z + d / 2;
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color); // +x
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color); // -x
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color); // +z
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color); // -z
    if (!skip.includes('top')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
    if (!skip.includes('bottom')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
    return this;
  }

  /** A box standing on the floor: (x, z) is its centre, `y0` its underside. */
  block(x: number, y0: number, z: number, w: number, h: number, d: number, color: string) {
    return this.box(x, y0 + h / 2, z, w, h, d, color, y0 <= 0.001 ? 'bottom' : '');
  }

  /**
   * An n-sided tube from `a` to `b` (any direction), radius `r0` at a and `r1` at b, capped.
   * Good for legs, columns, pipes, wheels and chucks.
   */
  tube(a: number[], b: number[], r0: number, r1: number, sides: number, color: string) {
    const ax = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = ax.length() || 1;
    ax.divideScalar(len);
    const ref = Math.abs(ax.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(ref, ax).normalize();
    const v = new THREE.Vector3().crossVectors(ax, u);
    const ring = (o: number[], r: number, i: number) => {
      const t = (i / sides) * Math.PI * 2;
      const cs = Math.cos(t) * r, sn = Math.sin(t) * r;
      return [o[0] + u.x * cs + v.x * sn, o[1] + u.y * cs + v.y * sn, o[2] + u.z * cs + v.z * sn];
    };
    for (let i = 0; i < sides; i++) {
      const a0 = ring(a, r0, i), a1 = ring(a, r0, i + 1), b0 = ring(b, r1, i), b1 = ring(b, r1, i + 1);
      this.quad(a0, a1, b1, b0, color);
      // Caps as thin triangles (a quad with a doubled corner)
      this.quad(a, a1, a0, a0, color);
      this.quad(b, b0, b1, b1, color);
    }
    return this;
  }

  /** An upright n-sided column standing at (x, y0, z). */
  post(x: number, y0: number, z: number, r: number, h: number, color: string, sides = 6) {
    return this.tube([x, y0, z], [x, y0 + h, z], r, r, sides, color);
  }

  get empty(): boolean {
    return this.pos.length === 0;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }

  /** The finished mesh: unlit when the kit baked its own light, otherwise lit like the rest of campus. */
  mesh(): THREE.Mesh {
    const mat = this.bake ? new THREE.MeshBasicMaterial({ vertexColors: true }) : new THREE.MeshLambertMaterial({ vertexColors: true });
    return new THREE.Mesh(this.geometry(), mat);
  }
}
