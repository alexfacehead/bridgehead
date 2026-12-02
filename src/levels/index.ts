import type { Level } from './types';
import { campaignLevel, CHAPTERS } from './campaign';
export const LEVELS: Level[] = CHAPTERS.map((_, index) => campaignLevel(index));
