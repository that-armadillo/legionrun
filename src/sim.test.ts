import { describe, expect, it } from 'vitest';
import { type Squad, WEAPONS, cloneSquad, createHeroSquad, newSquad } from './sim';
import {
  type Gate,
  type Level,
  type RunState,
  FINALE_GAP,
  FOE_RANGE,
  LANES,
  RUN_SPEED,
  activateSkill,
  advanceRun,
  applyGate,
  foeCount,
  foeDps,
  gateDps,
  generateLevel,
  greedyLane,
  makeBarrel,
  makeFoe,
  rewardLabel,
  effectiveGate,
  squadRange,
  enemySetup,
  gateLabel,
  runProgress,
  simulateRun,
  squadDps,
  startRun,
  CHARGE_PRIZE,
  FOE_WAKE,
  HOLD_WAVES,
} from './run';
import { type WarlordId, WARLORDS, WARLORD_IDS, warlordFor } from './warlords';
import { generateCampaignMap, getAvailableNodes, getCampOptions, getEventForNode, selectMapNode } from './map';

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
    const foe = makeFoe(40, 1, 6);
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
    const foe = makeFoe(100, 2, 6);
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
    const barrel = makeBarrel(50, 1, 5, 'atk');
    const s = startRun(arena([barrel]), squad(60));
    runFor(s, 5, 0);
    expect(barrel.alive).toBe(false);
    expect(s.squad.atkTier).toBe(1);
  });

  it('armour and recruit barrels work too', () => {
    const a = makeBarrel(45, 1, 3, 'def');
    const b = makeBarrel(50, 1, 3, 'recruit', 10);
    const s = startRun(arena([a, b]), squad(60));
    runFor(s, 5, 0);
    expect(s.squad.defTier).toBe(1);
    expect(s.squad.count).toBe(70);
  });

  it('at the best weapon a weapon barrel gives fire rate instead of nothing', () => {
    const barrel = makeBarrel(60, 1, 3, 'atk');
    const s = startRun(arena([barrel]), { ...squad(60), atkTier: WEAPONS.length - 1 });
    expect(rewardLabel(s.squad, barrel.reward!).title).toBe('Volley');
    runFor(s, 4, 0);
    expect(s.squad.atkTier).toBe(WEAPONS.length - 1);
    expect(s.squad.fireRate).toBeCloseTo(1.15);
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

  it('the army scouted on the map is the army in the level', () => {
    for (const opts of [{}, { hard: true }, { elite: true }, { boss: true, hard: true }]) {
      const lvl = generateLevel(4, 9, 'march', opts);
      expect(lvl.finale.reduce((n, f) => n + foeCount(f), 0)).toBe(enemySetup(4, opts).count);
    }
  });

  it('every battle has a bigger army than the one before', () => {
    for (let b = 2; b <= 12; b++) expect(enemySetup(b).count).toBeGreaterThan(enemySetup(b - 1).count);
  });

  it('foes keep their gear tier whatever their archetype', () => {
    for (const a of ['soldier', 'raider', 'shield', 'skirmisher', 'boss'] as const) expect(makeFoe(10, 1, 5, 2, false, a).tier).toBe(2);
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
      const r = simulateRun(generateLevel(2, seed, 'hold'), { ...newSquad(2), count: 110 }, greedyLane); // about what battle 1 leaves you
      if (r.finished) finished++;
      if (r.won) wins++;
    }
    expect(finished).toBe(30);
    expect(wins).toBeGreaterThan(5);
  });
});

describe('hold waves', () => {
  it('keeps the fighting going until the finale', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = startRun(generateLevel(2, seed, 'hold'), { ...newSquad(2), count: 110 });
      let last = 0;
      let longest = 0;
      while (s.phase === 'run' && !s.finished) {
        advanceRun(s, 1 / 30, 0);
        if (s.level.foes.some((f) => f.alive && f.z - s.z < 26)) last = s.t;
        longest = Math.max(longest, s.t - last);
      }
      expect(longest).toBeLessThan(6);
    }
  });

  it('every wave is two groups in different lanes, announced once', () => {
    const level = generateLevel(4, 7, 'hold');
    for (let w = 1; w <= HOLD_WAVES; w++) {
      const lanes = level.foes.filter((f) => f.wave === w).map((f) => f.lane);
      expect(lanes.length).toBe(2);
      expect(new Set(lanes).size).toBe(2);
    }
    const s = startRun(level, { ...newSquad(4), count: 300 });
    const calls: string[] = [];
    while (s.phase === 'run' && !s.finished) {
      advanceRun(s, 1 / 30, 0);
      calls.push(...s.popups.filter((p) => p.kind === 'wave').map((p) => p.text));
    }
    expect(calls).toEqual(['Wave 1 of 4', 'Wave 2 of 4', 'Wave 3 of 4', 'Last wave!']);
    expect(generateLevel(4, 7, 'march').foes.some((f) => f.wave)).toBe(false);
  });

  it('foes wait until the squad is close', () => {
    const far = makeFoe(FOE_WAKE + 30, 1, 5);
    const near = makeFoe(FOE_WAKE - 5, 0, 5);
    const s = startRun(arena([far, near], 200), squad(20));
    advanceRun(s, 0.5, LANES[2]);
    expect(far.z).toBe(FOE_WAKE + 30);
    expect(near.z).toBeLessThan(FOE_WAKE - 5);
  });
});

