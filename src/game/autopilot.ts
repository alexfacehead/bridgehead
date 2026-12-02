// Autopilot: where an attentive player would steer, and when they would fire
// Overdrive. It only reads what is visible on screen (telegraphs, positions).
// Used by the regression suites, the balance report and the hidden demo mode
// (?demo=1), never by normal play.
import type { World } from './world';
import { clusterRadius } from './formation';

/** Where a careful player would want the squad's centre right now. */
export function desiredLane(w: World, aim = true, dodge = true): number {
  const c = w.cluster, cy = c.y, cr = clusterRadius(c.count);
  const lo = w.roadLeft + cr, hi = w.roadRight - cr;
  let target = 270;

  // 1. something worth shooting: the nearest pack, with priority targets first
  // (`aim` false models a casual player who drifts between pickups instead)
  let best = -Infinity;
  if (aim) for (const m of w.mobs) {
    if (!m.alive || m.y < 40 || m.y > cy - 20) continue;
    let score = m.y; // closer = more urgent
    if (m.kind === 'totem') score += 500;
    else if (m.kind === 'volatile') score += 260;
    else if (m.kind === 'shooter') score += 200;
    else if (m.kind === 'charger' && m.state === 'advance') score += 300;
    else if (m.kind === 'splitter') score += 120;
    score -= Math.abs(m.x - c.centerX) * 0.5; // prefer what is already nearly lined up
    if (score > best) { best = score; target = m.x; }
  }
  // 2. set pieces that reward a position
  const wall = aim ? w.walls.find(candidate => candidate.alive && candidate.y < cy - 40 && candidate.y > 20) : undefined;
  if (wall) target = wall.gapX + Math.sign(wall.drift) * 14; // lead the drifting gap
  const relay = aim ? w.relays.find(candidate => candidate.life > 0.8 && candidate.cooldown < 0.9) : undefined;
  if (relay && w.mobs.some(m => m.alive && m.y > relay.y - relay.boxH && m.y < relay.y)) target = relay.x + Math.sign(relay.vx) * 8;
  if (w.miniBosses.length) target = w.miniBosses[0].x;
  if (w.boss && w.boss.state !== 'dead') {
    target = w.boss.x;
    const egg = w.mobs.filter(m => m.alive && m.kind === 'volatile' && m.bossBlast > 0 && m.y < cy - 120).sort((a, b) => b.y - a.y)[0];
    if (egg && Math.hypot(egg.x - w.boss.x, egg.y - w.boss.y) < 200) target = egg.x; // rupture eggs while they still hurt the boss
    if (w.boss.wall) target = w.boss.wall.nextX ?? w.boss.wall.gapX;
  }
  // 3. things to collect
  const barrel = w.barrels.find(b => b.alive && b.y > 100);
  const pickup = w.pickups.find(p => p.alive);
  const gate = w.gates.filter(g => !g.consumed && g.y > 80 && g.y < 825)
    .sort((a, b) => b.y - a.y || (a.subtype === 'charge' ? -1 : 1))[0];
  if (barrel) target = barrel.x;
  if (pickup) target = pickup.x;
  if (gate) target = gate.x;
  const signal = w.signals.find(s => !s.completed && s.y > 70 && s.y < 730);
  if (signal) target = signal.x;

  // 4. survive: telegraphed lanes override everything else
  // (`dodge` false models a moment of inattention: the warning goes unread)
  target = Math.max(lo, Math.min(hi, target));
  if (!dodge) return target;
  const threats = w.laneThreats;
  const safe = threats.filter(threat => threat.safe && threat.eta < 1.7).sort((a, b) => a.eta - b.eta);
  if (safe.length) {
    const soonest = safe[0].eta;
    const options = safe.filter(option => option.eta < soonest + 0.25);
    const eye = options.sort((a, b) => Math.abs(a.x - c.centerX) - Math.abs(b.x - c.centerX))[0];
    target = Math.max(eye.x - eye.half * 0.5, Math.min(eye.x + eye.half * 0.5, target));
    // waiting between two eyes for the forecast: hover at their midpoint
    if (w.storms.some(band => !band.crossed && band.eyes.length > 1 && (cy - band.y) / band.vy >= 1.2)) {
      const band = w.storms.find(b => !b.crossed && b.eyes.length > 1)!;
      target = (band.eyes[0].x + band.eyes[1].x) / 2;
    }
  }
  const danger = threats.filter(threat => !threat.safe && !(threat.tracking && threat.eta > 1.05));
  for (let pass = 0; pass < 3; pass++) for (const threat of danger) {
    const margin = threat.half + 16;
    if (Math.abs(target - threat.x) >= margin) continue;
    const left = threat.x - margin, right = threat.x + margin;
    const leftOk = left >= lo && !danger.some(other => other !== threat && Math.abs(left - other.x) < other.half + 12);
    const rightOk = right <= hi && !danger.some(other => other !== threat && Math.abs(right - other.x) < other.half + 12);
    if (leftOk && rightOk) target = Math.abs(c.centerX - left) < Math.abs(c.centerX - right) ? left : right;
    else if (leftOk) target = left;
    else if (rightOk) target = right;
    else target = threat.x < 270 ? hi : lo;
  }
  for (const shot of w.enemyShots) if (shot.y > 560 && Math.abs(shot.x - target) < shot.impactRadius + 44) {
    const side = shot.x < target ? 1 : -1;
    let dodge = shot.x + side * (shot.impactRadius + 60);
    if (dodge < lo || dodge > hi) dodge = shot.x - side * (shot.impactRadius + 60);
    target = dodge;
  }
  const obstacle = w.hazards.find(h => h.alive && h.y > 600 && Math.abs(h.x - target) < h.width / 2 + cr * 0.55 + 14);
  if (obstacle) target = obstacle.x < 270 ? Math.min(hi, obstacle.x + obstacle.width / 2 + cr * 0.55 + 30) : Math.max(lo, obstacle.x - obstacle.width / 2 - cr * 0.55 - 30);
  return Math.max(lo, Math.min(hi, target));
}

export function wantsOverdrive(w: World): boolean {
  if (w.energy < 100) return false;
  if (w.boss && w.boss.state === 'fighting') return true;
  if (w.miniBosses.length) return true;
  if (w.enemyShots.some(shot => shot.y > 500)) return true;
  // a real crowd is about to arrive
  let near = 0;
  for (const m of w.mobs) if (m.alive && m.y > 420) near++;
  return near >= 12;
}
