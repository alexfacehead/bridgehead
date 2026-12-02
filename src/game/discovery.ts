import { CONFIG, VIRTUAL } from './config';
import type { Level, LevelEvent, Biome } from '../levels/types';

export type ActivityKind = 'relay' | 'salvage' | 'convoy';
export interface DiscoveryState {
  found: string[];
  relayBest: number;
  hintLevel: number;
  activityBest: Record<ActivityKind, number>;
}
export interface JournalEntry {
  id: string;
  title: string;
  body: string;
  hint: string;
  status: 'found' | 'rumor';
  biome?: Biome;
}

const NOTES: { id: string; title: string; body: string; hints: string[]; biome?: Biome }[] = [
  { id: 'ocean-signal', title: 'The lighthouse answers', biome: 'ocean',
    body: 'A charged buoy woke three lights: LEFT · RIGHT · CENTER. A canyon station carries the same mark.',
    hints: ['A quiet cyan signal waits on the coast.', 'The signal accepts the same shots as a charge gate.', 'Replay an ocean chapter. Steer toward the cyan buoy and keep firing.'] },
  { id: 'canyon-signal', title: 'Stone remembers the sea', biome: 'canyon',
    body: 'The canyon pylon repeated the lighthouse sequence. The Signal Relay is now available in Activities.',
    hints: ['The lighthouse mark also appears in Ember Pass.', 'Find a cyan pylon after the first command stop.', 'Replay Ember Pass and charge the signal pylon with auto-fire.'] },
  { id: 'relay-complete', title: 'Three stations, one signal',
    body: 'LEFT · RIGHT · CENTER links the stations. The void beacon needs an answering surge of power.',
    hints: ['The relay lights show the coastal sequence.', 'Steer to the lit target. Auto-fire charges it; progress stays.', 'Finish Signal Relay in Activities. Overdrive can speed the charge.'] },
  { id: 'void-signal', title: 'An echo beyond the breach', biome: 'void',
    body: 'Overdrive woke the void beacon. The Echo Sentinel now waits in Operations.',
    hints: ['A star-marked beacon in the void is still listening.', 'Ordinary shots cannot wake it. Bring a full power cell.', 'Replay a void chapter. Aim auto-fire at the beacon while Overdrive is active.'] },
  { id: 'echo-defeated', title: 'The stations are home', biome: 'void',
    body: 'The Echo Sentinel has fallen. A safe signal now joins coast, canyon and void. The Aurora banner is yours.',
    hints: ['An old sentinel answers the three stations.', 'The Echo operation reveals a familiar enemy with a new rhythm.', 'Defeat Echo Sentinel in Operations. Your journal and opened routes persist through a Commission.'] },
  { id: 'rescue-surveyor', title: 'Surveyor recovered', biome: 'ocean',
    body: 'The surveyor is home. Their charts make the next expedition easier to read.',
    hints: ['A rescue transmission comes from the coast.', 'Fire at the cage, then protect the open lane.', 'Complete Lifeline in Operations and break the surveyor cage.'] },
  { id: 'escort-convoy', title: 'Convoy delivered', biome: 'canyon',
    body: 'The supply drone reached shelter. The Quartermaster has new route information.',
    hints: ['A canyon supply drone needs cover.', 'Steer your squad fire onto enemies above the drone.', 'Complete Convoy Cover in Operations and keep the drone intact.'] },
  { id: 'recon-scan', title: 'The listening posts', biome: 'void',
    body: 'Three listening posts mapped a safe approach to the breach. The Signal Engineer has joined the camp.',
    hints: ['Three void listening posts need a survey.', 'Their cyan targets respond to auto-fire.', 'Charge all three posts in Silent Survey.'] },
  { id: 'salvage-complete', title: 'Salvage recovered', biome: 'ocean',
    body: 'A careful route through the mines saved the cargo. Salvage Wake is always open for practice.',
    hints: ['A short salvage route waits in Activities.', 'Shoot the crates; steer clear of the marked mines.', 'Recover at least three crates in Salvage Wake. Mistakes keep your collected cargo.'] },
  { id: 'convoy-complete', title: 'Cover drill complete', biome: 'canyon',
    body: 'The practice drone survived. Convoy Cover teaches the same positioning used in escort operations.',
    hints: ['The practice drone follows a visible route.', 'Shoot enemies before they reach the drone.', 'Finish the Convoy Cover activity with the drone intact. Overdrive shields it too.'] },
];
const NOTE_IDS = new Set(NOTES.map(note => note.id));
const scoreValue = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value))) : 0;

