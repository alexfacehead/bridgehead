import type { Level } from './types';
import { mulberry32 } from '../engine/rng';
import { campaignLevel, CHAPTERS } from './campaign';
import { expeditionLevel, type ExpeditionRoute } from './operations';

// Use the campaign's encounter/recovery rhythm as the procedural backbone.
// Randomize lanes, formations and supply weapons, then scale pressure by depth.
export function generateLevel(index: number, route?: ExpeditionRoute): Level {
  const depth = Math.max(1, index - CHAPTERS.length + 1);
  // A chosen route uses an authored mission structure with seeded variations.
  // Omitting it preserves the familiar campaign-shaped endless run.
  if (route) return expeditionLevel(depth, route);
  const seed = 1000 + index * 97, rng = mulberry32(seed);
  const base = campaignLevel((depth - 1) % CHAPTERS.length);
  const scale = Math.min(3, 1 + depth * 0.12);
  const weapons = ['burst', 'smg', 'rocket', 'seeker', 'ricochet', 'laser'];
  return {
    ...base, id: `gen-${index}`, name: `Frontier ${depth}`, subtitle: 'New lanes, supplies and enemy formations at every depth',
    rngSeed: seed, scrollSpeed: Math.min(230, 154 + depth * 4), startTroops: 6,
    events: base.events.map(event => {
      if (event.type === 'mobWave') return { ...event, formation: (['line', 'wedge', 'block', 'cloud'] as const)[Math.floor(rng() * 4)],
        x: 220 + rng() * 100, count: event.count + Math.min(8, Math.floor(depth / 2)), mob: { ...event.mob, hp: Math.round(event.mob.hp * scale) } };
      if (event.type === 'barrel') return { ...event, drops: weapons[Math.floor(rng() * weapons.length)] };
      if (event.type === 'hazard') return { ...event, x: rng() > 0.5 ? 150 : 390, hp: event.hp * scale };
      if (event.type === 'boss') return { ...event, hp: Math.round(event.hp * scale), name: `Frontier ${base.events.find(e => e.type === 'boss')?.name ?? 'Titan'}`,
        smash: { ...event.smash, interval: Math.max(1.7, event.smash.interval - depth * 0.05) } };
      return { ...event };
    }),
  };
}
