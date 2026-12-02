import { defaultProfile, normalizeProfile, serializeProfile, importProfile, profileToMods, baseMods } from '../src/meta/profile';
import { selectContract, contractProgress, settleOperations, selectDoctrine, selectAspect, selectThreat,
  startExpedition, chooseExpeditionRoute, bankExpedition, canReforge, reforge, operationMods, missionSeed, operationReward } from '../src/meta/operations';
import type { OperationRun } from '../src/meta/operations';

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const run = (id: string, change: Partial<OperationRun> = {}): OperationRun => ({ id, won: true, levelId: 'level01', index: 0, kind: 'campaign',
  stars: 3, time: 65, score: 1000, kills: 200, dodges: 3, damageTaken: 0, weapon: 'pistol', startWeapon: 'pistol', ...change });

const fresh = defaultProfile();
assert(profileToMods(fresh).damageMult === baseMods().damageMult && profileToMods(fresh).bonusStartTroops === 0, 'fresh progression keeps original combat tuning');
assert(fresh.operations.doctrine === 'balanced' && !fresh.operations.contractActive, 'new goals require deliberate selection');
const ordinary = settleOperations(fresh, run('ordinary'));
assert(ordinary.coins === 0 && ordinary.crewRescued.includes('mara'), 'first clear opens the camp without changing legacy reward amounts');
assert(fresh.operations.rescuedCrew.length === 0 && fresh.coins === 0, 'settlement is pure');
assert(settleOperations(ordinary.profile, run('ordinary')).profile === ordinary.profile, 'repeated settlement is a persistent no-op');

let selected = selectContract(fresh, 'hunter');
assert(!fresh.operations.contractActive && selected.operations.contractActive, 'selection does not mutate the source save');
const hunter = settleOperations(selected, run('hunter'));
assert(contractProgress(selected).target === 160 && hunter.coins === 24 && hunter.profile.coins === 24 && hunter.contractCompleted, 'a selected contract has an inspectable bounded coin reward');
assert(hunter.profile.rewardClaims.includes('contract:0'), 'contract claim is persistent');
assert(settleOperations(hunter.profile, run('hunter-again')).coins === 0, 'new battles cannot reclaim the finished contract sequence');
selected = selectContract(hunter.profile, 'ace');
assert(selected.operations.contractSequence === 1 && contractProgress(selected).target === 2, 'a new sequence requires explicit selection');
assert(settleOperations(selected, run('ace-loss', { won: false, dodges: 99 })).coins === 0, 'losses cannot complete a battle contract');
assert(settleOperations(selected, run('ace-win')).coins === 28, 'the selected new contract can be earned exactly once');
let guardian = selectContract(fresh, 'guardian');
guardian = settleOperations(guardian, run('guardian-hit', { damageTaken: 1 })).profile;
assert(!guardian.operations.contractCompleted, 'safe return requires zero casualties');
assert(settleOperations(guardian, run('guardian-clean')).contractCompleted, 'safe return recognizes a clean victory');
const trial = settleOperations(selectContract(fresh, 'hunter'), run('short-trial', { kind: 'trial', kills: 1000 }));
assert(trial.coins === 0 && !trial.profile.operations.mastery.pistol, 'short activities cannot farm full battle rewards');

let mastery = ordinary.profile;
mastery = settleOperations(mastery, run('mastery-2', { weapon: 'rocket' })).profile;
mastery = settleOperations(mastery, run('mastery-3', { weapon: 'laser' })).profile;
assert(mastery.operations.mastery.pistol.wins === 3 && !mastery.operations.mastery.laser, 'weapon mastery follows the starting loadout, not a late pickup');
assert(mastery.operations.unlockedAspects.includes('needle') && mastery.operations.unlockedAspects.includes('scatter') && mastery.operations.unlockedAspects.includes('capacitor'), 'deterministic weapon challenges unlock sidegrades');
assert(selectAspect(fresh, 'needle').operations.aspect === 'standard', 'locked aspects cannot be equipped');
assert(selectAspect(mastery, 'needle').operations.aspect === 'needle', 'earned aspects are selectable');
assert(selectThreat(fresh, 999).operations.threat === 3 && selectThreat(fresh, -2).operations.threat === 0, 'threat selection is bounded');
assert(selectDoctrine(fresh, 'runner').operations.doctrine === 'runner' && fresh.operations.doctrine === 'balanced', 'doctrine selection is pure');

const crew = settleOperations(fresh, run('crew', { discoveries: ['rescue-surveyor', 'recon-scan', 'escort-convoy'] }));
assert(crew.profile.operations.rescuedCrew.length === 4 && crew.profile.operations.unlockedAspects.includes('capacitor'), 'authored mission outcomes connect rescued crew to facilities');
assert(settleOperations(fresh, run('crew-failed', { won: false, discoveries: ['rescue-surveyor'] })).crewRescued.length === 0, 'failed rescue missions cannot award crew');

