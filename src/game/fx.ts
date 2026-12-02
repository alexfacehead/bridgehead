// Purely cosmetic battlefield effects. They never feed back into the
// simulation and draw their randomness from their own generator, so adding or
// trimming effects can never change how a seeded mission plays out.
import { mulberry32 } from '../engine/rng';

export interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; max: number; size: number; color: string;
  gravity: number; drag: number;
  /** spark = streak, glow = additive dot, smoke = soft dark puff, chunk = tumbling debris */
  kind: 'spark' | 'glow' | 'smoke' | 'chunk';
}
export interface Shockwave { x: number; y: number; radius: number; life: number; max: number; color: string; fill?: boolean }
export interface Floater { x: number; y: number; vy: number; life: number; max: number; text: string; color: string; size: number }
export interface Decal { x: number; y: number; size: number; life: number; max: number; kind: 'scorch' | 'splat'; color: string }
/** A unit that just died: drawn for a few frames as a bright, expanding ghost. */
export interface Ghost { x: number; y: number; vy: number; life: number; max: number; sprite: string; size: number }
/** A short lightning / beam segment. */
export interface Arc { x1: number; y1: number; x2: number; y2: number; life: number; max: number; color: string; width: number }
/** A coin or energy mote flying to the HUD. */
export interface Loot { x: number; y: number; vx: number; vy: number; life: number; kind: 'coin' | 'energy'; tx: number; ty: number }

const TAU = Math.PI * 2;

export class Fx {
  particles: Particle[] = [];
  shockwaves: Shockwave[] = [];
  floaters: Floater[] = [];
  decals: Decal[] = [];
  ghosts: Ghost[] = [];
  arcs: Arc[] = [];
  loot: Loot[] = [];
  /** Full-screen white flash, decays quickly. */
  flash = 0;
  /** 0–1 budget multiplier (reduced effects / frame governor). */
  budget = 1;
  private pool: Particle[] = [];
  private rng: () => number = mulberry32(1);

  reset(seed: number): void {
    for (const p of this.particles) this.pool.push(p);
    this.particles.length = 0; this.shockwaves.length = 0; this.floaters.length = 0;
    this.decals.length = 0; this.ghosts.length = 0; this.arcs.length = 0; this.loot.length = 0;
    this.flash = 0;
    this.rng = mulberry32((seed ^ 0x5f3759df) >>> 0);
  }

  private particle(x: number, y: number, vx: number, vy: number, life: number, size: number, color: string, kind: Particle['kind'], gravity = 0, drag = 0): void {
    if (this.particles.length >= 700) return;
    const p = this.pool.pop() ?? ({} as Particle);
    p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.size = size; p.color = color; p.kind = kind; p.gravity = gravity; p.drag = drag;
    this.particles.push(p);
  }

  private count(n: number): number { return Math.max(1, Math.round(n * this.budget)); }

  /** Small directional hit spark. */
  spark(x: number, y: number, color: string, n = 3): void {
    for (let i = 0, c = this.count(n); i < c; i++) {
      const a = -Math.PI / 2 + (this.rng() - 0.5) * 2.4, s = 60 + this.rng() * 170;
      this.particle(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.14 + this.rng() * 0.12, 1.4 + this.rng() * 1.6, color, 'spark', 0, 3);
    }
  }

  /** A unit bursting apart. */
  burst(x: number, y: number, color: string, n = 7, speed = 1): void {
    for (let i = 0, c = this.count(n); i < c; i++) {
      const a = this.rng() * TAU, s = (50 + this.rng() * 150) * speed;
      this.particle(x, y, Math.cos(a) * s, Math.sin(a) * s - 30, 0.32 + this.rng() * 0.3, 2.2 + this.rng() * 2.6, color, 'chunk', 240, 1.5);
    }
    this.particle(x, y, 0, 0, 0.16, 20, '#ffffff', 'glow');
  }

  /** Fire-and-smoke explosion scaled by `radius`. */
  explosion(x: number, y: number, radius: number, hot = '#ffb347', core = '#fff3c4'): void {
    const k = radius / 70;
    this.particle(x, y, 0, 0, 0.2, radius * 1.5, core, 'glow');
    this.particle(x, y, 0, 0, 0.34, radius * 1.15, hot, 'glow');
    for (let i = 0, c = this.count(10 * k + 6); i < c; i++) {
      const a = this.rng() * TAU, s = (80 + this.rng() * 260) * Math.sqrt(k);
      this.particle(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.25 + this.rng() * 0.3, 2 + this.rng() * 2.5, i % 3 ? hot : core, 'spark', 60, 2.2);
    }
    for (let i = 0, c = this.count(5 * k + 3); i < c; i++) {
      const a = this.rng() * TAU, s = (20 + this.rng() * 60) * Math.sqrt(k);
      this.particle(x + Math.cos(a) * radius * 0.25, y + Math.sin(a) * radius * 0.25, Math.cos(a) * s, Math.sin(a) * s - 22, 0.6 + this.rng() * 0.5, 9 + this.rng() * 12 * k, '#1c232c', 'smoke', -18, 1.4);
    }
    this.ring(x, y, radius * 1.15, hot, true);
    this.decal(x, y, radius * 0.9, 'scorch', '#0b141c');
  }

