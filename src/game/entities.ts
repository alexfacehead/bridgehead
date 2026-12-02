// Plain entity data classes. Behaviour/logic lives in World (the systems);
// these just hold state. Kept in one file for cohesion in the MVP.

import type { BulletKind } from './weapons';
import type { MobKind, BossPattern } from '../levels/types';

export class Bullet {
  x = 0;
  y = 0;
  px = 0; // previous position, for swept collision
  py = 0;
  vx = 0;
  vy = 0;
  damage = 0;
  pierce = 0;
  radius = 4;
  color = '#ffe066';
  alive = false;
  kind: BulletKind = 'bolt';
  // behaviours (reset on every spawn since bullets are pooled)
  hitTargets = new Set<object>();
  homing = 0;
  bouncesLeft = 0;
  explodeRadius = 0;
  slowMs = 0;
  slowFactor = 1;
  maxDist = 0; // 0 = unlimited
  dist = 0;
  burnDamage = 0; // strongest burn replaces weaker burns; no recursive hits
  burnDuration = 0;
  primary = true;
  trail = 0; // cosmetic: time until the next smoke puff
}

export class Troop {
  x: number;
  y: number;
  cooldown = 0; // time until next shot
  shooter = false;
  muzzleFlash = 0;
  burstLeft = 0; // shots remaining in the current burst
  burstTimer = 0;
  specialist: 'none' | 'spotter' | 'warden' | 'technician' = 'none';
  age = 0; // seconds since joining (pop-in animation)
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
}

export class Mob {
  x: number;
  y: number;
  vy: number;
  hp: number;
  maxHp: number;
  radius: number;
  contact: number; // troops removed if it reaches the cluster
  alive = true;
  hitFlash = 0;
  slowTimer = 0; // remaining frost slow (seconds)
  slowFactor = 1;
  kind: MobKind = 'grunt';
  // movement extras
  vx = 0; // sideways coast (splitter young)
  vxTimer = 0;
  pathAmp = 0; // stream members follow x = pathX + sin(pathK * y + pathPhase) * pathAmp
  pathK = 0;
  pathPhase = 0;
  pathX = 0;
  hasteTimer = 0; // sped up by a totem
  // charger: advance -> windup (lane painted) -> rush. totem: timer is its pulse clock.
  state: 'advance' | 'windup' | 'rush' = 'advance';
  timer = 0;
  triggerY = 260;
  shieldHp = 0; // shield-bearer barrier; absorbs direct fire until broken
  shieldMax = 0;
  blast = 0; // volatile: damage to enemies caught in the explosion
  bossBlast = 0; // fraction of a boss's health removed if it is caught too
  young = false; // splitter offspring never split again
  age = 0; // seconds alive (spawn pop-in)
  dmgAccum = 0; // damage since the last floating number (heavy targets only)
  dmgTimer = 0;
  fireTimer = 1.5;
  aimX = 0;
  shotWindup = 0;
  phase = 0;
  chillStacks = 0;
  brittleTimer = 0;
  markedTimer = 0;
  burnTimer = 0;
  burnDamage = 0;
  primaryHits = 0;
  reactionCooldown = 0;
  constructor(x: number, y: number, vy: number, hp: number, radius: number, contact: number) {
    this.x = x;
    this.y = y;
    this.vy = vy;
    this.hp = hp;
    this.maxHp = hp;
    this.radius = radius;
    this.contact = contact;
  }
}

export interface BossOpts {
  x: number;
  hp: number;
  contact: number;
  smashPower: number;
  smashInterval: number;
  smashWindup: number;
  name: string;
  color?: string;
  pattern?: BossPattern;
  mini?: boolean; // mid-level boss: flows down, doesn't win the level
  flowSpeed?: number; // mini descent speed
  size?: number; // mini half-width override
  archetype?: MiniArchetype; // mini flavor (graphics + thrown projectile)
}

export type MiniArchetype = 'bomber' | 'spitter' | 'gunner';

// A projectile thrown by a mid-boss, traveling down toward the player's lane.
export class EnemyShot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: 'bomb' | 'bolt' | 'slug';
  damage: number; // troops removed on hit
  radius: number; // visual size
  impactRadius: number; // lateral hit range at the lane
  explode: boolean; // bomb splash visual
  color: string;
  spin = 0;
  alive = true;
  constructor(
    x: number, y: number, vx: number, vy: number,
    kind: 'bomb' | 'bolt' | 'slug', damage: number, radius: number, impactRadius: number, explode: boolean, color: string,
    public source = 'Enemy projectile',
  ) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.kind = kind; this.damage = damage; this.radius = radius;
    this.impactRadius = impactRadius; this.explode = explode; this.color = color;
  }
}

