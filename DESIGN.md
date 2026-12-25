# Legionrun (single-player fantasy roguelike, browser)

Single-player only. No PvP, co-op, monetization, ads or timers. See [RESEARCH.md](RESEARCH.md) for what Total Battle's ads and real game do.

## Pillars
1. **Skill beats stats.** Steering decides what you grow (gates), what you shoot (barrels) and what you dodge.
2. **Short and replayable.** A run is 15-25 minutes, playable in a browser tab.
3. **Honest game.** What the trailer shows is the game.

## Structure
- Roguelike runs: a 5-stage branching campaign map (`src/map.ts`) ending at a **Warlord** boss, with optional **Endless** mode after clearing the campaign (a different Warlord every 5th battle). The map draws the roads between nodes and shows each battle's scouted army size. Node types: **March**, **Hold Bridge**, **Elite Clash** (stronger foes, extra perk draft), **War Camp** (reinforce, expand cap, or forge), and **Outpost** (tactical dilemma events).
- Meta-progression is unlocks only (`src/storage.ts`): reaching Battle 4 or winning a campaign unlocks commander **Valeria (Siege Engineer)** and extra perks (**Gate Breaker**, **War Chest**); winning a campaign unlocks **Hard Campaign** (+20% foes). No permanent stat boosts.
- Losing a battle ends the run. The army carries over between battles, losses included.

## The battle: one continuous run
No formation screen and no separate clash. Everything happens while you run.

- **Steer** left/right (arrows, A/D or drag) through three lanes in a pseudo-3D view.
- **Commanders & Perks** (`src/sim.ts`): pick a commander at run start (**Marcus** Phalanx Bulwark, **Lyra** Hawkeye Archer, **Darius** Chariot Outrider, or unlockable **Valeria** Siege Engineer), each with starting bonuses, a passive, and customized skills. Draft per-run perks after victories.
- **Gates** are at most one guarded multiplier gate per battle (on row 3 or 4; `×2` in battle 1, `×1.5` after), `+N` gates, or red `-N` gates. Some gates are guarded by a foe group standing in front of them (`z - 11`). **Chargeable gates** (a board above the gate reads `▲ SHOOT → +N`, then `MAX`) tick upward when shot and can flip from red to positive. A full charge is always worth 1.5 times the best `+` gate in the row (`CHARGE_PRIZE`), and `chargeCost` grows with the battle so a typical legion needs a bit over half of the approach to fill one.
- **Capacity (leadership):** the legion holds at most 120 soldiers in battle 1 (+100 each battle). Gates cannot grow it past that, so the army can't snowball to thousands.
- **Auto-fire:** the squad shoots at the nearest foe, barrel, or chargeable gate ahead in (or near) your lane (`squadRange`: 22 to 32 by troop rank, drawn as a dotted line across the road) so shots never pass through a closer barrel and enemies close into range. Steering aims.
- **Foes on the lane** stand their ground until you are close (`FOE_WAKE`, `HOLD_WAKE`), so fights are spread over the whole road. They include standard soldiers, fast **Raiders** (heavy crash), armoured **Shieldbearers** (high defense), and long-range **Skirmishers** (they outrange everything below Imperial Archers). Kill them before they reach you or they crash into your ranks.
- **Spoils:** beating a foe group before the finale sends 25% of its size over to your side as recruits (at least 2, never past capacity).
- **Barrels** come in pairs in different lanes, each with an HP number and a plate saying what it gives: **Recruits** (+N soldiers), **Weapons & Troop Ranks** (Ancient Era: **Levy Slingers** Sling > **Militia Spearmen** Spears > **Legionaries** Pila > **Imperial Archers** Composite Bows > **Spartan Elite** Scorpion Bolts), **Armour** (less damage taken), **Capacity** (+cap), **Volley** (+fire rate, stacks past tier 4; a weapon barrel turns into +15% Volley once you carry the best weapon), or **Aegis** (temporary overshield hits).
- **Troop ranks** each add a trait and keep the ones below: Spearmen **Brace** (half crash damage), Legionaries **Pierce** (50% damage to the next group in the lane), Imperial Archers **Arrow Rain** (25% to the nearest group in every other lane), Spartan Elite **Elite** (ignores armour, -20% damage taken). Weapon barrels only appear in odd battles, so a new rank is an event.
- **Armour** cuts 11% off all damage per tier.
- **Skills** (keys 1/2): Battle Cry (+damage, 5s) and Shield Wall (-damage taken, 5s), customized per commander, on cooldowns, with active buff pills below the squad HUD.
- **Field Guide** (`? Guide` / `H` key): explains Armour vs. Aegis, Ancient Era troop/weapon ranks, chargeable gates, skills, and enemy archetypes.
- **Finale & Bosses:** the run ends at an enemy army split into three groups, one per lane. You stop in front of them and fight live. Telegraphed **lane barrages** force you to keep steering out of danger; boss battles are led by one of four **Warlords** (below).
- **Warlords** (`src/warlords.ts`): the run seed picks who waits at Battle 5, and Endless rotates through the rest. The map, intro and guide say who it is and what they do. Each has their own helm, colour and banner.
  - **Brannok the Raider King:** two-lane barrages and three waves of Raiders.
  - **Orsa the Ironwall:** their group takes 40% less damage until both flanks fall. Two-lane barrages and one wave of Shieldbearers.
  - **Sethra the Stormbow:** fast, lighter volleys aimed at the lane you stand in, and one wave of Skirmishers.
  - **Kragg the Siegebreaker:** double two-lane barrages; the safe lane moves for the second. No reinforcements.
