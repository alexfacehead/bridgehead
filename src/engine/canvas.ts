import { VIRTUAL } from '../game/config';

// Owns the real canvas. The canvas element itself is letterboxed to the 9:16
// playfield (centered by CSS), so no pixels are spent on the side bars and the
// backing store stays as small as the visible game. `quality` lets the frame
// governor trade resolution for frame time on slow GPUs.
export class Display {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  scale = 1; // CSS pixels per virtual unit
  dpr = 1;
  quality = 1; // 0.5 – 1 multiplier applied on top of devicePixelRatio
  cssW = 0;
  cssH = 0;
  /** Backing-store pixels per virtual unit (used to size sprite caches). */
  pixelScale = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => this.resize());
    // Phones resize the visible area as the address bar slides away.
    window.visualViewport?.addEventListener('resize', () => this.resize());
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  resize(): void {
    const vw = window.innerWidth, vh = window.innerHeight;
    this.scale = Math.min(vw / VIRTUAL.width, vh / VIRTUAL.height);
    this.cssW = Math.max(1, Math.floor(VIRTUAL.width * this.scale));
    this.cssH = Math.max(1, Math.floor(VIRTUAL.height * this.scale));
    // Phones report dpr 3+; beyond 2 the extra pixels are invisible in motion.
    this.dpr = Math.min(window.devicePixelRatio || 1, 2) * this.quality;
    const w = Math.max(1, Math.round(this.cssW * this.dpr)), h = Math.max(1, Math.round(this.cssH * this.dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.canvas.style.width = this.cssW + 'px';
    this.canvas.style.height = this.cssH + 'px';
    this.pixelScale = w / VIRTUAL.width;
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';
  }

  /** Change the resolution multiplier (frame governor). Returns true if it changed. */
  setQuality(quality: number): boolean {
    const next = Math.max(0.5, Math.min(1, quality));
    if (Math.abs(next - this.quality) < 0.01) return false;
    this.quality = next;
    this.resize();
    return true;
  }

  // Begin a frame: one transform maps virtual units onto the whole canvas.
  begin(): void {
    this.ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);
  }

  end(): void {
    /* nothing to restore: begin() sets an absolute transform every frame */
  }

  screenToVirtual(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * VIRTUAL.width,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * VIRTUAL.height,
    };
  }
}
