// Weapon definitions. A weapon applies to the whole cluster and lasts the rest
// of the level (until replaced). Multipliers stack on the level baseline; the
// optional fields drive distinct firing patterns and bullet behaviours.

export type BulletKind = 'bolt' | 'pellet' | 'laser' | 'rocket' | 'missile' | 'orb';

export interface Weapon {
  id: string;
  name: string;
  color: string;
  kind: BulletKind;
  fireRateMult: number;
  damageMult: number;
  bulletSpeedMult: number;
  pellets: number; // bullets per shot
  spread: number; // total spread arc (radians)
  pierce: number; // extra targets a bullet passes through
  // optional behaviours
  burst?: { count: number; delay: number }; // fire a tight burst per trigger
  homing?: number; // steer strength toward nearest enemy (rad/s)
  wallBounces?: number; // ricochet off the road walls
  explodeRadius?: number; // area damage on impact
  slowMs?: number; // chill the hit mob for this long
  slowFactor?: number; // slowed speed multiplier (0.4 = 40%)
  bulletRange?: number; // despawn after travelling this far (px); 0 = unlimited
  bulletRadius?: number; // collision/visual size override
}

export const WEAPONS: Record<string, Weapon> = {
  pistol: {
    id: 'pistol', name: 'Pistol', color: '#ffe066', kind: 'bolt',
    fireRateMult: 1, damageMult: 1, bulletSpeedMult: 1, pellets: 1, spread: 0, pierce: 0,
  },
  smg: {
    id: 'smg', name: 'SMG', color: '#f72585', kind: 'bolt',
    fireRateMult: 3, damageMult: 0.7, bulletSpeedMult: 1.1, pellets: 1, spread: 0.14, pierce: 0,
  },
  shotgun: {
    id: 'shotgun', name: 'Shotgun', color: '#ff9f1c', kind: 'pellet',
    fireRateMult: 0.8, damageMult: 0.6, bulletSpeedMult: 0.95, pellets: 6, spread: 0.55, pierce: 0,
  },
  burst: {
    id: 'burst', name: 'Burst Rifle', color: '#4cc9f0', kind: 'bolt',
    fireRateMult: 1.1, damageMult: 1.1, bulletSpeedMult: 1.2, pellets: 1, spread: 0.03, pierce: 0,
    burst: { count: 3, delay: 0.07 },
  },
  sniper: {
    id: 'sniper', name: 'Sniper', color: '#e0fbfc', kind: 'laser',
    fireRateMult: 0.55, damageMult: 6, bulletSpeedMult: 1.7, pellets: 1, spread: 0, pierce: 5,
    bulletRadius: 3,
  },
  rocket: {
    id: 'rocket', name: 'Rocket', color: '#ff6b35', kind: 'rocket',
    fireRateMult: 0.7, damageMult: 3, bulletSpeedMult: 0.8, pellets: 1, spread: 0.02, pierce: 0,
    explodeRadius: 74, bulletRadius: 6,
  },
  seeker: {
    id: 'seeker', name: 'Seekers', color: '#80ed99', kind: 'missile',
    fireRateMult: 1.6, damageMult: 1.2, bulletSpeedMult: 0.85, pellets: 1, spread: 0.25, pierce: 0,
    homing: 6,
  },
  ricochet: {
    id: 'ricochet', name: 'Ricochet', color: '#c77dff', kind: 'orb',
    fireRateMult: 1.6, damageMult: 1.2, bulletSpeedMult: 1.0, pellets: 1, spread: 0.12, pierce: 1,
    wallBounces: 3,
  },
  laser: {
    id: 'laser', name: 'Plasma', color: '#00d4ff', kind: 'laser',
    fireRateMult: 6, damageMult: 0.5, bulletSpeedMult: 1.5, pellets: 1, spread: 0.02, pierce: 1,
    bulletRadius: 3,
  },
  frost: {
    id: 'frost', name: 'Frost Gun', color: '#a0e7ff', kind: 'orb',
    fireRateMult: 1.2, damageMult: 0.55, bulletSpeedMult: 0.95, pellets: 2, spread: 0.26, pierce: 0,
    slowMs: 700, slowFactor: 0.62,
  },
  inferno: {
    id: 'inferno', name: 'Inferno', color: '#ff5400', kind: 'pellet',
    fireRateMult: 10, damageMult: 0.3, bulletSpeedMult: 0.8, pellets: 2, spread: 0.5, pierce: 0,
    bulletRange: 200, bulletRadius: 5,
  },
};

export interface WeaponStatLine {
  dps: number;
  fireRate: number;
  specials: string[];
}

// Representative stats for the pickup-comparison menu (ignores troop scaling).
export function weaponStats(
  w: Weapon,
  baseline: { fireRate: number; bulletDamage: number },
): WeaponStatLine {
  const shotsPerSec = baseline.fireRate * w.fireRateMult * (w.burst ? w.burst.count : 1);
  const perPellet = baseline.bulletDamage * w.damageMult;
  const dps = shotsPerSec * perPellet * w.pellets;
  const specials: string[] = [];
  if (w.burst) specials.push('Burst ' + w.burst.count);
  if (w.pierce) specials.push('Pierce ' + w.pierce);
  if (w.explodeRadius) specials.push('Explosive');
  if (w.homing) specials.push('Homing');
  if (w.wallBounces) specials.push('Ricochet');
  if (w.slowMs) specials.push('Slows');
  if (w.pellets > 1 && !w.explodeRadius && !w.slowMs) specials.push(w.pellets + '-shot');
  if (w.bulletRange) specials.push('Short range');
  return { dps, fireRate: baseline.fireRate * w.fireRateMult, specials };
}