describe('charge prize', () => {
  it('a fully charged gate always beats the + gates beside it, Gate Breaker included', () => {
    for (let battle = 1; battle <= 6; battle++) {
      for (let seed = 1; seed <= 40; seed++) {
        const level = generateLevel(battle, seed);
        startRun(level, { ...squad(20), perks: ['gate_sniper'] });
        for (const g of level.gates.filter((x) => x.chargeable)) {
          for (const o of level.gates.filter((x) => x.z === g.z && x.kind === 'add')) {
            expect(g.maxValue).toBeGreaterThanOrEqual(Math.round(o.value * CHARGE_PRIZE));
          }
        }
      }
    }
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
    const barrel = makeBarrel(21, 1, 200, 'atk');
    const sideFoe = makeFoe(16, 0, 40);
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
    expect(sq.cap).toBe(180);
    const s = startRun(arena([]), sq);
    expect(s.shield).toBeGreaterThan(0);
    const before = s.shield;
    activateSkill(s, 'wall');
    expect(s.shield).toBeGreaterThan(before);
  });

  it('ranger starts with spears, longer range, and bonus barrel damage', () => {
    const sq = createHeroSquad('ranger', 1);
    expect(sq.atkTier).toBe(1);
    const farFoe = makeFoe(WEAPONS[1].range + 3, 1, 10); // out of reach without Lyra's bonus
    const s = startRun(arena([farFoe]), sq);
    advanceRun(s, 0.1, 0);
    expect(s.target).toBe(farFoe);

    const barrel = makeBarrel(30, 1, 50, 'def');
    const baseRun = startRun(arena([barrel]), { ...squad(20), atkTier: 1 });
    const rangerRun = startRun(arena([barrel]), { ...squad(20), atkTier: 1, heroId: 'ranger' });
    expect(squadDps(rangerRun, barrel)).toBeGreaterThan(squadDps(baseRun, barrel) * 1.1);
  });

  it('charioteer recruits more spoils and deals bonus finale damage', () => {
    const base = startRun(arena([makeFoe(40, 1, 10)]), squad(60));
    const ch = startRun(arena([makeFoe(40, 1, 10)]), { ...squad(60), heroId: 'charioteer' });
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
    expect(gRun.squad.count).toBe(46);
    expect(gateLabel(effectiveGate(lvl.gates[0], gRun.squad))).toBe('+26');
  });

  it('engineer starts with higher fire rate and cap, deals bonus barrel/gate dmg, and gains Aegis from barrels', () => {
    const sq = createHeroSquad('engineer', 1);
    expect(sq.fireRate).toBeCloseTo(1.3);
    expect(sq.cap).toBe(145);
    const barrel = makeBarrel(30, 1, 2, 'recruit', 4);
    const s = startRun(arena([barrel]), sq);
    expect(gateDps(s)).toBeGreaterThan(gateDps(startRun(arena([]), { ...squad(12), fireRate: 1.3 })));
    runFor(s, 3, 0);
    expect(s.shield).toBeGreaterThan(0);
  });

  it('gate_sniper and war_chest perks boost gate damage and barrel Aegis', () => {
    const base = startRun(arena([]), squad(20));
    const sniper = startRun(arena([]), { ...squad(20), perks: ['gate_sniper'] });
    expect(gateDps(sniper)).toBeGreaterThan(gateDps(base) * 1.5);

    const barrel = makeBarrel(30, 1, 2, 'def');
    const chest = startRun(arena([barrel]), { ...squad(40), perks: ['war_chest'] });
    runFor(chest, 3, 0);
    expect(chest.shield).toBeGreaterThan(0);
  });
});

