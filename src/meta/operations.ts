import type { Profile, RunMods } from './profile';
import { runReward } from './rewards';
import type { RunReward, RunSummary } from './rewards';

export type DoctrineId = 'balanced' | 'runner' | 'bastion' | 'engineer';
export type ContractId = 'hunter' | 'ace' | 'guardian';
export type AspectId = 'standard' | 'needle' | 'scatter' | 'capacitor';
export type RouteId = 'supply' | 'siege' | 'recon';
export type LegacyId = 'none' | 'provisions' | 'recon' | 'aegis';
export type OperationKind = 'campaign' | 'frontier' | 'trial' | 'expedition';

export const DOCTRINE_IDS: DoctrineId[] = ['balanced', 'runner', 'bastion', 'engineer'];
export const CONTRACTS = [
  { id: 'hunter' as const, name: 'HUNTER', description: 'Clear a battle and defeat the marked number of enemies.', stat: 'kills' as const },
  { id: 'ace' as const, name: 'CLOSE CALL', description: 'Clear a battle with deliberate projectile close calls.', stat: 'dodges' as const },
  { id: 'guardian' as const, name: 'SAFE RETURN', description: 'Clear a battle without losing a single recruit.', stat: 'damageTaken' as const },
];
export const CREW = [
  { id: 'mara', name: 'Mara', title: 'Quartermaster', facility: 'Supply Depot', description: 'Opens three-mission expeditions and supply routes.' },
  { id: 'ivo', name: 'Ivo', title: 'Surveyor', facility: 'Observatory', description: 'Reveals recorded signal clues and recon routes.' },
  { id: 'sable', name: 'Sable', title: 'Signal Engineer', facility: 'Workshop', description: 'Unlocks the Capacitor sidegrade through the recon mission.' },
  { id: 'oren', name: 'Oren', title: 'Convoy Medic', facility: 'Infirmary', description: 'Adds two starting recruits on expedition missions.' },
];
export const ASPECTS = [
  { id: 'standard' as const, name: 'STANDARD', description: 'Original weapon behavior.', requirement: 'Available from the start.' },
  { id: 'needle' as const, name: 'NEEDLE', description: 'Piercing shots; slower firing.', requirement: 'Defeat 600 enemies with one starting weapon.' },
  { id: 'scatter' as const, name: 'SCATTER', description: 'Wider volleys; lower damage per projectile.', requirement: 'Win three battles with one starting weapon.' },
  { id: 'capacitor' as const, name: 'CAPACITOR', description: 'Faster Overdrive recovery; lower base damage.', requirement: 'Eight close calls with one weapon, or rescue Sable.' },
];
export const ROUTES = [
  { id: 'supply' as const, name: 'SUPPLY ROAD', description: 'Recruit gates and supplies.', perk: 'reinforcements', bonus: 12 },
  { id: 'siege' as const, name: 'SIEGE LINE', description: 'Armored enemies and a boss rival.', perk: 'breach', bonus: 18 },
  { id: 'recon' as const, name: 'RECON PASS', description: 'Shooter pressure and steering challenges.', perk: 'recharge', bonus: 15 },
];
export const LEGACIES = [
  { id: 'provisions' as const, name: 'PROVISIONS', description: '+2 expedition starting recruits.' },
  { id: 'recon' as const, name: 'RECON NETWORK', description: '+8% expedition steering speed.' },
  { id: 'aegis' as const, name: 'AEGIS CHARTER', description: 'Opening shield on expedition missions.' },
];

