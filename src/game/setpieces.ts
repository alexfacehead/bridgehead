// Set pieces: the one spatial rule each chapter teaches, plus the boss
// patterns that examine it. Every hazard here is telegraphed, hits the squad
// by its centre (so a large squad can still dodge), and at most two hostile
// telegraphs are ever live at once.
//
//   volatile chains  – blasts ripple through neighbours (and wound bosses)
//   mortar strikes   – a stripe tracks, locks, then hits the lane: enemies too
//   shield walls     – shots only pass through a drifting gap
//   storm bands      – a curtain sweeps the road; stand in the calm eye
//   relay drones     – hold position under one to fire its broadside
import type { World } from './world';
import { Wall, Mob, Boss, type Blast, type Strike, type StormBand, type StormEye, type Relay } from './entities';
import { clusterRadius } from './formation';
import { clamp, damp } from '../engine/math';
import { VIRTUAL } from './config';
import type { LevelEvent } from '../levels/types';

const TRACK_TIME = 0.7, LOCK_TIME = 0.8;

/** A telegraphed hazard never takes more than half of a small squad in one hit. */
function capped(w: World, damage: number): number { return Math.max(1, Math.min(damage, Math.floor(w.cluster.count / 2))); }
/** Share of the squad a misread telegraph costs, scaled by the chapter. */
function toll(w: World, fraction: number): number { return Math.ceil(w.cluster.count * fraction * (w.level.hazardScale ?? 1)); }

/** A single event that wipes out a crowd earns a beat of hit-stop and a callout. */
function bigBreak(w: World, kills: number, x: number, y: number): void {
  if (kills < 6) return;
  w.hitStop = Math.max(w.hitStop, 0.035);
  w.fx.text(x, y - 26, `×${kills}`, '#fff3a8', 20);
}

/** Friendly set-piece damage keeps pace with enemy health scaling. */
function pressure(w: World): number { return (w.difficulty === 'veteran' ? 1.35 : 1) * (1 + w.threat * 0.12); }

/** Live hostile telegraphs. New ones are only started below the cap. */
export function telegraphCount(w: World): number {
  let n = w.strikes.length;
  for (const queued of w.strikeQueue) if (queued.remaining > 0) n++;
  for (const band of w.storms) if (!band.crossed) n++;
  const boss = w.boss;
  if (boss && boss.state === 'fighting' && (boss.windupTimer > 0 || boss.lunging)) n++;
  return n;
}

// ---- spawning ----------------------------------------------------------------

function addStrike(w: World, damage: number, enemyDamage: number, width: number, bossFraction: number, source: string): void {
  w.strikes.push({ x: w.cluster.centerX, width, state: 'track', timer: TRACK_TIME, damage, enemyDamage, bossFraction, source });
  w.audioEvents.push('strikeTrack');
}

function queueStrikes(w: World, count: number, interval: number, make: () => void): void {
  w.strikeQueue.push({ timer: 0, remaining: count, interval, make });
}

function addBand(w: World, eyes: StormEye[], y: number, speed: number, damage: number, enemyDamage: number, drift: number): void {
  w.storms.push({ y, vy: speed, eyes, damage, enemyDamage, drift, crossed: false, age: 0 });
  w.audioEvents.push('storm');
}

/** Where the squad's centre can actually stand: eyes are always placed inside it. */
function reach(w: World): { lo: number; hi: number } {
  const r = clusterRadius(w.cluster.count);
  return { lo: w.roadLeft + r + 6, hi: w.roadRight - r - 6 };
}

export function spawnSetpiece(w: World, ev: LevelEvent, deferred = false): void {
  const s = w.layoutScale;
  // The road never shows more than two hostile telegraphs: a third waits its turn.
  if (!deferred && (ev.type === 'strike' || ev.type === 'storm') && (w.deferred.length > 0 || telegraphCount(w) >= 2)) { w.deferred.push(ev); return; }
  if (ev.type === 'strike') {
    const width = (ev.width ?? 76) * s, enemyDamage = ev.enemyDamage * pressure(w);
    queueStrikes(w, ev.count, ev.interval, () => addStrike(w, ev.damage, enemyDamage, width, 0, 'Mortar strike'));
  } else if (ev.type === 'wall') {
    const gap = ev.gap * s;
    const wall = new Wall(ev.x * s, gap, ev.drift, w.scrollSpeed, w.roadLeft + gap / 2 + 14, w.roadRight - gap / 2 - 14);
    w.walls.push(wall);
    w.audioEvents.push('wall');
  } else if (ev.type === 'storm') {
    const { lo, hi } = reach(w);
    const half = ev.eye * s / 2;
    addBand(w, [{ x: clamp(ev.x * s, Math.min(lo, hi), Math.max(lo, hi)), width: half * 2, doomed: false, closed: 0 }], -30, ev.speed ?? 250, ev.damage, ev.enemyDamage * pressure(w), ev.drift ?? 0);
  } else if (ev.type === 'relay') {
    w.relays.push({ x: ev.x * s, y: -40, vx: ev.drift, hoverY: w.cluster.y - 178, life: ev.duration, charge: 0, cooldown: 0.5,
      damage: ev.damage * pressure(w), radius: 58, boxW: 264, boxH: 420, fired: 0, flash: 0 });
    w.audioEvents.push('relay');
  }
}

