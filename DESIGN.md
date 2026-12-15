# Legionrun (single-player fantasy roguelike, browser)

Single-player only. No PvP, co-op, monetization, ads or timers. See [RESEARCH.md](RESEARCH.md) for what Total Battle's ads and real game do.

## Pillars
1. **Skill beats stats.** Steering decides what you grow (gates), what you shoot (barrels) and what you dodge.
2. **Short and replayable.** A run is 15-25 minutes, playable in a browser tab.
3. **Honest game.** What the trailer shows is the game.

## Structure
- Roguelike runs: a chain of battles (a branching node map is planned, not built yet).
- Meta-progression is unlocks only. No permanent stat boosts.
- Losing a battle ends the run. The army carries over between battles, losses included.

## The battle: one continuous run
No formation screen and no separate clash. Everything happens while you run.

- **Steer** left/right (arrows, A/D or drag) through three lanes in a pseudo-3D view.
- **One kind of soldier** for now. Unit types, heroes and per-run perks are planned for later (see Open questions).
- **Gates** are x2, x3 or +N, or a red gate that subtracts. Some gates are guarded by a foe group standing in front of them.
- **Capacity (leadership):** the legion holds at most 120 soldiers in battle 1 (+40 each battle). Gates cannot grow it past that, so the army can't snowball to thousands.
- **Auto-fire:** the squad shoots at the nearest foe ahead in (or near) your lane. Steering aims.
- **Foes on the lane** are small groups with HP. They walk toward you and shoot when close. Kill them before they reach you. A foe that arrives alive crashes into your ranks and kills units.
- **Spoils:** beating a foe group before the finale sends 40% of its size over to your side as recruits (at least 2, never past capacity). Auto-fire prefers a foe group already close enough to hurt you over a barrel or anything farther away, so barrels in front of a foe don't soak up your shots.
- **Barrels** come in pairs in different lanes, each with an HP number and a plate saying what it gives. **Recruits** (+N soldiers) are cheap to crack; **weapons** (Spears > Javelins > Longbows > Crossbows > Rifles, each a damage multiplier that also changes the shots) and **armour** (less damage taken) have far more HP. You only have time to shoot one, so lane choice is a trade-off between a quick reinforcement and a slower upgrade.
- **Skills** (keys 1/2): Battle Cry (+40% damage, 5s) and Shield Wall (-40% damage taken, 5s), on cooldowns.
- **Finale:** the run ends at an enemy army split into three groups, one per lane. You stop in front of them and fight live. They shoot back, more of them the more lanes you overlap, so you can also dodge toward an edge. Kill all three groups to win.
- **Scouting:** the enemy army size is shown at the start.

## Battle modes
- **March** (odd battles): the squad advances through a static world, forest on both sides.
- **Hold the line** (even battles): the squad stands still on a stone bridge while gates, barrels and the finale army slide in down the lanes and foe groups charge faster than the scroll (`HOLD_SCROLL`, `HOLD_CHARGE` in `run.ts`). The ground is static, so you read the incoming wave and choose which lane to stand in. Inspired by Total Battle's ads. `generateLevel(battle, seed, mode)`; `?battle=N` in the URL jumps to a battle for testing. Hold battles are not yet balanced with `scripts/balance.ts`.

## After a win
Survivors carry over. Pick 1 of 3 rewards (capacity, soldiers, armour or the next weapon). The next battle has a bigger finale army.

## Tuning (see `scripts/balance.ts`)
Greedy gate-picking bots win about 81% / 86% / 48% of march battles 1-3 (hold: 81% / 85% / 39%). Driving straight down the middle wins about 70% / 64% / 40% (hold: 59% / 55% / 18%). Squad damage has a 1.6x bonus (`SQUAD_DPS_BONUS`). The bots never choose between barrel pairs on purpose, so the weapon/armour trade-off is not measured. Bots don't aim, steer to dodge foes or time skills well, so a skilled player should beat these numbers; check by playtesting.

## Feedback and polish
Projectiles follow the current weapon (javelins, arcing arrows, bolts, rifle tracers), hit sparks and flashes, foe groups thinning as they take damage, KO bursts, units tumbling away when you lose them, screen shake and a red vignette on damage, confetti on gates, a crowd pop on growth, scenery and walls, synthesized sound effects (M mutes).

## Art and tech
- **Hybrid look: ink-and-paper tactical map with flat colour.** A cream paper road with a dashed lane lines and bold ink edges; flat colour fills with ink outlines and light hatching on units, gates, barrels and scenery; you play indigo, enemies are vermilion. The land beside the road is washed in a flat **biome** colour with contour-style banding, and scenery is drawn as map symbols. Biomes cycle per battle (`src/biome.ts`: Meadow, Dunes, Tundra, Gorge, Ember fields) and change the wash, scenery and gate colour while the paper and ink stay fixed, so the game keeps a recognisable identity but varies. Everything is generated in code (`src/art.ts`), no image files. Origin: deliberately not a copy of Total Battle's ads.
- TypeScript + Vite + canvas. The simulation (`src/run.ts`, `src/sim.ts`) is pure and tested with vitest.
- Commands: `npm run dev`, `npm run typecheck`, `npm test`, `npm run build`.

## Eras (planned)
Ancient first. Later eras add new units, gear and a twist each (for example chariot-only gates).

## Open questions
- Branching node map: what node types come first (elite, camp with healing, event, boss)?
- Is the finale too slow to read? Consider fewer, bigger groups or a short intro pan.
- Do hero skills need more variety, or a per-run hero choice?
- Heroes and per-run perks: pick a hero or perk at the start of a run and another after each node. Unit types (phalanx, archers, chariots) could return as perks or hero-specific troops; the sprites still exist in `art.ts`.
- More barrel prizes: fire rate, area damage, shields, healing. Rifles are the top weapon for now.
