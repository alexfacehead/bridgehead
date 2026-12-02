// Image asset loader + colorize-tint cache. Sprites are Kenney CC0 (public
// domain) art from kenney.nl; see public/assets/sprites/KENNEY-LICENSE.txt.
export class Assets {
  ready = false;
  private images: Record<string, HTMLImageElement> = {};
  private tintCache = new Map<string, HTMLCanvasElement>();

  async load(manifest: Record<string, string>): Promise<void> {
    await Promise.all(
      Object.entries(manifest).map(
        ([key, src]) =>
          new Promise<void>((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
              this.images[key] = img;
              resolve();
            };
            img.onerror = () => reject(new Error('asset load failed: ' + src));
            img.src = src;
          }),
      ),
    );
    this.ready = true;
  }

  img(key: string): HTMLImageElement | undefined {
    return this.images[key];
  }

  // Recolor a sprite toward `color` (keeps shading via source-atop). Cached.
  tinted(key: string, color: string, strength: number): HTMLCanvasElement {
    const ck = `${key}|${color}|${strength}`;
    const hit = this.tintCache.get(ck);
    if (hit) return hit;
    const img = this.images[key];
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const cx = c.getContext('2d')!;
    cx.drawImage(img, 0, 0);
    cx.globalCompositeOperation = 'source-atop';
    cx.globalAlpha = strength;
    cx.fillStyle = color;
    cx.fillRect(0, 0, c.width, c.height);
    cx.globalAlpha = 1;
    cx.globalCompositeOperation = 'source-over';
    this.tintCache.set(ck, c);
    return c;
  }
}

export const SPRITE_MANIFEST: Record<string, string> = {
  units: 'assets/art/units-v2.png',
  hero: 'assets/art/expedition-v2.png',
  troop: 'assets/sprites/troop.png',
  mob: 'assets/sprites/mob.png',
  boss: 'assets/sprites/boss.png',
};
