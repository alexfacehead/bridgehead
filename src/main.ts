import { Display } from './engine/canvas';
import { Input } from './engine/input';
import { Loop } from './engine/loop';
import { App } from './state/app';
import { Assets, SPRITE_MANIFEST } from './engine/assets';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const display = new Display(canvas);
const input = new Input(display);
const assets = new Assets();

// Preload sprites, then boot. If loading fails the renderer falls back to its
// procedural vector art, so the game still runs.
assets
  .load(SPRITE_MANIFEST)
  .catch((e) => console.error(e))
  .finally(() => {
    const app = new App(assets);
    app.setPixelScale(display.pixelScale);
    const loop = new Loop(
      (dt) => app.update(dt, input),
      () => {
        display.begin();
        app.render(display.ctx);
        display.end();
      },
    );

    // Resolution governor: if update + render regularly eat most of a frame,
    // lower the backing-store resolution a notch; restore it when there is
    // clear headroom. Hysteresis keeps it from oscillating.
    let slow = 0, fast = 0;
    loop.onStats = (workMs, frameMs, stepHz) => {
      const budget = 1000 / stepHz;
      const visible = !document.hidden && document.hasFocus();
      if (!visible) { slow = 0; fast = 0; }
      else if (workMs > budget * 0.75 || frameMs > budget * 1.45) { slow++; fast = 0; }
      else if (workMs < budget * 0.38 && frameMs < budget * 1.12) { fast++; slow = 0; }
      else { slow = 0; fast = 0; }
      if (slow >= 3 && display.setQuality(display.quality - 0.125)) { slow = 0; app.setPixelScale(display.pixelScale); }
      if (fast >= 16 && display.setQuality(display.quality + 0.125)) { fast = 0; app.setPixelScale(display.pixelScale); }
      app.perf = { workMs, frameMs, stepHz, quality: display.quality };
    };
    window.addEventListener('resize', () => app.setPixelScale(display.pixelScale));
    document.getElementById('boot')?.remove();
    // ?demo=1 lets the autopilot play; &chapter=N starts in that chapter.
    const query = new URLSearchParams(location.search);
    if (query.has('demo')) app.demo = true;
    if (query.has('chapter')) app.startChapter(Number(query.get('chapter')) - 1);
    loop.start();
    (window as unknown as { app: App }).app = app;
  });