export interface WeaponMastery { wins: number; kills: number; dodges: number; flawless: number; bosses: number; }
export interface BuildRecord {
  id: string; levelId: string; weapon: string; doctrine: DoctrineId; aspect: AspectId;
  upgrades: string[]; synergies?: string[]; stars: number; score: number; time: number; won: boolean;
}
export interface ExpeditionState {
  active: boolean; seed: number; step: number; route: RouteId | null; routeHistory: RouteId[];
  perks: string[]; escrow: number; completed: boolean; finishes: number;
}
export interface OperationsState {
  doctrine: DoctrineId; aspect: AspectId; unlockedAspects: AspectId[]; threat: number;
  contract: ContractId; contractSequence: number; contractCompleted: boolean; contractActive: boolean;
  contractBest: Record<ContractId, number>; rescuedCrew: string[];
  mastery: Record<string, WeaponMastery>; journal: string[]; archive: BuildRecord[];
  renown: number; reforges: number; legacy: LegacyId; expedition: ExpeditionState;
  settledRuns: string[];
}
export interface OperationRun {
  id: string; won: boolean; levelId: string; index: number; kind: OperationKind;
  stars: number; time: number; score: number; kills: number; dodges: number; damageTaken: number;
  weapon: string; startWeapon?: string; doctrine?: DoctrineId; aspect?: AspectId; upgrades?: string[]; synergies?: string[];
  hazardsCleared?: number; gatesTaken?: number; damageDealt?: number; overdrives?: number;
  bossKills?: number; discoveries?: string[]; objectiveComplete?: boolean;
  expeditionSeed?: number; expeditionStep?: number; operationId?: string; threat?: number;
}
export interface OperationSettlement {
  profile: Profile; coins: number; notices: string[]; contractCompleted: boolean;
  crewRescued: string[]; aspectsUnlocked: AspectId[]; expeditionAdvanced: boolean;
}
export interface OperationAction { profile: Profile; coins: number; notices: string[]; }
export interface OperationRewardSummary extends RunSummary {
  kind: OperationKind; id?: string; operationId?: string; rewards?: boolean;
}

const noReward = (): RunReward => ({ salvage: 0, clear: 0, mastery: 0, veteran: 0, coins: 0, diamonds: 0, reasons: [], claims: [] });

/** Scoped ordinary payout, before settleOperations. Trials never advance the
 * recurring three-win diamond counter; callers increment wins only for full
 * campaign/frontier/expedition wins. Rank, seed and route IDs grant no diamonds.
 */
export function operationReward(p: Profile, run: OperationRewardSummary): RunReward {
  if (run.rewards === false || run.operationId === 'range' || run.operationId === 'shared' || (run.id && p.operations.settledRuns.includes(run.id))) return noReward();
  const ordinary = runReward(p, run);
  if (run.kind === 'campaign' || run.kind === 'frontier') return ordinary;
  if (run.kind === 'expedition') {
    const recurring = run.won && (p.wins + 1) % 3 === 0;
    return { ...ordinary, claims: [], diamonds: recurring ? 1 : 0, reasons: recurring ? ['Three successful expeditions'] : [] };
  }
  const id = run.operationId ?? run.levelId.replace(/^op-/, '');
  if (!['lifeline', 'convoy', 'breach', 'survey', 'echo', 'council'].includes(id)) return noReward();
  const claim = `operation:${id}:clear`;
  const claimed = p.rewardClaims.includes(claim) || p.rewardClaims.includes(`op-${id}:clear`);
  if (run.won && !claimed) return { ...ordinary, diamonds: 1, claims: [claim], reasons: ['First operation complete'] };
  const salvage = Math.min(8, ordinary.salvage);
  return { salvage, clear: 0, mastery: 0, veteran: 0, coins: salvage, diamonds: 0, reasons: [], claims: [] };
}

const object = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const integer = (value: unknown, max = 1_000_000_000): number => Number.isFinite(Number(value)) ? Math.min(max, Math.max(0, Math.floor(Number(value)))) : 0;
const strings = (value: unknown, max = 10_000): string[] => Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length < 200))].slice(-max) : [];
const choice = <T extends string>(value: unknown, values: readonly T[], fallback: T): T => values.includes(value as T) ? value as T : fallback;
const routes: RouteId[] = ['supply', 'siege', 'recon'];
const aspects: AspectId[] = ['standard', 'needle', 'scatter', 'capacitor'];

export function defaultOperations(): OperationsState {
  return { doctrine: 'balanced', aspect: 'standard', unlockedAspects: ['standard'], threat: 0,
    contract: 'hunter', contractSequence: 0, contractCompleted: false, contractActive: false,
    contractBest: { hunter: 0, ace: 0, guardian: 0 }, rescuedCrew: [], mastery: {}, journal: [], archive: [],
    renown: 0, reforges: 0, legacy: 'none', settledRuns: [],
    expedition: { active: false, seed: 1, step: 0, route: null, routeHistory: [], perks: [], escrow: 0, completed: false, finishes: 0 } };
}

