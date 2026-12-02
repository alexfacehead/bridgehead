import { World } from '../src/game/world';
import { LEVELS } from '../src/levels';
import { councilSiegeLevel } from '../src/levels/council';
import type { LevelEvent } from '../src/levels/types';
import { baseMods } from '../src/meta/profile';
import { FIELD_UPGRADES, FIELD_SYNERGIES, type DoctrineId } from '../src/game/upgrades';
import { Bullet, Boss, Mob, Gate, SignalTarget, FieldObjective, EnemyShot } from '../src/game/entities';
import { WEAPONS } from '../src/game/weapons';
import type { Input } from '../src/engine/input';

function assert(condition: boolean, label: string): void { if (!condition) throw new Error(label); }
function close(actual: number, expected: number, label: string): void { assert(Math.abs(actual - expected) < 0.00001, label); }
const input = { left: false, right: false, pointerActive: true, pointerDown: false, pointerType: 'mouse', pointerX: 270, pointerY: 500 } as Input;
function create(doctrine: DoctrineId = 'balanced'): World {
  const world = new World(LEVELS[0]); world.runMods = { ...baseMods(), doctrine }; world.start(); return world;
}
function pick(world: World, id: string): void {
  world.status = 'fieldChoice'; world.fieldChoices = [FIELD_UPGRADES.find(upgrade => upgrade.id === id)!]; world.applyFieldChoice(0);
}
function systems(world: World) {
  return world as unknown as {
    spawnEvent(event: LevelEvent): void;
    openFieldChoice(): void;
    updateSpecialist(dt: number): void;
    updateStatuses(dt: number): void;
    updateObjectives(dt: number): void;
    updateEnemyShots(dt: number): void;
    handleInput(dt: number, input: Input): void;
    fireFrom(x: number, y: number, weapon: typeof WEAPONS[string], damage: number): void;
    hitPrimary(target: Mob | Boss, bullet: Bullet): void;
    collideBullets(): void;
    collideCluster(): void;
  };
}
function round(damage = 10): Bullet { const bullet = new Bullet(); bullet.damage = damage; return bullet; }

// Keep the opening draft and default modifiers stable while making permanent
// training valuable: purchased power must not create additional boss health.
const fresh = create(); systems(fresh).openFieldChoice();
const originals = FIELD_UPGRADES.filter(upgrade => !upgrade.family), start = LEVELS[0].rngSeed % 8;
assert(fresh.fieldChoices.map(upgrade => upgrade.id).join(',') === [0, 2, 4].map(offset => originals[(start + offset) % 8].id).join(','), 'opening chapter retains its original seeded draft');
const ordinary = create(); ordinary.addTroops(19);
const trained = create(); trained.runMods = { ...baseMods(), damageMult: 3, fireRateMult: 2, bonusStartTroops: 5, startWeapon: 'rocket' }; trained.start(); trained.addTroops(19);
const bossEvent: LevelEvent = { type: 'boss', atDistance: 0, x: 270, hp: 400, contact: 2, smash: { power: 2, interval: 3, windup: 1 }, name: 'Reference Boss' };
systems(ordinary).spawnEvent(bossEvent); systems(trained).spawnEvent(bossEvent);
const expectedBossHp = Math.max(400, Math.min(ordinary.cluster.count * LEVELS[0].baseline.fireRate * LEVELS[0].baseline.bulletDamage * 12, 1200));
close(ordinary.boss!.maxHp, expectedBossHp, 'fresh boss scales with the authored baseline');
close(trained.boss!.maxHp, ordinary.boss!.maxHp, 'purchased damage, rate, troops and starting weapon do not raise reference boss HP');
assert(trained.baseline.bulletDamage > ordinary.baseline.bulletDamage && trained.baseline.fireRate > ordinary.baseline.fireRate, 'purchased combat power still applies');

for (const doctrine of ['runner', 'bastion', 'engineer'] as const) {
  const world = create(doctrine); world.addTroops(20); systems(world).updateSpecialist(0.1);
  assert(world.specialist !== 'none' && world.cluster.troops.filter(troop => troop.specialist !== 'none').length === 1, doctrine + ' promotes exactly one specialist');
  systems(world).openFieldChoice(); const first = world.fieldChoices[0];
  assert(first.role === 'catalyst', doctrine + ' first draft offers an immediately useful catalyst');
  world.applyFieldChoice(0); systems(world).openFieldChoice();
  const partnerIndex = world.fieldChoices.findIndex(upgrade => upgrade.id === first.partner);
  assert(partnerIndex >= 0, doctrine + ' second draft offers its complementary payoff');
  assert(new Set(world.fieldChoices.map(upgrade => upgrade.id)).size === 3, 'field draft contains three distinct choices');
  world.applyFieldChoice(partnerIndex);
  assert(world.activeSynergy !== null && world.buildStatus.synergies.length === 1, doctrine + ' pair creates a named evolution');
  world.removeTroops(world.cluster.count - 10); systems(world).updateSpecialist(0.1);
  assert(world.specialist === 'none', 'specialist requires its supporting squad');
}

