// Run phase with live combat: steer through gates while the squad auto-fires at foes in front.
// Pure and testable: no rendering, no wall-clock time.
import {
  type EnemySetup,
  type SkillId,
  type Squad,
  DPS_SCALE,
  SKILLS,
  SOLDIER_STATS,
  TIER_STEP,
  WEAPONS,
  weaponAt,
} from './sim';

export const LANES = [-0.66, 0, 0.66];
export const LANE_HALF = 0.33;
export const RUN_SPEED = 7; // distance units per second
export const STEER_SPEED = 1.8; // lane units per second
export const X_LIMIT = 0.8; // the crowd has width, so the centre never reaches the walls
export const FIRE_RANGE = 60; // squad can hit foes this far ahead
export const FIRE_WIDTH = 0.5; // ...if their lane is within this of the squad
export const FOE_RANGE = 30; // foes shoot back when this close
export const FOE_WIDTH = 0.75;
export const FINALE_GAP = 11;
export const FOE_SPEED = 1.8; // en-route foes walk toward the squad
/** 'march': the squad runs through a static world. 'hold': the squad stands still and the world flows in. */
export type Mode = 'march' | 'hold';
export const HOLD_SCROLL = 5; // gates, barrels and the finale army slide in at this speed in hold mode
/** The squad hits harder than foes of the same size, so fights are won, not just survived. */
export const SQUAD_DPS_BONUS = 1.6;
/** Beaten foe groups send this share of their size over to your side as recruits. */
export const SPOILS_RATE = 0.4;
export const HOLD_CHARGE = 3.4; // extra speed of foe groups in hold mode

