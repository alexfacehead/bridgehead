import type { Level, LevelEvent } from './types';

/** Promotion trial: each officer demonstrates one attack before the Council. */
export function councilSiegeLevel(renown = 1): Level {
  const rank = Math.max(1, Math.min(20, Math.floor(renown))), scale = 1 + Math.min(8, rank - 1) * 0.1;
  const events: LevelEvent[] = [
    { atDistance: 0, type: 'briefing', text: 'PROMOTION TRIAL · Three officers. Read each locked attack lane.', duration: 5 },
    { atDistance: 0, type: 'gate', subtype: 'bump', x: 270, width: 220, troops: 10 },
    { atDistance: 280, type: 'barrel', x: 270, hp: 16, drops: 'burst' },
    { atDistance: 850, type: 'miniboss', x: 150, hp: 240 * scale, contact: 3, speed: 155, smash: { power: 4, interval: 3.2, windup: 1.2 }, name: 'Artillery Officer', archetype: 'bomber', size: 54 },
    { atDistance: 1600, type: 'gate', subtype: 'bump', x: 390, width: 220, troops: 8 },
    { atDistance: 1960, type: 'checkpoint' },
    { atDistance: 2380, type: 'miniboss', x: 390, hp: 300 * scale, contact: 3, speed: 155, smash: { power: 4, interval: 2.9, windup: 1.2 }, name: 'Signal Officer', archetype: 'spitter', size: 55 },
    { atDistance: 3250, type: 'gate', subtype: 'bump', x: 150, width: 220, troops: 9 },
    { atDistance: 3600, type: 'barrel', x: 270, hp: 22, drops: 'seeker' },
    { atDistance: 4050, type: 'miniboss', x: 270, hp: 360 * scale, contact: 4, speed: 150, smash: { power: 4, interval: 2.7, windup: 1.15 }, name: 'Vanguard Officer', archetype: 'gunner', size: 58 },
    { atDistance: 4900, type: 'gate', subtype: 'bump', x: 270, width: 220, troops: 12 },
    { atDistance: 5200, type: 'checkpoint' },
    { atDistance: 5550, type: 'briefing', text: 'COUNCIL SIEGE · Recovery window. Save Overdrive for the attack.', duration: 5 },
    { atDistance: 6200, type: 'boss', x: 270, hp: 2600 * scale, contact: 6, smash: { power: 6, interval: 2.7, windup: 1.25 }, name: `The Council / Rank ${rank}`, color: '#9286c7', pattern: rank % 2 ? 'summon' : 'charge' },
  ];
  return { id: 'op-council', name: 'Council Siege', subtitle: 'A voluntary commander promotion trial', rngSeed: 100707 + rank * 97,
    biome: 'void', roadWidth: 460, scrollSpeed: 160, startTroops: 10, baseline: { fireRate: 4, bulletDamage: 1, bulletSpeed: 980 },
    winCondition: 'bossDead', length: 6200, events, operation: { id: 'council', kind: 'siege', rank, rewards: true } };
}
