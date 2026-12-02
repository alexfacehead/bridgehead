// Battlefield backdrop: the animated surroundings (water, magma, void), the
// bridge deck and its rails. Everything expensive is baked into textures once
// per biome; a frame is a handful of pattern fills and drawImage calls.
import { VIRTUAL } from '../game/config';
import { mulberry32 } from '../engine/rng';
import type { SpriteBank, Sprite } from './sprites';
import { rgba, shade } from './sprites';

const W = VIRTUAL.width, H = VIRTUAL.height;
type Ctx = CanvasRenderingContext2D;

export interface BiomeLook {
  top: string; mid: string; bottom: string; // surroundings gradient
  flow: string; flowStyle: 'caustic' | 'magma' | 'nebula';
  deck: string; deckShade: string; seam: string; paint: string;
  rail: string; glow: string;
  weather: 'spray' | 'embers' | 'motes' | 'rain' | 'shards';
  mote: string; fog: string; ink: string; // ink = label colour readable on the deck
  darkDeck: boolean;
}

export const BIOMES: Record<string, BiomeLook> = {
  ocean: { top: '#06445c', mid: '#0f7f95', bottom: '#075a70', flow: '#bff6f0', flowStyle: 'caustic',
    deck: '#8fa6ab', deckShade: '#6f878c', seam: '#3c5a63', paint: '#f5bd4f', rail: '#122f40', glow: '#7ff4ea',
    weather: 'spray', mote: '#eaffff', fog: '#0a3246', ink: '#eaf7f8', darkDeck: false },
  canyon: { top: '#3a1d1c', mid: '#7a3a25', bottom: '#4a2420', flow: '#ffb35c', flowStyle: 'magma',
    deck: '#a5866a', deckShade: '#80654f', seam: '#553a2e', paint: '#f0703f', rail: '#33221f', glow: '#ffc27a',
    weather: 'embers', mote: '#ffd39a', fog: '#2a1414', ink: '#fff0e0', darkDeck: false },
  void: { top: '#0b1028', mid: '#232251', bottom: '#11132e', flow: '#a78bff', flowStyle: 'nebula',
    deck: '#4b5870', deckShade: '#353f55', seam: '#8f7bff', paint: '#b9a4ff', rail: '#161b33', glow: '#c1a8ff',
    weather: 'motes', mote: '#cbd0ff', fog: '#070a1c', ink: '#e7e4ff', darkDeck: true },
  storm: { top: '#0a1c2b', mid: '#12495c', bottom: '#0b2c3c', flow: '#9fd9e8', flowStyle: 'caustic',
    deck: '#5d7480', deckShade: '#455964', seam: '#9fd3df', paint: '#f5d36a', rail: '#0f2531', glow: '#9be8ff',
    weather: 'rain', mote: '#d5f4ff', fog: '#07141f', ink: '#e4f6fb', darkDeck: true },
  rift: { top: '#12061f', mid: '#3a1146', bottom: '#190a26', flow: '#ff6fd0', flowStyle: 'nebula',
    deck: '#3c2f47', deckShade: '#2a2033', seam: '#ff7ad9', paint: '#ff9ae2', rail: '#1c0f26', glow: '#ff9ae6',
    weather: 'shards', mote: '#ffc6f2', fog: '#0c0414', ink: '#ffe6fa', darkDeck: true },
};
export const biomeLook = (biome: string | undefined): BiomeLook => BIOMES[biome ?? 'ocean'] ?? BIOMES.ocean;

// Tileable value field: a sum of sines with integer frequencies wraps exactly.
function tileField(size: number, seed: number, waves: number, maxFreq: number): Float32Array {
  const rng = mulberry32(seed), out = new Float32Array(size * size);
  const comps: { fx: number; fy: number; phase: number; amp: number }[] = [];
  for (let i = 0; i < waves; i++) {
    const fx = Math.round((rng() * 2 - 1) * maxFreq), fy = Math.round((rng() * 2 - 1) * maxFreq);
    if (fx === 0 && fy === 0) { i--; continue; }
    comps.push({ fx, fy, phase: rng() * Math.PI * 2, amp: 1 / (Math.hypot(fx, fy) ** 0.85) });
  }
  let min = Infinity, max = -Infinity;
  const k = (Math.PI * 2) / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0;
    for (const c of comps) v += c.amp * Math.sin((c.fx * x + c.fy * y) * k + c.phase);
    out[y * size + x] = v; if (v < min) min = v; if (v > max) max = v;
  }
  const span = max - min || 1;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - min) / span;
  return out;
}