describe('troop ranks', () => {
  const after = (atkTier: number, foes: ReturnType<typeof makeFoe>[]) => {
    const s = startRun(arena(foes), { ...squad(30), atkTier });
    advanceRun(s, 0.1, 0);
    return s;
  };

  it('each rank reaches further than the last, but never sees the whole road', () => {
    for (let i = 1; i < WEAPONS.length; i++) expect(WEAPONS[i].range).toBeGreaterThan(WEAPONS[i - 1].range);
    expect(squadRange({ ...squad(1), atkTier: 4, heroId: 'ranger', perks: ['long_shot'] })).toBeLessThan(50);
  });

  it('Brace halves crash losses', () => {
    const loss = (atkTier: number) => {
      const s = after(atkTier, []);
      s.level.foes.push(makeFoe(s.z + 0.05, 1, 20));
      advanceRun(s, 0.05, 0);
      return s.lost;
    };
    expect(loss(1)).toBeLessThan(loss(0) * 0.7);
  });

  it('Pierce reaches the group behind, Arrow Rain reaches the other lanes, and neither touches barrels', () => {
    for (const [tier, behind, side] of [[1, false, false], [2, true, false], [3, true, true]] as const) {
      const [front, back, left, barrel] = [makeFoe(12, 1, 50), makeFoe(18, 1, 50), makeFoe(15, 0, 50), makeBarrel(16, 2, 50, 'cap', 5)];
      after(tier, [front, back, left, barrel]);
      expect(front.hp).toBeLessThan(front.maxHp);
      expect(back.hp < back.maxHp).toBe(behind);
      expect(left.hp < left.maxHp).toBe(side);
      expect(barrel.hp).toBe(barrel.maxHp);
    }
  });

  it('Elite ignores armour and takes less damage', () => {
    const [shield, plain] = [makeFoe(10, 1, 20, 0, false, 'shield'), makeFoe(10, 1, 20)];
    const s = after(4, []);
    expect(squadDps(s, shield)).toBeCloseTo(squadDps(s, plain));
    expect(foeDps(s, plain)).toBeCloseTo(foeDps(after(3, []), plain) * 0.8);
  });
});

describe('losses', () => {
  it('soldiers lost to a red gate count as lost', () => {
    const lvl = arena([]);
    lvl.gates = [{ z: 1, lane: 1, kind: 'sub', value: 9, done: false }];
    const s = startRun(lvl, squad(50));
    runFor(s, 0.5, 0);
    expect(s.squad.count).toBe(41);
    expect(s.lost).toBe(9);
  });

  it('a crash that Aegis soaks up says so', () => {
    const crash = (shield: number) => {
      const s = startRun(arena([]), squad(50));
      s.shield = shield;
      s.level.foes.push(makeFoe(s.z + 0.05, 1, 20));
      advanceRun(s, 0.05, 0);
      return s.popups.map((p) => p.text);
    };
    expect(crash(1e6)).toEqual(['Crash blocked']);
    expect(crash(0)[0]).toMatch(/crashed$/);
  });
});

describe('reworked perks', () => {
  it('Siege Bolts: a broken barrel hurts foes near it, not far ones', () => {
    const near = makeFoe(24, 0, 50);
    const far = makeFoe(60, 0, 50);
    const s = startRun(arena([makeBarrel(15, 1, 5, 'def'), near, far]), { ...squad(80), perks: ['barrel_breaker'] });
    runFor(s, 0.5, 0);
    expect(s.stats.barrelsBroken).toBe(1);
    expect(near.hp).toBeLessThan(near.maxHp);
    expect(far.hp).toBe(far.maxHp);
  });

  it('Press Gang turns recruits past the cap into Aegis', () => {
    const s = startRun(arena([makeFoe(12, 1, 5)]), { ...squad(100), cap: 100, perks: ['spoils_master'] });
    runFor(s, 0.8, 0);
    expect(s.squad.count).toBe(100);
    expect(s.shield).toBeGreaterThan(0);
  });

  it('Press Gang also covers recruit barrels on a full legion', () => {
    const run = (perks: Squad['perks']) => {
      const s = startRun(arena([makeBarrel(15, 1, 5, 'recruit', 8)]), { ...squad(100), cap: 103, perks });
      runFor(s, 0.5, 0);
      expect(s.squad.count).toBe(103);
      return s.shield;
    };
    expect(run([])).toBe(0);
    expect(run(['spoils_master'])).toBe(5 * 30);
  });

  it('Gate Breaker makes every red gate chargeable', () => {
    const plain = [...Array(30).keys()].map((i) => generateLevel(2, i + 1)).find((l) => l.gates.some((g) => g.kind === 'sub' && !g.chargeable))!;
    expect(plain.gates.some((g) => g.kind === 'sub' && !g.chargeable)).toBe(true);
    startRun(plain, { ...squad(20), perks: ['gate_sniper'] });
    expect(plain.gates.every((g) => g.kind !== 'sub' || g.chargeable)).toBe(true);
  });

  it('Field Barricade grants Aegis at the start and again at the finale', () => {
    const lvl = arena([], 40);
    lvl.finale = [makeFoe(40, 0, 5, 0, true)];
    const s = startRun(lvl, { ...squad(100), perks: ['aegis_start'] });
    const start = s.shield;
    expect(start).toBeGreaterThan(0);
    while (s.phase === 'run') advanceRun(s, 1 / 30, LANES[2]);
    expect(s.shield).toBeGreaterThan(start * 1.8);
  });

  it('Outrider Drill pays out for a dodged barrage', () => {
    const lvl = arena([], 12);
    lvl.finale = [makeFoe(12, 0, 5000, 0, true)];
    const s = startRun(lvl, { ...squad(500), perks: ['fleet_foot'] });
    runFor(s, 0.3, LANES[2]);
    s.barrage = { lanes: [0], timer: 0.01, duration: 1 };
    advanceRun(s, 0.05, LANES[2]);
    expect(s.fury).toBeGreaterThan(0);
  });
});

