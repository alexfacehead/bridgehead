export type DoctrineId = 'balanced' | 'runner' | 'bastion' | 'engineer';
export interface DoctrineDef { id: DoctrineId; name: string; desc: string; tradeoff: string; color: string; }
export const DOCTRINES: DoctrineDef[] = [
  { id: 'balanced', name: 'BALANCED', desc: 'Classic squad training and full Overdrive protection.', tradeoff: 'No specialist or movement bonus.', color: '#9ec5ff' },
  { id: 'runner', name: 'RUNNER', desc: 'Moving fire +20%; close calls grant +7 energy. Spotter marks targets.', tradeoff: 'Overdrive protects only its first 1.5 seconds.', color: '#f7bbff' },
  { id: 'bastion', name: 'BASTION', desc: 'Hold a lane for +18% damage. Warden restores a shield every 14 seconds.', tradeoff: 'Fire rate −8%; a steadier, longer Overdrive.', color: '#a5e6ff' },
  { id: 'engineer', name: 'ENGINEER', desc: 'Charge targets take +30% damage. Technician improves recharge.', tradeoff: 'Damage −5%; recruitment gates yield 15% fewer troops.', color: '#ffd18b' },
];

export type BuildFamily = 'glacier' | 'tracer' | 'siege';
export interface FieldUpgrade {
  id: string; name: string; desc: string; detail: string; color: string; icon: string;
  family?: BuildFamily; role?: 'catalyst' | 'payoff'; partner?: string;
}
export const FIELD_SYNERGIES = [
  { id: 'glacier-battery', name: 'Glacier Battery', family: 'glacier' as const, upgrades: ['brittle', 'shatter'], desc: 'Brittle hits shatter nearby enemies; Overdrive primes a shatter.' },
  { id: 'tracer-runner', name: 'Tracer Runner', family: 'tracer' as const, upgrades: ['tracer', 'echo'], desc: 'Marked targets relay damage; Overdrive marks every enemy in view.' },
  { id: 'burning-siege', name: 'Burning Siege', family: 'siege' as const, upgrades: ['incendiary', 'harvest'], desc: 'Burning kills recharge Overdrive; Overdrive ignites enemies in view.' },
];
export const FIELD_UPGRADES: FieldUpgrade[] = [
  { id: 'damage', name: 'HARDENED ROUNDS', desc: '+25% bullet damage', detail: 'Punch through the heavy waves.', color: '#ffc66b', icon: 'damage' },
  { id: 'rate', name: 'RAPID FEED', desc: '+20% firing speed', detail: 'A denser stream of fire.', color: '#6adfff', icon: 'rate' },
  { id: 'pierce', name: 'PHASE AMMO', desc: 'Shots pierce one extra enemy', detail: 'Clear enemies stacked behind each other.', color: '#ccacff', icon: 'pierce' },
  { id: 'recruits', name: 'REINFORCEMENTS', desc: '+10 troops immediately', detail: 'Restore your squad and add firepower.', color: '#6ff1b6', icon: 'squad' },
  { id: 'overdrive', name: 'POWER CELL', desc: 'Overdrive lasts 2 seconds longer', detail: 'A longer shield and firepower window.', color: '#72e6ff', icon: 'power' },
  { id: 'charge', name: 'FAST RECHARGE', desc: 'Overdrive charges 35% faster', detail: 'Use your ability more often.', color: '#9beb97', icon: 'power' },
  { id: 'shield', name: 'AEGIS PLATING', desc: 'Block the next hit completely', detail: 'A safety net for the next encounter.', color: '#8abbff', icon: 'shield' },
  { id: 'slow', name: 'CRYO ROUNDS', desc: 'All shots slow enemies', detail: 'Create more time to break through.', color: '#a5edff', icon: 'slow' },
  { id: 'brittle', name: 'BRITTLE SHELLS', desc: 'Chill hits expose armor', detail: 'All shots chill. Three hits make the next hit deal +35%. Pair with Shatter Pulse.', color: '#a5edff', icon: 'slow', family: 'glacier', role: 'catalyst', partner: 'shatter' },
  { id: 'shatter', name: 'SHATTER PULSE', desc: 'Brittle hits burst into shards', detail: 'Adds light chill. Exposed armor shatters into nearby enemies. Pair with Brittle Shells.', color: '#d9f8ff', icon: 'damage', family: 'glacier', role: 'payoff', partner: 'brittle' },
  { id: 'tracer', name: 'TRACER ROUNDS', desc: 'Every 8th hit marks a target', detail: 'Marked targets take +12% direct damage for 3 seconds. Pair with Echo Route.', color: '#ffafe8', icon: 'rate', family: 'tracer', role: 'catalyst', partner: 'echo' },
  { id: 'echo', name: 'ECHO ROUTE', desc: 'Marked hits jump to a neighbor', detail: 'Marks every 12th hit by itself. Relays 45% damage; 25% against a lone target. Pair with Tracer Rounds.', color: '#d1b1ff', icon: 'pierce', family: 'tracer', role: 'payoff', partner: 'tracer' },
  { id: 'incendiary', name: 'INCENDIARY PAYLOAD', desc: 'Direct hits ignite enemies', detail: 'Burn for 25% hit damage per second. Strongest burn wins; burns never stack. Pair with Heat Harvest.', color: '#ffad70', icon: 'damage', family: 'siege', role: 'catalyst', partner: 'harvest' },
  { id: 'harvest', name: 'HEAT HARVEST', desc: 'Burning kills return energy', detail: 'Adds a light burn. Earn +3 energy per burning kill, at most four times per second. Pair with Incendiary Payload.', color: '#ffdf88', icon: 'power', family: 'siege', role: 'payoff', partner: 'incendiary' },
];
