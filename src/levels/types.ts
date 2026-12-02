// Data-driven level format. A level is a distance-keyed timeline; the visual
// editor (later) edits exactly this shape (x = lane, atDistance = how far along).

export type Formation = 'line' | 'block' | 'wedge' | 'cloud' | 'column' | 'crescent';

/**
 * grunt/runner/armored/shooter are the original cast. The rest give steering a
 * reason: swarm = fast streams, volatile = chain explosions, shield = moving
 * cover, splitter = bursts into young, charger = telegraphed lane rush,
 * totem = hastes its neighbours until destroyed.
 */
export type MobKind = 'grunt' | 'runner' | 'armored' | 'shooter' | 'swarm' | 'volatile' | 'shield' | 'splitter' | 'charger' | 'totem';

export interface MobSpec {
  hp: number;
  contact: number; // troops removed on reaching the cluster
  speed: number; // extra downward speed on top of the scroll
  radius?: number;
  kind?: MobKind;
  blast?: number; // volatile: damage dealt to enemies caught in its explosion
  shield?: number; // shield-bearer: frontal barrier health
}

export type BossPattern = 'smash' | 'charge' | 'summon' | 'brood' | 'ravager' | 'bastion' | 'tempest' | 'architect';

export type LevelEvent =
  | { atDistance: number; type: 'briefing'; text: string; duration?: number }
  | {
      atDistance: number;
      type: 'signal';
      id: string;
      x: number;
      width: number;
      threshold: number;
      requiresOverdrive?: boolean;
      label: string;
    }
  | {
      atDistance: number;
      type: 'objective';
      id: string;
      kind: 'rescue' | 'escort';
      x: number;
      width: number;
      hp: number;
      duration: number;
      label: string;
    }
  // A single-file stream that snakes down the road along a visible curve.
  | { atDistance: number; type: 'stream'; x: number; count: number; sway: number; wavelength: number; spacing: number; phase?: number; mob: MobSpec }
  // Mortar stripes: track the squad, lock, then hit everything in the lane (enemies too).
  | { atDistance: number; type: 'strike'; count: number; interval: number; damage: number; enemyDamage: number; width?: number }
  // An energy curtain that absorbs shots except through a drifting gap.
  | { atDistance: number; type: 'wall'; x: number; gap: number; drift: number }
  // A storm band sweeping down the road; only the calm eye is safe.
  | { atDistance: number; type: 'storm'; x: number; eye: number; damage: number; enemyDamage: number; speed?: number; drift?: number }
  // A friendly relay drone: hold position under it to fire its broadside.
  | { atDistance: number; type: 'relay'; x: number; drift: number; damage: number; duration: number }
  | {
      atDistance: number;
      type: 'gate';
      // energy: +value Overdrive charge. shield: a shield (or +value troops if one is up).
      // invest: send `value` troops away, receive `payout` after `delay` seconds.
      // barrage: `value` damage to every enemy in view. boost: +value% fire rate this run.
      subtype: 'energy' | 'shield' | 'invest' | 'barrage' | 'boost';
      choiceId?: string;
      x: number;
      width: number;
      value: number;
      payout?: number;
      delay?: number;
    }
  | {
      atDistance: number;
      type: 'mobWave';
      formation: Formation;
      count: number;
      x: number;
      spread: number;
      jitterX: number;
      jitterY: number;
      mob: MobSpec;
    }
  | {
      atDistance: number;
      type: 'gate';
      subtype: 'charge';
      choiceId?: string;
      x: number;
      width: number;
      params: { threshold: number; costPerTroop: number; cap: number };
    }
  | {
      atDistance: number;
      type: 'gate';
      subtype: 'bump';
      choiceId?: string;
      multiplier?: number;
      x: number;
      width: number;
      troops: number;
    }
  | { atDistance: number; type: 'checkpoint' }
  | { atDistance: number; type: 'hazard'; kind: 'mine' | 'barricade'; x: number; width: number; hp: number; damage: number }
  | { atDistance: number; type: 'barrel'; x: number; hp: number; drops: string }
  | { atDistance: number; type: 'scrollChange'; speed: number }
  | {
      atDistance: number;
      type: 'miniboss';
      x: number;
      hp: number;
      contact: number;
      speed: number; // downward flow speed
      smash: { power: number; interval: number; windup: number };
      name?: string;
      color?: string;
      size?: number; // half-width
      archetype?: 'bomber' | 'spitter' | 'gunner';
    }
  | {
      atDistance: number;
      type: 'boss';
      x: number;
      hp: number;
      contact: number;
      smash: { power: number; interval: number; windup: number };
      name: string;
      color?: string; // body tint; defaults to crimson
      pattern?: BossPattern;
      // Chapter bosses use a fixed health pool so a bigger squad wins faster.
      fixedHp?: boolean;
    };

export type Biome = 'ocean' | 'canyon' | 'void' | 'storm' | 'rift';
export type OperationKind = 'rescue' | 'siege' | 'recon' | 'escort' | 'expedition' | 'echo' | 'training';
export interface LevelObjective {
  kind: 'kills' | 'dodges' | 'hazards' | 'gates' | 'survive' | 'protect' | 'signals';
  target: number;
  label?: string;
}

export interface Level {
  id: string;
  name: string;
  subtitle?: string;
  rngSeed: number;
  biome?: Biome; // visual theme for the surroundings (default ocean)
  roadWidth: number;
  scrollSpeed: number; // px/s the world flows toward the player
  startTroops: number;
  baseline: { fireRate: number; bulletDamage: number; bulletSpeed: number };
  winCondition: 'bossDead' | 'reachDistance';
  length: number; // total distance, drives the progress bar
  events: LevelEvent[];
  // Optional missions share combat and controls with the campaign. Their
  // rewards are settled separately; a firing-range visit never pays currency.
  operation?: { id: string; kind: OperationKind; rank: number; rewards: boolean; route?: string };
  objective?: LevelObjective;
  /** One-line description of the chapter's signature rule, shown at deployment. */
  rule?: string;
  /** How hard a misread telegraph punishes (1 = baseline). Later chapters bite harder. */
  hazardScale?: number;
}