describe('chargeable gates, archetypes, and finale barrages', () => {
  it('shooting a chargeable sub gate flips it positive and caps at maxValue', () => {
    const lvl = arena([]);
    const g: Gate = { z: 35, lane: 1, kind: 'sub', value: 3, done: false, chargeable: true, chargeAcc: 0, maxValue: 6 };
    lvl.gates.push(g);
    const s = startRun(lvl, { ...squad(80), atkTier: 2 });
    runFor(s, 4.5, 0);
    expect(g.kind).toBe('add');
    expect(g.value).toBeGreaterThanOrEqual(1);
    expect(g.value).toBeLessThanOrEqual(6);
  });

  it('enemy archetypes differ in speed, durability, and range', () => {
    const raider = makeFoe(50, 1, 10, 0, false, 'raider');
    const shield = makeFoe(50, 1, 10, 0, false, 'shield');
    const skirmisher = makeFoe(FOE_RANGE + 8, 1, 10, 0, false, 'skirmisher');
    const plain = makeFoe(FOE_RANGE + 8, 1, 10, 0, false, 'soldier');

    const sA = startRun(arena([raider]), squad(30));
    const sB = startRun(arena([shield]), squad(30));
    expect(squadDps(sB, shield)).toBeLessThan(squadDps(sA, raider));

    runFor(sA, 2, 0);
    runFor(sB, 2, 0);
    expect(raider.z).toBeLessThan(shield.z);

    const sSkirm = startRun(arena([skirmisher]), squad(50));
    const sPlain = startRun(arena([plain]), squad(50));
    advanceRun(sSkirm, 0.2, 0);
    advanceRun(sPlain, 0.2, 0);
    expect(sSkirm.acc + sSkirm.lost * 30).toBeGreaterThan(0);
    expect(sPlain.acc + sPlain.lost * 30).toBe(0);
  });

  it('finale barrages telegraph and damage the squad unless steered clear', () => {
    const mkBossState = () => {
      const lvl = arena([], 20);
      lvl.warlord = 'raider';
      lvl.finale = [makeFoe(20, 1, 500, 0, true, 'boss')];
      const s = startRun(lvl, { ...squad(200), atkTier: 0, defTier: 3 });
      s.phase = 'finale';
      s.z = 9;
      return s;
    };

    const stay = mkBossState();
    runFor(stay, 3.3, 0);
    expect(stay.barrage).not.toBeNull();
    const hitLane = stay.barrage!.lanes[0];
    const beforeStay = stay.squad.count;
    runFor(stay, 2, LANES[hitLane]);
    expect(stay.squad.count).toBeLessThan(beforeStay);

    const dodge = mkBossState();
    runFor(dodge, 3.3, 0);
    const safeLane = [0, 1, 2].find((l) => !dodge.barrage!.lanes.includes(l))!;
    // Move into safe lane and wait for barrage to resolve.
    let sawDodged = false;
    for (let i = 0; i < 60; i++) {
      advanceRun(dodge, 1 / 30, LANES[safeLane]);
      if (dodge.barrageEvent === 'dodged') sawDodged = true;
    }
    expect(sawDodged).toBe(true);
  });
});