const runner = create('runner'); runner.addTroops(9);
systems(runner).handleInput(0.2, { ...input, pointerX: 430 } as Input);
assert(runner.movementStyle === 'moving', 'deliberate lateral travel activates Runner movement style');
runner.activateOverdrive(); assert(runner.overdriveProtected, 'Runner begins Overdrive protected');
pick(runner, 'overdrive'); assert(runner.overdriveProtected, 'extending future Overdrives does not remove current Runner protection');
runner.overdriveTimer = 1; runner.removeTroops(2, 'Late Overdrive test');
assert(runner.damageTaken === 2 && !runner.overdriveProtected, 'Runner trades later protection for offense');
const bastion = create('bastion');
systems(bastion).handleInput(0.6, input);
assert(bastion.movementStyle === 'braced' && bastion.baseline.fireRate < LEVELS[0].baseline.fireRate && bastion.overdriveDuration === 5, 'Bastion trades rate for braced fire and longer protection');
bastion.addTroops(20); systems(bastion).updateSpecialist(14);
assert(bastion.shield, 'Warden periodically provides one consumable shield');

const engineer = create('engineer');
const charge = new Gate(270, 100, 0, 'charge', 100, 2, 20, 0); charge.y = 400;
const chargedRound = round(5); Object.assign(chargedRound, { x: 270, px: 270, y: 390, py: 420, alive: true });
engineer.gates = [charge]; engineer.bullets = [chargedRound]; systems(engineer).collideBullets();
close(charge.accum, 6.5, 'Engineer charges targets 30% faster');
const recruit = new Gate(270, 100, 0, 'bump', 0, 1, 0, 5); recruit.y = engineer.cluster.y;
engineer.gates = [recruit]; systems(engineer).collideCluster();
assert(engineer.cluster.count === LEVELS[0].startTroops + 4, 'Engineer pays a real recruitment tradeoff');
engineer.cluster.weaponId = 'rocket'; engineer.activateOverdrive();
systems(engineer).fireFrom(270, 700, WEAPONS.rocket, 10);
assert(engineer.bullets.at(-1)!.explodeRadius === WEAPONS.rocket.explodeRadius! + 20, 'Engineer Overdrive improves explosive coverage');

// Each elemental pair has a visible payoff. Secondary damage bypasses the
// primary-hit pipeline, preventing proc loops and status amplification.
const glacier = create(); pick(glacier, 'brittle'); pick(glacier, 'shatter');
const chilled = new Mob(270, 300, 0, 200, 20, 1), neighbor = new Mob(300, 300, 0, 200, 20, 1);
glacier.mobs = [chilled, neighbor]; const ice = round(); ice.slowMs = 700; ice.slowFactor = 0.65;
for (let hit = 0; hit < 3; hit++) systems(glacier).hitPrimary(chilled, ice);
assert(chilled.brittleTimer > 0, 'three chill hits expose brittle armor');
systems(glacier).hitPrimary(chilled, ice);
close(chilled.hp, 156.5, 'next primary hit consumes brittle for +35% damage');
close(neighbor.hp, 192, 'brittle hit releases bounded shatter damage');
assert(neighbor.primaryHits === 0 && neighbor.chillStacks === 0, 'shards cannot produce more shards or chill stacks');

const tracer = create(); pick(tracer, 'tracer'); pick(tracer, 'echo');
const marked = new Mob(270, 300, 0, 300, 20, 1), relay = new Mob(300, 300, 0, 300, 20, 1);
tracer.mobs = [marked, relay]; const tracerRound = round();
for (let hit = 0; hit < 8; hit++) systems(tracer).hitPrimary(marked, tracerRound);
assert(marked.markedTimer > 0, 'eighth primary hit marks the target');
systems(tracer).hitPrimary(marked, tracerRound);
close(marked.hp, 208.8, 'marked target receives +12% direct damage');
close(relay.hp, 295.5, 'marked hit relays 45% damage');
assert(relay.primaryHits === 0 && relay.markedTimer === 0, 'echo does not recursively mark its destination');
const lone = new Mob(270, 300, 0, 300, 20, 1); lone.markedTimer = 3; tracer.mobs = [lone];
systems(tracer).hitPrimary(lone, tracerRound);
close(lone.hp, 286.3, 'Echo retains a smaller payoff against a lone boss or enemy');