  /** Upward shower used for recruits and pickups. */
  fountain(x: number, y: number, color: string, n = 12): void {
    for (let i = 0, c = this.count(n); i < c; i++) {
      const a = -Math.PI / 2 + (this.rng() - 0.5) * 2.6, s = 70 + this.rng() * 160;
      this.particle(x + (this.rng() - 0.5) * 30, y, Math.cos(a) * s, Math.sin(a) * s, 0.4 + this.rng() * 0.3, 2 + this.rng() * 2, color, 'glow', 180, 1);
    }
  }

  /** Lingering embers (burning targets, exhaust). */
  ember(x: number, y: number, color: string): void {
    if (this.rng() > this.budget) return;
    this.particle(x + (this.rng() - 0.5) * 14, y + (this.rng() - 0.5) * 10, (this.rng() - 0.5) * 30, -30 - this.rng() * 50, 0.3 + this.rng() * 0.25, 2 + this.rng() * 2.5, color, 'glow', -40, 1);
  }

  /** Smoke puff (rocket trails). */
  puff(x: number, y: number, size = 7): void {
    if (this.rng() > this.budget) return;
    this.particle(x, y, (this.rng() - 0.5) * 16, 30 + this.rng() * 30, 0.2 + this.rng() * 0.12, size, '#3a4651', 'smoke', 0, 1.5);
  }

  ring(x: number, y: number, radius: number, color: string, fill = false): void {
    if (this.shockwaves.length >= 28) this.shockwaves.shift();
    this.shockwaves.push({ x, y, radius, color, life: 0.5, max: 0.5, fill });
  }

  text(x: number, y: number, text: string, color: string, size = 24): Floater {
    if (this.floaters.length >= 40) this.floaters.shift();
    const f: Floater = { x, y, vy: -52, life: 1, max: 1, text, color, size };
    this.floaters.push(f);
    return f;
  }

  decal(x: number, y: number, size: number, kind: Decal['kind'], color: string): void {
    if (this.budget < 0.5) return;
    if (this.decals.length >= 36) this.decals.shift();
    this.decals.push({ x, y, size, kind, color, life: 7, max: 7 });
  }

  ghost(x: number, y: number, vy: number, sprite: string, size: number): void {
    if (this.ghosts.length >= 48) this.ghosts.shift();
    this.ghosts.push({ x, y, vy, sprite, size, life: 0.16, max: 0.16 });
  }

  arc(x1: number, y1: number, x2: number, y2: number, color: string, width = 2.5, life = 0.16): void {
    if (this.arcs.length >= 40) this.arcs.shift();
    this.arcs.push({ x1, y1, x2, y2, color, width, life, max: life });
  }

  /** Reward mote that homes on a HUD position. */
  drop(x: number, y: number, kind: Loot['kind'], tx: number, ty: number): void {
    if (this.loot.length >= 40) return;
    const a = this.rng() * TAU, s = 90 + this.rng() * 110;
    this.loot.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: 0, kind, tx, ty });
  }

  /** `scroll` moves ground-bound effects with the road. */
  update(dt: number, scroll: number): void {
    const ps = this.particles;
    let n = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) { this.pool.push(p); continue; }
      const drag = 1 - Math.min(0.9, p.drag * dt);
      p.vx *= drag; p.vy = p.vy * drag + p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      ps[n++] = p;
    }
    ps.length = n;
    compact(this.shockwaves, dt, 0);
    for (const f of this.floaters) f.y += f.vy * dt;
    compact(this.floaters, dt, 0);
    for (const d of this.decals) d.y += scroll * dt;
    compact(this.decals, dt, 0);
    for (const g of this.ghosts) g.y += g.vy * dt;
    compact(this.ghosts, dt, 0);
    compact(this.arcs, dt, 0);
    n = 0;
    for (let i = 0; i < this.loot.length; i++) {
      const l = this.loot[i];
      l.life += dt;
      // burst outward briefly, then accelerate toward the HUD target
      const pull = Math.min(1, Math.max(0, (l.life - 0.16) * 3.2));
      const dx = l.tx - l.x, dy = l.ty - l.y, d = Math.hypot(dx, dy) || 1;
      if (d < 26 || l.life > 1.4) continue;
      const speed = 420 + pull * 900;
      l.vx += (dx / d * speed - l.vx) * pull * Math.min(1, dt * 9);
      l.vy += (dy / d * speed - l.vy) * pull * Math.min(1, dt * 9);
      l.x += l.vx * dt; l.y += l.vy * dt;
      this.loot[n++] = l;
    }
    this.loot.length = n;
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.6);
  }
}

function compact<T extends { life: number }>(items: T[], dt: number, min: number): void {
  let n = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    item.life -= dt;
    if (item.life > min) items[n++] = item;
  }
  items.length = n;
}
