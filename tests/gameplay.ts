import { World } from '../src/game/world';
import { LEVELS } from '../src/levels';
import { generateLevel } from '../src/levels/generate';
import { Gate, Bullet, Mob } from '../src/game/entities';
import { Input } from '../src/engine/input';
import { simulateRun } from './bot';

function assert(value: boolean, label: string): void { if (!value) throw new Error(label); }
const input = { left: false, right: false, pointerActive: true, pointerDown: false, pointerType: 'mouse', pointerX: 270 } as Input;

// The skilled player must steer, choose rewards, respond to warnings and use
// the ability. Idle runs below verify that surviving requires those decisions.
// The scripted player lives in src/game/autopilot.ts and is shared with the
// balance report (npm run balance).
function simulate(level: typeof LEVELS[number], difficulty: 'standard' | 'veteran' = 'standard', fps = 60, active = true): World {
  return simulateRun(level, { difficulty, fps, active });
}
for (const difficulty of ['standard', 'veteran'] as const) {
  for (const level of [...LEVELS, generateLevel(5)]) {
    const w = simulate(level, difficulty);
    console.log(`${difficulty} / ${level.name}: ${w.status}, ${w.time.toFixed(1)}s, squad ${w.cluster.count}, casualties ${w.damageTaken}, kills ${w.kills}, salvage ${w.coinsEarned}`);
    assert(w.status === 'won', `${difficulty} ${level.name} must be winnable without shop upgrades`);
  }
}
const slower = simulate(LEVELS[0], 'standard', 30);
assert(slower.status === 'won', 'campaign is playable at 30 FPS');
const replayA = simulate(LEVELS[0]), replayB = simulate(LEVELS[0]);
assert(replayA.score === replayB.score && replayA.cluster.count === replayB.cluster.count, 'seeded simulation is repeatable');
const idle = simulate(LEVELS[0], 'standard', 60, false);
console.log(`Idle player: ${idle.status}, ${idle.damageTaken} casualties. 30 FPS player: ${slower.status}.`);
assert(idle.status === 'lost', 'staying still without abilities should fail');

const w = new World(LEVELS[0]); w.start();
w.removeTroops(1); const afterHit = w.cluster.count; w.removeTroops(50);
assert(w.cluster.count === afterHit, 'damage grace prevents stacked hits');
w.start(); assert(w.hurtTimer === 0 && w.kills === 0, 'restart clears run state');
const a = new Gate(260, 200, 0, 'bump', 0, 1, 0, 5);
const b = new Gate(280, 200, 0, 'bump', 0, 1, 0, 8);
a.choiceId = b.choiceId = 'pair'; a.y = b.y = w.cluster.y;
w.gates.push(a, b);
(w as any).collideCluster();
assert(w.cluster.count === LEVELS[0].startTroops + 5, 'paired gates grant only one reward');
const charge = new Gate(270, 200, 0, 'charge', 10, 2, 20, 0);
charge.accum = 10; assert(charge.projectedGain() === 3, 'breaking a gate guarantees recruits');
const mob = new Mob(270, 400, 0, 100, 20, 1);
const bullet = new Bullet(); Object.assign(bullet, { x: 270, px: 270, y: 400, py: 420, damage: 5, pierce: 3, alive: true });
w.gates = []; w.mobs = [mob]; w.bullets = [bullet];
(w as any).collideBullets(); (w as any).collideBullets();
assert(mob.hp === 95, 'piercing bullet cannot damage the same target every frame');
console.log('Gameplay regression checks passed.');

// Dragging starts from the squad's lane rather than teleporting to the finger.
const touchWorld = new World(LEVELS[0]); touchWorld.start();
const touch = { ...input, pointerType: 'touch', pointerDown: true, pointerX: 100 } as Input;
(touchWorld as any).handleInput(1 / 60, touch);
assert(touchWorld.cluster.centerX === 270, 'touch start must not teleport');
touch.pointerX = 140;
(touchWorld as any).handleInput(1 / 60, touch);
assert(touchWorld.cluster.centerX === 310, 'drag follows the finger delta');
touch.pointerDown = false; touch.pointerX = 400;
(touchWorld as any).handleInput(1 / 60, touch);
assert(touchWorld.cluster.centerX === 310, 'touch release stops movement');

