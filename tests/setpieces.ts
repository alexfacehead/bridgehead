// The five chapter rules, the new enemy kinds, the trade-off gates and the
// boss signatures: each is pinned by a small direct scenario, then the whole
// campaign is checked for telegraph fairness and determinism.
import { World } from '../src/game/world';
import { LEVELS } from '../src/levels';
import { CHAPTERS } from '../src/levels/campaign';
import { generateLevel } from '../src/levels/generate';
import { Bullet, Boss, Mob } from '../src/game/entities';
import { updateSetpieces, telegraphCount } from '../src/game/setpieces';
import { clusterRadius } from '../src/game/formation';
import { simulateRun } from './bot';
import type { Input } from '../src/engine/input';
import type { LevelEvent, MobSpec } from '../src/levels/types';

function assert(condition: unknown, label: string): asserts condition { if (!condition) throw new Error(label); }
const input = { left: false, right: false, pointerActive: true, pointerDown: false, pointerType: 'mouse', pointerX: 270, pointerY: 500 } as Input;
type Systems = { spawnEvent(event: LevelEvent): void; collideBullets(): void; collideCluster(): void; integrateMobs(dt: number): void; updateBoss(dt: number): void };
const sys = (world: World): Systems => world as unknown as Systems;
function arena(troops = 20): World {
  const world = new World({ ...LEVELS[0], events: [] }); world.start(); world.addTroops(troops - world.cluster.count);
  return world;
}
function place(world: World, spec: MobSpec, x: number, y: number): Mob {
  const mob = world.makeMob(spec, x, y, 0); world.mobs.push(mob); return mob;
}
const step = (world: World, seconds: number): void => { for (let t = 0; t < seconds; t += 1 / 60) updateSetpieces(world, 1 / 60); };
const shot = (x: number, fromY: number, toY: number, damage = 10): Bullet => Object.assign(new Bullet(), { x, px: x, y: toY, py: fromY, damage, alive: true });

// ---- volatile chains ---------------------------------------------------------
{
  const w = arena();
  const volatile = place(w, { kind: 'volatile', hp: 5, contact: 2, speed: 0, blast: 20 }, 270, 300);
  const near = [place(w, { hp: 10, contact: 1, speed: 0 }, 300, 310), place(w, { hp: 10, contact: 1, speed: 0 }, 240, 330)];
  const far = place(w, { hp: 10, contact: 1, speed: 0 }, 270, 520);
  const second = place(w, { kind: 'volatile', hp: 5, contact: 2, speed: 0, blast: 20 }, 330, 340);
  const beyond = place(w, { hp: 10, contact: 1, speed: 0 }, 390, 370); // only the second blast reaches it
  w.damageTarget(volatile, 99, 'primary');
  assert(!volatile.alive && near.every(m => m.alive) && w.blasts.length === 1, 'a volatile primes a fuse instead of exploding instantly');
  step(w, 0.22);
  assert(near.every(m => !m.alive) && far.alive, 'the blast kills neighbours and spares enemies out of reach');
  assert(!second.alive && beyond.alive, 'a chained volatile detonates a beat later: a ripple, not a recursion');
  step(w, 0.25);
  assert(!beyond.alive && w.kills === 5, 'the chain carries the blast further down the file');
  const squad = arena(30), danger = place(squad, { kind: 'volatile', hp: 5, contact: 2, speed: 0, blast: 20 }, squad.cluster.centerX, squad.cluster.y - 30);
  squad.damageTarget(danger, 99, 'primary'); step(squad, 0.25);
  assert(squad.damageTaken >= 2 && squad.casualtiesByCause['Volatile blast'] >= 2, 'popping a volatile on top of the squad hurts');
}