describe('warlords', () => {
  const fight = (warlord: WarlordId, foes = 5000) => {
    const lvl = arena([], 20);
    lvl.warlord = warlord;
    lvl.finale = [makeFoe(20, 0, 50, 0, true), makeFoe(20, 1, foes, 0, true, 'boss'), makeFoe(20, 2, 50, 0, true)];
    const s = startRun(lvl, { ...squad(5000), defTier: 20 });
    s.phase = 'finale';
    s.z = 9;
    return s;
  };
  /** Steps until the next barrage is announced. */
  const nextWarning = (s: RunState, x: number) => {
    for (let i = 0; i < 600; i++) {
      advanceRun(s, 1 / 30, x);
      if (s.barrageEvent === 'warn') return s.barrage!;
    }
    throw new Error('no barrage');
  };

  it('leads boss battles only, picked by the seed, and rotates in Endless', () => {
    expect(generateLevel(5, 7).warlord).toBeUndefined();
    expect(generateLevel(5, 7, 'march', { boss: true }).warlord).toBe(warlordFor(5, 7));
    expect(new Set([0, 1, 2, 3].map((seed) => warlordFor(5, seed))).size).toBe(WARLORD_IDS.length);
    expect(new Set([5, 10, 15, 20].map((b) => warlordFor(b, 7))).size).toBe(WARLORD_IDS.length);
  });

  it('the choice of Warlord leaves the road and army unchanged', () => {
    const [a, b] = (['raider', 'siege'] as const).map((warlord) => generateLevel(5, 7, 'march', { boss: true, warlord }));
    expect({ ...a, warlord: null }).toEqual({ ...b, warlord: null });
  });

  it('Ironwall is shielded until both flanks fall', () => {
    const s = fight('ironwall');
    const [left, boss, right] = s.level.finale;
    const covered = squadDps(s, boss);
    left.alive = false;
    expect(squadDps(s, boss)).toBeCloseTo(covered);
    right.hp = 0.001;
    advanceRun(s, 1 / 30, LANES[2]);
    for (let i = 0; i < 60 && right.alive; i++) advanceRun(s, 1 / 30, LANES[2]);
    expect(s.popups.some((p) => p.text === 'Shield wall broken!')).toBe(true);
    expect(squadDps(s, boss)).toBeGreaterThan((covered / WARLORDS.ironwall.ward!) * 0.95);
  });

  it('Stormbow aims at the lane you stand in', () => {
    for (const lane of [0, 1, 2]) expect(nextWarning(fight('stormbow'), LANES[lane]).lanes).toEqual([lane]);
  });

  it('Siegebreaker fires twice, and the safe lane moves', () => {
    const s = fight('siege');
    const first = nextWarning(s, 0);
    while (s.barrage === first) advanceRun(s, 1 / 30, 0);
    const second = s.barrage!;
    expect(second.lanes).toHaveLength(2);
    expect(second.lanes).not.toEqual(first.lanes);
    while (s.barrage === second) advanceRun(s, 1 / 30, 0);
    expect(s.barrage).toBeNull();
  });

  it('each Warlord calls in their own reinforcements', () => {
    for (const id of WARLORD_IDS) {
      const s = fight(id, 50000);
      runFor(s, 20);
      const { summon } = WARLORDS[id];
      expect(s.level.foes.map((f) => f.archetype)).toEqual(new Array(summon?.waves ?? 0).fill(summon?.archetype));
    }
  });
});

describe('campaign map, camp, and events', () => {
  it('generates a deterministic 5-step campaign map ending at a boss', () => {
    const a = generateCampaignMap(42);
    const b = generateCampaignMap(42);
    expect(a.nodes).toEqual(b.nodes);
    const step0 = getAvailableNodes(a);
    expect(step0.length).toBe(1);
    expect(step0[0].step).toBe(0);

    let cur = step0[0];
    selectMapNode(a, cur.id);
    for (let step = 1; step <= 4; step++) {
      const avail = getAvailableNodes(a);
      expect(avail.length).toBeGreaterThanOrEqual(1);
      expect(avail.every((n) => n.step === step)).toBe(true);
      cur = avail[0];
      expect(selectMapNode(a, cur.id)).toBe(cur);
    }
    expect(cur.kind).toBe('boss');
    expect(getAvailableNodes(a).length).toBe(0);
  });

  it('camp and event choices update the squad cleanly', () => {
    const sq = createHeroSquad('vanguard', 2);
    const camp = getCampOptions(sq, 2);
    expect(camp.length).toBe(3);
    const beforeCap = sq.cap;
    camp[1].apply(sq);
    expect(sq.cap).toBeGreaterThan(beforeCap);

    const ev = getEventForNode(7, 1, sq);
    expect(ev.choices.length).toBe(2);
    ev.choices[1].apply(sq);
    expect(sq.count).toBeGreaterThan(0);
  });
});
