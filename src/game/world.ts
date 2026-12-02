import { VIRTUAL, CONFIG, LAYOUT_WIDTH } from './config';
import { clamp, damp, rand, segAABBHit, segCircleHit, TAU } from '../engine/math';
import { mulberry32 } from '../engine/rng';
import { Input } from '../engine/input';
import { WEAPONS } from './weapons';
import type { Weapon } from './weapons';
import { baseMods } from '../meta/profile';
import type { RunMods } from '../meta/profile';
import { slotOffset, clusterRadius } from './formation';
import {
  Bullet,
  Troop,
  Mob,
  Boss,
  Gate,
  Barrel,
  Pickup,
  EnemyShot,
  Hazard,
  SignalTarget,
  FieldObjective,
  Wall,
  type Blast,
  type Strike,
  type StormBand,
  type Relay,
  type Investment,
  type StreamEmitter,
} from './entities';
import { Fx, type Particle, type Floater, type Shockwave } from './fx';
import { mobInfo } from './enemies';
import { spawnSetpiece, updateSetpieces, updateBossSignature, startBossSignature, endBossSignature, telegraphCount } from './setpieces';
import { DOCTRINES, FIELD_SYNERGIES, FIELD_UPGRADES, type DoctrineId, type FieldUpgrade } from './upgrades';
import type { Level, LevelEvent, MobKind, MobSpec } from '../levels/types';

export type GameStatus = 'menu' | 'playing' | 'paused' | 'won' | 'lost' | 'weaponChoice' | 'fieldChoice';
export type CombatTarget = Mob | Boss;
export type DamageSource = 'primary' | 'blast' | 'burn' | 'shatter' | 'echo';
export interface RunStats {
  kills: number; dodges: number; hazardsCleared: number; gatesTaken: number;
  damageDealt: number; damageTaken: number; overdrives: number; bossKills: number;
  signalsCompleted: number; objectivesCompleted: number; objectivesFailed: number;
}
/** A telegraphed lane the squad must leave (or, when `safe`, must be inside). */
export interface LaneThreat { x: number; half: number; eta: number; safe: boolean; tracking?: boolean }

interface Cluster {
  centerX: number;
  y: number;
  vx: number;
  count: number;
  troops: Troop[];
  weaponId: string;
}

const DEFAULT_RADIUS: Record<MobKind, number> = { grunt: 12, runner: 12, armored: 12, shooter: 12, swarm: 9, volatile: 15, shield: 18, splitter: 18, charger: 17, totem: 16 };
// hit record kinds for the bullet sweep
const HIT_MOB = 0, HIT_BOSS = 1, HIT_BARREL = 2, HIT_GATE = 3, HIT_HAZARD = 4, HIT_SIGNAL = 5, HIT_OBJECTIVE = 6, HIT_WALL = 7;

export class World {
  level: Level;
  status: GameStatus = 'menu';
  pauseSelection = 0;
  controlHint = 'MOUSE TO STEER  ·  AUTO FIRE';

  cluster: Cluster;
  bullets: Bullet[] = [];
  mobs: Mob[] = [];
  gates: Gate[] = [];
  barrels: Barrel[] = [];
  pickups: Pickup[] = [];
  boss: Boss | null = null;
  miniBosses: Boss[] = [];
  enemyShots: EnemyShot[] = [];
  hazards: Hazard[] = [];
  signals: SignalTarget[] = [];
  objectives: FieldObjective[] = [];
  // set pieces
  streams: StreamEmitter[] = [];
  blasts: Blast[] = [];
  strikes: Strike[] = [];
  strikeQueue: { timer: number; remaining: number; interval: number; make: () => void }[] = [];
  walls: Wall[] = [];
  storms: StormBand[] = [];
  relays: Relay[] = [];
  investments: Investment[] = [];
  /** Set pieces held back because two telegraphs are already live. */
  deferred: LevelEvent[] = [];
  /** Cosmetic effects. Never read by the simulation. */
  fx = new Fx();
  discoveryEvents: string[] = [];
  briefing = '';
  briefingTimer = 0;
  doctrine: DoctrineId = 'balanced';
  aspect = 'standard';
  threat = 0;
  activeSynergy: string | null = null;
  activeSynergies: string[] = [];
  specialist: 'none' | 'spotter' | 'warden' | 'technician' = 'none';
  movementStyle: 'neutral' | 'braced' | 'moving' = 'neutral';
  heldLaneTime = 0;
  movingTime = 0;
  damageBySource: Record<DamageSource, number> = { primary: 0, blast: 0, burn: 0, shatter: 0, echo: 0 };
  tallies = { hazardsCleared: 0, gatesTaken: 0, overdrives: 0, bossKills: 0, signalsCompleted: 0, objectivesCompleted: 0, objectivesFailed: 0 };
  private specialistTimer = 14;
  private promotedSpecialist = false;
  private reactionBudget = 6;
  private heatWindow = 0;
  private heatPayouts = 0;
  private naturalWeaponId = 'pistol';
  difficulty: 'standard' | 'veteran' = 'standard';
  energy = 100;
  overdriveTimer = 0;
  overdriveDuration = 4;
  private activeOverdriveDuration = 4;
  chargeRate = 5;
  extraPierce = 0;
  cryo = false;
  damageTaken = 0;
  casualtiesByCause: Record<string, number> = {};
  private damageCause = 'No casualties';
  dodges = 0;
  private dodgeGrace = 0;
  combo = 0;
  bestCombo = 0;
  comboTimer = 0;
  score = 0;
  fieldChoices: FieldUpgrade[] = [];
  fieldSelection = 0;
  takenUpgrades: string[] = [];
  audioEvents: string[] = [];
  private checkpointIndex = 0;

  private bulletPool: Bullet[] = [];
  rng: () => number = Math.random;

  traveled = 0; // spawn/progress clock (freezes during boss so progress caps)
  bgScroll = 0; // visual scroll clock (never freezes, keeps the world moving)
  scrollSpeed = 150;
  mobSpeedScale = 1; // +5% per level index, set by App before start()
  layoutScale = 1; // maps 540-authored x/spread/road to VIRTUAL.width
  private eventIdx = 0;
  bossActive = false;

  roadLeft = 0;
  roadRight: number = VIRTUAL.width;
  shake = 0;
  troopGainPulse = 0;
  time = 0;
  // presentation requests, consumed by the App (never by the simulation)
  hitStop = 0; // seconds to freeze the action for impact
  slowMo = 0; // seconds of slow motion (boss death)
  bossIntro = 0; // seconds left on the boss warning banner
  comboPulse = 0; // HUD kick when the chain grows
  coinPulse = 0;

  // weapon-pickup choice menu
  pendingWeaponId: string | null = null;
  choiceSelection = 1; // 0 = keep, 1 = grab

  // run modifiers (from meta progression) + derived per-run values
  runMods: RunMods = baseMods();
  baseline = { fireRate: 3, bulletDamage: 1, bulletSpeed: 900 };
  moveSpeed: number = CONFIG.player.moveSpeed;
  troopBody = '#3a86ff';
  troopLight = '#9ec5ff';
  shield = false;
  coinsEarned = 0;
  private coinAccum = 0;
  kills = 0;
  peakTroops = 0;
  hurtTimer = 0;
  private dragX: number | null = null;
  /** Draw order of troop slots (back to front), rebuilt when the squad size changes. */
  troopOrder: number[] = [];
  private slotCount = -1;
  private slotX: number[] = [];
  private slotY: number[] = [];

  // scratch buffers for the bullet sweep (no per-bullet allocation)
  private hitT: object[] = [];
  private hitK: number[] = [];
  private hitD: number[] = [];
  private hitX: number[] = [];

  constructor(level: Level) {
    this.level = level;
    this.cluster = {
      centerX: VIRTUAL.width / 2,
      y: CONFIG.player.y,
      vx: 0,
      count: 0,
      troops: [],
      weaponId: 'pistol',
    };
    this.reset();
  }

  // effect lists live in fx; these keep older call sites working
  get particles(): Particle[] { return this.fx.particles; }
  get shockwaves(): Shockwave[] { return this.fx.shockwaves; }
  get floaters(): Floater[] { return this.fx.floaters; }

  // ---- lifecycle ---------------------------------------------------------

  reset(): void {
    const L = this.level;
    this.rng = mulberry32(L.rngSeed);
    this.fx.reset(L.rngSeed);
    this.scrollSpeed = L.scrollSpeed * (this.difficulty === 'veteran' ? 1.1 : 1);
    this.traveled = 0;
    this.bgScroll = 0;
    this.eventIdx = 0;
    this.bossActive = false;
    this.boss = null;
    this.miniBosses.length = 0;
    this.enemyShots.length = 0;
    for (const b of this.bullets) this.bulletPool.push(b);
    this.bullets.length = 0;
    this.mobs.length = 0;
    this.gates.length = 0;
    this.barrels.length = 0;
    this.pickups.length = 0;
    this.hazards.length = 0;
    this.signals.length = 0;
    this.objectives.length = 0;
    this.streams.length = 0; this.blasts.length = 0; this.strikes.length = 0; this.strikeQueue.length = 0;
    this.walls.length = 0; this.storms.length = 0; this.relays.length = 0; this.investments.length = 0; this.deferred.length = 0;
    this.discoveryEvents = [];
    this.briefing = ''; this.briefingTimer = 0;
    this.doctrine = DOCTRINES.some(d => d.id === this.runMods.doctrine) ? this.runMods.doctrine as DoctrineId : 'balanced';
    this.aspect = ['needle', 'scatter', 'capacitor'].includes(this.runMods.aspect ?? '') ? this.runMods.aspect! : 'standard';
    this.threat = clamp(Math.floor(this.runMods.threat ?? 0), 0, 3);
    this.activeSynergy = null; this.activeSynergies = [];
    this.specialist = 'none'; this.specialistTimer = 14; this.promotedSpecialist = false;
    this.movementStyle = 'neutral'; this.heldLaneTime = this.movingTime = 0;
    this.reactionBudget = 6; this.heatWindow = this.heatPayouts = 0;
    this.naturalWeaponId = 'pistol';
    this.damageBySource = { primary: 0, blast: 0, burn: 0, shatter: 0, echo: 0 };
    this.tallies = { hazardsCleared: 0, gatesTaken: 0, overdrives: 0, bossKills: 0, signalsCompleted: 0, objectivesCompleted: 0, objectivesFailed: 0 };
    this.energy = 100;
    this.overdriveTimer = 0;
    this.overdriveDuration = 4 + this.runMods.overdriveBonus;
    if (this.doctrine === 'bastion') this.overdriveDuration += 1;
    this.activeOverdriveDuration = this.overdriveDuration;
    this.chargeRate = 5 * this.runMods.rechargeMult;
    if (this.aspect === 'capacitor') this.chargeRate *= 1.25;
    this.extraPierce = 0;
    this.cryo = false;
    this.damageTaken = 0;
    this.casualtiesByCause = {}; this.damageCause = 'No casualties';
    this.dodges = 0; this.dodgeGrace = 0;
    this.combo = this.bestCombo = this.comboTimer = this.score = 0;
    this.fieldChoices = [];
    this.fieldSelection = 0;
    this.takenUpgrades = [];
    this.audioEvents = [];
    this.checkpointIndex = 0;
    this.shake = 0;
    this.troopGainPulse = 0;
    this.time = 0;
    this.hitStop = this.slowMo = this.bossIntro = this.comboPulse = this.coinPulse = 0;
    this.pendingWeaponId = null;
    this.coinsEarned = 0; this.coinAccum = 0;
    this.kills = 0;
    this.peakTroops = 0;
    this.hurtTimer = 0;
    this.dragX = null;

    // apply run modifiers from meta progression
    const m = this.runMods;
    this.baseline = {
      fireRate: L.baseline.fireRate * m.fireRateMult * (this.doctrine === 'bastion' ? 0.92 : 1) * (this.aspect === 'needle' ? 0.86 : 1),
      bulletDamage: L.baseline.bulletDamage * m.damageMult * (this.doctrine === 'engineer' ? 0.95 : 1) * (this.aspect === 'capacitor' ? 0.88 : 1),
      bulletSpeed: L.baseline.bulletSpeed,
    };
    this.moveSpeed = CONFIG.player.moveSpeed * m.moveSpeedMult;
    this.troopBody = m.troopBody;
    this.troopLight = m.troopLight;
    this.shield = m.shield || m.openingShield;

    this.layoutScale = VIRTUAL.width / LAYOUT_WIDTH;
    const road = L.roadWidth * this.layoutScale;
    const margin = (VIRTUAL.width - road) / 2;
    this.roadLeft = margin;
    this.roadRight = VIRTUAL.width - margin;

    this.cluster.centerX = VIRTUAL.width / 2;
    this.cluster.vx = 0;
    this.cluster.count = 0;
    this.cluster.troops.length = 0;
    this.cluster.weaponId = WEAPONS[m.startWeapon] ? m.startWeapon : 'pistol';
    this.addTroops(L.startTroops + m.bonusStartTroops);
    for (const troop of this.cluster.troops) troop.age = 1; // the starting squad does not pop in
  }

