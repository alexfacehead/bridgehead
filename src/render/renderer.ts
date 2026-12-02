import { VIRTUAL } from '../game/config';
import { World } from '../game/world';
import { Assets } from '../engine/assets';
import { WEAPONS, weaponStats } from '../game/weapons';
import { clusterRadius } from '../game/formation';
import type { Boss, Gate, Mob } from '../game/entities';
import type { Screen, MenuButton } from '../ui/screen';
import type { Activity } from '../game/discovery';
import { FIELD_SYNERGIES } from '../game/upgrades';
import { ARMORY_TIERS } from '../meta/profile';
import { SpriteBank, rgba, shade, type Sprite, type AtlasUnit } from './sprites';
import { Backdrop, biomeLook, type BiomeLook } from './backdrop';
import { mobInfo } from '../game/enemies';

const W = VIRTUAL.width, H = VIRTUAL.height;
const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';
const MONO = '"SFMono-Regular", Consolas, monospace';
const TAU = Math.PI * 2;
type Ctx = CanvasRenderingContext2D;
// Flat palettes for the small practice activities.
const PALETTES: Record<string, { sea: string; deep: string; deck: string; tile: string; edge: string; glow: string }> = {
  ocean: { sea: '#178a9e', deep: '#075b73', deck: '#b8c2bd', tile: '#ced4c9', edge: '#173747', glow: '#83f4ed' },
  canyon: { sea: '#b46b43', deep: '#6a3e31', deck: '#bb9f82', tile: '#d0b49a', edge: '#49342f', glow: '#ffc48b' },
  void: { sea: '#36305f', deep: '#151e39', deck: '#6f8190', tile: '#8a9ba6', edge: '#1c2941', glow: '#bfa4ff' },
};
const GATE_STYLE: Record<string, { color: string; label: string }> = {
  bump: { color: '#58f0b4', label: 'RECRUIT' },
  mult: { color: '#ffd76a', label: 'SQUAD MULTIPLIER' },
  charge: { color: '#54d3ff', label: 'SHOOT TO UPGRADE' },
  ready: { color: '#58f0b4', label: 'READY TO COLLECT' },
  energy: { color: '#7fe9ff', label: 'OVERDRIVE CHARGE' },
  shield: { color: '#a9c8ff', label: 'AEGIS SHIELD' },
  invest: { color: '#ffc46b', label: 'SEND SCOUTS' },
  barrage: { color: '#ff9a72', label: 'FIRE MISSION' },
  boost: { color: '#8ad8ff', label: 'RAPID FEED' },
};

export class Renderer {
  clock = 0;
  reducedEffects = false;
  /** Optional frame-time readout (toggled in settings). */
  perfText = '';
  private bank: SpriteBank;
  private backdrop: Backdrop;
  private bossGhost = 1; // trailing boss health bar
  private bossRef: Boss | null = null;

  constructor(private assets: Assets | null = null) {
    this.bank = new SpriteBank(assets);
    this.backdrop = new Backdrop(this.bank);
  }

  /** Called when the canvas resolution changes so sprites stay crisp. */
  setPixelScale(pixelScale: number): void { this.bank.setResolution(pixelScale); }

  // ---- primitives ----------------------------------------------------------

