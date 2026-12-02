// Synthesised audio: layered combat cues and an adaptive step-sequenced
// soundtrack, all built from oscillators and filtered noise (no samples).
// Every voice has an envelope and an end time; nothing plays before a gesture.
// Optional nodes (compressor, delay) are feature-detected so the engine also
// runs against minimal Web Audio implementations.

type Wave = OscillatorType;
interface BiomeScore { root: number; tempo: number; bass: number[]; arp: number[]; wave: Wave }

// Semitone offsets from the root. Each chapter gets its own key, tempo and riff.
const SCORES: Record<string, BiomeScore> = {
  ocean: { root: 73.42, tempo: 118, bass: [0, 0, 7, 0, 3, 3, 10, 7], arp: [12, 15, 19, 22, 19, 15, 24, 19], wave: 'triangle' },
  canyon: { root: 55, tempo: 110, bass: [0, 0, 1, 0, 5, 5, 3, 1], arp: [12, 13, 17, 20, 17, 13, 24, 20], wave: 'sawtooth' },
  void: { root: 82.41, tempo: 124, bass: [0, 7, 0, 10, 0, 7, 3, 5], arp: [12, 19, 22, 24, 27, 24, 22, 19], wave: 'square' },
  storm: { root: 65.41, tempo: 128, bass: [0, 0, 0, 3, 5, 5, 5, 7], arp: [15, 12, 19, 15, 22, 19, 24, 22], wave: 'sawtooth' },
  rift: { root: 61.74, tempo: 132, bass: [0, 6, 0, 7, 0, 6, 3, 1], arp: [12, 18, 19, 24, 18, 19, 25, 24], wave: 'square' },
};
const semi = (root: number, steps: number): number => root * Math.pow(2, steps / 12);

// Minimum seconds between two plays of the same cue.
const GAPS: Record<string, number> = { kill: 0.045, killHeavy: 0.09, coin: 0.06, blast: 0.08, boom: 0.1, mark: 0.1, ignite: 0.15, enemyShot: 0.1, dodge: 0.2 };

