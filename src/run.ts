// Run phase with live combat: steer through gates while the squad auto-fires at foes in front.
// Pure and testable: no rendering, no wall-clock time.
import {
  type EnemySetup,
  type SkillId,
  type Squad,
  BRACE_TIER,
  DPS_SCALE,
  ELITE_TIER,
  PIERCE_TIER,
  RAIN_TIER,
  SOLDIER_STATS,
  TIER_STEP,
  WEAPONS,
  hasPerk,
  skillSpec,
  weaponAt,
} from './sim';
import { type WarlordId, type WarlordSpec, WARLORDS, warlordFor } from './warlords';

export const LANES = [-0.66, 0, 0.66];
export const LANE_HALF = 0.33;
export const RUN_SPEED = 7; // distance units per second
export const STEER_SPEED = 1.8; // lane units per second
export const X_LIMIT = 0.8; // the crowd has width, so the centre never reaches the walls
export const FIRE_WIDTH = 0.5; // ...if their lane is within this of the squad
export const FOE_RANGE = 20; // foes shoot back when this close
export const FOE_WIDTH = 0.75;
export const FINALE_GAP = 11;
export const FOE_SPEED = 1.8; // en-route foes walk toward the squad
/** 'march': the squad runs through a static world. 'hold': the squad stands still and the world flows in. */
export type Mode = 'march' | 'hold';
export const HOLD_SCROLL = 6.5; // gates, barrels and the finale army slide in at this speed in hold mode
/** The squad hits harder than foes of the same size, so fights are won, not just survived. */
export const SQUAD_DPS_BONUS = 1.6;
/** Beaten foe groups send this share of their size over to your side as recruits. */
export const SPOILS_RATE = 0.25;
export const HOLD_CHARGE = 2.5; // extra speed of foe groups in hold mode
/** Foes stand their ground until the squad is this close. Without it the whole road empties in the first half. */
export const FOE_WAKE = 60;
export const HOLD_WAKE = 45;

/** Damage it takes to raise a chargeable gate by 1, unless the gate has its own cost. */
export const GATE_CHARGE_HP = 10;
/** A fully charged gate beats the best + gate beside it by this much, since charging costs you your shots. */
export const CHARGE_PRIZE = 1.5;
/** Share of a shot's damage that also lands on the next group in the lane, and on each other lane. */
export const PIERCE_SHARE = 0.5;
export const RAIN_SHARE = 0.25;
/** Outrider Drill: bonus damage after dodging a barrage. */
export const FURY_MUL = 1.5;
export const FURY_TIME = 4;
/** Siege Bolts: a broken barrel hurts foes this close, for this share of the barrel's HP. */
export const BLAST_RADIUS = 18;
export const BLAST_SHARE = 1;

export interface Gate {
  z: number;
  lane: number;
  kind: 'mult' | 'add' | 'sub';
  value: number;
  done: boolean;
  /** If true, shooting this gate raises its value (and can flip a red gate positive). */
  chargeable?: boolean;
  chargeAcc?: number;
  startValue?: number;
  /** Damage per point; grows with the battle so charging stays a commitment. */
  chargeCost?: number;
  maxValue?: number;
}
export type RewardKind = 'atk' | 'def' | 'recruit' | 'cap' | 'rapid' | 'shield';
export type FoeArchetype = 'soldier' | 'raider' | 'shield' | 'skirmisher' | 'boss';
export interface Foe {
  z: number;
  lane: number;
  maxHp: number;
  hp: number;
  atkMul: number;
  defMul: number;
  /** Gear tier, for drawing (atkMul also carries the archetype modifier). */
  tier?: number;
  alive: boolean;
  big: boolean; // part of the finale army
  archetype?: FoeArchetype;
  /** Hold mode: which charge this group belongs to, counted from 1. */
  wave?: number;
  /** A barrel: shoot it open to get this reward. It never moves or fights back. */
  reward?: { kind: RewardKind; amount: number };
}
export interface Level {
  battle: number;
  mode: Mode;
  elite?: boolean;
  /** Set on boss battles: who leads the finale army. */
  warlord?: WarlordId;
  length: number; // z of the finale army
  gates: Gate[];
  foes: Foe[];
  finale: Foe[];
  enemy: EnemySetup;
}
export interface Barrage {
  lanes: number[];
  timer: number;
  duration: number;
  /** Set on the first half of a double barrage. */
  followUp?: boolean;
}
export interface RunPopup {
  text: string;
  good: boolean;
  kind: 'gate' | 'pickup' | 'crash' | 'full' | 'rank' | 'wave';
}
export type Phase = 'run' | 'finale' | 'won' | 'lost';
export interface RunStats {
  gatesHit: number;
  barrelsBroken: number;
  spoilsGained: number;
}
export interface RunState {
  level: Level;
  t: number;
  z: number;
  x: number;
  squad: Squad;
  shield: number; // temporary overshield HP that absorbs damage before units die
  acc: number; // fractional damage taken
  lost: number;
  stats: RunStats;
  skills: Record<SkillId, { cd: number; active: number }>;
  popups: RunPopup[];
  hits: { foe: Foe; dmg: number }[];
  gateHits: { gate: Gate; dmg: number; flipped: boolean }[];
  target: Foe | null;
  targetGate: Gate | null;
  barrage: Barrage | null;
  barrageCd: number;
  barrageEvent: 'warn' | 'hit' | 'dodged' | null;
  /** Seconds spent in the finale. */
  finaleT: number;
  /** Hold mode: the last wave that has started its charge. */
  wave: number;
  /** Seconds left of the dodge bonus from Outrider Drill. */
  fury: number;
  blasts: Foe[]; // barrels that exploded this step
  bossSummonCd: number;
  bossSummonsLeft: number;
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
/** A weapon barrel gives this much fire rate instead once the best weapon is in hand. */
export const MAXED_WEAPON_RATE = 0.15;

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
  if (r.kind === 'cap') return { title: `+${r.amount} Cap`, sub: 'leadership' };
  if (r.kind === 'rapid') return { title: 'Volley', sub: `+${Math.round(r.amount * 100)}% rate` };
  if (r.kind === 'shield') return { title: 'Aegis', sub: `blocks ${r.amount} hits` };
  if (r.kind === 'def') return { title: 'Armour', sub: `-${ARMOUR_CUT}% damage` };
  if (s.atkTier >= WEAPONS.length - 1) return { title: 'Volley', sub: `+${Math.round(MAXED_WEAPON_RATE * 100)}% rate` };
  const next = weaponAt(s.atkTier + 1);
  return { title: next.name, sub: next.trait.short };
}

