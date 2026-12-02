import { mulberry32 } from '../engine/rng';
import type { Biome, Level, LevelEvent, MobSpec, OperationKind } from './types';

export type OperationId = 'lifeline' | 'convoy' | 'breach' | 'survey';
export type ExpeditionRoute = 'supply' | 'siege' | 'recon' | 'salvage' | 'assault';
export interface OperationDefinition {
  id: OperationId; name: string; kind: OperationKind; biome: Biome; description: string; objective: string; seconds: number;
}
export const OPERATIONS: OperationDefinition[] = [
  { id: 'lifeline', name: 'Lifeline', kind: 'rescue', biome: 'ocean', description: 'Break the surveyor cage and bring the squad to extraction.', objective: 'Free the surveyor', seconds: 38 },
  { id: 'convoy', name: 'Convoy Cover', kind: 'escort', biome: 'canyon', description: 'Defend a supply drone through a sequence of ambushes.', objective: 'Deliver the supply drone', seconds: 40 },
  { id: 'breach', name: 'Break the Line', kind: 'siege', biome: 'canyon', description: 'Clear three marked barricades, then reach the recovery team.', objective: 'Destroy 3 barricades', seconds: 38 },
  { id: 'survey', name: 'Silent Survey', kind: 'recon', biome: 'void', description: 'Charge three listening posts while a patrol closes in.', objective: 'Charge 3 listening posts', seconds: 38 },
];
export const EXPEDITION_ROUTES: { id: ExpeditionRoute; name: string; description: string }[] = [
  { id: 'supply', name: 'Supply Route', description: 'More recruits and cargo. Minefields protect the supplies.' },
  { id: 'siege', name: 'Siege Route', description: 'Armored formations and a field commander. Stronger clear rewards.' },
  { id: 'recon', name: 'Signal Route', description: 'Lateral patrols and listening posts. Read the lanes before committing.' },
];

const boundedRank = (rank: number): number => Number.isFinite(rank) ? Math.max(0, Math.min(20, Math.floor(rank))) : 0;
const boundedSeed = (seed: number): number => Number.isFinite(seed) ? Math.abs(Math.floor(seed)) % 0x80000000 : 8171;
const alias: Record<string, OperationId> = { rescue: 'lifeline', escort: 'convoy', siege: 'breach', recon: 'survey' };

function makeLevel(id: string, name: string, biome: Biome, kind: OperationKind, rank: number, seed: number): Level {
  return { id, name, subtitle: 'A short operation · all discoveries and rescued crew persist', biome, rngSeed: seed,
    roadWidth: 460, scrollSpeed: 160, startTroops: 8,
    baseline: { fireRate: 4, bulletDamage: 1, bulletSpeed: 980 }, winCondition: 'reachDistance', length: 6000,
    events: [], operation: { id, kind, rank, rewards: true } };
}
function briefing(events: LevelEvent[], atDistance: number, text: string, duration = 4): void { events.push({ atDistance, type: 'briefing', text, duration }); }
function recruits(events: LevelEvent[], atDistance: number, troops: number, x = 270): void {
  events.push({ atDistance, type: 'gate', subtype: 'bump', x, width: 210, troops });
}
function supply(events: LevelEvent[], atDistance: number, drops: string, x = 270): void { events.push({ atDistance, type: 'barrel', x, hp: 18, drops }); }
function wave(events: LevelEvent[], atDistance: number, count: number, hp: number, kind: MobSpec['kind'] = 'grunt', x = 270, spread = 300, scale = 1): void {
  events.push({ atDistance, type: 'mobWave', formation: kind === 'runner' ? 'wedge' : kind === 'armored' ? 'block' : 'line', count,
    x, spread, jitterX: 8, jitterY: 22, mob: { kind, hp: Math.round(hp * scale), contact: kind === 'armored' ? 2 : 1,
      speed: kind === 'runner' ? 65 : kind === 'shooter' ? 0 : 12, radius: kind === 'armored' ? 20 : kind === 'shooter' ? 17 : 14 } });
}
function obstacle(events: LevelEvent[], atDistance: number, x: number, kind: 'mine' | 'barricade', scale = 1): void {
  events.push({ atDistance, type: 'hazard', kind, x, width: kind === 'mine' ? 68 : 110,
    hp: Math.round((kind === 'mine' ? 14 : 72) * scale), damage: kind === 'mine' ? 4 : 3 });
}
function finish(level: Level): Level { level.events.sort((a, b) => a.atDistance - b.atDistance); return level; }

