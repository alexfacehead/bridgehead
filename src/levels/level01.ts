import type { Level } from './types';

// First hand-authored level. Tuned around baseline damage = 1 per bullet, so a
// single troop deals fireRate (3) DPS. Mob/barrel/boss HP and gate health are
// all expressed in those same 1-damage units. First-pass values for beta tuning.
//
// Gate math: damage first depletes `threshold` (the gate's health); only damage
// PAST zero converts to troops, at `costPerTroop` damage each, capped at `cap`.
// Health gates how hard it is to crack; cost gates how fast troops accrue.
export const level01: Level = {
  id: 'level01',
  name: 'The Long Bridge',
  rngSeed: 1337,
  biome: 'ocean',
  roadWidth: 460,
  scrollSpeed: 150,
  startTroops: 1,
  baseline: { fireRate: 3, bulletDamage: 1, bulletSpeed: 920 },
  winCondition: 'bossDead',
  length: 4000,
  events: [
    // Easy opener: 2-hp mobs a single troop can clear.
    { atDistance: 220, type: 'mobWave', formation: 'line', count: 4, x: 270, spread: 280, jitterX: 28, jitterY: 40, mob: { hp: 2, contact: 1, speed: 0 } },

    // Bootstrap gate: thin health so 1 troop can crack it; cheap overkill.
    { atDistance: 480, type: 'gate', subtype: 'charge', x: 270, width: 150, params: { threshold: 6, costPerTroop: 2, cap: 20 } },

    { atDistance: 720, type: 'mobWave', formation: 'line', count: 6, x: 270, spread: 360, jitterX: 30, jitterY: 50, mob: { hp: 3, contact: 1, speed: 0 } },

    // Shotgun barrel off to the left.
    { atDistance: 980, type: 'barrel', x: 150, hp: 12, drops: 'shotgun' },

    { atDistance: 1120, type: 'mobWave', formation: 'block', count: 9, x: 270, spread: 320, jitterX: 22, jitterY: 36, mob: { hp: 3, contact: 1, speed: 10 } },

    // Frost gun barrel (slows mobs).
    { atDistance: 1300, type: 'barrel', x: 320, hp: 14, drops: 'frost' },

    // Mid-boss: a bomber that lobs explosive shells at you.
    { atDistance: 1400, type: 'miniboss', x: 270, hp: 120, contact: 3, speed: 175, smash: { power: 4, interval: 2.4, windup: 0.5 }, name: 'Bombardier', color: '#e67e22', size: 58, archetype: 'bomber' },

    // Mid gate: 40 health to crack, 4 overkill per troop -> rewards a real army.
    { atDistance: 1500, type: 'gate', subtype: 'charge', x: 380, width: 130, params: { threshold: 40, costPerTroop: 4, cap: 20 } },

    // Homing seekers barrel.
    { atDistance: 1650, type: 'barrel', x: 150, hp: 16, drops: 'seeker' },

    { atDistance: 1820, type: 'mobWave', formation: 'wedge', count: 8, x: 200, spread: 300, jitterX: 24, jitterY: 40, mob: { hp: 4, contact: 1, speed: 12 } },

    // Small free bump gate.
    { atDistance: 2180, type: 'gate', subtype: 'bump', x: 150, width: 84, troops: 5 },

    { atDistance: 2320, type: 'mobWave', formation: 'cloud', count: 12, x: 300, spread: 360, jitterX: 30, jitterY: 60, mob: { hp: 3, contact: 1, speed: 14 } },

    // Rocket barrel (explosive AoE).
    { atDistance: 2500, type: 'barrel', x: 200, hp: 22, drops: 'rocket' },

    // Plasma/laser barrel (rapid piercing beam-bolts).
    { atDistance: 2780, type: 'barrel', x: 400, hp: 20, drops: 'laser' },

    { atDistance: 2920, type: 'mobWave', formation: 'line', count: 10, x: 270, spread: 420, jitterX: 34, jitterY: 60, mob: { hp: 5, contact: 2, speed: 12 } },

    // Tougher mid-boss: a gunner that fires 3-shot bursts.
    { atDistance: 3100, type: 'miniboss', x: 200, hp: 240, contact: 4, speed: 185, smash: { power: 5, interval: 2.0, windup: 0.5 }, name: 'Gunner', color: '#d35400', size: 64, archetype: 'gunner' },

    // Heavy gate: 120 health, 5 overkill per troop. Needs real DPS to milk.
    { atDistance: 3300, type: 'gate', subtype: 'charge', x: 270, width: 170, params: { threshold: 120, costPerTroop: 5, cap: 20 } },

    { atDistance: 3520, type: 'mobWave', formation: 'block', count: 14, x: 270, spread: 380, jitterX: 26, jitterY: 44, mob: { hp: 5, contact: 2, speed: 14 } },

    // Sniper barrel (slow, huge damage, deep pierce) right before the boss.
    { atDistance: 3650, type: 'barrel', x: 270, hp: 26, drops: 'sniper' },

    // Boss finale.
    { atDistance: 4000, type: 'boss', x: 270, hp: 2800, contact: 6, smash: { power: 6, interval: 2.2, windup: 0.7 }, name: 'Crimson Titan' },
  ],
};