export function normalizeOperations(value: unknown): OperationsState {
  const d = defaultOperations(), raw = object(value), e = object(raw.expedition), best = object(raw.contractBest);
  const unlockedAspects = ['standard', ...strings(raw.unlockedAspects).filter(id => aspects.includes(id as AspectId))] as AspectId[];
  const mastery: Record<string, WeaponMastery> = Object.create(null);
  for (const [weapon, value] of Object.entries(object(raw.mastery)).slice(0, 50)) {
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(weapon)) continue;
    const m = object(value); mastery[weapon] = { wins: integer(m.wins), kills: integer(m.kills), dodges: integer(m.dodges), flawless: integer(m.flawless), bosses: integer(m.bosses) };
  }
  const archive: BuildRecord[] = Array.isArray(raw.archive) ? raw.archive.slice(-24).flatMap(value => {
    const r = object(value);
    if (typeof r.id !== 'string' || typeof r.levelId !== 'string' || typeof r.weapon !== 'string') return [];
    return [{ id: r.id.slice(0, 199), levelId: r.levelId.slice(0, 199), weapon: r.weapon.slice(0, 40),
      doctrine: choice(r.doctrine, DOCTRINE_IDS, 'balanced'), aspect: choice(r.aspect, aspects, 'standard'),
      upgrades: strings(r.upgrades, 8), synergies: strings(r.synergies, 8), stars: integer(r.stars, 3), score: integer(r.score), time: Number.isFinite(Number(r.time)) ? Math.max(0, Number(r.time)) : 0, won: r.won === true }];
  }) : [];
  const step = integer(e.step, 3);
  const completed = e.completed === true && step === 3;
  return { ...d, doctrine: choice(raw.doctrine, DOCTRINE_IDS, 'balanced'),
    unlockedAspects: [...new Set(unlockedAspects)], aspect: choice(raw.aspect, unlockedAspects, 'standard'), threat: integer(raw.threat, 3),
    contract: choice(raw.contract, ['hunter', 'ace', 'guardian'] as const, 'hunter'), contractSequence: integer(raw.contractSequence), contractCompleted: raw.contractCompleted === true, contractActive: raw.contractActive === true,
    contractBest: { hunter: integer(best.hunter), ace: integer(best.ace), guardian: integer(best.guardian, 1) },
    rescuedCrew: strings(raw.rescuedCrew).filter(id => CREW.some(c => c.id === id)), mastery,
    journal: strings(raw.journal, 150), archive, renown: integer(raw.renown), reforges: integer(raw.reforges),
    legacy: integer(raw.renown) ? choice(raw.legacy, ['none', 'provisions', 'recon', 'aegis'] as const, 'none') : 'none',
    settledRuns: strings(raw.settledRuns),
    expedition: { active: e.active === true && step < 3, seed: Math.max(1, integer(e.seed)), step,
      route: step < 3 && routes.includes(e.route as RouteId) ? e.route as RouteId : null,
      routeHistory: Array.isArray(e.routeHistory) ? e.routeHistory.filter((r): r is RouteId => routes.includes(r as RouteId)).slice(0, 3) : [],
      perks: strings(e.perks, 3).filter(p => ['reinforcements', 'breach', 'recharge'].includes(p)),
      escrow: integer(e.escrow, 1000), completed, finishes: integer(e.finishes) } };
}

