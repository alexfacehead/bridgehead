import { GOLDEN_ANGLE } from '../engine/math';
import { CONFIG } from './config';

// Keep a large squad compact without piling all outer troops onto one ring.
export function slotOffset(i: number, count = i + 1): { x: number; y: number } {
  const packing = Math.min(1, 78 / (CONFIG.player.troopSpacing * Math.sqrt(Math.max(1, count - 1))));
  const radius = CONFIG.player.troopSpacing * Math.sqrt(i) * packing;
  const angle = i * GOLDEN_ANGLE;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}
export function clusterRadius(count: number): number {
  if (count <= 1) return CONFIG.player.troopRadius;
  return Math.min(78, CONFIG.player.troopSpacing * Math.sqrt(count - 1)) + CONFIG.player.troopRadius;
}
