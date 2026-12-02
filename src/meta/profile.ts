// Persistent meta-progression: coins, unlocked levels, permanent upgrades,
// unlocked weapons + chosen loadout, cosmetics, and consumable inventory.
// Stored in localStorage so progress survives reloads.
import { defaultOperations, normalizeOperations } from './operations';
import type { OperationsState, DoctrineId } from './operations';
import { createDiscoveryState, normalizeDiscoveryState } from '../game/discovery';
import type { DiscoveryState } from '../game/discovery';

export interface Upgrades {
  damage: number;
  fireRate: number;
  startTroops: number;
  moveSpeed: number;
  recharge: number;
}

export type ConsumableId = 'shield' | 'reinforce' | 'coin2x';

export interface Profile {
  coins: number;
  diamonds: number;
  armoryTier: number; // 0 Field, 1 Vanguard, 2 Apex
  wins: number;
  rewardClaims: string[];
  difficulty: 'standard' | 'veteran';
  records: Record<string, { stars: number; time: number; score: number }>;
  bestLevel: number; // highest unlocked level index (0-based)
  upgrades: Upgrades;
  unlockedWeapons: string[];
  loadout: string; // starting weapon
  cosmetic: string; // selected troop palette id
  ownedCosmetics: string[];
  consumables: Record<ConsumableId, number>;
  operations: OperationsState;
  discovery: DiscoveryState;
}

// Run modifiers derived from the profile (+ consumed consumables) for one run.
export interface RunMods {
  damageMult: number;
  fireRateMult: number;
  bonusStartTroops: number;
  moveSpeedMult: number;
  rechargeMult: number;
  overdriveBonus: number;
  openingShield: boolean;
  startWeapon: string;
  shield: boolean;
  coinMult: number;
  troopBody: string;
  troopLight: string;
  doctrine?: DoctrineId;
  legacy?: string;
  aspect?: string;
  threat?: number;
  expeditionPerks?: string[];
  crew?: string[];
}

export interface UpgradeDef {
  id: keyof Upgrades;
  name: string;
  max: number;
  baseCost: number;
  per: number; // effect per level
  unit: 'pct' | 'flat';
  desc: string;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'damage', name: 'Ballistics', max: 9, baseCost: 80, per: 0.15, unit: 'pct', desc: 'Squad damage' },
  { id: 'fireRate', name: 'Tactical Reload', max: 9, baseCost: 90, per: 0.1, unit: 'pct', desc: 'Firing speed' },
  { id: 'startTroops', name: 'Recruiting', max: 12, baseCost: 110, per: 1, unit: 'flat', desc: 'Starting squad' },
  { id: 'moveSpeed', name: 'Mobility', max: 6, baseCost: 70, per: 0.08, unit: 'pct', desc: 'Steering speed' },
  { id: 'recharge', name: 'Power Cells', max: 6, baseCost: 95, per: 0.08, unit: 'pct', desc: 'Overdrive recharge' },
];

export const ARMORY_TIERS = [
  { name: 'FIELD', cost: 0, perk: 'Core training • ranks 1–4' },
  { name: 'VANGUARD', cost: 4, perk: '+1s Overdrive • advanced ranks' },
  { name: 'APEX', cost: 7, perk: 'Opening shield • final ranks' },
];
export const tierCap = (def: UpgradeDef, tier: number): number => Math.ceil(def.max * (tier + 1) / 3);
export const upgradeTier = (def: UpgradeDef, level: number): number => Math.min(2, Math.floor(level / (def.max / 3)));
export const upgradeCost = (def: UpgradeDef, level: number): number => {
  const tier = upgradeTier(def, level), rank = level % (def.max / 3);
  return Math.round(def.baseCost * [1, 1.9, 3.25][tier] + rank * [24, 38, 58][tier]);
};

export interface WeaponShopEntry {
  id: string;
  price: number;
  tier?: number;
}

// Pistol is free/owned. Everything else must be unlocked to use as a loadout.
export const WEAPON_SHOP: WeaponShopEntry[] = [
  { id: 'smg', price: 180, tier: 0 },
  { id: 'shotgun', price: 180, tier: 0 },
  { id: 'burst', price: 240, tier: 0 },
  { id: 'ricochet', price: 330, tier: 1 },
  { id: 'seeker', price: 380, tier: 1 },
  { id: 'frost', price: 330, tier: 1 },
  { id: 'sniper', price: 390, tier: 1 },
  { id: 'rocket', price: 480, tier: 1 },
  { id: 'laser', price: 620, tier: 2 },
  { id: 'inferno', price: 680, tier: 2 },
];