/** Damage taken shrinks with armour tiers. */
export const ARMOUR_STEP = 0.89; // each tier lets through this share of what the last one did
/** The damage cut of one armour tier, in percent, for labels. */
export const ARMOUR_CUT = Math.round((1 - ARMOUR_STEP) * 100);
export const DEF_FACTOR = (tier: number): number => (10 / (10 + SOLDIER_STATS.def)) * ARMOUR_STEP ** tier;

export function archetypeMods(a?: FoeArchetype) {
  if (a === 'raider') return { speedMul: 1.45, defMul: 0.8, atkMul: 1.1, rangeBonus: -3, crashMul: 1.3 };
  if (a === 'shield') return { speedMul: 0.72, defMul: 1.65, atkMul: 0.9, rangeBonus: 0, crashMul: 0.9 };
  if (a === 'skirmisher') return { speedMul: 0.95, defMul: 0.85, atkMul: 1.05, rangeBonus: 8, crashMul: 0.85 };
  if (a === 'boss') return { speedMul: 0, defMul: 1.25, atkMul: 1.1, rangeBonus: 6, crashMul: 1 };
  return { speedMul: 1, defMul: 1, atkMul: 1, rangeBonus: 0, crashMul: 1 };
}

export function makeFoe(z: number, lane: number, count: number, tier = 0, big = false, archetype: FoeArchetype = 'soldier'): Foe {
  const maxHp = count * SOLDIER_STATS.hp;
  const mods = archetypeMods(archetype);
  return {
    z,
    lane,
    maxHp,
    hp: maxHp,
    atkMul: (1 + TIER_STEP * tier) * mods.atkMul,
    defMul: (1 + TIER_STEP * tier) * mods.defMul,
    tier,
    alive: count > 0,
    big,
    archetype,
  };
}

export const FINALE_BASE = 190;
export const FINALE_PER_BATTLE = 120;
export const FINALE_RAMP = 60;
/** Past the campaign, each battle's army also multiplies: a legion at the top rank grows fast. */
export const ENDLESS_GROWTH = 1.1;
/** Battle 3 is the first real test of the carried-over army, so it gets extra foes. */
export const BATTLE_3_EXTRA = 170;
export const BOSS_COUNT_MUL = 1.05;

export function generateEnemy(battle: number): EnemySetup {
  const n = battle - 1;
  const extra = battle === 3 ? BATTLE_3_EXTRA : 0;
  const base = FINALE_BASE + FINALE_PER_BATTLE * n + FINALE_RAMP * n * n + extra;
  return { count: Math.round(base * ENDLESS_GROWTH ** Math.max(0, battle - 5)), tier: Math.floor(n / 2) };
}

/** Size growth per battle of the foe groups on the road, so a bigger legion still has to fight them. */
export const FOE_GROWTH = 7;
/** How much bigger + gates get per battle. Slower than the cap grows, so a legion fills up late in a battle. */
export const ADD_GROWTH = 0.2;
export const GATE_ROWS = 7;
export const FIRST_ROW_Z = 30;
export const ROW_GAP = 35;

export interface LevelOpts {
  elite?: boolean;
  boss?: boolean;
  hard?: boolean;
  /** Force a Warlord on a boss battle instead of the seed's pick. */
  warlord?: WarlordId;
}

/** The scouted size of the finale army, also shown on the campaign map. */
export function enemySetup(battle: number, opts?: LevelOpts): EnemySetup {
  const base = generateEnemy(battle);
  const mul = (opts?.hard ? 1.2 : 1) * (opts?.elite ? 1.25 : 1) * (opts?.boss ? BOSS_COUNT_MUL : 1);
  return { count: Math.round(base.count * mul), tier: base.tier };
}

