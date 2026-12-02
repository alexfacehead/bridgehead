import type { Level } from './types';

// Level 2 — faster scroll, tougher mobs and gates, a brute wave, and the
// weapons not seen in level 1 (SMG, Burst, Ricochet). Azure boss.
export const level02: Level = {
  id: 'level02',
  name: 'Steel Causeway',
  rngSeed: 24601,
  biome: 'canyon',
  roadWidth: 460,
  scrollSpeed: 188,
  startTroops: 1,
  baseline: { fireRate: 3, bulletDamage: 1, bulletSpeed: 940 },
  winCondition: 'bossDead',
  length: 4400,
  events: [
    { atDistance: 200, type: 'mobWave', formation: 'line', count: 6, x: 270, spread: 320, jitterX: 30, jitterY: 44, mob: { hp: 4, contact: 1, speed: 0 } },
    { atDistance: 460, type: 'gate', subtype: 'charge', x: 270, width: 150, params: { threshold: 30, costPerTroop: 2, cap: 20 } },
    { atDistance: 720, type: 'mobWave', formation: 'block', count: 12, x: 270, spread: 340, jitterX: 24, jitterY: 38, mob: { hp: 5, contact: 1, speed: 12 } },
    { atDistance: 950, type: 'barrel', x: 150, hp: 16, drops: 'smg' },
    { atDistance: 1150, type: 'mobWave', formation: 'wedge', count: 10, x: 200, spread: 320, jitterX: 24, jitterY: 40, mob: { hp: 6, contact: 1, speed: 14 } },
    // Brute wave: few, fat, hard-hitting.
    { atDistance: 1350, type: 'mobWave', formation: 'line', count: 3, x: 270, spread: 240, jitterX: 20, jitterY: 30, mob: { hp: 22, contact: 3, speed: 8, radius: 18 } },
    { atDistance: 1480, type: 'gate', subtype: 'charge', x: 380, width: 130, params: { threshold: 80, costPerTroop: 4, cap: 20 } },
    { atDistance: 1780, type: 'mobWave', formation: 'cloud', count: 16, x: 300, spread: 380, jitterX: 30, jitterY: 60, mob: { hp: 5, contact: 1, speed: 16 } },

    // Mid-boss.
    { atDistance: 1950, type: 'miniboss', x: 300, hp: 300, contact: 4, speed: 215, smash: { power: 5, interval: 1.4, windup: 0.45 }, name: 'Spitter', color: '#16a085', size: 66, archetype: 'spitter' },
    { atDistance: 2060, type: 'barrel', x: 400, hp: 18, drops: 'burst' },
    { atDistance: 2260, type: 'mobWave', formation: 'line', count: 12, x: 270, spread: 420, jitterX: 34, jitterY: 56, mob: { hp: 7, contact: 2, speed: 14 } },
    { atDistance: 2600, type: 'gate', subtype: 'bump', x: 150, width: 84, troops: 6 },
    { atDistance: 2760, type: 'mobWave', formation: 'block', count: 16, x: 270, spread: 380, jitterX: 26, jitterY: 44, mob: { hp: 7, contact: 2, speed: 16 } },
    { atDistance: 3060, type: 'barrel', x: 250, hp: 22, drops: 'ricochet' },
    { atDistance: 3320, type: 'gate', subtype: 'charge', x: 270, width: 170, params: { threshold: 160, costPerTroop: 5, cap: 20 } },
    { atDistance: 3560, type: 'mobWave', formation: 'cloud', count: 18, x: 280, spread: 400, jitterX: 32, jitterY: 64, mob: { hp: 7, contact: 2, speed: 18 } },
    { atDistance: 3680, type: 'mobWave', formation: 'line', count: 4, x: 270, spread: 300, jitterX: 20, jitterY: 30, mob: { hp: 28, contact: 3, speed: 10, radius: 18 } },
    { atDistance: 3880, type: 'mobWave', formation: 'line', count: 14, x: 270, spread: 420, jitterX: 34, jitterY: 60, mob: { hp: 8, contact: 2, speed: 16 } },
    { atDistance: 4400, type: 'boss', x: 270, hp: 3800, contact: 7, smash: { power: 7, interval: 2.4, windup: 0.7 }, name: 'Azure Colossus', color: '#2a6fdb', pattern: 'charge' },
  ],
};