function copy(p: Profile): Profile { return { ...p, operations: normalizeOperations(p.operations), rewardClaims: [...p.rewardClaims] }; }
export function selectDoctrine(p: Profile, id: DoctrineId): Profile { const n = copy(p); if (DOCTRINE_IDS.includes(id)) n.operations.doctrine = id; return n; }
export function selectAspect(p: Profile, id: AspectId): Profile { const n = copy(p); if (n.operations.unlockedAspects.includes(id)) n.operations.aspect = id; return n; }
export function selectThreat(p: Profile, value: number): Profile { const n = copy(p); n.operations.threat = integer(value, 3); return n; }
export function selectLegacy(p: Profile, id: LegacyId): Profile { const n = copy(p); if (n.operations.renown && ['none', ...LEGACIES.map(l => l.id)].includes(id)) n.operations.legacy = id; return n; }
export function selectContract(p: Profile, id: ContractId): Profile {
  const n = copy(p);
  if (!CONTRACTS.some(c => c.id === id)) return n;
  if (n.operations.contractCompleted) { n.operations.contractSequence++; n.operations.contractCompleted = false; n.operations.contractBest = { hunter: 0, ace: 0, guardian: 0 }; }
  n.operations.contract = id; n.operations.contractActive = true; return n;
}
export function contractProgress(p: Profile): { id: ContractId; name: string; description: string; current: number; target: number; reward: number; completed: boolean; sequence: number; active: boolean } {
  const o = p.operations, def = CONTRACTS.find(c => c.id === o.contract) ?? CONTRACTS[0];
  const target = o.contract === 'hunter' ? 160 + Math.min(6, o.contractSequence) * 20 : o.contract === 'ace' ? 2 + Math.min(3, Math.floor(o.contractSequence / 2)) : 1;
  return { ...def, current: Math.min(target, o.contractBest[o.contract]), target,
    reward: 24 + Math.min(5, o.contractSequence) * 4, completed: o.contractCompleted, sequence: o.contractSequence, active: o.contractActive,
    description: o.contract === 'hunter' ? `Win with ${target} kills in one battle.` : o.contract === 'ace' ? `Win with ${target} close calls in one battle.` : 'Win with zero casualties.' };
}
export function expeditionOptions(p: Profile): typeof ROUTES { return p.operations.expedition.active && !p.operations.expedition.route ? ROUTES.filter(route => route.id !== 'recon' || p.operations.rescuedCrew.includes('ivo')) : []; }
export function missionSeed(p: Profile, route = p.operations.expedition.route ?? 'supply'): number {
  return (p.operations.expedition.seed * 2654435761 + p.operations.expedition.step * 97 + routes.indexOf(route) * 173) >>> 0;
}
export function startExpedition(p: Profile): Profile {
  const n = copy(p), e = n.operations.expedition;
  if (e.active || e.escrow > 0 || !n.operations.rescuedCrew.includes('mara')) return n;
  n.operations.expedition = { ...e, active: true, step: 0, route: null, routeHistory: [], perks: [], escrow: 0, completed: false }; return n;
}
export function chooseExpeditionRoute(p: Profile, id: RouteId): Profile {
  const n = copy(p), e = n.operations.expedition;
  if (e.active && !e.route && routes.includes(id) && (id !== 'recon' || n.operations.rescuedCrew.includes('ivo'))) e.route = id;
  return n;
}
export function bankExpedition(p: Profile): OperationAction {
  const n = copy(p), e = n.operations.expedition;
  if (!e.escrow || (e.active && e.route !== null)) return { profile: n, coins: 0, notices: ['Finish the selected mission before banking.'] };
  const coins = e.escrow; n.coins += coins;
  n.operations.expedition = { ...e, active: false, route: null, escrow: 0, seed: e.seed + 1 };
  return { profile: n, coins, notices: [`Banked ${coins} expedition coins. Permanent mission rewards are already safe.`] };
}
export function canReforge(p: Profile): boolean {
  const campaignClear = p.bestLevel >= 5 || [1, 2, 3, 4, 5].every(i => p.rewardClaims.includes(`level0${i}:clear`));
  return campaignClear && p.operations.expedition.finishes > p.operations.reforges && !p.operations.expedition.active;
}
export function reforge(p: Profile): OperationAction {
  if (!canReforge(p)) return { profile: p, coins: 0, notices: ['Clear all five chapters and finish a fresh three-mission expedition to Reforge.'] };
  const banked = p.operations.expedition.escrow ? bankExpedition(p) : { profile: copy(p), coins: 0, notices: [] };
  const n = banked.profile, o = n.operations;
  o.reforges++; o.renown++;
  if (o.legacy === 'none') o.legacy = 'provisions';
  o.expedition = { ...o.expedition, active: false, step: 0, route: null, routeHistory: [], perks: [], escrow: 0, completed: false, seed: o.expedition.seed + 1 };
  const entry = `Renown ${o.renown}: army reforged. Purchased training, research, discoveries and chapter access retained.`;
  o.journal = [...o.journal, entry].slice(-150);
  return { profile: n, coins: banked.coins, notices: [...banked.notices, entry] };
}

