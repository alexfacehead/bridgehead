// Shared, render-agnostic description of a menu screen. The App builds these
// (so it can hit-test pointer input); the Renderer draws them.

export type ButtonState = 'normal' | 'owned' | 'locked' | 'selected';

export interface MenuButton {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  sub?: string; // second line (description / level)
  price?: number; // show a coin cost
  tag?: string; // short right-aligned note (stars, status) when there is no price
  currency?: 'coins' | 'diamonds';
  ranks?: { level: number; cap: number; max: number };
  state?: ButtonState;
  accent?: string; // accent color (e.g. weapon/cosmetic color)
  focused?: boolean;
  centered?: boolean; // center the label, no stripe/price (used for tabs)
  action?: () => void;
}

export interface Screen {
  title: string;
  variant?: 'title' | 'results';
  coins?: number; // show a coin counter top-right
  diamonds?: number;
  armory?: { tier: number; wins: number };
  info?: string[]; // centered lines under the title
  buttons: MenuButton[];
  notice?: string;
  footer?: string; // hint at the bottom
  panels?: { x: number; y: number; w: number; h: number; title: string; lines: string[]; accent?: string }[];
  base?: { crew: number; renown: number; facilities: string[]; signals?: string[] };
  map?: { step: number; route: string[]; seed: number; bank: number };
  /** After-action report shown on the results screen. */
  results?: {
    won: boolean; stars: number; time: number; kills: number; chain: number; casualties: number;
    coins: number; diamonds: number; breakdown: string; notes: string[]; hint: string;
    age: number; // seconds on screen, drives the reveal animation
  };
}