export interface CosmeticDef {
  id: string;
  name: string;
  body: string;
  light: string;
  price: number;
  requirement?: string;
}

export const COSMETICS: CosmeticDef[] = [
  { id: 'blue', name: 'Blue Recruits', body: '#3a86ff', light: '#9ec5ff', price: 0 },
  { id: 'red', name: 'Red Vanguard', body: '#ef476f', light: '#ffb3c6', price: 200 },
  { id: 'green', name: 'Green Berets', body: '#06d6a0', light: '#9ff0db', price: 200 },
  { id: 'gold', name: 'Golden Guard', body: '#ffd166', light: '#fff1c2', price: 500 },
  { id: 'void', name: 'Void Troopers', body: '#9b5de5', light: '#d7b6ff', price: 500 },
  { id: 'aurora', name: 'Aurora Guard', body: '#7fe9d5', light: '#e8ffe0', price: 0, requirement: 'Defeat the Echo Sentinel after following the three signals.' },
];

export interface ConsumableDef {
  id: ConsumableId;
  name: string;
  desc: string;
  price: number;
}

export const CONSUMABLES: ConsumableDef[] = [
  { id: 'shield', name: 'Shield', desc: 'Block the first hit', price: 80 },
  { id: 'reinforce', name: 'Reinforce', desc: '+5 starting troops', price: 60 },
];

const STORAGE_KEY = 'tb.profile.v1'; // unchanged by the rename so existing progress is kept
const SAVE_FORMAT = 'bridgehead-save';
// Backups exported under the game's earlier name still import.
const SAVE_FORMATS = [SAVE_FORMAT, 'total-battle-save'];

export function defaultProfile(): Profile {
  return {
    coins: 0,
    diamonds: 0,
    armoryTier: 0,
    wins: 0,
    rewardClaims: [],
    difficulty: 'standard',
    records: {},
    bestLevel: 0,
    upgrades: { damage: 0, fireRate: 0, startTroops: 0, moveSpeed: 0, recharge: 0 },
    unlockedWeapons: ['pistol'],
    loadout: 'pistol',
    cosmetic: 'blue',
    ownedCosmetics: ['blue'],
    consumables: { shield: 0, reinforce: 0, coin2x: 0 },
    operations: defaultOperations(),
    discovery: createDiscoveryState(),
  };
}

const finiteInteger = (value: unknown, fallback = 0, max = 1_000_000_000): number => Number.isFinite(Number(value)) ? Math.min(max, Math.max(0, Math.floor(Number(value)))) : fallback;
const safeStrings = (value: unknown, fallback: string[]): string[] => Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length < 200))] : [...fallback];

/** Used for storage and backups. Reject malformed nested values; preserve owned progress. */
export function normalizeProfile(value: unknown): Profile {
    const p = value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Partial<Profile> : {};
    const d = defaultProfile();
    const upgrades = { ...d.upgrades, ...(p.upgrades ?? {}) };
    for (const def of UPGRADES) upgrades[def.id] = Math.min(def.max, Math.max(0, Math.floor(Number(upgrades[def.id]) || 0)));
    // Grandfather purchased ranks into their required tier. Old saves keep
    // their inventory and receive research credit for completed chapters.
    const records: Profile['records'] = Object.create(null);
    if (p.records && typeof p.records === 'object' && !Array.isArray(p.records)) for (const [key, record] of Object.entries(p.records)) {
      if (key.length > 199 || !record || typeof record !== 'object' || !Number.isFinite(record.time)) continue;
      records[key] = { stars: finiteInteger(record.stars, 0, 3), time: Math.max(0, record.time), score: finiteInteger(record.score) };
    }
    const completed = [...new Set(Object.keys(records).map(k => k.split(':')[0]))];
    const inferredTier = UPGRADES.reduce((tier, def) => Math.max(tier, upgradeTier(def, Math.max(0, upgrades[def.id] - 1))), 0);
    const legacyClaims = completed.flatMap(id => [id + ':clear', ...(Object.entries(records).some(([k, r]) => k.startsWith(id + ':') && r.stars === 3) ? [id + ':mastery'] : [])]);
    const weaponIds = new Set(['pistol', ...WEAPON_SHOP.map(weapon => weapon.id)]);
    const cosmeticIds = new Set(COSMETICS.map(cosmetic => cosmetic.id));
    const unlockedWeapons = [...new Set(['pistol', ...safeStrings(p.unlockedWeapons, d.unlockedWeapons).filter(id => weaponIds.has(id))])];
    const ownedCosmetics = [...new Set(['blue', ...safeStrings(p.ownedCosmetics, d.ownedCosmetics).filter(id => cosmeticIds.has(id))])];
    const operations = normalizeOperations(p.operations);
    if ((finiteInteger(p.bestLevel) >= 1 || legacyClaims.includes('level01:clear')) && !operations.rescuedCrew.includes('mara')) operations.rescuedCrew.push('mara');
    return {
      ...d,
      coins: finiteInteger(p.coins),
      bestLevel: finiteInteger(p.bestLevel, 0, 100_000),
      loadout: typeof p.loadout === 'string' && unlockedWeapons.includes(p.loadout) ? p.loadout : 'pistol',
      cosmetic: typeof p.cosmetic === 'string' && ownedCosmetics.includes(p.cosmetic) ? p.cosmetic : 'blue',
      difficulty: p.difficulty === 'veteran' ? 'veteran' : 'standard',
      records,
      diamonds: finiteInteger(p.diamonds, Math.min(8, completed.length)),
      armoryTier: Math.max(inferredTier, finiteInteger(p.armoryTier, 0, 2)),
      wins: finiteInteger(p.wins),
      rewardClaims: safeStrings(p.rewardClaims, legacyClaims),
      upgrades,
      consumables: { shield: finiteInteger(p.consumables?.shield), reinforce: finiteInteger(p.consumables?.reinforce), coin2x: finiteInteger(p.consumables?.coin2x) },
      unlockedWeapons,
      ownedCosmetics,
      operations,
      discovery: normalizeDiscoveryState(p.discovery),
    };
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeProfile(JSON.parse(raw)) : defaultProfile();
  } catch {
    return defaultProfile();
  }
}