// ---- new enemy kinds ---------------------------------------------------------
{
  const w = arena();
  const mother = place(w, { kind: 'splitter', hp: 20, contact: 2, speed: 0 }, 270, 300);
  w.damageTarget(mother, 99, 'primary');
  const young = w.mobs.filter(m => m.alive && m.young);
  assert(young.length === 2 && young[0].vx * young[1].vx < 0, 'a brood mother bursts into two young that scatter apart');
  for (const child of young) w.damageTarget(child, 99, 'primary');
  assert(w.mobs.filter(m => m.alive).length === 0, 'young never split again');

  const bulwark = place(w, { kind: 'shield', hp: 40, contact: 2, speed: 0, shield: 25 }, 270, 400);
  w.bullets = [shot(270, 460, 400, 10)]; sys(w).collideBullets();
  assert(bulwark.hp === 40 && bulwark.shieldHp === 15, 'a bulwark shield soaks direct fire');
  w.explodeAt(270, 400, 60, 12);
  assert(bulwark.hp === 28 && bulwark.shieldHp === 15, 'blasts go around the shield');
  w.bullets = [shot(270, 460, 400, 20)]; sys(w).collideBullets();
  w.bullets = [shot(270, 460, 400, 10)]; sys(w).collideBullets();
  assert(bulwark.shieldHp === 0 && bulwark.hp === 18, 'a broken shield exposes the bulwark');

  const ram = place(w, { kind: 'charger', hp: 500, contact: 4, speed: 0 }, 150, 100); ram.vy = 160; ram.triggerY = 240;
  for (let i = 0; i < 70; i++) sys(w).integrateMobs(1 / 60);
  assert(ram.state === 'windup' && w.laneThreats.some(threat => !threat.safe && Math.abs(threat.x - 150) < 1), 'a ram stops and paints its lane before rushing');
  const held = ram.y; for (let i = 0; i < 30; i++) sys(w).integrateMobs(1 / 60);
  assert(ram.y === held, 'the windup holds position for a readable beat');
  for (let i = 0; i < 40; i++) sys(w).integrateMobs(1 / 60);
  assert(ram.state === 'rush' && ram.y > held + 60, 'then it rushes straight down the lane');

  const totem = place(w, { kind: 'totem', hp: 30, contact: 0, speed: 0 }, 400, 300); totem.timer = 0.01;
  const pack = place(w, { hp: 10, contact: 1, speed: 0 }, 430, 330), distant = place(w, { hp: 10, contact: 1, speed: 0 }, 100, 700);
  sys(w).integrateMobs(1 / 60);
  assert(pack.hasteTimer > 0 && distant.hasteTimer === 0, 'a totem pulse hastes only its neighbours');
  totem.y = w.cluster.y; totem.x = w.cluster.centerX; const before = w.cluster.count; sys(w).collideCluster();
  assert(w.cluster.count === before && totem.alive, 'a totem is a device: touching it costs nothing');

  const seeker = arena(); const crawler = place(seeker, { hp: 10, contact: 1, speed: 0 }, 100, 300); crawler.vy = 0;
  for (let i = 0; i < 60; i++) sys(seeker).integrateMobs(1 / 60);
  assert(crawler.x > 110, 'packs close in on the squad instead of marching straight past it');
}

// ---- mortars: bait them onto the enemy --------------------------------------
{
  const w = arena(30);
  const brute = place(w, { kind: 'armored', hp: 40, contact: 3, speed: 0 }, 270, 300), bystander = place(w, { hp: 40, contact: 1, speed: 0 }, 430, 300);
  sys(w).spawnEvent({ atDistance: 0, type: 'strike', count: 1, interval: 1, damage: 5, enemyDamage: 60 });
  step(w, 0.5);
  assert(w.strikes.length === 1 && w.strikes[0].state === 'track' && Math.abs(w.strikes[0].x - 270) < 1, 'a mortar stripe tracks the squad first');
  step(w, 0.3);
  assert(w.strikes[0].state === 'lock', 'then it locks');
  w.cluster.centerX = 400; step(w, 1);
  assert(!brute.alive && bystander.alive && w.damageTaken === 0, 'the locked lane hits enemies inside it; a squad that stepped out is untouched');
  sys(w).spawnEvent({ atDistance: 0, type: 'strike', count: 1, interval: 1, damage: 5, enemyDamage: 60 });
  step(w, 1.7);
  assert(w.casualtiesByCause['Mortar strike'] >= 3, 'standing in the lane costs troops');
  const tiny = arena(4); sys(tiny).spawnEvent({ atDistance: 0, type: 'strike', count: 1, interval: 1, damage: 9, enemyDamage: 60 }); step(tiny, 1.7);
  assert(tiny.cluster.count === 2, 'a telegraphed hazard never takes more than half of a small squad');
}