- **Scouting:** the enemy army size is shown at the start.

## Battle modes
- **March** (odd battles): the squad advances through a static world, forest on both sides.
- **Hold the line** (even battles): the squad stands still on a stone bridge while gates, barrels and the finale army slide in down the lanes and foe groups charge faster than the scroll (`HOLD_SCROLL`, `HOLD_CHARGE` in `run.ts`). Four announced **waves** of two groups each leave one lane open; the last one fills the wait before the finale army. The ground is static, so you read the incoming wave and choose which lane to stand in. Inspired by Total Battle's ads. `generateLevel(battle, seed, mode)`; `?battle=N` in the URL jumps to a battle for testing and never touches the save or unlocks. `?seed=N` starts that seed, or resumes it if it is the saved run.

## After a win
Survivors carry over. Pick 1 of 3 rewards (capacity, soldiers, armour or the next weapon). The next battle has a bigger finale army.

## Tuning (see `scripts/balance.ts`)
Targets: foes should live long enough to shoot back, the legion should fill up late in a battle, and every upgrade should be felt.

A fresh squad wins battle 1 (greedy 100% / 95% march / hold, barrel-aware 96% / 94%, straight down the middle 25% / 16%) and almost never a later one: the army carries over. `scripts/balance.ts campaign` and `hard` walk the real map with random routes, camps, events and rewards. Clear rates (Marcus / Lyra / Darius / Valeria):

| Bot | Normal | Hard |
| --- | --- | --- |
| Barrel-aware | 73 / 75 / 79 / 74% | 48 / 54 / 45 / 51% |
| Greedy | 46 / 44 / 44 / 49% | 26 / 28 / 21 / 26% |

The harness also sends the same army against every Warlord. Barrel-aware bots beat them within about 10 points of each other; Brannok is the easiest and Orsa usually the hardest.

Battle 3 is the first real test (`BATTLE_3_EXTRA`): barrel-aware bots win it 87-92% on Normal and 53-66% on Hard. Finales last about 6-21 seconds. In Endless the finale army also multiplies by `ENDLESS_GROWTH` each battle.

## Feedback and polish
Projectiles follow the current weapon (javelins, arcing arrows, bolts, rifle tracers), hit sparks and flashes, foe groups thinning as they take damage, KO bursts, units tumbling away when you lose them, screen shake and a red vignette on damage, confetti on gates, a crowd pop on growth, commander banners, scenery and bridge parapets, and synthesized WebAudio sound effects with weapon-specific shots and filtered noise (M mutes).

## Art and tech
- **Hybrid look: ink-and-paper tactical map with flat colour.** A cream paper road with a dashed lane lines and bold ink edges; flat colour fills with ink outlines and light hatching on units, gates, barrels and scenery; you play indigo, enemies are vermilion. The land beside the road is washed in a flat **biome** colour with contour-style banding, and scenery is drawn as map symbols. Biomes cycle per battle (`src/biome.ts`: Meadow, Dunes, Tundra, Gorge, Ember fields). Everything is generated in code (`src/art.ts`), no image files.
- TypeScript + Vite + canvas. Pure simulation & map logic (`src/sim.ts`, `src/run.ts`, `src/map.ts`) is tested with vitest; rendering/FX/UI/storage live in `src/render.ts`, `src/fx.ts`, `src/ui.ts`, `src/storage.ts`, and `src/main.ts`.
- Commands: `npm run dev`, `npm run typecheck`, `npm test`, `npm run build`.

## Eras (planned)
Ancient first. Later eras add new units, gear and a twist each (for example chariot-only gates).

## Open questions
- Should Endless Warlords get harder versions of their tricks, or should there be ascensions beyond Hard Campaign?
- What unit-type perks (archers, chariots) could join the perk pool next?
