# Bridgehead — Squad Expedition

A portrait arcade horde shooter: five authored chapters, each built around its own rule and boss, plus a procedural frontier and a field base of side missions.

Run `npm install` once, then `npm run dev` and open the printed localhost URL. `npm run build` type-checks and creates the production bundle. `npm test` runs the regression suites. `npm run balance` prints a balance report (see below).

## Controls

| Action | Mouse / touch | Keyboard |
| --- | --- | --- |
| Steer | Move the mouse over the battlefield / drag a finger | A D or ← → |
| Choose / buy | Hover and click / tap a card | Arrows, then Enter |
| Overdrive | Click / tap the bottom-right button | Space or E |
| Pause / resume | Click pause / resume | P or Esc |
| Return from menus | Click Back | Esc |
| Toggle all sound | Title-screen sound button | M |
| Toggle soundtrack | Title-screen music button | N |
| Frame statistics | — | F |

The most recently used navigation device owns selection. Pointer clicks retain their original coordinates, and stationary mouse positions never override keyboard navigation. Touch drags start relative to the squad's current lane; pressing a mouse button preserves absolute mouse steering. Losing browser focus pauses combat.

## The core loop

Your squad fires straight up the road, so **where you stand is what you shoot**. Squad size is both health and firepower. Enemy packs close in on the squad instead of marching past, and a run alternates pressure and reward on the same ~85 second rhythm in every chapter: teach the rule, first horde and fork, command stop, rule plus a specialist, mini-boss, reward, peak horde, boss.

Hostile lanes (mortars, slams, rams, storm bands) test the **centre of the squad** — the ring under the formation — so a large squad can still dodge. At most two hostile telegraphs are ever live; a third waits its turn.

### Five chapters, five rules

| Chapter | Rule | Boss |
| --- | --- | --- |
| 1 Tidal Outpost (ocean) | Green volatiles chain. Pop one and its neighbours go with it; mines join in. | **Ironclaw** sheds explosive eggs. Rupture them beside it to tear health off the boss. |
| 2 Ember Pass (canyon) | Mortar stripes track you, lock, then hit the whole lane — enemies too. Bait them onto the pack, then step out. | **The Ravager** lunges and calls mortars; it can be caught in its own fire. |
| 3 Nightfall Relay (void) | Energy curtains absorb every shot except through a drifting gap. | **Null Sentinel** hides behind a barrier with a sliding port; in phase II the port hops between its shoulders after a tell. |
| 4 Stormfront (storm) | Lightning bands sweep down the road and burn everything outside the calm eye. | **Leviathan** throws bands with two eyes; one is forecast to close. |
| 5 The Rift (rift) | Hold position under a relay drone to charge and fire its broadside. | **The Architect** cycles mortars, barrier and storm: the final exam. |

Chapter bosses have an authored health pool, so every recruit you kept beyond par shortens the fight; a squad well below par gets partial relief.

### Enemies

Crawlers and skitterers are fodder. **Swarmlings** arrive as long snaking streams. **Volatiles** detonate a beat after dying and chain. **Brood mothers** burst into two young. **Brutes** shrug off 30% of bullet damage. **Bulwarks** carry a frontal barrier that soaks direct fire until broken (blasts go around it). **Rams** stop, paint their lane, then rush it. **Lancer drones** fire telegraphed aimed bolts. **Haste totems** speed up their neighbours until destroyed.

### Forks

Paired gates are either/or. Besides recruits, shoot-to-upgrade gates and the ×1.5 multiplier, forks now offer real trades: **Overdrive charge**, an **Aegis shield**, **Send Scouts** (dispatch troops now, receive more back nine seconds later — not casualties), a **Fire Mission** on everything in view, or a permanent **fire-rate boost**.

## Progression

Coins come from combat salvage: every kill pays a small bounty by enemy type (hordes pay little each, heavies more), plus chain milestones, mini-bosses, bosses, and capped mission completion bonuses. Three-star clears add a small coin bonus. Failed runs keep 40% of their salvage. Previously purchased coin boosts remain usable, but new boosts are retired and existing ones only double salvage.