export function generateLevel(battle: number, seed: number, mode: Mode = 'march', opts?: LevelOpts): Level {
  const rnd = mulberry32(seed * 7919 + battle);
  const archRnd = mulberry32(seed * 3571 + battle * 101);
  const gates: Gate[] = [];
  const foes: Foe[] = [];
  const addBase = Math.round(10 * (1 + ADD_GROWTH * (battle - 1)));
  const foeBase = 5 + FOE_GROWTH * (battle - 1) + (opts?.elite ? 2 : 0) + (opts?.hard ? 1 : 0);
  const foeTier = Math.floor((battle - 1) / 2);
  // Rows that hold a small monster group in one lane instead of a gate.
  const foeRows = new Set<number>([1, 3, 5]);
  const multRow = rnd() < 0.5 ? 3 : 4;
  const scale = 1 + 0.25 * (battle - 1);
  let choice = 0;

  const pickArchetype = (row: number): FoeArchetype => {
    if (battle === 1 && row < 3) return 'soldier';
    const roll = archRnd();
    if (roll < 0.22) return 'raider';
    if (roll < 0.4) return 'shield';
    if (battle >= 2 && roll < 0.55) return 'skirmisher';
    return 'soldier';
  };

  for (let r = 0; r < GATE_ROWS; r++) {
    const z = FIRST_ROW_Z + r * ROW_GAP;
    const blockedLane = foeRows.has(r) ? Math.floor(rnd() * 3) : -1;
    const rowGates: Gate[] = [];
    for (let lane = 0; lane < 3; lane++) {
      if (lane === blockedLane) {
        foes.push(makeFoe(z, lane, Math.max(3, foeBase - 2 + 2 * r), foeTier, false, pickArchetype(r)));
        continue;
      }
      const roll = rnd();
      let kind: Gate['kind'] = 'add';
      let value = addBase;
      if (roll < 0.34) {
        value = Math.round(addBase * 1.6);
      } else if (roll < 0.62) {
        kind = 'sub';
        value = Math.round(addBase * 0.9);
      }
      rowGates.push({ z, lane, kind, value, done: false });
    }
    // At most one ×2 gate per battle (on row 3 or 4), so + gates and spoils matter all run.
    if (r === multRow && rowGates.length > 0) {
      const pick = rowGates[Math.floor(rnd() * rowGates.length)];
      pick.kind = 'mult';
      // Doubling a carried-over legion would fill it in one step.
      pick.value = battle === 1 ? 2 : 1.5;
    }
    // Never a row of only bad gates.
    if (rowGates.length > 0 && rowGates.every((g) => g.kind === 'sub')) {
      rowGates[0].kind = 'add';
      rowGates[0].value = addBase;
    }
    if (r === 2 || r === 5) {
      const sub = rowGates.find((g) => g.kind === 'sub');
      if (sub) {
        makeChargeable(sub, rowGates, battle);
      }
    }
    gates.push(...rowGates);
    // Guarded gates: the juiciest gate of some rows has a foe group standing clearly in front of it.
    if (r === 2 || r === multRow || r === 6) {
      const best = rowGates.find((g) => g.kind === 'mult') ?? rowGates.find((g) => g.kind === 'add');
      if (best) foes.push(makeFoe(z - 11, best.lane, Math.max(3, foeBase - 1 + 2 * r), foeTier, false, pickArchetype(r)));
    }
    if (r < GATE_ROWS - 1) {
      const midZ = z + ROW_GAP * 0.56;
      let foeLane = blockedLane >= 0 ? blockedLane : Math.floor(rnd() * 3);
      if (r % 2 === 0) {
        // A trade-off: cheap recruits in one lane, expensive gear in another. You only have time for one.
        const lanes = shuffle([0, 1, 2], rnd);
        const idx = choice++;
        let gear: RewardKind;
        let gearAmt = 1;
        let gearHp = Math.round(40 * scale);
        // A new weapon is a new troop rank, so barrels offer one every other battle.
        const weaponBattle = battle % 2 === 1;
        if (idx === 0 && weaponBattle) {
          gear = 'atk';
        } else if (idx === 1) {
          gear = 'def';
        } else {
          const extras: RewardKind[] = ['rapid', 'cap', 'shield'];
          gear = extras[Math.floor(rnd() * extras.length)];
          if (gear === 'rapid') {
            gearAmt = 0.15;
            gearHp = Math.round(36 * scale);
          } else if (gear === 'cap') {
            gearAmt = 20 + 5 * (battle - 1);
            gearHp = Math.round(32 * scale);
          } else if (gear === 'shield') {
            gearAmt = 10 + 4 * (battle - 1);
            gearHp = Math.round(28 * scale);
          }
        }
        foes.push(makeBarrel(midZ + 3, lanes[0], Math.round(12 * scale), 'recruit', 8 + 4 * (battle - 1)));
        foes.push(makeBarrel(midZ + 3, lanes[1], gearHp, gear, gearAmt));
        foeLane = lanes[2];
      }
      // Foes between the gate rows: fight them while you line up for the next gates.
      foes.push(makeFoe(midZ, foeLane, Math.max(3, foeBase + 2 * r - 1), foeTier, false, pickArchetype(r)));
    }
  }
  const length = FIRST_ROW_Z + (GATE_ROWS - 1) * ROW_GAP + 45;
  if (mode === 'hold') {
    // You cannot run at the enemy here, so they come at you: waves of two groups that leave one lane open.
    // Own random stream, so the rest of the road is the same as in a march.
    const waveRnd = mulberry32(seed * 5477 + battle * 31);
    HOLD_WAVE_ROWS.forEach((r, i) => {
      const z = FIRST_ROW_Z + (r + 0.56) * ROW_GAP;
      const count = foeBase + 2 * r - 1;
      const add = (lane: number, dz: number, share: number) => {
        const f = makeFoe(z + dz, lane, Math.max(3, Math.round(count * share)), foeTier, false, pickArchetype(r));
        f.wave = i + 1;
        foes.push(f);
      };
      const first = foes.find((f) => !f.reward && f.z === z);
      const others = shuffle([0, 1, 2].filter((l) => l !== first?.lane), waveRnd);
      if (first) first.wave = i + 1;
      else add(others.pop() as number, 0, 1);
      // The second group trails the first, so there is time to break one and turn to the other.
      add(others[0], 9, 0.7);
    });
  }
  const enemy = enemySetup(battle, opts);
  // The finale army stands in three groups, one per lane; one lane holds half of it.
  const weights = shuffle([0.5, 0.25, 0.25], rnd);
  const shares = weights.map((w) => Math.round(enemy.count * w));
  shares[2] += enemy.count - shares.reduce((x, y) => x + y, 0);
  const finale = shares.map((n, lane) => makeFoe(length, lane, n, enemy.tier, true, opts?.boss && weights[lane] === 0.5 ? 'boss' : 'soldier'));
  return { battle, mode, elite: !!opts?.elite, warlord: opts?.boss ? opts.warlord ?? warlordFor(battle, seed) : undefined, length, gates, foes, finale, enemy };
}