export class Boss {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  halfWidth: number;
  halfHeight: number;
  contact: number;
  smashPower: number;
  smashInterval: number;
  smashWindup: number;
  name: string;
  state: 'descending' | 'fighting' | 'dead' = 'descending';
  smashTimer: number;
  windupTimer = 0;
  hitFlash = 0;
  deathTimer = 0;
  anim = 0; // idle sway/breathing clock
  smashAnim = 0; // 1 -> 0 slam animation, set on each smash
  bodyColor: string;
  pattern: BossPattern;
  enraged = false;
  specialTimer = 3.5; // signature attack clock (eggs, strikes, storm bands, mode changes)
  mode = 0; // architect: which rule is active
  modeTimer = 0;
  wall: Wall | null = null; // bastion / architect barrier bound to this boss
  intro = 0; // seconds since it appeared (entrance banner)
  dmgAccum = 0;
  dmgTimer = 0;
  barrageTimer = 2;
  lunging = false; // charge pattern: mid-dive
  summonTimer = 3; // summon pattern: time to next adds
  mini: boolean;
  flowSpeed: number;
  aimX: number; // attack target x, locked to the player at windup start
  archetype: MiniArchetype; // mini flavor
  life = 12; // mini: seconds hovering before it retreats
  retreating = false;
  slowTimer = 0;
  slowFactor = 1;
  chillStacks = 0;
  brittleTimer = 0;
  markedTimer = 0;
  burnTimer = 0;
  burnDamage = 0;
  primaryHits = 0;
  reactionCooldown = 0;
  constructor(o: BossOpts) {
    this.bodyColor = o.color ?? '#b3102a';
    this.pattern = o.pattern ?? 'smash';
    this.mini = o.mini ?? false;
    this.flowSpeed = o.flowSpeed ?? 200;
    this.archetype = o.archetype ?? 'gunner';
    this.aimX = o.x;
    this.x = o.x;
    this.hp = o.hp;
    this.maxHp = o.hp;
    if (this.mini) {
      // mid-boss: enters at the top and flows down, fighting immediately
      this.halfWidth = o.size ?? 64;
      this.y = -50;
      this.state = 'fighting';
    } else {
      // final boss: fixed imposing size, descends and holds
      this.halfWidth = 112;
      this.y = -150;
    }
    this.halfHeight = this.halfWidth * 0.72;
    this.contact = o.contact;
    this.smashPower = o.smashPower;
    this.smashInterval = o.smashInterval;
    this.smashWindup = o.smashWindup;
    this.smashTimer = o.smashInterval;
    this.name = o.name;
  }
}

export type GateSubtype = 'charge' | 'bump' | 'energy' | 'shield' | 'invest' | 'barrage' | 'boost';

export class Gate {
  x: number;
  y = 0;
  width: number;
  vy: number;
  subtype: GateSubtype;
  value = 0; // energy / shield / invest cost / barrage damage / boost percent
  payout = 0; // invest: troops returned
  delay = 0; // invest: seconds until they return
  // charge params
  threshold: number;
  costPerTroop: number;
  cap: number;
  // bump param
  bumpTroops: number;
  choiceId?: string;
  multiplier = 1;
  accum = 0; // damage absorbed (charge gates)
  consumed = false;
  shimmer = 0;
  constructor(
    x: number,
    width: number,
    vy: number,
    subtype: GateSubtype,
    threshold: number,
    costPerTroop: number,
    cap: number,
    bumpTroops: number,
  ) {
    this.x = x;
    this.width = width;
    this.vy = vy;
    this.subtype = subtype;
    this.threshold = threshold;
    this.costPerTroop = costPerTroop;
    this.cap = cap;
    this.bumpTroops = bumpTroops;
  }

  // threshold = gate health. Damage first depletes health; ONLY overkill past
  // zero converts to troops. If you never break it, you gain nothing.
  isBroken(): boolean {
    return this.subtype !== 'charge' || this.accum >= this.threshold;
  }

