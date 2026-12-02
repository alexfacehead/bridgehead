import type { Level, LevelEvent, Biome, MobSpec, Formation, BossPattern } from './types';

// Five chapters, five rules. Each chapter teaches one spatial idea under low
// pressure, combines it with a specialist, then lets its boss examine it:
//
//   1 Tidal Outpost   – volatiles chain: line a blast up and a file disappears
//   2 Ember Pass      – mortars hit the whole lane: bait them onto the enemy
//   3 Nightfall Relay – energy curtains: fire through the drifting gap
//   4 Stormfront      – storm bands: be inside the calm eye when one lands
//   5 The Rift        – relay drones: hold position to fire a broadside
//
// Every run follows the same ~85 second rhythm: teach, first horde and fork,
// command stop, rule + specialist, mini-boss, reward, peak horde, boss.
export const CHAPTERS = [
  { name: 'Tidal Outpost', subtitle: 'Secure the coastal supply route', biome: 'ocean', boss: 'Ironclaw', pattern: 'brood', color: '#f5804b',
    rule: 'Green volatiles chain. One shot can clear a whole file.', mini: 'Bombardier', archetype: 'bomber', weapons: ['burst', 'rocket'], bossHp: 7200 },
  { name: 'Ember Pass', subtitle: 'Break through the canyon ambush', biome: 'canyon', boss: 'The Ravager', pattern: 'ravager', color: '#e95b53',
    rule: 'Mortars hit the whole lane. Bait them onto the enemy.', mini: 'Rifle Drone', archetype: 'gunner', weapons: ['smg', 'sniper'], bossHp: 7600 },
  { name: 'Nightfall Relay', subtitle: 'Silence the machines in the void', biome: 'void', boss: 'Null Sentinel', pattern: 'bastion', color: '#a785ef',
    rule: 'The curtain eats every shot. Fire through the gap.', mini: 'Acid Spitter', archetype: 'spitter', weapons: ['burst', 'laser'], bossHp: 4200 },
  { name: 'Stormfront', subtitle: 'Push back the coastal invasion', biome: 'storm', boss: 'Leviathan', pattern: 'tempest', color: '#47b8d8',
    rule: 'Lightning sweeps the road. Stand in the calm eye.', mini: 'Heavy Gunner', archetype: 'gunner', weapons: ['shotgun', 'ricochet'], bossHp: 8200 },
  { name: 'The Rift', subtitle: 'Close the breach. Bring everyone home.', biome: 'rift', boss: 'The Architect', pattern: 'architect', color: '#d577d4',
    rule: 'Hold under a relay drone to fire its broadside.', mini: 'Rift Warden', archetype: 'bomber', weapons: ['laser', 'rocket'], bossHp: 11500 },
] as const;

const PHASE_MID = 3.4, PHASE_LATE = 7;
/** Horde density: authored fodder counts are multiplied by this (heavies are not). */
const CROWD = 1.65;
const FODDER = new Set(['grunt', 'runner', 'swarm']);

/** Small authoring vocabulary so each chapter reads as a sequence of beats. */
class Timeline {
  events: LevelEvent[] = [];
  private pairs = 0;
  /** Enemy durability grows gently by chapter; permanent training outpaces it. */
  readonly h: number;
  constructor(readonly index: number) { this.h = 1 + index * 0.2; }