/** Authored telegraphs and recovery intervals; rank changes pressure, never warnings. */
export function operationLevel(operationId: string, rank = 0, seed?: number): Level {
  const id = (alias[operationId] ?? operationId) as OperationId;
  const definition = OPERATIONS.find(operation => operation.id === id);
  if (!definition) throw new Error(`Unknown operation: ${operationId}`);
  const tier = boundedRank(rank), scale = 1 + Math.min(tier, 10) * 0.08;
  const level = makeLevel(`op-${id}`, definition.name, definition.biome, definition.kind, tier, boundedSeed(seed ?? 8171 + OPERATIONS.indexOf(definition) * 971 + tier * 97));
  level.operation!.id = id;
  level.subtitle = definition.description;
  const e = level.events;
  briefing(e, 0, definition.objective.toUpperCase(), 5);
  recruits(e, 0, 5); wave(e, 330, 6, 4, 'grunt', 270, 280, scale);
  supply(e, 680, id === 'survey' ? 'laser' : id === 'breach' ? 'rocket' : 'smg');

  if (id === 'lifeline') {
    level.objective = { kind: 'protect', target: 1, label: 'Surveyor rescued' };
    briefing(e, 940, 'SURVEYOR CAGE LEFT · Fire to open it. Allies never block your shots.');
    e.push({ atDistance: 1200, type: 'objective', id: 'rescue-surveyor', kind: 'rescue', x: 125, width: 120, hp: 24, duration: 0, label: 'Surveyor cage' });
    wave(e, 1570, 5, 8, 'runner', 400, 100, scale);
    obstacle(e, 1900, 145, 'mine', scale);
    recruits(e, 2200, 6); briefing(e, 2240, 'SURVEYOR: I marked a safe center lane.', 4);
    wave(e, 2650, 10, 8, 'grunt', 270, 320, scale);
    wave(e, 3190, 3, 30, 'armored', 395, 110, scale);
    recruits(e, 3650, 5, 150); supply(e, 3950, 'seeker');
    briefing(e, 4260, 'FINAL PATROL · Runners enter from the right.');
    wave(e, 4560, 10, 12, 'runner', 395, 180, scale);
    wave(e, 4930, 3, 22, 'shooter', 150, 170, scale);
    recruits(e, 5400, 4); briefing(e, 5600, 'EXTRACTION AHEAD · Bring everyone home.');
  } else if (id === 'convoy') {
    level.length = 6400;
    level.objective = { kind: 'protect', target: 1, label: 'Supply drone delivered' };
    briefing(e, 900, 'SUPPLY DRONE RIGHT · Cover its lane. Overdrive creates breathing room.');
    e.push({ atDistance: 1120, type: 'objective', id: 'escort-convoy', kind: 'escort', x: 395, width: 82, hp: 10, duration: 24, label: 'Supply drone' });
    wave(e, 1500, 6, 6, 'grunt', 395, 110, scale);
    wave(e, 2040, 6, 6, 'runner', 390, 130, scale);
    recruits(e, 2480, 6); briefing(e, 2500, 'CONVOY: Clear stretch. Re-form the squad.');
    wave(e, 3020, 4, 28, 'armored', 270, 180, scale);
    supply(e, 3440, 'burst');
    briefing(e, 3770, 'AMBUSH WARNING · Two small patrols, opposite lanes.');
    wave(e, 4080, 6, 9, 'runner', 145, 120, scale);
    wave(e, 4450, 6, 9, 'grunt', 395, 120, scale);
    recruits(e, 4820, 5); wave(e, 5260, 12, 10, 'grunt', 270, 320, scale);
    briefing(e, 5880, 'DRONE AT SHELTER · Hold the road to extraction.');
  } else if (id === 'breach') {
    level.objective = { kind: 'hazards', target: 3, label: 'Barricades destroyed' };
    briefing(e, 850, 'MARKED BARRICADE · Shoot the cover, then take the open lane.');
    obstacle(e, 1100, 270, 'barricade', scale); wave(e, 1500, 5, 20, 'armored', 270, 260, scale);
    recruits(e, 2000, 7);
    briefing(e, 2240, 'SECOND LINE · Barricade left, runners right.');
    obstacle(e, 2480, 145, 'barricade', scale); wave(e, 2690, 7, 8, 'runner', 390, 120, scale);
    supply(e, 3120, 'rocket'); recruits(e, 3440, 5);
    briefing(e, 3670, 'FINAL LINE · Clear the right barricade before extraction.');
    obstacle(e, 3930, 395, 'barricade', scale); wave(e, 4240, 4, 24, 'shooter', 165, 200, scale);
    wave(e, 4800, 14, 11, 'grunt', 270, 320, scale); recruits(e, 5350, 4);
    briefing(e, 5600, 'RECOVERY TEAM · All broken lines stay recorded.');
  } else {
    level.objective = { kind: 'signals', target: 3, label: 'Listening posts charged' };
    const posts = [{ at: 1150, x: 145 }, { at: 2650, x: 395 }, { at: 4200, x: 270 }];
    posts.forEach((post, index) => {
      briefing(e, post.at - 260, `LISTENING POST ${index + 1} · Steer your fire into the cyan target.`);
      e.push({ atDistance: post.at, type: 'signal', id: `recon-post-${index + 1}`, x: post.x, width: 112, threshold: 16 + index * 6, label: `Listening post ${index + 1}` });
    });
    wave(e, 1580, 5, 7, 'runner', 395, 110, scale);
    recruits(e, 2130, 6); wave(e, 3100, 6, 8, 'grunt', 145, 130, scale);
    supply(e, 3530, 'laser'); recruits(e, 3800, 5);
    wave(e, 4650, 3, 25, 'shooter', 395, 120, scale);
    wave(e, 5050, 10, 10, 'grunt', 270, 310, scale); briefing(e, 5600, 'SCAN COMPLETE? · Every charged post stays in the run report.');
  }
  return finish(level);
}