assert(!startExpedition(fresh).operations.expedition.active, 'Mara introduces expeditions before they can begin');
let expedition = startExpedition(ordinary.profile);
assert(expedition.operations.expedition.active && !expedition.operations.expedition.route, 'starting an expedition waits for a route decision');
const initialSeed = missionSeed(expedition, 'supply');
expedition = chooseExpeditionRoute(expedition, 'supply');
assert(missionSeed(expedition) === initialSeed, 'mission seeds are stable across route choice and save reload');
expedition = settleOperations(expedition, run('exp-1', { kind: 'expedition' })).profile;
assert(expedition.operations.expedition.step === 1 && expedition.operations.expedition.escrow === 12, 'first landmark accrues a bankable reserve');
assert(operationMods(expedition, profileToMods(expedition), 'expedition').bonusStartTroops === 3, 'supply rewards change the next expedition battle');
assert(operationMods(expedition, profileToMods(expedition), 'campaign').bonusStartTroops === 0, 'territory perks stay inside their expedition');
const banked = bankExpedition(expedition);
assert(banked.coins === 12 && !banked.profile.operations.expedition.active && expedition.operations.expedition.active, 'banking ends the expedition and preserves source state');

expedition = chooseExpeditionRoute(expedition, 'siege');
const deniedBank = bankExpedition(expedition);
assert(deniedBank.coins === 0, 'a launched route cannot also be cashed out');
const failed = settleOperations(expedition, run('exp-fail', { kind: 'expedition', won: false }));
assert(failed.coins === 6 && !failed.profile.operations.expedition.active, 'failed push recovers half the reserve');
const wrongStep = settleOperations(expedition, run('exp-wrong', { kind: 'expedition', expeditionStep: 0 }));
assert(!wrongStep.expeditionAdvanced && wrongStep.profile.operations.expedition.step === 1, 'stale mission results cannot advance a different expedition step');
expedition = settleOperations(expedition, run('exp-2', { kind: 'expedition' })).profile;
assert(!chooseExpeditionRoute(expedition, 'recon').operations.expedition.route, 'uncharted recon routes require rescued surveyor Ivo');
expedition = settleOperations(expedition, run('survey-map', { kind: 'trial', discoveries: ['rescue-surveyor'] })).profile;
expedition = chooseExpeditionRoute(expedition, 'recon');
expedition = settleOperations(expedition, run('exp-3', { kind: 'expedition' })).profile;
assert(expedition.operations.expedition.completed && expedition.operations.expedition.finishes === 1 && expedition.operations.expedition.escrow === 93, 'three routes secure the reserve and a completion');
assert(!canReforge(expedition), 'prestige also requires completing the authored campaign');
expedition.bestLevel = 5;
expedition.coins = 100; expedition.diamonds = 11; expedition.armoryTier = 2;
expedition.upgrades.damage = 8; expedition.unlockedWeapons.push('laser'); expedition.loadout = 'laser';
expedition.rewardClaims.push('level05:clear'); expedition.discovery.found.push('ocean-signal');
assert(canReforge(expedition), 'campaign and expedition completion unlock voluntary prestige');
const reforged = reforge(expedition);
assert(reforged.profile.operations.renown === 1 && reforged.profile.operations.reforges === 1 && reforged.coins === 93, 'Reforge grants one rank and banks any completed reserve');
assert(reforged.profile.coins === 193 && reforged.profile.diamonds === 11 && reforged.profile.upgrades.damage === 8 && reforged.profile.armoryTier === 2 && reforged.profile.bestLevel === 5 && reforged.profile.loadout === 'laser', 'prestige retains all economic and combat purchases and chapter access');
assert(reforged.profile.rewardClaims.includes('level05:clear') && reforged.profile.discovery.found.includes('ocean-signal') && reforged.profile.operations.archive.length > 0, 'prestige retains claims, secrets and build history');
assert(reforged.profile.operations.expedition.perks.length === 0 && !canReforge(reforged.profile), 'prestige resets expedition benefits and cannot repeat without another completion');
assert(expedition.operations.renown === 0 && expedition.coins === 100, 'Reforge does not mutate the source save');