  remainingHealth(): number {
    if (this.subtype !== 'charge') return 0;
    const h = this.threshold - this.accum;
    return h < 0 ? 0 : h;
  }

  // Troops granted on pass-through: floor(overkill / costPerTroop), capped.
  projectedGain(): number {
    if (this.subtype === 'bump') return this.bumpTroops;
    if (this.subtype !== 'charge') return 0;
    if (!this.isBroken()) return 0;
    const g = 3 + Math.floor((this.accum - this.threshold) / this.costPerTroop);
    return g < 0 ? 0 : g > this.cap ? this.cap : g;
  }
}

// Optional discoveries reuse familiar shootable charge-target behavior.
export class SignalTarget {
  y = -34;
  accum = 0;
  completed = false;
  hitFlash = 0;
  constructor(public id: string, public x: number, public width: number, public vy: number,
    public threshold: number, public requiresOverdrive: boolean, public label: string) {}
  get progress(): number { return Math.min(1, this.accum / Math.max(1, this.threshold)); }
}

export class FieldObjective {
  y = -34;
  maxHp: number;
  remaining: number;
  completed = false;
  failed = false;
  hitFlash = 0;
  progress = 0;
  constructor(public id: string, public kind: 'rescue' | 'escort', public x: number,
    public width: number, public hp: number, public duration: number, public label: string) {
    this.maxHp = hp;
    this.remaining = duration;
  }
}

export class Barrel {
  x: number;
  y = 0;
  vy: number;
  hp: number;
  maxHp: number;
  width = 46;
  height = 46;
  drops: string;
  alive = true;
  hitFlash = 0;
  constructor(x: number, vy: number, hp: number, drops: string) {
    this.x = x;
    this.vy = vy;
    this.hp = hp;
    this.maxHp = hp;
    this.drops = drops;
  }
}

export class Pickup {
  x: number;
  y: number;
  vy: number;
  weaponId: string;
  bob = 0;
  alive = true;
  constructor(x: number, y: number, vy: number, weaponId: string) {
    this.x = x;
    this.y = y;
    this.vy = vy;
    this.weaponId = weaponId;
  }
}

export type { Particle, Floater, Shockwave } from './fx';

// ---- set pieces: one spatial rule per chapter ------------------------------

/** A volatile's delayed detonation (also used for chained mines). */
export interface Blast { x: number; y: number; timer: number; radius: number; damage: number; bossBlast: number; hurtSquad: boolean }

/** Mortar stripe: follows the squad, locks, then hits the whole lane. */
export interface Strike {
  x: number; width: number; state: 'track' | 'lock'; timer: number;
  damage: number; enemyDamage: number; bossFraction: number; source: string;
}

/** Energy curtain across the road. Shots only pass through the gap. */
export class Wall {
  y = -30;
  alive = true;
  hitFlash = 0;
  age = 0;
  /** ports mode (boss phase II): the gap hops between two positions after a tell. */
  ports: [number, number] | null = null;
  portTimer = 0;
  nextX: number | null = null;
  constructor(public gapX: number, public gapWidth: number, public drift: number, public vy: number,
    public minX: number, public maxX: number, public bound = false) {}
  blocks(x: number): boolean { return Math.abs(x - this.gapX) > this.gapWidth / 2; }
}

/** Storm band: a wall of lightning with one or two calm eyes. */
export interface StormEye { x: number; width: number; doomed: boolean; closed: number } // closed: 0 open .. 1 shut
export interface StormBand { y: number; vy: number; eyes: StormEye[]; damage: number; enemyDamage: number; drift: number; crossed: boolean; age: number }

/** Friendly relay drone. Stay under it to charge and fire its broadside. */
export interface Relay {
  x: number; y: number; vx: number; hoverY: number; life: number; charge: number; cooldown: number;
  damage: number; radius: number; boxW: number; boxH: number; fired: number; flash: number;
}

/** Troops sent away through an investment gate. */
export interface Investment { timer: number; total: number; payout: number }

/** Emits a single-file stream of mobs along a sine path. */
export interface StreamEmitter { remaining: number; timer: number; interval: number; spawn: () => void }

export class Hazard {
  y = -34;
  alive = true;
  hitFlash = 0;
  maxHp: number;
  constructor(public x: number, public width: number, public vy: number, public hp: number, public damage: number, public kind: 'mine' | 'barricade') { this.maxHp = hp; }
}