export function createDiscoveryState(): DiscoveryState {
  return { found: [], relayBest: 0, hintLevel: 0, activityBest: { relay: 0, salvage: 0, convoy: 0 } };
}
export function normalizeDiscoveryState(raw: unknown): DiscoveryState {
  const state = createDiscoveryState();
  if (!raw || typeof raw !== 'object') return state;
  const value = raw as Partial<DiscoveryState>;
  state.found = Array.isArray(value.found) ? [...new Set(value.found.filter(id => typeof id === 'string' && NOTE_IDS.has(id)))] : [];
  state.hintLevel = typeof value.hintLevel === 'number' && Number.isFinite(value.hintLevel) ? Math.max(0, Math.min(2, Math.floor(value.hintLevel))) : 0;
  for (const kind of ['relay', 'salvage', 'convoy'] as const) state.activityBest[kind] = scoreValue(value.activityBest?.[kind]);
  state.relayBest = Math.max(scoreValue(value.relayBest), state.activityBest.relay);
  state.activityBest.relay = state.relayBest;
  return state;
}
/** Mutates the canonical saved state, returning true only for a new discovery. */
export function recordDiscovery(state: DiscoveryState, id: string): boolean {
  if (!NOTE_IDS.has(id) || state.found.includes(id)) return false;
  state.found.push(id);
  return true;
}
export function discoveryJournal(state: DiscoveryState, hintLevel = state.hintLevel): JournalEntry[] {
  const level = Number.isFinite(hintLevel) ? Math.max(0, Math.min(2, Math.floor(hintLevel))) : 0;
  const chain = NOTES.slice(0, 5);
  const next = chain.find(note => !state.found.includes(note.id));
  const visible = NOTES.filter(note => state.found.includes(note.id));
  // Keep the unfinished transmission last so a compact journal never hides it
  // behind side-operation discoveries.
  if (next) visible.push(next);
  return visible.map(note => ({
    id: note.id, title: note.title, biome: note.biome,
    body: state.found.includes(note.id) ? note.body : 'An unfinished transmission. Follow the clue when you feel ready.',
    hint: note.hints[level], status: state.found.includes(note.id) ? 'found' : 'rumor',
  }));
}
export function discoveryProgress(state: DiscoveryState): { completed: number; total: number; relayUnlocked: boolean; echoUnlocked: boolean } {
  return { completed: NOTES.slice(0, 5).filter(note => state.found.includes(note.id)).length, total: 5,
    relayUnlocked: state.found.includes('canyon-signal'), echoUnlocked: state.found.includes('void-signal') };
}

/** Apply only after the player has cleared their first campaign mission. */
export function campaignWithDiscoveries(level: Level, state: DiscoveryState, firstClear = false): Level {
  if (!firstClear && state.found.length === 0) return level;
  let signal: Extract<LevelEvent, { type: 'signal' }> | undefined;
  // Stormfront is still the coast and the Rift is still the void: their clues can appear there too.
  const biome = level.biome === 'storm' ? 'ocean' : level.biome === 'rift' ? 'void' : level.biome;
  if (biome === 'ocean' && !state.found.includes('ocean-signal')) {
    signal = { atDistance: 2510, type: 'signal', id: 'ocean-signal', x: 270, width: 100, threshold: 16, label: 'Lighthouse buoy' };
  } else if (biome === 'canyon' && state.found.includes('ocean-signal') && !state.found.includes('canyon-signal')) {
    signal = { atDistance: 2510, type: 'signal', id: 'canyon-signal', x: 270, width: 100, threshold: 20, label: 'Signal pylon' };
  } else if (biome === 'void' && state.found.includes('relay-complete') && !state.found.includes('void-signal')) {
    signal = { atDistance: 2510, type: 'signal', id: 'void-signal', x: 270, width: 110, threshold: 24, requiresOverdrive: true, label: 'Overdrive beacon' };
  }
  if (!signal) return level;
  const text = signal.requiresOverdrive ? 'STAR BEACON · Fire into it during Overdrive' : 'CYAN SIGNAL · Auto-fire can wake it';
  return { ...level, events: [...level.events.map(event => ({ ...event })),
    { atDistance: 2240, type: 'briefing' as const, text, duration: 5 }, signal].sort((a, b) => a.atDistance - b.atDistance) };
}

