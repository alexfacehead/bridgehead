import { Activity, campaignWithDiscoveries, createDiscoveryState, discoveryJournal, normalizeDiscoveryState, recordActivityResult, recordDiscovery } from '../src/game/discovery';
import { LEVELS } from '../src/levels';
import { OPERATIONS, echoBossLevel, encodeMissionCode, expeditionLevel, firingRangeLevel, levelFromMissionCode, operationLevel, parseMissionCode } from '../src/levels/operations';
import { World } from '../src/game/world';
import type { Input } from '../src/engine/input';
import type { Level } from '../src/levels/types';

function assert(value: unknown, label: string): asserts value { if (!value) throw new Error(label); }
const state = createDiscoveryState();
assert(campaignWithDiscoveries(LEVELS[0], state) === LEVELS[0], 'fresh first mission is unchanged');
const original = JSON.stringify(LEVELS);
const coast = campaignWithDiscoveries(LEVELS[0], state, true);
assert(coast.events.some(event => event.type === 'signal' && event.id === 'ocean-signal'), 'first replay offers guaranteed ocean clue');
assert(!campaignWithDiscoveries(LEVELS[1], state, true).events.some(event => event.type === 'signal'), 'canyon clue needs the ocean discovery');
assert(recordDiscovery(state, 'ocean-signal') && !recordDiscovery(state, 'ocean-signal'), 'discoveries record and pay only once');
assert(!recordDiscovery(state, 'unrecognized-id'), 'unknown events cannot flood the journal');
assert(campaignWithDiscoveries(LEVELS[1], state).events.some(event => event.type === 'signal'), 'ocean discovery opens canyon clue');
assert(!campaignWithDiscoveries(LEVELS[2], state).events.some(event => event.type === 'signal'), 'void clue waits for relay knowledge');
recordDiscovery(state, 'canyon-signal'); recordDiscovery(state, 'relay-complete');
assert(campaignWithDiscoveries(LEVELS[2], state).events.some(event => event.type === 'signal' && event.requiresOverdrive), 'void clue reuses Overdrive');
assert(JSON.stringify(LEVELS) === original, 'adding replay clues never mutates campaign data');
assert(discoveryJournal(state).filter(entry => entry.status === 'rumor').length === 1, 'journal exposes one next loose end');
assert(discoveryJournal(state, 2).some(entry => entry.hint.includes('Overdrive')), 'explicit hints explain the required known mechanic');
recordDiscovery(state, 'rescue-surveyor'); recordDiscovery(state, 'escort-convoy');
assert(discoveryJournal(state).slice(-1)[0].status === 'rumor', 'side discoveries cannot hide the next chain hint in a compact journal');
const repaired = normalizeDiscoveryState({ found: ['ocean-signal', 'ocean-signal', 'bad'], relayBest: Infinity, hintLevel: 100, activityBest: { relay: 75, salvage: -5, convoy: NaN } });
assert(repaired.found.length === 1 && repaired.relayBest === 75 && repaired.hintLevel === 2 && repaired.activityBest.salvage === 0, 'malformed saves normalize safely');

const pointer = { pointerActive: true, pointerType: 'mouse', pointerDown: false, pointerX: 270, pointerY: 500 };
const relay = new Activity('relay');
for (let frame = 0; frame < 300 && relay.completed < 1; frame++) { pointer.pointerX = 140; relay.update(1 / 60, pointer); }
assert(relay.completed === 1, 'relay uses steering and auto-fire');
const priorCharge = relay.targets[0].charge;
for (let frame = 0; frame < 30; frame++) { pointer.pointerX = 270; relay.update(1 / 60, pointer); }
assert(relay.completed === 1 && relay.targets[0].charge === priorCharge, 'wrong target never clears completed relay progress');
while (relay.status === 'playing') { pointer.pointerX = relay.targets[relay.sequence[relay.step]]?.x ?? 270; relay.update(1 / 60, pointer); }
assert(relay.result?.success && relay.result.score === 100, 'three lights complete a relay');
const discovery = createDiscoveryState();
assert(recordActivityResult(discovery, relay.result) && !recordActivityResult(discovery, relay.result), 'activity discovery cannot be claimed repeatedly');
assert(discovery.relayBest === 100 && discovery.activityBest.relay === 100, 'relay best is recorded in the canonical state');
relay.reset(); assert(relay.status === 'playing' && relay.completed === 0 && relay.energy === 100, 'free replay resets activity only');
const touch = new Activity('salvage');
touch.update(1 / 60, { pointerActive: true, pointerType: 'touch', pointerDown: true, pointerX: 100 });
assert(touch.playerX === 270, 'activity touch start never teleports');
touch.update(1 / 60, { pointerActive: true, pointerType: 'touch', pointerDown: true, pointerX: 140 });
assert(touch.playerX === 310, 'activity drag follows finger delta');
touch.update(1 / 60, { pointerActive: false, right: true, pointerX: 140 });
assert(touch.playerX > 310, 'keyboard takes activity control from a parked pointer');
const laneBefore = touch.playerX;
touch.update(1 / 60, { pointerActive: true, pointerType: 'mouse', pointerDown: true, pointerX: 450, pointerY: 920 });
assert(touch.playerX === laneBefore, 'ability UI never steers the practice squad');
assert(touch.activateOverdrive() && !touch.activateOverdrive(), 'activity Overdrive respects its charge');