// ---- per-frame update --------------------------------------------------------

export function updateSetpieces(w: World, dt: number): void {
  if (w.deferred.length && telegraphCount(w) < 2) spawnSetpiece(w, w.deferred.shift()!, true);
  if (w.blasts.length) updateBlasts(w, dt);
  if (w.strikes.length || w.strikeQueue.length) updateStrikes(w, dt);
  if (w.walls.length) updateWalls(w, dt);
  if (w.storms.length) updateStorms(w, dt);
  if (w.relays.length) updateRelays(w, dt);
  if (w.investments.length) {
    let n = 0;
    for (const inv of w.investments) {
      inv.timer -= dt;
      if (inv.timer <= 0) {
        w.addTroops(inv.payout);
        w.fx.text(w.cluster.centerX, w.cluster.y - 60, `+${inv.payout} RESERVES`, '#9bff66', 22);
        w.fx.fountain(w.cluster.centerX, w.cluster.y, '#9bff66', 22);
        w.fx.ring(w.cluster.centerX, w.cluster.y, 120, '#8aefd1', true);
        w.audioEvents.push('recruit');
      } else w.investments[n++] = inv;
    }
    w.investments.length = n;
  }
}

function updateBlasts(w: World, dt: number): void {
  // Blasts queued while resolving (chains) wait for the next frame: a ripple, not a recursion.
  const count = w.blasts.length;
  for (let i = 0; i < count; i++) {
    const blast = w.blasts[i];
    blast.timer -= dt;
    if (blast.timer <= 0) detonate(w, blast);
  }
  let n = 0;
  for (let i = 0; i < w.blasts.length; i++) if (w.blasts[i].timer > 0) w.blasts[n++] = w.blasts[i];
  w.blasts.length = n;
}

function detonate(w: World, blast: Blast): void {
  const { x, y, radius, damage } = blast;
  w.fx.explosion(x, y, radius, '#b8ff5a', '#f6ffd4');
  w.audioEvents.push('blast');
  w.shake = Math.max(w.shake, 8);
  const before = w.kills;
  for (let i = 0, n = w.mobs.length; i < n; i++) {
    const m = w.mobs[i];
    if (!m.alive) continue;
    const rr = radius + m.radius;
    if ((m.x - x) ** 2 + (m.y - y) ** 2 <= rr * rr) { w.damageTarget(m, damage, 'blast'); w.shove(m, x, y, radius); }
  }
  bigBreak(w, w.kills - before, x, y);
  const boss = w.boss;
  if (boss && boss.state !== 'dead' && boss.y >= 90 && Math.hypot(boss.x - x, boss.y - y) <= radius + boss.halfWidth) {
    w.damageBoss(boss, damage + boss.maxHp * blast.bossBlast, 'blast');
    if (blast.bossBlast > 0) w.fx.text(x, y - 20, 'RUPTURE', '#d8ff7a', 17);
  }
  for (const mini of w.miniBosses) if (mini.state !== 'dead' && Math.hypot(mini.x - x, mini.y - y) <= radius + mini.halfWidth) w.damageMini(mini, damage, 'blast');
  for (const h of w.hazards) {
    if (!h.alive || Math.abs(h.x - x) > radius + h.width / 2 || Math.abs(h.y - y) > radius + 22) continue;
    h.hp -= damage; h.hitFlash = 0.1;
    if (h.hp <= 0) breakHazard(w, h);
  }
  const c = w.cluster;
  if (blast.hurtSquad && Math.hypot(c.centerX - x, c.y - y) < radius + clusterRadius(c.count) * 0.35) {
    w.removeTroops(Math.max(2, toll(w, 0.05)), 'Volatile blast');
  }
}

