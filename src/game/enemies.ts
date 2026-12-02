// One table describes every enemy kind for both the simulation (rewards) and
// the renderer (which painted sprite to recolour, and how large to draw it).
import type { MobKind } from '../levels/types';

export interface MobInfo {
  name: string;
  /** Coins credited per kill (fractions accumulate). Hordes pay little each. */
  bounty: number;
  /** Overdrive energy per kill before the recharge multiplier. */
  energy: number;
  score: number;
  sprite: 'crawler' | 'brute' | 'drone' | 'totem';
  size: number; // sprite cell size in virtual units
  recolor?: { hue?: number; sat?: number; light?: number };
  /** Debris / splat colour when it dies. */
  blood: string;
  /** Heavy targets show accumulated damage numbers and a permanent health bar. */
  heavy: boolean;
  /** Sideways speed (px/s) at which it closes on the squad. 0 = holds its lane. */
  seek: number;
}

export const MOB_INFO: Record<MobKind, MobInfo> = {
  grunt: { name: 'Crawler', bounty: 0.075, energy: 1.4, score: 10, sprite: 'crawler', size: 42, blood: '#ffb37d', heavy: false, seek: 30 },
  runner: { name: 'Skitterer', bounty: 0.075, energy: 1.4, score: 12, sprite: 'crawler', size: 38, recolor: { hue: 28, sat: 1.15, light: 1.08 }, blood: '#ffe07d', heavy: false, seek: 44 },
  armored: { name: 'Brute', bounty: 0.6, energy: 3, score: 30, sprite: 'brute', size: 62, blood: '#ff8f7d', heavy: true, seek: 16 },
  shooter: { name: 'Lancer drone', bounty: 0.4, energy: 2.5, score: 25, sprite: 'drone', size: 52, blood: '#c9a8ff', heavy: true, seek: 0 },
  swarm: { name: 'Swarmling', bounty: 0.018, energy: 0.4, score: 4, sprite: 'crawler', size: 27, recolor: { hue: -52, sat: 1.1, light: 1.1 }, blood: '#ff8fc8', heavy: false, seek: 0 },
  volatile: { name: 'Volatile', bounty: 0.08, energy: 1.6, score: 15, sprite: 'crawler', size: 46, recolor: { hue: 78, sat: 1.3, light: 1.05 }, blood: '#c8ff6b', heavy: false, seek: 24 },
  shield: { name: 'Bulwark', bounty: 0.4, energy: 2.5, score: 25, sprite: 'brute', size: 56, recolor: { hue: 205, sat: 0.75, light: 1.05 }, blood: '#9fd6ff', heavy: true, seek: 16 },
  splitter: { name: 'Brood mother', bounty: 0.3, energy: 2, score: 20, sprite: 'crawler', size: 56, recolor: { hue: 215, sat: 0.95 }, blood: '#b9a8ff', heavy: true, seek: 20 },
  charger: { name: 'Ram', bounty: 0.4, energy: 2.5, score: 25, sprite: 'brute', size: 54, recolor: { hue: 32, sat: 1.2, light: 1.05 }, blood: '#ffc27d', heavy: true, seek: 0 },
  totem: { name: 'Haste totem', bounty: 0.4, energy: 3, score: 30, sprite: 'totem', size: 46, blood: '#ffe9a6', heavy: true, seek: 0 },
};

export const mobInfo = (kind: MobKind): MobInfo => MOB_INFO[kind] ?? MOB_INFO.grunt;