/** Applies optional combat modifiers once, after profileToMods. No effects on a fresh profile. */
export function operationMods(p: Profile, mods: RunMods, kind: OperationKind = 'campaign'): RunMods {
  const o = p.operations, m: RunMods = { ...mods, doctrine: o.doctrine, aspect: o.aspect, threat: o.threat };
  if (kind !== 'expedition') return m;
  m.legacy = o.legacy; m.expeditionPerks = [...o.expedition.perks];
  if (o.rescuedCrew.includes('oren')) m.bonusStartTroops += 2;
  if (o.legacy === 'provisions') m.bonusStartTroops += 2;
  if (o.legacy === 'recon') m.moveSpeedMult *= 1.08;
  if (o.legacy === 'aegis') m.openingShield = true;
  if (o.expedition.perks.includes('reinforcements')) m.bonusStartTroops += 3;
  if (o.expedition.perks.includes('breach')) m.damageMult *= 1.08;
  if (o.expedition.perks.includes('recharge')) m.rechargeMult *= 1.15;
  return m;
}

/** Call once after the ordinary runReward has been credited. Never writes storage. */
export function settleOperations(p: Profile, run: OperationRun): OperationSettlement {
  const empty = { profile: p, coins: 0, notices: [], contractCompleted: false, crewRescued: [], aspectsUnlocked: [], expeditionAdvanced: false };
  if (!run.id || run.id.length >= 200 || p.operations.settledRuns.includes(run.id)) return empty;
  const n = copy(p), o = n.operations, notices: string[] = [], crewRescued: string[] = [], aspectsUnlocked: AspectId[] = [];
  o.settledRuns.push(run.id);
  o.archive.push({ id: run.id, levelId: run.levelId, weapon: run.weapon, doctrine: run.doctrine ?? o.doctrine, aspect: run.aspect ?? o.aspect,
    upgrades: [...(run.upgrades ?? [])].slice(0, 8), synergies: [...(run.synergies ?? [])].slice(0, 8), stars: integer(run.stars, 3), score: integer(run.score), time: Math.max(0, run.time), won: run.won });
  o.archive = o.archive.slice(-24);
  let coins = 0, contractCompleted = false, expeditionAdvanced = false;
  const rescue = (id: string): void => { if (!o.rescuedCrew.includes(id)) { o.rescuedCrew.push(id); crewRescued.push(id); const crew = CREW.find(c => c.id === id)!; notices.push(`${crew.name} rescued · ${crew.facility} open.`); } };
  const unlock = (id: AspectId): void => { if (!o.unlockedAspects.includes(id)) { o.unlockedAspects.push(id); aspectsUnlocked.push(id); notices.push(`${ASPECTS.find(a => a.id === id)!.name} weapon sidegrade unlocked.`); } };
  if (run.won) {
    if (run.kind === 'campaign' && run.index === 0) rescue('mara');
    for (const discovery of run.discoveries ?? []) {
      if (discovery === 'rescue-surveyor') rescue('ivo');
      if (discovery === 'recon-scan') { rescue('sable'); unlock('capacitor'); }
      if (discovery === 'escort-convoy') rescue('oren');
    }
    if (run.operationId === 'echo' && run.discoveries?.includes('echo-defeated') && !n.ownedCosmetics.includes('aurora')) {
      n.ownedCosmetics = [...n.ownedCosmetics, 'aurora']; notices.push('Aurora Guard unlocked · the three stations are home.');
    }
    // Trials have their own one-time discovery rewards; a 20-second activity
    // cannot farm full battle contracts or weapon mastery.
    if (run.kind !== 'trial') {
      const kills = integer(run.kills), dodges = integer(run.dodges), flawless = run.damageTaken === 0;
      if (o.contractActive) {
        o.contractBest.hunter = Math.max(o.contractBest.hunter, kills); o.contractBest.ace = Math.max(o.contractBest.ace, dodges);
        o.contractBest.guardian = Math.max(o.contractBest.guardian, flawless ? 1 : 0);
      }
      const contract = contractProgress(n);
      const actual = o.contract === 'hunter' ? kills : o.contract === 'ace' ? dodges : flawless ? 1 : 0;
      const claim = `contract:${o.contractSequence}`;
      if (o.contractActive && !o.contractCompleted && actual >= contract.target && !n.rewardClaims.includes(claim)) {
        coins += contract.reward; o.contractCompleted = contractCompleted = true; n.rewardClaims.push(claim);
        notices.push(`${contract.name} complete · +${contract.reward} coins. Choose the next contract at camp.`);
      }
      const masteryWeapon = run.startWeapon ?? run.weapon;
      const prior = o.mastery[masteryWeapon] ?? { wins: 0, kills: 0, dodges: 0, flawless: 0, bosses: 0 };
      const mastery = { wins: prior.wins + 1, kills: prior.kills + kills, dodges: prior.dodges + dodges,
        flawless: prior.flawless + (flawless ? 1 : 0), bosses: prior.bosses + integer(run.bossKills) };
      o.mastery[masteryWeapon] = mastery;
      if (mastery.kills >= 600) unlock('needle'); if (mastery.wins >= 3) unlock('scatter'); if (mastery.dodges >= 8) unlock('capacitor');
      const threat = integer(run.threat ?? o.threat, 3);
      if (threat > 0) { const bonus = threat * 7; coins += bonus; notices.push(`Threat ${threat} cleared · +${bonus} coins.`); }
    }
  }
  const e = o.expedition;
  if (run.kind === 'expedition' && e.active && e.route && (run.expeditionSeed === undefined || run.expeditionSeed === e.seed) && (run.expeditionStep === undefined || run.expeditionStep === e.step)) {
    if (run.won && run.objectiveComplete !== false) {
      const route = ROUTES.find(r => r.id === e.route)!;
      e.escrow += route.bonus + e.step * 6; e.routeHistory.push(e.route); e.perks = [...new Set([...e.perks, route.perk])];
      e.step++; e.route = null; expeditionAdvanced = true;
      if (e.step === 3) { e.active = false; e.completed = true; e.finishes++; e.escrow += 30; notices.push(`Expedition secured · ${e.escrow} coins ready to bank. Reforge becomes available after the campaign.`); }
      else notices.push(`Landmark ${e.step}/3 · ${e.escrow} coins bankable. Push on to carry ${route.perk}.`);
    } else {
      const retained = Math.floor(e.escrow / 2); coins += retained; e.escrow = 0; e.active = false; e.route = null; e.perks = []; e.seed++;
      notices.push(`Expedition ended · recovered ${retained} reserve coins. Your ordinary battle rewards are safe.`);
    }
  }
  for (const discovery of run.discoveries ?? []) if (!o.journal.includes(discovery)) o.journal.push(discovery);
  if (run.won && run.kind === 'campaign') {
    const entry = `Chapter ${run.index + 1} secured with ${run.weapon} / ${run.doctrine ?? o.doctrine}.`;
    if (!o.journal.includes(entry)) o.journal.push(entry);
  }
  o.journal = o.journal.slice(-150); n.coins += coins;
  return { profile: n, coins, notices, contractCompleted, crewRescued, aspectsUnlocked, expeditionAdvanced };
}

