// Visual effects driven by simulation state: projectiles, particles, corpses, decals, and floating text.
import { type ProjStyle, type UnitType, SOLDIER, weaponAt } from './sim';
import { type Foe, type Gate, type RewardKind, type RunState, FOE_RANGE, FOE_WIDTH, LANES, archetypeMods, foeCount } from './run';
import { drawRewardIcon, drawSoldier } from './art';
import { sfx } from './audio';
import {
  type CrowdPoint,
  type RenderFxView,
  type Viewport,
  REWARD_COLORS,
  drawTargetMark,
  foeTier,
  groupLayout,
  halfW,
  proj,
  rand,
  soldierH,
  text,
  textWidth,
  unit,
} from './render';

export interface Particle {
  kind: 'spark' | 'puff' | 'confetti' | 'ring' | 'corpse' | 'decal' | 'icon' | 'chip';
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  max: number;
  size: number;
  color: string;
  wx?: number;
  wz?: number;
  type?: UnitType;
  enemy?: boolean;
  tier?: number;
  dir?: number;
  reward?: RewardKind;
}

export interface Proj {
  u: number;
  dur: number;
  type: ProjStyle;
  fromFoe: Foe | null;
  toFoe: Foe | null;
  toGate?: Gate | null;
  arc: number;
  jx: number;
  jd: number;
  jy: number;
}

export interface Floater {
  text: string;
  color: string;
  born: number;
  x: number;
  y: number;
  life: number;
  size: number;
  stack?: boolean;
}

export interface FxState extends RenderFxView {
  particles: Particle[];
  projs: Proj[];
  floaters: Floater[];
  /** The count each group or barrel had when its last damage number popped up. */
  foeShown: Map<Foe, number>;
  foeWasAlive: Map<Foe, boolean>;
  foeFlushAt: number;
  shake: number;
  prevTotal: number;
  shotAcc: number;
  foeShotAcc: number;
  dustAcc: number;
  lastLossText: number;
  prevPhase: RunState['phase'];
}

export function createFxState(): FxState {
  return {
    particles: [],
    projs: [],
    floaters: [],
    foeShown: new Map(),
    foeFlash: new Map(),
    foeRecoil: new Map(),
    gateFlash: new Map(),
    foeWasAlive: new Map(),
    foeFlushAt: 0,
    shake: 0,
    vignette: 0,
    crowdPop: 0,
    prevTotal: 0,
    shotAcc: 0,
    foeShotAcc: 0,
    dustAcc: 0,
    lastLossText: 0,
    prevPhase: 'run',
    finaleBannerUntil: 0,
    crowdPts: [] as CrowdPoint[],
  };
}

export function resetEffects(fx: FxState, run: RunState) {
  fx.particles = [];
  fx.projs = [];
  fx.floaters = [];
  fx.foeShown.clear();
  fx.foeFlash.clear();
  fx.foeRecoil.clear();
  fx.gateFlash.clear();
  fx.foeWasAlive.clear();
  fx.shake = 0;
  fx.vignette = 0;
  fx.crowdPop = 0;
  fx.shotAcc = 0;
  fx.foeShotAcc = 0;
  fx.prevPhase = 'run';
  fx.finaleBannerUntil = 0;
  fx.prevTotal = run.squad.count;
  for (const f of [...run.level.foes, ...run.level.finale]) fx.foeWasAlive.set(f, f.alive);
}

function foeScreen(vp: Viewport, run: RunState, fx: FxState, f: Foe) {
  const d = f.z - run.z + (fx.foeRecoil.get(f) ?? 0);
  return proj(vp.W, vp.H, LANES[f.lane], d);
}

function crowdWorldPoint(run: RunState, fx: FxState): { x: number; d: number } {
  if (fx.crowdPts.length === 0) return { x: run.x, d: 0 };
  const p = fx.crowdPts[Math.floor(Math.random() * fx.crowdPts.length)];
  return { x: p.x, d: p.d };
}