const barricade = (squad: Squad): number => Math.max(6, Math.round(squad.count * 0.09));

/** Rows after which a hold battle sends a wave; the last one fills the wait before the finale army. */
export const HOLD_WAVE_ROWS = [1, 3, 5, 6];
export const HOLD_WAVES = HOLD_WAVE_ROWS.length;

/**
 * Damage per point of charge. Fitted to what carried-over armies deal on the way in, so a typical legion
 * needs a bit over half of the approach to fill a gate, in every battle and early or late on the road.
 */
export function chargeCost(battle: number, z: number): number {
  const row = (z - FIRST_ROW_Z) / ROW_GAP;
  return Math.round(16 * battle ** 1.65 * (0.6 + 0.2 * row));
}

/** `row` is every gate in the same row: the prize is set against the best of them. */
function makeChargeable(g: Gate, row: Gate[], battle: number): void {
  if (g.chargeable) return;
  const best = Math.max(g.value, ...row.filter((o) => o !== g && o.kind === 'add').map((o) => o.value));
  const maxValue = Math.round(best * CHARGE_PRIZE);
  g.chargeCost = chargeCost(battle, g.z);
  g.chargeable = true;
  g.chargeAcc = 0;
  g.startValue = -g.value;
  g.maxValue = maxValue;
}

/** The Warlord leading this level, or null outside boss battles. */
export function levelWarlord(level: Level): WarlordSpec | null {
  return level.warlord ? WARLORDS[level.warlord] : null;
}

export function startRun(level: Level, squad: Squad): RunState {
  const summon = levelWarlord(level)?.summon;
  const startShieldHits = (squad.heroId === 'vanguard' ? 8 : 0) + (hasPerk(squad, 'aegis_start') ? barricade(squad) : 0);
  if (hasPerk(squad, 'gate_sniper')) {
    for (const g of level.gates) if (g.kind === 'sub') makeChargeable(g, level.gates.filter((o) => o.z === g.z), level.battle);
  }
  return {
    level,
    t: 0,
    z: 0,
    x: 0,
    squad,
    shield: startShieldHits * SOLDIER_STATS.hp,
    acc: 0,
    lost: 0,
    stats: { gatesHit: 0, barrelsBroken: 0, spoilsGained: 0 },
    skills: { cry: { cd: 0, active: 0 }, wall: { cd: 0, active: 0 } },
    popups: [],
    hits: [],
    gateHits: [],
    target: null,
    targetGate: null,
    barrage: null,
    barrageCd: 3.2,
    barrageEvent: null,
    finaleT: 0,
    wave: 0,
    fury: 0,
    blasts: [],
    bossSummonCd: summon?.first ?? 0,
    bossSummonsLeft: summon?.waves ?? 0,
    phase: 'run',
    finished: false,
    won: false,
  };
}

/** The gate as this squad gets it: perks can raise the value of + gates. */
export function effectiveGate(g: Gate, squad: Squad): Gate {
  return g.kind === 'add' && hasPerk(squad, 'gate_bonus') ? { ...g, value: Math.round(g.value * 1.3) } : g;
}

/** What a chargeable gate gives this squad when fully charged. */
export function chargePrize(g: Gate, squad: Squad): number {
  return effectiveGate({ ...g, kind: 'add', value: g.maxValue ?? 99 }, squad).value;
}

export function gateLabel(g: Gate): string {
  return g.kind === 'mult' ? `×${g.value}` : g.kind === 'add' ? `+${g.value}` : `−${g.value}`;
}

/** Apply a gate to the squad size, never past capacity. Returns the net change. */
export function applyGate(count: number, g: Gate, cap = Infinity): { count: number; delta: number; capped: boolean } {
  if (g.kind === 'sub') {
    const next = Math.max(0, count - g.value);
    return { count: next, delta: next - count, capped: false };
  }
  const want = (g.kind === 'mult' ? Math.round(count * g.value) : count + g.value) - count;
  const room = Math.max(0, cap - count);
  const gain = Math.min(want, room);
  return { count: count + gain, delta: gain, capped: gain < want };
}

/** 0..1 progress toward the finale, for the HUD. */
export function runProgress(s: RunState): number {
  const total = Math.max(1, s.level.length - FINALE_GAP);
  if (s.level.mode === 'hold') {
    if (s.level.finale.length === 0) return 0;
    return Math.max(0, Math.min(1, 1 - (s.level.finale[0].z - FINALE_GAP) / total));
  }
  return Math.max(0, Math.min(1, s.z / total));
}

export function activateSkill(s: RunState, id: SkillId): boolean {
  const k = s.skills[id];
  if (s.finished || k.cd > 0) return false;
  const spec = skillSpec(s.squad.heroId, id);
  k.active = spec.duration;
  k.cd = spec.cooldown;
  if (id === 'wall' && s.squad.heroId === 'vanguard') {
    s.shield += 6 * SOLDIER_STATS.hp;
  }
  return true;
}