function breakHazard(w: World, h: { alive: boolean; kind: 'mine' | 'barricade'; x: number; y: number }): void {
  h.alive = false;
  w.tallies.hazardsCleared++;
  if (h.kind === 'mine') w.blasts.push({ x: h.x, y: h.y, timer: 0.1, radius: 125, damage: 50 * pressure(w), bossBlast: 0, hurtSquad: false });
  else { w.fx.burst(h.x, h.y, '#99b2c5', 12, 1.2); w.audioEvents.push('boom'); }
}

function updateStrikes(w: World, dt: number): void {
  let q = 0;
  for (const queued of w.strikeQueue) {
    queued.timer -= dt;
    if (queued.timer <= 0 && queued.remaining > 0) { queued.make(); queued.remaining--; queued.timer = queued.interval; }
    if (queued.remaining > 0) w.strikeQueue[q++] = queued;
  }
  w.strikeQueue.length = q;
  const c = w.cluster;
  let n = 0;
  for (const strike of w.strikes) {
    strike.timer -= dt;
    if (strike.state === 'track') {
      // The stripe chases the squad a little slower than it can move.
      strike.x += clamp(c.centerX - strike.x, -520 * dt, 520 * dt);
      strike.x = clamp(strike.x, w.roadLeft + strike.width / 2, w.roadRight - strike.width / 2);
      if (strike.timer <= 0) { strike.state = 'lock'; strike.timer = LOCK_TIME; w.audioEvents.push('strikeLock'); }
      w.strikes[n++] = strike;
    } else if (strike.timer <= 0) impact(w, strike);
    else w.strikes[n++] = strike;
  }
  w.strikes.length = n;
}

function impact(w: World, strike: Strike): void {
  const half = strike.width / 2, x = strike.x, c = w.cluster;
  for (let y = 150, i = 0; y < VIRTUAL.height - 40; y += 120, i++) w.fx.explosion(x + (i % 2 ? 9 : -9), y, 52);
  w.fx.flash = Math.max(w.fx.flash, 0.14);
  w.shake = Math.max(w.shake, 12);
  w.audioEvents.push('strike');
  const before = w.kills;
  for (let i = 0, n = w.mobs.length; i < n; i++) {
    const m = w.mobs[i];
    if (m.alive && m.y > 0 && Math.abs(m.x - x) < half + m.radius) w.damageTarget(m, strike.enemyDamage, 'blast');
  }
  bigBreak(w, w.kills - before, x, c.y - 260);
  for (const mini of w.miniBosses) if (mini.state !== 'dead' && Math.abs(mini.x - x) < half + mini.halfWidth) w.damageMini(mini, strike.enemyDamage, 'blast');
  const boss = w.boss;
  if (boss && boss.state !== 'dead' && boss.y >= 90 && Math.abs(boss.x - x) < half + boss.halfWidth * 0.8) {
    w.damageBoss(boss, strike.enemyDamage + boss.maxHp * strike.bossFraction, 'blast');
    if (strike.bossFraction > 0) w.fx.text(boss.x, boss.y - boss.halfHeight - 20, 'CAUGHT IN ITS OWN FIRE', '#ffd28a', 16);
  }
  for (const h of w.hazards) if (h.alive && h.y > 0 && Math.abs(h.x - x) < half + h.width / 2) breakHazard(w, h);
  if (Math.abs(c.centerX - x) < half) {
    w.removeTroops(capped(w, Math.max(strike.damage, toll(w, 0.1))), strike.source);
  }
}

function updateWalls(w: World, dt: number): void {
  let n = 0;
  for (const wall of w.walls) {
    wall.age += dt;
    if (wall.hitFlash > 0) wall.hitFlash -= dt;
    if (!wall.bound) {
      wall.y += wall.vy * dt;
      // The curtain gives out before it reaches the squad: a last free-fire window.
      if (wall.y > 450) { wall.alive = false; w.fx.ring(wall.gapX, wall.y, 150, '#b9a4ff'); w.audioEvents.push('shieldbreak'); }
    }
    if (wall.ports) {
      wall.portTimer -= dt;
      if (wall.portTimer <= 0.6 && wall.nextX === null) wall.nextX = Math.abs(wall.gapX - wall.ports[0]) < Math.abs(wall.gapX - wall.ports[1]) ? wall.ports[1] : wall.ports[0];
      if (wall.portTimer <= 0 && wall.nextX !== null) { wall.gapX = wall.nextX; wall.nextX = null; wall.portTimer = 2.4; w.audioEvents.push('wall'); }
    } else {
      wall.gapX += wall.drift * dt;
      if (wall.gapX < wall.minX) { wall.gapX = wall.minX; wall.drift = Math.abs(wall.drift); }
      else if (wall.gapX > wall.maxX) { wall.gapX = wall.maxX; wall.drift = -Math.abs(wall.drift); }
    }
    if (wall.alive) w.walls[n++] = wall;
  }
  w.walls.length = n;
}