const siege = create(); pick(siege, 'incendiary'); pick(siege, 'harvest');
const burning = new Mob(270, 300, 0, 100, 20, 1); siege.mobs = [burning];
const strongBurn = round(10); strongBurn.burnDuration = 1.8; strongBurn.burnDamage = 2.5;
const weakBurn = round(1); weakBurn.burnDuration = 1.8; weakBurn.burnDamage = 0.1;
systems(siege).hitPrimary(burning, strongBurn); systems(siege).hitPrimary(burning, weakBurn);
systems(siege).updateStatuses(0.5);
close(burning.hp, 87.75, 'burn uses strongest value without stacking');
assert(burning.primaryHits === 2, 'burn ticks never act as primary hits');
siege.start(); pick(siege, 'harvest'); siege.energy = 0;
for (let kill = 0; kill < 5; kill++) {
  const enemy = new Mob(270, 300, 0, 1, 20, 1); enemy.burnTimer = 1;
  systems(siege).hitPrimary(enemy, round(2));
}
close(siege.energy, 19, 'Heat Harvest is capped at four +3 energy payouts per second');

for (const synergy of FIELD_SYNERGIES) {
  const world = create(); for (const id of synergy.upgrades) pick(world, id);
  assert(world.activeSynergy === synergy.name, synergy.name + ' is recorded');
  const target = new Mob(270, 300, 0, 100, 20, 1); world.mobs = [target]; world.activateOverdrive();
  assert(synergy.id === 'glacier-battery' ? target.brittleTimer > 0 : synergy.id === 'tracer-runner' ? target.markedTimer > 0 : target.burnTimer > 0,
    synergy.name + ' has an automatic Overdrive evolution');
}

for (const aspect of ['needle', 'scatter', 'capacitor']) {
  const world = create(); world.runMods = { ...baseMods(), aspect }; world.start();
  systems(world).fireFrom(270, 700, WEAPONS.pistol, world.baseline.bulletDamage);
  if (aspect === 'needle') assert(world.bullets[0].pierce === 1 && world.baseline.fireRate < LEVELS[0].baseline.fireRate, 'Needle trades fire rate for penetration');
  if (aspect === 'scatter') { assert(world.bullets.length === 2, 'Scatter widens a single-shot weapon into a volley'); close(world.bullets.reduce((sum, bullet) => sum + bullet.damage, 0), 0.9, 'Scatter trades total damage for coverage'); }
  if (aspect === 'capacitor') assert(world.chargeRate === 6.25 && world.baseline.bulletDamage === 0.88, 'Capacitor trades damage for recharge');
}
const threat = create(); threat.runMods = { ...baseMods(), threat: 2 }; threat.start(); systems(threat).spawnEvent(bossEvent);
assert(threat.boss!.maxHp > 0 && threat.boss!.smashInterval < 3 && threat.boss!.smashWindup === 1, 'Threat changes pressure while preserving authored attack warnings');

// Signals and objectives use the same swept shot path as combat surfaces.
const signalWorld = create();
const signal = new SignalTarget('test-signal', 270, 100, 0, 2, true, 'Test signal'); signal.y = 400; signalWorld.signals = [signal];
function shootSignal(): void { const bullet = round(3); Object.assign(bullet, { x: 270, px: 270, y: 390, py: 420, alive: true }); signalWorld.bullets = [bullet]; systems(signalWorld).collideBullets(); }
shootSignal(); assert(!signal.completed, 'unpowered shot cannot fill an Overdrive signal');
signalWorld.activateOverdrive(); shootSignal(); shootSignal();
assert(signal.completed && signalWorld.discoveryEvents.length === 1 && signalWorld.stats.signalsCompleted === 1, 'powered signal emits exactly one discovery');
const rescueWorld = create(); const cage = new FieldObjective('test-rescue', 'rescue', 270, 100, 2, 0, 'Test cage'); cage.y = 400; rescueWorld.objectives = [cage];
systems(rescueWorld).updateObjectives(20); assert(!cage.failed, 'zero duration rescue remains available');
const rescueRound = round(3); Object.assign(rescueRound, { x: 270, px: 270, y: 620, py: 660, alive: true }); rescueWorld.bullets = [rescueRound]; systems(rescueWorld).collideBullets();
assert(cage.completed && rescueWorld.stats.objectivesCompleted === 1 && rescueWorld.discoveryEvents[0] === 'test-rescue', 'shooting a rescue cage frees crew and records completion');
const escortWorld = create(); const escort = new FieldObjective('test-escort', 'escort', 270, 80, 3, 10, 'Test convoy'); escort.y = 630; escortWorld.objectives = [escort];
const ambusher = new Mob(270, 630, 0, 20, 20, 4); escortWorld.mobs = [ambusher]; systems(escortWorld).updateObjectives(0.1);
assert(escort.failed && escortWorld.stats.objectivesFailed === 1, 'enemies reaching the convoy can fail its objective');
const incomplete = new World({ ...LEVELS[0], events: [], length: 10, winCondition: 'reachDistance', objective: { kind: 'signals', target: 1 } }); incomplete.start(); incomplete.update(0.2, input);
assert(incomplete.status === 'lost' && !incomplete.objectiveProgress.complete, 'reaching extraction cannot bypass an unmet mission objective');