const saved = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) }, configurable: true });
const { App } = await import('../src/state/app');
const controller = new App(null as any);
const edgeSet = new Set<string>();
let queuedClick: {x: number; y: number; type: string} | null = null;
const controls = { ...input, pointerY: 0, consumeClick: () => { const c = queuedClick; queuedClick = null; return c; }, consume: (name: string) => edgeSet.delete(name), clearEdges: () => { edgeSet.clear(); queuedClick = null; } } as unknown as Input;
const click = (): void => { queuedClick = { x: controls.pointerX!, y: controls.pointerY!, type: 'mouse' }; };
(controller as any).startRun(0);
edgeSet.add('pause'); controller.update(1 / 60, controls);
assert((controller as any).world.status === 'paused', 'pause command');
click(); controller.update(1 / 60, controls); controller.update(1 / 60, controls);
assert((controller as any).world.status === 'paused', 'outside tap must not resume on the next frame');
controls.pointerX = 270; controls.pointerY = 520;
click(); controller.update(1 / 60, controls);
assert((controller as any).world.status === 'playing', 'touch resume button');
const choiceWorld = (controller as any).world as World;
choiceWorld.pendingWeaponId = 'smg'; choiceWorld.status = 'weaponChoice';
controls.pointerY = 0; click();
controller.update(1 / 60, controls); controller.update(1 / 60, controls);
assert(choiceWorld.status === 'weaponChoice', 'outside tap must not select a weapon');
controls.pointerX = 400; controls.pointerY = 500; controls.pointerActive = true;
click(); controller.update(1 / 60, controls);
assert(choiceWorld.cluster.weaponId === 'smg', 'touch weapon selection');
console.log('Touch controls and menu regression checks passed.');

const { Hazard, Boss } = await import('../src/game/entities');
const abilityWorld = new World(LEVELS[0]); abilityWorld.start();
assert(abilityWorld.activateOverdrive(), 'fully charged ability activates');
const shieldedCount = abilityWorld.cluster.count;
abilityWorld.removeTroops(20);
assert(abilityWorld.cluster.count === shieldedCount, 'active Overdrive shields the squad');
assert(!abilityWorld.activateOverdrive(), 'ability cannot retrigger during its active window');
abilityWorld.overdriveTimer = 0; abilityWorld.energy = 99;
assert(!abilityWorld.activateOverdrive(), 'partial charge cannot activate');
abilityWorld.start();
assert(abilityWorld.energy === 100 && abilityWorld.overdriveTimer === 0, 'new runs reset the ability');

const { FIELD_UPGRADES } = await import('../src/game/upgrades');
for (const upgrade of FIELD_UPGRADES) {
  const field = new World(LEVELS[0]); field.start(); field.status = 'fieldChoice'; field.fieldChoices = [upgrade];
  const damage = field.baseline.bulletDamage, rate = field.baseline.fireRate, count = field.cluster.count;
  field.applyFieldChoice(0);
  assert(field.status === 'playing' && field.takenUpgrades[0] === upgrade.id, `${upgrade.id} resumes and is recorded`);
  if (upgrade.id === 'damage') assert(field.baseline.bulletDamage === damage * 1.25, 'damage upgrade');
  if (upgrade.id === 'rate') assert(field.baseline.fireRate === rate * 1.2, 'fire rate upgrade');
  if (upgrade.id === 'recruits') assert(field.cluster.count === count + 10, 'reinforcements upgrade');
  if (upgrade.id === 'pierce') assert(field.extraPierce === 1, 'piercing upgrade');
  if (upgrade.id === 'overdrive') assert(field.overdriveDuration === 6, 'power cell upgrade');
  if (upgrade.id === 'charge') assert(field.chargeRate === 6.75, 'recharge upgrade');
  if (upgrade.id === 'shield') assert(field.shield, 'plating upgrade');
  if (upgrade.id === 'slow') assert(field.cryo, 'cryo upgrade');
}
const checkpoint = new World({ ...LEVELS[0], events: [{ type: 'checkpoint', atDistance: 0 }] }); checkpoint.start();
checkpoint.update(1 / 60, input); const frozenTime = checkpoint.time, frozenDistance = checkpoint.traveled;
checkpoint.update(1, input);
assert(checkpoint.status === 'fieldChoice' && checkpoint.time === frozenTime && checkpoint.traveled === frozenDistance, 'field command freezes the battle');

