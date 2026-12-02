import type { Level } from './types';

// Level 3 — the gauntlet. Fastest scroll, dense waves, multiple brutes, heavy
// gates, Inferno + Sniper barrels, and the Void Tyrant.
export const level03: Level = {
  id: 'level03',
  name: 'The Last Span',
  rngSeed: 90210,
  biome: 'void',
  roadWidth: 460,
  scrollSpeed: 216,
  startTroops: 1,
  baseline: { fireRate: 3, bulletDamage: 1, bulletSpeed: 960 },
  winCondition: 'bossDead',
  length: 4800,
  events: [
    { atDistance: 200, type: 'mobWave', formation: 'line', count: 7, x: 270, spread: 340, jitterX: 30, jitterY: 44, mob: { hp: 5, contact: 1, speed: 0 } },
    { atDistance: 450, type: 'gate', subtype: 'charge', x: 270, width: 150, params: { threshold: 50, costPerTroop: 2, cap: 20 } },
    { atDistance: 700, type: 'mobWave', formation: 'block', count: 14, x: 270, spread: 360, jitterX: 24, jitterY: 38, mob: { hp: 7, contact: 1, speed: 14 } },
    { atDistance: 920, type: 'barrel', x: 150, hp: 18, drops: 'burst' },
    { atDistance: 1120, type: 'mobWave', formation: 'wedge', count: 12, x: 200, spread: 340, jitterX: 24, jitterY: 42, mob: { hp: 8, contact: 2, speed: 16 } },
    { atDistance: 1320, type: 'mobWave', formation: 'line', count: 4, x: 270, spread: 280, jitterX: 20, jitterY: 30, mob: { hp: 32, contact: 4, speed: 10, radius: 19 } },
    { atDistance: 1450, type: 'gate', subtype: 'charge', x: 380, width: 130, params: { threshold: 120, costPerTroop: 5, cap: 20 } },
    { atDistance: 1750, type: 'mobWave', formation: 'cloud', count: 20, x: 300, spread: 400, jitterX: 32, jitterY: 64, mob: { hp: 7, contact: 2, speed: 18 } },

    // Mid-boss.
    { atDistance: 1950, type: 'miniboss', x: 270, hp: 420, contact: 5, speed: 245, smash: { power: 6, interval: 2.2, windup: 0.5 }, name: 'Devourer', color: '#c0392b', size: 70, archetype: 'bomber' },
    { atDistance: 2050, type: 'barrel', x: 400, hp: 24, drops: 'rocket' },
    { atDistance: 2250, type: 'mobWave', formation: 'line', count: 14, x: 270, spread: 440, jitterX: 36, jitterY: 58, mob: { hp: 9, contact: 2, speed: 16 } },
    { atDistance: 2480, type: 'mobWave', formation: 'line', count: 5, x: 270, spread: 320, jitterX: 20, jitterY: 30, mob: { hp: 38, contact: 4, speed: 12, radius: 19 } },
    { atDistance: 2700, type: 'gate', subtype: 'bump', x: 150, width: 84, troops: 8 },
    { atDistance: 2860, type: 'mobWave', formation: 'block', count: 20, x: 270, spread: 400, jitterX: 26, jitterY: 44, mob: { hp: 9, contact: 2, speed: 18 } },
    { atDistance: 3120, type: 'barrel', x: 270, hp: 28, drops: 'sniper' },
    { atDistance: 3350, type: 'gate', subtype: 'charge', x: 270, width: 170, params: { threshold: 220, costPerTroop: 6, cap: 20 } },
    { atDistance: 3600, type: 'mobWave', formation: 'cloud', count: 22, x: 280, spread: 420, jitterX: 34, jitterY: 66, mob: { hp: 9, contact: 2, speed: 20 } },
    { atDistance: 3780, type: 'mobWave', formation: 'line', count: 6, x: 270, spread: 360, jitterX: 22, jitterY: 32, mob: { hp: 44, contact: 5, speed: 12, radius: 20 } },
    { atDistance: 4050, type: 'mobWave', formation: 'block', count: 18, x: 270, spread: 420, jitterX: 32, jitterY: 50, mob: { hp: 10, contact: 3, speed: 18 } },
    { atDistance: 4800, type: 'boss', x: 270, hp: 5750, contact: 9, smash: { power: 8, interval: 2.0, windup: 0.6 }, name: 'Void Tyrant', color: '#7b2cbf', pattern: 'summon' },
  ],
};