  // --- enemy kinds (hp before the chapter multiplier) ---
  // From Stormfront on the rank and file hit harder: a leak costs two troops, not one.
  grunt(hp: number): MobSpec { return { kind: 'grunt', hp: hp * this.h, contact: this.index >= 3 ? 2 : 1, speed: 8, radius: 14 }; }
  runner(hp: number): MobSpec { return { kind: 'runner', hp: hp * this.h, contact: this.index >= 3 ? 2 : 1, speed: 85, radius: 13 }; }
  swarm(hp = 3): MobSpec { return { kind: 'swarm', hp: hp * this.h, contact: 1, speed: 62, radius: 9 }; }
  armored(hp: number): MobSpec { return { kind: 'armored', hp: hp * this.h, contact: 3, speed: 8, radius: 21 }; }
  shooter(hp: number): MobSpec { return { kind: 'shooter', hp: hp * this.h, contact: 1, speed: 8, radius: 17 }; }
  volatile(blast = 20, hp = 10): MobSpec { return { kind: 'volatile', hp: hp * this.h, contact: 2, speed: 8, radius: 15, blast: blast * this.h }; }
  bulwark(hp: number, shield: number): MobSpec { return { kind: 'shield', hp: hp * this.h, contact: 2, speed: 0, radius: 18, shield: shield * this.h }; }
  splitter(hp: number): MobSpec { return { kind: 'splitter', hp: hp * this.h, contact: 2, speed: 4, radius: 18 }; }
  charger(hp: number): MobSpec { return { kind: 'charger', hp: hp * this.h, contact: 4, speed: 20, radius: 17 }; }
  totem(hp: number): MobSpec { return { kind: 'totem', hp: hp * this.h, contact: 0, speed: 0, radius: 16 }; }

  /**
   * The squad roughly doubles between each command stop, so the same enemy
   * needs more health later in the run to stay on screen long enough to matter.
   * Everything that damages enemies (blasts, mortars, relays) scales with it.
   */
  phase(at: number): number { return at < 2960 ? 1 : at < 6720 ? PHASE_MID : PHASE_LATE; }
  private scaled(mob: MobSpec, at: number): MobSpec {
    const k = this.phase(at);
    return { ...mob, hp: mob.hp * k, blast: mob.blast === undefined ? undefined : mob.blast * k, shield: mob.shield === undefined ? undefined : mob.shield * k };
  }

  // --- beats ---
  say(at: number, text: string, duration = 4.5): void { this.events.push({ atDistance: at, type: 'briefing', text, duration }); }
  wave(at: number, formation: Formation, count: number, mob: MobSpec, x = 270, spread = 320, jitterY = 26): void {
    if (count >= 8 && FODDER.has(mob.kind ?? 'grunt')) count = Math.round(count * CROWD);
    this.events.push({ atDistance: at, type: 'mobWave', formation, count, x, spread, jitterX: formation === 'column' ? 3 : 10, jitterY: formation === 'column' ? 0 : jitterY, mob: this.scaled(mob, at) });
  }
  one(at: number, mob: MobSpec, x: number): void {
    this.events.push({ atDistance: at, type: 'mobWave', formation: 'line', count: 1, x, spread: 0, jitterX: 0, jitterY: 0, mob: this.scaled(mob, at) });
  }
  /** A single file, head first. `slots` chooses what marches in each position. */
  file(at: number, x: number, slots: MobSpec[], pitch = 38): void {
    slots.forEach((mob, i) => this.one(at + i * pitch, mob, x));
  }
  stream(at: number, x: number, count: number, sway: number, wavelength = 520, phase = 0, mob: MobSpec = this.swarm()): void {
    this.events.push({ atDistance: at, type: 'stream', x, count: Math.round(count * CROWD), sway, wavelength, spacing: 25, phase, mob: this.scaled(mob, at) });
  }
  /** Either/or fork. Both gates share a choice id: taking one closes the other. */
  fork(at: number, left: ForkSide, right: ForkSide): void {
    const id = `pair-${this.pairs++}`;
    for (const [side, x] of [[left, 145], [right, 395]] as const) this.events.push(this.gate(at, side, x, 178, id));
  }
  private gate(at: number, side: ForkSide, x: number, width: number, choiceId?: string): LevelEvent {
    if (side.kind === 'bump') return { atDistance: at, type: 'gate', subtype: 'bump', x, width, troops: side.troops, choiceId };
    if (side.kind === 'charge') return { atDistance: at, type: 'gate', subtype: 'charge', x, width, choiceId,
      params: { threshold: side.threshold + this.index * 4, costPerTroop: side.cost, cap: side.cap } };
    return { atDistance: at, type: 'gate', subtype: side.kind, x, width, value: side.value, payout: side.payout, delay: side.delay, choiceId };
  }
  recruits(at: number, troops: number, x = 270, width = 240): void { this.events.push({ atDistance: at, type: 'gate', subtype: 'bump', x, width, troops }); }
  multiplier(at: number, factor: number): void { this.events.push({ atDistance: at, type: 'gate', subtype: 'bump', x: 270, width: 200, troops: 0, multiplier: factor }); }
  barrel(at: number, drops: string, hp: number, x = 270): void { this.events.push({ atDistance: at, type: 'barrel', x, hp, drops }); }
  checkpoint(at: number): void { this.events.push({ atDistance: at, type: 'checkpoint' }); }
  mine(at: number, x: number): void { this.events.push({ atDistance: at, type: 'hazard', kind: 'mine', x, width: 72, hp: 16 + this.index * 8, damage: 5 + this.index }); }
  barricade(at: number, x: number): void { this.events.push({ atDistance: at, type: 'hazard', kind: 'barricade', x, width: 112, hp: 85 + this.index * 20, damage: 5 + this.index }); }
  /** `gentle` strikes and bands are the tutorial copies: they sting, they do not end runs. */
  strikes(at: number, count: number, interval = 1.7, gentle = false): void {
    this.events.push({ atDistance: at, type: 'strike', count, interval, damage: gentle ? 2 : 4 + this.index, enemyDamage: 60 * this.h * this.phase(at) });
  }
  wall(at: number, x: number, gap: number, drift: number): void { this.events.push({ atDistance: at, type: 'wall', x, gap, drift }); }
  storm(at: number, x: number, eye = 118, drift = 0, speed = 235, gentle = false): void {
    this.events.push({ atDistance: at, type: 'storm', x, eye, damage: gentle ? 1 : 3 + Math.floor(this.index / 2), enemyDamage: 22 * this.h * this.phase(at), speed, drift });
  }
  relay(at: number, x: number, drift: number, duration = 10): void {
    this.events.push({ atDistance: at, type: 'relay', x, drift, damage: 55 * this.h * this.phase(at), duration });
  }
}