const causeWorld = create(); causeWorld.addTroops(9); causeWorld.removeTroops(3, 'Mine blast'); causeWorld.removeTroops(9, 'Ignored during grace');
assert(causeWorld.lastDamageCause === 'Mine blast' && causeWorld.casualtiesByCause['Mine blast'] === 3, 'loss review retains the actual cause and casualty tally');
causeWorld.start(); causeWorld.addTroops(9); causeWorld.activateOverdrive(); causeWorld.removeTroops(3, 'Shielded projectile');
assert(causeWorld.lastDamageCause === 'No casualties' && Object.keys(causeWorld.casualtiesByCause).length === 0, 'shield blocks and restarts do not create false damage causes');
causeWorld.overdriveTimer = 0; causeWorld.hurtTimer = 0;
causeWorld.enemyShots = [new EnemyShot(270, 815, 0, 100, 'bolt', 2, 6, 14, false, '#fff', 'Gunner volley')]; systems(causeWorld).updateEnemyShots(1 / 60);
assert(causeWorld.lastDamageCause === 'Gunner volley' && causeWorld.stats.damageTaken === 2, 'projectiles preserve their actionable source');

// A promotion earned through progression must remain mechanically fair even
// when tested with no purchased training. This controller follows rewards and
// reads committed attack lanes, using the same actions available to a player.
function councilTrial(difficulty: 'standard' | 'veteran'): World {
  const world = new World(councilSiegeLevel(1));
  world.runMods = baseMods(); world.difficulty = difficulty; world.start();
  const controls = { ...input } as Input;
  for (let frame = 0; frame < 60 * 100 && world.status !== 'won' && world.status !== 'lost'; frame++) {
    if (world.status === 'weaponChoice') world.applyWeaponChoice(true);
    if (world.status === 'fieldChoice') world.applyFieldChoice(0);
    if (world.energy >= 100 && (world.enemyShots.some(shot => shot.y > 500) || world.boss?.state === 'fighting')) world.activateOverdrive();
    const gate = world.gates.filter(target => !target.consumed && target.y > 80 && target.y < 825).sort((a, b) => b.y - a.y)[0];
    const pickup = world.pickups.find(target => target.alive);
    const barrel = world.barrels.find(target => target.alive && target.y > 100);
    let x = gate?.x ?? pickup?.x ?? barrel?.x ?? (world.boss?.state !== 'dead' ? world.boss?.x : undefined) ?? world.miniBosses.find(target => target.state !== 'dead')?.x ?? 270;
    for (const boss of [world.boss, ...world.miniBosses]) {
      if (boss && (boss.windupTimer > 0 || boss.lunging)) x = boss.aimX < 270 ? 435 : 105;
    }
    for (const shot of world.enemyShots) if (shot.y > 600 && Math.abs(shot.x - x) < 75) x = shot.x < 270 ? 435 : 105;
    controls.pointerX = x; world.update(1 / 60, controls); world.audioEvents.length = 0;
  }
  return world;
}
for (const difficulty of ['standard', 'veteran'] as const) {
  const council = councilTrial(difficulty);
  assert(council.status === 'won' && council.stats.bossKills === 4, difficulty + ' Council trial allows defeating all three officers and the Council without research');
  assert(council.takenUpgrades.length === 2 && council.activeSynergy !== null, 'Council supplies the two-step build arc before promotion');
}

console.log('Combat expansion: doctrine tradeoffs, complementary drafts, bounded reactions, aspects, boss scaling, objectives and loss causes passed.');