export function echoBossLevel(rank = 0): Level {
  const tier = boundedRank(rank), scale = 1 + Math.min(tier, 10) * 0.06;
  const level = makeLevel('op-echo', 'Echo Sentinel', 'void', 'echo', tier, 51117 + tier * 97);
  level.operation!.id = 'echo'; level.winCondition = 'bossDead'; level.length = 3800;
  level.subtitle = 'The three stations answer. Read the sentinel’s locked attack lanes.';
  const e = level.events;
  briefing(e, 0, 'ECHO SENTINEL · A familiar enemy. Watch its locked attack lane.', 5);
  recruits(e, 0, 10); supply(e, 320, 'laser');
  wave(e, 800, 8, 7, 'grunt', 270, 300, scale); recruits(e, 1250, 6);
  briefing(e, 1520, 'THE SIGNAL RETURNS · A safe gap before the sentinel.');
  wave(e, 1850, 5, 9, 'runner', 390, 150, scale); recruits(e, 2380, 6); supply(e, 2700, 'seeker');
  e.push({ atDistance: 3800, type: 'boss', x: 270, hp: Math.round(2200 * scale), contact: 6,
    smash: { power: 6, interval: 2.5, windup: 1.15 }, name: 'Echo Sentinel', color: '#6be2d8', pattern: 'charge' });
  return finish(level);
}