  setLevel(level: Level): void {
    this.level = level;
    this.reset();
  }

  start(): void {
    this.reset();
    this.status = 'playing';
  }

  addCoins(n: number): void {
    this.coinsEarned += n;
    this.coinPulse = 0.3;
  }

  // ---- main update -------------------------------------------------------

  update(dt: number, input: Input): void {
    if (this.status !== 'playing') return;
    if (this.audioEvents.length > 64) this.audioEvents.splice(0, this.audioEvents.length - 64);
    const previousEnergy = this.energy;
    this.time += dt;
    this.reactionBudget = 6;
    this.heatWindow += dt;
    if (this.heatWindow >= 1) { this.heatWindow %= 1; this.heatPayouts = 0; }
    this.briefingTimer = Math.max(0, this.briefingTimer - dt);
    this.dodgeGrace = Math.max(0, this.dodgeGrace - dt);
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.bossIntro = Math.max(0, this.bossIntro - dt);
    this.comboPulse = Math.max(0, this.comboPulse - dt);
    this.coinPulse = Math.max(0, this.coinPulse - dt);
    this.bgScroll += this.scrollSpeed * dt; // background never freezes

    this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
    this.energy = Math.min(100, this.energy + (this.chargeRate + (this.specialist === 'technician' ? 1 : 0)) * dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    if (this.comboTimer === 0) this.combo = 0;
    this.handleInput(dt, input);
    this.runDirector();
    if ((this.status as GameStatus) !== 'playing') return;
    if (!this.bossActive) this.traveled += this.scrollSpeed * dt;

    this.updateStreams(dt);
    this.updateFiring(dt);
    this.integrate(dt);
    this.updateStatuses(dt);
    this.updateObjectives(dt);
    this.updateSpecialist(dt);
    this.updateMobAttacks(dt);
    this.collideBullets();
    this.collideCluster();
    if ((this.status as GameStatus) !== 'playing') return;
    updateSetpieces(this, dt);
    this.updateBoss(dt);
    this.updateMiniBosses(dt);
    this.updateEnemyShots(dt);
    this.reflowTroops(dt);
    this.updateEffects(dt);
    this.cull();
    if (previousEnergy < 100 && this.energy >= 100) this.audioEvents.push('ready');

    if (this.level.winCondition === 'reachDistance' && this.traveled >= this.level.length && this.cluster.count > 0) {
      this.status = this.objectiveProgress.complete ? 'won' : 'lost';
    }
    if (this.cluster.count <= 0) {
      this.status = 'lost';
    }
  }

  // ---- input / movement --------------------------------------------------

  private handleInput(dt: number, input: Input): void {
    const c = this.cluster;
    const beforeX = c.centerX;
    this.controlHint = input.pointerActive ? input.pointerType === 'mouse' ? 'MOUSE TO STEER  ·  AUTO FIRE' : 'DRAG TO STEER  ·  AUTO FIRE' : 'A D / ← → TO STEER  ·  AUTO FIRE';
    if (!input.pointerActive && (input.left || input.right)) {
      const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      c.centerX += dir * this.moveSpeed * dt;
      this.dragX = null;
    } else if (input.pointerActive && input.pointerX !== null) {
      // Mouse always follows its position, even while its button is held.
      // Touch uses a relative drag; UI chrome never moves the squad.
      const inArena = input.pointerY == null || (input.pointerY >= 140 && input.pointerY < 883);
      if (input.pointerType === 'mouse') {
        this.dragX = null;
        if (inArena) c.centerX += clamp(input.pointerX - c.centerX, -this.moveSpeed * dt, this.moveSpeed * dt);
      } else if (input.pointerDown && inArena) {
        if (this.dragX !== null) c.centerX += input.pointerX - this.dragX;
        this.dragX = input.pointerX;
      } else this.dragX = null;
    } else this.dragX = null;

    const r = clusterRadius(c.count);
    const lo = this.roadLeft + r;
    const hi = this.roadRight - r;
    c.centerX = lo > hi ? VIRTUAL.width / 2 : clamp(c.centerX, lo, hi);
    c.vx = (c.centerX - beforeX) / Math.max(dt, 0.0001); // signed lateral velocity (for the squad's lean)
    const speed = Math.abs(c.vx);
    if (speed > 45) { this.movingTime += dt; this.heldLaneTime = 0; }
    else { this.heldLaneTime += dt; this.movingTime = 0; }
    this.movementStyle = this.movingTime >= 0.15 ? 'moving' : this.heldLaneTime >= 0.55 ? 'braced' : 'neutral';
  }

  // ---- director (distance-keyed spawns) ----------------------------------

  private runDirector(): void {
    const events = this.level.events;
    while (this.eventIdx < events.length && this.traveled >= events[this.eventIdx].atDistance) {
      this.spawnEvent(events[this.eventIdx]);
      this.eventIdx++;
      if (this.status !== 'playing') break;
    }
  }

  private spawnEvent(ev: LevelEvent): void {
    const topY = CONFIG.scroll.spawnTopY;
    const s = this.layoutScale; // map authored x/widths into the wider field
    switch (ev.type) {
      case 'signal':
        this.signals.push(new SignalTarget(ev.id, ev.x * s, ev.width * s, this.scrollSpeed, ev.threshold, ev.requiresOverdrive ?? false, ev.label));
        break;
      case 'objective':
        this.objectives.push(new FieldObjective(ev.id, ev.kind, ev.x * s, ev.width * s, ev.hp, ev.duration, ev.label));
        break;
      case 'briefing':
        this.briefing = ev.text;
        this.briefingTimer = ev.duration ?? 4;
        this.audioEvents.push('ready');
        break;
      case 'checkpoint':
        this.openFieldChoice();
        break;
      case 'hazard':
        this.hazards.push(new Hazard(ev.x * s, ev.width * s, this.scrollSpeed, ev.hp, ev.damage, ev.kind));
        break;
      case 'scrollChange':
        this.scrollSpeed = ev.speed;
        break;
      case 'gate': {
        let gate: Gate;
        if (ev.subtype === 'charge') {
          // Scale gate health with current firepower so it always takes a
          // visible ~defenseSeconds to crack, regardless of army size.
          const perTroopDps = this.baseline.fireRate * this.baseline.bulletDamage;
          const health = Math.round(
            ev.params.threshold + this.cluster.count * perTroopDps * 0.8,
          );
          gate = new Gate(ev.x * s, ev.width * s, this.scrollSpeed, 'charge', health, ev.params.costPerTroop, ev.params.cap, 0);
        } else if (ev.subtype === 'bump') {
          gate = new Gate(ev.x * s, ev.width * s, this.scrollSpeed, 'bump', 0, 1, 0, ev.troops);
          gate.multiplier = ev.multiplier ?? 1;
        } else {
          gate = new Gate(ev.x * s, ev.width * s, this.scrollSpeed, ev.subtype, 0, 1, 0, 0);
          gate.value = ev.value; gate.payout = ev.payout ?? 0; gate.delay = ev.delay ?? 0;
        }
        gate.y = topY;
        gate.choiceId = ev.choiceId;
        this.gates.push(gate);
        break;
      }
      case 'barrel': {
        const b = new Barrel(ev.x * s, this.scrollSpeed, ev.hp, ev.drops);
        b.y = topY;
        this.barrels.push(b);
        break;
      }
      case 'boss': {
        // Scale against the authored baseline and naturally collected weapon.
        // Bought damage, firing speed and starting weapons must make this
        // encounter easier instead of silently buying the boss more health.
        const weapon = WEAPONS[this.naturalWeaponId];
        const referenceSquad = Math.max(this.level.startTroops, this.cluster.count - this.runMods.bonusStartTroops);
        const dps = referenceSquad * this.level.baseline.fireRate * this.level.baseline.bulletDamage * weapon.fireRateMult * weapon.damageMult * weapon.pellets * (weapon.burst?.count ?? 1);
        // Chapter bosses have an authored pool: every recruit you kept beyond par
        // shortens the fight. A squad well below par gets partial relief, never a free win.
        const baseHp = ev.fixedHp ? Math.max(ev.hp * 0.62, Math.min(ev.hp, dps * 16)) : Math.max(ev.hp, Math.round(Math.min(dps * 12, ev.hp * 3)));
        this.boss = new Boss({
          x: ev.x * s,
          hp: baseHp * (this.difficulty === 'veteran' ? 1.3 : 1) * (1 + this.threat * 0.18),
          contact: ev.contact,
          smashPower: ev.smash.power * (this.difficulty === 'veteran' ? 1.3 : 1),
          smashInterval: ev.smash.interval * (1 - this.threat * 0.05),
          smashWindup: ev.smash.windup,
          name: ev.name,
          color: ev.color,
          pattern: ev.pattern,
        });
        this.bossActive = true;
        this.bossIntro = 2.4;
        this.audioEvents.push('bossWarn');
        break;
      }
      case 'miniboss': {
        this.miniBosses.push(
          new Boss({
            x: ev.x * s,
            hp: ev.hp * (1 + this.threat * 0.15),
            contact: ev.contact,
            smashPower: ev.smash.power * (this.difficulty === 'veteran' ? 1.3 : 1),
            smashInterval: ev.smash.interval * (1 - this.threat * 0.05),
            smashWindup: ev.smash.windup,
            name: ev.name ?? 'Mini-Boss',
            color: ev.color,
            mini: true,
            flowSpeed: ev.speed,
            size: ev.size,
            archetype: ev.archetype,
          }),
        );
        this.audioEvents.push('warning');
        break;
      }
      case 'mobWave':
        this.spawnWave(ev, topY);
        break;
      case 'stream': {
        const vy = this.mobVy(ev.mob);
        const cx = ev.x * s, amp = ev.sway * s, k = TAU / Math.max(60, ev.wavelength), phase = ev.phase ?? 0;
        this.streams.push({ remaining: ev.count, timer: 0, interval: ev.spacing / vy, spawn: () => {
          const mob = this.makeMob(ev.mob, cx, topY, vy);
          mob.pathX = cx; mob.pathAmp = amp; mob.pathK = k; mob.pathPhase = phase;
          mob.x = clamp(cx + Math.sin(k * topY + phase) * amp, this.roadLeft + mob.radius, this.roadRight - mob.radius);
          this.mobs.push(mob);
        } });
        break;
      }
      case 'strike': case 'wall': case 'storm': case 'relay':
        spawnSetpiece(this, ev);
        break;
    }
  }

  /** Downward speed for a spawned mob (scroll + its own pace, scaled by pressure). */
  mobVy(spec: MobSpec): number {
    return (this.scrollSpeed + spec.speed) * this.mobSpeedScale * (1 + this.threat * 0.035);
  }

  /** Create a mob with difficulty scaling and its kind's starting state applied. */
  makeMob(spec: MobSpec, x: number, y: number, vy: number): Mob {
    const kind = spec.kind ?? 'grunt';
    const scale = (this.difficulty === 'veteran' ? 1.35 : 1) * (1 + this.threat * 0.12);
    const mob = new Mob(x, y, vy, spec.hp * scale, spec.radius ?? DEFAULT_RADIUS[kind], spec.contact);
    mob.kind = kind;
    mob.phase = this.rng() * TAU;
    mob.fireTimer = 1.5 + this.rng() * 1.5;
    if (kind === 'shield') mob.shieldHp = mob.shieldMax = (spec.shield ?? 45) * scale;
    else if (kind === 'volatile') mob.blast = (spec.blast ?? 18) * scale;
    else if (kind === 'charger') mob.triggerY = 235 + this.rng() * 70;
    else if (kind === 'totem') mob.timer = 1.8 + this.rng() * 0.8;
    return mob;
  }

  private spawnWave(
    ev: Extract<LevelEvent, { type: 'mobWave' }>,
    topY: number,
  ): void {
    const radius = ev.mob.radius ?? DEFAULT_RADIUS[ev.mob.kind ?? 'grunt'];
    const vy = this.mobVy(ev.mob);
    const n = ev.count;
    const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
    const s = this.layoutScale;
    const cx = ev.x * s; // formation x positions scale with the wider field
    const spread = ev.spread * s;
    const jitterX = ev.jitterX * s;
    const pitch = radius * 2 + 8;
    const perArc = Math.max(4, Math.min(n, Math.floor(spread / pitch) + 1));
    for (let i = 0; i < n; i++) {
      let x: number;
      let y: number;
      if (ev.formation === 'block') {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const cellW = spread / cols;
        x = cx - spread / 2 + cellW * (col + 0.5) + rand(this.rng, -jitterX, jitterX);
        y = topY - row * 42 - rand(this.rng, 0, ev.jitterY);
      } else if (ev.formation === 'cloud') {
        x = cx + rand(this.rng, -spread / 2, spread / 2);
        y = topY - rand(this.rng, 0, ev.jitterY + spread * 0.5);
      } else if (ev.formation === 'wedge') {
        // Triangle: rows widen toward the back.
        let row = 0;
        let placed = 0;
        let rowLen = 1;
        let idx = i;
        while (idx >= rowLen) {
          idx -= rowLen;
          row++;
          rowLen++;
        }
        placed = idx;
        const t = rowLen === 1 ? 0.5 : placed / (rowLen - 1);
        const w = spread * (rowLen / cols);
        x = cx - w / 2 + w * t + rand(this.rng, -jitterX, jitterX);
        y = topY - row * 40 - rand(this.rng, 0, ev.jitterY);
      } else if (ev.formation === 'column') {
        // Single file: the thing to thread a piercing shot (or a chain) through.
        x = cx + rand(this.rng, -jitterX, jitterX);
        y = topY - i * pitch - rand(this.rng, 0, ev.jitterY);
      } else if (ev.formation === 'crescent') {
        // Horns arrive first at the flanks; the centre is the seam to punch through.
        const row = Math.floor(i / perArc), col = i % perArc;
        const a = (perArc === 1 ? 0 : col / (perArc - 1) - 0.5) * 2.3;
        x = cx + Math.sin(a) * spread / 2 + rand(this.rng, -jitterX, jitterX);
        y = topY - Math.cos(a) * spread * 0.3 - row * pitch - rand(this.rng, 0, ev.jitterY);
      } else {
        // line
        const t = n === 1 ? 0.5 : i / (n - 1);
        x = cx - spread / 2 + spread * t + rand(this.rng, -jitterX, jitterX);
        y = topY - rand(this.rng, 0, ev.jitterY);
      }
      x = clamp(x, this.roadLeft + 10, this.roadRight - 10);
      this.mobs.push(this.makeMob(ev.mob, x, y, vy));
    }
  }

  private updateStreams(dt: number): void {
    if (!this.streams.length) return;
    let n = 0;
    for (const stream of this.streams) {
      stream.timer -= dt;
      let guard = 0;
      while (stream.timer <= 0 && stream.remaining > 0 && guard++ < 6) { stream.spawn(); stream.remaining--; stream.timer += stream.interval; }
      if (stream.remaining > 0) this.streams[n++] = stream;
    }
    this.streams.length = n;
  }

  // ---- firing ------------------------------------------------------------

  private updateFiring(dt: number): void {
    const c = this.cluster;
    if (c.count <= 0) return;
    const shooters = Math.min(c.count, CONFIG.firing.maxShooters);
    const weapon = WEAPONS[c.weaponId];
    const overdrive = this.overdriveTimer > 0;
    const overdriveRate = this.doctrine === 'runner' ? 2 : this.doctrine === 'bastion' ? 1.4 : 1.7;
    const movementRate = this.doctrine === 'runner' && this.movementStyle === 'moving' ? 1.2 : 1;
    const fireRate = this.baseline.fireRate * weapon.fireRateMult * (overdrive ? overdriveRate : 1) * movementRate;
    // Bounded emitters: total DPS stays proportional to troop count.
    const perBulletDamage =
      this.baseline.bulletDamage * weapon.damageMult * (c.count / shooters) * (overdrive ? this.doctrine === 'runner' ? 1.4 : 1.25 : 1)
      * (this.doctrine === 'bastion' && this.movementStyle === 'braced' ? 1.18 : 1);
    const period = 1 / fireRate;
    const burst = weapon.burst;

    for (let i = 0; i < c.troops.length; i++) {
      const t = c.troops[i];
      t.age += dt;
      if (t.muzzleFlash > 0) t.muzzleFlash = Math.max(0, t.muzzleFlash - dt);
      t.shooter = i < shooters;
      if (!t.shooter) continue;

      // mid-burst: emit queued shots spaced by burst.delay
      if (t.burstLeft > 0) {
        t.burstTimer -= dt;
        let guard = 0;
        while (t.burstTimer <= 0 && t.burstLeft > 0 && guard++ < 8) {
          t.muzzleFlash = 0.065;
          this.fireFrom(t.x, t.y, weapon, perBulletDamage);
          t.burstLeft--;
          t.burstTimer += burst ? burst.delay : 0.05;
        }
        if (t.burstLeft === 0) t.cooldown = period;
        continue;
      }

      t.cooldown -= dt;
      if (t.cooldown <= 0) {
        if (burst) {
          t.burstLeft = burst.count; // burst fires over the next frames
          t.burstTimer = 0;
        } else {
          t.muzzleFlash = 0.065;
          this.fireFrom(t.x, t.y, weapon, perBulletDamage);
          t.cooldown += period;
          if (t.cooldown <= 0) t.cooldown = period;
        }
      }
    }
  }

  private fireFrom(x: number, y: number, w: Weapon, damage: number): void {
    this.audioEvents.push('shot:' + w.id);
    const speed = this.baseline.bulletSpeed * w.bulletSpeedMult;
    const pellets = w.pellets + (this.aspect === 'scatter' ? 1 : 0);
    const spread = w.spread + (this.aspect === 'scatter' ? 0.22 : 0);
    if (this.aspect === 'scatter') damage *= w.pellets / pellets * 0.9;
    const burning = this.hasUpgrade('incendiary') || this.hasUpgrade('harvest');
    for (let p = 0; p < pellets; p++) {
      const spreadA =
        pellets > 1
          ? -spread / 2 + spread * (p / (pellets - 1))
          : (this.rng() - 0.5) * spread;
      const ang = -Math.PI / 2 + spreadA; // straight up + spread
      const b = this.bulletPool.pop() ?? new Bullet();
      b.x = x;
      b.y = y;
      b.px = x;
      b.py = y;
      b.vx = Math.cos(ang) * speed;
      b.vy = Math.sin(ang) * speed;
      b.damage = damage;
      b.pierce = w.pierce + this.extraPierce + (this.aspect === 'needle' ? 1 : 0) + (this.doctrine === 'engineer' && this.overdriveTimer > 0 ? 1 : 0);
      b.radius = w.bulletRadius ?? CONFIG.firing.bulletRadius;
      b.color = w.color;
      b.alive = true;
      b.kind = w.kind;
      b.hitTargets.clear();
      b.homing = w.homing ?? 0;
      b.bouncesLeft = w.wallBounces ?? 0;
      b.explodeRadius = (w.explodeRadius ?? 0) + (w.explodeRadius && this.doctrine === 'engineer' && this.overdriveTimer > 0 ? 20 : 0);
      b.slowMs = w.slowMs ?? (this.cryo ? 700 : 0);
      b.slowFactor = w.slowFactor ?? (this.cryo ? 0.65 : 1);
      b.maxDist = w.bulletRange ?? 0;
      b.dist = 0;
      b.primary = true;
      b.trail = 0;
      b.burnDuration = burning ? 1.8 : 0;
      b.burnDamage = damage * (this.hasUpgrade('incendiary') ? 0.25 : this.hasUpgrade('harvest') ? 0.1 : 0);
      this.bullets.push(b);
    }
  }

  // nearest enemy center for homing bullets
  private nearestTarget(x: number, y: number): { x: number; y: number } | null {
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (const m of this.mobs) {
      if (!m.alive || m.y > y) continue;
      const d = (m.x - x) ** 2 + (m.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    for (const mb of this.miniBosses) {
      if (mb.state === 'dead' || mb.y > y) continue;
      const d = (mb.x - x) ** 2 + (mb.y - y) ** 2;
      if (d < bestD) { bestD = d; best = mb; }
    }
    const boss = this.boss;
    if (boss && boss.state !== 'dead' && boss.y < y) {
      const d = (boss.x - x) ** 2 + (boss.y - y) ** 2;
      if (d < bestD) best = boss;
    }
    return best;
  }

  // ---- integration -------------------------------------------------------

  private integrate(dt: number): void {
    for (const b of this.bullets) {
      b.px = b.x;
      b.py = b.y;
      const sp = Math.hypot(b.vx, b.vy);
      if (b.homing > 0) {
        const tgt = this.nearestTarget(b.x, b.y);
        if (tgt) {
          const desired = Math.atan2(tgt.y - b.y, tgt.x - b.x);
          const cur = Math.atan2(b.vy, b.vx);
          let d = desired - cur;
          while (d > Math.PI) d -= TAU;
          while (d < -Math.PI) d += TAU;
          const step = clamp(d, -b.homing * dt, b.homing * dt);
          const na = cur + step;
          b.vx = Math.cos(na) * sp;
          b.vy = Math.sin(na) * sp;
        }
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.kind === 'rocket' || b.kind === 'missile') {
        b.trail -= dt;
        if (b.trail <= 0) { b.trail = 0.075; if (this.fx.particles.length < 260) this.fx.puff(b.x, b.y + 10, b.kind === 'rocket' ? 6 : 4); }
      }
      if (b.maxDist > 0) {
        b.dist += sp * dt;
        if (b.dist >= b.maxDist) b.alive = false;
      }
      if (b.bouncesLeft > 0) {
        if (b.x < this.roadLeft + b.radius) {
          b.x = this.roadLeft + b.radius;
          b.vx = Math.abs(b.vx);
          b.bouncesLeft--;
          this.fx.spark(b.x, b.y, b.color, 2);
        } else if (b.x > this.roadRight - b.radius) {
          b.x = this.roadRight - b.radius;
          b.vx = -Math.abs(b.vx);
          b.bouncesLeft--;
          this.fx.spark(b.x, b.y, b.color, 2);
        }
      }
      const offSide = b.bouncesLeft <= 0 && (b.x < -24 || b.x > VIRTUAL.width + 24);
      if (b.y < -24 || offSide) b.alive = false;
    }
    this.integrateMobs(dt);
    for (const g of this.gates) {
      g.y += g.vy * dt;
      g.shimmer += dt;
    }
    for (const ba of this.barrels) {
      ba.y += ba.vy * dt;
      if (ba.hitFlash > 0) ba.hitFlash -= dt;
    }
    for (const hazard of this.hazards) {
      hazard.y += hazard.vy * dt;
      hazard.hitFlash = Math.max(0, hazard.hitFlash - dt);
    }
    for (const p of this.pickups) {
      p.y += p.vy * dt;
      p.bob += dt;
    }
  }

  private integrateMobs(dt: number): void {
    const lo = this.roadLeft, hi = this.roadRight;
    const squadX = this.cluster.centerX, footprint = clusterRadius(this.cluster.count) * 0.8;
    // While a convoy is being escorted the enemy is after it, not the squad: packs hold their lanes.
    const hunting = !this.objectives.some(o => o.kind === 'escort' && !o.completed && !o.failed);
    for (const m of this.mobs) {
      if (!m.alive) continue;
      m.age += dt;
      let speed = m.vy * (m.slowTimer > 0 ? m.slowFactor : 1) * (m.hasteTimer > 0 ? 1.35 : 1);
      if (m.kind === 'charger') {
        if (m.state === 'advance' && m.y >= m.triggerY) {
          m.state = 'windup'; m.timer = 0.9;
          this.audioEvents.push('warning');
        }
        if (m.state === 'windup') {
          speed = 0; m.timer -= dt;
          if (m.timer <= 0) { m.state = 'rush'; this.audioEvents.push('charge'); }
        } else if (m.state === 'rush') speed = (430 + this.scrollSpeed) * (m.slowTimer > 0 ? 0.8 : 1);
      } else if (m.kind === 'totem') {
        m.timer -= dt;
        if (m.timer <= 0) {
          m.timer = 3;
          this.fx.ring(m.x, m.y, 150, '#ffe07a');
          this.audioEvents.push('totem');
          for (const other of this.mobs) {
            if (other === m || !other.alive || other.kind === 'totem') continue;
            if ((other.x - m.x) ** 2 + (other.y - m.y) ** 2 < 150 * 150) other.hasteTimer = 1.5;
          }
        }
      }
      m.y += speed * dt;
      if (m.pathAmp) m.x = clamp(m.pathX + Math.sin(m.pathK * m.y + m.pathPhase) * m.pathAmp, lo + m.radius, hi - m.radius);
      else {
        if (m.kind === 'runner') m.x += Math.sin(this.time * 3 + m.phase) * 48 * dt;
        // The pack closes on the squad: each body picks its own spot in the
        // formation's footprint, so a horde surrounds rather than stacks.
        const seek = mobInfo(m.kind).seek;
        if (hunting && seek > 0 && m.y > 90 && m.vxTimer <= 0) {
          const goal = squadX + Math.sin(m.phase * 7.3) * footprint;
          m.x += clamp(goal - m.x, -seek * dt, seek * dt) * (m.slowTimer > 0 ? m.slowFactor : 1);
        }
        m.x = clamp(m.x, lo + m.radius, hi - m.radius);
      }
      if (m.vxTimer > 0) {
        m.vxTimer -= dt;
        m.x = clamp(m.x + m.vx * dt, lo + m.radius, hi - m.radius);
      }
      if (m.slowTimer > 0) m.slowTimer -= dt;
      if (m.hasteTimer > 0) m.hasteTimer -= dt;
      if (m.hitFlash > 0) m.hitFlash -= dt;
      if (m.burnTimer > 0 && m.age % 0.1 < dt) this.fx.ember(m.x, m.y, '#ffb25c');
    }
  }

  // ---- collisions --------------------------------------------------------

  private collideBullets(): void {
    // Resolve the first visible surface along the shot before anything behind
    // it. Piercing rounds keep their target set until recycled.
    const T = this.hitT, K = this.hitK, D = this.hitD, X = this.hitX;
    const mobs = this.mobs, bullets = this.bullets;
    for (let bi = 0; bi < bullets.length; bi++) {
      const b = bullets[bi];
      if (!b.alive) continue;
      const seen = b.hitTargets;
      const minX = b.px < b.x ? b.px : b.x, maxX = b.px < b.x ? b.x : b.px;
      const minY = b.py < b.y ? b.py : b.y, maxY = b.py < b.y ? b.y : b.py;
      let n = 0;
      for (let i = 0; i < mobs.length; i++) {
        const m = mobs[i];
        if (!m.alive) continue;
        const shielded = m.shieldHp > 0;
        const r = (shielded ? m.radius + 13 : m.radius) + b.radius, my = shielded ? m.y + 8 : m.y;
        if (my < minY - r || my > maxY + r || m.x < minX - r || m.x > maxX + r || seen.has(m)) continue;
        if (segCircleHit(b.px, b.py, b.x, b.y, m.x, my, r)) { T[n] = m; K[n] = HIT_MOB; D[n] = Math.hypot(m.x - b.px, my - b.py); n++; }
      }
      const boss = this.boss;
      if (boss && boss.state !== 'dead' && boss.y >= 90 && !seen.has(boss)
        && segAABBHit(b.px, b.py, b.x, b.y, boss.x - boss.halfWidth, boss.y - boss.halfHeight, boss.x + boss.halfWidth, boss.y + boss.halfHeight)) {
        T[n] = boss; K[n] = HIT_BOSS; D[n] = Math.hypot(boss.x - b.px, boss.y - b.py); n++;
      }
      for (const mini of this.miniBosses) {
        if (mini.state === 'dead' || seen.has(mini)) continue;
        if (segAABBHit(b.px, b.py, b.x, b.y, mini.x - mini.halfWidth, mini.y - mini.halfHeight, mini.x + mini.halfWidth, mini.y + mini.halfHeight)) {
          T[n] = mini; K[n] = HIT_BOSS; D[n] = Math.hypot(mini.x - b.px, mini.y - b.py); n++;
        }
      }
      for (const ba of this.barrels) if (ba.alive && !seen.has(ba) && segAABBHit(b.px, b.py, b.x, b.y, ba.x - 28, ba.y - 28, ba.x + 28, ba.y + 28)) {
        T[n] = ba; K[n] = HIT_BARREL; D[n] = Math.hypot(ba.x - b.px, ba.y - b.py); n++;
      }
      for (const g of this.gates) if (!g.consumed && g.subtype === 'charge' && g.projectedGain() < g.cap && !seen.has(g)
        && segAABBHit(b.px, b.py, b.x, b.y, g.x - g.width / 2, g.y - 13, g.x + g.width / 2, g.y + 13)) {
        T[n] = g; K[n] = HIT_GATE; D[n] = Math.hypot(g.x - b.px, g.y - b.py); n++;
      }
      for (const h of this.hazards) if (h.alive && !seen.has(h) && segAABBHit(b.px, b.py, b.x, b.y, h.x - h.width / 2, h.y - 22, h.x + h.width / 2, h.y + 22)) {
        T[n] = h; K[n] = HIT_HAZARD; D[n] = Math.hypot(h.x - b.px, h.y - b.py); n++;
      }
      for (const signal of this.signals) if (!signal.completed && !seen.has(signal)
        && segAABBHit(b.px, b.py, b.x, b.y, signal.x - signal.width / 2, signal.y - 18, signal.x + signal.width / 2, signal.y + 18)) {
        T[n] = signal; K[n] = HIT_SIGNAL; D[n] = Math.hypot(signal.x - b.px, signal.y - b.py); n++;
      }
      for (const objective of this.objectives) if (objective.kind === 'rescue' && !objective.completed && !objective.failed && !seen.has(objective)
        && segAABBHit(b.px, b.py, b.x, b.y, objective.x - objective.width / 2, objective.y - 22, objective.x + objective.width / 2, objective.y + 22)) {
        T[n] = objective; K[n] = HIT_OBJECTIVE; D[n] = Math.hypot(objective.x - b.px, objective.y - b.py); n++;
      }
      for (const wall of this.walls) {
        if (!wall.alive || maxY < wall.y - 6 || minY > wall.y + 6) continue;
        const dy = b.y - b.py, t = dy === 0 ? 0 : clamp((wall.y - b.py) / dy, 0, 1), hx = b.px + (b.x - b.px) * t;
        if (wall.blocks(hx)) { T[n] = wall; K[n] = HIT_WALL; D[n] = Math.abs(wall.y - b.py); X[n] = hx; n++; }
      }
      if (n === 0) continue;
      // nearest first; n is almost always 1–3
      for (let i = 1; i < n; i++) {
        const t = T[i], k = K[i], d = D[i], x = X[i];
        let j = i - 1;
        while (j >= 0 && D[j] > d) { T[j + 1] = T[j]; K[j + 1] = K[j]; D[j + 1] = D[j]; X[j + 1] = X[j]; j--; }
        T[j + 1] = t; K[j + 1] = k; D[j + 1] = d; X[j + 1] = x;
      }
      for (let i = 0; i < n && b.alive; i++) {
        const target = T[i];
        seen.add(target);
        switch (K[i]) {
          case HIT_WALL: {
            const wall = target as Wall;
            wall.hitFlash = 0.08;
            this.fx.spark(X[i], wall.y, '#b9a4ff', 2);
            b.alive = false;
            break;
          }
          case HIT_SIGNAL: {
            const signal = target as SignalTarget;
            if (!signal.requiresOverdrive || this.overdriveTimer > 0) {
              signal.accum += b.damage * (this.doctrine === 'engineer' ? 1.3 : 1);
              signal.hitFlash = 0.1;
              if (signal.progress >= 1) {
                signal.completed = true; this.tallies.signalsCompleted++;
                this.discoveryEvents.push(signal.id);
                this.fx.ring(signal.x, signal.y, 85, '#9affe8');
                this.floater(signal.x, signal.y, 'SIGNAL LINKED', '#a5ffeb');
                this.audioEvents.push('chain');
              }
            } else if (signal.hitFlash <= 0) {
              signal.hitFlash = 1;
              this.floater(signal.x, signal.y, 'NEEDS OVERDRIVE', '#a5e6ff');
            }
            b.alive = false;
            break;
          }
          case HIT_OBJECTIVE: {
            const objective = target as FieldObjective;
            objective.hp = Math.max(0, objective.hp - b.damage);
            objective.progress = 1 - objective.hp / Math.max(1, objective.maxHp);
            objective.hitFlash = 0.1;
            if (objective.hp <= 0) this.completeObjective(objective);
            b.alive = false;
            break;
          }
          case HIT_GATE: {
            const gate = target as Gate;
            const wasBroken = gate.isBroken();
            gate.accum += b.damage * (this.doctrine === 'engineer' ? 1.3 : 1);
            this.fx.spark(b.x, gate.y, '#77edff', 2);
            if (!wasBroken && gate.isBroken()) { this.fx.ring(gate.x, gate.y, gate.width * 0.7, '#7dffc8'); this.audioEvents.push('gate'); }
            b.alive = false;
            break;
          }
          case HIT_HAZARD: {
            const h = target as Hazard;
            h.hp -= b.damage; h.hitFlash = 0.08;
            this.fx.spark(b.x, h.y + 14, '#ffd9a0', 2);
            if (h.hp <= 0) {
              h.alive = false;
              this.tallies.hazardsCleared++;
              if (h.kind === 'mine') this.explodeAt(h.x, h.y, 125, 50);
              else { this.fx.burst(h.x, h.y, '#99b2c5', 12, 1.2); this.fx.decal(h.x, h.y, 60, 'scorch', '#0b141c'); }
              this.audioEvents.push('boom');
            }
            b.alive = false;
            break;
          }
          case HIT_BARREL: {
            const ba = target as Barrel;
            ba.hp -= b.damage; ba.hitFlash = 0.1;
            this.fx.spark(b.x, ba.y + 16, '#ffd17a', 2);
            if (ba.hp <= 0) {
              ba.alive = false;
              this.pickups.push(new Pickup(ba.x, ba.y, ba.vy, ba.drops));
              this.fx.burst(ba.x, ba.y, '#ffd17a', 10);
              this.audioEvents.push('pickup');
            }
            b.alive = false;
            break;
          }
          default: {
            const t = target as CombatTarget;
            if (b.explodeRadius > 0) {
              this.explodeAt(t.x, t.y, b.explodeRadius, b.damage, b);
              b.alive = false;
              break;
            }
            if (t instanceof Mob && t.shieldHp > 0) {
              // The barrier soaks direct fire. Blasts and reactions go around it.
              t.shieldHp -= b.damage; t.hitFlash = 0.05;
              this.fx.spark(b.x, t.y + t.radius + 8, '#9fd6ff', 2);
              if (t.shieldHp <= 0) {
                t.shieldHp = 0;
                this.fx.ring(t.x, t.y + 8, 46, '#bfe6ff', true);
                this.fx.burst(t.x, t.y + 14, '#bfe6ff', 8, 1.1);
                this.audioEvents.push('shieldbreak');
              }
            } else {
              this.hitPrimary(t, b);
              this.fx.spark(b.x, t instanceof Mob ? t.y + t.radius * 0.6 : b.y, b.color, t instanceof Mob ? 2 : 3);
            }
            if (b.pierce > 0) b.pierce--;
            else b.alive = false;
          }
        }
      }
    }
  }

  private registerKill(target?: CombatTarget): void {
    const info = target instanceof Mob ? mobInfo(target.kind) : null;
    this.kills++;
    this.combo++;
    this.comboTimer = 3;
    this.comboPulse = 0.22;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.score += (info?.score ?? 10) * Math.min(5, 1 + Math.floor(this.combo / 10));
    this.energy = Math.min(100, this.energy + (info?.energy ?? 1.4) * this.runMods.rechargeMult);
    if (target && target.burnTimer > 0 && this.hasUpgrade('harvest') && this.heatPayouts < 4) {
      this.heatPayouts++;
      this.energy = Math.min(100, this.energy + 3);
    }
    // Salvage accrues by bounty: hordes pay a little each, heavies pay more.
    this.coinAccum += info?.bounty ?? 1 / 3;
    while (this.coinAccum >= 1) {
      this.coinAccum -= 1;
      this.addCoins(1);
      this.audioEvents.push('coin');
      if (target) this.fx.drop(target.x, target.y, 'coin', VIRTUAL.width - 60, 97);
    }
    if (this.combo % 25 === 0 && this.combo <= 50) {
      this.addCoins(1); this.audioEvents.push('chain');
      this.fx.text(VIRTUAL.width / 2, 222, `${this.combo} CHAIN  +1 ◈`, '#ffe0a6', 17); // under the chain meter, clear of the squad
    }
  }

  hasUpgrade(id: string): boolean { return this.takenUpgrades.includes(id); }

  /** Visit every living enemy that can currently be damaged. */
  forEachTarget(visit: (target: CombatTarget) => void): void {
    for (const m of this.mobs) if (m.alive) visit(m);
    for (const mini of this.miniBosses) if (mini.state !== 'dead') visit(mini);
    if (this.boss && this.boss.state !== 'dead' && this.boss.y >= 90) visit(this.boss);
  }

  private combatTargets(): CombatTarget[] {
    const out: CombatTarget[] = [];
    this.forEachTarget(target => out.push(target));
    return out;
  }

  targetAlive(target: CombatTarget): boolean {
    return target instanceof Mob ? target.alive : target.state !== 'dead';
  }

  private hitPrimary(target: CombatTarget, bullet: Bullet): void {
    if (!this.targetAlive(target)) return;
    if (!bullet.primary) { this.damageTarget(target, bullet.damage, 'echo'); return; }
    const wasBrittle = target.brittleTimer > 0;
    const wasMarked = target.markedTimer > 0;
    let damage = bullet.damage * (wasMarked ? 1.12 : 1) * (wasBrittle ? 1.35 : 1);
    if (target instanceof Mob && target.kind === 'armored' && !bullet.explodeRadius) damage *= 0.7;
    if (wasBrittle) { target.brittleTimer = 0; target.chillStacks = 0; }
    target.primaryHits++;
    if (bullet.slowMs > 0) {
      target.slowTimer = Math.max(target.slowTimer, bullet.slowMs / 1000);
      target.slowFactor = bullet.slowFactor;
      target.chillStacks = Math.min(3, target.chillStacks + 1);
      if (this.hasUpgrade('brittle') && target.chillStacks >= 3) target.brittleTimer = 2.5;
    }
    const markEvery = this.hasUpgrade('tracer') ? 8 : this.hasUpgrade('echo') || this.specialist === 'spotter' ? 12 : 0;
    if (markEvery && target.primaryHits % markEvery === 0) {
      if (target.markedTimer <= 0) this.audioEvents.push('mark');
      target.markedTimer = 3;
    }
    if (bullet.burnDuration > 0) {
      if (target.burnTimer <= 0) this.audioEvents.push('ignite');
      target.burnTimer = Math.max(target.burnTimer, bullet.burnDuration);
      target.burnDamage = Math.max(target.burnDamage, bullet.burnDamage);
    }
    this.damageTarget(target, damage, bullet.explodeRadius > 0 ? 'blast' : 'primary');

    // Reactions deal secondary damage directly. They never call hitPrimary,
    // apply statuses, spawn new reactions or recursively explode mines.
    if (target.reactionCooldown > 0 || this.reactionBudget <= 0) return;
    if (wasBrittle && this.hasUpgrade('shatter')) {
      target.reactionCooldown = 0.4; this.reactionBudget--;
      this.audioEvents.push('shatter');
      this.fx.ring(target.x, target.y, 85, '#b9efff', true);
      this.fx.burst(target.x, target.y, '#d9f8ff', 6, 1.2);
      let hit = 0;
      for (const other of this.combatTargets()) {
        if (other === target || hit >= 8 || Math.hypot(other.x - target.x, other.y - target.y) >= 95) continue;
        hit++;
        this.damageTarget(other, bullet.damage * 0.8, 'shatter');
      }
    } else if (wasMarked && this.hasUpgrade('echo')) {
      target.reactionCooldown = 0.35; this.reactionBudget--;
      let nearby: CombatTarget | null = null, best = 230;
      this.forEachTarget(other => {
        if (other === target) return;
        const d = Math.hypot(other.x - target.x, other.y - target.y);
        if (d < best) { best = d; nearby = other; }
      });
      const relay = nearby as CombatTarget | null;
      if (relay) {
        this.damageTarget(relay, bullet.damage * 0.45, 'echo');
        this.fx.arc(target.x, target.y, relay.x, relay.y, '#e1b9ff', 2);
        this.fx.spark(relay.x, relay.y, '#e1b9ff', 2);
      } else if (this.targetAlive(target)) this.damageTarget(target, bullet.damage * 0.25, 'echo');
    }
  }

  damageTarget(target: CombatTarget, damage: number, source: DamageSource): void {
    if (!this.targetAlive(target) || damage <= 0) return;
    if (target instanceof Boss) {
      if (target.mini) this.damageMini(target, damage, source);
      else this.damageBoss(target, damage, source);
      return;
    }
    this.damageBySource[source] += Math.min(Math.max(0, target.hp), damage);
    target.hp -= damage; target.hitFlash = 0.08;
    if (mobInfo(target.kind).heavy) target.dmgAccum += damage;
    if (target.hp <= 0) {
      target.alive = false;
      this.onMobDeath(target);
      this.registerKill(target);
    }
  }

  /** Death effects and the kind-specific aftermath (chains, splits). */
  private onMobDeath(m: Mob): void {
    const info = mobInfo(m.kind);
    this.fx.ghost(m.x, m.y, m.vy, m.kind, info.size);
    this.fx.burst(m.x, m.y, info.blood, m.kind === 'swarm' ? 3 : info.heavy ? 11 : 6, info.heavy ? 1.25 : 1);
    if (m.kind !== 'swarm' || this.kills % 3 === 0) this.fx.decal(m.x, m.y, info.size * 0.55, 'splat', info.blood);
    this.audioEvents.push(info.heavy ? 'killHeavy' : 'kill');
    if (m.kind === 'volatile') {
      // Fuse: the swollen sac flashes, then detonates into its neighbours.
      this.blasts.push({ x: m.x, y: m.y, timer: 0.2, radius: 72, damage: m.blast, bossBlast: m.bossBlast, hurtSquad: true });
      this.fx.ring(m.x, m.y, 30, '#d8ff7a');
    } else if (m.kind === 'splitter' && !m.young) {
      for (const side of [-1, 1]) {
        const young = this.makeMob({ kind: 'swarm', hp: Math.max(2, m.maxHp * 0.2), contact: 1, speed: 0, radius: 10 }, m.x + side * 12, m.y, m.vy * 1.15);
        young.hp = young.maxHp = Math.max(2, m.maxHp * 0.2); // already scaled through the parent
        young.young = true; young.vx = side * 95; young.vxTimer = 0.5;
        this.mobs.push(young);
      }
      this.fx.ring(m.x, m.y, 44, '#b9a8ff');
      this.audioEvents.push('split');
    } else if (m.kind === 'totem') {
      this.fx.ring(m.x, m.y, 70, '#ffe07a', true);
    }
    if (info.heavy) this.shake = Math.max(this.shake, 5);
  }

  private updateStatuses(dt: number): void {
    const tick = (target: CombatTarget): void => {
      target.markedTimer = Math.max(0, target.markedTimer - dt);
      target.brittleTimer = Math.max(0, target.brittleTimer - dt);
      target.reactionCooldown = Math.max(0, target.reactionCooldown - dt);
      if (target.slowTimer <= 0 && target.brittleTimer <= 0) target.chillStacks = 0;
      if (target instanceof Boss) target.slowTimer = Math.max(0, target.slowTimer - dt);
      if (target.burnTimer > 0) {
        const burnTime = Math.min(dt, target.burnTimer);
        this.damageTarget(target, target.burnDamage * burnTime, 'burn');
        target.burnTimer = Math.max(0, target.burnTimer - dt);
        if (target.burnTimer <= 0) target.burnDamage = 0;
      }
      // Heavy targets report their damage as one readable number per beat.
      if (target.dmgAccum > 0) {
        target.dmgTimer -= dt;
        if (target.dmgTimer <= 0) {
          const value = Math.round(target.dmgAccum);
          if (value >= 1) {
            const big = target instanceof Boss;
            const f = this.fx.text(target.x + (this.fx.floaters.length % 3 - 1) * (big ? 46 : 12), target.y - (big ? 30 : 26), String(value), big ? '#ffe9b0' : '#ffffff', big ? 19 : 14);
            f.life = f.max = 0.6; f.vy = -70;
          }
          target.dmgAccum = 0; target.dmgTimer = target instanceof Boss ? 0.32 : 0.4;
        }
      }
    };
    for (let i = 0; i < this.mobs.length; i++) { const m = this.mobs[i]; if (m.alive) tick(m); }
    for (const mini of this.miniBosses) if (mini.state !== 'dead') tick(mini);
    if (this.boss && this.boss.state !== 'dead' && this.boss.y >= 90) tick(this.boss);
  }

  private updateSpecialist(dt: number): void {
    if (this.doctrine === 'balanced') return;
    const wanted = this.cluster.count >= 18;
    this.specialist = wanted ? this.doctrine === 'runner' ? 'spotter' : this.doctrine === 'bastion' ? 'warden' : 'technician' : 'none';
    for (const troop of this.cluster.troops) troop.specialist = 'none';
    if (wanted && this.cluster.troops.length) this.cluster.troops[0].specialist = this.specialist;
    if (wanted && !this.promotedSpecialist) {
      this.promotedSpecialist = true;
      this.floater(this.cluster.centerX, this.cluster.y - 60, this.specialist.toUpperCase() + ' READY', '#ffe0a0');
      this.audioEvents.push('chain');
    }
    if (this.specialist === 'warden') {
      this.specialistTimer -= dt;
      if (this.specialistTimer <= 0) { this.shield = true; this.specialistTimer = 14; }
    }
  }

  private completeObjective(objective: FieldObjective): void {
    if (objective.completed || objective.failed) return;
    objective.completed = true; objective.progress = 1;
    this.tallies.objectivesCompleted++;
    this.discoveryEvents.push(objective.id);
    this.floater(objective.x, objective.y - 24, objective.kind === 'rescue' ? 'CREW RESCUED' : 'CONVOY SAFE', '#afffd7');
    this.audioEvents.push('chain'); this.fx.ring(objective.x, objective.y, 90, '#afffd7');
    if (objective.kind === 'rescue') this.addTroops(3);
  }

  private failObjective(objective: FieldObjective): void {
    if (objective.completed || objective.failed) return;
    objective.failed = true; this.tallies.objectivesFailed++;
    this.floater(objective.x, objective.y - 24, 'OBJECTIVE LOST', '#ff9c8b');
    this.audioEvents.push('warning');
  }

  private updateObjectives(dt: number): void {
    for (const signal of this.signals) { signal.y += signal.vy * dt; signal.hitFlash = Math.max(0, signal.hitFlash - dt); }
    for (const objective of this.objectives) {
      objective.hitFlash = Math.max(0, objective.hitFlash - dt);
      if (objective.completed || objective.failed) { objective.y += this.scrollSpeed * dt; continue; }
      objective.y = Math.min(630, objective.y + this.scrollSpeed * dt);
      if (objective.kind === 'rescue') {
        if (objective.duration > 0) {
          objective.remaining -= dt;
          if (objective.remaining <= 0) this.failObjective(objective);
        }
        continue;
      }
      // The convoy's announced duration begins once it reaches its escort lane.
      if (objective.y < 630) continue;
      objective.remaining = Math.max(0, objective.remaining - dt);
      objective.progress = 1 - objective.remaining / Math.max(0.001, objective.duration);
      for (const mob of this.mobs) {
        if (!mob.alive || Math.abs(mob.y - objective.y) > mob.radius + 24 || Math.abs(mob.x - objective.x) > objective.width / 2 + mob.radius) continue;
        objective.hp = Math.max(0, objective.hp - mob.contact); mob.alive = false; objective.hitFlash = 0.15;
      }
      if (objective.hp <= 0) this.failObjective(objective);
      else if (objective.remaining <= 0) this.completeObjective(objective);
    }
  }

  private updateMobAttacks(dt: number): void {
    for (const mob of this.mobs) {
      if (!mob.alive || mob.kind !== 'shooter' || mob.y < 180 || mob.y > 670) continue;
      if (mob.shotWindup > 0) {
        mob.shotWindup -= dt;
        if (mob.shotWindup <= 0) {
          const travel = 1.25;
          this.enemyShots.push(new EnemyShot(mob.x, mob.y, (mob.aimX - mob.x) / travel,
            (this.cluster.y - mob.y) / travel, 'bolt', 2 + Math.ceil(this.cluster.count * 0.025), 7, 19, false, '#e6acff', 'Shooter aimed bolt'));
          mob.fireTimer = 2.6;
          this.audioEvents.push('enemyShot');
        }
      } else {
        mob.fireTimer -= dt;
        if (mob.fireTimer <= 0) { mob.shotWindup = 0.65; mob.aimX = this.cluster.centerX; }
      }
    }
  }

  damageBoss(boss: Boss, dmg: number, source: DamageSource = 'primary'): void {
    if (boss.state === 'dead') return;
    this.damageBySource[source] += Math.min(Math.max(0, boss.hp), dmg);
    boss.hp -= dmg;
    boss.hitFlash = 0.08;
    boss.dmgAccum += dmg;
    if (boss.hp <= 0) {
      boss.state = 'dead';
      boss.deathTimer = 1.2;
      endBossSignature(this, boss);
      this.bigExplosion(boss.x, boss.y);
      this.audioEvents.push('victory');
      this.addCoins(12);
      for (let i = 0; i < 12; i++) this.fx.drop(boss.x + (i - 6) * 14, boss.y, 'coin', VIRTUAL.width - 60, 97);
      this.tallies.bossKills++;
      this.hitStop = 0.09; this.slowMo = 1.1; this.fx.flash = 0.6;
      // the fight is over: clear whatever was still in the air
      this.enemyShots.length = 0; this.strikes.length = 0; this.strikeQueue.length = 0; this.storms.length = 0; this.deferred.length = 0;
      this.registerKill(boss);
    }
  }

  damageMini(mb: Boss, dmg: number, source: DamageSource = 'primary'): void {
    if (mb.state === 'dead') return;
    this.damageBySource[source] += Math.min(Math.max(0, mb.hp), dmg);
    mb.hp -= dmg;
    mb.hitFlash = 0.08;
    mb.dmgAccum += dmg;
    if (mb.hp <= 0) {
      mb.state = 'dead';
      mb.deathTimer = 0.8;
      this.bigExplosion(mb.x, mb.y);
      this.addCoins(4);
      for (let i = 0; i < 4; i++) this.fx.drop(mb.x + (i - 2) * 16, mb.y, 'coin', VIRTUAL.width - 60, 97);
      this.energy = Math.min(100, this.energy + 25);
      this.audioEvents.push('boom');
      this.tallies.bossKills++;
      this.hitStop = Math.max(this.hitStop, 0.05);
      this.registerKill(mb);
    }
  }

  // Mid-bosses: flow down toward the player, telegraph + smash when close, die
  // like a tough enemy (no win condition, no spawn-clock freeze).
  private updateMiniBosses(dt: number): void {
    if (this.miniBosses.length === 0) return;
    const c = this.cluster;
    const holdY = c.y - 430; // hover line above the player
    for (const mb of this.miniBosses) {
      mb.anim += dt; mb.intro += dt;
      if (mb.hitFlash > 0) mb.hitFlash -= dt;
      if (mb.smashAnim > 0) mb.smashAnim = Math.max(0, mb.smashAnim - dt * 3);
      if (mb.state === 'dead') {
        mb.deathTimer -= dt;
        continue;
      }
      if (mb.retreating) {
        mb.y -= 300 * dt; // give up and fly off the top
        continue;
      }
      mb.life -= dt;
      if (mb.life <= 0) {
        mb.retreating = true;
        continue;
      }
      // descend to the hover line, then hold and harass from range
      if (mb.y < holdY) mb.y = Math.min(holdY, mb.y + mb.flowSpeed * this.mobSpeedScale * dt);

      if (mb.windupTimer > 0) {
        mb.windupTimer -= dt;
        if (mb.windupTimer <= 0) {
          this.doThrow(mb);
          mb.smashTimer = mb.smashInterval;
        }
      } else {
        this.trackPlayer(mb, dt, 90); // slow lateral follow
        if (mb.y >= holdY - 8) {
          mb.smashTimer -= dt;
          if (mb.smashTimer <= 0) this.startWindup(mb);
        }
      }
    }
    this.miniBosses = this.miniBosses.filter(
      (mb) => !(mb.state === 'dead' && mb.deathTimer <= 0) && mb.y > -180,
    );
  }

  // A mid-boss lobs a projectile (or burst) at the locked aim. Flavor by archetype.
  private doThrow(mb: Boss): void {
    mb.smashAnim = 1; // throw recoil
    this.audioEvents.push('enemyShot');
    const tx = mb.aimX;
    const ty = this.cluster.y;
    const sx0 = mb.x;
    const sy0 = mb.y + mb.halfHeight * 0.4;
    const launch = (
      kind: 'bomb' | 'bolt' | 'slug',
      dmg: number,
      radius: number,
      impact: number,
      explode: boolean,
      travel: number,
      vxJitter = 0,
    ): void => {
      const vx = (tx - sx0) / travel + vxJitter;
      const vy = (ty - sy0) / travel;
      this.enemyShots.push(new EnemyShot(sx0, sy0, vx, vy, kind, dmg, radius, impact, explode, mb.bodyColor, mb.name + (kind === 'bomb' ? ' bomb' : ' volley')));
    };
    if (mb.archetype === 'bomber') {
      launch('bomb', Math.max(5, Math.ceil(this.cluster.count * 0.08)), 12, 58, true, 1.0); // slow, big splash
    } else if (mb.archetype === 'spitter') {
      launch('bolt', 2, 6, 14, false, 0.5); // fast, precise
    } else {
      for (let i = -1; i <= 1; i++) launch('slug', 2, 5, 16, false, 0.72, i * 60); // 3-shot spread
    }
  }

  private updateEnemyShots(dt: number): void {
    if (this.enemyShots.length === 0) return;
    const c = this.cluster;
    const cr = clusterRadius(c.count);
    for (const sh of this.enemyShots) {
      if (!sh.alive) continue;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.spin += dt * 8;
      const escort = this.objectives.find(o => o.kind === 'escort' && !o.completed && !o.failed && o.y >= 630
        && Math.abs(sh.y - o.y) < sh.radius + 22 && Math.abs(sh.x - o.x) < o.width / 2 + sh.radius);
      if (escort) {
        escort.hp = Math.max(0, escort.hp - sh.damage); escort.hitFlash = 0.15; sh.alive = false;
        if (escort.hp <= 0) this.failObjective(escort);
        this.fx.spark(sh.x, sh.y, '#ffa78a');
        continue;
      }
      if (sh.y >= c.y - cr * 0.5) {
        // impact on the player's lane
        const reach = sh.impactRadius + (sh.explode ? cr * 0.3 : 0);
        if (Math.abs(c.centerX - sh.x) < reach) {
          this.removeTroops(sh.damage, sh.source);
          this.shake = Math.max(this.shake, sh.explode ? 12 : 6);

        } else if (Math.abs(c.centerX - sh.x) < reach + 40 && this.overdriveTimer <= 0 && this.hurtTimer === 0 && this.dodgeGrace === 0) {
          const charge = this.doctrine === 'runner' ? 7 : 4;
          this.dodges++; this.dodgeGrace = 0.75; this.energy = Math.min(100, this.energy + charge); this.score += 25;
          this.audioEvents.push('dodge');
          this.floater(c.centerX, c.y - 63, 'CLOSE CALL +' + charge + ' ENERGY', '#b7e7f4');
          this.floaters[this.floaters.length - 1].size = 15;
        }
        if (sh.explode) {
          this.fx.explosion(sh.x, c.y, 58);
          this.audioEvents.push('boom');
        } else {
          this.fx.spark(sh.x, c.y, sh.color, 5);
        }
        sh.alive = false;
      } else if (sh.y > VIRTUAL.height + 30 || sh.x < -50 || sh.x > VIRTUAL.width + 50) {
        sh.alive = false;
      }
    }
    this.enemyShots = this.enemyShots.filter((s) => s.alive);
  }

  // Area damage for explosive bullets (rocket) and mines.
  explodeAt(x: number, y: number, radius: number, damage: number, primary?: Bullet): void {
    this.fx.explosion(x, y, radius);
    this.audioEvents.push('boom');
    // Bounded by the starting length: anything born from this blast (splitter young) is spared it.
    for (let i = 0, count = this.mobs.length; i < count; i++) {
      const m = this.mobs[i];
      if (!m.alive) continue;
      const rr = radius + m.radius;
      if ((m.x - x) ** 2 + (m.y - y) ** 2 <= rr * rr) {
        if (primary) this.hitPrimary(m, primary);
        else this.damageTarget(m, damage, 'blast');
        this.shove(m, x, y, radius);
      }
    }
    const boss = this.boss;
    if (boss && boss.state !== 'dead' && boss.y >= 90) {
      if (Math.hypot(boss.x - x, boss.y - y) <= radius + boss.halfWidth) {
        if (primary) this.hitPrimary(boss, primary);
        else this.damageBoss(boss, damage, 'blast');
      }
    }
    for (const mb of this.miniBosses) {
      if (mb.state === 'dead') continue;
      if (Math.hypot(mb.x - x, mb.y - y) <= radius + mb.halfWidth) {
        if (primary) this.hitPrimary(mb, primary);
        else this.damageMini(mb, damage, 'blast');
      }
    }
    this.shake = Math.max(this.shake, 9);
  }

  /** A blast scatters whatever survives it: light bodies fly, heavies barely move. */
  shove(m: Mob, x: number, y: number, radius: number): void {
    if (!m.alive || m.kind === 'totem' || m.pathAmp) return;
    const dx = m.x - x, dy = m.y - y, d = Math.hypot(dx, dy) || 1;
    const push = (1 - Math.min(1, d / (radius + m.radius))) * (mobInfo(m.kind).heavy ? 7 : 20) + 4;
    m.x = clamp(m.x + dx / d * push, this.roadLeft + m.radius, this.roadRight - m.radius);
    m.y -= Math.max(0, push * 0.7 - (dy > 0 ? push * 0.4 : 0)); // mostly back up the road
    m.hitFlash = 0.1;
  }

  private collideCluster(): void {
    const c = this.cluster;
    const cr = clusterRadius(c.count);
    const cy = c.y;
    const gateHalfH = CONFIG.gate.height / 2;

    for (const h of this.hazards) {
      if (!h.alive) continue;
      if (Math.abs(h.y - cy) < cr * 0.65 + 20 && Math.abs(h.x - c.centerX) < h.width / 2 + cr * 0.55) {
        h.alive = false;
        this.removeTroops(Math.max(h.damage, Math.ceil(c.count * 0.12)), h.kind === 'mine' ? 'Mine blast' : 'Barricade collision');
        if (h.kind === 'mine') this.fx.explosion(h.x, h.y, 70); else this.fx.burst(h.x, h.y, '#ff9a78', 12, 1.2);
        this.shake = Math.max(this.shake, 9);
      }
    }
    // gates -> absorb troops
    for (const g of this.gates) {
      if (g.consumed) continue;
      if (Math.abs(g.y - cy) < cr + gateHalfH && Math.abs(g.x - c.centerX) < g.width / 2) {
        g.consumed = true;
        this.tallies.gatesTaken++;
        if (g.choiceId) for (const other of this.gates) {
          if (other.choiceId === g.choiceId) other.consumed = true;
        }
        if (g.subtype === 'bump' || g.subtype === 'charge') {
          const rawGain = g.multiplier > 1 ? Math.floor(c.count * (g.multiplier - 1)) : g.projectedGain();
          const gain = Math.min(CONFIG.player.globalTroopCap - c.count, this.doctrine === 'engineer' ? Math.max(rawGain > 0 ? 1 : 0, Math.floor(rawGain * 0.85)) : rawGain);
          if (gain > 0) {
            this.addTroops(gain);
            this.floater(g.x, g.y - 10, '+' + gain, '#9bff66');
            this.troopGainBurst(c.centerX, cy, gain);
            this.audioEvents.push('recruit');
          }
        } else this.applyGate(g);
      }
    }

    // pickups -> open the keep/grab choice menu (pauses the run)
    for (const p of this.pickups) {
      if (!p.alive) continue;
      if (Math.abs(p.y - cy) < cr + 16 && Math.abs(p.x - c.centerX) < cr + 16) {
        p.alive = false;
        this.pendingWeaponId = p.weaponId;
        this.choiceSelection = 1; // default highlight on "grab"
        this.status = 'weaponChoice';
        return; // freeze the rest of this frame's cluster collisions
      }
    }

    // mobs -> contact removes troops
    for (const m of this.mobs) {
      if (!m.alive || m.contact <= 0) continue;
      // A ram has to hit the core of the formation, so even a huge squad can sidestep it.
      const reach = m.kind === 'charger' ? cr * 0.6 : cr;
      if (m.y > cy - cr && m.y < cy + cr + 24 && Math.abs(m.x - c.centerX) < reach + m.radius) {
        m.alive = false;
        this.removeTroops(m.contact, m.kind === 'runner' ? 'Runner contact' : m.kind === 'armored' ? 'Armored enemy contact'
          : m.kind === 'charger' ? 'Ram charge' : m.kind === 'volatile' ? 'Volatile contact' : 'Enemy contact');
        this.fx.burst(m.x, m.y, '#ffffff', 6);
        if (m.kind === 'volatile') this.blasts.push({ x: m.x, y: m.y, timer: 0, radius: 72, damage: m.blast, bossBlast: 0, hurtSquad: false });
        this.shake = Math.max(this.shake, m.kind === 'charger' ? 11 : 6);
      }
    }
  }

  /** Non-recruit gates: each one is a trade against the gate beside it. */
  private applyGate(g: Gate): void {
    const c = this.cluster;
    switch (g.subtype) {
      case 'energy':
        this.energy = Math.min(100, this.energy + g.value);
        this.floater(g.x, g.y - 10, `+${g.value} ENERGY`, '#8cf2ff');
        this.fx.fountain(c.centerX, c.y, '#8cf2ff', 14);
        this.audioEvents.push('pickup');
        break;
      case 'shield':
        if (!this.shield) { this.shield = true; this.floater(g.x, g.y - 10, 'SHIELD UP', '#a9c8ff'); }
        else { this.addTroops(g.value); this.floater(g.x, g.y - 10, '+' + g.value, '#9bff66'); }
        this.fx.ring(c.centerX, c.y, 90, '#a9c8ff', true);
        this.audioEvents.push('upgrade');
        break;
      case 'invest': {
        // Send a detachment ahead; it returns with reinforcements. Not a casualty.
        const cost = Math.min(g.value, c.count - 1);
        if (cost >= 1) {
          c.count -= cost; this.syncTroopArray();
          this.investments.push({ timer: g.delay, total: g.delay, payout: Math.round(g.payout * cost / Math.max(1, g.value)) });
          this.floater(g.x, g.y - 10, `−${cost} DISPATCHED`, '#ffd28a');
          this.audioEvents.push('invest');
        }
        break;
      }
      case 'barrage': {
        let marked = 0;
        this.forEachTarget(target => {
          if (target.y < 0) return;
          this.damageTarget(target, target instanceof Boss ? g.value * 3 : g.value, 'blast');
          if (marked++ < 9) this.fx.explosion(target.x, target.y, 46);
        });
        this.floater(g.x, g.y - 10, 'FIRE MISSION', '#ffb38a');
        this.fx.flash = Math.max(this.fx.flash, 0.3); this.shake = Math.max(this.shake, 14);
        this.audioEvents.push('barrage');
        break;
      }
      case 'boost':
        this.baseline.fireRate *= 1 + g.value / 100;
        this.floater(g.x, g.y - 10, `FIRE RATE +${g.value}%`, '#8ae0ff');
        this.fx.fountain(c.centerX, c.y, '#8ae0ff', 14);
        this.audioEvents.push('upgrade');
        break;
    }
  }

  // ---- boss --------------------------------------------------------------

  private updateBoss(dt: number): void {
    const boss = this.boss;
    if (!boss) return;
    if (boss.hitFlash > 0) boss.hitFlash -= dt;
    boss.anim += dt; boss.intro += dt;
    const legacy = boss.pattern === 'smash' || boss.pattern === 'charge' || boss.pattern === 'summon';
    if (!boss.enraged && boss.hp < boss.maxHp * 0.5 && boss.state === 'fighting') {
      boss.enraged = true;
      boss.smashInterval *= 0.72;
      this.floater(boss.x, boss.y - 80, 'PHASE II', '#ffb389');
      this.audioEvents.push('warning');
      this.fx.ring(boss.x, boss.y, 200, '#ff9b7c', true);
      this.shake = Math.max(this.shake, 10);
    }
    // The original three patterns answer phase II with an aimed barrage; the
    // chapter bosses escalate their own signature rule instead.
    if (legacy && boss.enraged && boss.state === 'fighting') {
      boss.barrageTimer -= dt;
      if (boss.barrageTimer <= 0) {
        for (let i = -1; i <= 1; i++) {
          const target = clamp(this.cluster.centerX + i * 100, this.roadLeft + 20, this.roadRight - 20);
          this.enemyShots.push(new EnemyShot(boss.x, boss.y + 50, (target - boss.x) / 1.7,
            (this.cluster.y - boss.y - 50) / 1.7, 'slug', Math.max(3, Math.ceil(this.cluster.count * 0.035)), 8, 22, false, '#ff987e', boss.name + ' phase II barrage'));
        }
        boss.barrageTimer = 3.6;
        this.audioEvents.push('enemyShot');
      }
    }
    if (boss.smashAnim > 0) boss.smashAnim = Math.max(0, boss.smashAnim - dt * 3);
    const c = this.cluster;

    if (boss.state === 'descending') {
      boss.y += CONFIG.boss.entrySpeed * dt;
      if (boss.y >= 170) {
        boss.y = 170;
        boss.state = 'fighting';
        startBossSignature(this, boss);
      }
    } else if (boss.state === 'fighting') {
      if (boss.pattern === 'charge' || boss.pattern === 'ravager') {
        this.bossCharge(boss, dt, c);
      } else {
        // every other pattern shares the slow creep + telegraphed smash
        const maxY = c.y - clusterRadius(c.count) - 30;
        boss.y = Math.min(legacy ? maxY : Math.min(maxY, 300), boss.y + CONFIG.boss.advanceSpeed * dt);
        if (boss.windupTimer > 0) {
          // committed: hold position, then slam at the locked aim
          boss.windupTimer -= dt;
          if (boss.windupTimer <= 0) {
            this.doSmash(boss);
            boss.smashTimer = boss.smashInterval;
          }
        } else {
          this.trackPlayer(boss, dt, 120); // drift toward the player, lagging
          boss.smashTimer -= dt;
          // Signature bosses never stack a slam on top of two live telegraphs.
          if (boss.smashTimer <= 0 && (legacy || telegraphCount(this) < (boss.pattern === 'tempest' ? 1 : 2))) this.startWindup(boss);
        }
        if (boss.pattern === 'summon') {
          boss.summonTimer -= dt;
          if (boss.summonTimer <= 0) {
            this.bossSummon(boss);
            boss.summonTimer = 4.5;
          }
        }
      }
      if (!legacy) updateBossSignature(this, boss, dt);
    } else if (boss.state === 'dead') {
      boss.deathTimer -= dt;
      if (boss.deathTimer > 0.25 && this.rng() < dt * 9) this.fx.explosion(boss.x + (this.rng() - 0.5) * 170, boss.y + (this.rng() - 0.5) * 120, 44);
      if (boss.deathTimer <= 0) this.status = this.objectiveProgress.complete ? 'won' : 'lost';
    }
  }

  // Charge pattern: hover + track the player, telegraph, then lunge at the
  // locked aim point and retreat.
  private bossCharge(boss: Boss, dt: number, c: Cluster): void {
    const reach = c.y - clusterRadius(c.count) - 10;
    if (boss.windupTimer > 0) {
      boss.windupTimer -= dt;
      if (boss.windupTimer <= 0) boss.lunging = true;
    } else if (boss.lunging) {
      // dive down and toward where the player was when it committed
      boss.x += clamp(boss.aimX - boss.x, -440 * dt, 440 * dt);
      boss.y += 760 * dt;
      if (boss.y >= reach) {
        boss.y = reach;
        this.doSmash(boss);
        boss.lunging = false;
        boss.smashTimer = boss.smashInterval;
      }
    } else {
      boss.y += (170 - boss.y) * damp(6, dt);
      this.trackPlayer(boss, dt, 150); // chase laterally between lunges
      boss.smashTimer -= dt;
      if (boss.smashTimer <= 0 && (boss.pattern === 'charge' || telegraphCount(this) < 2)) this.startWindup(boss);
    }
  }

  // Drift toward the player's x, capped so it lags (dodgeable, not a lock-on).
  trackPlayer(boss: Boss, dt: number, speed: number): void {
    const target = clamp(this.cluster.centerX, this.roadLeft + 24, this.roadRight - 24);
    boss.x += clamp(target - boss.x, -speed * dt, speed * dt);
  }

  // Begin a telegraphed attack: lock the aim onto the player's current x.
  private startWindup(boss: Boss): void {
    boss.windupTimer = boss.smashWindup;
    boss.aimX = this.cluster.centerX;
    this.audioEvents.push('windup');
  }

  // Summon pattern: periodically spawn a small wave of adds at the top.
  bossSummon(boss: Boss, kind: MobKind = 'grunt'): void {
    const n = 4 + Math.floor(this.rng() * 3);
    const hp = Math.max(6, Math.round(boss.maxHp * 0.004));
    for (let i = 0; i < n; i++) {
      const x = clamp(boss.x + rand(this.rng, -170, 170), this.roadLeft + 10, this.roadRight - 10);
      const y = CONFIG.scroll.spawnTopY - rand(this.rng, 0, 40);
      const vy = (this.scrollSpeed + 50) * this.mobSpeedScale;
      const mob = new Mob(x, y, vy, hp, 11, 1);
      mob.kind = kind;
      this.mobs.push(mob);
    }
    this.floater(boss.x, boss.y - boss.halfHeight - 10, 'SUMMON!', '#c77dff');
  }

  private doSmash(boss: Boss): void {
    const c = this.cluster;
    this.fx.ring(boss.aimX, c.y, boss.halfWidth * 1.2, '#ff9b7c', true);
    this.fx.decal(boss.aimX, c.y, boss.halfWidth * 1.1, 'scorch', '#0b141c');
    this.audioEvents.push('slam');
    boss.smashAnim = 1; // trigger the slam animation regardless of whether it lands
    this.shake = Math.max(this.shake, 8);
    // Targeted slam: hits the locked aim point. Dodge out of it during windup.
    const reach = boss.halfWidth * 0.85;
    if (Math.abs(c.centerX - boss.aimX) < reach) {
      this.removeTroops(Math.max(boss.smashPower, Math.ceil(c.count * 0.09 * (this.level.hazardScale ?? 1))), boss.name + (boss.pattern === 'charge' || boss.pattern === 'ravager' ? ' charge' : ' locked-lane slam'));
      this.shake = 14;
      this.fx.burst(boss.aimX, c.y, '#ffffff', 10);
    }
  }

  // ---- troop economy -----------------------------------------------------

  addTroops(n: number): void {
    this.cluster.count = Math.min(CONFIG.player.globalTroopCap, this.cluster.count + Math.floor(n));
    this.peakTroops = Math.max(this.peakTroops, this.cluster.count);
    this.syncTroopArray();
    this.troopGainPulse = 0.5;
  }

  removeTroops(n: number, cause = 'Enemy contact'): void {
    if (n <= 0 || this.hurtTimer > 0) return;
    n = Math.ceil(n * (this.difficulty === 'veteran' ? 1.25 : 1));
    if (this.overdriveProtected) {
      this.floater(this.cluster.centerX, this.cluster.y - 42, 'SHIELDED', '#7ce9ff');
      this.hurtTimer = 0.3;
      return;
    }
    this.hurtTimer = 0.65;
    // shield consumable absorbs the first hit entirely
    if (this.shield) {
      this.shield = false;
      this.floater(this.cluster.centerX, this.cluster.y - 36, 'BLOCKED', '#4cc9f0');
      this.fx.ring(this.cluster.centerX, this.cluster.y, 110, '#9fd6ff', true);
      this.audioEvents.push('shieldbreak');
      this.troopGainPulse = 0.3;
      return;
    }
    const casualties = Math.min(n, this.cluster.count);
    this.damageTaken += casualties;
    this.damageCause = cause;
    this.casualtiesByCause[cause] = (this.casualtiesByCause[cause] ?? 0) + casualties;
    this.combo = this.comboTimer = 0;
    this.audioEvents.push('hurt');
    this.floater(this.cluster.centerX, this.cluster.y - 45, '−' + Math.min(n, this.cluster.count), '#ff9b8d');
    // fallen troops tumble out of the formation
    const troops = this.cluster.troops;
    for (let i = 0; i < Math.min(casualties, 14); i++) {
      const t = troops[troops.length - 1 - i];
      if (t) this.fx.burst(t.x, t.y, this.troopBody, 3, 0.9);
    }
    this.cluster.count = Math.max(0, this.cluster.count - n);
    this.syncTroopArray();
  }

  // Resolve the weapon-pickup choice menu and resume play.
  applyWeaponChoice(grab: boolean): void {
    const c = this.cluster;
    if (grab && this.pendingWeaponId) {
      c.weaponId = this.pendingWeaponId;
      this.naturalWeaponId = this.pendingWeaponId;
      const w = WEAPONS[c.weaponId];
      this.floater(c.centerX, c.y - 34, w.name + '!', w.color);
      this.fx.fountain(c.centerX, c.y, w.color, 16);
      this.troopGainPulse = 0.4;
    }
    // reset firing cadence so burst/cooldown state doesn't carry over
    for (const t of c.troops) {
      t.burstLeft = 0;
      t.burstTimer = 0;
      t.cooldown = 0;
    }
    this.dragX = null;
    this.pendingWeaponId = null;
    this.audioEvents.push('pickup');
    this.status = 'playing';
  }

  syncTroopArray(): void {
    const c = this.cluster;
    const period = 1 / (this.baseline.fireRate * WEAPONS[c.weaponId].fireRateMult);
    while (c.troops.length < c.count) {
      const t = new Troop(c.centerX, c.y); // born at center, springs into slot
      t.cooldown = this.rng() * period; // stagger so the stream is continuous
      c.troops.push(t);
    }
    while (c.troops.length > c.count) c.troops.pop();
  }

  private reflowTroops(dt: number): void {
    const c = this.cluster;
    if (this.slotCount !== c.count) {
      // Slot offsets and the back-to-front draw order only change with the count.
      this.slotCount = c.count;
      this.slotX.length = this.slotY.length = c.count;
      for (let i = 0; i < c.count; i++) { const off = slotOffset(i, c.count); this.slotX[i] = off.x; this.slotY[i] = off.y; }
      this.troopOrder = Array.from({ length: c.count }, (_, i) => i).sort((a, b) => this.slotY[a] - this.slotY[b]);
    }
    const k = damp(20, dt);
    for (let i = 0; i < c.troops.length; i++) {
      const t = c.troops[i];
      t.x += (c.centerX + this.slotX[i] - t.x) * k;
      t.y += (c.y + this.slotY[i] - t.y) * k;
    }
  }

  // ---- effects -----------------------------------------------------------

  private updateEffects(dt: number): void {
    this.fx.update(dt, this.scrollSpeed);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - 36 * dt);
    if (this.troopGainPulse > 0) this.troopGainPulse = Math.max(0, this.troopGainPulse - dt);
    if (this.overdriveTimer > 0 && this.time % 0.05 < dt) this.fx.ember(this.cluster.centerX + (this.rng() - 0.5) * 60, this.cluster.y + 10, '#8cf2ff');
  }

  private troopGainBurst(x: number, y: number, n: number): void {
    this.fx.ring(x, y, 80, '#8aefd1', true);
    this.fx.fountain(x, y, '#9bff66', Math.min(22, 4 + n * 2));
  }

  bigExplosion(x: number, y: number): void {
    this.fx.explosion(x, y, 170, '#ffb347', '#ffffff');
    this.fx.ring(x, y, 250, '#ffe2b0');
    this.fx.burst(x, y, '#ffd27a', 26, 1.8);
    this.audioEvents.push('boom');
    this.shake = 20;
  }

  floater(x: number, y: number, text: string, color: string): void {
    this.fx.text(x, y, text, color, 24);
  }

  // ---- culling -----------------------------------------------------------

  private cull(): void {
    const limit = VIRTUAL.height + 60;
    let n = 0;
    for (let i = 0; i < this.bullets.length; i++) {
      const b = this.bullets[i];
      if (b.alive) this.bullets[n++] = b; else this.bulletPool.push(b);
    }
    this.bullets.length = n;
    n = 0;
    for (let i = 0; i < this.mobs.length; i++) { const m = this.mobs[i]; if (m.alive && m.y < limit) this.mobs[n++] = m; }
    this.mobs.length = n;
    if (this.hazards.length) this.hazards = this.hazards.filter(h => h.alive && h.y < limit);
    if (this.signals.length) this.signals = this.signals.filter(signal => signal.y < limit);
    if (this.objectives.length) this.objectives = this.objectives.filter(objective => objective.y < limit || !objective.completed && !objective.failed);
    if (this.gates.length) this.gates = this.gates.filter((g) => !g.consumed && g.y < limit);
    if (this.barrels.length) this.barrels = this.barrels.filter((b) => b.alive && b.y < limit);
    if (this.pickups.length) this.pickups = this.pickups.filter((p) => p.alive && p.y < limit);
  }

  activateOverdrive(): boolean {
    if (this.status !== 'playing' || this.energy < 100 || this.overdriveTimer > 0) return false;
    this.fx.ring(this.cluster.centerX, this.cluster.y, 180, '#a1faff', true);
    this.fx.ring(this.cluster.centerX, this.cluster.y, 320, '#e6ffff');
    this.fx.flash = Math.max(this.fx.flash, 0.22);
    this.energy = 0;
    this.overdriveTimer = this.overdriveDuration;
    this.activeOverdriveDuration = this.overdriveDuration;
    this.tallies.overdrives++;
    this.enemyShots = [];
    this.forEachTarget(target => {
      if (target.y < 0 || target.y > this.cluster.y) return;
      if (this.activeSynergies.includes('Glacier Battery')) { target.brittleTimer = 3; target.chillStacks = 3; }
      if (this.activeSynergies.includes('Tracer Runner')) {
        if (target.markedTimer <= 0) this.audioEvents.push('mark');
        target.markedTimer = 3;
      }
      if (this.activeSynergies.includes('Burning Siege')) {
        if (target.burnTimer <= 0) this.audioEvents.push('ignite');
        target.burnTimer = Math.max(target.burnTimer, 2.5);
        target.burnDamage = Math.max(target.burnDamage, this.baseline.bulletDamage * 2);
      }
    });
    this.audioEvents.push('ability');
    this.floater(this.cluster.centerX, this.cluster.y - 70, 'OVERDRIVE', '#85f7ff');
    return true;
  }

  private openFieldChoice(): void {
    // The original first chapter keeps its exact eight-card draft. Advanced
    // runs offer an immediately useful catalyst, then its complementary payoff.
    const advanced = this.doctrine !== 'balanced' || this.level.id !== 'level01';
    if (!advanced) {
      const originals = FIELD_UPGRADES.filter(upgrade => !upgrade.family);
      const start = (this.checkpointIndex * 3 + this.level.rngSeed % 8) % originals.length;
      this.fieldChoices = [0, 2, 4].map(i => originals[(start + i) % originals.length]);
    } else {
      const weapon = this.cluster.weaponId;
      const family = weapon === 'frost' || this.doctrine === 'bastion' ? 'glacier'
        : ['rocket', 'inferno'].includes(weapon) || this.doctrine === 'engineer' ? 'siege' : 'tracer';
      const catalyst = FIELD_UPGRADES.find(upgrade => upgrade.family === family && upgrade.role === 'catalyst')!;
      const chosen = FIELD_UPGRADES.find(upgrade => this.takenUpgrades.includes(upgrade.id) && upgrade.partner && !this.hasUpgrade(upgrade.partner));
      const preferred = chosen ? FIELD_UPGRADES.find(upgrade => upgrade.id === chosen.partner)! : catalyst;
      const defense = FIELD_UPGRADES.find(upgrade => upgrade.id === (this.cluster.count < 18 ? 'recruits' : 'shield'))!;
      const other = FIELD_UPGRADES.find(upgrade => upgrade.role === 'catalyst' && upgrade.family !== family && !this.hasUpgrade(upgrade.id))!;
      const candidates = [preferred, defense, this.checkpointIndex === 0 ? other : FIELD_UPGRADES.find(upgrade => upgrade.id === 'damage')!];
      this.fieldChoices = candidates.filter((upgrade, index) => !!upgrade && !this.hasUpgrade(upgrade.id) && candidates.findIndex(item => item?.id === upgrade.id) === index);
      for (const upgrade of FIELD_UPGRADES) if (this.fieldChoices.length < 3 && !this.hasUpgrade(upgrade.id) && !this.fieldChoices.some(item => item.id === upgrade.id)) this.fieldChoices.push(upgrade);
    }
    this.fieldSelection = 0;
    this.checkpointIndex++;
    this.status = 'fieldChoice';
    this.audioEvents.push('pickup');
  }

  applyFieldChoice(index: number): void {
    if (this.status !== 'fieldChoice') return;
    const upgrade = this.fieldChoices[index];
    if (!upgrade) return;
    switch (upgrade.id) {
      case 'damage': this.baseline.bulletDamage *= 1.25; break;
      case 'rate': this.baseline.fireRate *= 1.2; break;
      case 'pierce': this.extraPierce++; break;
      case 'recruits': this.addTroops(10); break;
      case 'overdrive': this.overdriveDuration += 2; break;
      case 'charge': this.chargeRate *= 1.35; break;
      case 'shield': this.shield = true; break;
      case 'slow': this.cryo = true; break;
      case 'brittle': this.cryo = true; break;
      case 'shatter': this.cryo = true; break;
      case 'tracer': break;
      case 'echo': break;
      case 'incendiary': break;
      case 'harvest': break;
    }
    this.takenUpgrades.push(upgrade.id);
    this.activeSynergies = FIELD_SYNERGIES.filter(synergy => synergy.upgrades.every(id => this.hasUpgrade(id))).map(synergy => synergy.name);
    this.activeSynergy = this.activeSynergies[0] ?? null;
    if (this.activeSynergy) {
      this.floater(this.cluster.centerX, this.cluster.y - 90, this.activeSynergy.toUpperCase(), upgrade.color);
      this.audioEvents.push('chain');
    }
    this.fx.fountain(this.cluster.centerX, this.cluster.y, upgrade.color, 16);
    this.dragX = null;
    this.status = 'playing';
    this.audioEvents.push('recruit');
  }

  get stars(): number {
    if (this.status !== 'won') return 0;
    return 1 + (this.time < 95 ? 1 : 0) + (this.damageTaken <= 12 ? 1 : 0);
  }

  // ---- queries (for HUD) -------------------------------------------------

  get overdriveProtected(): boolean {
    return this.overdriveTimer > 0 && (this.doctrine !== 'runner' || this.overdriveTimer > this.activeOverdriveDuration - 1.5);
  }

  get lastDamageCause(): string { return this.damageCause; }

  get stats(): RunStats {
    return { ...this.tallies, kills: this.kills, dodges: this.dodges, damageTaken: this.damageTaken,
      damageDealt: Object.values(this.damageBySource).reduce((sum, value) => sum + value, 0) };
  }

  get objectiveProgress(): { value: number; current: number; target: number; label: string; complete: boolean } {
    const objective = this.level.objective;
    if (!objective) return { value: 0, current: 0, target: 0, label: '', complete: true };
    const value = objective.kind === 'kills' ? this.kills : objective.kind === 'dodges' ? this.dodges
      : objective.kind === 'hazards' ? this.tallies.hazardsCleared : objective.kind === 'gates' ? this.tallies.gatesTaken
      : objective.kind === 'signals' ? this.tallies.signalsCompleted : objective.kind === 'protect' ? this.tallies.objectivesCompleted : this.time;
    return { value: Math.min(value, objective.target), current: Math.min(value, objective.target), target: objective.target, label: objective.label ?? objective.kind.toUpperCase(),
      complete: value >= objective.target && (objective.kind !== 'protect' || this.tallies.objectivesFailed === 0) };
  }

  get buildStatus(): { doctrine: string; specialist: string; movement: string; synergy: string | null; synergies: string[]; upgrades: string[]; tags: string[]; nextPartner: string | null } {
    const catalyst = FIELD_UPGRADES.find(upgrade => this.hasUpgrade(upgrade.id) && upgrade.partner && !this.hasUpgrade(upgrade.partner));
    return { doctrine: this.doctrine, specialist: this.specialist, movement: this.movementStyle, synergy: this.activeSynergy,
      synergies: this.activeSynergies, upgrades: this.takenUpgrades, tags: this.weaponTags, nextPartner: catalyst?.partner ?? null };
  }

  get weaponTags(): string[] {
    const weapon = WEAPONS[this.cluster.weaponId];
    const tags = [weapon.explodeRadius ? 'Blast' : weapon.pierce >= 3 ? 'Precision' : weapon.homing ? 'Seeking'
      : weapon.wallBounces ? 'Bounce' : weapon.fireRateMult >= 3 ? 'Rapid' : weapon.pellets > 1 ? 'Spread' : 'Direct'];
    if (weapon.slowMs || this.cryo) tags.push('Chill');
    if (this.hasUpgrade('tracer') || this.hasUpgrade('echo') || this.specialist === 'spotter') tags.push('Mark');
    if (this.hasUpgrade('incendiary') || this.hasUpgrade('harvest')) tags.push('Burn');
    return tags;
  }

  get progress(): number {
    if (this.bossActive) return 1;
    return clamp(this.traveled / this.level.length, 0, 1);
  }

  /**
   * Every lane the squad is currently being warned about. `safe` entries are
   * the opposite: the only place to stand when a storm band arrives.
   */
  get laneThreats(): LaneThreat[] {
    const out: LaneThreat[] = [];
    const c = this.cluster;
    const bosses = this.boss ? [this.boss, ...this.miniBosses] : this.miniBosses;
    for (const boss of bosses) {
      if (boss.state === 'dead' || (boss.windupTimer <= 0 && !boss.lunging)) continue;
      out.push({ x: boss.aimX, half: boss.mini ? 58 : boss.halfWidth * 0.85, eta: Math.max(0, boss.windupTimer), safe: false });
    }
    for (const strike of this.strikes) out.push({ x: strike.x, half: strike.width / 2, eta: strike.state === 'lock' ? strike.timer : strike.timer + 0.8, safe: false, tracking: strike.state === 'track' });
    for (const m of this.mobs) if (m.alive && m.kind === 'charger' && m.state !== 'advance') out.push({ x: m.x, half: m.radius + clusterRadius(c.count) * 0.6, eta: m.state === 'windup' ? m.timer + 1 : 0.5, safe: false });
    for (const band of this.storms) {
      if (band.crossed) continue;
      const eta = (c.y - band.y) / band.vy;
      for (const eye of band.eyes) if (eye.closed < 0.5 && !(eye.doomed && eta < 1.2)) out.push({ x: eye.x, half: eye.width / 2, eta, safe: true });
    }
    return out;
  }
}
