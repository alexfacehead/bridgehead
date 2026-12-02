import { Display } from './canvas';
import { VIRTUAL } from '../game/config';

export interface PointerClick { x: number; y: number; type: string }

// The latest navigation device owns selection. A parked mouse never steals
// keyboard focus, and a click retains the position where it actually happened.
export class Input {
  left = false;
  right = false;
  up = false;
  down = false;
  pointerX: number | null = null;
  pointerY: number | null = null;
  pointerDown = false;
  pointerType = 'mouse';
  pointerActive = false;
  private edges = new Map<string, number>();
  private click: PointerClick | null = null;
  private pointerId: number | null = null;

  constructor(private display: Display) {
    window.addEventListener('keydown', (e) => {
      const nav = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Enter'];
      if (nav.includes(e.code)) this.pointerActive = false;
      if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Enter') e.preventDefault();
      const action: Record<string, string> = { ArrowLeft: 'navLeft', KeyA: 'navLeft', ArrowRight: 'navRight', KeyD: 'navRight', ArrowUp: 'navUp', KeyW: 'navUp', ArrowDown: 'navDown', KeyS: 'navDown', KeyP: 'pause', Escape: 'back', KeyE: 'ability', Space: 'ability', KeyM: 'sound', KeyN: 'music', KeyF: 'perf', Enter: 'confirm' };
      if (!e.repeat && action[e.code]) this.edges.set(action[e.code], (this.edges.get(action[e.code]) ?? 0) + 1);
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.right = true;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.up = true;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') this.down = true;
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.right = false;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.up = false;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') this.down = false;
    });
    const move = (e: PointerEvent, force = false): boolean => {
      if (this.pointerId !== null && e.pointerId !== this.pointerId) return false;
      const v = this.display.screenToVirtual(e.clientX, e.clientY);
      const inside = v.x >= 0 && v.x <= VIRTUAL.width && v.y >= 0 && v.y <= VIRTUAL.height;
      const moved = this.pointerX === null || Math.abs(v.x - this.pointerX) + Math.abs(v.y - (this.pointerY ?? v.y)) > 0.5;
      this.pointerX = v.x; this.pointerY = v.y; this.pointerType = e.pointerType;
      if (!inside && !this.pointerDown) this.pointerActive = false;
      else if (moved || force) this.pointerActive = true;
      return inside;
    };
    window.addEventListener('pointermove', (e) => move(e));
    display.canvas.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0 || !move(e, true)) return;
      display.canvas.focus({ preventScroll: true });
      this.pointerId = e.pointerId; this.pointerDown = true;
      this.click = { x: this.pointerX!, y: this.pointerY!, type: e.pointerType };
      display.canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    const release = (e: PointerEvent): void => {
      if (e.pointerId !== this.pointerId) return;
      this.pointerDown = false; this.pointerId = null;
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', (e) => { release(e); this.pointerActive = false; this.click = null; });
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); });
  }

  private reset(): void {
    this.left = this.right = this.up = this.down = this.pointerDown = this.pointerActive = false;
    this.pointerId = null; this.clearEdges(); this.edges.set('autoPause', 1);
  }
  setCursor(cursor: string): void { this.display.canvas.style.cursor = cursor; }
  consumeClick(): PointerClick | null { const click = this.click; this.click = null; return click; }
  consume(action: string): boolean {
    const count = this.edges.get(action) ?? 0;
    if (!count) return false;
    if (count === 1) this.edges.delete(action); else this.edges.set(action, count - 1);
    return true;
  }
  clearEdges(): void { this.edges.clear(); this.click = null; }
}