const collisionWorld = new World(LEVELS[0]); collisionWorld.start();
const cover = new Hazard(270, 100, 0, 100, 5, 'barricade'); cover.y = 500;
const frontEnemy = new Mob(270, 580, 0, 20, 16, 1);
const round = new Bullet(); Object.assign(round, { x: 270, px: 270, y: 460, py: 620, damage: 5, alive: true });
collisionWorld.hazards = [cover]; collisionWorld.mobs = [frontEnemy]; collisionWorld.bullets = [round];
(collisionWorld as any).collideBullets();
assert(frontEnemy.hp === 15 && cover.hp === 100, 'first surface blocks shots from hitting cover behind it');
const mine = new Hazard(270, 72, 0, 1, 5, 'mine'); mine.y = 400;
const nearEnemy = new Mob(310, 410, 0, 30, 14, 1);
const mineRound = new Bullet(); Object.assign(mineRound, { x: 270, px: 270, y: 390, py: 430, damage: 2, alive: true });
collisionWorld.hazards = [mine]; collisionWorld.mobs = [nearEnemy]; collisionWorld.bullets = [mineRound];
(collisionWorld as any).collideBullets();
assert(!mine.alive && !nearEnemy.alive && collisionWorld.kills === 1, 'destroyed mines damage nearby enemies and count kills');

const phaseBoss = new Boss({ x: 270, hp: 100, contact: 5, smashPower: 5, smashInterval: 3, smashWindup: 1, name: 'Test' });
phaseBoss.state = 'fighting'; phaseBoss.y = 170; phaseBoss.hp = 49;
collisionWorld.boss = phaseBoss; (collisionWorld as any).updateBoss(0.1);
assert(phaseBoss.enraged && phaseBoss.smashInterval < 3, 'boss enters its second phase');
(collisionWorld as any).updateBoss(2);
assert(collisionWorld.enemyShots.length === 3, 'second phase launches a dodgeable barrage');
collisionWorld.start(); collisionWorld.status = 'won'; collisionWorld.time = 80; collisionWorld.damageTaken = 12;
assert(collisionWorld.stars === 3, 'three-star thresholds');
collisionWorld.damageTaken = 13; assert(collisionWorld.stars === 2, 'casualties affect mastery stars');

const menuWorld = (controller as any).world as World;
menuWorld.status = 'fieldChoice'; menuWorld.fieldChoices = FIELD_UPGRADES.slice(0, 3); menuWorld.fieldSelection = 0;
controls.pointerY = 0; click();
controller.update(1 / 60, controls); controller.update(1 / 60, controls);
assert(menuWorld.status === 'fieldChoice', 'outside upgrade tap does not choose a card');
controls.pointerX = 200; controls.pointerY = 350; click(); controller.update(1 / 60, controls);
assert(menuWorld.takenUpgrades.includes('damage'), 'touch field-upgrade selection');
menuWorld.status = 'won'; menuWorld.time = 80; menuWorld.damageTaken = 0;
(controller as any).endRun('won');
assert(controller.debugProfile.records[menuWorld.level.id + ':standard'].stars === 3, 'mastery records persist');
console.log('Abilities, all eight field upgrades, obstacles, boss phases, mastery and touch cards passed.');
(controller as any).startRun(0);
const balanceBefore = controller.debugProfile.coins;
menuWorld.status = 'won'; menuWorld.time = 80; menuWorld.damageTaken = 0;
menuWorld.difficulty = 'veteran'; menuWorld.coinsEarned = 100;
(controller as any).endRun('won');
assert(controller.debugProfile.coins - balanceBefore === 172, 'Veteran bonus includes capped completion and mastery rewards');
(controller as any).startRun(4);
assert((controller as any).world.mobSpeedScale === 1, 'App uses the same authored difficulty curve tested by the simulations');