// ---- energy curtains: fire through the gap ------------------------------------
{
  const w = arena();
  sys(w).spawnEvent({ atDistance: 0, type: 'wall', x: 270, gap: 100, drift: 0 });
  const wall = w.walls[0]; wall.y = 400;
  const hidden = place(w, { hp: 30, contact: 1, speed: 0 }, 150, 340), exposed = place(w, { hp: 30, contact: 1, speed: 0 }, 270, 340);
  w.bullets = [shot(150, 460, 300, 10), shot(270, 460, 300, 10)];
  sys(w).collideBullets();
  assert(hidden.hp === 30 && !w.bullets[0].alive, 'the curtain absorbs shots outside the gap');
  assert(exposed.hp === 20, 'shots through the gap land');
  const rocket = Object.assign(shot(150, 460, 300, 10), { explodeRadius: 74 }); w.bullets = [rocket]; sys(w).collideBullets();
  assert(hidden.hp === 30, 'explosives fizzle on the curtain rather than blasting through it');
  wall.vy = 200; step(w, 1);
  assert(w.walls.length === 0, 'the curtain collapses before it reaches the squad');
}

// ---- storm bands: stand in the calm eye ---------------------------------------
{
  const w = arena(40);
  sys(w).spawnEvent({ atDistance: 0, type: 'storm', x: 150, eye: 120, damage: 3, enemyDamage: 30, speed: 400 });
  const caught = place(w, { hp: 20, contact: 1, speed: 0 }, 400, 500), sheltered = place(w, { hp: 20, contact: 1, speed: 0 }, 150, 500);
  assert(w.laneThreats.some(threat => threat.safe && Math.abs(threat.x - w.storms[0].eyes[0].x) < 1), 'the eye is announced as the safe place to stand');
  w.cluster.centerX = w.storms[0].eyes[0].x; step(w, 2.3);
  assert(w.damageTaken === 0 && !caught.alive && sheltered.alive, 'inside the eye is safe; the band burns enemies outside it');
  sys(w).spawnEvent({ atDistance: 0, type: 'storm', x: 150, eye: 120, damage: 3, enemyDamage: 30, speed: 400 });
  w.cluster.centerX = 400; step(w, 2.3);
  assert(w.casualtiesByCause['Storm band'] >= 3, 'outside the eye the band takes troops');
  const big = arena(150); sys(big).spawnEvent({ atDistance: 0, type: 'storm', x: 20, eye: 110, damage: 3, enemyDamage: 0 });
  const reachLo = big.roadLeft + clusterRadius(big.cluster.count);
  assert(big.storms[0].eyes[0].x >= reachLo, 'an eye is always placed where even a huge squad can stand');
}

// ---- relay drones: hold position ----------------------------------------------
{
  const w = arena();
  sys(w).spawnEvent({ atDistance: 0, type: 'relay', x: 270, drift: 0, damage: 90, duration: 20 });
  const inBox = place(w, { hp: 60, contact: 1, speed: 0 }, 300, 400), outside = place(w, { hp: 60, contact: 1, speed: 0 }, 60, 400);
  w.cluster.centerX = 100; step(w, 2.5);
  assert(w.relays[0].fired === 0 && inBox.alive, 'a relay does nothing for a squad that is not under it');
  w.cluster.centerX = 270; step(w, 0.8);
  assert(w.relays[0].fired === 1 && !inBox.alive && outside.alive, 'holding under the relay fires its broadside into the footprint');
  step(w, 0.6);
  assert(w.relays[0].fired === 1, 'the relay needs time to recharge');
}

