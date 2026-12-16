import { describe, expect, it } from 'vitest';
import { type Squad, WEAPONS, cloneSquad, createHeroSquad, newSquad } from './sim';
import {
  type Gate,
  type Level,
  type RunState,
  FINALE_GAP,
  LANES,
  RUN_SPEED,
  activateSkill,
  advanceRun,
  applyGate,
  foeCount,
  foeDps,
  generateLevel,
  greedyLane,
  makeBarrel,
  makeFoe,
  rewardLabel,
  runProgress,
  simulateRun,
  squadDps,
  startRun,
} from './run';

function squad(count: number): Squad {
  return { count, atkTier: 0, defTier: 0, cap: 1000 };
}

/** An empty level with the given foes, for focused tests. */
function arena(foes: ReturnType<typeof makeFoe>[], length = 200): Level {
  return { battle: 1, mode: 'march', length, gates: [], foes, finale: [], enemy: { count: 0, tier: 0 } };
}

function runFor(s: RunState, seconds: number, x = 0) {
  for (let t = 0; t < seconds; t += 1 / 30) advanceRun(s, 1 / 30, x);
}

describe('weapons and armour', () => {
  it('better weapons raise squad damage', () => {
    const foe = makeFoe(50, 1, 10);
    const a = startRun(arena([]), squad(20));
    const b = startRun(arena([]), { ...squad(20), atkTier: 2 });
    expect(squadDps(b, foe)).toBeGreaterThan(squadDps(a, foe) * 1.4);
  });

  it('armour reduces incoming damage', () => {
    const foe = makeFoe(10, 1, 10);
    const a = startRun(arena([]), squad(20));
    const b = startRun(arena([]), { ...squad(20), defTier: 2 });
    expect(foeDps(b, foe)).toBeLessThan(foeDps(a, foe));
  });

  it('weapon multipliers grow with the tier', () => {
    for (let i = 1; i < WEAPONS.length; i++) expect(WEAPONS[i].mul).toBeGreaterThan(WEAPONS[i - 1].mul);
  });
});

describe('live combat', () => {
  it('fires at a foe in the squad lane while running', () => {
    const foe = makeFoe(80, 1, 6);
    const s = startRun(arena([foe]), squad(30));
    runFor(s, 3, 0);
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });

  it('does not hit a foe in another lane', () => {
    const foe = makeFoe(80, 0, 6);
    const s = startRun(arena([foe]), squad(30));
    runFor(s, 3, 0);
    expect(foe.hp).toBe(foe.maxHp);
  });

  it('steering into the foe lane makes the squad shoot it', () => {
    const foe = makeFoe(120, 2, 6);
    const s = startRun(arena([foe]), squad(30));
    runFor(s, 10, LANES[2]);
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });

  it('a foe that survives crashes into the squad and costs units', () => {
    const foe = makeFoe(30, 1, 40);
    const s = startRun(arena([foe]), squad(30));
    runFor(s, 4, 0);
    expect(foe.alive).toBe(false);
    expect(s.squad.count).toBeLessThan(30);
  });

  it('a foe you can dodge does not cost units when you are in another lane', () => {
    const foe = makeFoe(30, 0, 40);
    const s = startRun(arena([foe]), squad(30));
    runFor(s, 4, LANES[2]);
    expect(s.squad.count).toBe(30);
  });

  it('shield wall reduces incoming damage', () => {
    const run = (wall: boolean) => {
      const foe = makeFoe(60, 1, 300);
      const s = startRun(arena([foe]), squad(90));
      if (wall) activateSkill(s, 'wall');
      runFor(s, 5, 0);
      return s.lost;
    };
    expect(run(true)).toBeLessThan(run(false));
  });

  it('battle cry increases damage and respects cooldown', () => {
    const s = startRun(arena([]), squad(30));
    const foe = makeFoe(50, 1, 10);
    const base = squadDps(s, foe);
    expect(activateSkill(s, 'cry')).toBe(true);
    expect(activateSkill(s, 'cry')).toBe(false);
    expect(squadDps(s, foe)).toBeGreaterThan(base);
  });

  it('losing every unit ends the run in defeat', () => {
    const foe = makeFoe(40, 1, 2000);
    const s = startRun(arena([foe]), squad(6));
    runFor(s, 10, 0);
    expect(s.finished).toBe(true);
    expect(s.won).toBe(false);
    expect(s.phase).toBe('lost');
  });

  it('kills reduce the foe count shown', () => {
    const foe = makeFoe(80, 1, 10);
    expect(foeCount(foe)).toBe(10);
    foe.hp = foe.maxHp / 2;
    expect(foeCount(foe)).toBe(5);
  });
});