// Input arbitration is tested against actual DOM-style events, rather than
// reconstructing the input implementation in a fake controller.
const fakeWindow = new EventTarget(), fakeDocument = new EventTarget(), fakeCanvas = new EventTarget();
Object.assign(fakeCanvas, { setPointerCapture: () => {}, focus: () => {}, style: {} });
Object.assign(fakeDocument, { hidden: false });
Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true });
const realInput = new Input({ canvas: fakeCanvas, screenToVirtual: (x: number, y: number) => ({x, y}) } as any);
function event(target: EventTarget, name: string, properties: object): void {
  const e = new Event(name, { cancelable: true }); Object.assign(e, properties); target.dispatchEvent(e);
}
const pointer = (x: number, y: number) => ({ clientX: x, clientY: y, pointerType: 'mouse', pointerId: 1, isPrimary: true, button: 0 });
event(fakeWindow, 'pointermove', pointer(400, 500));
assert(realInput.pointerActive, 'mouse movement takes control');
event(fakeWindow, 'keydown', { code: 'ArrowLeft', repeat: false });
assert(!realInput.pointerActive, 'keyboard navigation takes control');
event(fakeWindow, 'pointermove', pointer(400, 500));
assert(!realInput.pointerActive, 'stationary mouse cannot steal keyboard selection');
event(fakeWindow, 'pointermove', pointer(420, 500));
assert(realInput.pointerActive, 'actual mouse movement restores pointer control');
event(fakeWindow, 'keyup', { code: 'ArrowLeft' });
event(fakeCanvas, 'pointerdown', pointer(100, 500));
event(fakeWindow, 'pointermove', pointer(400, 700));
const originalClick = realInput.consumeClick();
assert(originalClick?.x === 100 && originalClick.y === 500, 'click position cannot change before the next frame');
assert(!realInput.consume('confirm'), 'mouse clicks do not generate keyboard confirmation');
event(fakeWindow, 'pointerup', pointer(400, 700));
event(fakeCanvas, 'pointerdown', { ...pointer(100, 500), button: 2 });
assert(!realInput.consumeClick(), 'secondary mouse buttons cannot activate a menu');
event(fakeCanvas, 'pointerdown', pointer(-10, 500));
assert(!realInput.consumeClick(), 'letterbox clicks cannot activate menus');
event(fakeWindow, 'keydown', { code: 'Space', repeat: false });
assert(realInput.consume('ability') && !realInput.consume('confirm'), 'Space has one coherent action: Overdrive');
event(fakeWindow, 'blur', {});
assert(!realInput.left && !realInput.pointerDown && realInput.consume('autoPause'), 'focus loss clears held controls and pauses');

// Real device events must remain coherent across both choice overlays.
choiceWorld.pendingWeaponId = 'smg'; choiceWorld.status = 'weaponChoice'; choiceWorld.choiceSelection = 1;
event(fakeWindow, 'pointermove', pointer(400, 500));
controller.update(1/60, realInput);
event(fakeWindow, 'keydown', { code: 'ArrowLeft', repeat: false });
controller.update(1/60, realInput); controller.update(1/60, realInput);
assert(choiceWorld.choiceSelection === 0, 'parked mouse cannot override keyboard weapon selection next frame');
event(fakeWindow, 'keydown', { code: 'Enter', repeat: false }); controller.update(1/60, realInput);
assert(choiceWorld.status === 'playing', 'Enter accepts keyboard weapon selection');
choiceWorld.status = 'fieldChoice'; choiceWorld.fieldChoices = FIELD_UPGRADES.slice(0, 3);
event(fakeWindow, 'pointermove', pointer(200, 650)); controller.update(1/60, realInput);
assert(choiceWorld.fieldSelection === 2, 'field cards react to mouse hover');
event(fakeWindow, 'keydown', { code: 'ArrowUp', repeat: false }); controller.update(1/60, realInput); controller.update(1/60, realInput);
assert(choiceWorld.fieldSelection === 1, 'field keyboard selection persists with a parked mouse');
event(fakeCanvas, 'pointerdown', pointer(200, 350)); controller.update(1/60, realInput);
assert(choiceWorld.status === 'playing' && choiceWorld.takenUpgrades.at(-1) === 'damage', 'mouse immediately works after keyboard navigation');
console.log('Actual input events: device switching, held mouse, selection, capture, blur and click snapshots passed.');

