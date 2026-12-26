import type { Vec2 } from '../types';

/**
 * Corrections to OpenStreetMap's outlines of Olin's own buildings, applied when the campus loads.
 *
 * Campus Center: the north corner OSM draws as building is an open porch, a roof on tall columns you can walk under
 * (Street View, September 2010; the roof is still there in the 2025 aerial). The wall behind it is an estimate.
 */
export const OLIN_OUTLINES: Record<string, (p: Vec2[]) => Vec2[]> = {
  '42527177': (p) => p.filter(([x, z]) => !(Math.hypot(x + 1, z + 61.6) < 0.5 || Math.hypot(x - 5.1, z + 73.7) < 0.5)),
};
/** The porch roof's outline, from the 2025 aerial */
export const CC_PORCH: Vec2[] = [[6.4, -55.7], [-6.2, -61.8], [-0.2, -74.4], [6.6, -70], [12.8, -68.7]];

/**
 * West Hall's round lounge bay, second floor up: an arc from the west wing's Campus Center face to the north wing.
 * OpenStreetMap draws the ground-floor wall below it. From the published floor plan, checked against a walking-tour
 * video that passes it.
 */
export const WEST_BAY: Vec2[] = arcThrough([56.2, 10.4], [58.4, 7.7], [61.11, 6.9], 9);

function arcThrough(a: Vec2, m: Vec2, b: Vec2, n: number): Vec2[] {
  const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]));
  const s = (p: Vec2) => p[0] * p[0] + p[1] * p[1];
  const cx = (s(a) * (m[1] - b[1]) + s(m) * (b[1] - a[1]) + s(b) * (a[1] - m[1])) / d;
  const cz = (s(a) * (b[0] - m[0]) + s(m) * (a[0] - b[0]) + s(b) * (m[0] - a[0])) / d;
  const r = Math.hypot(a[0] - cx, a[1] - cz);
  const t0 = Math.atan2(a[1] - cz, a[0] - cx);
  let t1 = Math.atan2(b[1] - cz, b[0] - cx);
  while (t1 - t0 > Math.PI) t1 -= 2 * Math.PI;
  while (t1 - t0 < -Math.PI) t1 += 2 * Math.PI;
  return Array.from({ length: n + 1 }, (_, i): Vec2 => [cx + r * Math.cos(t0 + ((t1 - t0) * i) / n), cz + r * Math.sin(t0 + ((t1 - t0) * i) / n)]);
}