export function nextGoal(p: Profile): string {
  if (!p.operations.rescuedCrew.includes('mara')) return 'Clear Tidal Outpost to rescue Mara and open the Supply Depot.';
  if (canReforge(p)) return 'Reforge voluntarily to earn Renown and choose a permanent expedition legacy.';
  if (p.operations.expedition.completed && p.operations.expedition.escrow) return 'Bank your expedition reserve; keep every permanent battle reward.';
  if (p.operations.expedition.active) return p.operations.expedition.route ? 'Complete the selected route to reach the next landmark.' : `Landmark ${p.operations.expedition.step}/3: bank supplies or select your next route.`;
  if (p.bestLevel < 5) return `Clear chapter ${Math.min(5, p.bestLevel + 1)}; training and chapter access survive Reforge.`;
  return 'Finish a three-mission expedition to unlock your next Reforge.';
}
export function buildBriefing(p: Profile): string[] {
  const c = contractProgress(p), o = p.operations;
  return [nextGoal(p), `${c.name} · ${c.description} · +${c.reward} coins${c.completed ? ' · CLAIMED' : ''}`,
    `${o.doctrine.toUpperCase()} doctrine / ${o.aspect.toUpperCase()} aspect / Threat ${o.threat}`,
    `${o.rescuedCrew.length}/${CREW.length} crew rescued · Renown ${o.renown} · ${o.archive.length} builds recorded`];
}