const { defaultProfile, loadProfile, profileToMods, UPGRADES, tierCap, upgradeCost } = await import('../src/meta/profile');
const { runReward } = await import('../src/meta/rewards');
const fresh = defaultProfile();
const summary = { won: true, levelId: 'level01', index: 0, difficulty: 'standard' as const, stars: 3, salvage: 35, coinMult: 1 };
const firstReward = runReward(fresh, summary);
assert(firstReward.coins === 63 && firstReward.diamonds === 2, 'first mastery gives a useful but bounded reward');
fresh.rewardClaims.push(...firstReward.claims); fresh.wins = 2;
const repeatReward = runReward(fresh, summary);
assert(repeatReward.diamonds === 1 && repeatReward.reasons.length === 1, 'repeat mastery cannot farm first-clear diamonds; third win still pays');
fresh.wins = 3;
assert(runReward(fresh, summary).diamonds === 0, 'ordinary repeat wins do not mint diamonds');
assert(runReward(fresh, { ...summary, difficulty: 'veteran' }).diamonds === 0, 'difficulty switching cannot re-claim first mastery');
assert(runReward(fresh, { ...summary, won: false }).coins === 14, 'losses retain limited salvage');
assert(runReward(fresh, { ...summary, index: 100 }).clear === 47, 'endless clear bonus is capped');
assert(runReward(fresh, { ...summary, coinMult: 2 }).clear === firstReward.clear, 'legacy boost cannot multiply completion bonus');
for (const def of UPGRADES) {
  for (let tier = 0; tier < 3; tier++) assert(tierCap(def, tier) > 0 && upgradeCost(def, Math.min(def.max - 1, tierCap(def, tier) - 1)) < 550, 'upgrade costs support modest specialization');
}
const profile = controller.debugProfile; profile.coins = 10000; profile.diamonds = 4; profile.armoryTier = 0; profile.upgrades.damage = 3;
const coinsBeforeCap = profile.coins; (controller as any).buyUpgrade('damage');
assert(profile.coins === coinsBeforeCap && profile.upgrades.damage === 3, 'locked rank cannot spend coins');
(controller as any).unlockTier();
assert(profile.armoryTier === 1 && profile.diamonds === 0, 'research spends the exact diamond price');
(controller as any).buyUpgrade('damage');
assert(profile.upgrades.damage === 4 && profile.coins < coinsBeforeCap, 'research unlocks meaningful ranks');
(controller as any).unlockTier();
assert(profile.armoryTier === 1 && profile.diamonds === 0, 'insufficient diamonds cannot research');
profile.armoryTier = 2; profile.upgrades.recharge = 2;
const tierWorld = new World(LEVELS[0]); tierWorld.runMods = profileToMods(profile); tierWorld.start();
assert(tierWorld.shield && tierWorld.overdriveDuration === 5 && tierWorld.chargeRate > 5, 'research perks and Power Cells actually apply in combat');
saved.set('tb.profile.v1', JSON.stringify({ coins: 321, bestLevel: 2, upgrades: { damage: 8, startTroops: 10 }, unlockedWeapons: ['pistol','laser'], records: { 'level01:standard': { stars: 3, time: 80, score: 1000 } } }));
const migrated = loadProfile();
assert(migrated.coins === 321 && migrated.upgrades.damage === 8 && migrated.upgrades.startTroops === 10 && migrated.armoryTier === 2 && migrated.unlockedWeapons.includes('laser'), 'legacy saves keep purchases and grandfather the appropriate tier');
assert(migrated.diamonds === 1 && migrated.rewardClaims.includes('level01:mastery') && migrated.upgrades.recharge === 0, 'legacy saves gain research credit without duplicate claims');
const economyWorld = simulate(LEVELS[0]);
const earnings = runReward(defaultProfile(), { ...summary, salvage: economyWorld.coinsEarned, stars: economyWorld.stars });
console.log(`Fresh Tidal Outpost clear: ${earnings.coins} coins, ${earnings.diamonds} diamonds. First Ballistics rank: ${upgradeCost(UPGRADES[0],0)} coins.`);
assert(earnings.coins >= 40 && earnings.coins <= 75, 'fresh-save economy needs saving but avoids excessive grind');
console.log('Reward economy, tiers, research perks, bounded costs and legacy migration passed.');

const mouseWorld = new World(LEVELS[0]); mouseWorld.start();
(mouseWorld as any).handleInput(1/60, { ...input, pointerDown: true, pointerX: 100, pointerY: 500 });
assert(mouseWorld.cluster.centerX === 258, 'holding a mouse button preserves absolute steering');
const laneBeforeAbility = mouseWorld.cluster.centerX;
(mouseWorld as any).handleInput(1/60, { ...input, pointerDown: true, pointerX: 430, pointerY: 920 });
assert(mouseWorld.cluster.centerX === laneBeforeAbility, 'clicking the ability UI does not steer the army');
event(fakeWindow, 'keydown', { code: 'ArrowUp', repeat: false });
event(fakeWindow, 'keydown', { code: 'ArrowUp', repeat: false });
assert(realInput.consume('navUp') && realInput.consume('navUp') && !realInput.consume('navUp'), 'fast menu key presses are queued, not dropped');
const { EnemyShot } = await import('../src/game/entities');
const closeCall = new World(LEVELS[0]); closeCall.start(); closeCall.energy = 20;
const incoming = new EnemyShot(310, 815, 0, 100, 'bolt', 2, 6, 14, false, '#fff');
closeCall.enemyShots = [incoming]; (closeCall as any).updateEnemyShots(1/60);
assert(closeCall.dodges === 1 && closeCall.energy === 24 && closeCall.score === 25, 'close calls reward deliberate dodging');
closeCall.enemyShots = [new EnemyShot(310, 815, 0, 100, 'bolt', 2, 6, 14, false, '#fff')]; (closeCall as any).updateEnemyShots(1/60);
assert(closeCall.dodges === 1, 'a projectile spread cannot stack close-call rewards');
closeCall.start(); closeCall.energy = 20; closeCall.overdriveTimer = 2;
closeCall.enemyShots = [new EnemyShot(310, 815, 0, 100, 'bolt', 2, 6, 14, false, '#fff')]; (closeCall as any).updateEnemyShots(1/60);
assert(closeCall.dodges === 0 && closeCall.energy === 20, 'shielded shots cannot farm close calls');

