// Balance report: `npm run balance`. Plays every chapter with the scripted
// player at several skill levels and prints the numbers that matter when
// tuning: run length, squad curve, boss fight length, where casualties came
// from and what the run paid.
import { LEVELS } from '../src/levels';
import { generateLevel } from '../src/levels/generate';
import { simulateRun, type BotOptions } from './bot';
import type { World } from '../src/game/world';
import type { Level } from '../src/levels/types';
import { baseMods } from '../src/meta/profile';

interface Row { label: string; world: World; bossAt: number; squadAtBoss: number; squadAtMid: number; peak: number; pressed: number; bossNotes: string }

function play(level: Level, label: string, options: BotOptions): Row {
  let bossAt = 0, squadAtBoss = 0, squadAtMid = 0, peak = 0;
  const modes = new Set<string>();
  // "pressed": enemies that got within ~200px of the squad alive. A horde that
  // never presses is scenery; one that always presses is unfair.
  const pressed = new Set<object>();
  const world = simulateRun(level, { ...options, observe: w => {
    if (!bossAt && w.bossActive) { bossAt = w.time; squadAtBoss = w.cluster.count; }
    if (!squadAtMid && w.traveled >= level.length / 2) squadAtMid = w.cluster.count;
    if (w.mobs.length > peak) peak = w.mobs.length;
    if (w.boss && w.boss.state === 'fighting') {
      if (w.boss.pattern === 'architect') modes.add(['mortars', 'barrier', 'storm'][w.boss.mode]);
      if (w.fx.floaters.some(f => f.text === 'CAUGHT IN ITS OWN FIRE' && f.life > 0.97)) modes.add('baited');
      if (w.fx.floaters.some(f => f.text === 'RUPTURE' && f.life > 0.97)) modes.add('ruptured');
    }
    for (const m of w.mobs) if (m.alive && m.y > 610 && m.contact > 0) pressed.add(m);
  } });
  return { label, world, bossAt, squadAtBoss, squadAtMid, peak, pressed: pressed.size, bossNotes: [...modes].join('+') };
}

function report(row: Row): void {
  const w = row.world;
  const causes = Object.entries(w.casualtiesByCause).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([cause, n]) => `${cause} ${n}`).join(', ') || '—';
  const boss = row.bossAt ? `${(w.time - row.bossAt).toFixed(1)}s` : 'n/a';
  console.log(`  ${row.label.padEnd(22)} ${w.status.padEnd(4)} ${w.time.toFixed(0).padStart(3)}s  ★${w.stars}  squad ${String(row.squadAtMid).padStart(2)}→${String(row.squadAtBoss).padStart(3)}→${String(w.cluster.count).padStart(3)}  boss ${boss.padStart(6)}  lost ${String(w.damageTaken).padStart(3)}  kills ${String(w.kills).padStart(3)}  peak ${String(row.peak).padStart(3)}  pressed ${String(row.pressed).padStart(3)}  chain ${String(w.bestCombo).padStart(3)}  ◈${String(w.coinsEarned).padStart(3)}  [${causes}]${row.bossNotes ? '  boss: ' + row.bossNotes : ''}`);
}

/** Clear rate and average losses for a player who misses a share of the telegraphs. */
function sample(level: Level, label: string, options: BotOptions, runs = 24): void {
  let wins = 0, lost = 0, stars = 0, atBoss = 0;
  for (let seed = 1; seed <= runs; seed++) {
    const row = play(level, label, { ...options, missSeed: seed });
    if (row.world.status === 'won') { wins++; stars += row.world.stars; }
    lost += row.world.damageTaken; atBoss += row.squadAtBoss;
  }
  console.log(`  ${label.padEnd(22)} clears ${String(Math.round(wins / runs * 100)).padStart(3)}%  avg lost ${(lost / runs).toFixed(1).padStart(5)}  avg squad at boss ${(atBoss / runs).toFixed(0).padStart(3)}  avg ★ ${(wins ? stars / wins : 0).toFixed(1)}`);
}

const trained = (w: World): void => { w.runMods = { ...baseMods(), damageMult: 1.6, fireRateMult: 1.3, bonusStartTroops: 6 }; };
const only = process.argv[2] ? Number(process.argv[2]) : -1;
const levels = [...LEVELS, generateLevel(5), generateLevel(9)];
levels.forEach((level, index) => {
  if (only >= 0 && only !== index) return;
  console.log(`\n${index + 1}. ${level.name}  (${level.biome}, length ${level.length})`);
  report(play(level, 'standard / sharp', {}));
  report(play(level, 'standard / 0.3s lag', { lag: 0.3 }));
  report(play(level, 'standard / casual', { lag: 0.3, casual: true }));
  report(play(level, 'casual, trained', { lag: 0.3, casual: true, setup: w => { w.runMods = { ...baseMods(), damageMult: 1.6, fireRateMult: 1.3, bonusStartTroops: 6 }; } }));
  report(play(level, 'veteran / sharp', { difficulty: 'veteran' }));
  report(play(level, 'veteran / casual', { difficulty: 'veteran', lag: 0.3, casual: true }));
  report(play(level, 'idle', { active: false }));
  // Humans misread telegraphs; these rows are the closest thing to a playtest.
  sample(level, 'human-ish fresh', { lag: 0.3, casual: true, miss: 0.2 });
  sample(level, 'human-ish trained', { lag: 0.3, casual: true, miss: 0.2, setup: trained });
  sample(level, 'attentive fresh', { lag: 0.15, miss: 0.1 });
  sample(level, 'veteran human-ish', { lag: 0.3, casual: true, miss: 0.2, difficulty: 'veteran', setup: trained });
});