/** A safe, finite visit: dummies have zero contact damage and cannot kill troops. */
export function firingRangeLevel(): Level {
  const level = makeLevel('training-range', 'Firing Range', 'ocean', 'training', 0, 90210);
  level.operation = { id: 'range', kind: 'training', rank: 0, rewards: false };
  level.subtitle = 'Free practice · no rewards, consumables or casualties'; level.startTroops = 16; level.length = 4800; level.scrollSpeed = 140;
  const e = level.events;
  briefing(e, 0, 'FREE PRACTICE · Steer to aim. Auto-fire is always on.', 6);
  recruits(e, 0, 8); supply(e, 380, 'smg', 145); supply(e, 950, 'rocket', 395);
  for (const [index, at] of [650, 1450, 2450, 3450, 4200].entries()) {
    wave(e, at, 5 + index, 14 + index * 6, 'grunt', index % 2 ? 380 : 160, 160);
  }
  supply(e, 1880, 'laser'); supply(e, 3020, 'ricochet');
  briefing(e, 2400, 'TRY OVERDRIVE · SPACE / E or the power button.', 5);
  e.push({ atDistance: 2650, type: 'gate', subtype: 'charge', x: 270, width: 210, params: { threshold: 30, costPerTroop: 8, cap: 12 } });
  for (const event of e) if (event.type === 'mobWave') event.mob.contact = 0;
  return finish(level);
}

/** Route changes encounter composition; seeded lanes stay fair and reproducible. */
export function expeditionLevel(index: number, route: ExpeditionRoute = 'supply', seed?: number, rank = 0): Level {
  const depth = Math.max(1, Number.isFinite(index) ? Math.floor(index) : 1);
  const tier = boundedRank(depth - 1 + boundedRank(rank)), theme = (['ocean', 'canyon', 'void'] as const)[(depth - 1) % 3];
  const normalizedRoute = route === 'salvage' ? 'supply' : route === 'assault' ? 'siege' : route;
  const actualRoute = EXPEDITION_ROUTES.some(option => option.id === normalizedRoute) ? normalizedRoute : 'supply';
  const key = actualRoute === 'siege' ? 'breach' : actualRoute === 'recon' ? 'survey' : 'lifeline';
  const level = operationLevel(key, tier, seed ?? 20000 + depth * 313 + EXPEDITION_ROUTES.findIndex(option => option.id === actualRoute) * 97);
  const rng = mulberry32(level.rngSeed);
  level.id = `expedition-${depth}-${actualRoute}`; level.name = `Frontier ${depth} · ${EXPEDITION_ROUTES.find(option => option.id === actualRoute)!.name}`;
  level.biome = theme; level.subtitle = EXPEDITION_ROUTES.find(option => option.id === actualRoute)!.description;
  level.operation = { id: level.id, kind: 'expedition', rank: tier, rewards: true, route: actualRoute };
  // Expedition progress is a combat objective, not a repeat rescue of the same crew.
  level.objective = actualRoute === 'recon' ? { kind: 'signals', target: 3, label: 'Frontier posts charged' }
    : actualRoute === 'siege' ? { kind: 'hazards', target: 3, label: 'Frontier barricades destroyed' }
    : { kind: 'kills', target: 20 + Math.min(10, tier), label: 'Route threats cleared' };
  level.scrollSpeed = Math.min(185, 160 + tier * 2);
  level.events = level.events.filter(event => event.type !== 'objective').map(event => {
    if (event.type === 'mobWave') return { ...event, x: 220 + rng() * 100,
      count: event.count + Math.min(4, Math.floor(tier / 3)), mob: { ...event.mob } };
    if (event.type === 'signal') return { ...event, id: `frontier-${depth}-${event.id}` };
    if (event.type === 'briefing' && event.text.includes('SURVEYOR')) return { ...event, text: 'SUPPLY ROUTE · Watch the mine warning rings.' };
    return { ...event };
  });
  // Frontier packs: each route folds one of the campaign's enemy ideas into the
  // authored mission. Seeded lanes keep a shared code reproducible.
  const scale = 1 + Math.min(tier, 10) * 0.08, side = rng() < 0.5 ? 150 : 390, other = 540 - side;
  const pack = (kind: MobSpec['kind'], hp: number, contact = 1): MobSpec => ({ kind, hp: Math.round(hp * scale), contact, speed: kind === 'swarm' ? 62 : 8,
    radius: kind === 'swarm' ? 9 : kind === 'volatile' ? 15 : 18, blast: kind === 'volatile' ? 20 * scale : undefined });
  level.events.push({ atDistance: 1380, type: 'stream', x: 270, count: 14 + Math.min(10, tier * 2), sway: 130, wavelength: 480, spacing: 26, mob: pack('swarm', 3) });
  if (actualRoute === 'supply') {
    level.events.push({ atDistance: 3020, type: 'mobWave', formation: 'crescent', count: 12, x: 270, spread: 300, jitterX: 8, jitterY: 18, mob: { kind: 'grunt', hp: Math.round(6 * scale), contact: 1, speed: 8, radius: 14 } });
    for (const x of [210, 330]) level.events.push({ atDistance: 3080, type: 'mobWave', formation: 'line', count: 1, x, spread: 0, jitterX: 0, jitterY: 0, mob: pack('volatile', 9, 2) });
  } else if (actualRoute === 'siege') {
    for (const x of [side, other]) level.events.push({ atDistance: 3040, type: 'mobWave', formation: 'line', count: 1, x, spread: 0, jitterX: 0, jitterY: 0, mob: pack('splitter', 26, 2) });
  } else {
    level.events.push({ atDistance: 3360, type: 'stream', x: side, count: 12 + Math.min(8, tier), sway: 60, wavelength: 420, spacing: 26, phase: Math.PI, mob: pack('swarm', 3) });
  }
  if (actualRoute === 'siege') level.events.push({ atDistance: 4580, type: 'miniboss', x: 270, hp: 260 + tier * 40, contact: 3, speed: 145,
    smash: { power: 4, interval: 2.8, windup: 1.1 }, archetype: 'bomber', name: 'Frontier Commander', color: '#e99762', size: 58 });
  return finish(level);
}

