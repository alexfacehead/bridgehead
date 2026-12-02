// A true 9:16 playfield: all logic uses these units and the display letterboxes.
export const VIRTUAL = { width: 540, height: 960 } as const;

// The width level data is authored against; World scales x/spread/road to VIRTUAL.width.
export const LAYOUT_WIDTH = 540;

// Every balance knob lives here so beta tuning is a single-file affair.
export const CONFIG = {
  player: {
    y: 812, // cluster center Y (locked near the bottom)
    moveSpeed: 720, // px/s lateral speed (keyboard) — constant, no drift
    troopSpacing: 13, // phyllotaxis packing distance (tighter cluster footprint)
    troopRadius: 6.5,
    globalTroopCap: 160,
  },
  firing: {
    maxShooters: 16, // bounded emitters; damage scales past this
    bulletRadius: 4,
  },
  gate: {
    defaultCap: 20,
    height: 26, // y-thickness of the finish-line band
    // Gate health scales with your current firepower so it always takes a
    // visible ~N seconds to crack (no instant-pop once your army is big).
    defenseSeconds: 0.35,
  },
  boss: {
    entrySpeed: 90, // fast descent on entrance
    advanceSpeed: 16, // slow creep during the fight (time pressure)
    healthBarInset: 24,
  },
  scroll: {
    spawnTopY: -34, // entities appear just above the screen
  },
} as const;