export interface ActivityInput {
  left?: boolean; right?: boolean;
  pointerActive?: boolean; pointerDown?: boolean; pointerType?: string;
  pointerX?: number | null; pointerY?: number | null;
  consume?(action: string): boolean;
}
export interface ActivityTarget { x: number; y: number; width: number; charge: number; active: boolean; complete: boolean; label: string }
export interface ActivityObject { id: number; kind: 'crate' | 'mine' | 'enemy' | 'drone'; x: number; y: number; radius: number; hp: number; maxHp: number }
export interface ActivityResult {
  kind: ActivityKind; score: number; stars: number; success: boolean; perfect: boolean; seconds: number; discoveryId: string | null;
}
export interface ActivityDrawInfo {
  kind: ActivityKind; title: string; prompt: string; helper: string; status: 'playing' | 'won';
  time: number; duration: number; timeLeft: number; playerX: number; playerY: number;
  energy: number; overdrive: number; completed: number; total: number;
  sequence: number[]; step: number; preview: boolean; targets: ActivityTarget[];
  objects: ActivityObject[]; bullets: { x: number; y: number }[];
  feedback: string; feedbackTimer: number; result: ActivityResult | null;
}

export const ACTIVITIES: { id: ActivityKind; name: string; seconds: number; description: string }[] = [
  { id: 'relay', name: 'Signal Relay', seconds: 14, description: 'Follow three lights with your squad fire. Progress is never lost.' },
  { id: 'salvage', name: 'Salvage Wake', seconds: 12, description: 'Shoot cargo crates and weave through mines. Keep every crate recovered.' },
  { id: 'convoy', name: 'Convoy Cover', seconds: 18, description: 'Cover the survey drone. Overdrive shields the convoy too.' },
];

/** Self-contained optional activities; no profile, World or renderer dependency. */
export class Activity {
  readonly duration: number;
  status: 'playing' | 'won' = 'playing';
  result: ActivityResult | null = null;
  audioEvents: string[] = [];
  time = 0;
  playerX = VIRTUAL.width / 2;
  readonly playerY = CONFIG.player.y;
  energy = 100;
  overdrive = 0;
  completed = 0;
  readonly sequence = [0, 2, 1];
  step = 0;
  targets: ActivityTarget[] = [];
  objects: ActivityObject[] = [];
  bullets: { x: number; y: number }[] = [];
  feedback = '';
  feedbackTimer = 0;
  private dragX: number | null = null;
  private fireTimer = 0;
  private spawned = 0;
  private mistakes = 0;
  private wrongLane = -1;