function crowdScreenPoint(vp: Viewport, run: RunState, fx: FxState): { x: number; y: number } {
  const w = crowdWorldPoint(run, fx);
  const pr = proj(vp.W, vp.H, w.x, w.d);
  return { x: pr.sx, y: pr.sy - soldierH(vp.W, vp.H) * 0.5 * pr.s };
}

export function burst(fx: FxState, x: number, y: number, color: string, n: number, speed: number, kind: Particle['kind'] = 'spark', size = 3) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.4 + Math.random());
    fx.particles.push({
      kind,
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - speed * 0.4,
      g: kind === 'puff' ? -20 : 520,
      life: rand(0.3, 0.7),
      max: 0.7,
      size: size * rand(0.7, 1.4),
      color,
    });
  }
}

function spawnCorpse(vp: Viewport, fx: FxState, wx: number, wz: number, type: UnitType, enemy: boolean, tier: number) {
  fx.particles.push({
    kind: 'corpse',
    x: 0,
    y: 0,
    vx: rand(-14, 14),
    vy: rand(60, 130),
    g: -520,
    life: 4.2,
    max: 4.2,
    size: 1,
    color: '#000',
    wx,
    wz,
    type,
    enemy,
    tier,
    dir: Math.random() < 0.5 ? -1 : 1,
  });
  if (Math.random() < 0.7) {
    fx.particles.push({
      kind: 'decal',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      g: 0,
      life: 7,
      max: 7,
      size: unit(vp.W, vp.H) * rand(0.012, 0.03),
      color: enemy ? '#c8402a' : '#2f3f7a',
      wx: wx + rand(-0.03, 0.03),
      wz: wz + rand(-0.3, 0.3),
    });
  }
}