export class Backdrop {
  private patterns = new Map<string, CanvasPattern | null>();
  private patternCtx: Ctx | null = null;
  constructor(private bank: SpriteBank) {}

  // ---- baked textures ------------------------------------------------------

  private flowTexture(biome: string, look: BiomeLook, layer: number): Sprite | null {
    const size = 192;
    return this.bank.make(`flow|${biome}|${layer}`, size, size, (ctx) => {
      const a = tileField(size, 11 + layer * 37 + biome.length * 101, 9, layer ? 5 : 3);
      const b = tileField(size, 71 + layer * 13 + biome.charCodeAt(0), 7, 4);
      const image = ctx.createImageData(size, size), d = image.data;
      const hex = look.flow.replace('#', ''), n = parseInt(hex, 16), r = (n >> 16) & 255, g = (n >> 8) & 255, bl = n & 255;
      for (let i = 0; i < a.length; i++) {
        let alpha: number;
        if (look.flowStyle === 'caustic') alpha = Math.pow(1 - Math.abs(2 * a[i] - 1), 7) * (0.35 + 0.65 * b[i]);
        else if (look.flowStyle === 'magma') alpha = Math.pow(1 - Math.abs(2 * a[i] - 1), 12) * (0.5 + 0.5 * b[i]) + Math.pow(b[i], 6) * 0.25;
        else alpha = Math.pow(a[i], 2.6) * 0.75 * (0.4 + 0.6 * b[i]);
        d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = bl; d[i * 4 + 3] = Math.min(255, alpha * 255);
      }
      ctx.putImageData(image, 0, 0);
      if (look.flowStyle === 'nebula') { // sprinkle stars on the tile
        const rng = mulberry32(900 + layer);
        for (let i = 0; i < 46; i++) {
          const s = rng() < 0.12 ? 1.5 : 0.8;
          ctx.fillStyle = `rgba(255,255,255,${0.35 + rng() * 0.6})`;
          ctx.fillRect(rng() * size, rng() * size, s, s);
        }
      }
    }, 1);
  }

  private pattern(ctx: Ctx, sprite: Sprite | null, key: string): CanvasPattern | null {
    if (!sprite) return null;
    if (this.patternCtx !== ctx) { this.patterns.clear(); this.patternCtx = ctx; }
    const hit = this.patterns.get(key);
    if (hit !== undefined) return hit;
    let pattern: CanvasPattern | null = null;
    try { pattern = ctx.createPattern(sprite.img, 'repeat'); } catch { pattern = null; }
    this.patterns.set(key, pattern);
    return pattern;
  }