type ForkSide =
  | { kind: 'bump'; troops: number }
  | { kind: 'charge'; threshold: number; cost: number; cap: number }
  | { kind: 'energy' | 'shield' | 'barrage' | 'boost'; value: number; payout?: number; delay?: number }
  | { kind: 'invest'; value: number; payout: number; delay: number };

export function campaignLevel(index: number): Level {
  const chapter = CHAPTERS[index];
  const t = new Timeline(index);
  const g = (hp: number): MobSpec => t.grunt(hp);

  // ---- shared spine: the same beats in every chapter -------------------------
  t.recruits(0, 4);
  t.fork(820, { kind: 'bump', troops: 4 }, { kind: 'charge', threshold: 18, cost: 5, cap: 10 });
  t.barrel(1180, chapter.weapons[0], 14);
  t.checkpoint(2960);
  t.fork(3080, { kind: 'charge', threshold: 40, cost: 7, cap: 13 }, { kind: 'bump', troops: 5 });
  t.events.push({ atDistance: 5200, type: 'miniboss', x: 270, hp: (560 + index * 190) * (1 + Math.min(index, 4) * 0.025), contact: 3, speed: 175,
    smash: { power: 4 + index, interval: (2.6 - index * 0.15) * (index ? 0.96 : 1), windup: 0.9 }, name: chapter.mini,
    archetype: chapter.archetype, color: chapter.color, size: 62 });
  t.barrel(6380, chapter.weapons[1], 32);
  t.checkpoint(6720);
  t.multiplier(6860, 1.5);

  switch (index) {
    case 0: { // ---- Tidal Outpost: chains --------------------------------------
      const v = (): MobSpec => t.volatile(20, 9);
      t.say(140, 'GREEN VOLATILES CHAIN · Pop one and the whole file goes with it.');
      t.file(270, 190, [g(3), g(3), v(), g(3), g(3)]);
      t.file(540, 350, [g(3), v(), g(3), g(3), v(), g(3)]);
      // first horde + fork
      t.stream(1480, 270, 18, 150);
      t.wave(1800, 'crescent', 12, g(5), 270, 300);
      t.one(1860, v(), 200); t.one(1860, v(), 340);
      t.stream(2300, 120, 12, 46, 420);
      t.mine(2660, 390); t.one(2700, v(), 345); t.one(2730, v(), 435);
      // rule + specialist: brood mothers
      t.say(3380, 'BROOD MOTHERS SPLIT · Finish the young before they spread.');
      t.one(3520, t.splitter(26), 200); t.one(3600, t.splitter(26), 340);
      t.stream(3920, 190, 16, 80, 460); t.stream(3920, 350, 16, 80, 460, Math.PI);
      t.one(4060, v(), 270);
      t.file(4420, 150, [t.armored(30), v(), t.armored(30)], 62);
      t.file(4480, 390, [t.armored(30), v(), t.armored(30)], 62);
      t.wave(4800, 'line', 3, t.shooter(20), 270, 260);
      t.stream(5420, 270, 14, 130);
      // reward: commit a detachment now, or take the sure thing
      t.fork(6120, { kind: 'invest', value: 5, payout: 16, delay: 9 }, { kind: 'bump', troops: 6 });
      // peak horde
      t.wave(7300, 'crescent', 26, g(9), 270, 390);
      for (const x of [150, 230, 310, 390]) t.one(7370, t.volatile(26, 10), x);
      t.stream(7650, 180, 20, 110); t.stream(7820, 360, 20, 110, 520, Math.PI);
      t.one(8120, t.splitter(34), 190); t.one(8120, t.splitter(34), 350);
      t.file(8320, 270, [g(9), t.volatile(26), g(9), g(9), t.volatile(26), g(9), g(9), t.volatile(26)]);
      t.wave(8620, 'block', 24, g(10), 270, 360);
      for (const x of [170, 270, 370]) t.one(8700, t.volatile(28, 10), x);
      t.fork(9120, { kind: 'shield', value: 4 }, { kind: 'bump', troops: 7 });
      break;
    }
    case 1: { // ---- Ember Pass: mortars and rams -------------------------------
      t.say(140, 'MORTAR STRIPES TRACK YOU · Lead them onto the enemy, then step aside.');
      t.file(300, 270, [t.armored(26), t.armored(26)], 70);
      t.strikes(560, 1, 1.7, true);
      t.say(1380, 'RAMS PAINT THEIR LANE · Sidestep, or drop them before the rush.');
      t.one(1500, t.charger(26), 270);
      t.wave(1880, 'block', 14, g(6), 185, 230);
      t.strikes(2060, 2);
      t.one(2320, t.charger(30), 150); t.one(2450, t.charger(30), 390);
      t.mine(2700, 160); t.wave(2760, 'wedge', 6, t.runner(5), 380, 120);
      // rule + specialist: armoured columns only mortars crack quickly
      t.say(3380, 'ARMOURED COLUMN · Too thick to shoot through. Call the mortars in.');
      t.file(3520, 300, [t.armored(40), t.armored(40), t.armored(40), t.armored(40)], 60);
      t.strikes(3760, 3, 1.9);
      t.wave(4080, 'crescent', 14, g(7), 270, 320);
      t.one(4320, t.charger(34), 190); t.one(4420, t.charger(34), 350);
      t.wave(4780, 'line', 3, t.shooter(22), 190, 220);
      t.wave(4900, 'wedge', 8, t.runner(7), 370, 200);
      t.wave(5560, 'line', 8, g(8), 270, 340);
      // reward: a fire mission now, or more rifles for later (the horde is already in view)
      t.fork(6120, { kind: 'barrage', value: Math.round(80 * t.h * t.phase(6120)) }, { kind: 'bump', troops: 7 });
      t.wave(6200, 'crescent', 16, g(9), 270, 380);
      // peak
      t.wave(7300, 'block', 30, g(10), 270, 400);
      t.strikes(7480, 3, 1.8);
      t.one(8000, t.charger(38), 150); t.one(8090, t.charger(38), 270); t.one(8180, t.charger(38), 390);
      t.wave(8380, 'wedge', 10, t.runner(9), 270, 300);
      t.file(8600, 240, [t.armored(48), t.armored(48), t.armored(48), t.armored(48), t.armored(48)], 58);
      t.strikes(8780, 2, 1.8);
      t.fork(9120, { kind: 'shield', value: 4 }, { kind: 'bump', troops: 7 });
      break;
    }
    case 2: { // ---- Nightfall Relay: curtains, bulwarks, totems ----------------
      t.say(140, 'ENERGY CURTAIN · It eats every shot. Fire through the moving gap.');
      t.wall(330, 270, 120, 46);
      t.wave(420, 'line', 5, g(4), 270, 300, 0);
      t.say(1380, 'BULWARKS CARRY SHIELDS · Break the barrier or shoot between them.');
      t.one(1500, t.bulwark(34, 40), 200); t.one(1500, t.bulwark(34, 40), 345);
      t.one(1590, t.shooter(18), 272);
      t.wall(1900, 200, 96, 62);
      t.wave(1990, 'line', 6, g(6), 270, 340, 0);
      t.say(2180, 'HASTE TOTEMS · Their pulse speeds the pack. Break them first.');
      t.one(2330, t.totem(30), 130); t.wave(2380, 'cloud', 8, g(6), 150, 130);
      t.one(2700, t.totem(30), 410); t.wave(2740, 'cloud', 8, g(6), 390, 130);
      // rule + specialist
      t.wall(3500, 340, 88, 70);
      t.one(3590, t.totem(34), 200); t.one(3590, t.totem(34), 340);
      t.wave(3640, 'block', 8, g(7), 270, 300);
      t.one(4120, t.bulwark(34, 40), 150); t.one(4120, t.bulwark(34, 40), 270); t.one(4120, t.bulwark(34, 40), 390);
      t.wave(4230, 'wedge', 8, t.runner(7), 270, 240);
      t.wall(4620, 180, 86, -76);
      t.wave(4710, 'line', 4, t.shooter(22), 270, 340, 0);
      t.one(5480, t.bulwark(40, 46), 180); t.one(5480, t.bulwark(40, 46), 360);
      // reward
      t.fork(6120, { kind: 'energy', value: 35 }, { kind: 'bump', troops: 6 });
      // peak
      t.wall(7300, 270, 86, 80);
      t.wave(7390, 'block', 11, g(9), 270, 380);
      t.one(7420, t.totem(40), 150); t.one(7420, t.totem(40), 390);
      for (const x of [150, 270, 390]) t.one(7900, t.bulwark(34, 38), x);
      t.stream(7960, 270, 16, 150, 460);
      t.wall(8400, 380, 84, -86);
      t.wave(8490, 'line', 4, t.shooter(24), 270, 340, 0);
      t.one(8490, t.totem(40), 270);
      t.wave(8800, 'crescent', 18, g(10), 270, 380);
      t.fork(9120, { kind: 'shield', value: 4 }, { kind: 'bump', troops: 7 });
      break;
    }
    case 3: { // ---- Stormfront: calm eyes --------------------------------------
      t.say(140, 'STORM BANDS · Only the calm eye is safe. The lightning burns them too.');
      t.storm(330, 160, 140, 0, 200, true); t.storm(640, 380, 130, 0, 200, true);
      t.stream(1480, 150, 18, 60); t.storm(1640, 380);
      t.wave(1900, 'wedge', 8, t.runner(6), 300, 220); t.storm(2060, 170, 118, 36);
      t.wave(2420, 'crescent', 14, g(6), 270, 340); t.storm(2640, 270, 118, 40);
      // rule + specialist
      t.say(3380, 'READ THE RHYTHM · Three bands. Follow the eye across the road.');
      t.storm(3520, 160); t.wave(3560, 'line', 8, g(8), 270, 360);
      t.storm(3830, 390); t.storm(4140, 250, 112, 44);
      t.file(4320, 200, [t.armored(38), t.armored(38)], 64); t.file(4320, 350, [t.armored(38), t.armored(38)], 64);
      t.storm(4540, 270, 112);
      t.one(4720, t.splitter(30), 150); t.one(4760, t.splitter(30), 270); t.one(4800, t.splitter(30), 390);
      t.storm(4960, 150, 112, 50);
      t.wave(5560, 'line', 8, g(8), 270, 340);
      // reward
      t.fork(6120, { kind: 'invest', value: 6, payout: 16, delay: 9 }, { kind: 'bump', troops: 5 });
      // peak
      t.wave(7300, 'block', 28, g(10), 270, 400);
      t.storm(7470, 390, 112, -40);
      t.stream(7860, 180, 20, 110); t.stream(8000, 360, 20, 110, 520, Math.PI);
      t.storm(8080, 150, 112, 46);
      t.wave(8440, 'wedge', 12, t.runner(9), 270, 320);
      t.storm(8620, 300, 108, -50);
      t.wave(8820, 'crescent', 16, g(11), 270, 380);
      t.fork(9120, { kind: 'shield', value: 4 }, { kind: 'bump', troops: 7 });
      break;
    }
    default: { // ---- The Rift: relays, and every earlier rule ------------------
      const v = (): MobSpec => t.volatile(28, 10);
      t.say(140, 'RELAY DRONE · Hold position under it to fire its broadside.');
      t.relay(250, 200, 34, 9);
      t.wave(400, 'block', 12, g(8), 250, 240);
      t.relay(1480, 340, -44, 10);
      t.file(1560, 200, [t.armored(40), t.armored(40)], 64); t.file(1560, 340, [t.armored(40), t.armored(40)], 64);
      t.stream(1800, 270, 16, 150);
      t.wave(2100, 'crescent', 16, g(7), 270, 340); t.one(2170, v(), 210); t.one(2170, v(), 330);
      t.one(2420, t.charger(34), 150); t.one(2540, t.charger(34), 390);
      // every rule again, with less warning
      t.wall(3500, 200, 90, 70);
      t.wave(3590, 'line', 3, t.shooter(22), 270, 300, 0); t.one(3590, t.totem(36), 270);
      t.relay(4060, 270, 50, 10);
      t.one(4140, t.splitter(32), 160); t.one(4170, t.splitter(32), 270); t.one(4200, t.splitter(32), 380);
      t.stream(4380, 270, 18, 150, 460);
      t.storm(4640, 160); t.wave(4700, 'line', 10, g(9), 270, 380); t.storm(4980, 380, 112, -30);
      t.relay(5300, 270, 40, 11);
      t.wave(5620, 'wedge', 8, t.runner(8), 270, 260);
      // reward
      t.fork(6120, { kind: 'barrage', value: Math.round(80 * t.h * t.phase(6120)) }, { kind: 'bump', troops: 7 });
      t.wave(6200, 'crescent', 16, g(9), 270, 380);
      // peak
      t.relay(7260, 270, 46, 13);
      t.wave(7320, 'block', 30, { ...g(11), speed: 32 }, 270, 400);
      for (const x of [150, 230, 310, 390]) t.one(7400, v(), x);
      for (const x of [150, 270, 390]) t.one(7820, t.bulwark(46, 52), x);
      t.one(7900, t.totem(42), 210); t.one(7900, t.totem(42), 330);
      t.file(8200, 280, [t.armored(48), t.armored(48), t.armored(48), t.armored(48)], 58);
      t.strikes(8380, 2, 1.8);
      t.stream(8620, 180, 18, 110); t.stream(8700, 360, 18, 110, 520, Math.PI);
      t.wave(8760, 'crescent', 14, { ...g(11), speed: 32 }, 270, 380);
      t.storm(8860, 270, 112, 40);
      t.fork(9120, { kind: 'shield', value: 4 }, { kind: 'bump', troops: 7 });
    }
  }

  const events = t.events;
  events.push({ atDistance: 9800, type: 'boss', x: 270, hp: chapter.bossHp, contact: 6, fixedHp: true,
    smash: { power: 5 + index, interval: (2.9 - index * 0.1), windup: 1.05 }, name: chapter.boss,
    color: chapter.color, pattern: chapter.pattern as BossPattern });
  events.sort((a, b) => a.atDistance - b.atDistance);
  return { id: `level0${index + 1}`, name: chapter.name, subtitle: chapter.subtitle, rule: chapter.rule, rngSeed: 1337 + index * 97,
    biome: chapter.biome as Biome, roadWidth: 460, scrollSpeed: 144 + index * 7, startTroops: 4,
    baseline: { fireRate: 4, bulletDamage: 1, bulletSpeed: 980 }, winCondition: 'bossDead', length: 9800, events,
    hazardScale: [1, 1.1, 1.2, 1.45, 1.6][index] };
}
