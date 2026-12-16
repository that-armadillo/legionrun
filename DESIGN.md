# Legionrun (single-player fantasy roguelike, browser)

Single-player only. No PvP, co-op, monetization, ads or timers. See [RESEARCH.md](RESEARCH.md) for what Total Battle's ads and real game do.

## Pillars
1. **Skill beats stats.** Steering decides what you grow (gates), what you shoot (barrels) and what you dodge.
2. **Short and replayable.** A run is 15-25 minutes, playable in a browser tab.
3. **Honest game.** What the trailer shows is the game.

## Structure
- Roguelike runs: a 5-stage branching campaign map (`src/map.ts`) ending at a **Warlord** boss, with optional **Endless** mode after clearing the campaign. Node types: **March**, **Hold Bridge**, **Elite Clash** (stronger foes, extra perk draft), **War Camp** (reinforce, expand cap, or forge), and **Outpost** (tactical dilemma events).
- Meta-progression is unlocks only (`src/storage.ts`): reaching Battle 4 or winning a campaign unlocks commander **Valeria (Siege Engineer)** and extra perks (**Gate Breaker**, **War Chest**); winning a campaign unlocks **Hard Campaign** (+20% foes). No permanent stat boosts.
- Losing a battle ends the run. The army carries over between battles, losses included.

## The battle: one continuous run
No formation screen and no separate clash. Everything happens while you run.

- **Steer** left/right (arrows, A/D or drag) through three lanes in a pseudo-3D view.
- **Commanders & Perks** (`src/sim.ts`): pick a commander at run start (**Marcus** Phalanx Bulwark, **Lyra** Hawkeye Archer, **Darius** Chariot Outrider, or unlockable **Valeria** Siege Engineer), each with starting bonuses, a passive, and customized skills. Draft per-run perks after victories.
- **Gates** are at most one guarded `×2` gate per battle (on row 3 or 4), `+N` gates, or red `-N` gates. Some gates are guarded by a foe group standing in front of them (`z - 11`). **Chargeable gates** (marked `▲ SHOOT` with an overall progress bar up to `MAX`) tick upward when shot and can flip from red to positive.
- **Capacity (leadership):** the legion holds at most 120 soldiers in battle 1 (+60 each battle). Gates cannot grow it past that, so the army can't snowball to thousands.
- **Auto-fire:** the squad shoots at the nearest foe, barrel, or chargeable gate ahead in (or near) your lane (`FIRE_RANGE = 36`) so shots never pass through a closer barrel and enemies close into range. Steering aims.
- **Foes on the lane** include standard soldiers, fast **Raiders** (heavy crash), armoured **Shieldbearers** (high defense), and long-range **Skirmishers**. Kill them before they reach you or they crash into your ranks.
- **Spoils:** beating a foe group before the finale sends 40% of its size over to your side as recruits (at least 2, never past capacity).
- **Barrels** come in pairs in different lanes, each with an HP number and a plate saying what it gives: **Recruits** (+N soldiers), **Weapons & Troop Ranks** (Ancient Era: **Levy Slingers** Sling > **Militia Spearmen** Spears > **Legionaries** Pila > **Imperial Archers** Composite Bows > **Spartan Elite** Scorpion Bolts), **Armour** (less damage taken), **Capacity** (+cap), **Volley** (+fire rate, stacks past tier 4), or **Aegis** (temporary overshield hits).
- **Skills** (keys 1/2): Battle Cry (+damage, 5s) and Shield Wall (-damage taken, 5s), customized per commander, on cooldowns, with active buff pills below the squad HUD.
- **Field Guide** (`? Guide` / `H` key): explains Armour vs. Aegis, Ancient Era troop/weapon ranks, chargeable gates, skills, and enemy archetypes.
- **Finale & Bosses:** the run ends at an enemy army split into three groups, one per lane. You stop in front of them and fight live. Telegraphed **lane barrages** force you to keep steering out of danger; the Battle 5 **Warlord** fires wider two-lane barrages and summons Raider reinforcements.
- **Scouting:** the enemy army size is shown at the start.

## Battle modes
- **March** (odd battles): the squad advances through a static world, forest on both sides.
- **Hold the line** (even battles): the squad stands still on a stone bridge while gates, barrels and the finale army slide in down the lanes and foe groups charge faster than the scroll (`HOLD_SCROLL`, `HOLD_CHARGE` in `run.ts`). The ground is static, so you read the incoming wave and choose which lane to stand in. Inspired by Total Battle's ads. `generateLevel(battle, seed, mode)`; `?battle=N` in the URL jumps to a battle for testing. Hold battles are not yet balanced with `scripts/balance.ts`.

## After a win
Survivors carry over. Pick 1 of 3 rewards (capacity, soldiers, armour or the next weapon). The next battle has a bigger finale army.

## Tuning (see `scripts/balance.ts`)
Greedy gate-picking bots (fresh squad) win about 100% / 95% / 20% of march battles 1-3 (hold: 99% / 79% / 9%). Barrel-aware bots win 95% / 95% / 28% of march battles 1-3 (hold: 88% / 80% / 14%). Driving straight down the middle wins about 28% / 16% / 0% (hold: 18% / 9% / 0%). Squad damage has a 1.6x bonus (`SQUAD_DPS_BONUS`). In 5-battle carry-over campaign simulations with barrel-aware steering and post-battle upgrades, commanders clear 87%–100% of normal campaigns.

## Feedback and polish
Projectiles follow the current weapon (javelins, arcing arrows, bolts, rifle tracers), hit sparks and flashes, foe groups thinning as they take damage, KO bursts, units tumbling away when you lose them, screen shake and a red vignette on damage, confetti on gates, a crowd pop on growth, commander banners, scenery and bridge parapets, and synthesized WebAudio sound effects with weapon-specific shots and filtered noise (M mutes).

## Art and tech
- **Hybrid look: ink-and-paper tactical map with flat colour.** A cream paper road with a dashed lane lines and bold ink edges; flat colour fills with ink outlines and light hatching on units, gates, barrels and scenery; you play indigo, enemies are vermilion. The land beside the road is washed in a flat **biome** colour with contour-style banding, and scenery is drawn as map symbols. Biomes cycle per battle (`src/biome.ts`: Meadow, Dunes, Tundra, Gorge, Ember fields). Everything is generated in code (`src/art.ts`), no image files.
- TypeScript + Vite + canvas. Pure simulation & map logic (`src/sim.ts`, `src/run.ts`, `src/map.ts`) is tested with vitest; rendering/FX/UI/storage live in `src/render.ts`, `src/fx.ts`, `src/ui.ts`, `src/storage.ts`, and `src/main.ts`.
- Commands: `npm run dev`, `npm run typecheck`, `npm test`, `npm run build`.

## Eras (planned)
Ancient first. Later eras add new units, gear and a twist each (for example chariot-only gates).

## Open questions
- Should Endless mode introduce additional boss modifiers or ascensions beyond Hard Campaign?
- What unit-type perks (archers, chariots) could join the perk pool next?