export function serializeProfile(p: Profile): string {
  return JSON.stringify({ format: SAVE_FORMAT, version: 2, profile: normalizeProfile(p) }, null, 2);
}

/** Throws on unsupported backups so a failed import never replaces a good save. */
export function importProfile(serialized: string): Profile {
  if (serialized.length > 2_000_000) throw new Error('Save backup is too large.');
  const raw = JSON.parse(serialized) as Record<string, unknown>;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('This is not a Bridgehead save.');
  if (raw.format !== undefined && (!SAVE_FORMATS.includes(raw.format as string) || raw.version !== 2)) throw new Error('Unsupported save backup format.');
  const candidate = SAVE_FORMATS.includes(raw.format as string) ? raw.profile : raw;
  if (!candidate || typeof candidate !== 'object' || !('upgrades' in candidate) || !('unlockedWeapons' in candidate)) throw new Error('This is not a Bridgehead save.');
  return normalizeProfile(candidate);
}

export function saveProfile(p: Profile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable; ignore */
  }
}

export function cosmeticById(id: string): CosmeticDef {
  return COSMETICS.find((c) => c.id === id) ?? COSMETICS[0];
}

// Build the base run mods from permanent progression (consumables added later).
export function profileToMods(p: Profile): RunMods {
  const u = p.upgrades;
  const dmg = UPGRADES.find((x) => x.id === 'damage')!;
  const fr = UPGRADES.find((x) => x.id === 'fireRate')!;
  const ms = UPGRADES.find((x) => x.id === 'moveSpeed')!;
  const cos = cosmeticById(p.cosmetic);
  const weapon = p.unlockedWeapons.includes(p.loadout) ? p.loadout : 'pistol';
  return {
    damageMult: 1 + dmg.per * u.damage,
    fireRateMult: 1 + fr.per * u.fireRate,
    bonusStartTroops: u.startTroops,
    moveSpeedMult: 1 + ms.per * u.moveSpeed,
    rechargeMult: 1 + UPGRADES.find(x => x.id === 'recharge')!.per * u.recharge,
    overdriveBonus: p.armoryTier >= 1 ? 1 : 0,
    openingShield: p.armoryTier >= 2,
    startWeapon: weapon,
    shield: false,
    coinMult: 1,
    troopBody: cos.body,
    troopLight: cos.light,
    doctrine: p.operations.doctrine,
    aspect: p.operations.aspect,
    threat: p.operations.threat,
  };
}

export function baseMods(): RunMods {
  return {
    damageMult: 1,
    fireRateMult: 1,
    bonusStartTroops: 0,
    moveSpeedMult: 1,
    rechargeMult: 1,
    overdriveBonus: 0,
    openingShield: false,
    startWeapon: 'pistol',
    shield: false,
    coinMult: 1,
    troopBody: '#3a86ff',
    troopLight: '#9ec5ff',
    doctrine: 'balanced',
  };
}
