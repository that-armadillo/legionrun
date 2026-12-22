# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # vite dev server on :5173
npm run typecheck    # tsc --noEmit (covers src/ only)
npm test             # vitest run
npm run build        # typecheck + vite build
npx vitest run src/sim.test.ts -t "name"   # single test file / test name
```

`scripts/balance.ts` is a bot-balance harness (fresh-squad win rates, plus full campaign-map clear rates; run `fresh`, `campaign` and `hard` as separate arguments to do them in parallel). It is not wired to an npm script and sits outside the tsconfig `include`, so run it with a TS runner (e.g. `npx tsx scripts/balance.ts`; tsx is not a dependency).

## Architecture

Single-player browser roguelike runner/shooter: TypeScript + Vite + Canvas 2D, no runtime deps, no image assets. Read [DESIGN.md](DESIGN.md) for game rules and pillars (RESEARCH.md is background notes only).

The key split is a **pure, deterministic simulation** versus a **monolithic renderer/UI**:

- `src/sim.ts`: shared unit data (types `phalanx`/`archer`/`chariot`, stats, counter multiplier, squad helpers, skills, capacity). No rendering, no randomness.
- `src/run.ts`: the run simulation. Seeded level generation (`generateLevel(battle, seed)` using `mulberry32`), `startRun`, `advanceRun` (one step of the continuous run: steering, gates, foes, barrels, finale), `activateSkill`, plus bot drivers (`greedyLane`, `smartLane`) and `simulateRun` for headless runs. Keep it free of DOM and `Math.random` so tests and `scripts/balance.ts` stay reproducible.
- `src/warlords.ts`: data for the four boss Warlords (barrage pattern, summons, ward) and the seeded pick; `advanceRun` reads it.
- `src/sim.test.ts`: vitest tests for sim and run logic only.
- `src/main.ts` (~1300 lines): everything impure. Canvas pseudo-3D drawing (ground, scenery, crowds, foes), input (keys, pointer drag), particles/projectiles/floaters, DOM overlays (`#ui`, `#bottom` in `index.html`) for intro/result/reward screens, and the phase flow. It calls into `run.ts` each frame and derives visual effects from sim state (e.g. per-foe damage/flash maps). Render randomness (`Math.random`) lives here, not in the sim.
- `src/art.ts`: procedural textures and soldier sprites, drawn once into offscreen canvases (2x oversampled). `src/audio.ts`: synthesized SFX via WebAudio, started on first user gesture.

Game balance numbers (capacity per battle, counter bonus 1.75, tier step, DPS scale) are constants in `sim.ts`/`run.ts`; DESIGN.md quotes bot win rates from `scripts/balance.ts`, so re-run it and update the doc after tuning changes.

## Conventions

- tsconfig is strict with `noUnusedLocals` and `noUnusedParameters`, so unused imports/params fail the typecheck and build.