  constructor(readonly kind: ActivityKind = 'relay', readonly best = 0) {
    this.duration = ACTIVITIES.find(activity => activity.id === kind)!.seconds;
    this.reset();
  }
  reset(): void {
    this.status = 'playing'; this.result = null; this.time = 0; this.playerX = VIRTUAL.width / 2;
    this.energy = 100; this.overdrive = 0; this.completed = this.step = this.spawned = this.mistakes = 0;
    this.feedback = ''; this.feedbackTimer = 0; this.dragX = null; this.fireTimer = 0; this.wrongLane = -1;
    this.audioEvents = []; this.bullets = [];
    this.targets = [140, 270, 400].map((x, i) => ({ x, y: 300, width: 90, charge: 0, active: false, complete: false, label: ['LEFT', 'CENTER', 'RIGHT'][i] }));
    this.objects = this.kind === 'convoy' ? [{ id: -1, kind: 'drone', x: 270, y: 650, radius: 30, hp: 5, maxHp: 5 }] : [];
  }
  activateOverdrive(): boolean {
    if (this.status !== 'playing' || this.energy < 100 || this.overdrive > 0) return false;
    this.energy = 0; this.overdrive = 3; this.audioEvents.push('overdrive');
    this.tell(this.kind === 'convoy' ? 'Convoy shield active' : 'Overdrive active');
    return true;
  }
  update(dt: number, input: ActivityInput): void {
    if (this.status !== 'playing' || !Number.isFinite(dt) || dt <= 0) return;
    // Bound work after a background-tab stall. Activities cannot expire while hidden.
    const step = Math.min(dt, 0.1);
    this.time += step; this.feedbackTimer = Math.max(0, this.feedbackTimer - step);
    this.overdrive = Math.max(0, this.overdrive - step);
    if (input.consume?.('ability')) this.activateOverdrive();
    this.steer(step, input);
    this.fireTimer -= step;
    if (this.fireTimer <= 0) { this.bullets.push({ x: this.playerX, y: this.playerY - 20 }); this.fireTimer = this.overdrive > 0 ? 0.055 : 0.11; }
    this.bullets.forEach(bullet => bullet.y -= step * 850);
    this.bullets = this.bullets.filter(bullet => bullet.y > 120);
    if (this.kind === 'relay') this.updateRelay(step);
    else this.updateRoute(step);
    if (this.time >= this.duration && this.status === 'playing') this.finish();
    if (this.audioEvents.length > 32) this.audioEvents.splice(0, this.audioEvents.length - 32);
  }
  private steer(dt: number, input: ActivityInput): void {
    const uiTouch = input.pointerDown && (input.pointerY ?? 0) >= 875;
    if (input.pointerActive && input.pointerX != null && !uiTouch) {
      if (input.pointerType === 'touch') {
        if (input.pointerDown) {
          if (this.dragX !== null) this.playerX += input.pointerX - this.dragX;
          this.dragX = input.pointerX;
        } else this.dragX = null;
      } else {
        const delta = input.pointerX - this.playerX;
        this.playerX += Math.sign(delta) * Math.min(Math.abs(delta), CONFIG.player.moveSpeed * dt);
        this.dragX = null;
      }
    } else { this.dragX = null; this.playerX += ((input.right ? 1 : 0) - (input.left ? 1 : 0)) * CONFIG.player.moveSpeed * dt; }
    this.playerX = Math.max(72, Math.min(468, this.playerX));
  }
  private updateRelay(dt: number): void {
    if (this.time < 1.5) return;
    const active = this.sequence[this.step];
    this.targets.forEach((target, i) => { target.active = i === active; });
    const target = this.targets[active];
    if (!target) return;
    const aimed = Math.abs(this.playerX - target.x) < target.width / 2;
    if (aimed) {
      target.charge = Math.min(1, target.charge + dt * (this.overdrive > 0 ? 1.8 : 0.9));
      if (target.charge >= 1) {
        target.complete = true; target.active = false; this.step++; this.completed++;
        this.audioEvents.push('gate'); this.tell(this.step === 3 ? 'Signal restored' : 'Linked — follow the next light');
        if (this.step >= this.sequence.length) this.finish();
      }
    } else {
      const lane = this.targets.findIndex(candidate => Math.abs(candidate.x - this.playerX) < 40);
      if (lane >= 0 && lane !== this.wrongLane && !this.targets[lane].complete) {
        this.wrongLane = lane; this.tell('Follow the glowing target · progress kept');
      }
    }
  }
  private updateRoute(dt: number): void {
    const schedule = this.kind === 'salvage'
      ? [0.5, 1.4, 2.4, 3.4, 4.3, 5.3, 6.3, 7.3, 8.2, 9.1]
      : [0.8, 2.1, 3.5, 4.9, 6.3, 7.7, 9.1, 10.5, 11.9, 13.3, 14.7];
    const lanes = [140, 400, 270, 140, 400, 270, 140, 400, 270, 140, 400];
    while (this.spawned < schedule.length && this.time >= schedule[this.spawned]) {
      const n = this.spawned++, mine = this.kind === 'salvage' && [1, 4, 7, 9].includes(n);
      this.objects.push({ id: n, kind: this.kind === 'convoy' ? 'enemy' : mine ? 'mine' : 'crate',
        x: lanes[n], y: 180, radius: mine ? 28 : 25, hp: mine ? 1 : 0.55, maxHp: mine ? 1 : 0.55 });
    }
    const drone = this.objects.find(object => object.kind === 'drone');
    if (drone) drone.x = 270 + Math.sin(this.time * 0.4) * 100;
    for (const object of this.objects) {
      if (object.kind === 'drone') continue;
      if (object.kind === 'enemy' && drone && object.y > 350) {
        // The approach visibly bends toward the ally before a convoy hit.
        // An enemy in another lane must never damage a remote drone invisibly.
        object.x += (drone.x - object.x) * Math.min(1, dt * 1.8);
      }
      object.y += dt * (this.kind === 'salvage' ? 235 : 190);
      if (object.kind !== 'mine' && object.y < this.playerY - 40 && Math.abs(this.playerX - object.x) < 48) {
        object.hp -= dt * (this.overdrive > 0 ? 3.4 : 1.7);
        if (object.hp <= 0) { this.completed++; this.audioEvents.push(object.kind === 'crate' ? 'coin' : 'kill'); this.tell(object.kind === 'crate' ? 'Cargo secured' : 'Drone covered'); }
      }
      if (object.kind === 'enemy' && drone && object.hp > 0 && object.y >= drone.y - 20) {
        if (this.overdrive <= 0) { drone.hp = Math.max(0, drone.hp - 1); this.mistakes++; this.tell('Drone hit · collected progress kept'); this.audioEvents.push('hurt'); }
        else { this.completed++; this.audioEvents.push('kill'); }
        object.hp = 0;
      } else if (object.kind === 'mine' && object.y >= this.playerY - 30 && object.y < this.playerY + 40 && Math.abs(this.playerX - object.x) < 52) {
        if (this.overdrive <= 0) { this.mistakes++; this.tell('Close call · cargo kept'); this.audioEvents.push('hurt'); }
        object.hp = 0;
      }
    }
    this.objects = this.objects.filter(object => object.kind === 'drone' || (object.hp > 0 && object.y < this.playerY + 60));
  }
  private tell(text: string): void { this.feedback = text; this.feedbackTimer = 1.8; }
  private finish(): void {
    const drone = this.objects.find(object => object.kind === 'drone');
    const success = this.kind === 'relay' ? this.completed === 3 : this.kind === 'salvage' ? this.completed >= 3 : !!drone && drone.hp > 0;
    const score = this.kind === 'relay' ? Math.round(this.completed / 3 * 100) : this.kind === 'salvage'
      ? Math.round(Math.min(1, this.completed / 6) * 100) : Math.round((drone?.hp ?? 0) / 5 * 70 + Math.min(1, this.completed / 11) * 30);
    this.result = { kind: this.kind, score, stars: success ? score >= 90 ? 3 : score >= 65 ? 2 : 1 : 0,
      success, perfect: success && score === 100 && this.mistakes === 0, seconds: Math.min(this.time, this.duration),
      discoveryId: success ? this.kind === 'relay' ? 'relay-complete' : this.kind === 'salvage' ? 'salvage-complete' : 'convoy-complete' : null };
    this.status = 'won'; this.audioEvents.push(success ? 'win' : 'gate');
    this.tell(success ? 'Practice complete · replay whenever you like' : 'Progress kept · free replay, no penalty');
  }
  get state(): ActivityDrawInfo { return this.drawInfo; }
  get drawInfo(): ActivityDrawInfo {
    const def = ACTIVITIES.find(activity => activity.id === this.kind)!;
    const prompt = this.kind === 'relay' ? (this.time < 1.5 ? 'LEFT → RIGHT → CENTER' : this.step < 3 ? `CHARGE ${this.targets[this.sequence[this.step]].label}` : 'SIGNAL RESTORED')
      : this.kind === 'salvage' ? 'SHOOT CARGO · DODGE MINES' : 'COVER THE SURVEY DRONE';
    return { kind: this.kind, title: def.name, prompt, helper: 'STEER · AUTO FIRE · SPACE / E FOR OVERDRIVE', status: this.status,
      time: this.time, duration: this.duration, timeLeft: Math.max(0, this.duration - this.time), playerX: this.playerX, playerY: this.playerY,
      energy: this.energy, overdrive: this.overdrive, completed: this.completed, total: this.kind === 'relay' ? 3 : this.kind === 'salvage' ? 6 : 11,
      sequence: [...this.sequence], step: this.step, preview: this.kind === 'relay' && this.time < 1.5,
      targets: this.targets, objects: this.objects, bullets: this.bullets, feedback: this.feedback, feedbackTimer: this.feedbackTimer, result: this.result };
  }
}
export class SignalRelay extends Activity { constructor(best = 0) { super('relay', best); } }
export function recordActivityResult(state: DiscoveryState, result: ActivityResult): boolean {
  state.activityBest[result.kind] = Math.max(state.activityBest[result.kind], scoreValue(result.score));
  state.relayBest = state.activityBest.relay;
  return result.discoveryId ? recordDiscovery(state, result.discoveryId) : false;
}