export interface Gate {
  z: number;
  lane: number;
  kind: 'mult' | 'add' | 'sub';
  value: number;
  done: boolean;
}
export type RewardKind = 'atk' | 'def' | 'recruit';
export interface Foe {
  z: number;
  lane: number;
  maxHp: number;
  hp: number;
  atkMul: number;
  defMul: number;
  alive: boolean;
  big: boolean; // part of the finale army
  /** A barrel: shoot it open to get this reward. It never moves or fights back. */
  reward?: { kind: RewardKind; amount: number };
}
export interface Level {
  battle: number;
  mode: Mode;
  length: number; // z of the finale army
  gates: Gate[];
  foes: Foe[];
  finale: Foe[];
  enemy: EnemySetup;
}
export interface RunPopup {
  text: string;
  good: boolean;
  kind: 'gate' | 'pickup' | 'crash' | 'full';
}
export type Phase = 'run' | 'finale' | 'won' | 'lost';
export interface RunState {
  level: Level;
  t: number;
  z: number;
  x: number;
  squad: Squad;
  acc: number; // fractional damage taken
  lost: number;
  skills: Record<SkillId, { cd: number; active: number }>;
  popups: RunPopup[];
  hits: { foe: Foe; dmg: number }[];
  target: Foe | null;
  phase: Phase;
  finished: boolean;
  won: boolean;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: T[], rnd: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const BARREL_HP_PER_POINT = 6;

/** What the number on a foe group (or barrel) shows. */
export function foeCount(f: Foe): number {
  const per = f.reward ? BARREL_HP_PER_POINT : SOLDIER_STATS.hp;
  return f.hp <= 0 ? 0 : Math.ceil(f.hp / per - 1e-9);
}

export function makeBarrel(z: number, lane: number, number: number, kind: RewardKind, amount = 1): Foe {
  const maxHp = number * BARREL_HP_PER_POINT;
  return { z, lane, maxHp, hp: maxHp, atkMul: 1, defMul: 1, alive: true, big: false, reward: { kind, amount } };
}

/** Short text shown on a barrel so the player can read the prize from afar. */
export function rewardLabel(s: Squad, r: NonNullable<Foe['reward']>): { title: string; sub: string } {
  if (r.kind === 'recruit') return { title: `+${r.amount}`, sub: 'recruits' };
  if (r.kind === 'def') return { title: 'Armour', sub: `-${Math.round((1 - DEF_FACTOR(s.defTier + 1) / DEF_FACTOR(s.defTier)) * 100)}% damage` };
  const next = weaponAt(s.atkTier + 1);
  return { title: next.name, sub: s.atkTier + 1 >= WEAPONS.length ? 'maxed' : `+${Math.round((next.mul / weaponAt(s.atkTier).mul - 1) * 100)}% damage` };
}

/** Damage taken shrinks with armour tiers. */
export const DEF_FACTOR = (tier: number): number => 10 / (10 + SOLDIER_STATS.def * (1 + TIER_STEP * tier));

export function makeFoe(z: number, lane: number, count: number, tier = 0, big = false): Foe {
  const maxHp = count * SOLDIER_STATS.hp;
  return { z, lane, maxHp, hp: maxHp, atkMul: 1 + TIER_STEP * tier, defMul: 1 + TIER_STEP * tier, alive: count > 0, big };
}

export const FINALE_BASE = 215;
export const FINALE_PER_BATTLE = 75;

export function generateEnemy(battle: number): EnemySetup {
  return { count: FINALE_BASE + FINALE_PER_BATTLE * (battle - 1), tier: Math.floor((battle - 1) / 2) };
}

export const GATE_ROWS = 7;
export const FIRST_ROW_Z = 30;
export const ROW_GAP = 35;

export function generateLevel(battle: number, seed: number, mode: Mode = 'march'): Level {
  const rnd = mulberry32(seed * 7919 + battle);
  const gates: Gate[] = [];
  const foes: Foe[] = [];
  const addBase = Math.round(10 * (1 + 0.5 * (battle - 1)));
  const foeBase = 5 + 2 * (battle - 1);
  // Rows that hold a small monster group in one lane instead of a gate.
  const foeRows = new Set<number>([1, 3, 5]);
  const scale = 1 + 0.25 * (battle - 1);
  let choice = 0;

  for (let r = 0; r < GATE_ROWS; r++) {
    const z = FIRST_ROW_Z + r * ROW_GAP;
    const blockedLane = foeRows.has(r) ? Math.floor(rnd() * 3) : -1;
    const rowGates: Gate[] = [];
    for (let lane = 0; lane < 3; lane++) {
      if (lane === blockedLane) {
        foes.push(makeFoe(z, lane, Math.max(3, foeBase - 2 + 2 * r)));
        continue;
      }
      const roll = rnd();
      let kind: Gate['kind'] = 'add';
      let value = addBase;
      if (roll < 0.28) {
        kind = 'mult';
        value = 2;
      } else if (roll < 0.36) {
        kind = 'mult';
        value = 3;
      } else if (roll < 0.62) {
        value = Math.round(addBase * 1.5);
      } else if (roll < 0.8) {
        kind = 'sub';
        value = Math.round(addBase * 0.9);
      }
      rowGates.push({ z, lane, kind, value, done: false });
    }
    // Never a row of only bad gates.
    if (rowGates.length > 0 && rowGates.every((g) => g.kind === 'sub')) {
      rowGates[0].kind = 'add';
      rowGates[0].value = addBase;
    }
    gates.push(...rowGates);
    // Guarded gates: the juiciest gate of some rows has a foe group standing in front of it.
    if (r === 2 || r === 4 || r === 6) {
      const best = rowGates.find((g) => g.kind === 'mult') ?? rowGates.find((g) => g.kind === 'add');
      if (best) foes.push(makeFoe(z - 9, best.lane, Math.max(3, foeBase - 1 + 2 * r)));
    }
    if (r < GATE_ROWS - 1) {
      const midZ = z + ROW_GAP / 2;
      let foeLane = Math.floor(rnd() * 3);
      if (r % 2 === 0) {
        // A trade-off: cheap recruits in one lane, expensive gear in another. You only have time for one.
        const lanes = shuffle([0, 1, 2], rnd);
        const gear: RewardKind = choice++ % 2 === 0 ? 'atk' : 'def';
        foes.push(makeBarrel(midZ + 3, lanes[0], Math.round(12 * scale), 'recruit', 8 + 4 * (battle - 1)));
        foes.push(makeBarrel(midZ + 3, lanes[1], Math.round(40 * scale), gear));
        foeLane = lanes[2];
      }
      // Foes between the gate rows: fight them while you line up for the next gates.
      foes.push(makeFoe(midZ, foeLane, Math.max(3, foeBase + 2 * r - 1)));
    }
  }
  const length = FIRST_ROW_Z + (GATE_ROWS - 1) * ROW_GAP + 45;
  const enemy = generateEnemy(battle);
  // The finale army stands in three groups, one per lane; one lane holds half of it.
  const weights = shuffle([0.5, 0.25, 0.25], rnd);
  const shares = weights.map((w) => Math.round(enemy.count * w));
  shares[2] += enemy.count - shares.reduce((x, y) => x + y, 0);
  const finale = shares.map((n, lane) => makeFoe(length, lane, n, enemy.tier, true));
  return { battle, mode, length, gates, foes, finale, enemy };
}

export function startRun(level: Level, squad: Squad): RunState {
  return {
    level,
    t: 0,
    z: 0,
    x: 0,
    squad,
    acc: 0,
    lost: 0,
    skills: { cry: { cd: 0, active: 0 }, wall: { cd: 0, active: 0 } },
    popups: [],
    hits: [],
    target: null,
    phase: 'run',
    finished: false,
    won: false,
  };
}

export function gateLabel(g: Gate): string {
  return g.kind === 'mult' ? `×${g.value}` : g.kind === 'add' ? `+${g.value}` : `−${g.value}`;
}

/**
 * Apply a gate to the counts. Growth beyond the legion's capacity conscripts units from the
 * other types instead, so composition stays a choice even when the army is full.
 * Returns the net change of the gate's own unit type.
 */
/** Apply a gate to the squad size, never past capacity. Returns the net change. */
export function applyGate(count: number, g: Gate, cap = Infinity): { count: number; delta: number; capped: boolean } {
  if (g.kind === 'sub') {
    const next = Math.max(0, count - g.value);
    return { count: next, delta: next - count, capped: false };
  }
  const want = (g.kind === 'mult' ? count * g.value : count + g.value) - count;
  const room = Math.max(0, cap - count);
  const gain = Math.min(want, room);
  return { count: count + gain, delta: gain, capped: gain < want };
}

/** 0..1 progress toward the finale, for the HUD. */
export function runProgress(s: RunState): number {
  if (s.level.mode === 'hold') {
    const total = s.level.length - FINALE_GAP;
    return Math.max(0, Math.min(1, 1 - (s.level.finale[0].z - FINALE_GAP) / total));
  }
  return Math.min(1, s.z / (s.level.length - 14));
}

export function activateSkill(s: RunState, id: SkillId): boolean {
  const k = s.skills[id];
  if (s.finished || k.cd > 0) return false;
  k.active = SKILLS[id].duration;
  k.cd = SKILLS[id].cooldown;
  return true;
}

function allFoes(s: RunState): Foe[] {
  return [...s.level.foes, ...s.level.finale];
}

/** Damage per second the squad deals to one foe. */
export function squadDps(s: RunState, foe: Foe): number {
  let d = s.squad.count * SOLDIER_STATS.atk * weaponAt(s.squad.atkTier).mul * DPS_SCALE * SQUAD_DPS_BONUS;
  if (!foe.reward) d *= 10 / (10 + SOLDIER_STATS.def * foe.defMul);
  if (s.skills.cry.active > 0) d *= 1.4;
  return d;
}

/** Damage per second one foe group deals to the squad. */
export function foeDps(s: RunState, foe: Foe): number {
  let d = foeCount(foe) * SOLDIER_STATS.atk * foe.atkMul * DPS_SCALE * DEF_FACTOR(s.squad.defTier);
  if (s.skills.wall.active > 0) d *= 0.6;
  return d;
}

function damageSquad(s: RunState, dmg: number): void {
  if (s.squad.count <= 0) return;
  s.acc += dmg;
  while (s.acc >= SOLDIER_STATS.hp && s.squad.count > 0) {
    s.acc -= SOLDIER_STATS.hp;
    s.squad.count -= 1;
    s.lost += 1;
  }
  if (s.squad.count === 0) s.acc = 0;
}

/** Auto-fire picks the nearest foe group already in range to hurt you; failing that, the nearest thing ahead. */
function nearestTarget(s: RunState): Foe | null {
  let best: Foe | null = null;
  let bestScore = Infinity;
  for (const f of allFoes(s)) {
    if (!f.alive) continue;
    const d = f.z - s.z;
    if (d <= 0 || d > FIRE_RANGE) continue;
    if (Math.abs(LANES[f.lane] - s.x) > FIRE_WIDTH) continue;
    const threat = !f.reward && d <= FOE_RANGE + 8;
    const score = threat ? d : 1000 + d;
    if (score < bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

/** Spoils for beating a foe group before the finale. */
function collectSpoils(s: RunState, foe: Foe): void {
  if (foe.big) return;
  const n = Math.max(2, Math.round((foe.maxHp / SOLDIER_STATS.hp) * SPOILS_RATE));
  const a = applyGate(s.squad.count, { z: 0, lane: 0, kind: 'add', value: n, done: true }, s.squad.cap);
  s.squad.count = a.count;
  if (a.delta > 0) s.popups.push({ text: `+${a.delta} joined`, good: true, kind: 'pickup' });
}

function collectReward(s: RunState, barrel: Foe): void {
  const r = barrel.reward;
  if (!r) return;
  if (r.kind === 'atk') {
    s.squad.atkTier = Math.min(WEAPONS.length - 1, s.squad.atkTier + 1);
    s.popups.push({ text: `${weaponAt(s.squad.atkTier).name}!`, good: true, kind: 'pickup' });
  } else if (r.kind === 'def') {
    s.squad.defTier += 1;
    s.popups.push({ text: 'Armour +1', good: true, kind: 'pickup' });
  } else {
    const a = applyGate(s.squad.count, { z: 0, lane: 0, kind: 'add', value: r.amount, done: true }, s.squad.cap);
    s.squad.count = a.count;
    s.popups.push({ text: `+${a.delta} soldiers`, good: true, kind: 'pickup' });
  }
}

export function advanceRun(s: RunState, dt: number, targetX: number, steerScale = 1): void {
  if (s.finished) return;
  s.t += dt;
  const tx = Math.max(-X_LIMIT, Math.min(X_LIMIT, targetX));
  const maxStep = STEER_SPEED * dt * steerScale;
  s.x += Math.max(-maxStep, Math.min(maxStep, tx - s.x));
  s.popups = [];
  s.hits = [];

  const hold = s.level.mode === 'hold';
  if (s.phase === 'run') {
    if (!hold) {
      s.z += RUN_SPEED * dt;
      const stopZ = s.level.length - FINALE_GAP;
      if (s.z >= stopZ) {
        s.z = stopZ;
        s.phase = 'finale';
      }
    } else {
      // The squad stays at z=0; everything else slides toward it.
      const shift = HOLD_SCROLL * dt;
      for (const g of s.level.gates) g.z -= shift;
      for (const f of s.level.foes) f.z -= shift;
      for (const f of s.level.finale) f.z -= shift;
      if (s.level.finale[0].z <= FINALE_GAP) {
        for (const f of s.level.finale) f.z = FINALE_GAP;
        s.phase = 'finale';
      }
    }
  }

  for (const g of s.level.gates) {
    if (g.done || g.z > s.z) continue;
    g.done = true;
    if (Math.abs(s.x - LANES[g.lane]) <= LANE_HALF) {
      const a = applyGate(s.squad.count, g, s.squad.cap);
      s.squad.count = a.count;
      const sign = a.delta >= 0 ? '+' : '';
      s.popups.push({ text: `${sign}${a.delta} soldiers`, good: a.delta >= 0, kind: 'gate' });
      if (a.capped) s.popups.push({ text: 'Legion full', good: false, kind: 'full' });
    }
  }
  // En-route foes walk toward the squad; the ones that reach it in its lane crash into it.
  for (const f of s.level.foes) if (f.alive && !f.reward) f.z -= (FOE_SPEED + (hold ? HOLD_CHARGE : 0)) * dt;
  for (const f of s.level.foes) {
    if (!f.alive || f.reward || f.z > s.z) continue;
    f.alive = false;
    if (Math.abs(LANES[f.lane] - s.x) <= LANE_HALF) {
      const before = s.squad.count;
      damageSquad(s, f.hp * 0.6);
      s.popups.push({ text: `-${before - s.squad.count} crashed`, good: false, kind: 'crash' });
    }
  }

  // Squad fires at the nearest foe in its lane; foes in range shoot back.
  s.target = nearestTarget(s);
  if (s.target) {
    const dmg = Math.min(s.target.hp, squadDps(s, s.target) * dt);
    s.target.hp -= dmg;
    s.hits.push({ foe: s.target, dmg });
    if (s.target.hp <= 0) {
      s.target.alive = false;
      if (s.target.reward) collectReward(s, s.target);
      else collectSpoils(s, s.target);
    }
  }
  let incoming = 0;
  for (const f of allFoes(s)) {
    if (!f.alive || f.reward) continue;
    const d = f.z - s.z;
    if (d < 0 || d > FOE_RANGE) continue;
    if (Math.abs(LANES[f.lane] - s.x) > FOE_WIDTH) continue;
    incoming += foeDps(s, f) * dt;
  }
  if (incoming > 0) damageSquad(s, incoming);

  for (const id of ['cry', 'wall'] as SkillId[]) {
    const k = s.skills[id];
    k.cd = Math.max(0, k.cd - dt);
    k.active = Math.max(0, k.active - dt);
  }

  if (s.squad.count <= 0) {
    s.phase = 'lost';
    s.finished = true;
  } else if (s.phase === 'finale' && s.level.finale.every((f) => !f.alive)) {
    s.phase = 'won';
    s.finished = true;
    s.won = true;
  }
}

/** Lane choice policy used by tests: greedy on units gained. */
export function greedyLane(s: RunState, rowZ: number): number {
  const options = [0, 1, 2].map((lane) => {
    const g = s.level.gates.find((x) => x.z === rowZ && x.lane === lane);
    return { lane, score: g ? applyGate(s.squad.count, g, s.squad.cap).delta : 0 };
  });
  return options.sort((a, b) => b.score - a.score)[0].lane;
}

export type LanePicker = (s: RunState, rowZ: number) => number;

/** Headless play: pick lanes per gate row, auto-use skills, steer to the middle in the finale. */
export function simulateRun(level: Level, squad: Squad, pick: LanePicker, useSkills = true): RunState {
  const s = startRun(level, squad);
  let lastRow: Gate | null = null;
  let lane = 1;
  let guard = 0;
  while (!s.finished && guard++ < 60 * 60 * 5) {
    let next: Gate | null = null;
    for (const g of level.gates) if (!g.done && (!next || g.z < next.z)) next = g;
    if (next && next !== lastRow && next.z - s.z < ROW_GAP * 0.9) {
      lastRow = next;
      lane = pick(s, next.z);
    }
    if (useSkills && s.target) {
      activateSkill(s, 'cry');
      activateSkill(s, 'wall');
    }
    let aim = LANES[lane];
    if (s.phase === 'finale') {
      // Face the weakest remaining group (most shots, least incoming fire from the others).
      const alive = s.level.finale.filter((f) => f.alive).sort((a, b) => a.hp - b.hp)[0];
      aim = alive ? LANES[alive.lane] : 0;
    }
    advanceRun(s, 1 / 30, aim);
  }
  return s;
}
