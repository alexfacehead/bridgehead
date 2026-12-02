// Sprite bank: everything the battlefield draws many times per frame is baked
// once into small canvases at the display's real resolution. Drawing is then a
// plain drawImage — no per-frame gradients, shadow blurs or 600px atlas cells.
//
// All sprites are measured in virtual units (the 540x960 playfield); `res` is
// the number of backing pixels per unit. Without a DOM (unit tests) every
// lookup returns null and the renderer uses its simple vector fallbacks.
import type { Assets } from '../engine/assets';

export interface Sprite {
  img: HTMLCanvasElement;
  w: number; // draw size in virtual units
  h: number;
}

type Ctx = CanvasRenderingContext2D;
export type AtlasUnit = 'marine' | 'crawler' | 'brute' | 'drone';
const ATLAS_CELL: Record<AtlasUnit, number> = { marine: 0, crawler: 1, brute: 2, drone: 3 };

export interface Recolor {
  hue?: number; // degrees added to hue
  sat?: number; // saturation multiplier
  light?: number; // lightness multiplier
  tint?: string; // flat colour laid over the result
  tintAlpha?: number;
}

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function shade(hex: string, amount: number): string {
  // amount < 0 darkens toward black, > 0 lightens toward white
  const [r, g, b] = hexToRgb(hex);
  const t = amount < 0 ? 0 : 255, k = Math.min(1, Math.abs(amount));
  const f = (v: number): number => Math.round(v + (t - v) * k);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

export class SpriteBank {
  readonly enabled: boolean;
  res = 2;
  private cache = new Map<string, Sprite | null>();

  constructor(private assets: Assets | null) {
    this.enabled = typeof document !== 'undefined' && typeof (document as Document).createElement === 'function';
  }

  /** Match sprite resolution to the display. Rebuilds lazily when it changes. */
  setResolution(pixelScale: number): void {
    const res = Math.max(1, Math.min(3, Math.round(pixelScale * 2) / 2));
    if (res !== this.res) { this.res = res; this.cache.clear(); }
  }

  get hasAtlas(): boolean { return !!this.assets?.img('units'); }

  private canvas(w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
    return c;
  }

  /** Bake a sprite of w x h virtual units; `draw` works in virtual units. */
  make(key: string, w: number, h: number, draw: (ctx: Ctx, w: number, h: number) => void, res = this.res): Sprite | null {
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    if (!this.enabled) { this.cache.set(key, null); return null; }
    let sprite: Sprite | null = null;
    try {
      const c = this.canvas(w * res, h * res), ctx = c.getContext('2d');
      if (ctx) {
        ctx.scale(res, res);
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        draw(ctx, w, h);
        sprite = { img: c, w, h };
      }
    } catch { sprite = null; }
    this.cache.set(key, sprite);
    return sprite;
  }

  // ---- painted units from the atlas ---------------------------------------

  /**
   * A unit from the painted atlas, scaled to `size` units (its cell size),
   * optionally recoloured, with a soft dark outline for readability.
   */
  unit(kind: AtlasUnit, size: number, recolor?: Recolor, flash = false): Sprite | null {
    const key = `u|${kind}|${size}|${recolor ? JSON.stringify(recolor) : ''}|${flash ? 1 : 0}`;
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    const atlas = this.assets?.img('units');
    if (!atlas || !this.enabled) { this.cache.set(key, null); return null; }
    if (flash) {
      const base = this.unit(kind, size, recolor, false);
      if (!base) { this.cache.set(key, null); return null; }
      return this.make(key, size, size, (ctx) => {
        ctx.drawImage(base.img, 0, 0, size, size);
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = 'rgba(255,255,255,0.86)'; ctx.fillRect(0, 0, size, size);
      });
    }
    // Big boss sprites do not need 3x supersampling; cap their backing size.
    const res = Math.min(this.res, 900 / size);
    return this.make(key, size, size, (ctx) => {
      const cell = ATLAS_CELL[kind], cw = atlas.width / 2, ch = atlas.height / 2;
      const px = Math.ceil(size * res);
      const body = this.canvas(px, px), bctx = body.getContext('2d')!;
      bctx.imageSmoothingEnabled = true; bctx.imageSmoothingQuality = 'high';
      bctx.drawImage(atlas, (cell % 2) * cw, Math.floor(cell / 2) * ch, cw, ch, 0, 0, px, px);
      if (recolor) this.recolor(bctx, px, px, recolor);
      // Outline: stamp the silhouette around the body in near-black.
      const edge = this.canvas(px, px), ectx = edge.getContext('2d')!;
      const t = Math.max(1, Math.min(3, size * res * 0.018));
      for (let i = 0; i < 8; i++) ectx.drawImage(body, Math.cos(i * Math.PI / 4) * t, Math.sin(i * Math.PI / 4) * t);
      ectx.globalCompositeOperation = 'source-in'; ectx.fillStyle = 'rgba(8,18,30,0.72)'; ectx.fillRect(0, 0, px, px);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(edge, 0, 0); ctx.drawImage(body, 0, 0);
    }, res);
  }

  private recolor(ctx: Ctx, w: number, h: number, r: Recolor): void {
    if (r.hue || r.sat !== undefined || r.light !== undefined) {
      try {
        const image = ctx.getImageData(0, 0, w, h), d = image.data;
        const hueShift = (r.hue ?? 0) / 360, satMul = r.sat ?? 1, lightMul = r.light ?? 1;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] === 0) continue;
          const rr = d[i] / 255, gg = d[i + 1] / 255, bb = d[i + 2] / 255;
          const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
          let hh = 0, ss = 0; const ll = (max + min) / 2;
          if (max !== min) {
            const dd = max - min;
            ss = ll > 0.5 ? dd / (2 - max - min) : dd / (max + min);
            hh = max === rr ? (gg - bb) / dd + (gg < bb ? 6 : 0) : max === gg ? (bb - rr) / dd + 2 : (rr - gg) / dd + 4;
            hh /= 6;
          }
          hh = (hh + hueShift + 1) % 1; ss = Math.min(1, ss * satMul);
          const l2 = Math.min(1, ll * lightMul);
          const q = l2 < 0.5 ? l2 * (1 + ss) : l2 + ss - l2 * ss, p = 2 * l2 - q;
          const ch = (t: number): number => {
            t = (t + 1) % 1;
            return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
          };
          d[i] = ch(hh + 1 / 3) * 255; d[i + 1] = ch(hh) * 255; d[i + 2] = ch(hh - 1 / 3) * 255;
        }
        ctx.putImageData(image, 0, 0);
      } catch { /* tainted canvas: keep the original colours */ }
    }
    if (r.tint) {
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.globalAlpha = r.tintAlpha ?? 0.35;
      ctx.fillStyle = r.tint; ctx.fillRect(0, 0, w, h); ctx.restore();
    }
  }

  // ---- the squad: a procedural marine seen from above/behind ---------------

  /** Marine facing up the road. `frame` 0/1 alternates the stride. */
  marine(body: string, light: string, frame: number, flash = false): Sprite | null {
    const W = 34, H = 40;
    return this.make(`m|${body}|${light}|${frame}|${flash ? 1 : 0}`, W, H, (ctx) => {
      const dark = shade(body, -0.55), mid = shade(body, -0.22), hi = shade(body, 0.35);
      const line = 'rgba(6,16,30,0.9)';
      const step = frame ? 1.6 : -1.6;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const rr = (x: number, y: number, w: number, h: number, r: number): void => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
      // boots
      ctx.fillStyle = '#131d2c'; ctx.strokeStyle = line; ctx.lineWidth = 1.2;
      rr(10.5, 29.5 + step, 5.5, 8, 2.4); ctx.fill(); ctx.stroke();
      rr(18, 29.5 - step, 5.5, 8, 2.4); ctx.fill(); ctx.stroke();
      // rifle: barrel reaching up past the helmet on the right
      ctx.fillStyle = '#1d2733';
      rr(23.2, 1.5, 3.6, 19, 1.4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#51606f'; rr(23.9, 2.2, 1.3, 13, 0.6); ctx.fill();
      ctx.fillStyle = '#0c131c'; rr(22.6, 1, 4.8, 3, 1); ctx.fill();
      // torso
      const torso = ctx.createLinearGradient(8, 14, 26, 34);
      torso.addColorStop(0, hi); torso.addColorStop(0.45, body); torso.addColorStop(1, dark);
      ctx.fillStyle = torso; rr(8, 14.5, 18, 18.5, 6.5); ctx.fill(); ctx.stroke();
      // backpack with glowing power cell
      const pack = ctx.createLinearGradient(11, 19, 23, 33);
      pack.addColorStop(0, mid); pack.addColorStop(1, shade(body, -0.68));
      ctx.fillStyle = pack; rr(10.8, 19, 12.4, 13, 3.4); ctx.fill(); ctx.lineWidth = 0.9; ctx.stroke();
      ctx.fillStyle = shade(body, -0.7); rr(12.3, 20.6, 2.6, 9.6, 1.3); ctx.fill(); rr(19.1, 20.6, 2.6, 9.6, 1.3); ctx.fill();
      ctx.fillStyle = light; ctx.shadowColor = light; ctx.shadowBlur = 4; rr(15.9, 22, 2.2, 6.2, 1.1); ctx.fill(); ctx.shadowBlur = 0;
      // right arm bracing the rifle
      ctx.lineWidth = 1.2; ctx.fillStyle = mid; rr(22.2, 15.5, 5.2, 8.5, 2.4); ctx.fill(); ctx.stroke();
      // shoulder pads
      for (const cx of [8.2, 25.8]) {
        const pad = ctx.createRadialGradient(cx - 1.4, 16.2, 0.5, cx, 18, 6.5);
        pad.addColorStop(0, '#ffffff'); pad.addColorStop(0.55, light); pad.addColorStop(1, shade(light, -0.38));
        ctx.fillStyle = pad; ctx.beginPath(); ctx.ellipse(cx, 18, 4.7, 5.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      // helmet
      const helm = ctx.createRadialGradient(14.6, 9, 1, 17, 11.6, 8.6);
      helm.addColorStop(0, shade(body, 0.55)); helm.addColorStop(0.5, body); helm.addColorStop(1, dark);
      ctx.fillStyle = helm; ctx.beginPath(); ctx.arc(17, 11.6, 6.9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = rgba(light, 0.85); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(17, 5.4); ctx.lineTo(17, 13.8); ctx.stroke();
      // visor glow peeking over the front of the helmet
      ctx.strokeStyle = '#8cf7ff'; ctx.lineWidth = 1.3; ctx.shadowColor = '#5cecff'; ctx.shadowBlur = 3;
      ctx.beginPath(); ctx.arc(17, 11.6, 5.5, Math.PI * 1.27, Math.PI * 1.73); ctx.stroke(); ctx.shadowBlur = 0;
      if (flash) { ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(0, 0, W, H); }
    });
  }

  // ---- light: glows, bullets, shadows --------------------------------------

  /** Soft radial glow for additive blending. */
  glow(color: string, size = 64): Sprite | null {
    return this.make(`g|${color}|${size}`, size, size, (ctx, w) => {
      const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
      g.addColorStop(0, rgba(color, 1)); g.addColorStop(0.25, rgba(color, 0.55)); g.addColorStop(0.6, rgba(color, 0.14)); g.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, w);
    }, Math.min(this.res, 2));
  }

  /** Contact shadow, stretched by the caller. */
  shadow(): Sprite | null {
    return this.make('shadow', 48, 24, (ctx, w, h) => {
      ctx.translate(w / 2, h / 2); ctx.scale(1, h / w);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w / 2);
      g.addColorStop(0, 'rgba(6,18,30,0.5)'); g.addColorStop(0.6, 'rgba(6,18,30,0.28)'); g.addColorStop(1, 'rgba(6,18,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, w / 2, 0, Math.PI * 2); ctx.fill();
    }, Math.min(this.res, 2));
  }

  /** Player projectile, pointing up. */
  bullet(kind: string, color: string): Sprite | null {
    const dims: Record<string, [number, number]> = { bolt: [14, 30], pellet: [14, 18], laser: [12, 46], rocket: [18, 38], missile: [16, 30], orb: [22, 22], flame: [30, 30] };
    const [w, h] = dims[kind] ?? dims.bolt;
    return this.make(`b|${kind}|${color}`, w, h, (ctx) => {
      const cx = w / 2;
      const halo = (y: number, rx: number, ry: number, alpha: number, c = color): void => {
        ctx.save(); ctx.translate(cx, y); ctx.scale(rx / 10, ry / 10);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 10);
        g.addColorStop(0, rgba(c, alpha)); g.addColorStop(0.5, rgba(c, alpha * 0.35)); g.addColorStop(1, rgba(c, 0));
        ctx.fillStyle = g; ctx.fillRect(-10, -10, 20, 20); ctx.restore();
      };
      const core = (x: number, y: number, cw: number, chh: number, c = '#ffffff'): void => { ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(x, y, cw, chh, cw / 2); ctx.fill(); };
      if (kind === 'bolt') {
        halo(h * 0.42, 7, 15, 0.95); core(cx - 1.4, 3, 2.8, 15); core(cx - 0.8, 16, 1.6, 9, rgba(color, 0.7));
      } else if (kind === 'pellet') {
        halo(h * 0.45, 7, 9, 1); core(cx - 1.7, 4, 3.4, 7);
      } else if (kind === 'laser') {
        halo(h * 0.5, 6, 23, 1); core(cx - 1.2, 3, 2.4, 36); core(cx - 2.2, 5, 4.4, 30, rgba(color, 0.35));
      } else if (kind === 'rocket' || kind === 'missile') {
        const body = kind === 'rocket' ? 5 : 4, len = kind === 'rocket' ? 15 : 12;
        halo(h * 0.72, w / 2, h * 0.32, 1, '#ffb347'); halo(h * 0.66, 3.5, 8, 1, '#fff3c4');
        ctx.fillStyle = '#d8dee6'; ctx.beginPath(); ctx.roundRect(cx - body / 2, 5, body, len, 2); ctx.fill();
        ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(cx - body / 2, 7); ctx.quadraticCurveTo(cx, -2, cx + body / 2, 7); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#3d4854'; ctx.fillRect(cx - body / 2 - 1.5, 5 + len - 4, body + 3, 3);
      } else if (kind === 'flame') {
        halo(h / 2, 15, 15, 0.8, '#ff5a1f'); halo(h / 2, 9, 9, 0.9, '#ffb347'); halo(h / 2, 4.5, 4.5, 1, '#fff1b8');
      } else {
        halo(h / 2, 11, 11, 0.9); ctx.strokeStyle = rgba(color, 0.9); ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(cx, h / 2, 5, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx, h / 2, 2.6, 0, Math.PI * 2); ctx.fill();
      }
    });
  }

  /** Hostile projectile. */
  enemyShot(kind: string): Sprite | null {
    return this.make(`es|${kind}`, 34, 34, (ctx, w) => {
      const c = w / 2;
      const ring = (r: number, c0: string, c1: string): void => {
        const g = ctx.createRadialGradient(c, c, 0, c, c, r);
        g.addColorStop(0, c0); g.addColorStop(1, c1); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.fill();
      };
      if (kind === 'bomb') {
        ring(16, 'rgba(255,120,60,0.55)', 'rgba(255,90,40,0)');
        ring(9, '#6b5a5c', '#231c20');
        ctx.strokeStyle = '#0b0a0c'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(c, c, 9, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#ffd98a'; ctx.beginPath(); ctx.arc(c - 3, c - 3.5, 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ff5b3a'; ctx.beginPath(); ctx.arc(c + 2.5, c + 2, 2.8, 0, Math.PI * 2); ctx.fill();
      } else {
        const hot = kind === 'slug' ? '#ffb27a' : '#f3a8ff', edge = kind === 'slug' ? 'rgba(255,96,56,' : 'rgba(205,96,255,';
        ring(16, edge + '0.6)', edge + '0)'); ring(7.5, '#ffffff', hot);
        ctx.strokeStyle = edge + '0.95)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(c, c, 7.5, 0, Math.PI * 2); ctx.stroke();
      }
    });
  }

  // ---- baked text (floaters) ----------------------------------------------

  private textCount = 0;
  text(value: string, size: number, color: string, font: string): Sprite | null {
    const key = `t|${value}|${size}|${color}`;
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    if (!this.enabled) return null;
    // Combat text has unbounded variety; drop the oldest baked strings in bulk.
    if (++this.textCount > 260) { for (const k of [...this.cache.keys()]) if (k.startsWith('t|')) this.cache.delete(k); this.textCount = 0; }
    const pad = 5, h = size * 1.4 + pad * 2;
    let width = value.length * size * 0.66 + pad * 2;
    try {
      const probe = this.canvas(2, 2).getContext('2d')!; probe.font = `800 ${size}px ${font}`;
      width = probe.measureText(value).width + pad * 2 + 4;
    } catch { /* estimate */ }
    return this.make(key, width, h, (ctx, w, hh) => {
      ctx.font = `800 ${size}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(8,22,36,0.92)'; ctx.lineWidth = Math.max(3, size * 0.22);
      ctx.strokeText(value, w / 2, hh / 2); ctx.fillStyle = color; ctx.fillText(value, w / 2, hh / 2);
    });
  }
}