const migrated = normalizeProfile({ coins: 321, bestLevel: 2, upgrades: { damage: 8, startTroops: 10 }, unlockedWeapons: ['pistol', 'laser'], records: { 'level01:standard': { stars: 3, time: 80, score: 1000 } } });
assert(migrated.coins === 321 && migrated.diamonds === 1 && migrated.armoryTier === 2 && migrated.rewardClaims.includes('level01:mastery'), 'legacy migration retains rewards and grandfathered research');
assert(migrated.operations.doctrine === 'balanced' && migrated.discovery.found.length === 0, 'old saves receive independent defaults for new layers');
const restored = importProfile(serializeProfile(reforged.profile));
assert(restored.coins === reforged.profile.coins && restored.operations.renown === 1 && restored.discovery.found.includes('ocean-signal') && restored.operations.settledRuns.includes('exp-3'), 'backup roundtrip preserves prestige, discoveries and idempotency ledger');
assert(settleOperations(restored, run('exp-3', { kind: 'expedition' })).coins === 0, 'reloaded settlement remains idempotent');
const summary = { won: true, levelId: 'op-lifeline', index: 4, difficulty: 'standard' as const, stars: 3, salvage: 20, coinMult: 1 };
const firstOperation = operationReward(fresh, { ...summary, kind: 'trial', operationId: 'lifeline' });
assert(firstOperation.coins === 68 && firstOperation.diamonds === 1 && firstOperation.claims[0] === 'operation:lifeline:clear', 'authored operations offer normal coins and exactly one first completion diamond');
const afterOperation = defaultProfile(); afterOperation.rewardClaims.push(...firstOperation.claims); afterOperation.wins = 2;
const repeatOperation = operationReward(afterOperation, { ...summary, kind: 'trial', operationId: 'lifeline', levelId: 'op-lifeline-rank99-seed123' });
assert(repeatOperation.coins === 8 && repeatOperation.diamonds === 0 && repeatOperation.claims.length === 0, 'changing an operation seed or rank cannot mint repeat claims');
assert(operationReward(fresh, { ...summary, kind: 'trial', operationId: 'council', levelId: 'op-council' }).diamonds === 1, 'the authored Council mission has one stable first-completion reward');
assert(operationReward(afterOperation, { ...summary, kind: 'trial', operationId: 'lifeline', won: false }).coins === 8, 'trial failure salvage is bounded without completion bonuses');
assert(operationReward(fresh, { ...summary, kind: 'trial', operationId: 'invented-id' }).coins === 0, 'unknown short trial IDs cannot mint new first-clear rewards');
const expeditionReward = operationReward(afterOperation, { ...summary, kind: 'expedition', levelId: 'expedition-999-new-seed' });
assert(expeditionReward.diamonds === 1 && expeditionReward.claims.length === 0, 'expedition routes use only the existing full-battle three-win diamond reward');
assert(operationReward(fresh, { ...summary, kind: 'expedition', levelId: 'expedition-1000-new-seed' }).diamonds === 0, 'new expedition depth IDs cannot create first-clear or mastery diamonds');
for (const operationId of ['range', 'shared']) assert(operationReward(afterOperation, { ...summary, kind: 'trial', operationId }).coins === 0 && operationReward(afterOperation, { ...summary, kind: 'trial', operationId }).diamonds === 0, 'practice and shared code missions are reward-free');
assert(operationReward(restored, { ...summary, id: 'exp-3', kind: 'campaign' }).coins === 0, 'ordinary payout also rejects a settled run ID after reload');
const echo = settleOperations(fresh, run('echo-reward', { kind: 'trial', operationId: 'echo', discoveries: ['echo-defeated'] }));
assert(echo.profile.ownedCosmetics.includes('aurora') && !fresh.ownedCosmetics.includes('aurora'), 'a successful completed Echo grants the discovery-only Aurora cosmetic without mutating the source');
assert(!settleOperations(fresh, run('echo-failed', { won: false, kind: 'trial', operationId: 'echo', discoveries: ['echo-defeated'] })).profile.ownedCosmetics.includes('aurora'), 'a failed Echo does not grant its victory cosmetic');
const malformedEquipment = normalizeProfile({ upgrades: {}, unlockedWeapons: ['pistol', 'missing-weapon'], loadout: 'missing-weapon', ownedCosmetics: ['blue', 'missing-palette'], cosmetic: 'missing-palette' });
assert(malformedEquipment.loadout === 'pistol' && malformedEquipment.cosmetic === 'blue' && !malformedEquipment.unlockedWeapons.includes('missing-weapon') && !malformedEquipment.ownedCosmetics.includes('missing-palette'), 'unknown imported inventory cannot crash weapon or cosmetic renderers');
const malformed = normalizeProfile({ coins: 'nope', bestLevel: -20, upgrades: { damage: -3 }, unlockedWeapons: 42, rewardClaims: [null, false, 'valid'], operations: { doctrine: 'invalid', threat: 99, expedition: { active: true, step: 900 } }, records: { invalid: null } });
assert(malformed.coins === 0 && malformed.bestLevel === 0 && malformed.upgrades.damage === 0 && malformed.unlockedWeapons.includes('pistol') && malformed.operations.threat === 3 && !malformed.operations.expedition.active, 'malformed imported data is normalized without crashing');
let rejected = false; try { importProfile('{"hello":"world"}'); } catch { rejected = true; }
assert(rejected, 'unrelated JSON backups are rejected instead of erasing a good profile');
assert(importProfile(JSON.stringify({ format: 'total-battle-save', version: 2, profile: defaultProfile() })).coins === 0 && JSON.parse(serializeProfile(defaultProfile())).format === 'bridgehead-save', 'backups exported under the earlier name still import; new ones use the new name');
console.log('Progression: contracts, mastery, crews, expeditions, prestige, migrations, backups and reward scarcity passed.');