export function processSimEvents(vp: Viewport, run: RunState, fx: FxState, dt: number, now: number) {
  const { W, H } = vp;
  const u = unit(W, H);
  const sh = soldierH(W, H);

  if (run.phase === 'finale' && fx.prevPhase !== 'finale') {
    if (run.level.warlord) sfx.bossHorn();
    else sfx.finale();
    fx.finaleBannerUntil = now + 2.2;
    fx.shake = Math.max(fx.shake, 0.3);
  }
  fx.prevPhase = run.phase;

  if (run.barrageEvent === 'warn') {
    sfx.barrageWarn();
  } else if (run.barrageEvent === 'hit') {
    sfx.barrageHit();
    fx.shake = Math.max(fx.shake, 0.85);
    fx.vignette = Math.max(fx.vignette, 0.42);
  }
  run.barrageEvent = null;

  const lead = proj(W, H, run.x, 1.2);
  for (const p of run.popups) {
    const rank = p.kind === 'rank';
    const wave = p.kind === 'wave';
    const big = rank || wave;
    const size = u * (big ? 0.05 : 0.04);
    const slot = Math.min(4, fx.floaters.filter((f) => f.stack && now - f.born < 1.1).length);
    fx.floaters.push({ text: p.text, color: p.good ? '#2d6a3a' : '#b8322e', born: now, x: big ? W / 2 : lead.sx, y: lead.sy - sh * (big ? 3.6 : 2.45) - slot * size * 1.35, life: rank ? 2.6 : 1.8, size, stack: true });
    if (p.kind === 'gate') {
      if (p.good) {
        sfx.gateGood();
        fx.crowdPop = 1;
        const col = '#9ec4f0';
        for (let i = 0; i < 28; i++) {
          fx.particles.push({ kind: 'confetti', x: lead.sx + rand(-1, 1) * u * 0.12, y: lead.sy - u * 0.05, vx: rand(-220, 220), vy: rand(-520, -180), g: 800, life: rand(0.5, 1), max: 1, size: u * 0.01, color: i % 3 === 0 ? '#f1d98a' : col });
        }
      } else {
        sfx.gateBad();
        fx.shake = Math.max(fx.shake, 0.35);
        fx.vignette = Math.max(fx.vignette, 0.25);
      }
    } else if (rank) {
      // A new kind of soldier: the biggest upgrade in a run gets the biggest moment.
      sfx.rankUp();
      fx.crowdPop = 1.6;
      fx.shake = Math.max(fx.shake, 0.3);
      const color = '#e8b94a';
      for (const [life, r] of [[0.6, 0.3], [0.9, 0.5]]) {
        fx.particles.push({ kind: 'ring', x: lead.sx, y: lead.sy - u * 0.05, vx: 0, vy: 0, g: 0, life, max: life, size: u * r, color });
      }
      burst(fx, lead.sx, lead.sy - sh, color, 40, 420);
    } else if (wave) {
      sfx.barrageWarn();
    } else if (p.kind === 'pickup') {
      sfx.pickup();
      burst(fx, lead.sx, lead.sy - sh, '#d99a1c', 22, 300);
    } else if (p.kind === 'crash') {
      sfx.crash();
      fx.shake = Math.max(fx.shake, 0.9);
      fx.vignette = Math.max(fx.vignette, 0.45);
      burst(fx, lead.sx, lead.sy - u * 0.05, '#b8322e', 24, 380);
    }
  }

  // Siege Bolts: the blast covers every lane, so draw it across the road.
  for (const b of run.blasts) {
    const p = proj(W, H, 0, b.z - run.z);
    fx.particles.push({ kind: 'ring', x: p.sx, y: p.sy, vx: 0, vy: 0, g: 0, life: 0.5, max: 0.5, size: halfW(W, H) * p.s * 1.1, color: '#e8a04a' });
    const at = proj(W, H, LANES[b.lane], b.z - run.z);
    burst(fx, at.sx, at.sy - sh * at.s * 0.5, '#e8703a', 24, 420 * Math.max(0.6, at.s));
    fx.shake = Math.max(fx.shake, 0.4);
  }
  run.blasts = [];

  // Pierce and Arrow Rain: send part of the shots at the groups that take the extra hits.
  const alsoHit = run.hits.map((h) => h.foe).filter((f) => f !== run.target && f.alive);

  // Gate hit feedback.
  for (const gh of run.gateHits) {
    if (gh.flipped) {
      sfx.gateFlip();
      const gp = proj(W, H, LANES[gh.gate.lane], gh.gate.z - run.z);
      burst(fx, gp.sx, gp.sy - sh * gp.s * 0.6, '#f1d98a', 18, 280);
    }
  }
  run.gateHits = [];

  const total = run.squad.count;
  if ((run.target || run.targetGate) && !run.finished && total > 0) {
    fx.shotAcc += dt * (14 + Math.min(80, total * 0.55)) * (run.squad.fireRate ?? 1);
    while (fx.shotAcc >= 1) {
      fx.shotAcc -= 1;
      const type = weaponAt(run.squad.atkTier).proj;
      const src = crowdWorldPoint(run, fx);
      const dur = type === 'arrow' ? 0.4 : type === 'javelin' ? 0.3 : type === 'stone' ? 0.24 : 0.34;
      fx.projs.push({
        u: 0,
        dur,
        type,
        fromFoe: null,
        toFoe: alsoHit.length > 0 && Math.random() < 0.4 ? alsoHit[Math.floor(Math.random() * alsoHit.length)] : run.target,
        toGate: run.targetGate,
        arc: type === 'arrow' ? 0.1 : type === 'stone' ? 0.06 : type === 'javelin' ? 0.035 : 0.02,
        jx: src.x - run.x,
        jd: src.d,
        jy: rand(-0.02, 0.02),
      });
      if (Math.random() < 0.25) {
        const sp = proj(W, H, src.x, src.d);
        burst(fx, sp.sx, sp.sy - sh * sp.s * 0.7, '#d99a1c', 2, 110, 'spark', 2.5);
      }
      sfx.shot(type);
    }
  } else {
    fx.shotAcc = 0;
  }

  const shooters: Foe[] = [];
  for (const f of [...run.level.foes, ...run.level.finale]) {
    const d = f.z - run.z;
    const range = FOE_RANGE + archetypeMods(f.archetype).rangeBonus;
    if (f.alive && !f.reward && d >= 0 && d <= range && Math.abs(LANES[f.lane] - run.x) <= FOE_WIDTH) shooters.push(f);
  }
  if (shooters.length > 0 && !run.finished) {
    fx.foeShotAcc += dt * 6 * shooters.length;
    while (fx.foeShotAcc >= 1) {
      fx.foeShotAcc -= 1;
      const f = shooters[Math.floor(Math.random() * shooters.length)];
      fx.projs.push({ u: 0, dur: 0.45, type: 'javelin', fromFoe: f, toFoe: null, arc: 0.03, jx: rand(-1, 1) * 0.08, jd: 0, jy: rand(-0.02, 0.02) });
    }
  } else {
    fx.foeShotAcc = 0;
  }

  for (const p of fx.projs) {
    p.u += dt / p.dur;
    if (p.u >= 1) {
      if (p.toFoe) {
        const to = foeScreen(vp, run, fx, p.toFoe);
        const sz = Math.max(0.5, to.s);
        const ix = to.sx + rand(-1, 1) * u * 0.035 * to.s;
        const iy = to.sy - sh * to.s * rand(0.2, 0.8);
        if (p.toFoe.reward) {
          burst(fx, ix, iy, '#b98048', 3, 200 * sz, 'chip', Math.max(2, 4 * sz));
          burst(fx, ix, iy, '#d99a1c', 2, 140 * sz, 'spark', 2.5);
        } else {
          burst(fx, ix, iy, '#d99a1c', 3, 170 * sz, 'spark', Math.max(2, 3.5 * sz));
          if (Math.random() < 0.4) burst(fx, ix, iy, '#8a1f1a', 2, 90 * sz, 'puff', Math.max(2, 3 * sz));
        }
        fx.foeFlash.set(p.toFoe, now + 0.07);
        fx.foeRecoil.set(p.toFoe, Math.min(p.toFoe.big ? 0.35 : 0.8, (fx.foeRecoil.get(p.toFoe) ?? 0) + (p.toFoe.big ? 0.05 : 0.14)));
        sfx.hit();
      } else if (p.toGate) {
        const gp = proj(W, H, LANES[p.toGate.lane], p.toGate.z - run.z);
        burst(fx, gp.sx + rand(-8, 8), gp.sy - sh * gp.s * 0.65, '#f1d98a', 2, 120 * Math.max(0.5, gp.s), 'spark', 2.2);
        fx.gateFlash.set(p.toGate, now + 0.06);
        sfx.hit();
      } else if (p.fromFoe) {
        const c = crowdScreenPoint(vp, run, fx);
        burst(fx, c.x, c.y, '#e8b0a0', 3, 130);
        fx.vignette = Math.max(fx.vignette, 0.1);
        fx.shake = Math.max(fx.shake, 0.1);
      }
    }
  }
  fx.projs = fx.projs.filter((p) => p.u < 1);
  for (const [f, v] of fx.foeRecoil) fx.foeRecoil.set(f, Math.max(0, v - dt * 1.4));

  const nowTotal = run.squad.count;
  if (nowTotal < fx.prevTotal) {
    const k = fx.prevTotal - nowTotal;
    for (let i = 0; i < Math.min(10, k); i++) {
      const w = crowdWorldPoint(run, fx);
      spawnCorpse(vp, fx, w.x, run.z + w.d, SOLDIER, false, run.squad.atkTier);
    }
    fx.vignette = Math.max(fx.vignette, Math.min(0.5, 0.1 + k * 0.03));
    if (now - fx.lastLossText > 0.3) {
      fx.lastLossText = now;
      const c = crowdScreenPoint(vp, run, fx);
      fx.floaters.push({ text: `-${k}`, color: '#b8322e', born: now, x: c.x + rand(-12, 12), y: c.y - sh * 0.6, life: 0.8, size: u * 0.032 });
    }
  }
  fx.prevTotal = nowTotal;

  for (const f of [...run.level.foes, ...run.level.finale]) {
    const was = fx.foeWasAlive.get(f) ?? f.alive;
    if (was && !f.alive && f.hp <= 0) {
      const p = foeScreen(vp, run, fx, f);
      if (f.reward) {
        burst(fx, p.sx, p.sy - u * 0.05 * p.s, '#b98048', 16, 380 * Math.max(0.6, p.s), 'chip', Math.max(3, 6 * p.s));
        burst(fx, p.sx, p.sy - u * 0.05 * p.s, '#d99a1c', 16, 320 * Math.max(0.6, p.s));
        burst(fx, p.sx, p.sy, '#a89a7a', 8, 120, 'puff', u * 0.012);
        const rewardColor = REWARD_COLORS[f.reward.kind];
        fx.particles.push({ kind: 'icon', x: p.sx, y: p.sy - u * 0.1 * p.s, vx: 0, vy: 0, g: 0, life: 0.7, max: 0.7, size: 1, color: rewardColor, reward: f.reward.kind });
        sfx.barrelBreak();
        fx.shake = Math.max(fx.shake, 0.2);
      } else {
        const cols = f.big ? 7 : 4;
        const shown = f.big ? 14 : 8;
        const lay = groupLayout(f, shown, cols, f.big ? 0.085 : 0.1, f.big ? 0.5 : 0.55);
        for (const q of lay) spawnCorpse(vp, fx, q.x, f.z + q.d, SOLDIER, true, foeTier(f));
        burst(fx, p.sx, p.sy - sh * p.s * 0.5, '#8a8372', f.big ? 30 : 16, 300 * Math.max(0.6, p.s), 'puff', u * 0.016 * Math.max(0.6, p.s));
        burst(fx, p.sx, p.sy - sh * p.s * 0.5, '#d99a1c', 16, 360 * Math.max(0.6, p.s));
        if (f.big) fx.floaters.push({ text: 'GROUP DOWN', color: '#8a5a10', born: now, x: p.sx, y: p.sy - sh * p.s * 1.6, life: 1.1, size: u * 0.04 });
        sfx.foeDown();
        fx.shake = Math.max(fx.shake, f.big ? 0.7 : 0.3);
      }
    }
    fx.foeWasAlive.set(f, f.alive);
  }

  run.popups = [];
  run.hits = [];
  if (now >= fx.foeFlushAt) {
    fx.foeFlushAt = now + 0.22;
    // Damage numbers are the drop in the count under the group, so the two always add up.
    for (const f of [...run.level.foes, ...run.level.finale]) {
      const count = foeCount(f);
      const shown = (fx.foeShown.get(f) ?? foeCount({ ...f, hp: f.maxHp })) - count;
      if (shown <= 0) continue;
      fx.foeShown.set(f, count);
      if (f.z > run.z && f.alive) {
        const p = foeScreen(vp, run, fx, f);
        const fxX = f.reward ? p.sx + (f.lane === 2 ? -1 : 1) * u * 0.075 * Math.max(0.6, p.s) + rand(-6, 6) : p.sx + rand(-1, 1) * 18;
        const fy = f.reward ? p.sy - sh * p.s * 0.45 : p.sy - sh * p.s * 1.1;
        fx.floaters.push({ text: `-${shown}`, color: '#8a5a10', born: now, x: fxX, y: fy, life: 0.6, size: Math.max(11, u * 0.03 * Math.max(0.7, p.s)) });
      }
    }
  }

  if (run.phase === 'run' && run.level.mode === 'march' && !run.finished) {
    fx.dustAcc += dt * 16;
    while (fx.dustAcc >= 1) {
      fx.dustAcc -= 1;
      const c = crowdScreenPoint(vp, run, fx);
      fx.particles.push({ kind: 'puff', x: c.x, y: c.y + sh * 0.4, vx: rand(-14, 14), vy: rand(10, 30), g: 0, life: 0.6, max: 0.6, size: u * 0.008, color: '#9a927c' });
    }
  }
}