for (const kind of ['salvage', 'convoy'] as const) {
  const activity = new Activity(kind);
  while (activity.status === 'playing') {
    const target = activity.objects.filter(object => object.kind === 'crate' || object.kind === 'enemy').sort((a, b) => b.y - a.y)[0];
    pointer.pointerX = target?.x ?? 270;
    if (kind === 'salvage' && activity.objects.some(object => object.kind === 'mine' && object.y > 700 && Math.abs(object.x - pointer.pointerX) < 70)) pointer.pointerX = pointer.pointerX < 270 ? 430 : 110;
    activity.update(1 / 60, pointer);
  }
  assert(activity.result?.success && activity.result.score >= 90, `${kind} is passable with the existing movement vocabulary`);
  assert(activity.time >= 8 && activity.time < 20, `${kind} respects the short activity budget`);
}
const missed = new Activity('relay'); while (missed.status === 'playing') missed.update(1 / 60, { pointerActive: true, pointerType: 'mouse', pointerX: 468 });
assert(missed.result?.success === false && missed.result.discoveryId === null, 'missed activity has a free-replay result, no false discovery');

for (const operationId of ['lifeline', 'convoy', 'breach', 'survey', 'supply', 'siege', 'recon'] as const) {
  const encoded = encodeMissionCode({ operationId, rank: 2, seed: 123456 });
  const decoded = parseMissionCode(encoded);
  assert(decoded?.operationId === operationId && decoded.rank === 2 && decoded.seed === 123456, 'mission code roundtrip retains content seed and rank');
  assert(levelFromMissionCode(encoded)?.rngSeed === 123456, 'shared mission code recreates the exact seed');
  assert(parseMissionCode(encoded.slice(0, -1) + (encoded.endsWith('0') ? '1' : '0')) === null, 'mistyped mission code is rejected');
}
assert(parseMissionCode('not a mission') === null, 'invalid mission codes cannot launch');
assert(JSON.stringify(expeditionLevel(2, 'supply', 99)) === JSON.stringify(expeditionLevel(2, 'salvage', 99)), 'legacy route alias reproduces the canonical route');
assert(expeditionLevel(2, 'siege', 99).id === expeditionLevel(2, 'siege', 100).id, 'changing seed cannot create another reward identity');
assert(expeditionLevel(2, 'recon', 99, 2).operation?.rank === 3, 'expedition rank and depth combine predictably');
const rankedMission = expeditionLevel(3, 'siege', 99117, 4);
const rankedCode = encodeMissionCode({ operationId: 'siege', rank: 4, depth: 3, seed: 99117 });
assert(JSON.stringify(levelFromMissionCode(rankedCode)) === JSON.stringify(rankedMission), 'shared ranked expedition preserves biome, pressure, exact events and reward identity');