  private text(ctx: Ctx, value: string, x: number, y: number, size = 18, color = '#ecf6f7', weight = 600, align: CanvasTextAlign = 'left'): void {
    ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${FONT}`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(value, x, y);
  }
  /** Text with a dark outline: stays readable over any deck or effect. */
  private label(ctx: Ctx, value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center'): void {
    ctx.font = `800 ${size}px ${FONT}`; ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(6,20,32,0.85)'; ctx.lineWidth = Math.max(2.5, size * 0.24);
    ctx.strokeText(value, x, y); ctx.fillStyle = color; ctx.fillText(value, x, y);
  }
  private box(ctx: Ctx, x: number, y: number, w: number, h: number, color: string | CanvasGradient, r = 12, stroke?: string): void {
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
  }
  private line(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, color: string, width = 1): void {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  private ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string): void {
    ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fill();
  }
  // The road narrows toward the horizon; everything on it shares this projection.
  private scale = (y: number): number => 0.72 + Math.max(0, Math.min(1, y / H)) * 0.28;
  private px = (x: number, y: number): number => W / 2 + (x - W / 2) * this.scale(y);
  private actor(ctx: Ctx, x: number, y: number, draw: () => void): void {
    ctx.save(); ctx.translate(this.px(x, y), y); const s = this.scale(y); ctx.scale(s, s); draw(); ctx.restore();
  }
  /** Draw a baked sprite centred on (x, y), scaled by k. */
  private stamp(ctx: Ctx, sprite: Sprite, x: number, y: number, k = 1): void {
    ctx.drawImage(sprite.img, x - sprite.w * k / 2, y - sprite.h * k / 2, sprite.w * k, sprite.h * k);
  }
  private glow(ctx: Ctx, color: string, x: number, y: number, size: number, alpha = 1): void {
    const sprite = this.bank.glow(color);
    if (!sprite) return;
    ctx.globalAlpha = alpha; ctx.drawImage(sprite.img, x - size / 2, y - size / 2, size, size); ctx.globalAlpha = 1;
  }
  private bar(ctx: Ctx, x: number, y: number, w: number, h: number, fraction: number, color: string): void {
    ctx.fillStyle = 'rgba(8,22,32,0.72)'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    const f = Math.max(0, Math.min(1, fraction));
    if (f > 0) { ctx.fillStyle = color; ctx.fillRect(x, y, w * f, h); }
  }
  private health(ctx: Ctx, x: number, y: number, w: number, f: number, color: string): void {
    this.box(ctx, x, y, w, 5, '#152e3a66', 2);
    if (f > 0) this.box(ctx, x, y, w * Math.max(0, Math.min(1, f)), 5, color, 2);
  }
  /** Legacy unit draw used by menus and practice activities (0 marine, 1 crawler, 2 brute, 3 drone). */
  private unit(ctx: Ctx, cell: number, size: number, rotation = 0, flash = false, tint?: string): void {
    const kinds: AtlasUnit[] = ['marine', 'crawler', 'brute', 'drone'];
    if (cell === 0) {
      const marine = this.bank.marine(tint ?? '#3a86ff', '#c9defc', 0, flash);
      if (marine) { this.stamp(ctx, marine, 0, 0, size / 38); return; }
    }
    const sprite = this.bank.unit(kinds[cell] ?? 'crawler', size, tint && cell !== 0 ? { tint, tintAlpha: 0.35 } : undefined, flash);
    if (sprite) {
      ctx.save(); if (cell !== 0 && rotation) ctx.rotate(rotation); this.stamp(ctx, sprite, 0, 0); ctx.restore();
    } else {
      const color = ['#388bc2', '#e79951', '#ae4e4a', '#8b70b2'][cell] ?? '#e79951';
      this.box(ctx, -size * 0.35, -size * 0.3, size * 0.7, size * 0.6, flash ? '#ffffff' : color, 8);
      this.ellipse(ctx, 0, -size * 0.15, size * 0.16, size * 0.17, '#c9eeed');
    }
  }

  // ---- battlefield ---------------------------------------------------------

  // Build the sprites a level will need while its title card is on screen, a
  // couple per frame, so nothing is baked in the middle of a fight.
  private warmFor: unknown = null;
  private warmQueue: (() => void)[] = [];
  private prewarm(world: World): void {
    if (this.warmFor !== world.level) {
      this.warmFor = world.level; this.warmQueue = [];
      if (!this.bank.enabled) return;
      const kinds = new Set<Mob['kind']>(['grunt', 'swarm']);
      for (const event of world.level.events) {
        if (event.type === 'mobWave' || event.type === 'stream') kinds.add(event.mob.kind ?? 'grunt');
        if (event.type === 'barrel') { const weapon = WEAPONS[event.drops]; if (weapon) this.warmQueue.push(() => { this.bank.bullet(weapon.bulletRange ? 'flame' : weapon.kind, weapon.color); }); }
        if (event.type === 'boss' || event.type === 'miniboss') {
          const mini = event.type === 'miniboss', color = event.color ?? '#b3102a';
          const kind: AtlasUnit = mini ? (event.archetype === 'gunner' ? 'drone' : event.archetype === 'spitter' ? 'crawler' : 'brute')
            : event.pattern === 'brood' ? 'crawler' : event.pattern === 'summon' || event.pattern === 'bastion' || event.pattern === 'architect' || event.pattern === 'tempest' ? 'drone' : 'brute';
          for (const flash of [false, true]) this.warmQueue.push(() => { this.bank.unit(kind, mini ? 134 : 244, { tint: color, tintAlpha: 0.34 }, flash); });
        }
      }
      for (const kind of kinds) for (const flash of [false, true]) this.warmQueue.push(() => { const info = mobInfo(kind); if (info.sprite === 'totem') this.totemSprite(flash); else this.bank.unit(info.sprite, info.size, info.recolor, flash); });
      for (const kind of ['bomb', 'bolt', 'slug']) this.warmQueue.push(() => { this.bank.enemyShot(kind); });
      this.warmQueue.push(() => { this.barrier(); this.frostRing(); this.wallStrip(); });
    }
    for (let i = 0; i < 2 && this.warmQueue.length; i++) this.warmQueue.shift()!();
  }

  draw(ctx: Ctx, world: World): void {
    const reduced = this.reducedEffects;
    world.fx.budget = reduced ? 0.4 : 1;
    this.prewarm(world);
    const biome = world.level.biome, look = biomeLook(biome);
    ctx.save();
    if (!reduced && world.shake > 0) ctx.translate(Math.sin(world.time * 83) * world.shake * 0.3, Math.cos(world.time * 71) * world.shake * 0.3);
    this.backdrop.draw(ctx, biome, world.bgScroll, world.time, world.roadLeft, world.roadRight, this.px, this.scale, reduced);
    this.decals(ctx, world);
    this.groundWarnings(ctx, world);
    this.gates(ctx, world, look);
    this.hazards(ctx, world, look);
    this.supplies(ctx, world, look);
    this.missionObjects(ctx, world);
    this.enemies(ctx, world);
    this.walls(ctx, world);
    for (const mini of world.miniBosses) this.boss(ctx, mini, world);
    if (world.boss) this.boss(ctx, world.boss, world);
    this.relays(ctx, world);
    this.enemyShots(ctx, world);
    this.squad(ctx, world);
    this.bullets(ctx, world);
    this.effects(ctx, world);
    this.storms(ctx, world);
    this.squadBadge(ctx, world);
    this.telegraphs(ctx, world, look); // Danger cues stay above projectile and impact effects.
    this.floaters(ctx, world);
    this.backdrop.atmosphere(ctx, biome, world.bgScroll, world.time, reduced, world.fx.flash);
    if (world.overdriveTimer > 0 && !reduced) this.overdriveVeil(ctx, world);
    ctx.restore();
    this.hud(ctx, world, look);
    if (!reduced && world.hurtTimer > 0 && world.overdriveTimer <= 0) {
      const danger = ctx.createRadialGradient(W / 2, H / 2, 170, W / 2, H / 2, 590);
      danger.addColorStop(0, '#ff675500'); danger.addColorStop(1, `rgba(238,78,61,${Math.min(1, world.hurtTimer) * 0.42})`);
      ctx.fillStyle = danger; ctx.fillRect(0, 0, W, H);
    }
    this.banners(ctx, world, look);
    if (world.status === 'weaponChoice') this.weaponChoice(ctx, world);
    if (world.status === 'fieldChoice') this.fieldChoice(ctx, world);
    if (world.status === 'paused') this.pause(ctx, world.pauseSelection);
    if (this.perfText) { this.box(ctx, 8, H - 26, 250, 20, '#06182acc', 5); this.text(ctx, this.perfText, 14, H - 16, 10, '#9fe6d8', 700); }
  }

  private decals(ctx: Ctx, world: World): void {
    const decals = world.fx.decals;
    if (!decals.length) return;
    for (const d of decals) {
      const k = this.scale(d.y), x = this.px(d.x, d.y), size = d.size * k * 2.2;
      const alpha = Math.min(1, d.life / 2.5) * (d.kind === 'scorch' ? 0.55 : 0.32);
      const sprite = this.bank.glow(d.kind === 'scorch' ? '#0a1219' : d.color, 48);
      if (!sprite) continue;
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite.img, x - size / 2, d.y - size * 0.34, size, size * 0.68);
    }
    ctx.globalAlpha = 1;
  }

  /** Lane fills drawn on the deck, under the units. Their outlines come later. */
  private groundWarnings(ctx: Ctx, world: World): void {
    const cy = world.cluster.y, t = world.time;
    for (const strike of world.strikes) {
      const locked = strike.state === 'lock', half = strike.width / 2;
      const pulse = locked ? 0.2 + 0.1 * Math.sin(t * 26) : 0.09;
      ctx.fillStyle = locked ? `rgba(240,64,48,${pulse})` : `rgba(255,196,84,${pulse})`;
      ctx.beginPath(); ctx.moveTo(this.px(strike.x - half, 120), 120); ctx.lineTo(this.px(strike.x + half, 120), 120);
      ctx.lineTo(this.px(strike.x + half, H), H); ctx.lineTo(this.px(strike.x - half, H), H); ctx.closePath(); ctx.fill();
    }
    for (const m of world.mobs) {
      if (!m.alive || m.kind !== 'charger' || m.state === 'advance') continue;
      const half = 30, pulse = 0.14 + 0.08 * Math.sin(t * 22);
      ctx.fillStyle = `rgba(255,128,48,${pulse})`;
      ctx.beginPath(); ctx.moveTo(this.px(m.x - half, m.y), m.y); ctx.lineTo(this.px(m.x + half, m.y), m.y);
      ctx.lineTo(this.px(m.x + half, H), H); ctx.lineTo(this.px(m.x - half, H), H); ctx.closePath(); ctx.fill();
    }
    for (const boss of world.miniBosses) this.laneFill(ctx, boss, cy, t);
    if (world.boss) this.laneFill(ctx, world.boss, cy, t);
    // calm corridor under each storm eye: where to stand when the band arrives
    for (const band of world.storms) {
      if (band.crossed) continue;
      for (const eye of band.eyes) {
        if (eye.closed >= 1) continue;
        const half = eye.width / 2 * (1 - eye.closed);
        ctx.fillStyle = eye.doomed && (cy - band.y) / band.vy < 1.2 ? 'rgba(255,90,70,0.10)' : 'rgba(120,255,214,0.10)';
        ctx.beginPath(); ctx.moveTo(this.px(eye.x - half, band.y), band.y); ctx.lineTo(this.px(eye.x + half, band.y), band.y);
        ctx.lineTo(this.px(eye.x + half, cy + 30), cy + 30); ctx.lineTo(this.px(eye.x - half, cy + 30), cy + 30); ctx.closePath(); ctx.fill();
      }
    }
    // relay footprint
    for (const relay of world.relays) {
      if (relay.life <= 0) continue;
      const ready = relay.cooldown <= 0, a = 0.05 + relay.charge * 0.12 + (relay.flash > 0 ? 0.25 : 0);
      const top = relay.y - relay.boxH, bottom = relay.y - 14, hw = relay.boxW / 2;
      ctx.fillStyle = `rgba(110,240,255,${ready ? a : 0.03})`;
      ctx.beginPath(); ctx.moveTo(this.px(relay.x - hw, top), top); ctx.lineTo(this.px(relay.x + hw, top), top);
      ctx.lineTo(this.px(relay.x + hw, bottom), bottom); ctx.lineTo(this.px(relay.x - hw, bottom), bottom); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(140,247,255,${ready ? 0.45 + relay.charge * 0.5 : 0.18})`; ctx.lineWidth = 1.5; ctx.setLineDash([10, 8]); ctx.stroke(); ctx.setLineDash([]);
      // the pad to stand on
      const padX = this.px(relay.x, cy), linked = Math.abs(world.cluster.centerX - relay.x) < relay.radius;
      ctx.strokeStyle = linked ? '#aefaff' : 'rgba(140,247,255,0.55)'; ctx.lineWidth = linked ? 3 : 2;
      ctx.beginPath(); ctx.ellipse(padX, cy + 4, relay.radius, relay.radius * 0.42, 0, 0, TAU); ctx.stroke();
      if (relay.charge > 0) {
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.ellipse(padX, cy + 4, relay.radius + 6, relay.radius * 0.42 + 4, 0, -Math.PI / 2, -Math.PI / 2 + TAU * relay.charge); ctx.stroke();
      }
    }
  }

  private laneFill(ctx: Ctx, boss: Boss, cy: number, t: number): void {
    if (boss.state === 'dead' || (boss.windupTimer <= 0 && !boss.lunging)) return;
    const radius = boss.mini ? 55 : boss.halfWidth * 0.85;
    const x = this.px(boss.aimX, cy), pulse = 0.13 + Math.sin(t * 18) * 0.04;
    ctx.fillStyle = `rgba(227,59,50,${pulse})`;
    ctx.fillRect(x - radius, 110, radius * 2, cy - 65);
    this.ellipse(ctx, x, cy, radius, 38, '#ff685150');
  }

  private gates(ctx: Ctx, world: World, look: BiomeLook): void {
    for (const g of world.gates) {
      if (g.consumed) continue;
      const k = this.scale(g.y), x = this.px(g.x, g.y), y = g.y, hw = g.width / 2 * k;
      const broken = g.isBroken();
      const style = GATE_STYLE[g.subtype === 'charge' ? (broken ? 'ready' : 'charge') : g.subtype === 'bump' && g.multiplier > 1 ? 'mult' : g.subtype] ?? GATE_STYLE.bump;
      const color = style.color, h = 60 * k;
      // floor glow + panel
      this.ellipse(ctx, x, y + 14 * k, hw + 8, 13 * k, rgba(color, 0.2));
      const panel = this.gatePanel(color);
      if (panel) ctx.drawImage(panel.img, x - hw, y - 52 * k, hw * 2, h);
      else this.box(ctx, x - hw, y - 52 * k, hw * 2, h, rgba(color, 0.35), 6, color);
      // scanning shimmer
      if (!this.reducedEffects) {
        const sweep = ((g.shimmer * 0.9) % 1) * h;
        ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(x - hw + 3, y - 52 * k + sweep, hw * 2 - 6, 2.5 * k);
      }
      ctx.fillStyle = '#f4ffff'; ctx.fillRect(x - hw, y + 6 * k, hw * 2, 2.6 * k);
      // pylons
      for (const side of [-1, 1]) {
        const pxx = x + side * hw;
        ctx.fillStyle = '#122c3c'; ctx.beginPath(); ctx.roundRect(pxx - 5.5 * k, y - 64 * k, 11 * k, 84 * k, 3 * k); ctx.fill();
        ctx.fillStyle = color; ctx.fillRect(pxx - 2 * k, y - 60 * k, 4 * k, 66 * k);
        this.ellipse(ctx, pxx, y - 64 * k, 6.5 * k, 4.2 * k, '#e6fffb');
      }
      // value
      let value: string, sub = '';
      if (g.subtype === 'bump') value = g.multiplier > 1 ? '×' + g.multiplier : '+' + g.bumpTroops;
      else if (g.subtype === 'charge') value = broken ? '+' + g.projectedGain() : String(Math.ceil(g.remainingHealth()));
      else if (g.subtype === 'energy') value = '+' + g.value + '%';
      else if (g.subtype === 'shield') value = world.shield ? '+' + g.value : 'SHIELD';
      else if (g.subtype === 'invest') { value = `−${g.value}  ▸  +${g.payout}`; sub = `BACK IN ${g.delay}s`; }
      else if (g.subtype === 'barrage') value = 'STRIKE';
      else value = '+' + g.value + '%';
      const big = Math.min(34, hw * 2 / Math.max(3.2, value.length * 0.62)) * (g.subtype === 'invest' ? 0.86 : 1);
      this.label(ctx, value, x, y - 26 * k + (sub ? -5 * k : 0), big * k, '#ffffff');
      if (sub) this.label(ctx, sub, x, y - 7 * k, 9.5 * k, '#ffe7b8');
      if (g.subtype === 'charge' && !broken) {
        ctx.fillStyle = 'rgba(10,30,44,0.7)'; ctx.fillRect(x - hw + 9 * k, y - 4 * k, hw * 2 - 18 * k, 4 * k);
        ctx.fillStyle = '#c5f4ff'; ctx.fillRect(x - hw + 9 * k, y - 4 * k, (hw * 2 - 18 * k) * Math.max(0, 1 - g.accum / Math.max(1, g.threshold)), 4 * k);
      }
      // header chip
      const chipW = Math.max(96, style.label.length * 7.4) * k;
      this.box(ctx, x - chipW / 2, y - 86 * k, chipW, 21 * k, '#0b2536ee', 6 * k, rgba(color, 0.6));
      this.text(ctx, style.label, x, y - 75 * k, 10 * k, color, 800, 'center');
    }
    void look;
  }

  private gatePanel(color: string): Sprite | null {
    return this.bank.make('gate|' + color, 100, 60, (ctx, w, h) => {
      const fill = ctx.createLinearGradient(0, 0, 0, h);
      fill.addColorStop(0, rgba(color, 0.1)); fill.addColorStop(0.7, rgba(color, 0.42)); fill.addColorStop(1, rgba(color, 0.72));
      ctx.fillStyle = fill; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = rgba(color, 0.16);
      for (let y = 4; y < h; y += 7) ctx.fillRect(3, y, w - 6, 1.2);
      ctx.strokeStyle = rgba(color, 0.95); ctx.lineWidth = 2; ctx.strokeRect(1, 1, w - 2, h - 2);
    }, 2);
  }

  private hazards(ctx: Ctx, world: World, look: BiomeLook): void {
    for (const h of world.hazards) {
      if (!h.alive) continue;
      this.actor(ctx, h.x, h.y, () => {
        if (h.kind === 'mine') {
          const blink = Math.sin(world.time * 9) > 0;
          this.ellipse(ctx, 3, 14, 32, 13, '#20323c3d');
          ctx.strokeStyle = '#ff645e66'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, 4, 37 + Math.sin(world.time * 5) * 3, 24, 0, 0, TAU); ctx.stroke();
          this.ellipse(ctx, 0, 2, 29, 19, '#2c3a47');
          this.ellipse(ctx, 0, -3, 23, 15, h.hitFlash > 0 ? '#fff' : '#6b7c86');
          for (let i = 0; i < 6; i++) this.ellipse(ctx, Math.cos(i * TAU / 6) * 25, 1 + Math.sin(i * TAU / 6) * 15, 3.4, 2.6, '#1e2a34');
          this.ellipse(ctx, 0, -6, 8, 6, blink ? '#ffe3b8' : '#ff6a5a');
          if (blink && !this.reducedEffects) { ctx.globalCompositeOperation = 'lighter'; this.glow(ctx, '#ff5a48', 0, -6, 46, 0.7); ctx.globalCompositeOperation = 'source-over'; }
          this.label(ctx, 'MINE', 0, -39, 10, '#ffd0c4');
        } else {
          const hw = h.width / 2;
          this.ellipse(ctx, 5, 20, hw, 13, '#24344240');
          this.box(ctx, -hw, -24, h.width, 49, h.hitFlash > 0 ? '#eee' : '#3a5062', 6, '#92a5af');
          this.box(ctx, -hw + 5, -25, h.width - 10, 9, '#788e99', 3);
          for (let x = -hw + 10; x < hw - 5; x += 17) this.line(ctx, x, -8, x + 9, 12, '#ffcb74', 5);
          this.label(ctx, 'COVER', 0, -39, 10, '#dbe9ee');
          this.bar(ctx, -hw, 33, h.width, 4, h.hp / Math.max(1, h.maxHp), '#f8c76b');
        }
      });
    }
    void look;
  }

  private supplies(ctx: Ctx, world: World, look: BiomeLook): void {
    for (const b of world.barrels) {
      this.actor(ctx, b.x, b.y, () => {
        const weapon = WEAPONS[b.drops], color = weapon?.color ?? '#ffc779';
        this.ellipse(ctx, 5, 22, 31, 13, '#20323c3d');
        if (!this.reducedEffects) { ctx.globalCompositeOperation = 'lighter'; this.glow(ctx, color, 0, 0, 96, 0.3 + 0.1 * Math.sin(world.time * 4)); ctx.globalCompositeOperation = 'source-over'; }
        this.box(ctx, -27, -27, 54, 54, b.hitFlash > 0 ? '#fff6d6' : '#34495a', 7, '#d0e7e5');
        this.box(ctx, -24, -29, 48, 10, '#718a95', 3);
        this.box(ctx, -23, -5, 46, 22, color, 3);
        this.icon(ctx, 'weapon', 0, 5, 14, '#22313b');
        this.bar(ctx, -26, 35, 52, 4, b.hp / Math.max(1, b.maxHp), '#ffd286');
        const name = weapon?.name.toUpperCase() ?? 'SUPPLY';
        const chip = Math.max(86, name.length * 9);
        this.box(ctx, -chip / 2, -63, chip, 24, '#0c2636ee', 6, rgba(color, 0.7));
        this.text(ctx, name, 0, -51, 12, '#fff0cf', 800, 'center');
      });
    }
    for (const p of world.pickups) {
      this.actor(ctx, p.x, p.y, () => {
        const color = WEAPONS[p.weaponId]?.color ?? '#ffe066';
        this.ellipse(ctx, 0, 12, 24, 9, '#12354233');
        if (!this.reducedEffects) { ctx.globalCompositeOperation = 'lighter'; this.glow(ctx, color, 0, 0, 110, 0.55); ctx.globalCompositeOperation = 'source-over'; }
        ctx.save(); ctx.translate(0, Math.sin(p.bob * 5) * 5);
        this.box(ctx, -24, -25, 48, 48, '#0f2c42f0', 12, color);
        this.icon(ctx, 'weapon', 0, 0, 18, color); ctx.restore();
        this.label(ctx, 'GRAB', 0, -40, 10, color);
      });
    }
    void look;
  }

  // ---- enemies -------------------------------------------------------------

  private totemSprite(flash: boolean): Sprite | null {
    return this.bank.make('totem|' + (flash ? 1 : 0), 46, 62, (ctx, w, h) => {
      const cx = w / 2;
      ctx.fillStyle = '#2a2233'; ctx.beginPath(); ctx.ellipse(cx, h - 9, 17, 7, 0, 0, TAU); ctx.fill();
      const body = ctx.createLinearGradient(cx - 10, 0, cx + 10, 0);
      body.addColorStop(0, '#6d5a86'); body.addColorStop(0.5, '#3d3350'); body.addColorStop(1, '#231c30');
      ctx.fillStyle = body; ctx.strokeStyle = 'rgba(8,10,20,0.85)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(cx - 11, h - 9); ctx.lineTo(cx - 6, 24); ctx.lineTo(cx + 6, 24); ctx.lineTo(cx + 11, h - 9); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffd35a'; for (const y of [32, 40, 48]) ctx.fillRect(cx - 4, y, 8, 2.4);
      const gem = ctx.createLinearGradient(cx - 9, 4, cx + 9, 26);
      gem.addColorStop(0, '#fffbd6'); gem.addColorStop(0.5, '#ffd35a'); gem.addColorStop(1, '#e08a1e');
      ctx.fillStyle = gem; ctx.beginPath(); ctx.moveTo(cx, 3); ctx.lineTo(cx + 10, 15); ctx.lineTo(cx, 27); ctx.lineTo(cx - 10, 15); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.moveTo(cx, 5); ctx.lineTo(cx + 4, 14); ctx.lineTo(cx, 15); ctx.lineTo(cx - 5, 14); ctx.closePath(); ctx.fill();
      if (flash) { ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(0, 0, w, h); }
    });
  }

  private barrier(): Sprite | null {
    return this.bank.make('barrier', 76, 30, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(150,214,255,0)'); g.addColorStop(0.6, 'rgba(150,214,255,0.55)'); g.addColorStop(1, 'rgba(230,246,255,0.95)');
      ctx.strokeStyle = g; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.ellipse(w / 2, -4, w / 2 - 6, h - 4, 0, Math.PI * 0.12, Math.PI * 0.88); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(w / 2, -4, w / 2 - 6, h - 2, 0, Math.PI * 0.14, Math.PI * 0.86); ctx.stroke();
    });
  }

  private frostRing(): Sprite | null {
    return this.bank.make('frost', 48, 48, (ctx, w) => {
      ctx.strokeStyle = 'rgba(206,251,255,0.9)'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.arc(w / 2, w / 2, w / 2 - 3, 0, TAU); ctx.stroke();
    });
  }

  private mobSprite(m: Mob, flash: boolean): Sprite | null {
    const info = mobInfo(m.kind);
    return info.sprite === 'totem' ? this.totemSprite(flash) : this.bank.unit(info.sprite, info.size, info.recolor, flash);
  }

  private enemies(ctx: Ctx, world: World): void {
    const mobs = world.mobs, reduced = this.reducedEffects, t = world.time;
    // pass 1: light under the bodies (one composite switch for the whole horde)
    if (!reduced && this.bank.enabled) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = mobs.length - 1; i >= 0; i--) {
        const m = mobs[i];
        if (!m.alive || m.y < -60) continue;
        const k = this.scale(m.y), x = this.px(m.x, m.y);
        if (m.kind === 'volatile') this.glow(ctx, '#a6ff3d', x, m.y, (62 + Math.sin(t * 9 + m.phase) * 12) * k, 0.75);
        else if (m.kind === 'totem') this.glow(ctx, '#ffd35a', x, m.y - 12 * k, (70 + Math.sin(t * 5 + m.phase) * 10) * k, 0.6);
        else if (m.kind === 'charger' && m.state !== 'advance') this.glow(ctx, '#ff7a2e', x, m.y, 84 * k, 0.7);
        if (m.hasteTimer > 0) this.glow(ctx, '#ffe07a', x, m.y, 56 * k, 0.5);
        if (m.burnTimer > 0) this.glow(ctx, '#ff8a3c', x, m.y, 52 * k, 0.55);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    const shadow = this.bank.shadow(), frost = this.frostRing(), barrier = this.barrier();
    for (let i = mobs.length - 1; i >= 0; i--) {
      const m = mobs[i];
      if (!m.alive || m.y < -70) continue;
      const info = mobInfo(m.kind), k = this.scale(m.y), x = this.px(m.x, m.y);
      const size = info.size * k * (m.young ? 0.9 : 1);
      const fast = m.kind === 'runner' || m.kind === 'swarm';
      const bob = Math.sin(t * (fast ? 15 : 8) + m.phase);
      let dx = bob * 1.1 * k, dy = Math.abs(bob) * (fast ? 1.4 : 2) * k;
      if (m.kind === 'charger' && m.state === 'windup') { dx = Math.sin(t * 70) * 2.6; dy = 0; }
      else if (m.kind === 'totem') { dx = 0; dy = 0; }
      if (shadow) ctx.drawImage(shadow.img, x - size * 0.4, m.y + size * 0.16, size * 0.8, size * 0.3);
      if (m.kind === 'charger' && m.state === 'rush') {
        ctx.strokeStyle = 'rgba(255,170,90,0.5)'; ctx.lineWidth = 3 * k; ctx.beginPath();
        for (const off of [-12, 0, 12]) { ctx.moveTo(x + off * k, m.y - size * 0.3); ctx.lineTo(x + off * k, m.y - size * 0.3 - 46 * k); }
        ctx.stroke();
      }
      const flash = !reduced && m.hitFlash > 0;
      const sprite = this.mobSprite(m, false);
      if (sprite) {
        const swell = m.kind === 'volatile' ? 1 + Math.sin(t * 9 + m.phase) * 0.05 : 1;
        const w = sprite.w * k * swell * (m.young ? 0.9 : 1), h = sprite.h * k * swell * (m.young ? 0.9 : 1);
        const sx = x - w / 2 + dx, sy = m.y - h / 2 + dy - (info.sprite === 'totem' ? 8 * k : 0);
        ctx.drawImage(sprite.img, sx, sy, w, h);
        // A hit brightens the unit instead of whiting it out, so sustained fire stays readable.
        const lit = flash ? this.mobSprite(m, true) : null;
        if (lit) { ctx.globalAlpha = info.heavy ? 0.42 : 0.62; ctx.drawImage(lit.img, sx, sy, w, h); ctx.globalAlpha = 1; }
      } else {
        ctx.save(); ctx.translate(x + dx, m.y + dy); ctx.scale(k, k);
        this.unit(ctx, info.sprite === 'brute' ? 2 : info.sprite === 'drone' ? 3 : 1, info.size, 0, flash);
        ctx.restore();
      }
      if (m.shieldHp > 0) {
        const bw = (m.radius + 13) * 2 * k;
        ctx.globalAlpha = 0.5 + 0.5 * (m.shieldHp / Math.max(1, m.shieldMax));
        if (barrier) ctx.drawImage(barrier.img, x - bw * 0.62, m.y + m.radius * 0.35 * k, bw * 1.24, 26 * k);
        else { ctx.strokeStyle = '#bfe6ff'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, m.y, (m.radius + 13) * k, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }
      if (m.kind === 'totem' && m.timer < 0.7) {
        // expanding ring announces the haste pulse
        ctx.strokeStyle = `rgba(255,224,122,${0.9 - (1 - m.timer / 0.7) * 0.6})`; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(x, m.y, 150 * k * (1 - m.timer / 0.7), 150 * k * 0.5 * (1 - m.timer / 0.7), 0, 0, TAU); ctx.stroke();
      }
      if (m.hp < m.maxHp || info.heavy) {
        const bw = size * 0.62;
        this.bar(ctx, x - bw / 2, m.y - size * 0.56, bw, 3.4 * k, m.hp / Math.max(1, m.maxHp), m.kind === 'armored' || m.kind === 'charger' ? '#ff9d7c' : m.kind === 'shield' ? '#9fd6ff' : m.kind === 'volatile' ? '#c8ff6b' : '#d7a6ff');
      }
      if (m.slowTimer > 0 && frost) ctx.drawImage(frost.img, x - size * 0.45, m.y - size * 0.45, size * 0.9, size * 0.9);
      if (m.markedTimer > 0) this.icon(ctx, 'damage', x, m.y - size * 0.76, 8 * k, '#ffafe8');
      if (m.brittleTimer > 0) this.icon(ctx, 'slow', x + size * 0.46, m.y - size * 0.3, 8 * k, '#e9fbff');
      if (m.hasteTimer > 0) this.label(ctx, '»', x, m.y - size * 0.72, 13 * k, '#ffe07a');
    }
  }

  private wallStrip(): Sprite | null {
    return this.bank.make('wallstrip', 64, 22, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(160,130,255,0)'); g.addColorStop(0.45, 'rgba(176,150,255,0.6)'); g.addColorStop(0.55, 'rgba(236,228,255,0.95)'); g.addColorStop(1, 'rgba(160,130,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
      for (let x = 0; x <= w; x += 16) { ctx.beginPath(); ctx.moveTo(x, 4); ctx.lineTo(x + 8, h / 2); ctx.lineTo(x, h - 4); ctx.stroke(); }
    }, 2);
  }

  private walls(ctx: Ctx, world: World): void {
    if (!world.walls.length) return;
    const strip = this.wallStrip(), t = world.time;
    for (const wall of world.walls) {
      if (!wall.alive) continue;
      const k = this.scale(wall.y), y = wall.y;
      const left = this.px(world.roadLeft, y), right = this.px(world.roadRight, y);
      const g0 = this.px(wall.gapX - wall.gapWidth / 2, y), g1 = this.px(wall.gapX + wall.gapWidth / 2, y);
      const flick = 0.78 + 0.22 * Math.sin(t * 31) + (wall.hitFlash > 0 ? 0.4 : 0);
      const h = 24 * k;
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, flick * Math.min(1, wall.age * 3));
      for (const [a, b] of [[left, g0], [g1, right]]) {
        if (b - a < 2) continue;
        if (strip) ctx.drawImage(strip.img, 0, 0, strip.img.width, strip.img.height, a, y - h / 2, b - a, h);
        else { ctx.fillStyle = 'rgba(176,150,255,0.55)'; ctx.fillRect(a, y - 4, b - a, 8); }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      // gap posts + arrows inviting fire through the opening
      for (const gx of [g0, g1]) { ctx.fillStyle = '#1c1730'; ctx.fillRect(gx - 3 * k, y - 15 * k, 6 * k, 30 * k); ctx.fillStyle = '#e8deff'; ctx.fillRect(gx - 1.2 * k, y - 12 * k, 2.4 * k, 24 * k); }
      const mid = (g0 + g1) / 2;
      this.label(ctx, '▲ FIRE ▲', mid, y + 24 * k, 9.5 * k, '#e8deff');
      if (wall.nextX !== null) { // the port is about to hop: show where
        const nx = this.px(wall.nextX, y), blink = Math.sin(t * 28) > 0;
        ctx.strokeStyle = blink ? '#ffffff' : 'rgba(232,222,255,0.5)'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 5]);
        ctx.strokeRect(nx - wall.gapWidth / 2 * k, y - 18 * k, wall.gapWidth * k, 36 * k); ctx.setLineDash([]);
        this.label(ctx, 'NEXT', nx, y - 28 * k, 9.5 * k, '#ffffff');
      }
    }
  }

  private boss(ctx: Ctx, b: Boss, world: World): void {
    if (b.state === 'dead' && b.deathTimer < 0.15) return;
    const k = this.scale(b.y), x = this.px(b.x, b.y), reduced = this.reducedEffects;
    const size = (b.mini ? 134 : 244) * k;
    const kind: AtlasUnit = b.mini ? (b.archetype === 'gunner' ? 'drone' : b.archetype === 'spitter' ? 'crawler' : 'brute')
      : b.pattern === 'brood' ? 'crawler' : b.pattern === 'summon' || b.pattern === 'bastion' || b.pattern === 'architect' || b.pattern === 'tempest' ? 'drone' : 'brute';
    const alpha = b.state === 'dead' ? Math.max(0, Math.min(1, b.deathTimer)) : 1;
    const bobY = Math.sin(b.anim * 2) * 4 - b.smashAnim * 12;
    const shadow = this.bank.shadow();
    if (shadow) { ctx.globalAlpha = alpha; ctx.drawImage(shadow.img, x - size * 0.46, b.y + size * 0.1, size * 0.92, size * 0.34); }
    if (!reduced && this.bank.enabled) {
      ctx.globalCompositeOperation = 'lighter';
      this.glow(ctx, b.enraged ? '#ff5a3c' : b.bodyColor, x, b.y, size * (1.25 + 0.06 * Math.sin(b.anim * 4)), (b.enraged ? 0.5 : 0.24) * alpha);
      if (b.windupTimer > 0 || b.lunging) this.glow(ctx, '#ff3d2e', x, b.y, size * 1.5, 0.45 * alpha);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = alpha;
    const flash = !reduced && b.hitFlash > 0;
    const base = b.mini ? 134 : 244;
    const sprite = this.bank.unit(kind, base, { tint: b.bodyColor, tintAlpha: 0.34 }, false);
    ctx.save(); ctx.translate(x, b.y + bobY); ctx.rotate(Math.sin(b.anim * 1.5) * 0.035 + (b.state === 'dead' ? (1 - alpha) * 0.4 : 0));
    const squash = 1 + b.smashAnim * 0.08;
    ctx.scale(k * squash * (b.state === 'dead' ? 1 + (1 - alpha) * 0.2 : 1), k / squash);
    if (sprite) {
      this.stamp(ctx, sprite, 0, 0);
      const lit = flash || b.state === 'dead' ? this.bank.unit(kind, base, { tint: b.bodyColor, tintAlpha: 0.34 }, true) : null;
      if (lit) { ctx.globalAlpha = b.state === 'dead' ? (1 - alpha) * 0.9 : 0.26 + 0.1 * Math.sin(b.anim * 40); this.stamp(ctx, lit, 0, 0); }
    } else this.unit(ctx, kind === 'drone' ? 3 : kind === 'crawler' ? 1 : 2, base, 0, flash, b.bodyColor);
    ctx.restore();
    ctx.globalAlpha = 1;
    if (b.mini && b.state !== 'dead') {
      const w = 150 * k;
      this.box(ctx, x - w / 2, b.y - 92 * k, w, 24 * k, '#0d2c3aee', 7 * k, rgba(b.bodyColor, 0.6));
      this.text(ctx, b.name.toUpperCase(), x, b.y - 80 * k, 11 * k, '#ffd9c2', 800, 'center');
      this.bar(ctx, x - 62 * k, b.y - 62 * k, 124 * k, 5 * k, b.hp / Math.max(1, b.maxHp), '#ff957b');
    }
    void world;
  }

  private relays(ctx: Ctx, world: World): void {
    for (const relay of world.relays) {
      const k = this.scale(relay.y), x = this.px(relay.x, relay.y), y = relay.y + Math.sin(world.time * 3) * 3;
      const sprite = this.bank.make('relay', 84, 60, (c, w, h) => {
        const cx = w / 2, cy = h / 2;
        c.strokeStyle = 'rgba(6,18,30,0.9)'; c.lineWidth = 1.5; c.lineJoin = 'round';
        for (const dx of [-28, 28]) {
          c.fillStyle = '#24465a'; c.beginPath(); c.ellipse(cx + dx, cy, 13, 6.5, 0, 0, TAU); c.fill(); c.stroke();
          c.fillStyle = 'rgba(160,247,255,0.6)'; c.beginPath(); c.ellipse(cx + dx, cy, 10, 4, 0, 0, TAU); c.fill();
        }
        const g = c.createLinearGradient(cx - 18, cy - 16, cx + 18, cy + 16);
        g.addColorStop(0, '#f2fbff'); g.addColorStop(0.5, '#a8d2de'); g.addColorStop(1, '#4f7f92');
        c.fillStyle = g; c.beginPath(); c.roundRect(cx - 19, cy - 15, 38, 30, 9); c.fill(); c.stroke();
        c.fillStyle = '#0d3140'; c.beginPath(); c.arc(cx, cy, 8.5, 0, TAU); c.fill();
        c.fillStyle = '#7ff7ff'; c.beginPath(); c.arc(cx, cy, 5.5, 0, TAU); c.fill();
        c.fillStyle = '#ffffff'; c.beginPath(); c.arc(cx - 1.5, cy - 1.5, 2, 0, TAU); c.fill();
      });
      const shadow = this.bank.shadow();
      if (shadow) ctx.drawImage(shadow.img, x - 34 * k, relay.y + 34 * k, 68 * k, 22 * k);
      if (!this.reducedEffects && this.bank.enabled) {
        ctx.globalCompositeOperation = 'lighter';
        this.glow(ctx, '#7ff7ff', x, y, (90 + relay.charge * 70) * k, 0.35 + relay.charge * 0.5 + (relay.flash > 0 ? 0.5 : 0));
        ctx.globalCompositeOperation = 'source-over';
      }
      if (sprite) this.stamp(ctx, sprite, x, y, k);
      else { this.box(ctx, x - 19, y - 15, 38, 30, '#a8d2de', 9); this.ellipse(ctx, x, y, 6, 6, '#7ff7ff'); }
      if (relay.life > 0) {
        const linked = Math.abs(world.cluster.centerX - relay.x) < relay.radius;
        this.label(ctx, relay.cooldown > 0 ? 'RECHARGING' : linked ? 'CHARGING…' : 'STAND UNDER RELAY', x, y - 40 * k, 10 * k, linked ? '#ffffff' : '#aefaff');
        if (linked && relay.cooldown <= 0 && !this.reducedEffects) {
          ctx.strokeStyle = `rgba(174,250,255,${0.35 + relay.charge * 0.5})`; ctx.lineWidth = 2 + relay.charge * 3;
          ctx.beginPath(); ctx.moveTo(x, y + 14 * k); ctx.lineTo(this.px(world.cluster.centerX, world.cluster.y), world.cluster.y - 20); ctx.stroke();
        }
      }
    }
  }

  private enemyShots(ctx: Ctx, world: World): void {
    for (const sh of world.enemyShots) {
      const k = this.scale(sh.y), x = this.px(sh.x, sh.y);
      const sprite = this.bank.enemyShot(sh.kind);
      const speed = Math.hypot(sh.vx, sh.vy) || 1, tail = sh.kind === 'bomb' ? 14 : 30;
      ctx.strokeStyle = sh.kind === 'bolt' ? 'rgba(214,120,255,0.5)' : 'rgba(255,120,70,0.5)'; ctx.lineWidth = sh.radius * 0.9 * k; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - sh.vx / speed * tail * k, sh.y - sh.vy / speed * tail * k); ctx.lineTo(x, sh.y); ctx.stroke(); ctx.lineCap = 'butt';
      const size = (sh.radius * 2 + 14) * k * (1 + 0.08 * Math.sin(sh.spin * 2));
      if (sprite) ctx.drawImage(sprite.img, x - size / 2, sh.y - size / 2, size, size);
      else { this.ellipse(ctx, x, sh.y, sh.radius + 4, sh.radius + 4, '#e74e3540'); this.ellipse(ctx, x, sh.y, sh.radius, sh.radius, sh.kind === 'bomb' ? '#493f42' : '#ff856a'); }
      if (sh.kind === 'bomb') { // where it will land
        const cy = world.cluster.y, tx = this.px(sh.x + sh.vx * Math.max(0, (cy - sh.y) / Math.max(1, sh.vy)), cy);
        ctx.strokeStyle = 'rgba(255,110,80,0.75)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(tx, cy, sh.impactRadius, sh.impactRadius * 0.45, 0, 0, TAU); ctx.stroke();
      }
    }
  }

  // ---- the squad -----------------------------------------------------------

  private squad(ctx: Ctx, world: World): void {
    const c = world.cluster, radius = clusterRadius(c.count), reduced = this.reducedEffects;
    const cx = this.px(c.centerX, c.y), k = this.scale(c.y), t = world.time;
    const shadow = this.bank.shadow();
    if (shadow) ctx.drawImage(shadow.img, cx - (radius + 20), c.y + 2 - (radius * 0.3 + 6), (radius + 20) * 2, (radius * 0.3 + 14) * 2);
    else this.ellipse(ctx, cx, c.y + 17, radius + 12, radius * 0.32 + 10, '#143a5338');
    const overdrive = world.overdriveTimer > 0;
    if (!reduced && this.bank.enabled && (overdrive || world.troopGainPulse > 0)) {
      ctx.globalCompositeOperation = 'lighter';
      if (overdrive) this.glow(ctx, '#56f0ff', cx, c.y, (radius + 70) * 2.3, 0.55 + 0.1 * Math.sin(t * 14));
      if (world.troopGainPulse > 0) this.glow(ctx, '#7dffb0', cx, c.y, (radius + 60) * 2.2, world.troopGainPulse * 1.1);
      ctx.globalCompositeOperation = 'source-over';
    }
    // The core marker: hostile lanes test this point, not the whole formation.
    const warned = world.strikes.length > 0 || world.storms.length > 0;
    ctx.strokeStyle = warned ? '#ffffff' : 'rgba(190,240,255,0.4)'; ctx.lineWidth = warned ? 2.4 : 1.4;
    ctx.beginPath(); ctx.ellipse(cx, c.y + 3, 18, 8, 0, 0, TAU); ctx.stroke();

    const troops = c.troops, order = world.troopOrder, ordered = order.length === troops.length;
    const hurt = world.hurtTimer > 0 && !reduced;
    const lean = Math.max(-1, Math.min(1, c.vx / 520)) * 2.2;
    if (hurt) ctx.globalAlpha = 0.62 + Math.sin(t * 38) * 0.3;
    for (let n = 0; n < troops.length; n++) {
      const troop = troops[ordered ? order[n] : n];
      if (!troop) continue;
      const tx = this.px(troop.x, troop.y) + lean, frame = (Math.floor(t * 6.5 + troop.x * 0.11) & 1);
      // new recruits pop in with a small overshoot
      const pop = troop.age < 0.22 ? 0.35 + 0.8 * (troop.age / 0.22) - 0.15 * Math.sin((troop.age / 0.22) * Math.PI) * -1 : 1;
      const sprite = this.bank.marine(world.troopBody, world.troopLight, frame);
      if (sprite) {
        const s = k * 0.94 * Math.min(1.15, pop);
        ctx.drawImage(sprite.img, tx - sprite.w * s / 2, troop.y - sprite.h * s * 0.58, sprite.w * s, sprite.h * s);
      } else {
        this.box(ctx, tx - 7, troop.y - 9, 14, 18, world.troopBody, 5); this.ellipse(ctx, tx, troop.y - 8, 5, 5, world.troopLight);
      }
      if (troop.specialist !== 'none') this.icon(ctx, troop.specialist === 'warden' ? 'shield' : troop.specialist === 'technician' ? 'power' : 'damage', tx, troop.y - 30, 7, '#f1ffb5');
    }
    ctx.globalAlpha = 1;
    // muzzle flashes in one additive batch
    if (this.bank.enabled) {
      const weaponColor = WEAPONS[c.weaponId]?.color ?? '#ffe7a0';
      ctx.globalCompositeOperation = 'lighter';
      for (let n = 0; n < troops.length; n++) {
        const troop = troops[n];
        if (troop.muzzleFlash <= 0) continue;
        const tx = this.px(troop.x, troop.y) + lean + 7.6 * k;
        this.glow(ctx, weaponColor, tx, troop.y - 23 * k, 26 * k, 0.95);
        this.glow(ctx, '#ffffff', tx, troop.y - 23 * k, 11 * k, 0.9);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    if (world.shield || world.overdriveProtected) {
      ctx.strokeStyle = overdrive ? '#c8fbff' : '#bbd8ff'; ctx.lineWidth = 2.5;
      ctx.fillStyle = overdrive ? '#93f0ff1c' : '#9fc4ff14';
      ctx.beginPath(); ctx.ellipse(cx, c.y, radius + 20, radius * 0.72 + 18, 0, 0, TAU); ctx.fill(); ctx.stroke();
      if (overdrive) {
        ctx.save(); ctx.translate(cx, c.y); ctx.scale(1, 0.72); ctx.strokeStyle = '#eaffffcc'; ctx.lineWidth = 4;
        for (let i = 0; i < 3; i++) { const a = t * 2.4 + i * TAU / 3; ctx.beginPath(); ctx.arc(0, 0, radius + 26, a, a + 0.8); ctx.stroke(); }
        ctx.restore();
      }
    }
  }

  /** Head count above the formation (drawn over the bullets so it stays readable). */
  private squadBadge(ctx: Ctx, world: World): void {
    const c = world.cluster, radius = clusterRadius(c.count), cx = this.px(c.centerX, c.y);
    const pulse = 1 + Math.min(0.3, world.troopGainPulse) * 0.7;
    const bw = (c.count >= 100 ? 56 : 48) * pulse, bh = 24 * pulse, by = c.y - radius - 34 - bh / 2;
    this.box(ctx, cx - bw / 2, by, bw, bh, '#0e3248f2', 9, world.troopGainPulse > 0 ? '#9bffb8' : '#8cdaecaa');
    this.text(ctx, String(c.count), cx, by + bh / 2 + 0.5, 15 * pulse, '#f2fffd', 800, 'center');
    // reserves on their way back
    world.investments.forEach((inv, i) => {
      const y = by - 22 - i * 20;
      this.box(ctx, cx - 62, y, 124, 17, '#3a2a10ee', 6, '#ffc46b88');
      ctx.fillStyle = '#ffc46b'; ctx.fillRect(cx - 59, y + 13, 118 * (1 - inv.timer / Math.max(0.1, inv.total)), 2);
      this.text(ctx, `+${inv.payout} RESERVES  ${Math.ceil(inv.timer)}s`, cx, y + 7.5, 9, '#ffe2ae', 800, 'center');
    });
  }

  private bullets(ctx: Ctx, world: World): void {
    const bullets = world.bullets;
    if (!bullets.length) return;
    const boost = world.overdriveTimer > 0 ? 1.25 : 1;
    if (!this.bank.enabled) {
      ctx.lineCap = 'round';
      for (const b of bullets) { const x = this.px(b.x, b.y); this.line(ctx, x, b.y + 12, x, b.y, b.color, 3); }
      ctx.lineCap = 'butt';
      return;
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      const flame = b.maxDist > 0;
      const sprite = this.bank.bullet(flame ? 'flame' : b.kind, b.color);
      if (!sprite) continue;
      const x = this.px(b.x, b.y);
      let k = this.scale(b.y) * boost;
      if (flame) { const f = Math.min(1, b.dist / b.maxDist); k *= 0.7 + f * 1.3; ctx.globalAlpha = 1 - f * 0.75; }
      const w = sprite.w * k, h = sprite.h * k;
      if (Math.abs(b.vx) < 60 && b.vy < 0) ctx.drawImage(sprite.img, x - w / 2, b.y - h * 0.26, w, h);
      else {
        ctx.save(); ctx.translate(x, b.y); ctx.rotate(Math.atan2(b.vy, b.vx) + Math.PI / 2);
        ctx.drawImage(sprite.img, -w / 2, -h * 0.26, w, h); ctx.restore();
      }
      if (flame) ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---- effects -------------------------------------------------------------

  private effects(ctx: Ctx, world: World): void {
    const fx = world.fx, reduced = this.reducedEffects, baked = this.bank.enabled;
    // death ghosts: the unit flares white and swells for a few frames
    for (const g of fx.ghosts) {
      const f = g.life / g.max, k = this.scale(g.y) * (1 + (1 - f) * 0.45), x = this.px(g.x, g.y);
      const info = mobInfo(g.sprite as Mob['kind']);
      const sprite = info.sprite === 'totem' ? this.totemSprite(true) : this.bank.unit(info.sprite, info.size, info.recolor, true);
      if (!sprite) continue;
      ctx.globalAlpha = f * 0.9; this.stamp(ctx, sprite, x, g.y, k);
    }
    ctx.globalAlpha = 1;
    const particles = fx.particles;
    // smoke and debris first, then everything that emits light
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.kind !== 'smoke' && p.kind !== 'chunk') continue;
      const f = Math.max(0, p.life / p.max), x = this.px(p.x, p.y);
      if (p.kind === 'smoke') {
        const size = p.size * (2.4 - f * 1.2) * 2;
        if (baked) this.glow(ctx, p.color, x, p.y, size, f * 0.5);
        else { ctx.globalAlpha = f * 0.3; this.ellipse(ctx, x, p.y, size / 3, size / 3, p.color); ctx.globalAlpha = 1; }
      } else {
        ctx.globalAlpha = Math.min(1, f * 2); ctx.fillStyle = p.color;
        ctx.fillRect(x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.kind === 'smoke' || p.kind === 'chunk') continue;
      const f = Math.max(0, p.life / p.max), x = this.px(p.x, p.y);
      if (p.kind === 'glow') {
        if (baked) this.glow(ctx, p.color, x, p.y, p.size * (p.size > 30 ? 1 + (1 - f) * 0.6 : 2.6), f * (reduced ? 0.4 : 0.95));
        else { ctx.globalAlpha = f * 0.5; this.ellipse(ctx, x, p.y, Math.min(20, p.size * 0.4), Math.min(20, p.size * 0.4), p.color); }
      } else {
        ctx.globalAlpha = f * (reduced ? 0.4 : 1);
        ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(1, p.size * 0.7);
        ctx.beginPath(); ctx.moveTo(x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.lineTo(x, p.y); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1; ctx.lineCap = 'butt';
    // shockwaves
    for (const ring of fx.shockwaves) {
      const age = 1 - ring.life / ring.max, x = this.px(ring.x, ring.y), radius = ring.radius * (0.15 + (1 - (1 - age) * (1 - age)) * 0.85);
      ctx.globalAlpha = (1 - age) * 0.8;
      ctx.strokeStyle = ring.color; ctx.lineWidth = 1.5 + (1 - age) * 6;
      ctx.beginPath(); ctx.ellipse(x, ring.y, radius, radius * 0.72, 0, 0, TAU); ctx.stroke();
      if (ring.fill && age < 0.3) { ctx.globalAlpha = (0.3 - age) * 0.9; ctx.fillStyle = ring.color; ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    // lightning arcs
    for (const arc of fx.arcs) {
      const f = arc.life / arc.max, x1 = this.px(arc.x1, arc.y1), x2 = this.px(arc.x2, arc.y2);
      const dx = x2 - x1, dy = arc.y2 - arc.y1, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
      ctx.beginPath(); ctx.moveTo(x1, arc.y1);
      for (let s = 1; s < 6; s++) {
        const jitter = Math.sin(this.clock * 90 + s * 12.9898 + arc.x1) * Math.min(18, len * 0.08);
        ctx.lineTo(x1 + dx * s / 6 + nx * jitter, arc.y1 + dy * s / 6 + ny * jitter);
      }
      ctx.lineTo(x2, arc.y2);
      ctx.globalAlpha = f; ctx.strokeStyle = arc.color; ctx.lineWidth = arc.width * 2.4; ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = arc.width * 0.8; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // loot motes
    for (const l of fx.loot) {
      const color = l.kind === 'coin' ? '#ffcf6b' : '#7ff7ff';
      if (baked) this.glow(ctx, color, l.x, l.y, 22, 0.9);
      ctx.fillStyle = '#fff6da'; ctx.fillRect(l.x - 2, l.y - 2, 4, 4);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  private storms(ctx: Ctx, world: World): void {
    if (!world.storms.length) return;
    const t = world.time, cy = world.cluster.y;
    for (const band of world.storms) {
      const y = band.y, k = this.scale(y);
      if (y < -30 || y > H + 30) continue;
      const left = this.px(world.roadLeft, y), right = this.px(world.roadRight, y);
      const eta = (cy - y) / band.vy;
      // spans of live lightning between the eyes
      const eyes = band.eyes.filter(eye => eye.closed < 1).map(eye => ({ a: this.px(eye.x - eye.width / 2 * (1 - eye.closed), y), b: this.px(eye.x + eye.width / 2 * (1 - eye.closed), y), eye }))
        .sort((p, q) => p.a - q.a);
      let cursor = left;
      ctx.globalCompositeOperation = 'lighter';
      const span = (a: number, b: number): void => {
        if (b - a < 3) return;
        ctx.fillStyle = 'rgba(120,200,255,0.2)'; ctx.fillRect(a, y - 16 * k, b - a, 32 * k);
        ctx.fillStyle = 'rgba(190,232,255,0.34)'; ctx.fillRect(a, y - 6 * k, b - a, 12 * k);
        ctx.beginPath(); ctx.moveTo(a, y);
        for (let x = a + 14; x < b; x += 14) ctx.lineTo(x, y + Math.sin(t * 60 + x * 0.37 + band.age * 11) * 9 * k);
        ctx.lineTo(b, y);
        ctx.strokeStyle = '#8fd4ff'; ctx.lineWidth = 5 * k; ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8 * k; ctx.stroke();
      };
      for (const e of eyes) { span(cursor, e.a); cursor = e.b; }
      span(cursor, right);
      ctx.globalCompositeOperation = 'source-over';
      for (const e of eyes) {
        const doomed = e.eye.doomed && eta < 1.2, color = doomed ? '#ff6a58' : '#8dffd8';
        ctx.strokeStyle = color; ctx.lineWidth = 3 * k;
        for (const [gx, dir] of [[e.a, 1], [e.b, -1]] as const) {
          ctx.beginPath(); ctx.moveTo(gx + dir * 10 * k, y - 20 * k); ctx.lineTo(gx, y - 20 * k); ctx.lineTo(gx, y + 20 * k); ctx.lineTo(gx + dir * 10 * k, y + 20 * k); ctx.stroke();
        }
        if (!band.crossed) this.label(ctx, doomed ? '✕ CLOSING' : 'CALM EYE', (e.a + e.b) / 2, y - 30 * k, 10.5 * k, color);
      }
    }
  }

  /** Outlines and labels for every active danger, drawn over the action. */
  private telegraphs(ctx: Ctx, world: World, look: BiomeLook): void {
    const cy = world.cluster.y, t = world.time;
    for (const boss of [...world.miniBosses, ...(world.boss ? [world.boss] : [])]) {
      if (boss.state === 'dead' || (boss.windupTimer <= 0 && !boss.lunging)) continue;
      const radius = boss.mini ? 55 : boss.halfWidth * 0.85, x = this.px(boss.aimX, cy);
      this.line(ctx, x - radius, 110, x - radius, cy + 45, '#ff8271cc', 2);
      this.line(ctx, x + radius, 110, x + radius, cy + 45, '#ff8271cc', 2);
      ctx.strokeStyle = '#ffb3a6'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.ellipse(x, cy, radius, 38, 0, 0, TAU); ctx.stroke();
      if (boss.windupTimer > 0 && boss.smashWindup > 0) {
        const f = 1 - boss.windupTimer / boss.smashWindup;
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(x, cy, radius * f, 38 * f, 0, 0, TAU); ctx.stroke();
      }
      this.label(ctx, boss.mini ? 'INCOMING' : boss.lunging ? 'DODGE!' : 'MOVE OUT', x, cy - 52, 13, '#ffd9d2');
    }
    for (const strike of world.strikes) {
      const locked = strike.state === 'lock', half = strike.width / 2, color = locked ? '#ff6a58' : '#ffd166';
      const xl = strike.x - half, xr = strike.x + half;
      ctx.strokeStyle = color; ctx.lineWidth = locked ? 3 : 2; if (!locked) ctx.setLineDash([12, 9]);
      ctx.beginPath(); ctx.moveTo(this.px(xl, 120), 120); ctx.lineTo(this.px(xl, H), H); ctx.moveTo(this.px(xr, 120), 120); ctx.lineTo(this.px(xr, H), H); ctx.stroke(); ctx.setLineDash([]);
      const x = this.px(strike.x, cy);
      // reticle at the squad's row with a closing ring
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.ellipse(x, cy, half, half * 0.45, 0, 0, TAU); ctx.stroke();
      if (locked) {
        const f = Math.max(0, strike.timer / 0.8);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(x, cy, half * (0.25 + f * 1.3), half * 0.45 * (0.25 + f * 1.3), 0, 0, TAU); ctx.stroke();
      }
      this.label(ctx, locked ? 'MOVE!' : 'MORTAR TRACKING', x, cy - 50, locked ? 15 : 11, locked ? '#ffffff' : '#ffe6a3');
      // falling shell marker
      if (locked) { const sy = 120 + (cy - 120) * (1 - strike.timer / 0.8); ctx.globalCompositeOperation = 'lighter'; this.glow(ctx, '#ffb347', x, sy, 44, 0.9); ctx.globalCompositeOperation = 'source-over'; }
    }
    for (const m of world.mobs) {
      if (!m.alive) continue;
      if (m.shotWindup > 0) {
        ctx.setLineDash([7, 7]);
        this.line(ctx, this.px(m.x, m.y), m.y, this.px(m.aimX, cy), cy, '#d98cffcc', 2);
        ctx.setLineDash([]);
        ctx.strokeStyle = '#e9b8ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(this.px(m.aimX, cy), cy, 19, 9, 0, 0, TAU); ctx.stroke();
      } else if (m.kind === 'charger' && m.state !== 'advance') {
        const x0 = this.px(m.x - 30, m.y), x1 = this.px(m.x + 30, m.y);
        ctx.strokeStyle = '#ffa257'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(x0, m.y); ctx.lineTo(this.px(m.x - 30, H), H); ctx.moveTo(x1, m.y); ctx.lineTo(this.px(m.x + 30, H), H); ctx.stroke();
        // chevrons racing down the lane
        const xm = this.px(m.x, cy);
        for (let i = 0; i < 4; i++) {
          const y = m.y + 50 + ((t * 420 + i * 110) % Math.max(60, cy - m.y - 40));
          if (y > cy + 20) continue;
          const xc = this.px(m.x, y);
          ctx.beginPath(); ctx.moveTo(xc - 13, y - 8); ctx.lineTo(xc, y + 5); ctx.lineTo(xc + 13, y - 8); ctx.stroke();
        }
        if (m.state === 'windup') this.label(ctx, 'RAM!', xm, cy - 50, 14, '#ffd3a8');
      }
    }
    void look;
  }

  private floaters(ctx: Ctx, world: World): void {
    for (const f of world.fx.floaters) {
      const life = Math.max(0, f.life / f.max), x = this.px(f.x, f.y);
      const pop = life > 0.85 ? 1 + (life - 0.85) * 3 : 1;
      const sprite = this.bank.text(f.text, f.size, f.color, FONT);
      ctx.globalAlpha = Math.min(1, life * 2.2);
      if (sprite) this.stamp(ctx, sprite, x, f.y, pop);
      else { ctx.font = `800 ${f.size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.strokeStyle = '#173245'; ctx.lineWidth = 4; ctx.strokeText(f.text, x, f.y); ctx.fillStyle = f.color; ctx.fillText(f.text, x, f.y); }
    }
    ctx.globalAlpha = 1;
  }

  private overdriveVeil(ctx: Ctx, world: World): void {
    // speed lines along the edges + a cool wash while the ability is live
    const t = world.time, f = Math.min(1, world.overdriveTimer / 0.5);
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(140,247,255,${0.28 * f})`; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i < 18; i++) {
      const x = i % 2 ? 6 + (i * 13) % 42 : W - 6 - (i * 17) % 42, y = ((i * 131 + t * 1500) % (H + 200)) - 100;
      ctx.moveTo(x, y); ctx.lineTo(x, y + 90);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    const edge = ctx.createLinearGradient(0, 0, W, 0);
    edge.addColorStop(0, `rgba(80,236,255,${0.2 * f})`); edge.addColorStop(0.16, 'rgba(80,236,255,0)'); edge.addColorStop(0.84, 'rgba(80,236,255,0)'); edge.addColorStop(1, `rgba(80,236,255,${0.2 * f})`);
    ctx.fillStyle = edge; ctx.fillRect(0, 0, W, H);
  }

  // ---- HUD -----------------------------------------------------------------

  private hud(ctx: Ctx, world: World, look: BiomeLook): void {
    const grad = ctx.createLinearGradient(0, 0, 0, 154); grad.addColorStop(0, '#051a2cfa'); grad.addColorStop(0.72, '#08283ad8'); grad.addColorStop(1, '#08283a00');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, 154);
    this.text(ctx, world.difficulty === 'veteran' ? 'VETERAN EXPEDITION' : 'EXPEDITION', 23, 25, 10, '#81c4cf', 800);
    this.fitText(ctx, world.level.name.toUpperCase(), 23, 51, W - 110, 23, '#f1f5e9', 800);
    this.box(ctx, W - 70, 19, 48, 48, '#ffffff10', 13, '#c2eff533');
    ctx.fillStyle = '#d9f5f5'; ctx.fillRect(W - 54, 34, 5, 18); ctx.fillRect(W - 44, 34, 5, 18);
    // squad
    const gain = Math.min(0.3, world.troopGainPulse);
    this.box(ctx, 22, 82, 92, 40, '#0f2e43ee', 12, gain > 0 ? '#9bffb8' : '#8bc3d755');
    this.icon(ctx, 'squad', 41, 102, 13, '#8be1f4');
    this.text(ctx, String(world.cluster.count), 60, 103, 24 + gain * 14, '#fff', 800);
    this.text(ctx, `${world.kills} KILLS`, 132, 91, 11, '#a2ccd1', 700);
    this.text(ctx, String(world.score).padStart(5, '0'), 132, 111, 17, '#ebf4ed', 800);
    this.text(ctx, `${world.coinsEarned} ◈`, W - 29, 97, 18 + Math.min(0.3, world.coinPulse) * 20, '#ffd495', 800, 'right');
    // progress with checkpoint pips and the boss at the end
    const progress = world.progress;
    this.box(ctx, 22, 131, W - 44, 5, '#e1f6f31c', 3);
    if (progress > 0) this.box(ctx, 22, 131, (W - 44) * progress, 5, look.glow, 3);
    for (const event of world.level.events) {
      if (event.type !== 'checkpoint' && event.type !== 'miniboss') continue;
      const f = Math.min(1, event.atDistance / Math.max(1, world.level.length));
      this.ellipse(ctx, 22 + (W - 44) * f, 133.5, event.type === 'miniboss' ? 5 : 3.5, event.type === 'miniboss' ? 5 : 3.5, progress >= f ? '#eafff6' : event.type === 'miniboss' ? '#c9766a' : '#4d7d88');
    }
    if (world.level.winCondition === 'bossDead') {
      ctx.fillStyle = world.bossActive ? '#ff8a72' : '#b0564c';
      ctx.beginPath(); ctx.moveTo(W - 22, 126); ctx.lineTo(W - 15, 133.5); ctx.lineTo(W - 22, 141); ctx.lineTo(W - 29, 133.5); ctx.closePath(); ctx.fill();
    }
    const boss = world.boss;
    if (boss && boss.state !== 'dead') {
      if (this.bossRef !== boss) { this.bossRef = boss; this.bossGhost = 1; }
      const f = Math.max(0, boss.hp / Math.max(1, boss.maxHp));
      this.bossGhost = Math.max(f, this.bossGhost - 0.004);
      this.box(ctx, 44, 150, W - 88, 46, '#14262fef', 11, boss.enraged ? '#ff8a72aa' : '#ffa48955');
      this.text(ctx, boss.name.toUpperCase() + (boss.enraged ? '  ·  PHASE II' : ''), W / 2, 164, 11, '#ffc9b6', 800, 'center');
      const bx = 58, bw = W - 116;
      ctx.fillStyle = '#0a1820'; ctx.fillRect(bx, 176, bw, 9);
      ctx.fillStyle = '#ffe2b0'; ctx.fillRect(bx, 176, bw * this.bossGhost, 9);
      const bar = ctx.createLinearGradient(bx, 0, bx + bw, 0); bar.addColorStop(0, '#ff5e4d'); bar.addColorStop(1, '#ffb07a');
      ctx.fillStyle = bar; ctx.fillRect(bx, 176, bw * f, 9);
      ctx.fillStyle = '#14262f'; ctx.fillRect(bx + bw / 2 - 1, 174, 2, 13); // phase II marker
    } else if (world.combo >= 5) {
      const mult = Math.min(5, 1 + Math.floor(world.combo / 10)), kick = 1 + Math.min(0.22, world.comboPulse) * 1.1;
      const cw = 190;
      this.box(ctx, W / 2 - cw / 2, 152, cw, 34, '#14303cea', 10, mult >= 5 ? '#ffd166aa' : '#ffe0a644');
      this.text(ctx, `${world.combo}`, W / 2 - 54, 169, 19 * kick, '#fff4d6', 800, 'center');
      this.text(ctx, 'CHAIN', W / 2 - 6, 169, 10, '#ffd9a0', 800, 'center');
      this.text(ctx, `×${mult}`, W / 2 + 58, 169, 18 * kick, mult >= 5 ? '#ffd166' : '#ffe9c2', 800, 'center');
      ctx.fillStyle = '#ffd16688'; ctx.fillRect(W / 2 - cw / 2 + 10, 182, (cw - 20) * Math.max(0, world.comboTimer / 3), 2);
    }
    const bottom = ctx.createLinearGradient(0, H - 112, 0, H); bottom.addColorStop(0, '#08283a00'); bottom.addColorStop(0.55, '#08283aea'); bottom.addColorStop(1, '#051a2c');
    ctx.fillStyle = bottom; ctx.fillRect(0, H - 112, W, 112);
    const weapon = WEAPONS[world.cluster.weaponId];
    this.box(ctx, 20, 893, 240, 49, '#143549', 13, rgba(weapon.color, 0.45));
    this.icon(ctx, 'weapon', 43, 917, 16, weapon.color);
    this.text(ctx, weapon.name.toUpperCase(), 68, 910, 14, '#ecf3ea', 800);
    const build = world.activeSynergy ? world.activeSynergy.toUpperCase()
      : world.doctrine !== 'balanced' ? `${world.doctrine.toUpperCase()} · ${world.movementStyle.toUpperCase()}`
      : world.takenUpgrades.length ? `${world.takenUpgrades.length} FIELD UPGRADE${world.takenUpgrades.length > 1 ? 'S' : ''}` : 'AUTO FIRE';
    this.fitText(ctx, `${build}  ·  ${world.weaponTags.join(' / ').toUpperCase()}`, 68, 929, 182, 9, world.activeSynergy ? '#c8f0c2' : '#83b3c3', 700);
    const active = world.overdriveTimer > 0, ready = world.energy >= 100;
    const bx = 278, bw = W - 298;
    if (ready && !active && !this.reducedEffects && this.bank.enabled) {
      ctx.globalCompositeOperation = 'lighter'; this.glow(ctx, '#56f0ff', bx + bw / 2, 913, 330, 0.22 + 0.1 * Math.sin(this.clock * 6)); ctx.globalCompositeOperation = 'source-over';
    }
    this.box(ctx, bx, 883, bw, 60, active ? '#b9f7ee' : ready ? '#77ddd5' : '#143549', 14, ready || active ? '#eafffb' : '#79c6d255');
    if (!ready && !active) { // charge fills the button itself
      ctx.save(); ctx.beginPath(); ctx.roundRect(bx, 883, bw, 60, 14); ctx.clip();
      ctx.fillStyle = '#1f6f7c'; ctx.fillRect(bx, 883, bw * world.energy / 100, 60);
      ctx.fillStyle = '#7fe9ff'; ctx.fillRect(bx + bw * world.energy / 100 - 2, 883, 2, 60);
      ctx.restore();
    }
    this.icon(ctx, 'power', bx + 24, 911, 17, active || ready ? '#174852' : '#9fe9f5');
    this.text(ctx, active ? 'OVERDRIVE ON' : ready ? 'OVERDRIVE' : `${Math.floor(world.energy)}% CHARGED`, bx + 47, 906, 14, active || ready ? '#143f4a' : '#e3f6f6', 800);
    this.text(ctx, active ? `${world.overdriveTimer.toFixed(1)}s • ${world.overdriveProtected ? 'SHIELDED' : 'RUNNER FIRE'}` : ready ? 'TAP / SPACE / E' : 'RECHARGE WITH KILLS', bx + 47, 927, 9, active || ready ? '#236575' : '#a5d2de', 700);
    if (world.level.objective) {
      const o = world.objectiveProgress; this.box(ctx, 47, 211, W - 94, 37, '#14394de8', 10, '#97d8d33d');
      this.fitText(ctx, `${o.complete ? '✓' : '◇'} ${o.label.toUpperCase()} ${Math.floor(o.value)}/${o.target}`, W / 2, 230, W - 120, 11, o.complete ? '#c4f2c7' : '#d4e6cb', 800, 'center');
    }
    if (world.briefingTimer > 0) {
      this.box(ctx, 28, 265, W - 56, 52, '#10364bf0', 12, '#9de3d04d');
      for (const [i, line] of this.wrap(ctx, world.briefing, W - 92, 12).slice(0, 2).entries()) this.text(ctx, line, W / 2, 282 + i * 20, 12, '#cbefe1', 700, 'center');
    }
    if (world.time > 3.2 && world.time < 8 && !world.level.operation) {
      this.box(ctx, 78, 197, W - 156, 34, '#123349ea', 10);
      this.text(ctx, world.controlHint, W / 2, 214, 11, '#c9f4ed', 800, 'center');
    }
  }

  /** Chapter title card and the boss warning. */
  private banners(ctx: Ctx, world: World, look: BiomeLook): void {
    const t = world.time;
    if (t < 3 && world.status === 'playing' && !world.level.operation) {
      const a = Math.min(1, t * 3) * Math.min(1, (3 - t) * 2.2), slide = (1 - Math.min(1, t * 2.5)) * 40;
      ctx.globalAlpha = a;
      const band = ctx.createLinearGradient(0, 300, 0, 470);
      band.addColorStop(0, '#04121e00'); band.addColorStop(0.25, '#04121ee6'); band.addColorStop(0.75, '#04121ee6'); band.addColorStop(1, '#04121e00');
      ctx.fillStyle = band; ctx.fillRect(0, 300, W, 170);
      this.text(ctx, (world.level.subtitle ?? 'EXPEDITION').toUpperCase(), W / 2 - slide, 345, 11, look.glow, 800, 'center');
      this.fitText(ctx, world.level.name.toUpperCase(), W / 2 + slide, 384, W - 60, 40, '#f7f3df', 900, 'center');
      ctx.fillStyle = look.glow; ctx.fillRect(W / 2 - 40, 412, 80, 3);
      if (world.level.rule) this.fitText(ctx, world.level.rule, W / 2, 436, W - 70, 13, '#cfe6e2', 700, 'center');
      ctx.globalAlpha = 1;
    }
    if (world.bossIntro > 0 && world.boss && world.status === 'playing') {
      const f = world.bossIntro / 2.4, a = Math.min(1, (1 - f) * 6) * Math.min(1, f * 5);
      ctx.globalAlpha = a;
      ctx.fillStyle = '#1a0606e0'; ctx.fillRect(0, 372, W, 116);
      ctx.fillStyle = '#ff5a48';
      for (const y of [372, 480]) for (let x = -40 + ((t * 120) % 40); x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 20, y); ctx.lineTo(x + 12, y + 8); ctx.lineTo(x - 8, y + 8); ctx.closePath(); ctx.fill(); }
      this.text(ctx, 'WARNING  ·  HOSTILE COMMANDER', W / 2, 404, 12, '#ff9c8b', 800, 'center');
      this.fitText(ctx, world.boss.name.toUpperCase(), W / 2, 442, W - 60, 38, '#fff0e6', 900, 'center');
      ctx.globalAlpha = 1;
    }
  }

  private veil(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#061b2ced'; ctx.fillRect(0, 0, W, H);
    this.line(ctx, 30, 208, W - 30, 208, '#8bd5df33');
  }
  private weaponChoice(ctx: CanvasRenderingContext2D, world: World): void {
    this.veil(ctx);
    this.text(ctx, 'SUPPLY RECOVERED', W / 2, 120, 12, '#82cbd3', 800, 'center');
    this.text(ctx, 'Choose your weapon', W / 2, 165, 31, '#f1f1e3', 800, 'center');
    this.text(ctx, 'Your squad will use it for the rest of this run.', W / 2, 236, 14, '#8db8c3', 500, 'center');
    for (const i of [0, 1]) {
      const x = 30 + i * 250, current = i === 0;
      const weapon = WEAPONS[current ? world.cluster.weaponId : world.pendingWeaponId ?? world.cluster.weaponId];
      const stats = weaponStats(weapon, world.baseline), selected = world.choiceSelection === i;
      this.box(ctx, x, 340, 230, 350, selected ? '#244b5d' : '#132f43', 20, selected ? '#a4eddf' : '#88c2d62a');
      this.box(ctx, x + 56, 380, 118, 100, '#0c263acc', 18);
      this.icon(ctx, 'weapon', x + 115, 428, 35, weapon.color);
      this.text(ctx, weapon.name.toUpperCase(), x + 115, 518, 19, '#f3f4e7', 800, 'center');
      this.text(ctx, `${Math.round(stats.dps)} DPS / TROOP`, x + 115, 553, 12, '#97cfda', 700, 'center');
      this.text(ctx, stats.specials[0] ?? 'Focused fire', x + 115, 584, 13, '#becfd0', 500, 'center');
      this.box(ctx, x + 17, 621, 196, 46, selected ? '#9fe5d3' : '#244a5c', 10);
      this.text(ctx, current ? 'KEEP CURRENT' : 'EQUIP', x + 115, 644, 13, selected ? '#193d46' : '#bfdde0', 800, 'center');
    }
    this.text(ctx, 'TAP A CARD  ·  ← → CHOOSE  ·  ENTER CONFIRM', W / 2, 759, 11, '#73a4b7', 700, 'center');
  }
  private fieldChoice(ctx: CanvasRenderingContext2D, world: World): void {
    this.veil(ctx);
    this.text(ctx, 'FIELD COMMAND', W / 2, 120, 12, '#82cbd3', 800, 'center');
    this.text(ctx, 'Build your advantage', W / 2, 165, 31, '#f1f1e3', 800, 'center');
    this.text(ctx, 'Choose one upgrade. It lasts for this run.', W / 2, 237, 14, '#8db8c3', 500, 'center');
    world.fieldChoices.forEach((upgrade, i) => {
      const y = 303 + i * 154, selected = world.fieldSelection === i;
      this.box(ctx, 32, y, W - 64, 132, selected ? '#244b5d' : '#132f43', 18, selected ? '#a4eddf' : '#88c2d638');
      this.box(ctx, 49, y + 24, 64, 64, '#0a283a', 15);
      this.icon(ctx, upgrade.icon, 81, y + 57, 22, upgrade.color);
      this.text(ctx, upgrade.name, 132, y + 35, 17, '#e8f3e8', 800);
      this.fitText(ctx, upgrade.desc, 132, y + 62, W-178, 13, upgrade.color, 700);
      for(const [lineIndex,line] of this.wrap(ctx,upgrade.detail,W-176,11).slice(0,2).entries())this.text(ctx,line,132,y+89+lineIndex*17,11,'#94b7c7',500);
      const synergy=FIELD_SYNERGIES.find(s=>s.upgrades.includes(upgrade.id)&&s.upgrades.some(id=>world.takenUpgrades.includes(id)));
      if(synergy)this.text(ctx,`↗ ${synergy.name.toUpperCase()}`,132,y+119,9,'#c1e7bb',800);
    });
    this.text(ctx, 'TAP A CARD  ·  ↑ ↓ CHOOSE  ·  ENTER CONFIRM', W / 2, 830, 11, '#73a4b7', 700, 'center');
  }
  private pause(ctx: CanvasRenderingContext2D, selection: number): void {
    this.veil(ctx);
    this.text(ctx, 'EXPEDITION PAUSED', W / 2, 320, 12, '#82cbd3', 800, 'center');
    this.text(ctx, 'Take a breath.', W / 2, 365, 40, '#f1f1e3', 800, 'center');
    this.text(ctx, 'Your squad will be here when you return.', W / 2, 420, 15, '#8db8c3', 500, 'center');
    this.drawButton(ctx, { x: 100, y: 485, w: W - 200, h: 70, label: 'RESUME EXPEDITION', centered: true, focused: selection === 0, accent: '#a6e5d4' });
    this.drawButton(ctx, { x: 100, y: 585, w: W - 200, h: 66, label: 'RETURN TO BASE', centered: true, focused: selection === 1, accent: '#88afc5' });
    this.text(ctx, 'CLICK / ↑ ↓ + ENTER  ·  P / ESC RESUME', W / 2, 716, 11, '#73a4b7', 700, 'center');
  }

  menuBg(ctx: CanvasRenderingContext2D): void {
    const hero = this.assets?.img('hero');
    if (hero) {
      const scale = Math.max(W / hero.width, H / hero.height), dw = hero.width * scale, dh = hero.height * scale;
      ctx.drawImage(hero, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } else { ctx.fillStyle = '#173d52'; ctx.fillRect(0, 0, W, H); }
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#071e32e8'); g.addColorStop(0.28, '#071e3245'); g.addColorStop(0.48, '#071e3233'); g.addColorStop(0.66, '#071e32e8'); g.addColorStop(1, '#071e32');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  drawScreen(ctx: CanvasRenderingContext2D, screen: Screen): void {
    const title = screen.variant === 'title';
    if (!title) { ctx.fillStyle = '#081f32ed'; ctx.fillRect(0, 0, W, H); }
    if (title) {
      this.text(ctx, 'SQUAD EXPEDITION / 01', 33, 37, 10, '#a7d1d3', 800);
      this.text(ctx, 'BRIDGE', 31, 107, 56, '#f7f3df', 900);
      this.text(ctx, 'HEAD', 31, 162, 56, '#f7f3df', 900);
      this.line(ctx, 34, 207, 99, 207, '#97e4cf', 3);
      this.text(ctx, 'ONE SQUAD. AN ENTIRE FRONTIER.', 34, 235, 12, '#c4e4df', 800);
    } else {
      this.text(ctx, 'BRIDGEHEAD / EXPEDITION', 30, 29, 10, '#6a9caf', 800);
      this.text(ctx, screen.title, 30, 86, 32, '#f2f3e3', 800);
      this.line(ctx, 30, 121, W - 30, 121, '#88cbdc29');
    }
    if (screen.coins !== undefined) {
      this.box(ctx, W - 119, 17, 93, 36, '#102f40e8', 10, '#ddebb72a');
      this.text(ctx, `${screen.coins} ◈`, W - 72, 35, 14, '#ffdc9e', 800, 'center');
    }
    if (screen.diamonds !== undefined) {
      this.box(ctx, W - 197, 17, 70, 36, '#252d4ee8', 10, '#bcacff44');
      this.text(ctx, `${screen.diamonds} ◆`, W - 162, 35, 14, '#cfc3ff', 800, 'center');
    }
    if (screen.armory) {
      const { tier, wins } = screen.armory;
      ARMORY_TIERS.forEach((entry, i) => {
        const x = 70 + i * 136, active = i <= tier;
        this.box(ctx, x, 206, 128, 54, active ? '#28535d' : '#182e44', 11, active ? '#9ce3ce99' : '#9fa5cb22');
        this.text(ctx, `${active ? '◆' : '◇'}  ${entry.name}`, x + 64, 224, 12, active ? '#b8f2db' : '#7f98ac', 800, 'center');
        this.text(ctx, i === tier ? 'CURRENT TIER' : i < tier ? 'RESEARCHED' : `${entry.cost} DIAMONDS`, x + 64, 244, 9, active ? '#95c5c5' : '#879cba', 700, 'center');
      });
      this.text(ctx, 'First clear +1 ◆  •  First 3★ +1 ◆  •  Every 3 wins +1 ◆', W / 2, 876, 11, '#b5bedc', 600, 'center');
      this.text(ctx, `EXPEDITION MILESTONE ${wins % 3}/3`, W / 2, 899, 9, '#82b8c4', 800, 'center');
      for (let i = 0; i < 3; i++) this.box(ctx, W / 2 - 46 + i * 32, 910, 26, 3, i < wins % 3 ? '#bdadff' : '#344657', 2);
    }
    if (screen.results) this.resultsPanel(ctx, screen.results);
    if (screen.info) screen.info.forEach((line, i) => this.fitText(ctx, line, title ? 34 : W / 2, title ? 850 + i * 23 : 151 + i * 25, W - 68, title ? 12 : 15, '#aac8cb', 500, title ? 'left' : 'center'));
    if (screen.base) this.baseScene(ctx, screen.base);
    if (screen.map) this.expeditionMap(ctx, screen.map);
    for (const panel of screen.panels ?? []) {
      this.box(ctx, panel.x, panel.y, panel.w, panel.h, '#112f43ef', 16, '#91cad42b');
      this.fitText(ctx, panel.title, panel.x + 20, panel.y + 25, panel.w - 40, 13, panel.accent ?? '#a6e5d4', 800);
      let y = panel.y + 52;
      for (const line of panel.lines) {
        for (const row of this.wrap(ctx, line, panel.w - 40, 12)) {
          if (y < panel.y + panel.h - 10) this.text(ctx, row, panel.x + 20, y, 12, '#a9c8ce', 500);
          y += 20;
        }
      }
    }
    for (const button of screen.buttons) this.drawButton(ctx, button);
    if (screen.notice) {
      this.box(ctx, 28, H - 101, W - 56, 45, '#a6e5d4', 12);
      this.text(ctx, screen.notice, W / 2, H - 78, 13, '#17434d', 700, 'center');
    }
    if (screen.footer) this.text(ctx, screen.footer, W / 2, H - 25, 10, '#739aad', 700, 'center');
  }

  /** After-action report: stars, four headline stats, the payout. */
  private resultsPanel(ctx: Ctx, r: NonNullable<Screen['results']>): void {
    const ease = (t: number): number => { const c = Math.max(0, Math.min(1, t)); return 1 - (1 - c) * (1 - c) * (1 - c); };
    // stars pop in one after another
    for (let i = 0; i < 3; i++) {
      const cx = W / 2 + (i - 1) * 74, cy = 176 - (i === 1 ? 8 : 0), earned = r.won && i < r.stars;
      const t = ease((r.age - 0.25 - i * 0.22) / 0.3), size = (i === 1 ? 31 : 26) * (earned ? 0.3 + 0.7 * t + Math.sin(t * Math.PI) * 0.25 : 1);
      ctx.beginPath();
      for (let p = 0; p < 10; p++) { const a = -Math.PI / 2 + p * Math.PI / 5, rad = p % 2 ? size * 0.45 : size; ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); }
      ctx.closePath();
      if (earned && t > 0) {
        if (this.bank.enabled && !this.reducedEffects) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; this.glow(ctx, '#ffcf6b', cx, cy, size * 4.2, 0.5 * t); ctx.restore(); }
        ctx.fillStyle = '#ffd774'; ctx.fill(); ctx.strokeStyle = '#fff3c9'; ctx.lineWidth = 2; ctx.stroke();
      } else { ctx.fillStyle = '#0d2233'; ctx.fill(); ctx.strokeStyle = '#3c5a6c'; ctx.lineWidth = 2; ctx.stroke(); }
    }
    // headline stats
    const tiles: [string, string][] = [['TIME', r.time.toFixed(1) + 's'], ['KILLS', String(r.kills)], ['BEST CHAIN', String(r.chain)], ['TROOPS LOST', String(r.casualties)]];
    tiles.forEach(([label, value], i) => {
      const x = 30 + i * 122, appear = ease((r.age - 0.1 - i * 0.07) / 0.3);
      ctx.globalAlpha = appear;
      this.box(ctx, x, 226 + (1 - appear) * 12, 114, 62, '#0f2c3fee', 12, '#8fd0dc33');
      this.text(ctx, label, x + 57, 243 + (1 - appear) * 12, 9, '#7fb4c2', 800, 'center');
      this.text(ctx, value, x + 57, 268 + (1 - appear) * 12, 21, i === 3 && r.casualties > 12 ? '#ffb7a6' : '#f0f5ea', 800, 'center');
    });
    ctx.globalAlpha = 1;
    // payout counts up
    const count = ease((r.age - 0.6) / 0.9);
    this.box(ctx, 30, 302, W - 60, 76, '#132f42f2', 14, '#ffd49544');
    this.text(ctx, `+${Math.round(r.coins * count)} ◈`, W / 2 - 80, 331, 30, '#ffd495', 800, 'center');
    this.text(ctx, `+${r.diamonds} ◆`, W / 2 + 96, 331, 30, r.diamonds ? '#cfc3ff' : '#5f6f8c', 800, 'center');
    this.fitText(ctx, r.breakdown, W / 2, 361, W - 96, 10, '#8fb4c6', 600, 'center');
    r.notes.forEach((note, i) => this.fitText(ctx, note, W / 2, 400 + i * 22, W - 70, 13, i === 0 && !r.won ? '#ffb7a6' : '#cfe6e2', 600, 'center'));
    this.fitText(ctx, r.hint, W / 2, H - 52, W - 70, 11, '#8fb4c6', 500, 'center');
  }

  private drawButton(ctx: CanvasRenderingContext2D, b: MenuButton): void {
    const selected = b.state === 'selected' || b.focused, locked = b.state === 'locked' && !b.action;
    const accent = b.accent ?? '#a2e3d3', bg = selected ? '#92dccc' : '#16394eee';
    this.box(ctx, b.x, b.y + 4, b.w, b.h, '#020e184d', 14);
    this.box(ctx, b.x, b.y, b.w, b.h, locked ? '#142c40' : bg, 14, selected ? '#d4f4e5' : '#96c7d533');
    if (!b.centered) this.box(ctx, b.x + 12, b.y + 16, 3, b.h - 32, locked ? '#456576' : selected ? '#1a665d' : accent, 1);
    if (b.focused && !locked) {
      ctx.strokeStyle = '#daf7ebcc'; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6, 16); ctx.stroke();
    }
    const color = locked ? '#7894a5' : selected ? '#153d48' : '#e2eeea';
    const size = b.h < 53 ? 14 : b.ranks ? 16 : 18;
    const textY = b.y + b.h / 2 - (b.ranks ? 15 : b.sub ? 10 : 0);
    this.fitText(ctx, b.label, b.centered ? b.x + b.w / 2 : b.x + 28, textY, b.w - (b.centered ? 24 : b.price !== undefined || b.tag ? 125 : 58), size, color, 800, b.centered ? 'center' : 'left');
    if (b.sub) this.fitText(ctx, b.sub, b.x + 28, textY + 25, b.w - 56, b.h < 53 ? 10 : b.ranks ? 11 : 12, selected ? '#286b6b' : '#8fb4c6', 500);
    if (b.price !== undefined) this.text(ctx, `${b.price} ${b.currency === 'diamonds' ? '◆' : '◈'}`, b.x + b.w - 17, b.y + b.h / 2, 13, selected ? '#31595a' : b.currency === 'diamonds' ? '#c3b6ff' : '#ffcc8b', 800, 'right');
    else if (b.tag) this.text(ctx, b.tag, b.x + b.w - 17, b.y + b.h / 2 - (b.sub ? 10 : 0), 12, selected ? '#31595a' : '#ffdf9c', 800, 'right');
    if (b.ranks) for (let i = 0; i < b.ranks.max; i++) {
      this.box(ctx, b.x + 28 + i * 15, b.y + b.h - 13, 10, 3, i < b.ranks.level ? selected ? '#205d59' : '#9ae9ce' : i < b.ranks.cap ? selected ? '#60a99e' : '#4b7b8a' : '#273b52', 1);
    }
    if (!b.ranks && b.h > 53 && !b.centered && b.price === undefined && !b.tag && !locked) this.text(ctx, '↗', b.x + b.w - 25, b.y + b.h / 2, 22, selected ? '#31595a' : '#8cdccf', 500, 'right');
  }

  private fitText(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, width: number, size = 14, color = '#c8e8e3', weight = 600, align: CanvasTextAlign = 'left'): void {
    let actual = size;
    ctx.font = `${weight} ${actual}px ${FONT}`;
    while (ctx.measureText(value).width > width && actual > 8) { actual -= 0.5; ctx.font = `${weight} ${actual}px ${FONT}`; }
    this.text(ctx, value, x, y, actual, color, weight, align);
  }
  private wrap(ctx: CanvasRenderingContext2D, value: string, width: number, size: number): string[] {
    ctx.font = `500 ${size}px ${FONT}`;
    const result: string[] = []; let line = '';
    for (const word of value.split(' ')) {
      if (line && ctx.measureText(line + ' ' + word).width > width) { result.push(line); line = word; }
      else line += (line ? ' ' : '') + word;
    }
    if (line) result.push(line);
    return result;
  }
  private baseScene(ctx: CanvasRenderingContext2D, base: NonNullable<Screen['base']>): void {
    const t = this.reducedEffects ? 0 : this.clock;
    ctx.save(); ctx.beginPath(); ctx.roundRect(28, 142, W - 56, 277, 20); ctx.clip();
    const sea = ctx.createLinearGradient(0, 142, 0, 419); sea.addColorStop(0, '#17546c'); sea.addColorStop(1, '#2b8e94');
    ctx.fillStyle = sea; ctx.fillRect(28, 142, W - 56, 277);
    for (let i = 0; i < 22; i++) {
      const x = 35 + ((i * 71 + t * 8) % 470), y = 164 + (i * 29 % 240);
      this.line(ctx, x, y, x + 17 + Math.sin(i + t) * 6, y, '#bcece51c', 1.5);
    }
    this.ellipse(ctx, 274, 307, 198, 91, '#103e5470');
    ctx.fillStyle = '#c2bfa4'; ctx.beginPath(); ctx.moveTo(82, 278); ctx.lineTo(246, 181); ctx.lineTo(451, 270); ctx.lineTo(292, 386); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#84aaa1'; ctx.lineWidth = 6; ctx.stroke();
    this.line(ctx, 147, 279, 355, 296, '#8d9b89', 17); this.line(ctx, 269, 220, 290, 345, '#8d9b89', 17);
    const buildings = [
      {x:180,y:255,w:69,h:43,c:'#67999e',name:'BARRACKS'},
      {x:343,y:262,w:68,h:47,c:'#b19366',name:'WORKSHOP'},
      {x:280,y:321,w:81,h:42,c:'#7b9aaa',name:'WAR TABLE'},
      {x:280,y:207,w:50,h:41,c:'#a59bb9',name:'OBSERVATORY'},
    ];
    buildings.forEach((b,i) => {
      const open = i === 0 || base.facilities.includes(['barracks','workshop','war-table','observatory'][i]);
      this.box(ctx, b.x - b.w/2 + 6, b.y - 9, b.w, b.h, '#173d4c45', 5);
      this.box(ctx, b.x - b.w/2, b.y - 21, b.w, b.h, open ? b.c : '#647d80', 5, '#d9dfbb77');
      this.line(ctx,b.x-b.w/2+6,b.y-15,b.x+b.w/2-6,b.y-15,'#e4efd269',3);
      for(let j=0;j<3;j++) this.box(ctx,b.x-22+j*17,b.y+1,8,9,open ? '#d7f3cc' : '#48626c',2);
      this.text(ctx,b.name,b.x,b.y+b.h-6,8,'#173f49',900,'center');
      if(i===3){ this.ellipse(ctx,b.x,b.y-21,21,11,'#c7c7d6'); this.line(ctx,b.x,b.y-21,b.x+Math.sin(t*.4)*22,b.y-51,'#dee7e3',3); }
    });
    // A boat, a lifting crane, a pennant and walking recruits bring the base to life.
    const boatX = 72 + Math.sin(t * .12) * 14;
    this.ellipse(ctx, boatX, 360, 30, 9, '#103c4d40'); this.box(ctx,boatX-21,346,42,13,'#e2d7b6',5); this.box(ctx,boatX-9,337,18,12,'#6592a1',3);
    this.line(ctx,406,287,406,224,'#435f65',4); this.line(ctx,406,224,448,224,'#435f65',4); this.line(ctx,438,224,438,246+Math.sin(t)*3,'#cbd9cb',1);
    this.line(ctx,112,286,112,242,'#506d6c',3); ctx.fillStyle='#9ae7d3'; ctx.beginPath();ctx.moveTo(112,242);ctx.lineTo(132,248+Math.sin(t*3)*2);ctx.lineTo(112,256);ctx.fill();
    for(let i=0;i<Math.min(8,base.crew+2);i++){const x=195+(i*23+t*9)%139,y=285+Math.sin(i)*11;this.ellipse(ctx,x,y,3,4,'#8acfe0');}
    const beam=ctx.createRadialGradient(280,185,1,280,185,85);beam.addColorStop(0,'#c5aaff24');beam.addColorStop(1,'#c5aaff00');ctx.fillStyle=beam;ctx.fillRect(190,142,180,130);
    if(base.signals?.includes('ocean-signal')) {
      this.box(ctx,95,209,13,30,'#c9d4bb',3);this.box(ctx,92,204,19,10,'#d3ead7',4);this.ellipse(ctx,101,208,3,3,'#8cffe8');
      if(!this.reducedEffects){ctx.save();ctx.translate(101,208);ctx.rotate(Math.sin(t*.3)*.4);ctx.fillStyle='#bdfff916';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(155,-22);ctx.lineTo(155,22);ctx.closePath();ctx.fill();ctx.restore();}
    }
    if(base.signals?.includes('echo-defeated')){
      for(let i=0;i<3;i++){ctx.strokeStyle=['#9fffe142','#cbaaff35','#8bd7ff30'][i];ctx.lineWidth=7;ctx.beginPath();ctx.moveTo(45,184+i*9);ctx.bezierCurveTo(180,152+i*7,315,202+i*7,491,158+i*9);ctx.stroke();}
      this.text(ctx,'THE STATIONS ARE HOME',W/2,395,9,'#c1f3d7',800,'center');
    }
    this.box(ctx,44,157,154,27,'#0c3147d9',8); this.text(ctx,`CREW ${base.crew}  /  RENOWN ${base.renown}`,121,171,10,'#b9ece2',800,'center');
    ctx.restore();
  }
  private expeditionMap(ctx: CanvasRenderingContext2D, map: NonNullable<Screen['map']>): void {
    const t=this.reducedEffects?0:this.clock;
    this.box(ctx,28,200,W-56,230,'#123548',18,'#8bc4cf33');
    ctx.save();ctx.beginPath();ctx.roundRect(28,200,W-56,230,18);ctx.clip();
    for(let i=0;i<9;i++){ctx.strokeStyle='#8bc9c013';ctx.beginPath();ctx.ellipse(270+Math.sin(i)*60,315,90+i*23,26+i*15,-.25,0,Math.PI*2);ctx.stroke();}
    const points=[[105,350],[270,274],[433,345]];
    this.line(ctx,105,350,270,274,'#699e9f',3);this.line(ctx,270,274,433,345,'#699e9f',3);
    points.forEach(([x,y],i)=>{
      const complete=i<map.step,active=i===map.step;
      if(active)this.ellipse(ctx,x,y,29+Math.sin(t*3)*2,29+Math.sin(t*3)*2,'#a1f3dc1d');
      this.ellipse(ctx,x,y,18,18,complete?'#93d9ba':active?'#bdeedf':'#36596e');
      this.text(ctx,complete?'✓':String(i+1),x,y,13,'#164252',900,'center');
      this.text(ctx,map.route[i]?.toUpperCase()??(active?'CHOOSE ROUTE':'UNKNOWN'),x,y+38,9,'#b7d7d6',800,'center');
    });
    this.text(ctx,`SEED ${map.seed}  /  SECURED ${map.bank} ◈`,W/2,407,10,'#8ab8c1',700,'center');ctx.restore();
  }

  drawActivity(ctx: CanvasRenderingContext2D, activity: Activity, paused: boolean, practice: boolean, focus = 0): void {
    const a=activity.drawInfo;
    const p=PALETTES[a.kind==='convoy'?'canyon':'ocean'];
    const bg=ctx.createLinearGradient(0,0,0,H);bg.addColorStop(0,p.deep);bg.addColorStop(1,p.sea);ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
    ctx.fillStyle=p.deck;ctx.beginPath();ctx.moveTo(105,160);ctx.lineTo(435,160);ctx.lineTo(520,H);ctx.lineTo(20,H);ctx.closePath();ctx.fill();
    for(let i=0;i<13;i++){const y=160+(i*75+a.time*125)%800;this.line(ctx,80-(y-160)*.07,y,460+(y-160)*.07,y,p.tile,2);}
    this.box(ctx,18,18,W-36,137,'#0c283deb',18,'#8fd4d333');
    this.text(ctx,practice?'PRACTICE / NO REWARDS':'FIELD ACTIVITY',36,39,10,'#92cdd1',800);
    this.box(ctx,456,18,48,48,'#1e465c',12,'#97ccdb44');this.text(ctx,'Ⅱ',480,43,20,'#c9e8df',800,'center');
    this.text(ctx,a.title.toUpperCase(),36,70,27,'#edf4e6',800);
    this.fitText(ctx,a.prompt,36,104,W-72,13,'#b2e7dc',700);
    this.fitText(ctx,a.helper,36,128,W-72,11,'#89b9c4',500);
    this.health(ctx,32,174,W-64,Math.max(0,a.timeLeft/a.duration),'#86decd');
    this.text(ctx,`${a.completed} / ${a.total}  •  ${Math.ceil(a.timeLeft)}s`,W/2,198,12,'#174e5b',800,'center');
    for(const target of a.kind === 'relay' ? a.targets : []){
      const color=target.complete?'#aff7da':target.active?'#d9b8ff':'#728f99';
      this.ellipse(ctx,target.x,target.y+23,target.width*.5,16,'#183d4b30');
      this.box(ctx,target.x-target.width/2,target.y-36,target.width,70,target.active?'#203d5e':'#31576a',13,color);
      this.icon(ctx,target.complete?'shield':'power',target.x,target.y-6,17,color);
      this.text(ctx,target.label,target.x,target.y+53,10,'#174752',900,'center');
      this.health(ctx,target.x-target.width/2+8,target.y+23,target.width-16,target.charge,color);
      if(target.active&&a.preview)this.text(ctx,'WATCH',target.x,target.y-56,10,'#64417c',900,'center');
    }
    for(const object of a.objects){
      const x=object.x,y=object.y;
      if(object.kind==='crate'){
        this.box(ctx,x-21,y-21,42,42,'#b38b57',7,'#f1d59a');this.line(ctx,x-15,y-15,x+15,y+15,'#f1d59a',3);this.line(ctx,x+15,y-15,x-15,y+15,'#f1d59a',3);
      }else if(object.kind==='mine'){
        this.ellipse(ctx,x,y,object.radius+14,object.radius*.6+7,'#e36b5730');this.ellipse(ctx,x,y,object.radius,object.radius*.6,'#5d5663');this.ellipse(ctx,x,y-3,5,5,'#ff7e65');
      }else if(object.kind==='drone'){
        this.ellipse(ctx,x,y+16,35,12,'#193f4c33');this.box(ctx,x-27,y-18,54,36,'#a8c9bd',10,'#e7f3cf');this.icon(ctx,'shield',x,y,13,'#328b86');
        for(const dx of [-37,37]){this.ellipse(ctx,x+dx,y,13,5,'#336875');this.line(ctx,x+dx-18,y,x+dx+18,y,'#e4ebca',2);}
        this.health(ctx,x-35,y-29,70,object.hp/object.maxHp,'#83e2bd');
      }else{ctx.save();ctx.translate(x,y);this.unit(ctx,1,42,0);ctx.restore();}
    }
    for(const bullet of a.bullets)this.line(ctx,bullet.x,bullet.y,bullet.x,bullet.y+17,'#fff6b9',3);
    for(const dx of [-16,0,16]){ctx.save();ctx.translate(a.playerX+dx,a.playerY+(dx===0?-18:0));this.unit(ctx,0,36,Math.PI);ctx.restore();}
    if(a.overdrive>0){ctx.strokeStyle='#9ce8e3';ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(a.playerX,a.playerY,58,42,0,0,Math.PI*2);ctx.stroke();}
    if(a.feedbackTimer>0)this.fitText(ctx,a.feedback,W/2,500,W-70,18,'#164251',800,'center');
    this.box(ctx,278,883,W-298,60,a.energy>=100?'#a4e6d3':'#183d50',14,'#b9efdd55');
    this.text(ctx,a.overdrive>0?'OVERDRIVE ON':a.energy>=100?'OVERDRIVE':`${Math.floor(a.energy)}%`,393,906,14,a.energy>=100?'#174c51':'#b7dcdd',800,'center');
    this.text(ctx,'TAP / SPACE / E',393,927,10,a.energy>=100?'#28656c':'#91b7c7',700,'center');
    this.text(ctx,'P PAUSE  /  ESC ACTIVITIES',24,919,10,'#183d50',800);
    if(paused||a.result){
      this.veil(ctx);
      this.text(ctx,paused?'ACTIVITY PAUSED':'DRILL COMPLETE',W/2,280,12,'#99ccd5',800,'center');
      this.text(ctx,paused?'Take a breath.':`${a.result!.score}%`,W/2,339,48,'#edf1e1',800,'center');
      if(a.result){
        this.text(ctx,'★'.repeat(a.result.stars)+'☆'.repeat(3-a.result.stars),W/2,400,25,'#f4d79e',800,'center');
        this.text(ctx,a.result.success?'Discovery and best score recorded.':'Progress kept. Try another route through the drill.',W/2,453,13,'#a2c9cc',500,'center');
        this.drawButton(ctx,{x:100,y:610,w:340,h:70,label:'↻  PLAY AGAIN',centered:true,focused:focus===0});
        this.drawButton(ctx,{x:100,y:710,w:340,h:70,label:'←  ACTIVITIES',centered:true,focused:focus===1});
        this.text(ctx,'ENTER REPLAY / ESC ACTIVITIES',W/2,830,11,'#82aabb',700,'center');
      }else this.text(ctx,'CLICK / ENTER / P RESUME  •  ESC ACTIVITIES',W/2,460,12,'#a2c9cc',700,'center');
    }
  }

  private missionObjects(ctx: CanvasRenderingContext2D, world: World): void {
    for(const signal of world.signals){
      const x=this.px(signal.x,signal.y),y=signal.y,color=signal.completed?'#a5f2d5':signal.requiresOverdrive?'#c3acff':'#8aefed';
      this.ellipse(ctx,x,y+14,signal.width*.48,16,'#173f4d38');
      this.box(ctx,x-signal.width*.44,y-23,signal.width*.88,46,'#153e54ed',12,color);
      this.icon(ctx,signal.requiresOverdrive?'power':'slow',x,y-2,16,color);
      this.health(ctx,x-signal.width*.35,y+14,signal.width*.7,signal.progress,color);
      this.fitText(ctx,signal.completed?'SIGNAL LINKED':signal.label.toUpperCase(),x,y-39,160,10,'#154451',800,'center');
    }
    for(const objective of world.objectives){
      const x=this.px(objective.x,objective.y),y=objective.y;
      const color=objective.failed?'#f4a68c':objective.completed?'#a6edbd':'#d8e9b8';
      if(objective.kind==='rescue'){
        this.box(ctx,x-47,y-32,94,65,'#36556bee',9,color);
        ctx.save();ctx.translate(x,y);this.unit(ctx,0,38,Math.PI,false,'#06d6a0');ctx.restore();
        if(!objective.completed)for(let i=-2;i<=2;i++)this.line(ctx,x+i*16,y-30,x+i*16,y+30,'#b4c7ba',3);
      }else{
        this.ellipse(ctx,x,y+20,52,16,'#173f4d30');this.box(ctx,x-34,y-21,68,42,'#a8c3b6',11,color);
        this.icon(ctx,'shield',x,y,15,'#246a71');
        for(const dx of [-47,47]){this.ellipse(ctx,x+dx,y,18,6,'#365b68');this.line(ctx,x+dx-22,y,x+dx+22,y,'#d9e5c8',2);}
      }
      this.fitText(ctx,objective.failed?'OBJECTIVE LOST':objective.completed?'SAFE':objective.label.toUpperCase(),x,y-49,190,11,'#173f4e',800,'center');
      this.health(ctx,x-42,y+38,84,objective.kind==='rescue'?objective.hp/objective.maxHp:objective.progress,color);
    }
  }

  private icon(ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, size: number, color: string): void {
    ctx.save(); ctx.translate(x, y); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (kind === 'weapon') {
      ctx.fillRect(-size, -size * 0.24, size * 1.9, size * 0.48); ctx.fillRect(-size * 0.35, 0, size * 0.35, size * 0.7); ctx.fillRect(size * 0.55, -size * 0.35, size * 0.1, size * 0.7);
    } else if (kind === 'power' || kind === 'rate') {
      ctx.beginPath(); ctx.moveTo(size * 0.1, -size); ctx.lineTo(-size * 0.6, size * 0.15); ctx.lineTo(0, size * 0.12); ctx.lineTo(-size * 0.1, size); ctx.lineTo(size * 0.6, -size * 0.15); ctx.lineTo(0, -size * 0.12); ctx.closePath(); ctx.fill();
    } else if (kind === 'squad') {
      for (const dx of [-size * 0.55, size * 0.55]) { this.ellipse(ctx, dx, -size * 0.35, size * 0.25, size * 0.25, color); this.box(ctx, dx - size * 0.32, size * 0.05, size * 0.64, size * 0.62, color, 3); }
    } else if (kind === 'shield') {
      ctx.beginPath(); ctx.moveTo(-size * 0.7, -size * 0.8); ctx.lineTo(size * 0.7, -size * 0.8); ctx.lineTo(size * 0.6, size * 0.35); ctx.lineTo(0, size); ctx.lineTo(-size * 0.6, size * 0.35); ctx.closePath(); ctx.stroke();
    } else if (kind === 'slow') {
      for (let i = 0; i < 3; i++) { ctx.save(); ctx.rotate(i * Math.PI / 3); this.line(ctx, 0, -size, 0, size, color, 2); ctx.restore(); }
    } else {
      ctx.beginPath(); ctx.arc(0, 0, size * 0.75, 0, Math.PI * 2); ctx.stroke();
      this.line(ctx, -size, 0, size, 0, color, 2); this.line(ctx, 0, -size, 0, size, color, 2);
    }
    ctx.restore();
  }
}