// Verify synthesis scheduling, rate limits and pause/mute cancellation without
// relying on the computer's sound output or browser autoplay settings.
class AudioParamStub {
  value = 0; values: number[] = [];
  setValueAtTime(v: number): void { this.values.push(v); }
  exponentialRampToValueAtTime(v: number): void { this.values.push(v); }
  setTargetAtTime(v: number): void { this.values.push(v); }
}
class VoiceStub {
  gain = new AudioParamStub(); frequency = new AudioParamStub(); type = ''; buffer: unknown;
  stops: (number | undefined)[] = []; onended: (() => void) | null = null;
  connect(): void {} disconnect(): void {} start(): void {} stop(time?: number): void { this.stops.push(time); }
}
class AudioContextStub {
  currentTime = 0; state = 'running'; sampleRate = 8000; destination = {}; voices: VoiceStub[] = [];
  createGain(): VoiceStub { return new VoiceStub(); }
  createBiquadFilter(): VoiceStub { return new VoiceStub(); }
  createOscillator(): VoiceStub { const voice = new VoiceStub(); this.voices.push(voice); return voice; }
  createBufferSource(): VoiceStub { const voice = new VoiceStub(); this.voices.push(voice); return voice; }
  createBuffer(_channels: number, length: number): object { return { getChannelData: () => new Float32Array(length) }; }
  resume(): Promise<void> { return Promise.resolve(); }
}
Object.defineProperty(globalThis, 'AudioContext', { value: AudioContextStub, configurable: true });
const { AudioEngine } = await import('../src/engine/audio');
const sounds = new AudioEngine();
sounds.play('shot:pistol'); assert((sounds as any).context === null, 'sound cannot autoplay before a gesture');
sounds.unlock(); sounds.play('shot:pistol'); const soundContext = (sounds as any).context as AudioContextStub;
const pistolVoices = soundContext.voices.length;
sounds.play('shot:pistol'); assert(soundContext.voices.length === pistolVoices, 'army fire has a bounded sound rate');
sounds.play('shot:laser'); assert(soundContext.voices.some(v => v.frequency.values.includes(1050)), 'plasma gets its distinct synthesis');
soundContext.currentTime = 1;
const beforeMusic = soundContext.voices.length; sounds.update(true, 'ocean', true, 15);
const music = soundContext.voices.slice(beforeMusic);
assert(music.length > 0, 'active battle schedules the adaptive soundtrack');
sounds.update(false); assert(music.every(v => v.stops.at(-1) === undefined), 'pause cancels every scheduled soundtrack voice');
sounds.toggle(); const beforeMuted = soundContext.voices.length; sounds.play('boom');
assert(soundContext.voices.length === beforeMuted, 'muting suppresses subsequent effects');
sounds.toggle(); sounds.toggleMusic(); const musicOffCount = soundContext.voices.length; sounds.update(true);
assert(soundContext.voices.length === musicOffCount, 'music can be disabled independently of effects');
console.log('Close calls, held-mouse steering, queued navigation and adaptive audio scheduling passed.');

profile.consumables.shield = 2; (controller as any).startRun(0);
assert(profile.consumables.shield === 2, 'Apex shield perk does not waste stored shield packs');
(controller as any).go('title'); realInput.clearEdges();
event(fakeWindow, 'keydown', { code: 'ArrowUp', repeat: false }); controller.update(1/60, realInput);
assert((controller as any).screen.buttons[1].focused, 'difficulty buttons expose keyboard focus');
event(fakeWindow, 'keydown', { code: 'Enter', repeat: false }); controller.update(1/60, realInput);
assert(controller.debugProfile.difficulty === 'veteran', 'keyboard focus selects the intended difficulty');
console.log('Difficulty-button focus and Apex inventory preservation passed.');