describe('barrels', () => {
  it('a weapon barrel upgrades the weapon', () => {
    const barrel = makeBarrel(70, 1, 5, 'atk');
    const s = startRun(arena([barrel]), squad(60));
    runFor(s, 5, 0);
    expect(barrel.alive).toBe(false);
    expect(s.squad.atkTier).toBe(1);
  });

  it('armour and recruit barrels work too', () => {
    const a = makeBarrel(60, 1, 3, 'def');
    const b = makeBarrel(66, 1, 3, 'recruit', 10);
    const s = startRun(arena([a, b]), squad(60));
    runFor(s, 5, 0);
    expect(s.squad.defTier).toBe(1);
    expect(s.squad.count).toBe(70);
  });

  it('the weapon tier is capped at the best weapon', () => {
    const barrel = makeBarrel(60, 1, 3, 'atk');
    const s = startRun(arena([barrel]), { ...squad(60), atkTier: WEAPONS.length - 1 });
    runFor(s, 4, 0);
    expect(s.squad.atkTier).toBe(WEAPONS.length - 1);
  });

  it('barrels never hurt the squad and never move', () => {
    const barrel = makeBarrel(60, 1, 500, 'atk');
    const s = startRun(arena([barrel]), squad(20));
    runFor(s, 2, 0);
    expect(s.squad.count).toBe(20);
    expect(barrel.z).toBe(60);
  });

  it('an unbroken barrel in another lane is simply missed', () => {
    const barrel = makeBarrel(40, 0, 500, 'atk');
    const s = startRun(arena([barrel]), squad(20));
    runFor(s, 6, LANES[2]);
    expect(s.squad.atkTier).toBe(0);
  });

  it('barrels say what they give', () => {
    const sq = squad(10);
    expect(rewardLabel(sq, { kind: 'recruit', amount: 12 }).title).toBe('+12');
    expect(rewardLabel(sq, { kind: 'atk', amount: 1 }).title).toBe(WEAPONS[1].name);
    expect(rewardLabel(sq, { kind: 'def', amount: 1 }).title).toBe('Armour');
  });

  it('barrels come in pairs: a cheap recruit barrel against a costly gear barrel', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const level = generateLevel(1, seed);
      const byZ = new Map<number, ReturnType<typeof makeBarrel>[]>();
      for (const f of level.foes) if (f.reward) byZ.set(f.z, [...(byZ.get(f.z) ?? []), f]);
      expect(byZ.size).toBeGreaterThanOrEqual(3);
      for (const pair of byZ.values()) {
        expect(pair.length).toBe(2);
        expect(new Set(pair.map((b) => b.lane)).size).toBe(2);
        const recruit = pair.find((b) => b.reward!.kind === 'recruit')!;
        const gear = pair.find((b) => b.reward!.kind !== 'recruit')!;
        expect(gear.maxHp).toBeGreaterThan(recruit.maxHp);
      }
    }
  });
});

describe('gates and levels', () => {
  it('is deterministic per seed and battle', () => {
    const a = generateLevel(1, 5);
    const b = generateLevel(1, 5);
    expect(a.gates.map((g) => [g.z, g.lane, g.kind, g.value])).toEqual(b.gates.map((g) => [g.z, g.lane, g.kind, g.value]));
    expect(a.enemy).toEqual(b.enemy);
    expect(a.foes.length).toBe(b.foes.length);
  });

  it('applies the gate in the lane the squad passes through', () => {
    const level = generateLevel(1, 1);
    const g = level.gates.find((x) => x.lane === 1)!;
    const s = startRun(level, newSquad());
    s.z = g.z - 0.01;
    const before = s.squad.count;
    advanceRun(s, 0.1, LANES[1]);
    expect(s.squad.count).not.toBe(before);
  });

  it('has a finale army that matches the scouted count', () => {
    const level = generateLevel(2, 3);
    const sum = level.finale.reduce((a, f) => a + foeCount(f), 0);
    expect(sum).toBe(level.enemy.count);
  });

  it('reaches the finale and stops there', () => {
    const level = generateLevel(1, 1);
    const s = startRun(level, squad(120));
    runFor(s, level.length / RUN_SPEED + 2, 0);
    expect(['finale', 'won', 'lost']).toContain(s.phase);
    expect(s.z).toBeLessThanOrEqual(level.length);
  });
});