// ---- trade-off gates -----------------------------------------------------------
{
  const gate = (world: World, event: Record<string, unknown>): void => {
    sys(world).spawnEvent({ atDistance: 0, type: 'gate', x: 270, width: 200, ...event } as LevelEvent);
    world.gates[world.gates.length - 1].y = world.cluster.y; sys(world).collideCluster();
  };
  const w = arena(20); w.energy = 10;
  gate(w, { subtype: 'energy', value: 35 }); assert(w.energy === 45, 'energy gate charges Overdrive');
  w.shield = false; gate(w, { subtype: 'shield', value: 4 }); assert(w.shield && w.cluster.count === 20, 'shield gate raises a shield');
  gate(w, { subtype: 'shield', value: 4 }); assert(w.cluster.count === 24, 'a second shield gate pays troops instead');
  const rate = w.baseline.fireRate; gate(w, { subtype: 'boost', value: 15 }); assert(Math.abs(w.baseline.fireRate - rate * 1.15) < 1e-9, 'boost gate raises fire rate for the run');
  gate(w, { subtype: 'invest', value: 6, payout: 20, delay: 9 });
  assert(w.cluster.count === 18 && w.damageTaken === 0 && w.investments.length === 1, 'dispatched scouts are not casualties');
  step(w, 8.9); assert(w.cluster.count === 18, 'reserves are still on their way');
  step(w, 0.2); assert(w.cluster.count === 38, 'the detachment returns with reinforcements');
  const target = place(w, { hp: 50, contact: 1, speed: 0 }, 100, 300), tough = place(w, { hp: 500, contact: 1, speed: 0 }, 400, 300);
  gate(w, { subtype: 'barrage', value: 80 }); assert(!target.alive && tough.hp === 420, 'fire mission hits every enemy in view');
  const pair = arena(20);
  for (const [x, subtype] of [[145, 'energy'], [395, 'boost']] as const) sys(pair).spawnEvent({ atDistance: 0, type: 'gate', subtype, x, width: 178, value: 20, choiceId: 'fork' });
  pair.cluster.centerX = 145; for (const g of pair.gates) g.y = pair.cluster.y; sys(pair).collideCluster();
  assert(pair.gates.every(g => g.consumed) && pair.baseline.fireRate === LEVELS[0].baseline.fireRate, 'taking one side of a fork closes the other');
}

// ---- chapter bosses ------------------------------------------------------------
{
  const bossEvent = (hp: number): LevelEvent => ({ atDistance: 0, type: 'boss', x: 270, hp, contact: 6, fixedHp: true, smash: { power: 5, interval: 3, windup: 1 }, name: 'Par Boss', pattern: 'brood' });
  const par = arena(60), small = arena(6);
  sys(par).spawnEvent(bossEvent(2000)); sys(small).spawnEvent(bossEvent(2000));
  assert(par.boss!.maxHp === 2000, 'a squad at or above par faces the authored health pool, never more');
  assert(small.boss!.maxHp >= 2000 * 0.62 && small.boss!.maxHp < 2000, 'a squad far below par gets partial relief, not a free win');

  // brood: eggs rupture the boss
  const brood = arena(40); sys(brood).spawnEvent(bossEvent(4000)); const queen = brood.boss!;
  queen.state = 'fighting'; queen.y = 170; queen.specialTimer = 0.01; sys(brood).updateBoss(1 / 60);
  const eggs = brood.mobs.filter(m => m.kind === 'volatile' && m.bossBlast > 0);
  assert(eggs.length === 3, 'the brood boss sheds three volatile eggs');
  const hpBefore = queen.hp; brood.damageTarget(eggs[1], 999, 'primary'); step(brood, 0.25);
  assert(hpBefore - queen.hp >= queen.maxHp * 0.028, 'rupturing an egg beside the boss tears a chunk out of it');

  // bastion: only the port is open
  const fort = arena(40); sys(fort).spawnEvent({ ...bossEvent(4000), pattern: 'bastion' } as LevelEvent); const sentinel = fort.boss!;
  sentinel.y = 169.5; sys(fort).updateBoss(1 / 60);
  assert(sentinel.state === 'fighting' && sentinel.wall && fort.walls.includes(sentinel.wall), 'the bastion raises a barrier when the fight starts');
  const wall = sentinel.wall!, start = sentinel.hp;
  fort.bullets = [shot(wall.gapX + wall.gapWidth, 600, 100, 50)]; sys(fort).collideBullets();
  assert(sentinel.hp === start, 'shots outside the port never reach the bastion');
  fort.bullets = [shot(wall.gapX, 600, 100, 50)]; sys(fort).collideBullets();
  assert(sentinel.hp === start - 50, 'shots through the port do');
  fort.damageBoss(sentinel, 99999); assert(!wall.alive, 'the barrier falls with its boss');

  // ravager: caught in its own fire
  const pass = arena(40); sys(pass).spawnEvent({ ...bossEvent(4000), pattern: 'ravager' } as LevelEvent); const ravager = pass.boss!;
  ravager.state = 'fighting'; ravager.y = 170; ravager.specialTimer = 0.01; ravager.smashTimer = 99;
  sys(pass).updateBoss(1 / 60); step(pass, 0.9); const lane = pass.strikes[0];
  assert(lane && lane.bossFraction > 0, 'the ravager calls mortars on the squad');
  pass.cluster.centerX = lane.x + 200; const ravagerHp = ravager.hp; step(pass, 1);
  assert(ravagerHp - ravager.hp >= ravager.maxHp * 0.05 && pass.damageTaken === 0, 'a mortar baited under the ravager wounds it');
}

