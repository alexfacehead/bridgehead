export interface Vec2 {
  x: number;
  y: number;
}

export const TAU = Math.PI * 2;
// Golden angle for phyllotaxis packing (~137.5deg).
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export const clamp = (v: number, a: number, b: number): number =>
  v < a ? a : v > b ? b : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

// Frame-rate-independent exponential smoothing factor.
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export const rand = (rng: () => number, a: number, b: number): number =>
  a + (b - a) * rng();

// Squared distance from point P to segment AB.
export function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / l2;
  t = clamp(t, 0, 1);
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

// Swept test: a point moving a0->a1 vs a static circle (center c, radius r).
export function segCircleHit(
  a0x: number,
  a0y: number,
  a1x: number,
  a1y: number,
  cx: number,
  cy: number,
  r: number,
): boolean {
  return distToSegmentSq(cx, cy, a0x, a0y, a1x, a1y) <= r * r;
}

// Swept test: a point moving a0->a1 vs a static AABB. Liang-Barsky clip.
export function segAABBHit(
  a0x: number,
  a0y: number,
  a1x: number,
  a1y: number,
  minx: number,
  miny: number,
  maxx: number,
  maxy: number,
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = a1x - a0x;
  const dy = a1y - a0y;
  const p = [-dx, dx, -dy, dy];
  const q = [a0x - minx, maxx - a0x, a0y - miny, maxy - a0y];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false; // parallel and outside
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return true;
}