function allFoes(s: RunState): Foe[] {
  return [...s.level.foes, ...s.level.finale];
}

/** How far ahead this squad can shoot. */
export function squadRange(squad: Squad): number {
  return weaponAt(squad.atkTier).range + (squad.heroId === 'ranger' ? 3 : 0) + (hasPerk(squad, 'long_shot') ? 8 : 0);
}

/** Squad damage per second before anything about the target counts. */
function baseDps(s: RunState): number {
  let d = s.squad.count * SOLDIER_STATS.atk * weaponAt(s.squad.atkTier).mul * (s.squad.fireRate ?? 1) * DPS_SCALE * SQUAD_DPS_BONUS;
  if (hasPerk(s.squad, 'long_shot')) d *= 1.12;
  if (s.fury > 0) d *= FURY_MUL;
  if (s.skills.cry.active > 0) {
    d *= s.squad.heroId === 'engineer' ? 1.75 : s.squad.heroId === 'ranger' ? 1.3 : s.squad.heroId === 'charioteer' ? 1.5 : 1.4;
  }
  return d;
}

/** Is this the Ironwall's group, still covered by a standing flank? */
export function isWarded(s: RunState, foe: Foe): boolean {
  return foe.archetype === 'boss' && foe.alive && !!levelWarlord(s.level)?.ward && s.level.finale.some((f) => f !== foe && f.alive);
}

/** Damage per second the squad deals to one foe. */
export function squadDps(s: RunState, foe: Foe): number {
  let d = baseDps(s);
  if (!foe.reward) {
    const def = s.squad.atkTier >= ELITE_TIER ? Math.min(1, foe.defMul) : foe.defMul;
    d *= 10 / (10 + SOLDIER_STATS.def * def);
    if (isWarded(s, foe)) d *= levelWarlord(s.level)?.ward ?? 1;
  } else {
    if (s.squad.heroId === 'ranger') d *= 1.15;
    if (s.squad.heroId === 'engineer') d *= 1.3;
    if (hasPerk(s.squad, 'barrel_breaker')) d *= 2;
  }
  if (s.phase === 'finale' || foe.big) {
    if (s.squad.heroId === 'charioteer') d *= 1.25;
    if (hasPerk(s.squad, 'finale_fury')) d *= 1.2;
  }
  return d;
}

/** Damage per second the squad deals when shooting a chargeable gate. */
export function gateDps(s: RunState): number {
  let d = baseDps(s);
  if (s.squad.heroId === 'engineer') d *= 1.3;
  if (hasPerk(s.squad, 'gate_sniper')) d *= 1.6;
  return d;
}

function incomingMitigation(s: RunState): number {
  let m = 1;
  if (s.skills.wall.active > 0) m *= s.squad.heroId === 'vanguard' ? 0.45 : 0.6;
  if (s.skills.cry.active > 0 && s.squad.heroId === 'charioteer') m *= 0.7;
  if (s.squad.atkTier >= ELITE_TIER) m *= 0.8;
  return m;
}

/** Damage per second one foe group deals to the squad. */
export function foeDps(s: RunState, foe: Foe): number {
  return foeCount(foe) * SOLDIER_STATS.atk * foe.atkMul * DPS_SCALE * DEF_FACTOR(s.squad.defTier) * incomingMitigation(s);
}

function damageSquad(s: RunState, dmg: number): void {
  if (s.squad.count <= 0 || dmg <= 0) return;
  let rem = dmg;
  if (s.shield > 0) {
    const blocked = Math.min(s.shield, rem);
    s.shield -= blocked;
    rem -= blocked;
    if (rem <= 0) return;
  }
  s.acc += rem;
  while (s.acc >= SOLDIER_STATS.hp && s.squad.count > 0) {
    s.acc -= SOLDIER_STATS.hp;
    s.squad.count -= 1;
    s.lost += 1;
  }
  if (s.squad.count === 0) s.acc = 0;
}