export function updateParticles(fx: FxState, dt: number) {
  for (const p of fx.particles) {
    p.life -= dt;
    if (p.wz !== undefined) continue; // corpses and decals: drawn from their age
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.g * dt;
  }
  fx.particles = fx.particles.filter((p) => p.life > 0);
  fx.shake = Math.max(0, fx.shake - dt * 2.4);
  fx.vignette = Math.max(0, fx.vignette - dt * 0.8);
  fx.crowdPop = Math.max(0, fx.crowdPop - dt * 3);
}

export function drawProjectiles(vp: Viewport, run: RunState, fx: FxState, now: number) {
  const { ctx, W, H } = vp;
  const u = unit(W, H);
  const sh = soldierH(W, H);
  const hw = halfW(W, H);
  drawTargetMark(vp, run, fx, now);
  for (const p of fx.projs) {
    const fromP = p.fromFoe ? foeScreen(vp, run, fx, p.fromFoe) : proj(W, H, run.x + p.jx, p.jd);
    const toP = p.toFoe
      ? foeScreen(vp, run, fx, p.toFoe)
      : p.toGate
        ? proj(W, H, LANES[p.toGate.lane], p.toGate.z - run.z)
        : proj(W, H, run.x + p.jx, 0.5);
    const fy = fromP.sy - sh * fromP.s * 0.55;
    const ty = toP.sy - sh * toP.s * (p.toFoe?.reward ? 0.5 : p.toGate ? 0.7 : 0.55) + p.jy * u;
    const fxX = fromP.sx + (p.fromFoe ? p.jx * hw * fromP.s : 0);
    const at = (v: number) => ({
      x: fxX + (toP.sx - fxX) * v,
      y: fy + (ty - fy) * v - Math.sin(v * Math.PI) * p.arc * u * ((fromP.s + toP.s) / 2),
    });
    const a = at(p.u);
    const b = at(Math.min(1, p.u + 0.05));
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const sc = fromP.s + (toP.s - fromP.s) * p.u;
    const len = u * (p.type === 'javelin' ? 0.055 : p.type === 'stone' ? 0.035 : 0.04) * Math.max(0.55, sc);
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(ang);
    const enemy = !!p.fromFoe;
    if (p.type === 'stone') {
      ctx.strokeStyle = 'rgba(90,83,70,0.4)';
      ctx.lineWidth = Math.max(1.2, len * 0.12);
      ctx.beginPath();
      ctx.moveTo(-len * 1.1, 0);
      ctx.lineTo(0, 0);
      ctx.stroke();
      ctx.fillStyle = '#4a453e';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, len * 0.2), 0, Math.PI * 2);
      ctx.fill();
    } else if (p.type === 'bolt') {
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, len * 0.35);
      g.addColorStop(0, '#fff3c4');
      g.addColorStop(0.5, enemy ? '#c25a4a' : '#e8a04a');
      g.addColorStop(1, 'rgba(232,160,74,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, len * 0.35, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const glow = ctx.createLinearGradient(-len * 1.6, 0, 0, 0);
      glow.addColorStop(0, 'rgba(255,230,150,0)');
      glow.addColorStop(1, enemy ? 'rgba(220,100,80,0.5)' : 'rgba(255,230,150,0.55)');
      ctx.fillStyle = glow;
      ctx.fillRect(-len * 1.6, -len * 0.06, len * 1.6, len * 0.12);
      ctx.strokeStyle = enemy ? '#5a3a2a' : '#d6b25e';
      ctx.lineWidth = Math.max(1.4, len * 0.07);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-len * 0.5, 0);
      ctx.lineTo(len * 0.4, 0);
      ctx.stroke();
      ctx.fillStyle = enemy ? '#cfa090' : '#fff3c4';
      ctx.beginPath();
      ctx.moveTo(len * 0.62, 0);
      ctx.lineTo(len * 0.36, -len * 0.09);
      ctx.lineTo(len * 0.36, len * 0.09);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = enemy ? '#7a2a28' : '#e8e0c8';
      ctx.fillRect(-len * 0.55, -len * 0.08, len * 0.12, len * 0.16);
    }
    ctx.restore();
  }
}

