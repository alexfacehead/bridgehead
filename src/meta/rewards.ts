import type { Profile } from './profile';

export interface RunSummary {
  won: boolean; levelId: string; index: number; difficulty: 'standard' | 'veteran';
  stars: number; salvage: number; coinMult: number;
}
export interface RunReward {
  salvage: number; clear: number; mastery: number; veteran: number;
  coins: number; diamonds: number; reasons: string[]; claims: string[];
}

// Deterministic, inspectable rewards. Mastery and first clears are claimed
// once per chapter across both difficulties; repeat clears still make progress.
export function runReward(p: Profile, run: RunSummary): RunReward {
  const salvage = Math.floor(run.salvage * run.coinMult * (run.won ? 1 : 0.4));
  const clear = run.won ? 22 + Math.min(5, run.index) * 5 : 0;
  const mastery = run.won && run.stars === 3 ? 6 : 0;
  const veteran = run.difficulty === 'veteran' ? Math.floor((salvage + clear + mastery) * 0.35) : 0;
  const reasons: string[] = [], claims: string[] = [];
  if (run.won) {
    for (const [suffix, label] of [['clear', 'First chapter clear'], ['mastery', 'First 3-star mastery']]) {
      const claim = run.levelId + ':' + suffix;
      if (!p.rewardClaims.includes(claim) && (suffix === 'clear' || run.stars === 3)) { claims.push(claim); reasons.push(label); }
    }
    if ((p.wins + 1) % 3 === 0) reasons.push('Three successful expeditions');
  }
  return { salvage, clear, mastery, veteran, coins: salvage + clear + mastery + veteran, diamonds: reasons.length, reasons, claims };
}