Diamonds are deterministic: +1 for the first clear of each chapter, +1 for its first three-star clear, and +1 every three successful expeditions. Chapter claims are shared across difficulties. Progress toward the repeatable milestone is visible in the armory and results. No random drops or purchases are involved.

| Armory tier | Research price | Permanent tier perk |
| --- | --- | --- |
| Field | Free | Core training and starter weapon research |
| Vanguard | 4 diamonds | +1 second of Overdrive; advanced ranks and weapons |
| Apex | 7 diamonds | A shield at the start of every run; final ranks and weapons |

Five training branches improve damage, firing speed, starting squad, mobility, and Overdrive recharge. Rank bars show installed training, ranks available in your current tier, and ranks requiring research. Existing saves keep their currency, purchased training, weapons, cosmetics, and inventory; purchased ranks automatically qualify for the appropriate tier.

Enemy durability rises through a run as the squad grows and by about 20% per chapter; from Stormfront on, leaked fodder costs two troops and a misread telegraph costs up to 60% more. Stars: clear in under 95 seconds and lose no more than 12 troops. Narrowly dodging a projectile rewards score and Overdrive energy, with a short grace period preventing repeated rewards from one barrage.

## Field Base

Open **FIELD BASE** from the title screen. Existing saves migrate automatically. Clearing Tidal Outpost rescues Mara and opens expeditions; older saves with a completed first chapter receive that unlock too.

- **Barracks:** Balanced keeps the standard draft. Runner rewards moving fire and close calls but has a shorter Overdrive shield. Bastion rewards holding a lane and adds a Warden, with slower firing. Engineer adds a Technician and stronger charge-target fire, with less damage and fewer recruits. Each specialist is automatic and has a visible insignia.
- **Field builds:** Six complementary upgrades form Glacier Battery, Tracer Runner and Burning Siege. Their first upgrade works immediately; the next command stop offers the matching payoff. Chill exposes brittle targets, marks relay damage, and burning kills return energy. Secondary reactions have work budgets and never recursively generate other reactions.
- **Weapon aspects:** Starting-weapon mastery (600 kills, 3 wins, 8 close calls) unlocks freely swappable Needle, Scatter and Capacitor sidegrades. The Barracks shows mastery progress. The firing range uses no supplies and grants no rewards.
- **Contracts:** Pin Hunter, Close Call or Safe Return before a full battle. Hunter needs 160–280 kills in one successful battle, Close Call needs 2–5 near misses, and Safe Return needs zero casualties. Rewards are 24–44 coins, once per assignment. Completed contracts require an explicit new selection.
- **Operations:** Lifeline rescues surveyor Ivo and charts the Recon expedition route, Convoy Cover rescues medic Oren, Break the Line requires three destroyed barricades, and Silent Survey rescues signal engineer Sable. They use authored warnings and recovery windows. Missions fail if their objective is missed, even if the squad survives. While a convoy is being escorted, enemy packs hold their lanes and go for the convoy.
- **Expeditions:** Choose Supply, Siege or Recon at each of three landmarks. Each route folds swarm streams and one campaign idea (volatile packs, brood mothers) into its mission. Cleared routes carry temporary recruit, damage or recharge perks. Bank the reserve between missions or push onward. Losing recovers half the reserve; ordinary battle payouts and purchased progress are safe. Route choice and progress persist between browser visits.
- **Reforge:** Clear the campaign and complete a fresh expedition to earn Renown. Reforge resets expedition territory and temporary perks while keeping coins, diamonds, research, training, weapons, crew, records, discoveries and chapter access. Choose one freely switchable expedition legacy. Renown remixes expedition pressure and unlocks Council Siege, a commander trial with three officers and a final boss.
- **Discoveries:** Follow the optional lighthouse, canyon relay and void beacon chain. The Observatory records clues and offers three hint strengths. The hidden Echo Sentinel route awards the Aurora Guard cosmetic. Repaired stations appear at the base and remain through Reforge.
- **Activities:** Signal Relay, Salvage Wake and Convoy Cover use the same steering, auto-fire and Overdrive controls. Each first successful discovery pays 12 coins; repeats are free practice with saved best scores. The relay opens after the canyon signal.
- **Records:** The Observatory keeps the last 24 builds and all discovered field notes. Settings exports/imports validated local save backups and shares checksummed mission codes. Shared-code missions are practice and cannot grant rewards or discoveries.