export function drawDecalsAndCorpses(vp: Viewport, run: RunState, fx: FxState) {
  const { ctx, W, H } = vp;
  const sh = soldierH(W, H);
  for (const p of fx.particles) {
    if (p.wz === undefined || p.wx === undefined) continue;
    if (p.wz - run.z < -3) continue;
    const pr = proj(W, H, p.wx, p.wz - run.z);
    const a = Math.max(0, Math.min(1, p.life / p.max));
    if (p.kind === 'decal') {
      ctx.globalAlpha = a * 0.5;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(pr.sx, pr.sy, p.size * pr.s * 1.4, p.size * pr.s * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
  const dead = fx.particles.filter((p) => p.kind === 'corpse' && p.wz !== undefined && p.wz - run.z >= -3).sort((a, b) => (b.wz ?? 0) - (a.wz ?? 0));
  for (const p of dead) {
    const pr = proj(W, H, p.wx ?? 0, (p.wz ?? 0) - run.z);
    const age = p.max - p.life;
    const fade = Math.min(1, p.life / 1.2);
    const toss = Math.max(0, p.vy * age + 0.5 * p.g * age * age) * pr.s;
    const lieAmt = Math.min(1, age / 0.45);
    // Bodies drift only while in the air, not after they land.
    const drift = p.vx * Math.min(age, (-2 * p.vy) / p.g);
    drawSoldier(ctx, p.type ?? 'phalanx', !!p.enemy, p.tier ?? 0, 0, pr.sx + drift * pr.s, pr.sy - toss, sh * pr.s, fade * 0.95, (p.dir ?? 1) * lieAmt * (Math.PI / 2) * 0.95);
  }
}

export function drawParticles(vp: Viewport, run: RunState, fx: FxState) {
  const { ctx, W, H } = vp;
  const u = unit(W, H);
  const sh = soldierH(W, H);
  for (const p of fx.particles) {
    if (p.wz !== undefined) continue;
    const a = Math.max(0, p.life / p.max);
    if (p.kind === 'ring') {
      ctx.globalAlpha = a;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 5 * a + 1;
      const r = p.size * (1 - a * 0.9);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === 'puff') {
      ctx.globalAlpha = a * 0.55;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.6 - a * 0.6), 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'confetti') {
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size * 0.6);
    } else if (p.kind === 'chip') {
      ctx.globalAlpha = a;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.life * 12);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size, -p.size * 0.35, p.size * 2, p.size * 0.7);
      ctx.restore();
    } else if (p.kind === 'icon') {
      const lead = proj(W, H, run.x, 1.2);
      const v = 1 - a;
      const ex = lead.sx;
      const ey = lead.sy - sh * 0.6;
      const x = p.x + (ex - p.x) * v * v;
      const y = p.y + (ey - p.y) * v * v - Math.sin(v * Math.PI) * u * 0.12;
      ctx.globalAlpha = Math.min(1, a * 4);
      drawRewardIcon(ctx, p.reward ?? 'atk', x, y, u * 0.06 * (1.3 - v * 0.5), p.color);
      ctx.fillStyle = 'rgba(255,230,150,0.5)';
      ctx.beginPath();
      ctx.arc(x - (ex - p.x) * 0.02, y + 6, 3 + 5 * a, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + a * 0.6), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = a * 0.35;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.4 + a), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  ctx.globalAlpha = 1;
}

export function drawFloaters(vp: Viewport, fx: FxState, now: number) {
  const { ctx, W, H } = vp;
  const u = unit(W, H);
  fx.floaters = fx.floaters.filter((f) => now - f.born < f.life);
  for (const f of fx.floaters) {
    const age = now - f.born;
    ctx.globalAlpha = Math.max(0, 1 - (age / f.life) ** 2);
    // Long messages stay on screen when the squad hugs a wall.
    const half = textWidth(ctx, f.text, f.size) / 2 + 6;
    const x = half * 2 > W ? W / 2 : Math.max(half, Math.min(W - half, f.x));
    text(ctx, f.text, x, f.y - age * u * 0.08, f.size, f.color);
    ctx.globalAlpha = 1;
  }
}