function simulateMission(level: Level, difficulty: 'standard' | 'veteran' = 'standard', fps = 60, active = true): World {
  const world = new World(level); world.difficulty = difficulty; world.start();
  const input = { ...pointer, consume: () => false } as unknown as Input;
  for (let frame = 0; frame < fps * 130 && world.status !== 'won' && world.status !== 'lost'; frame++) {
    if (world.status === 'weaponChoice') world.applyWeaponChoice(true);
    if (world.status === 'fieldChoice') world.applyFieldChoice(0);
    let x = 270;
    const gate = world.gates.filter(g => !g.consumed && g.y > 60 && g.y < 810).sort((a, b) => b.y - a.y)[0];
    const pickup = world.pickups.find(p => p.alive);
    const barrel = world.barrels.find(b => b.alive && b.y > 80);
    const enemy = world.mobs.filter(mob => mob.alive && mob.y > 80).sort((a, b) => b.y - a.y)[0];
    const signal = world.signals.find(s => !s.completed && s.y > 70 && s.y < 730);
    const cage = world.objectives.find(o => o.kind === 'rescue' && !o.completed && !o.failed && o.y > 70);
    const barrier = level.objective?.kind === 'hazards' ? world.hazards.filter(h => h.alive && h.y > 80 && h.y < 750).sort((a, b) => b.y - a.y)[0] : undefined;
    if (enemy) x = enemy.x;
    if (world.miniBosses.length) x = world.miniBosses[0].x;
    if (barrel) x = barrel.x;
    if (pickup) x = pickup.x;
    if (gate) x = gate.x;
    if (barrier) x = barrier.x;
    if (cage) x = cage.x;
    if (signal) x = signal.x;
    if (world.boss && world.boss.state !== 'dead') x = world.boss.x;
    for (const boss of [world.boss, ...world.miniBosses]) if (boss && (boss.windupTimer > 0 || boss.lunging)) x = boss.aimX < 270 ? 430 : 110;
    for (const shot of world.enemyShots) if (shot.y > 600 && Math.abs(shot.x - x) < 65) x = shot.x < 270 ? 430 : 110;
    const hazard = world.hazards.find(h => h.alive && h.y > 680 && Math.abs(h.x - x) < h.width / 2 + 50);
    if (hazard) x = hazard.x < 270 ? 410 : 130;
    if (active && world.energy >= 100 && (signal?.requiresOverdrive || world.enemyShots.some(shot => shot.y > 500) || world.boss?.state === 'fighting' || world.miniBosses.length > 0)) world.activateOverdrive();
    input.pointerX = active ? x : 270; world.update(1 / fps, input); world.audioEvents.length = 0;
  }
  return world;
}
for (const difficulty of ['standard', 'veteran'] as const) {
  for (const level of [...OPERATIONS.map(operation => operationLevel(operation.id)), echoBossLevel(), ...(['supply', 'siege', 'recon'] as const).map(route => expeditionLevel(1, route, 12345))]) {
    const world = simulateMission(level, difficulty);
    console.log(`${difficulty} / ${level.name}: ${world.status}, ${world.time.toFixed(1)}s, objective ${world.objectiveProgress.current}/${world.objectiveProgress.target}, casualties ${world.damageTaken}`);
    assert(world.status === 'won', `${difficulty} ${level.name} must be winnable with no research purchases`);
  }
}
const range = simulateMission(firingRangeLevel());
assert(range.status === 'won' && range.damageTaken === 0 && range.level.operation?.rewards === false, 'firing range is safe and never offers run rewards');
assert(simulateMission(operationLevel('survey'), 'standard', 30).status === 'won', 'recon mission is passable at 30 FPS');
for (const operation of OPERATIONS) {
  const idle = simulateMission(operationLevel(operation.id), 'standard', 60, false);
  console.log(`Idle / ${operation.name}: ${idle.status}, objective ${idle.objectiveProgress.current}/${idle.objectiveProgress.target}, remaining ally hp ${idle.objectives.map(objective => objective.hp).join(',')}`);
  assert(idle.status !== 'won', `${operation.name} requires deliberate positioning rather than idle fire`);
}
for (const [index, id] of [[0, 'ocean-signal'], [1, 'canyon-signal'], [2, 'void-signal']] as const) {
  const chainState = createDiscoveryState();
  if (index > 0) recordDiscovery(chainState, 'ocean-signal');
  if (index > 1) { recordDiscovery(chainState, 'canyon-signal'); recordDiscovery(chainState, 'relay-complete'); }
  const replay = simulateMission(campaignWithDiscoveries(LEVELS[index], chainState, true));
  assert(replay.discoveryEvents.includes(id), `${id} can actually be discovered in a live campaign replay`);
}
console.log('Discovery persistence, clue gates, all activities, mission codes and authored operations passed.');