function updateStorms(w: World, dt: number): void {
  const c = w.cluster;
  let n = 0;
  for (const band of w.storms) {
    const before = band.y;
    band.y += band.vy * dt; band.age += dt;
    const eta = (c.y - band.y) / band.vy;
    for (const eye of band.eyes) {
      if (band.drift && !band.crossed) {
        const { lo, hi } = reach(w);
        eye.x += band.drift * dt;
        if (eye.x < lo) { eye.x = lo; band.drift = Math.abs(band.drift); } else if (eye.x > hi) { eye.x = hi; band.drift = -Math.abs(band.drift); }
      }
      if (eye.doomed && eta < 0.5) eye.closed = Math.min(1, eye.closed + dt / 0.2);
    }
    const calm = (x: number): boolean => band.eyes.some(eye => eye.closed < 0.5 && Math.abs(x - eye.x) <= eye.width / 2 + 4);
    if (band.enemyDamage > 0) for (let i = 0, count = w.mobs.length; i < count; i++) {
      const m = w.mobs[i];
      if (!m.alive || m.y <= before || m.y > band.y || calm(m.x)) continue;
      w.damageTarget(m, band.enemyDamage, 'blast');
      w.fx.spark(m.x, m.y, '#bfe9ff', 2);
    }
    if (!band.crossed && band.y >= c.y) {
      band.crossed = true;
      if (calm(c.centerX)) {
        w.audioEvents.push('dodge');
        w.energy = Math.min(100, w.energy + 3);
      } else {
        w.removeTroops(capped(w, Math.max(band.damage, toll(w, 0.08))), 'Storm band');
        w.fx.flash = Math.max(w.fx.flash, 0.28);
        w.fx.arc(c.centerX - 120, c.y - 4, c.centerX + 120, c.y + 4, '#d8f4ff', 4, 0.22);
        w.shake = Math.max(w.shake, 12);
        w.audioEvents.push('thunder');
      }
    }
    if (band.y < VIRTUAL.height + 50) w.storms[n++] = band;
  }
  w.storms.length = n;
}

function updateRelays(w: World, dt: number): void {
  const c = w.cluster;
  let n = 0;
  for (const relay of w.relays) {
    relay.life -= dt;
    if (relay.flash > 0) relay.flash -= dt;
    relay.cooldown = Math.max(0, relay.cooldown - dt);
    if (relay.life <= 0) { relay.y -= 280 * dt; relay.charge = 0; }
    else {
      relay.y += (relay.hoverY - relay.y) * damp(3.2, dt);
      relay.x += relay.vx * dt;
      const lo = w.roadLeft + 76, hi = w.roadRight - 76;
      if (relay.x < lo) { relay.x = lo; relay.vx = Math.abs(relay.vx); } else if (relay.x > hi) { relay.x = hi; relay.vx = -Math.abs(relay.vx); }
      const linked = Math.abs(c.centerX - relay.x) < relay.radius && Math.abs(relay.y - relay.hoverY) < 40;
      relay.charge = clamp(relay.charge + (linked ? dt / 0.6 : -dt * 1.6), 0, 1);
      if (relay.charge >= 1 && relay.cooldown <= 0) broadside(w, relay);
    }
    if (relay.y > -90) w.relays[n++] = relay;
  }
  w.relays.length = n;
}

