// A scripted "attentive player" shared by the regression suites and the
// balance report. It only does what a person can: read telegraphs, pick a
// lane, press Overdrive. `skill` < 1 adds reaction lag to model a casual player.
import { World } from '../src/game/world';
import type { Input } from '../src/engine/input';
import type { Level } from '../src/levels/types';
import { desiredLane, wantsOverdrive } from '../src/game/autopilot';
export { desiredLane, wantsOverdrive };

export interface BotOptions {
  difficulty?: 'standard' | 'veteran';
  fps?: number;
  /** false = stands still and never uses Overdrive. */
  active?: boolean;
  /** Seconds of delay before the bot reacts to a new target lane. */
  lag?: number;
  /** A casual player: dodges and collects, but does not line shots up on priority targets. */
  casual?: boolean;
  /** Fraction of 2.5 s windows in which the player fails to read telegraphs (0–1). */
  miss?: number;
  /** Seed for the inattention pattern, so a miss rate can be sampled over many runs. */
  missSeed?: number;
  setup?: (world: World) => void;
  /** Called every frame (for instrumentation). */
  observe?: (world: World) => void;
  seconds?: number;
}

/** Cheap deterministic 0–1 hash. */
function hash(n: number): number { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; }

export function simulateRun(level: Level, options: BotOptions = {}): World {
  const fps = options.fps ?? 60, active = options.active ?? true, lagFrames = Math.round((options.lag ?? 0) * fps);
  const w = new World(level); w.difficulty = options.difficulty ?? 'standard';
  options.setup?.(w);
  w.start();
  const input = { left: false, right: false, pointerActive: true, pointerDown: false, pointerType: 'mouse', pointerX: 270, pointerY: 500 } as unknown as Input;
  const history: number[] = [];
  for (let frame = 0; frame < fps * (options.seconds ?? 150) && w.status !== 'won' && w.status !== 'lost'; frame++) {
    if (w.status === 'weaponChoice') w.applyWeaponChoice(true);
    if (w.status === 'fieldChoice') w.applyFieldChoice(0);
    if (active) {
      if (wantsOverdrive(w)) w.activateOverdrive();
      const window = Math.floor(w.time / 2.5);
      const attentive = !options.miss || hash(window * 7919 + (options.missSeed ?? 1) * 104729) >= options.miss;
      history.push(desiredLane(w, !options.casual, attentive));
      input.pointerX = history[Math.max(0, history.length - 1 - lagFrames)];
    }
    w.update(1 / fps, input);
    w.audioEvents.length = 0;
    options.observe?.(w);
  }
  return w;
}