  private deckTile(biome: string, look: BiomeLook, width: number, tile: number, variant: number): Sprite | null {
    return this.bank.make(`deck|${biome}|${Math.round(width)}|${tile}|${variant}`, width, tile, (ctx, w, h) => {
      const rng = mulberry32(4000 + variant * 53 + biome.length * 7);
      const base = ctx.createLinearGradient(0, 0, 0, h);
      base.addColorStop(0, shade(look.deck, 0.06)); base.addColorStop(1, shade(look.deck, -0.05));
      ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
      // plates: four across, slightly different tone each
      const plate = w / 4;
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = rgba(i % 2 ? '#ffffff' : '#000000', 0.018 + rng() * 0.03);
        ctx.fillRect(i * plate, 0, plate, h);
      }
      // grain
      for (let i = 0; i < 520; i++) {
        ctx.fillStyle = rng() < 0.5 ? `rgba(255,255,255,${0.03 + rng() * 0.05})` : `rgba(10,22,30,${0.03 + rng() * 0.07})`;
        const s = 0.6 + rng() * 1.5; ctx.fillRect(rng() * w, rng() * h, s, s);
      }
      // wear: long soft tyre/boot streaks
      for (let i = 0; i < 6; i++) {
        const x = 24 + rng() * (w - 48);
        ctx.fillStyle = `rgba(20,34,44,${0.025 + rng() * 0.03})`; ctx.fillRect(x, 0, 5 + rng() * 14, h);
      }
      // seams and bevels
      ctx.fillStyle = rgba(look.seam, look.darkDeck ? 0.55 : 0.5);
      for (let i = 1; i < 4; i++) ctx.fillRect(i * plate - 0.6, 0, 1.2, h);
      ctx.fillRect(0, h - 1.6, w, 1.6);
      ctx.fillStyle = look.darkDeck ? rgba(look.seam, 0.2) : 'rgba(255,255,255,0.32)'; ctx.fillRect(0, 0, w, 1.6);
      ctx.fillStyle = 'rgba(8,20,30,0.2)'; ctx.fillRect(0, h - 4.6, w, 3);
      if (look.darkDeck) { // powered seams glow on dark decks
        ctx.fillStyle = rgba(look.seam, 0.12);
        for (let i = 1; i < 4; i++) ctx.fillRect(i * plate - 3, 0, 6, h);
      }
      // bolts
      for (let i = 0; i <= 4; i++) for (const y of [9, h - 11]) {
        const x = Math.min(w - 9, Math.max(9, i * plate + (i === 0 ? 9 : i === 4 ? -9 : 7)));
        ctx.fillStyle = 'rgba(12,26,36,0.4)'; ctx.beginPath(); ctx.arc(x, y + 0.8, 2.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = shade(look.deck, 0.25); ctx.beginPath(); ctx.arc(x, y, 1.9, 0, Math.PI * 2); ctx.fill();
      }
      // hazard edges
      for (const side of [0, 1]) {
        const x0 = side ? w - 13 : 0;
        ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, 13, h); ctx.clip();
        ctx.fillStyle = shade(look.deck, -0.42); ctx.fillRect(x0, 0, 13, h);
        ctx.fillStyle = rgba(look.paint, 0.9);
        for (let y = -20; y < h + 20; y += 15.5) {
          ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + 13, y + (side ? -9 : 9)); ctx.lineTo(x0 + 13, y + (side ? -9 : 9) + 7); ctx.lineTo(x0, y + 7); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }
      // centre lane chevron, worn
      ctx.fillStyle = rgba(look.paint, look.darkDeck ? 0.34 : 0.4);
      const cx = w / 2, cy = h * 0.52;
      ctx.beginPath(); ctx.moveTo(cx - 13, cy + 9); ctx.lineTo(cx, cy - 8); ctx.lineTo(cx + 13, cy + 9); ctx.lineTo(cx + 8, cy + 9); ctx.lineTo(cx, cy - 1); ctx.lineTo(cx - 8, cy + 9); ctx.closePath(); ctx.fill();
      // variant details
      if (variant === 1) {
        ctx.fillStyle = 'rgba(12,26,34,0.5)'; ctx.beginPath(); ctx.roundRect(plate * 0.5 - 16, h * 0.3, 32, 20, 3); ctx.fill();
        ctx.fillStyle = rgba(look.deck, 0.5); for (let i = 0; i < 5; i++) ctx.fillRect(plate * 0.5 - 13 + i * 6, h * 0.3 + 3, 2.4, 14);
        ctx.strokeStyle = 'rgba(16,30,40,0.3)'; ctx.lineWidth = 1.1; ctx.beginPath();
        ctx.moveTo(plate * 2.6, h * 0.2); ctx.lineTo(plate * 2.75, h * 0.42); ctx.lineTo(plate * 2.68, h * 0.6); ctx.lineTo(plate * 2.86, h * 0.84); ctx.stroke();
      } else if (variant === 2) {
        const sx = plate * 3.4, sy = h * 0.55;
        const stain = ctx.createRadialGradient(sx, sy, 2, sx, sy, 30);
        stain.addColorStop(0, 'rgba(14,28,36,0.26)'); stain.addColorStop(1, 'rgba(14,28,36,0)');
        ctx.fillStyle = stain; ctx.fillRect(sx - 32, sy - 32, 64, 64);
        ctx.font = '900 15px "Avenir Next", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = rgba(look.paint, 0.36); ctx.fillText(String(11 + variant * 7), plate * 0.5, h * 0.62);
      } else {
        ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(plate * 1.5, h * 0.9, 34, Math.PI * 1.15, Math.PI * 1.65); ctx.stroke();
        ctx.fillStyle = rgba(look.paint, 0.3); ctx.fillRect(plate * 2.5 - 14, h * 0.24, 28, 3); ctx.fillRect(plate * 2.5 - 14, h * 0.31, 18, 3);
      }
    });
  }

  private rock(biome: string, look: BiomeLook, variant: number): Sprite | null {
    return this.bank.make(`rock|${biome}|${variant}`, 76, 76, (ctx, w) => {
      const rng = mulberry32(300 + variant * 17 + biome.length);
      const c = w / 2, pts: [number, number][] = [];
      const n = 8 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, r = 15 + rng() * 15; pts.push([c + Math.cos(a) * r, c + Math.sin(a) * r * 0.82]); }
      const path = (scale: number, dy = 0): void => { ctx.beginPath(); pts.forEach(([x, y], i) => { const px = c + (x - c) * scale, py = c + (y - c) * scale + dy; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }); ctx.closePath(); };
      const rockBase = look.flowStyle === 'caustic' ? '#49616a' : look.flowStyle === 'magma' ? '#4a3330' : '#3a3660';
      if (look.flowStyle === 'caustic') { ctx.fillStyle = 'rgba(235,255,255,0.22)'; path(1.25, 2); ctx.fill(); ctx.fillStyle = 'rgba(235,255,255,0.3)'; path(1.12, 1); ctx.fill(); }
      else { ctx.fillStyle = rgba(look.flow, 0.22); path(1.2, 2); ctx.fill(); }
      ctx.fillStyle = shade(rockBase, -0.35); path(1, 4); ctx.fill();
      const g = ctx.createLinearGradient(c - 20, c - 22, c + 18, c + 22);
      g.addColorStop(0, shade(rockBase, 0.42)); g.addColorStop(0.5, rockBase); g.addColorStop(1, shade(rockBase, -0.4));
      ctx.fillStyle = g; path(1); ctx.fill();
      ctx.fillStyle = shade(rockBase, 0.3); path(0.55, -4); ctx.fill();
      ctx.fillStyle = rgba('#ffffff', 0.14); path(0.3, -7); ctx.fill();
    }, Math.min(2, this.bank.res));
  }

  private vignette(): Sprite | null {
    return this.bank.make('vignette', 135, 240, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h * 0.52, h * 0.22, w / 2, h * 0.52, h * 0.72);
      g.addColorStop(0, 'rgba(3,10,18,0)'); g.addColorStop(1, 'rgba(3,10,18,0.5)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }, 1);
  }

  // ---- per-frame drawing ---------------------------------------------------

  /** Surroundings + deck. `px`/`scale` are the renderer's road projection. */
  draw(ctx: Ctx, biome: string | undefined, scroll: number, time: number, left: number, right: number,
    px: (x: number, y: number) => number, scale: (y: number) => number, reduced: boolean): void {
    const look = biomeLook(biome), key = biome ?? 'ocean';
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, look.top); sky.addColorStop(0.55, look.mid); sky.addColorStop(1, look.bottom);
    ctx.fillStyle = sky;
    // Only the side strips are ever visible beside the bridge.
    const stripL = px(left, 0) + 6, stripR = px(right, 0) - 6;
    ctx.fillRect(0, 0, stripL, H); ctx.fillRect(stripR, 0, W - stripR, H);

    if (this.bank.enabled) {
      for (let layer = 0; layer < 2; layer++) {
        const pattern = this.pattern(ctx, this.flowTexture(key, look, layer), `${key}|${layer}|${this.bank.res}`);
        if (!pattern) continue;
        const k = layer ? 1.35 : 2.1; // texture zoom
        const oy = (scroll * (layer ? 0.42 : 0.26) + (reduced ? 0 : time * (layer ? 9 : 5))) % (192 * k);
        const ox = reduced ? 0 : Math.sin(time * 0.21 + layer * 2) * 14 + layer * 60;
        ctx.save();
        ctx.globalAlpha = look.flowStyle === 'nebula' ? (layer ? 0.5 : 0.8) : layer ? 0.42 : 0.6;
        if (look.flowStyle !== 'nebula') ctx.globalCompositeOperation = 'lighter';
        ctx.translate(ox, oy - 192 * k); ctx.scale(k, k);
        ctx.fillStyle = pattern;
        const inv = 1 / k, top = -oy * inv, height = (H + 192 * k * 2) * inv;
        ctx.fillRect(-ox * inv, top, stripL * inv, height);
        ctx.fillRect((stripR - ox) * inv, top, (W - stripR) * inv, height);
        ctx.restore();
      }
      // drifting rocks / outcrops beside the bridge
      for (let i = 0; i < 5; i++) {
        const span = H + 260, y = ((i * 263 + scroll * 0.62 + i * i * 37) % span) - 130;
        const side = (i * 7) % 2 ? 1 : -1;
        const rock = this.rock(key, look, i % 3);
        if (!rock) continue;
        const edge = side < 0 ? px(left, y) : px(right, y), room = side < 0 ? edge : W - edge;
        const size = Math.min(70, room * 0.95) * (0.75 + (i % 3) * 0.14);
        const x = side < 0 ? Math.max(size * 0.32, edge - room * 0.52) : Math.min(W - size * 0.32, edge + room * 0.52);
        ctx.drawImage(rock.img, x - size / 2, y - size / 2, size, size);
      }
    } else {
      for (let i = 0; i < 14; i++) {
        const y = (i * 71 + scroll * 0.45) % (H + 90) - 45, x = i % 2 ? 26 : W - 30;
        ctx.strokeStyle = rgba(look.flow, 0.2); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 14, y); ctx.lineTo(x + 16, y - 3); ctx.stroke();
      }
    }

    // shadow the bridge casts on whatever is below it
    ctx.fillStyle = 'rgba(2,14,24,0.34)';
    ctx.beginPath(); ctx.moveTo(px(left - 26, 0), 0); ctx.lineTo(px(right + 30, 0), 0); ctx.lineTo(px(right + 30, H), H); ctx.lineTo(px(left - 26, H), H); ctx.closePath(); ctx.fill();

    this.deck(ctx, key, look, scroll, left, right, px, scale);
    this.rails(ctx, look, scroll, time, left, right, px, scale, reduced);
  }

  private deck(ctx: Ctx, biome: string, look: BiomeLook, scroll: number, left: number, right: number,
    px: (x: number, y: number) => number, scale: (y: number) => number): void {
    const road = right - left, tile = 124, slices = 4, sliceH = tile / slices;
    const first = Math.floor(scroll / tile);
    const offset = scroll - first * tile;
    let baked = false;
    for (let row = -1, y = offset - tile; y < H; row++, y += tile) {
      const index = first - row; // stable id so a tile keeps its variant while it scrolls
      const variant = ((index % 3) + 3) % 3;
      const sprite = this.deckTile(biome, look, road, tile, variant);
      if (!sprite) break;
      baked = true;
      const sw = sprite.img.width, sh = sprite.img.height / slices;
      for (let s = 0; s < slices; s++) {
        const y0 = y + s * sliceH;
        if (y0 > H || y0 + sliceH < 0) continue;
        const k = scale(y0 + sliceH / 2), w = road * k;
        ctx.drawImage(sprite.img, 0, s * sh, sw, sh, W / 2 + (left - W / 2) * k, y0, w, sliceH + 0.6);
      }
    }
    if (!baked) { // vector fallback (no DOM)
      ctx.fillStyle = look.deck;
      ctx.beginPath(); ctx.moveTo(px(left, 0), 0); ctx.lineTo(px(right, 0), 0); ctx.lineTo(px(right, H), H); ctx.lineTo(px(left, H), H); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = rgba(look.seam, 0.5); ctx.lineWidth = 1.5;
      for (let y = offset - tile; y < H; y += tile) { ctx.beginPath(); ctx.moveTo(px(left, y), y); ctx.lineTo(px(right, y), y); ctx.stroke(); }
    }
  }

  private rails(ctx: Ctx, look: BiomeLook, scroll: number, time: number, left: number, right: number,
    px: (x: number, y: number) => number, scale: (y: number) => number, reduced: boolean): void {
    for (const side of [-1, 1]) {
      const edge = side < 0 ? left : right;
      // kerb
      ctx.strokeStyle = look.rail; ctx.lineWidth = 9; ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(px(edge, 0), 0); ctx.lineTo(px(edge, H), H); ctx.stroke();
      ctx.strokeStyle = shade(look.rail, 0.3); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(px(edge + side * 3.5, 0), 0); ctx.lineTo(px(edge + side * 3.5, H), H); ctx.stroke();
      // light strip
      ctx.strokeStyle = rgba(look.glow, 0.85); ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(px(edge - side * 3, 0), 0); ctx.lineTo(px(edge - side * 3, H), H); ctx.stroke();
    }
    // posts + outriggers travel with the deck
    const gap = 124, offset = scroll % gap, first = Math.floor(scroll / gap);
    const glow = this.bank.glow(look.glow, 48);
    for (let row = -1, y = offset - gap; y < H + 40; row++, y += gap) {
      const index = first - row, k = scale(y);
      for (const side of [-1, 1]) {
        const x = px(side < 0 ? left : right, y);
        if (((index % 3) + 3) % 3 === 0) { // outrigger pier
          ctx.fillStyle = shade(look.rail, -0.2);
          ctx.beginPath(); ctx.moveTo(x, y - 6 * k); ctx.lineTo(x + side * 30 * k, y + 8 * k); ctx.lineTo(x + side * 30 * k, y + 26 * k); ctx.lineTo(x, y + 30 * k); ctx.closePath(); ctx.fill();
          ctx.fillStyle = shade(look.rail, 0.22);
          ctx.beginPath(); ctx.moveTo(x, y - 6 * k); ctx.lineTo(x + side * 30 * k, y + 8 * k); ctx.lineTo(x + side * 30 * k, y + 12 * k); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = look.rail; ctx.beginPath(); ctx.roundRect(x - 6 * k, y - 4 * k, 12 * k, 30 * k, 3 * k); ctx.fill();
        ctx.fillStyle = shade(look.rail, 0.35); ctx.fillRect(x - 6 * k, y - 4 * k, 12 * k, 3 * k);
        const blink = reduced ? 0.8 : 0.62 + 0.38 * Math.sin(time * 3 + index * 1.7);
        ctx.fillStyle = rgba(look.glow, blink); ctx.beginPath(); ctx.roundRect(x - 3.4 * k, y + 2 * k, 6.8 * k, 6 * k, 2 * k); ctx.fill();
        if (glow && !reduced) {
          ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 * blink;
          ctx.drawImage(glow.img, x - 22 * k, y + 5 * k - 22 * k, 44 * k, 44 * k);
          ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        }
      }
    }
  }

  /** Weather, fog and vignette drawn over the battlefield (under the HUD). */
  atmosphere(ctx: Ctx, biome: string | undefined, scroll: number, time: number, reduced: boolean, flash: number): void {
    const look = biomeLook(biome);
    const count = reduced ? 12 : look.weather === 'rain' ? 70 : 34;
    if (look.weather === 'rain') {
      ctx.strokeStyle = rgba(look.mote, 0.3); ctx.lineWidth = 1.2; ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const speed = 900 + (i % 7) * 60;
        const y = ((i * 137 + time * speed) % (H + 80)) - 40, x = ((i * 193.7 + time * 150 + (i % 5) * 31) % (W + 60)) - 30;
        ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 24);
      }
      ctx.stroke();
    } else if (look.weather === 'embers' || look.weather === 'shards') {
      for (let i = 0; i < count; i++) {
        const y = H - ((i * 97 + time * (28 + (i % 5) * 9) + scroll * 0.05) % (H + 40)), x = (i * 211 + Math.sin(time * 0.7 + i) * 26 + W) % W;
        const a = 0.25 + 0.3 * Math.abs(Math.sin(time * 1.7 + i));
        ctx.fillStyle = rgba(look.mote, a);
        if (look.weather === 'shards') { ctx.beginPath(); ctx.moveTo(x, y - 3); ctx.lineTo(x + 1.6, y); ctx.lineTo(x, y + 3); ctx.lineTo(x - 1.6, y); ctx.closePath(); ctx.fill(); }
        else ctx.fillRect(x, y, 1.8, 2.4);
      }
    } else {
      ctx.strokeStyle = rgba(look.mote, look.weather === 'motes' ? 0.3 : 0.12); ctx.lineWidth = 1.2; ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const y = (i * 47 + scroll * 0.32 + time * 12) % H, x = (i * 193 + Math.sin(time * 0.3 + i) * 24 + W) % W;
        ctx.moveTo(x, y); ctx.lineTo(x + (look.weather === 'motes' ? 0.5 : 4), y + (look.weather === 'motes' ? 2 : 11));
      }
      ctx.stroke();
    }
    // distance haze at the far end of the bridge
    const fog = ctx.createLinearGradient(0, 0, 0, 330);
    fog.addColorStop(0, rgba(look.fog, 0.82)); fog.addColorStop(0.5, rgba(look.fog, 0.3)); fog.addColorStop(1, rgba(look.fog, 0));
    ctx.fillStyle = fog; ctx.fillRect(0, 0, W, 330);
    const vignette = this.vignette();
    if (vignette) ctx.drawImage(vignette.img, 0, 0, W, H);
    if (flash > 0 && !reduced) { ctx.fillStyle = `rgba(235,246,255,${Math.min(0.5, flash)})`; ctx.fillRect(0, 0, W, H); }
  }
}