describe('capacity and gates', () => {
  const gate = (kind: Gate['kind'], value: number): Gate => ({ z: 0, lane: 0, kind, value, done: false });

  it('never grows the army past capacity', () => {
    const r = applyGate(100, gate('mult', 3), 120);
    expect(r.count).toBe(120);
    expect(r.capped).toBe(true);
  });

  it('subtract gates remove units but not below zero', () => {
    expect(applyGate(5, gate('sub', 20), 120).count).toBe(0);
  });

  it('every generated gate row keeps at least one non-subtract gate', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const level = generateLevel(2, seed);
      const rows = new Map<number, Gate[]>();
      for (const g of level.gates) rows.set(g.z, [...(rows.get(g.z) ?? []), g]);
      for (const row of rows.values()) expect(row.some((g) => g.kind !== 'sub')).toBe(true);
    }
  });

  it('a run never exceeds the squad capacity', () => {
    const level = generateLevel(1, 3);
    const r = simulateRun(level, { ...newSquad(), cap: 120 }, greedyLane);
    expect(r.squad.count).toBeLessThanOrEqual(120);
  });
});

describe('balance', () => {
  const play = (battle: number, seed: number, pick: Parameters<typeof simulateRun>[2], mode: 'march' | 'hold' = 'march') =>
    simulateRun(generateLevel(battle, seed, mode), cloneSquad(newSquad(battle)), pick).won;

  it('a greedy lane-picker usually wins battle 1', () => {
    let wins = 0;
    for (let seed = 1; seed <= 40; seed++) if (play(1, seed, greedyLane)) wins++;
    expect(wins / 40).toBeGreaterThan(0.7);
  });

  it('driving straight down the middle is not enough', () => {
    let wins = 0;
    for (let seed = 1; seed <= 40; seed++) if (play(1, seed, () => 1)) wins++;
    expect(wins / 40).toBeLessThan(0.7);
  });
});

describe('hold mode', () => {
  it('keeps the squad still and brings the world in', () => {
    const level = generateLevel(2, 3, 'hold');
    const s = startRun(level, cloneSquad(newSquad()));
    const gz = level.gates[0].z;
    for (let i = 0; i < 60; i++) advanceRun(s, 1 / 30, 0);
    expect(s.z).toBe(0);
    expect(level.gates[0].z).toBeLessThan(gz);
  });

  it('reaches the finale and can be won by a gate-picking bot', () => {
    let finished = 0;
    let wins = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const r = simulateRun(generateLevel(2, seed, 'hold'), cloneSquad(newSquad(2)), greedyLane);
      if (r.finished) finished++;
      if (r.won) wins++;
    }
    expect(finished).toBe(30);
    expect(wins).toBeGreaterThan(5);
  });
});

describe('spoils and target priority', () => {
  it('a beaten foe group sends recruits over', () => {
    const foe = makeFoe(40, 1, 5);
    const s = startRun(arena([foe]), squad(60));
    runFor(s, 4, 0);
    expect(foe.alive).toBe(false);
    expect(s.squad.count).toBeGreaterThan(55);
  });

  it('shoots a barrel standing in front of a farther foe instead of shooting through it', () => {
    const barrel = makeBarrel(20, 1, 200, 'atk');
    const foe = makeFoe(26, 1, 40);
    const s = startRun(arena([barrel, foe]), squad(60));
    runFor(s, 1, 0);
    expect(barrel.hp).toBeLessThan(barrel.maxHp);
    expect(foe.hp).toBe(foe.maxHp);
  });

  it('prefers a barrel centered in your lane over a foe in an adjacent lane', () => {
    const barrel = makeBarrel(28, 1, 200, 'atk');
    const sideFoe = makeFoe(22, 0, 40);
    const s = startRun(arena([barrel, sideFoe]), squad(60));
    advanceRun(s, 0.2, -0.22); // still inside middle lane, within FIRE_WIDTH of lane 0
    expect(s.target).toBe(barrel);
  });

  it('shows Legion full instead of +0 soldiers when capped at a gate', () => {
    const lvl = arena([]);
    lvl.gates.push({ z: 0.5, lane: 1, kind: 'add', value: 10, done: false });
    const s = startRun(lvl, { count: 120, atkTier: 0, defTier: 0, cap: 120 });
    advanceRun(s, 0.2, 0);
    expect(s.popups.map((p) => p.text)).toEqual(['Legion full']);
  });

  it('reaches runProgress 1 exactly at the finale stop distance', () => {
    const lvl = arena([], 200);
    const s = startRun(lvl, squad(20));
    s.z = lvl.length - FINALE_GAP - 1;
    expect(runProgress(s)).toBeLessThan(1);
    s.z = lvl.length - FINALE_GAP;
    expect(runProgress(s)).toBe(1);
  });

  it('armour and shield wall reduce crash damage', () => {
    const crashLoss = (defTier: number, wall: boolean) => {
      const foe = makeFoe(5, 1, 60);
      const s = startRun(arena([foe]), { ...squad(80), defTier });
      if (wall) activateSkill(s, 'wall');
      runFor(s, 1, 0);
      return s.lost;
    };
    const base = crashLoss(0, false);
    expect(crashLoss(3, false)).toBeLessThan(base);
    expect(crashLoss(0, true)).toBeLessThan(base);
  });

  it('cap, rapid, and shield barrels grant their bonuses and track stats', () => {
    const capB = makeBarrel(40, 1, 2, 'cap', 25);
    const rapidB = makeBarrel(44, 1, 2, 'rapid', 0.15);
    const shieldB = makeBarrel(48, 1, 2, 'shield', 10);
    const s = startRun(arena([capB, rapidB, shieldB]), { count: 60, atkTier: 0, defTier: 0, cap: 120, fireRate: 1 });
    const foe = makeFoe(100, 1, 20);
    const baseDps = squadDps(s, foe);
    runFor(s, 4, 0);
    expect(s.squad.cap).toBe(145);
    expect(s.squad.fireRate).toBeCloseTo(1.15);
    expect(squadDps(s, foe)).toBeGreaterThan(baseDps * 1.1);
    expect(s.shield).toBeGreaterThan(0);
    expect(s.stats.barrelsBroken).toBe(3);
  });

  it('aegis shield absorbs incoming damage before killing soldiers', () => {
    const foe = makeFoe(20, 1, 15);
    const s = startRun(arena([foe]), squad(30));
    s.shield = 5000;
    runFor(s, 2, 0);
    expect(s.squad.count).toBe(30);
    expect(s.shield).toBeLessThan(5000);
  });
});