function broadside(w: World, relay: Relay): void {
  relay.charge = 0; relay.cooldown = 2.3; relay.fired++; relay.flash = 0.35;
  const left = relay.x - relay.boxW / 2, right = relay.x + relay.boxW / 2, top = relay.y - relay.boxH, bottom = relay.y - 14;
  let arcs = 0;
  const before = w.kills;
  for (let i = 0, n = w.mobs.length; i < n; i++) {
    const m = w.mobs[i];
    if (!m.alive || m.x < left - m.radius || m.x > right + m.radius || m.y < top || m.y > bottom) continue;
    if (arcs++ < 14) w.fx.arc(relay.x, relay.y - 10, m.x, m.y, '#8cf7ff', 2.6, 0.2);
    w.damageTarget(m, relay.damage, 'blast');
  }
  bigBreak(w, w.kills - before, relay.x, relay.y - 90);
  for (const mini of w.miniBosses) if (mini.state !== 'dead' && mini.x > left - mini.halfWidth && mini.x < right + mini.halfWidth && mini.y > top && mini.y < bottom) {
    w.fx.arc(relay.x, relay.y - 10, mini.x, mini.y, '#8cf7ff', 4, 0.24); w.damageMini(mini, relay.damage * 1.5, 'blast');
  }
  const boss = w.boss;
  if (boss && boss.state !== 'dead' && boss.y >= 90 && boss.x > left - boss.halfWidth && boss.x < right + boss.halfWidth && boss.y + boss.halfHeight > top) {
    w.fx.arc(relay.x, relay.y - 10, boss.x, boss.y + boss.halfHeight * 0.5, '#8cf7ff', 5, 0.26);
    w.damageBoss(boss, relay.damage * 1.5 + boss.maxHp * 0.03, 'blast');
  }
  w.fx.ring(relay.x, relay.y, 150, '#8cf7ff', true);
  w.fx.flash = Math.max(w.fx.flash, 0.12);
  w.shake = Math.max(w.shake, 9);
  w.audioEvents.push('broadside');
  w.fx.text(relay.x, relay.y - 44, 'BROADSIDE', '#aefaff', 18);
}

// ---- boss signatures ---------------------------------------------------------

function bindWall(w: World, boss: Boss, gap: number, drift: number): void {
  const wall = new Wall(boss.x, gap, drift, 0, boss.x - 78, boss.x + 78, true);
  wall.y = boss.y + boss.halfHeight + 30;
  boss.wall = wall;
  w.walls.push(wall);
  w.audioEvents.push('wall');
}

export function startBossSignature(w: World, boss: Boss): void {
  boss.specialTimer = 2.4;
  if (boss.pattern === 'bastion') { bindWall(w, boss, 118, 62); boss.summonTimer = 5; }
  if (boss.pattern === 'architect') { boss.mode = 0; boss.modeTimer = 4.2; boss.specialTimer = 1.2; }
}

export function endBossSignature(w: World, boss: Boss): void {
  if (boss.wall) { boss.wall.alive = false; boss.wall = null; }
  for (const wall of w.walls) if (wall.bound) wall.alive = false;
}

function shedEggs(w: World, boss: Boss): void {
  const flank = boss.enraged;
  const xs = flank ? [-205, -150, 150, 205] : [-92, 0, 92];
  const vy = w.scrollSpeed * (flank ? 0.95 : 0.6);
  for (const dx of xs) {
    const x = clamp(boss.x + dx, w.roadLeft + 18, w.roadRight - 18);
    const egg = w.makeMob({ kind: 'volatile', hp: Math.max(8, boss.maxHp * 0.006), contact: 2, speed: 0, radius: 14, blast: 16 }, x, boss.y + boss.halfHeight * (flank ? 0.2 : 0.9), vy);
    egg.hp = egg.maxHp = Math.max(8, boss.maxHp * 0.006);
    egg.bossBlast = 0.028;
    w.mobs.push(egg);
  }
  boss.smashAnim = 0.6;
  w.fx.ring(boss.x, boss.y + boss.halfHeight, 120, '#c8ff6b');
  w.audioEvents.push('egg');
}

function stormFrom(w: World, boss: Boss): void {
  const { lo, hi } = reach(w), c = w.cluster;
  const span = Math.max(0, hi - lo), width = Math.min(112, Math.max(84, span * 0.42));
  const pick = (side: number): number => clamp(c.centerX + side * (120 + w.rng() * 100), lo, hi);
  // Force a move: prefer the side with more room.
  const side = (c.centerX - lo > hi - c.centerX ? -1 : 1) * (w.rng() < 0.25 ? -1 : 1);
  const eyes: StormEye[] = [{ x: pick(side), width, doomed: false, closed: 0 }];
  if (boss.enraged && span > 150) {
    const other = pick(-side);
    if (Math.abs(other - eyes[0].x) > width + 20) {
      eyes.push({ x: other, width, doomed: false, closed: 0 });
      eyes[w.rng() < 0.5 ? 0 : 1].doomed = true; // forecast 1.2 s out, shut just before arrival
    }
  }
  addBand(w, eyes, boss.y + boss.halfHeight, 250, Math.max(3, boss.smashPower - 1), 0, 0);
}