/** Auto-fire picks the nearest target ahead in your lane, preferring targets directly in your lane over off-lane ones. */
function nearestTarget(s: RunState): { foe: Foe | null; score: number } {
  const maxRange = squadRange(s.squad);
  let best: Foe | null = null;
  let bestScore = Infinity;
  for (const f of allFoes(s)) {
    if (!f.alive) continue;
    const d = f.z - s.z;
    if (d <= 0 || d > maxRange) continue;
    const dx = Math.abs(LANES[f.lane] - s.x);
    if (dx > FIRE_WIDTH) continue;
    // Shoot whatever is physically nearest in your lane so shots never pass through a barrel to hit a farther foe.
    const score = d + (dx > LANE_HALF ? 100 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return { foe: best, score: bestScore };
}

function nearestChargeGate(s: RunState): { gate: Gate | null; score: number } {
  const maxRange = squadRange(s.squad);
  let best: Gate | null = null;
  let bestScore = Infinity;
  for (const g of s.level.gates) {
    if (g.done || !g.chargeable) continue;
    if (g.kind !== 'sub' && g.value >= (g.maxValue ?? 99)) continue;
    const d = g.z - s.z;
    if (d <= 0 || d > maxRange) continue;
    const dx = Math.abs(LANES[g.lane] - s.x);
    if (dx > FIRE_WIDTH) continue;
    const score = d + (dx > LANE_HALF ? 100 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = g;
    }
  }
  return { gate: best, score: bestScore };
}

/** Press Gang: recruits the legion has no room for become Aegis instead. */
function spillToAegis(s: RunState, extra: number): void {
  if (extra <= 0 || !hasPerk(s.squad, 'spoils_master')) return;
  s.shield += extra * SOLDIER_STATS.hp;
  s.popups.push({ text: `Aegis +${extra}`, good: true, kind: 'pickup' });
}

/** Spoils for beating a foe group before the finale. */
function collectSpoils(s: RunState, foe: Foe): void {
  if (foe.big) return;
  const rate = (s.squad.heroId === 'charioteer' ? 0.6 : SPOILS_RATE) + (hasPerk(s.squad, 'spoils_master') ? 0.3 : 0);
  const n = Math.max(2, Math.round((foe.maxHp / SOLDIER_STATS.hp) * rate));
  const a = applyGate(s.squad.count, { z: 0, lane: 0, kind: 'add', value: n, done: true }, s.squad.cap);
  s.squad.count = a.count;
  if (a.delta > 0) {
    s.stats.spoilsGained += a.delta;
    s.popups.push({ text: `+${a.delta} joined`, good: true, kind: 'pickup' });
  }
  spillToAegis(s, n - a.delta);
}

function addFireRate(s: RunState, amount: number): void {
  s.squad.fireRate = Math.round(((s.squad.fireRate ?? 1) + amount) * 100) / 100;
  s.popups.push({ text: `Volley +${Math.round(amount * 100)}%`, good: true, kind: 'pickup' });
}

function collectReward(s: RunState, barrel: Foe): void {
  const r = barrel.reward;
  if (!r) return;
  s.stats.barrelsBroken += 1;
  if (r.kind === 'atk') {
    if (s.squad.atkTier >= WEAPONS.length - 1) {
      addFireRate(s, MAXED_WEAPON_RATE);
    } else {
      s.squad.atkTier += 1;
      const w = weaponAt(s.squad.atkTier);
      s.popups.push({ text: `${w.unitName}: ${w.trait.name}!`, good: true, kind: 'rank' });
    }
  } else if (r.kind === 'def') {
    s.squad.defTier += 1;
    s.popups.push({ text: 'Armour +1', good: true, kind: 'pickup' });
  } else if (r.kind === 'cap') {
    s.squad.cap += r.amount;
    s.popups.push({ text: `+${r.amount} capacity`, good: true, kind: 'pickup' });
  } else if (r.kind === 'rapid') {
    addFireRate(s, r.amount);
  } else if (r.kind === 'shield') {
    s.shield += r.amount * SOLDIER_STATS.hp;
    s.popups.push({ text: `Aegis +${r.amount}`, good: true, kind: 'pickup' });
  } else {
    const a = applyGate(s.squad.count, { z: 0, lane: 0, kind: 'add', value: r.amount, done: true }, s.squad.cap);
    s.squad.count = a.count;
    if (a.delta > 0) s.popups.push({ text: `+${a.delta} soldiers`, good: true, kind: 'pickup' });
    if (a.capped && !hasPerk(s.squad, 'spoils_master')) s.popups.push({ text: 'Legion full', good: false, kind: 'full' });
    spillToAegis(s, r.amount - a.delta);
  }
  const bonusAegis = (s.squad.heroId === 'engineer' ? 3 : 0) + (hasPerk(s.squad, 'war_chest') ? 6 : 0);
  if (bonusAegis > 0) s.shield += bonusAegis * SOLDIER_STATS.hp;
  if (hasPerk(s.squad, 'barrel_breaker')) {
    s.blasts.push(barrel);
    for (const f of allFoes(s)) {
      if (f.alive && !f.reward && Math.abs(f.z - barrel.z) <= BLAST_RADIUS) damageFoe(s, f, barrel.maxHp * BLAST_SHARE);
    }
  }
}

/** Hurt a foe group or barrel, and pay out if that finishes it. */
function damageFoe(s: RunState, foe: Foe, amount: number): void {
  const dmg = Math.min(foe.hp, amount);
  foe.hp -= dmg;
  s.hits.push({ foe, dmg });
  if (foe.hp > 0) return;
  foe.alive = false;
  if (foe.reward) collectReward(s, foe);
  else collectSpoils(s, foe);
}

/** The troop ranks' extra hits: through to the next group in the lane, and into the other lanes. */
function secondaryHits(s: RunState, target: Foe, dt: number): void {
  if (target.reward || s.squad.atkTier < PIERCE_TIER) return;
  const range = squadRange(s.squad);
  const nearestIn = (lane: number): Foe | null => {
    let best: Foe | null = null;
    for (const f of allFoes(s)) {
      if (!f.alive || f.reward || f === target || f.lane !== lane || f.z <= s.z || f.z - s.z > range) continue;
      if (!best || f.z < best.z) best = f;
    }
    return best;
  };
  for (let lane = 0; lane < LANES.length; lane++) {
    if (lane !== target.lane && s.squad.atkTier < RAIN_TIER) continue;
    const f = nearestIn(lane);
    if (f) damageFoe(s, f, squadDps(s, f) * (lane === target.lane ? PIERCE_SHARE : RAIN_SHARE) * dt);
  }
}

export function advanceRun(s: RunState, dt: number, targetX: number, steerScale = 1): void {
  if (s.finished) return;
  s.t += dt;
  const tx = Math.max(-X_LIMIT, Math.min(X_LIMIT, targetX));
  const steerBonus = (s.squad.heroId === 'charioteer' ? 1.25 : 1) * (hasPerk(s.squad, 'fleet_foot') ? 1.35 : 1);
  const maxStep = STEER_SPEED * steerBonus * dt * steerScale;
  s.x += Math.max(-maxStep, Math.min(maxStep, tx - s.x));
  s.popups = [];
  s.hits = [];
  s.gateHits = [];
  s.blasts = [];
  s.fury = Math.max(0, s.fury - dt);
  if (s.phase === 'finale') s.finaleT += dt;
  s.barrageEvent = null;

  const hold = s.level.mode === 'hold';
  const before = s.phase;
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
      if (s.level.finale.length > 0 && s.level.finale[0].z <= FINALE_GAP) {
        for (const f of s.level.finale) f.z = FINALE_GAP;
        s.phase = 'finale';
      }
    }
  }

  if (before === 'run' && s.phase === 'finale' && hasPerk(s.squad, 'aegis_start')) {
    const n = barricade(s.squad);
    s.shield += n * SOLDIER_STATS.hp;
    s.popups.push({ text: `Barricade +${n} Aegis`, good: true, kind: 'pickup' });
  }

  for (const g of s.level.gates) {
    if (g.done || g.z > s.z) continue;
    g.done = true;
    if (Math.abs(s.x - LANES[g.lane]) <= LANE_HALF) {
      s.stats.gatesHit += 1;
      const a = applyGate(s.squad.count, effectiveGate(g, s.squad), s.squad.cap);
      s.squad.count = a.count;
      if (a.delta < 0) s.lost -= a.delta;
      if (a.delta !== 0 || !a.capped) {
        const sign = a.delta >= 0 ? '+' : '';
        s.popups.push({ text: `${sign}${a.delta} soldiers`, good: a.delta >= 0, kind: 'gate' });
      }
      if (a.capped) s.popups.push({ text: 'Legion full', good: false, kind: 'full' });
    }
  }
  // En-route foes walk toward the squad; the ones that reach it in its lane crash into it.
  const wake = hold ? HOLD_WAKE : FOE_WAKE;
  for (const f of s.level.foes) {
    if (f.alive && !f.reward && f.z - s.z <= wake) {
      if (f.wave && f.wave > s.wave) {
        s.wave = f.wave;
        s.popups.push({ text: f.wave === HOLD_WAVES ? 'Last wave!' : `Wave ${f.wave} of ${HOLD_WAVES}`, good: false, kind: 'wave' });
      }
      f.z -= (FOE_SPEED + (hold ? HOLD_CHARGE : 0)) * archetypeMods(f.archetype).speedMul * dt;
    }
  }
  for (const f of s.level.foes) {
    if (!f.alive || f.reward || f.z > s.z) continue;
    f.alive = false;
    if (Math.abs(LANES[f.lane] - s.x) <= LANE_HALF) {
      const before = s.squad.count;
      const shielded = s.shield > 0;
      const crashMul = (s.squad.heroId === 'vanguard' ? 0.8 : 1) * archetypeMods(f.archetype).crashMul * (s.squad.atkTier >= BRACE_TIER ? 0.5 : 1) * incomingMitigation(s);
      damageSquad(s, f.hp * 0.6 * DEF_FACTOR(s.squad.defTier) * crashMul);
      const lost = before - s.squad.count;
      if (lost > 0) s.popups.push({ text: `-${lost} crashed`, good: false, kind: 'crash' });
      else if (shielded) s.popups.push({ text: 'Crash blocked', good: true, kind: 'pickup' });
    }
  }

  const wasWarded = s.level.finale.some((f) => isWarded(s, f));
  // Squad fires at the nearest foe or chargeable gate in its lane; foes in range shoot back.
  const bestFoe = nearestTarget(s);
  const bestGate = nearestChargeGate(s);
  if (bestGate.gate && bestGate.score < bestFoe.score) {
    s.target = null;
    s.targetGate = bestGate.gate;
    const g = bestGate.gate;
    const dmg = gateDps(s) * dt;
    g.chargeAcc = (g.chargeAcc ?? 0) + dmg;
    let flipped = false;
    const cost = g.chargeCost ?? GATE_CHARGE_HP;
    while (g.chargeAcc >= cost) {
      g.chargeAcc -= cost;
      if (g.kind === 'sub') {
        g.value -= 1;
        if (g.value <= 0) {
          g.kind = 'add';
          g.value = 1;
          flipped = true;
          s.popups.push({ text: 'Gate flipped!', good: true, kind: 'pickup' });
        }
      } else if (g.value < (g.maxValue ?? 99)) {
        g.value += 1;
      }
    }
    s.gateHits.push({ gate: g, dmg, flipped });
  } else {
    s.targetGate = null;
    s.target = bestFoe.foe;
    if (s.target) {
      const t = s.target;
      secondaryHits(s, t, dt);
      damageFoe(s, t, squadDps(s, t) * dt);
    }
  }
  if (wasWarded && s.level.finale.some((f) => f.alive && f.archetype === 'boss' && !isWarded(s, f))) {
    s.popups.push({ text: 'Shield wall broken!', good: true, kind: 'pickup' });
  }
  let incoming = 0;
  for (const f of allFoes(s)) {
    if (!f.alive || f.reward) continue;
    const d = f.z - s.z;
    const range = FOE_RANGE + archetypeMods(f.archetype).rangeBonus;
    if (d < 0 || d > range) continue;
    if (Math.abs(LANES[f.lane] - s.x) > FOE_WIDTH) continue;
    incoming += foeDps(s, f) * dt;
  }
  if (incoming > 0) damageSquad(s, incoming);

  // Active finale: telegraphed lane barrages and (for Warlords) reinforcements.
  if (s.phase === 'finale' && s.level.finale.some((f) => f.alive)) {
    const lord = levelWarlord(s.level);
    if (s.barrage) {
      s.barrage.timer -= dt;
      if (s.barrage.timer <= 0) {
        const hit = s.barrage.lanes.some((l) => Math.abs(LANES[l] - s.x) <= LANE_HALF);
        if (hit) {
          const before = s.squad.count;
          const burstDmg = (8 + s.level.battle * 3) * SOLDIER_STATS.hp * 0.45 * (lord?.barrage.dmgMul ?? 1) * DEF_FACTOR(s.squad.defTier) * incomingMitigation(s);
          damageSquad(s, burstDmg);
          const lost = before - s.squad.count;
          if (lost > 0) s.popups.push({ text: `-${lost} barrage`, good: false, kind: 'crash' });
          else s.popups.push({ text: 'Barrage blocked', good: true, kind: 'pickup' });
          s.barrageEvent = 'hit';
        } else {
          s.barrageEvent = 'dodged';
          if (hasPerk(s.squad, 'fleet_foot')) {
            s.fury = FURY_TIME;
            s.popups.push({ text: 'Dodged! +50% damage', good: true, kind: 'pickup' });
          }
        }
        const next = s.barrage.followUp ? lord?.barrage.followUp : undefined;
        if (next) {
          // The safe lane always moves, so standing still never dodges both halves.
          const safe = [0, 1, 2].find((l) => !s.barrage?.lanes.includes(l)) ?? 1;
          const nextSafe = (safe + 1 + (Math.floor(s.t * 100) % 2)) % 3;
          s.barrage = { lanes: [0, 1, 2].filter((l) => l !== nextSafe), timer: next, duration: next };
        } else {
          s.barrage = null;
        }
      }
    } else {
      s.barrageCd -= dt;
      if (s.barrageCd <= 0) {
        const seedIdx = Math.floor(s.t * 100) + s.level.battle * 13;
        const safeLane = Math.abs(seedIdx) % 3;
        const allLanes = [0, 1, 2].filter((l) => l !== safeLane);
        let lanes = [allLanes[Math.abs(seedIdx >> 2) % allLanes.length]];
        if (lord?.barrage.pattern === 'spread') lanes = allLanes;
        else if (lord) lanes = [[0, 1, 2].reduce((a, b) => (Math.abs(LANES[b] - s.x) < Math.abs(LANES[a] - s.x) ? b : a))];
        const warn = lord?.barrage.warn ?? 1.65;
        s.barrage = { lanes, timer: warn, duration: warn, followUp: !!lord?.barrage.followUp };
        s.barrageEvent = 'warn';
        s.barrageCd = lord?.barrage.pause ?? 5.6;
      }
    }
    if (lord?.summon && s.bossSummonsLeft > 0) {
      s.bossSummonCd -= dt;
      if (s.bossSummonCd <= 0) {
        const lane = (Math.floor(s.t * 10) + s.bossSummonsLeft) % 3;
        s.level.foes.push(makeFoe(s.z + 24, lane, 4 + s.level.battle, Math.floor((s.level.battle - 1) / 2), false, lord.summon.archetype));
        s.bossSummonsLeft -= 1;
        s.bossSummonCd = lord.summon.every;
      }
    }
  } else {
    s.barrage = null;
  }

  const cdRate = hasPerk(s.squad, 'quick_orders') ? 1.3 : 1;
  for (const id of ['cry', 'wall'] as SkillId[]) {
    const k = s.skills[id];
    k.cd = Math.max(0, k.cd - dt * cdRate);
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

/** What a chargeable gate should be worth after shooting at it all the way in. */
function chargedGate(s: RunState, g: Gate): Gate {
  if (!g.chargeable || g.kind !== 'sub') return g;
  const speed = s.level.mode === 'hold' ? HOLD_SCROLL : RUN_SPEED;
  const value = Math.min(g.maxValue ?? 99, -g.value + (gateDps(s) * squadRange(s.squad) * 0.6) / speed / (g.chargeCost ?? GATE_CHARGE_HP));
  return value > 0 ? { ...g, kind: 'add', value: Math.floor(value) } : { ...g, value: Math.ceil(-value) };
}

/** Lane choice policy that weighs gates and nearby gear/weapon barrels. */
export function barrelAwareLane(s: RunState, rowZ: number): number {
  const options = [0, 1, 2].map((lane) => {
    const g = s.level.gates.find((x) => x.z === rowZ && x.lane === lane);
    let score = g ? applyGate(s.squad.count, chargedGate(s, g), s.squad.cap).delta : 0;
    const barrel = s.level.foes.find((f) => f.alive && f.reward && f.lane === lane && f.z > s.z && f.z < rowZ + 22);
    if (barrel?.reward) {
      if (barrel.reward.kind === 'atk' || barrel.reward.kind === 'def') score += 18;
      else if (barrel.reward.kind === 'rapid' || barrel.reward.kind === 'shield') score += 12;
      else score += 6;
    }
    return { lane, score };
  });
  return options.sort((a, b) => b.score - a.score)[0].lane;
}

export type LanePicker = (s: RunState, rowZ: number) => number;

/** Headless play: pick lanes per gate row, auto-use skills, steer to the weakest group in the finale and dodge barrages. */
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
      let targetLane = alive ? alive.lane : 1;
      if (s.barrage && s.barrage.lanes.includes(targetLane)) {
        const safe = [0, 1, 2].filter((l) => !s.barrage!.lanes.includes(l));
        if (safe.length > 0) {
          targetLane = safe.sort((a, b) => Math.abs(LANES[a] - s.x) - Math.abs(LANES[b] - s.x))[0];
        }
      }
      aim = LANES[targetLane];
    }
    advanceRun(s, 1 / 30, aim);
  }
  return s;
}