export class AudioEngine {
  muted = false;
  musicMuted = false;
  /** Current kill chain; raises the pitch of kill pops so a streak sounds like one. */
  chain = 0;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private echo: GainNode | null = null; // send into the delay line, when available
  private noiseBuffer: AudioBuffer | null = null;
  private last = new Map<string, number>();
  private nextBeat = 0;
  private beat = 0;
  private musicVoices = new Set<AudioScheduledSourceNode>();
  constructor() {
    if (typeof window !== 'undefined') {
      try { this.muted = localStorage.getItem('tb.sound') === 'off'; this.musicMuted = localStorage.getItem('tb.music') === 'off'; } catch { /* optional storage */ }
      window.addEventListener('pointerdown', () => this.unlock());
      // iOS Safari only counts the end of a touch as a user gesture.
      window.addEventListener('pointerup', () => this.unlock());
      window.addEventListener('touchend', () => this.unlock());
      window.addEventListener('keydown', () => this.unlock());
      window.addEventListener('click', () => this.unlock());
      window.addEventListener('blur', () => this.stopMusic());
      document.addEventListener('visibilitychange', () => { if (document.hidden) { this.stopMusic(); this.keepAlive?.pause(); } });
    }
  }
  unlock(): void {
    if (this.muted || typeof AudioContext === 'undefined') return;
    if (!this.context) {
      const ctx = this.context = new AudioContext();
      this.master = ctx.createGain(); this.master.gain.value = 0.55;
      // A gentle limiter keeps stacked explosions from clipping.
      let out: AudioNode = ctx.destination;
      if (typeof ctx.createDynamicsCompressor === 'function') {
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -14; limiter.knee.value = 18; limiter.ratio.value = 6; limiter.attack.value = 0.004; limiter.release.value = 0.18;
        limiter.connect(ctx.destination); out = limiter;
      }
      this.master.connect(out);
      // Short feedback echo gives the synth voices some space.
      if (typeof ctx.createDelay === 'function') {
        const send = ctx.createGain(), delay = ctx.createDelay(0.6), feedback = ctx.createGain(), tone = ctx.createBiquadFilter();
        send.gain.value = 1; delay.delayTime.value = 0.21; feedback.gain.value = 0.3; tone.type = 'lowpass'; tone.frequency.value = 2400;
        send.connect(delay); delay.connect(tone); tone.connect(feedback); feedback.connect(delay); tone.connect(this.master);
        this.echo = send;
      }
      const length = Math.floor(ctx.sampleRate * 0.9);
      this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    // iOS reports 'interrupted' after a call or app switch; anything but 'running' needs a resume.
    if (this.context.state !== 'running') void this.context.resume()?.catch(() => { /* needs a later gesture */ });
    this.wakePhone();
  }
  private keepAlive: HTMLAudioElement | null = null;
  private primed = false;
  /**
   * iPhones treat Web Audio as "ambient" sound: the ring/silent switch mutes it
   * and it stays locked until something plays inside a touch. Three nudges, all
   * harmless elsewhere: ask for the playback audio session, loop a silent
   * media element (media playback ignores the silent switch), and play one
   * silent sample on the context during the gesture.
   */
  private wakePhone(): void {
    const ctx = this.context;
    if (!ctx || typeof document === 'undefined' || typeof (document as Document).createElement !== 'function') return;
    try { const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession; if (session) session.type = 'playback'; } catch { /* not supported */ }
    try {
      if (!this.keepAlive) {
        // a quarter second of 8-bit silence, built in memory
        const samples = 2000, wav = new Uint8Array(44 + samples), view = new DataView(wav.buffer);
        const text = (offset: number, value: string): void => { for (let i = 0; i < value.length; i++) wav[offset + i] = value.charCodeAt(i); };
        text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
        view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, samples, true);
        wav.fill(128, 44);
        const audio = document.createElement('audio');
        audio.src = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
        audio.loop = true; audio.preload = 'auto'; audio.setAttribute('playsinline', ''); audio.setAttribute('x-webkit-airplay', 'deny');
        this.keepAlive = audio;
      }
      if (this.keepAlive.paused) void this.keepAlive.play().catch(() => { /* needs a later gesture */ });
    } catch { /* media elements unavailable */ }
    if (!this.primed && ctx.state === 'running') {
      try { const source = ctx.createBufferSource(); source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate); source.connect(ctx.destination); source.start(0); this.primed = true; } catch { /* ignore */ }
    }
  }
  toggle(): void {
    this.muted = !this.muted;
    if (this.master && this.context) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.context.currentTime, 0.02);
    try { localStorage.setItem('tb.sound', this.muted ? 'off' : 'on'); } catch { /* optional storage */ }
    if (this.muted) this.keepAlive?.pause(); else this.unlock();
  }
  toggleMusic(): void {
    this.musicMuted = !this.musicMuted;
    if (this.musicMuted) this.stopMusic();
    try { localStorage.setItem('tb.music', this.musicMuted ? 'off' : 'on'); } catch { /* optional storage */ }
  }
  private track(source: AudioScheduledSourceNode, music: boolean): void {
    if (music) { this.musicVoices.add(source); source.onended = () => this.musicVoices.delete(source); }
  }
  private tone(hz: number, endHz: number, start: number, duration: number, volume: number, type: Wave = 'sine', music = false, wet = 0): void {
    const ctx = this.context!, osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(hz, start); osc.frequency.exponentialRampToValueAtTime(Math.max(1, endHz), start + duration);
    gain.gain.setValueAtTime(0.0001, start); gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.018, duration / 4)); gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain); gain.connect(this.master!); this.track(osc, music);
    let send: GainNode | null = null;
    if (wet > 0 && this.echo) { send = ctx.createGain(); send.gain.value = wet; gain.connect(send); send.connect(this.echo); }
    osc.onended = () => { osc.disconnect(); gain.disconnect(); send?.disconnect(); this.musicVoices.delete(osc); };
    osc.start(start); osc.stop(start + duration + 0.01);
  }
  private noise(start: number, duration: number, volume: number, frequency: number, music = false, shape: BiquadFilterType = 'lowpass', endFrequency = 0): void {
    const ctx = this.context!, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = this.noiseBuffer; filter.type = shape; filter.frequency.value = frequency;
    if (endFrequency > 0) { filter.frequency.setValueAtTime(frequency, start); filter.frequency.exponentialRampToValueAtTime(endFrequency, start + duration); }
    gain.gain.setValueAtTime(volume, start); gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter); filter.connect(gain); gain.connect(this.master!); this.track(source, music);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); this.musicVoices.delete(source); };
    source.start(start); source.stop(start + duration);
  }
  play(event: string): void {
    const ctx = this.context;
    if (this.muted || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime, gun = event.startsWith('shot:');
    if (now - (this.last.get(event) ?? -1) < (gun ? 0.14 : GAPS[event] ?? 0.12)) return;
    this.last.set(event, now);
    const vary = 0.94 + Math.random() * 0.12; // a little pitch drift keeps repeats from sounding stamped
    if (gun) {
      const kind = event.slice(5);
      if (kind === 'rocket' || kind === 'seeker') { this.tone(115, 38, now, 0.15, 0.085, 'triangle'); this.noise(now, 0.16, 0.06, 900, false, 'bandpass', 3200); }
      else if (kind === 'laser') { this.tone(1050, 250, now, 0.08, 0.027, 'sawtooth'); this.tone(1700 * vary, 650, now, 0.06, 0.025); }
      else if (kind === 'inferno') this.noise(now, 0.13, 0.05, 2700, false, 'bandpass', 700);
      else if (kind === 'sniper') { this.noise(now, 0.07, 0.085, 5200); this.tone(165 * vary, 40, now, 0.13, 0.085, 'triangle'); this.tone(2200, 500, now, 0.05, 0.02); }
      else if (kind === 'shotgun') { this.noise(now, 0.1, 0.095, 2300); this.tone(120 * vary, 45, now, 0.11, 0.075, 'triangle'); }
      else if (kind === 'ricochet') { this.tone(680 * vary, 320, now, 0.07, 0.055, 'triangle'); this.tone(1360 * vary, 900, now + 0.03, 0.05, 0.02); }
      else if (kind === 'frost') { this.tone(1300 * vary, 600, now, 0.08, 0.035); this.noise(now, 0.05, 0.03, 6000, false, 'highpass'); }
      else if (kind === 'burst') { this.noise(now, 0.04, 0.05, 4600); this.tone(310 * vary, 110, now, 0.05, 0.05, 'square'); }
      else if (kind === 'smg') { this.noise(now, 0.035, 0.05, 5200); this.tone(260 * vary, 90, now, 0.045, 0.045, 'triangle'); }
      else { this.noise(now, 0.045, 0.05, 4200); this.tone(230 * vary, 75, now, 0.055, 0.05, 'triangle'); }
      return;
    }
    switch (event) {
      case 'kill': {
        // Each kill in a chain steps up a pentatonic ladder.
        const ladder = [0, 2, 4, 7, 9], step = Math.min(24, Math.floor(this.chain / 4));
        const hz = 420 * Math.pow(2, (ladder[step % 5] + 12 * Math.floor(step / 5)) / 12);
        this.noise(now, 0.045, 0.03, 2600, false, 'bandpass'); this.tone(hz, hz * 0.7, now, 0.07, 0.03, 'triangle');
        return;
      }
      case 'killHeavy': this.tone(150 * vary, 48, now, 0.2, 0.11, 'triangle'); this.noise(now, 0.16, 0.07, 1500, false, 'lowpass', 400); return;
      case 'shatter': this.noise(now, 0.09, 0.03, 7200, false, 'highpass'); [1720, 2230, 2940].forEach((hz, i) => this.tone(hz, hz * 0.6, now + i * 0.012, 0.12, 0.018, 'sine', false, 0.4)); return;
      case 'shieldbreak': this.noise(now, 0.18, 0.06, 6400, false, 'highpass'); [1300, 1950, 2600, 3300].forEach((hz, i) => this.tone(hz * vary, hz * 0.5, now + i * 0.018, 0.2, 0.022, 'sine', false, 0.5)); this.tone(180, 60, now, 0.18, 0.07, 'triangle'); return;
      case 'mark': this.tone(1120, 760, now, 0.065, 0.02, 'triangle'); return;
      case 'ignite': this.noise(now, 0.12, 0.028, 1700); this.tone(90, 60, now, 0.1, 0.02, 'triangle'); return;
      case 'coin': this.tone(990, 1320, now, 0.07, 0.035, 'sine', false, 0.3); return;
      case 'boom': case 'slam': this.tone(95, 27, now, 0.34, 0.17, 'triangle'); this.noise(now, 0.3, 0.13, 1300, false, 'lowpass', 180); return;
      case 'blast': this.tone(140 * vary, 34, now, 0.26, 0.14, 'triangle'); this.noise(now, 0.22, 0.1, 2400, false, 'lowpass', 300); this.tone(620 * vary, 180, now, 0.09, 0.03, 'square'); return;
      case 'strike': this.tone(70, 22, now, 0.6, 0.2, 'triangle'); this.noise(now, 0.55, 0.16, 2200, false, 'lowpass', 120); this.noise(now, 0.08, 0.1, 7000, false, 'highpass'); return;
      case 'strikeTrack': this.tone(880, 880, now, 0.08, 0.035, 'square'); this.tone(880, 880, now + 0.13, 0.08, 0.035, 'square'); return;
      case 'strikeLock': [0, 0.11, 0.22].forEach(t => this.tone(1320, 1320, now + t, 0.07, 0.045, 'square')); this.tone(2400, 300, now, 0.75, 0.03, 'sine'); return;
      case 'storm': this.noise(now, 0.5, 0.04, 900, false, 'bandpass', 5200); this.tone(60, 90, now, 0.5, 0.05, 'sawtooth'); return;
      case 'thunder': this.noise(now, 0.06, 0.16, 8000, false, 'highpass'); this.noise(now + 0.03, 0.7, 0.16, 1800, false, 'lowpass', 90); this.tone(80, 24, now, 0.6, 0.16, 'triangle'); return;
      case 'wall': this.tone(110, 330, now, 0.3, 0.05, 'sawtooth', false, 0.4); this.tone(220, 660, now, 0.3, 0.03, 'sine', false, 0.4); return;
      case 'relay': [660, 990, 1320].forEach((hz, i) => this.tone(hz, hz, now + i * 0.06, 0.1, 0.04, 'sine', false, 0.5)); return;
      case 'broadside': this.tone(1800, 120, now, 0.32, 0.09, 'sawtooth', false, 0.4); this.noise(now, 0.3, 0.12, 5200, false, 'bandpass', 500); this.tone(90, 30, now, 0.35, 0.15, 'triangle'); return;
      case 'totem': this.tone(523, 523, now, 0.5, 0.05, 'sine', false, 0.6); this.tone(784, 784, now, 0.4, 0.03, 'sine', false, 0.6); return;
      case 'charge': this.noise(now, 0.45, 0.09, 500, false, 'bandpass', 3600); this.tone(90, 220, now, 0.4, 0.07, 'sawtooth'); return;
      case 'windup': this.tone(70, 150, now, 0.5, 0.06, 'sawtooth'); return;
      case 'egg': this.tone(300 * vary, 90, now, 0.16, 0.06, 'sine'); this.noise(now, 0.12, 0.04, 800, false, 'bandpass'); return;
      case 'split': this.tone(520, 260, now, 0.08, 0.05, 'triangle'); this.tone(700, 350, now + 0.05, 0.08, 0.05, 'triangle'); return;
      case 'enemyShot': this.tone(760 * vary, 180, now, 0.16, 0.05, 'square'); return;
      case 'bossWarn': [0, 0.42, 0.84].forEach(t => { this.tone(220, 180, now + t, 0.32, 0.09, 'sawtooth', false, 0.3); this.tone(440, 360, now + t, 0.32, 0.04, 'square'); }); return;
      case 'invest': [660, 440, 330].forEach((hz, i) => this.tone(hz, hz, now + i * 0.07, 0.12, 0.05, 'triangle')); return;
      case 'barrage': this.tone(2400, 500, now, 0.28, 0.05, 'sine'); this.tone(80, 25, now + 0.24, 0.6, 0.2, 'triangle'); this.noise(now + 0.24, 0.6, 0.16, 2000, false, 'lowpass', 150); return;
    }
    const notes: Record<string, number[]> = { recruit: [440, 660, 880], pickup: [380, 570, 760], ability: [165, 330, 660, 990], victory: [392, 494, 587, 784], hurt: [140, 85], warning: [260, 200], chain: [740, 990], ready: [660, 990, 1320], dodge: [520, 780], ui: [580], upgrade: [330, 440, 660], research: [262, 330, 392, 524, 784], signal: [392, 587, 494, 784], gate: [440, 660], win: [392, 494, 587, 784], prestige: [196, 294, 392, 494, 587, 784], 'ability:runner': [330, 660, 990, 1320], 'ability:bastion': [110, 165, 220, 330], 'ability:engineer': [262, 392, 524, 784] };
    (notes[event] ?? [400]).forEach((hz, i) => this.tone(hz, event === 'hurt' ? hz * 0.7 : hz * 1.02, now + i * 0.065, event === 'ui' ? 0.055 : 0.16, event === 'ui' ? 0.045 : 0.09, event === 'hurt' ? 'triangle' : 'sine', false, event === 'ui' || event === 'hurt' ? 0 : 0.35));
    if (event.startsWith('ability')) { this.noise(now, 0.4, 0.08, 600, false, 'bandpass', 6000); this.tone(55, 220, now, 0.4, 0.09, 'sawtooth'); }
    if (event === 'hurt') this.noise(now, 0.12, 0.07, 900);
    if (event === 'victory') this.tone(98, 98, now, 0.9, 0.08, 'triangle', false, 0.4);
  }
  private stopMusic(): void {
    for (const voice of this.musicVoices) { try { voice.stop(); } catch { /* already ended */ } }
    this.musicVoices.clear(); this.nextBeat = 0;
  }
  /**
   * Adaptive soundtrack. A sixteen-step sequencer whose layers follow the
   * fight: bass and hats always, kick once the chain builds, snare and lead
   * for bosses and long chains. `overdrive` doubles the hats.
   */
  update(active: boolean, biome = 'ocean', boss = false, combo = 0, overdrive = false): void {
    const ctx = this.context;
    if (!active || this.muted || this.musicMuted || !ctx || ctx.state !== 'running') { if (this.musicVoices.size) this.stopMusic(); return; }
    const score = SCORES[biome] ?? SCORES.ocean;
    const now = ctx.currentTime, step = 60 / (score.tempo * (boss ? 1.08 : 1)) / 4; // sixteenth notes
    if (this.nextBeat < now - step * 2 || this.nextBeat === 0) { this.nextBeat = now; this.beat = 0; }
    // Schedule only the next step. Pauses cancel all soundtrack voices.
    if (this.nextBeat > now + 0.05) return;
    const start = Math.max(now, this.nextBeat), s = this.beat % 16, bar = Math.floor(this.beat / 16);
    const intense = boss || combo >= 15, driving = intense || combo >= 5;
    // harmony moves every bar: i – VI – III – VII
    const shift = [0, -4, 3, -2][bar % 4], root = semi(score.root, shift);
    // Phone speakers reproduce almost nothing below ~200 Hz, so every low part
    // is doubled an octave or two up and the melody sits in the midrange.
    if (s % 2 === 0) {
      const note = semi(root, score.bass[(s / 2) % 8]);
      this.tone(note, note, start, step * 1.8, 0.05, score.wave === 'square' ? 'triangle' : score.wave, true);
      this.tone(note * 2, note * 2, start, step * 1.6, 0.034, 'triangle', true);
      this.tone(note * 4, note * 4, start, step * 0.9, 0.014, 'triangle', true);
      if (s % 8 === 0) this.tone(note / 2, note / 2, start, step * 7, 0.035, 'sine', true);
    }
    if (s % 4 === 0 && (driving || s % 8 === 0)) {
      this.tone(130, 40, start, 0.13, intense ? 0.095 : 0.065, 'sine', true);
      this.tone(520, 150, start, 0.045, intense ? 0.05 : 0.036, 'triangle', true); // the audible "knock" of the kick
    }
    if (s % 8 === 4 && driving) this.noise(start, 0.11, intense ? 0.05 : 0.03, 1800, true, 'bandpass');
    if (s % 2 === 1 || overdrive || (intense && s % 4 === 2)) this.noise(start, 0.035, driving ? 0.034 : 0.024, 7000, true, 'highpass');
    // melody: a plucked riff that is always there, busier and brighter when the fight heats up
    if (s % 2 === 0 || intense || overdrive) {
      const lead = semi(root, score.arp[(s + (bar % 2 ? 3 : 0)) % 8]) * 2;
      this.tone(lead, lead, start, step * (intense ? 1.2 : 1.7), intense ? 0.04 : 0.03, intense ? score.wave : 'triangle', true, 0.5);
    }
    if (s % 8 === 0) {
      const pad = semi(root, 24 + [0, 7, 3, 10][(s / 8 + bar) % 4]);
      this.tone(pad, pad, start, step * 8, 0.02, 'sine', true, 0.5);
      this.tone(pad * 1.5, pad * 1.5, start, step * 8, 0.012, 'sine', true, 0.5);
    }
    this.beat++; this.nextBeat = start + step;
  }
}