export function updateBossSignature(w: World, boss: Boss, dt: number): void {
  const phase2 = boss.enraged;
  switch (boss.pattern) {
    case 'brood':
      boss.specialTimer -= dt;
      if (boss.specialTimer <= 0) { shedEggs(w, boss); boss.specialTimer = phase2 ? 3.9 : 5.2; }
      break;
    case 'ravager':
      // Mortars and lunges alternate; the boss can be caught in its own fire.
      boss.specialTimer -= dt;
      if (boss.specialTimer <= 0 && telegraphCount(w) === 0) {
        const fire = (): void => addStrike(w, boss.smashPower, 40 * pressure(w), 76, 0.05, boss.name + ' mortar');
        queueStrikes(w, phase2 ? 2 : 1, 0.9, fire);
        boss.specialTimer = phase2 ? 4.4 : 5;
        boss.smashTimer = Math.max(boss.smashTimer, phase2 ? 2.6 : 1.9); // no lunge until the lane clears
      }
      break;
    case 'bastion': {
      const wall = boss.wall;
      if (wall) {
        wall.y = boss.y + boss.halfHeight + 30;
        wall.minX = Math.max(w.roadLeft + wall.gapWidth / 2 + 8, boss.x - 78); wall.maxX = Math.min(w.roadRight - wall.gapWidth / 2 - 8, boss.x + 78);
        if (phase2) {
          // Phase II: the port stops sliding and hops between the shoulders.
          if (!wall.ports) { wall.portTimer = 1.6; w.fx.text(boss.x, wall.y + 26, 'PORTS SHIFTING', '#d5c8ff', 16); }
          wall.ports = [wall.minX + 6, wall.maxX - 6];
        }
      }
      boss.summonTimer -= dt;
      if (boss.summonTimer <= 0) { w.bossSummon(boss); boss.summonTimer = phase2 ? 4.6 : 5.6; }
      break;
    }
    case 'tempest':
      boss.specialTimer -= dt;
      if (boss.specialTimer <= 0 && telegraphCount(w) === 0) { stormFrom(w, boss); boss.specialTimer = phase2 ? 2.9 : 3.5; boss.smashTimer = Math.max(boss.smashTimer, 2.5); }
      break;
    case 'architect': {
      // The final exam cycles the campaign's rules: mortars, barrier, storm.
      boss.modeTimer -= dt;
      if (boss.modeTimer <= 0 && telegraphCount(w) === 0) {
        if (boss.wall) { boss.wall.alive = false; boss.wall = null; }
        boss.mode = (boss.mode + 1) % 3; boss.modeTimer = boss.mode === 1 ? (phase2 ? 4.6 : 5.2) : (phase2 ? 4 : 4.6); boss.specialTimer = 0.9;
        w.bossSummon(boss, phase2 ? 'swarm' : 'grunt');
        w.fx.text(boss.x, boss.y + boss.halfHeight + 60, ['MORTARS', 'BARRIER', 'STORM'][boss.mode], '#ffc4f1', 20);
        w.audioEvents.push('warning');
        if (boss.mode === 1) bindWall(w, boss, 112, 68);
      }
      if (boss.mode === 0) {
        boss.smashTimer = Math.max(boss.smashTimer, 1.2);
        boss.specialTimer -= dt;
        if (boss.specialTimer <= 0 && telegraphCount(w) === 0) {
          addStrike(w, boss.smashPower, 40 * pressure(w), 76, 0.04, boss.name + ' mortar');
          boss.specialTimer = phase2 ? 1.75 : 2.3;
        }
      } else if (boss.mode === 1) {
        const wall = boss.wall;
        if (wall) {
          wall.y = boss.y + boss.halfHeight + 30;
          wall.minX = Math.max(w.roadLeft + wall.gapWidth / 2 + 8, boss.x - 78); wall.maxX = Math.min(w.roadRight - wall.gapWidth / 2 - 8, boss.x + 78);
          if (phase2) { if (!wall.ports) wall.portTimer = 1.6; wall.ports = [wall.minX + 6, wall.maxX - 6]; }
        }
      } else {
        boss.smashTimer = Math.max(boss.smashTimer, 1.2);
        boss.specialTimer -= dt;
        if (boss.specialTimer <= 0 && telegraphCount(w) === 0) { stormFrom(w, boss); boss.specialTimer = phase2 ? 2.7 : 3.2; }
      }
      break;
    }
  }
}

export type { Mob };