// ---- campaign structure and fairness --------------------------------------------
const signature: Record<number, (event: LevelEvent) => boolean> = {
  0: event => (event.type === 'mobWave' || event.type === 'stream') && event.mob.kind === 'volatile',
  1: event => event.type === 'strike',
  2: event => event.type === 'wall',
  3: event => event.type === 'storm',
  4: event => event.type === 'relay',
};
LEVELS.forEach((level, index) => {
  assert(level.events.some(signature[index]), `${level.name} teaches its signature rule`);
  assert(level.rule === CHAPTERS[index].rule && level.rule.length < 60, `${level.name} states its rule in one line`);
  assert(level.events.filter(event => event.type === 'checkpoint').length === 2 && level.events.filter(event => event.type === 'miniboss').length === 1, `${level.name} keeps the shared rhythm`);
  const boss = level.events.find(event => event.type === 'boss');
  assert(boss && boss.type === 'boss' && boss.fixedHp && boss.pattern === CHAPTERS[index].pattern, `${level.name} ends with its own boss`);
  assert(level.events.every((event, i, all) => i === 0 || all[i - 1].atDistance <= event.atDistance), `${level.name} timeline is ordered`);
  const forks = level.events.filter(event => event.type === 'gate' && event.choiceId);
  assert(forks.length >= 8 && new Set(forks.map(event => event.type === 'gate' && event.subtype)).size >= 3, `${level.name} offers several kinds of fork`);
});
assert(new Set(LEVELS.map(level => level.biome)).size === 5, 'every chapter has its own biome');

for (const difficulty of ['standard', 'veteran'] as const) for (const level of [...LEVELS, generateLevel(7)]) {
  let most = 0, peak = 0;
  const world = simulateRun(level, { difficulty, observe: w => { most = Math.max(most, telegraphCount(w)); peak = Math.max(peak, w.mobs.length); } });
  assert(world.status === 'won', `${difficulty} ${level.name} is winnable by an attentive player`);
  assert(most <= 2, `${difficulty} ${level.name} never stacks more than two hostile telegraphs (saw ${most})`);
  assert(peak >= 30, `${level.name} fields real hordes (peak ${peak})`);
}
const casual = simulateRun(LEVELS[0], { casual: true, lag: 0.3 });
assert(casual.status === 'won', 'a casual player who only dodges and collects can clear the opening chapter');
for (const level of LEVELS) assert(simulateRun(level, { active: false }).status === 'lost', `${level.name} cannot be cleared by standing still`);

// Effects are cosmetic: trimming them must not change a seeded run.
const full = simulateRun(LEVELS[2]), lean = simulateRun(LEVELS[2], { setup: w => { w.fx.budget = 0.1; } });
assert(full.score === lean.score && full.cluster.count === lean.cluster.count && full.kills === lean.kills, 'visual effects never feed back into the simulation');
// The world also plays correctly in the smaller steps used on 120 Hz displays.
assert(simulateRun(LEVELS[1], { fps: 120 }).status === 'won', 'campaign is playable in 120 Hz steps');
void Boss; void input;
console.log('Set pieces: chains, mortars, curtains, storm eyes, relays, new enemies, fork gates, boss signatures, telegraph cap and determinism passed.');