const CODE_IDS = ['lifeline', 'convoy', 'breach', 'survey', 'supply', 'siege', 'recon'] as const;
export interface MissionCode { operationId: typeof CODE_IDS[number]; rank: number; seed: number; depth?: number }
function codeChecksum(text: string): string { let value = 17; for (const char of text) value = (value * 31 + char.charCodeAt(0)) % 1296; return value.toString(36).padStart(2, '0').toUpperCase(); }
export function encodeMissionCode(mission: MissionCode): string {
  const id = CODE_IDS.indexOf(mission.operationId);
  if (id < 0) throw new Error('Unsupported mission code operation');
  const depth = Math.max(1, Math.min(999, Math.floor(mission.depth ?? 1) || 1));
  const body = `TB1-${id.toString(36)}-${boundedRank(mission.rank).toString(36)}-${depth.toString(36)}-${boundedSeed(mission.seed).toString(36)}`.toUpperCase();
  return `${body}-${codeChecksum(body)}`;
}
export function parseMissionCode(code: string): MissionCode | null {
  const text = code.trim().toUpperCase();
  const match = /^TB1-([0-6])-([0-9A-Z]{1,2})-([0-9A-Z]{1,2})-([0-9A-Z]{1,6})-([0-9A-Z]{2})$/.exec(text);
  if (!match) return null;
  const body = text.slice(0, -3); if (codeChecksum(body) !== match[5]) return null;
  const rank = parseInt(match[2], 36), depth = parseInt(match[3], 36), seed = parseInt(match[4], 36);
  if (rank > 20 || depth < 1 || depth > 999 || seed >= 0x80000000) return null;
  return { operationId: CODE_IDS[parseInt(match[1], 36)], rank, depth, seed };
}
export function levelFromMissionCode(code: string): Level | null {
  const mission = parseMissionCode(code); if (!mission) return null;
  return ['supply', 'siege', 'recon'].includes(mission.operationId)
    ? expeditionLevel(mission.depth ?? 1, mission.operationId as ExpeditionRoute, mission.seed, mission.rank)
    : operationLevel(mission.operationId, mission.rank, mission.seed);
}