### Rewards and challenge

Optional Threat 1–3 increases enemy health and pressure with a fixed 7/14/21-coin full-battle bonus. Purchased damage and fire-rate upgrades never inflate a boss's health.

Short authored operations pay one stable first-clear diamond each. Repeat operation salvage is capped at eight coins; short operations and activities never advance the three-full-battle diamond milestone. Expedition routes have no first-clear/mastery diamond claims tied to seeds or depth. Full expedition battles still count toward the ordinary three-win milestone. No additional spending currency was added.

## Presentation

Everything is drawn on one Canvas 2D context.

- **Sprites are baked once.** Painted enemy art, the procedural marine, bullets, glows and floating text are pre-rendered into small canvases at the display's real resolution (and re-baked when it changes). Enemy variants are hue-shifted copies of the three painted bodies. Sprites a level needs are warmed up while its title card is showing.
- **Each biome has its own backdrop:** animated caustic water, magma cracks, nebula and starfield, a rain-lashed storm sea and a magenta rift, with matching bridge decks, rails and weather.
- **Combat feedback:** additive bullets and muzzle flashes, explosions with smoke and scorch marks, death flares, coin motes, damage numbers on heavy targets (one per beat, not per bullet), a chain meter, hit-stop on major kills, slow motion and a flash when a boss falls, a chapter title card and a boss warning.
- **Audio** is synthesised with Web Audio: a sixteen-step sequenced soundtrack in a different key and tempo per biome whose layers follow the fight, kill pops that climb a scale as the chain grows, and distinct cues for every new mechanic. A limiter and a short echo are used when the browser provides them. Pauses stop every soundtrack voice.
- **Settings** include reduced effects, independent music/sound controls, browser full screen and save backups.

Images are credited in `public/assets/art/provenance.json`.

## Performance

- The canvas is letterboxed to the 9:16 playfield, so no pixels are spent on side bars.
- The simulation step follows the display refresh (60–240 Hz) and frames are only redrawn when a step ran.
- A resolution governor lowers the backing-store scale a notch if update + render regularly eat most of a frame and restores it when there is headroom. It ignores hidden or throttled tabs.
- Hot paths allocate nothing per frame: bullets and particles are pooled, the bullet sweep uses scratch buffers with a cheap bounding reject, lists are compacted in place, and squad draw order is cached per squad size.
- Effects are cosmetic only: they have their own random stream and never feed back into the simulation, so trimming them cannot change a seeded mission.

Press **F** in game for a frame-time readout. Measured in Chromium with 160 enemies, ~350 bullets, ~650 particles and a 120-troop squad on screen: about 0.2 ms simulation and 1.5 ms of draw calls per frame.

## Tools

- `npm test` runs six suites: gameplay, combat, set pieces, progression, discovery and application integration. They cover campaign simulations on both difficulties at 30/60/120 Hz steps, every chapter rule and boss signature, the two-telegraph cap, fork gates, doctrine tradeoffs, bounded elemental interactions, objective failures, reward duplication/farming, Reforge retention, save/code roundtrips, real input events, audio scheduling and portrait menu bounds.
- `npm run balance` plays every chapter with a scripted player at several skill levels (sharp, laggy, casual, trained, idle) and prints run length, squad curve, boss fight length, casualties by cause, horde pressure, which boss phases appeared and payout. It also samples 24 runs of a “human-ish” player who misreads a fifth of the telegraphs, reporting clear rate and average losses. `npm run balance -- 2` limits it to one chapter (zero-based).
- `?demo=1` lets the same autopilot play in the browser; `&chapter=3` starts in that chapter. Useful for watching a build without playing it.

- `npm run deploy` builds the game and publishes `dist/` to the `gh-pages` branch, which GitHub Pages serves at https://alexfacehead.github.io/bridgehead/.

Tests and bots do not replace visual inspection or human balance playtesting.