describe('heroes and perks', () => {
  it('vanguard starts with armour, extra cap, and battle-start aegis; Iron Phalanx adds more aegis', () => {
    const sq = createHeroSquad('vanguard', 1);
    expect(sq.defTier).toBe(1);
    expect(sq.cap).toBe(150);
    const s = startRun(arena([]), sq);
    expect(s.shield).toBeGreaterThan(0);
    const before = s.shield;
    activateSkill(s, 'wall');
    expect(s.shield).toBeGreaterThan(before);
  });

  it('ranger starts with javelins, longer range, and bonus barrel damage', () => {
    const sq = createHeroSquad('ranger', 1);
    expect(sq.atkTier).toBe(1);
    const farFoe = makeFoe(70, 1, 10);
    const s = startRun(arena([farFoe]), sq);
    advanceRun(s, 0.1, 0);
    expect(s.target).toBe(farFoe);

    const barrel = makeBarrel(30, 1, 50, 'def');
    const baseRun = startRun(arena([barrel]), { ...squad(20), atkTier: 1 });
    const rangerRun = startRun(arena([barrel]), { ...squad(20), atkTier: 1, heroId: 'ranger' });
    expect(squadDps(rangerRun, barrel)).toBeGreaterThan(squadDps(baseRun, barrel) * 1.2);
  });

  it('charioteer recruits more spoils and deals bonus finale damage', () => {
    const base = startRun(arena([makeFoe(55, 1, 10)]), squad(60));
    const ch = startRun(arena([makeFoe(55, 1, 10)]), { ...squad(60), heroId: 'charioteer' });
    runFor(base, 4, 0);
    runFor(ch, 4, 0);
    expect(ch.stats.spoilsGained).toBeGreaterThan(base.stats.spoilsGained);

    const big = makeFoe(30, 1, 100, 0, true);
    expect(squadDps(startRun(arena([big]), { ...squad(30), heroId: 'charioteer' }), big)).toBeGreaterThan(
      squadDps(startRun(arena([big]), squad(30)), big),
    );
  });

  it('perks apply barrel damage, faster cooldowns, and positive gate bonus', () => {
    const barrel = makeBarrel(30, 1, 50, 'def');
    const plain = startRun(arena([barrel]), squad(20));
    const perked = startRun(arena([barrel]), { ...squad(20), perks: ['barrel_breaker', 'quick_orders', 'gate_bonus'] });
    expect(squadDps(perked, barrel)).toBeGreaterThan(squadDps(plain, barrel) * 1.35);

    activateSkill(plain, 'cry');
    activateSkill(perked, 'cry');
    advanceRun(plain, 2, 0);
    advanceRun(perked, 2, 0);
    expect(perked.skills.cry.cd).toBeLessThan(plain.skills.cry.cd);

    const lvl = arena([]);
    lvl.gates.push({ z: 0.5, lane: 1, kind: 'add', value: 20, done: false });
    const gRun = startRun(lvl, { ...squad(20), perks: ['gate_bonus'] });
    advanceRun(gRun, 0.2, 0);
    expect(gRun.squad.count).toBe(45);
  });
});
