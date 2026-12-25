import {
  type HeroId,
  type RunTotals,
  type SkillId,
  type Squad,
  HEROES,
  cloneSquad,
  createHeroSquad,
} from './sim';
import {
  type Level,
  type Mode,
  type RunState,
  RUN_SPEED,
  STEER_SPEED,
  X_LIMIT,
  activateSkill,
  advanceRun,
  foeCount,
  generateLevel,
  startRun,
} from './run';
import { type CampaignMap, type MapNode, generateCampaignMap, getAvailableNodes, selectMapNode } from './map';
import {
  clearSave,
  loadHeroPref,
  loadMeta,
  loadSave,
  loadSpeed,
  recordProgress,
  saveHeroPref,
  saveSpeed,
  writeSave,
} from './storage';
import { sfx } from './audio';
import {
  type Viewport,
  crowdBounds,
  drawCrowd,
  drawFogAndGrade,
  drawGround,
  drawRunHud,
  drawVignette,
  drawWorld,
  halfW,
  rand,
  unit,
} from './render';
import {
  createFxState,
  drawDecalsAndCorpses,
  drawFloaters,
  drawParticles,
  drawProjectiles,
  processSimEvents,
  resetEffects,
  updateParticles,
} from './fx';
import {
  type UIActions,
  type UIStateView,
  SPEEDS,
  renderBottomBar,
  renderPauseOverlay,
  showCamp,
  showCampaignVictory,
  showEvent,
  showHelp,
  showIntro,
  showMap,
  showResult,
  toggleMute,
  updateSkillButtons,
} from './ui';

type Screen = 'intro' | 'map' | 'camp' | 'event' | 'run' | 'result';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const ui = document.getElementById('ui') as HTMLElement;
const bottom = document.getElementById('bottom') as HTMLElement;
const guide = document.getElementById('guide') as HTMLElement;

let W = 0;
let H = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const vp = (): Viewport => ({ ctx, W, H });
const modeFor = (b: number): Mode => (b % 2 === 0 ? 'hold' : 'march');
const emptyTotals = (): RunTotals => ({ battlesWon: 0, gatesHit: 0, barrelsBroken: 0, spoilsGained: 0, lost: 0 });

// ---------- game state ----------
const params = new URLSearchParams(location.search);
const hasBattleOverride = params.has('battle');
const urlSeed = params.has('seed') ? Math.max(1, Number(params.get('seed')) || 1) : null;
const meta = loadMeta();
/** ?battle=N is a test jump: it neither reads nor writes the player's save and unlocks. */
const persist = !hasBattleOverride;
const saved = persist ? loadSave() : null;
// A seed link starts that seed, unless it is the run already in progress.
const restored = saved && (urlSeed === null || saved.runSeed === urlSeed) ? saved : null;

let selectedHero: HeroId = restored?.squad.heroId ?? loadHeroPref();
if (!meta.unlockedHeroes.includes(selectedHero)) selectedHero = 'vanguard';

let screen: Screen = 'intro';
let battle = restored ? restored.battle : Math.max(1, Number(params.get('battle')) || 1);
let runSeed = restored ? restored.runSeed : urlSeed ?? Math.floor(Math.random() * 1e6);
let squad: Squad = restored ? restored.squad : createHeroSquad(selectedHero, battle);
let map: CampaignMap | null = hasBattleOverride ? null : restored ? restored.map : generateCampaignMap(runSeed);
let endless = restored ? restored.endless : hasBattleOverride;
let hard = restored ? restored.hard : false;
let totals: RunTotals = restored ? restored.totals : emptyTotals();
let hasSavedRun = !!restored;

if (persist) recordProgress(meta, battle, false);

/** Outside the map (Endless and test jumps) every 5th battle is a Warlord. */
const isEndlessBoss = () => endless && battle % 5 === 0;

let level: Level = generateLevel(battle, runSeed, modeFor(battle), { hard, boss: isEndlessBoss() });
let run: RunState = startRun(level, cloneSquad(squad));
const fx = createFxState();

let targetX = 0;
/** The finger or mouse that steers; other touches are ignored until it lifts. */
let dragId: number | null = null;
let resultAt = 0;
let screenSince = 0;
const keys = new Set<string>();
let now = 0;
let speed = loadSpeed(SPEEDS, 0.8);
let paused = false;
let guideOpen = false;
/** The guide paused the run itself, so closing it resumes. */
let pausedByGuide = false;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const perf = { ground: 0, world: 0, crowd: 0, fx: 0 };

const uiState = (): UIStateView => ({
  battle,
  runSeed,
  selectedHero,
  squad,
  level,
  run,
  map,
  endless,
  hard,
  totals,
  meta,
  speed,
  paused,
  now,
  W,
  H,
  hasSavedRun,
});

function setScreen(next: Screen) {
  screen = next;
  screenSince = now;
}

function saveProgress() {
  if (!persist) return;
  writeSave({ battle, runSeed, squad, map, endless, hard, totals });
}

function prepareBattle(mode: Mode = modeFor(battle), opts: { elite?: boolean; boss?: boolean } = { boss: isEndlessBoss() }) {
  level = generateLevel(battle, runSeed, mode, { ...opts, hard });
  run = startRun(level, cloneSquad(squad));
  resetEffects(fx, run);
  paused = false;
  resultAt = 0;
  setScreen('intro');
  showIntro(uiState(), actions);
}

function startFreshRun(seed = Math.floor(Math.random() * 1e6)) {
  if (persist) {
    clearSave();
    // The link's seed is used up; a reload should find the new run, not restart the old seed.
    if (urlSeed !== null && seed !== urlSeed) history.replaceState(null, '', location.pathname);
  }
  hasSavedRun = false;
  battle = 1;
  runSeed = seed;
  squad = createHeroSquad(selectedHero, 1);
  map = hasBattleOverride ? null : generateCampaignMap(runSeed);
  endless = hasBattleOverride;
  totals = emptyTotals();
  prepareBattle(modeFor(1));
}

function startRunPhase() {
  sfx.unlock();
  if (map && !map.currentId && !endless) {
    // Auto-select step 0 node when starting from the intro screen.
    const first = map.nodes.find((n) => n.step === 0);
    if (first) selectMapNode(map, first.id);
  }
  run = startRun(level, cloneSquad(squad));
  targetX = 0;
  resetEffects(fx, run);
  setScreen('run');
  paused = false;
  ui.innerHTML = '';
  renderBottomBar(uiState(), actions);
}

function useSkill(id: SkillId) {
  if (screen !== 'run' || paused) return;
  if (activateSkill(run, id)) {
    sfx.skill();
    const c = crowdBounds(vp(), run, fx.crowdPts);
    fx.particles.push({
      kind: 'ring',
      x: c.x,
      y: c.y,
      vx: 0,
      vy: 0,
      g: 0,
      life: 0.6,
      max: 0.6,
      size: Math.max(unit(W, H) * 0.35, c.rx * 1.3),
      color: id === 'cry' ? '#e8a04a' : '#7fa6d8',
    });
  }
}

function setPaused(p: boolean) {
  if (screen !== 'run' || run.finished) return;
  paused = p;
  renderPauseOverlay(uiState(), actions);
}

// The guide is its own layer, so whatever is underneath stays as it was.
function closeGuide() {
  if (!guideOpen) return;
  guideOpen = false;
  guide.innerHTML = '';
  ui.inert = bottom.inert = false;
  if (pausedByGuide) {
    pausedByGuide = false;
    paused = false;
  }
}

function openGuide() {
  if (guideOpen) {
    closeGuide();
    return;
  }
  guideOpen = true;
  if (screen === 'run' && !run.finished && !paused) {
    paused = true;
    pausedByGuide = true;
  }
  ui.inert = bottom.inert = true;
  showHelp(guide, closeGuide);
}
guide.addEventListener('click', (e) => {
  if (e.target === guide) closeGuide();
});

const actions: UIActions = {
  setUI: (html) => (ui.innerHTML = html),
  setBottom: (html) => (bottom.innerHTML = html),
  getBottom: () => bottom,
  getUI: () => ui,
  selectHero: (id) => {
    selectedHero = id;
    saveHeroPref(id);
    squad = createHeroSquad(id, battle);
    run = startRun(level, cloneSquad(squad));
    showIntro(uiState(), actions);
  },
  toggleHard: (v) => {
    hard = v;
    prepareBattle(modeFor(battle));
  },
  startRunPhase,
  startFreshRun,
  resumeSavedRun: () => {
    hasSavedRun = false;
    if (map && !endless && getAvailableNodes(map).length === 0) {
      // Saved right after beating the Warlord: the map has no road left.
      setScreen('result');
      showCampaignVictory(uiState(), actions, []);
    } else if (map && !endless) {
      setScreen('map');
      showMap(uiState(), actions);
    } else {
      prepareBattle(modeFor(battle));
    }
  },
  pickNode: (node: MapNode) => {
    if (!map || !selectMapNode(map, node.id)) return;
    battle = node.battle;
    if (node.kind === 'camp') {
      setScreen('camp');
      showCamp(uiState(), actions);
      return;
    }
    if (node.kind === 'event') {
      setScreen('event');
      showEvent(uiState(), actions, node.step);
      return;
    }
    const mode: Mode = node.kind === 'hold' ? 'hold' : node.kind === 'march' ? 'march' : modeFor(battle);
    prepareBattle(mode, { elite: node.kind === 'elite', boss: node.kind === 'boss' });
    startRunPhase();
  },
  afterNonCombatNode: (msg) => {
    battle += 1;
    const unlocked = persist ? recordProgress(meta, battle, false) : [];
    saveProgress();
    setScreen('map');
    showMap(uiState(), actions, unlocked.length > 0 ? `${msg}<br>Unlocked: ${unlocked.join(' · ')}` : msg);
  },
  afterBattleLoot: (nextSquad: Squad) => {
    squad = nextSquad;
    totals.battlesWon += 1;
    totals.gatesHit += run.stats.gatesHit;
    totals.barrelsBroken += run.stats.barrelsBroken;
    totals.spoilsGained += run.stats.spoilsGained;
    totals.lost += run.lost;
    const wonCampaign = !!level.warlord && !endless;
    const unlocked = persist ? recordProgress(meta, battle + 1, wonCampaign) : [];
    battle += 1;
    saveProgress();
    if (wonCampaign) {
      setScreen('result');
      showCampaignVictory(uiState(), actions, unlocked);
      return;
    }
    if (map && !endless) {
      setScreen('map');
      showMap(uiState(), actions, unlocked.length > 0 ? `Unlocked: ${unlocked.join(' · ')}` : undefined);
      return;
    }
    prepareBattle(modeFor(battle));
  },
  continueEndless: () => {
    endless = true;
    saveProgress();
    prepareBattle(modeFor(battle));
  },
  useSkill,
  setPaused,
  togglePause: () => setPaused(!paused),
  toggleMute: () => toggleMute(uiState(), fx),
  openGuide,
  setSpeed: (v) => {
    speed = v;
    saveSpeed(v);
  },
  fx,
};

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  keys.clear();
  dragId = null;
  pausedByGuide = false;
  setPaused(true);
});

// ---------- input ----------
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  sfx.unlock();
  // Browser shortcuts are not game keys (macOS never sends the keyup of a Cmd combination).
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  keys.add(k);
  // Paused, these keys belong to the menu: Space presses its buttons, arrows scroll.
  if (screen === 'run' && !paused && ['arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  if (k === 'm') toggleMute(uiState(), fx);
  if (k === 'h') {
    openGuide();
    return;
  }
  if (guideOpen) {
    if (e.key === 'Escape') closeGuide();
    return;
  }
  // Enter and Space belong to a focused button or checkbox.
  const confirmKey = (e.key === 'Enter' || e.key === ' ') && !(e.target instanceof Element && e.target.closest('button, input'));
  // Keys 1 and 2 are also the skills: ignore presses meant for the fight (or menu) that just ended.
  if (screen !== 'run' && screen !== 'intro' && !confirmKey && now - screenSince < 0.6) return;
  if (screen === 'intro') {
    if (confirmKey) {
      e.preventDefault();
      if (hasSavedRun) actions.resumeSavedRun();
      else startRunPhase();
      return;
    }
    if (battle === 1 && !hasSavedRun && ['1', '2', '3', '4'].includes(e.key)) {
      const h = HEROES[Number(e.key) - 1];
      if (h && meta.unlockedHeroes.includes(h.id)) actions.selectHero(h.id);
      return;
    }
  }
  if (screen === 'result') {
    if (!run.won && confirmKey) {
      e.preventDefault();
      (document.getElementById('again') as HTMLButtonElement | null)?.click();
      return;
    }
    if (run.won && ['1', '2', '3'].includes(e.key)) {
      const btn = ui.querySelector<HTMLButtonElement>(`[data-loot="${Number(e.key) - 1}"]`);
      if (btn) btn.click();
      return;
    }
  }
  if (screen === 'map' && map) {
    const node = getAvailableNodes(map).sort((a, b) => a.lane - b.lane)[Number(e.key) - 1];
    if (node) actions.pickNode(node);
    return;
  }
  if (screen === 'camp' || screen === 'event') {
    ui.querySelectorAll<HTMLButtonElement>('.loot button')[Number(e.key) - 1]?.click();
    return;
  }
  if (screen === 'run' && (k === 'p' || e.key === 'Escape')) setPaused(!paused);
  if (screen === 'run') {
    if (e.key === '1') useSkill('cry');
    if (e.key === '2') useSkill('wall');
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

function pointerToX(clientX: number) {
  return Math.max(-X_LIMIT, Math.min(X_LIMIT, (clientX - W / 2) / halfW(W, H)));
}
canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  if (screen !== 'run' || paused || dragId !== null || e.button !== 0) return;
  dragId = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  targetX = pointerToX(e.clientX);
});
canvas.addEventListener('pointermove', (e) => {
  if (screen === 'run' && e.pointerId === dragId && !paused) targetX = pointerToX(e.clientX);
});
const endDrag = (e: PointerEvent) => {
  if (e.pointerId === dragId) dragId = null;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('lostpointercapture', endDrag);

// ---------- main loop ----------
let last = performance.now();
function frame(t: number) {
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  if (!paused) now += dt;

  if (screen === 'run') {
    let dir = 0;
    if (keys.has('arrowleft') || keys.has('a')) dir -= 1;
    if (keys.has('arrowright') || keys.has('d')) dir += 1;
    // Aim just past what the fastest squad can cover this frame: full steering speed, no drift on release.
    if (dir !== 0 && !paused) targetX = Math.max(-X_LIMIT, Math.min(X_LIMIT, run.x + dir * (STEER_SPEED * 1.6 * dt + 0.02)));
    const simDt = paused ? 0 : dt * speed;
    if (!paused) advanceRun(run, simDt, targetX, 1 / speed);
    processSimEvents(vp(), run, fx, simDt, now);
    if (run.finished && resultAt === 0) resultAt = now + 1.4;
    if (resultAt > 0 && now >= resultAt) {
      resultAt = 0;
      if (!run.won) {
        totals.gatesHit += run.stats.gatesHit;
        totals.barrelsBroken += run.stats.barrelsBroken;
        totals.spoilsGained += run.stats.spoilsGained;
        totals.lost += run.lost;
        if (persist) clearSave();
      }
      setScreen('result');
      showResult(uiState(), actions);
    }
  } else if (screen === 'intro' && run.level.mode === 'march') {
    run.z = (run.z + RUN_SPEED * 0.4 * dt) % 40;
  }
  updateParticles(fx, screen === 'run' ? (paused ? 0 : dt * speed) : dt);

  const view = vp();
  ctx.save();
  if (fx.shake > 0 && !paused && !reducedMotion.matches) {
    const a = fx.shake * unit(W, H) * 0.012;
    ctx.translate(rand(-a, a), rand(-a, a));
  }
  const t0 = performance.now();
  drawGround(view, run, now);
  const t1 = performance.now();
  drawDecalsAndCorpses(view, run, fx);
  drawWorld(view, run, fx, now);
  const t2 = performance.now();
  drawCrowd(view, run, fx, now);
  const t3 = performance.now();
  drawProjectiles(view, run, fx, now);
  drawParticles(view, run, fx);
  const t4 = performance.now();
  perf.ground = perf.ground * 0.9 + (t1 - t0) * 0.1;
  perf.world = perf.world * 0.9 + (t2 - t1) * 0.1;
  perf.crowd = perf.crowd * 0.9 + (t3 - t2) * 0.1;
  perf.fx = perf.fx * 0.9 + (t4 - t3) * 0.1;
  ctx.restore();
  drawFogAndGrade(view);
  drawVignette(view, fx.vignette);
  if (screen === 'run' || screen === 'result') drawRunHud(view, run, fx, now);
  drawFloaters(view, fx, now);
  if (screen === 'run' || screen === 'result') updateSkillButtons(bottom, run);
  requestAnimationFrame(frame);
}

showIntro(uiState(), actions);
requestAnimationFrame(frame);

// Test hook for browser verification.
(window as unknown as { __legionrun: unknown }).__legionrun = {
  get state() {
    return {
      screen,
      battle,
      phase: run.phase,
      z: run.z,
      x: run.x,
      count: run.squad.count,
      cap: run.squad.cap,
      atkTier: run.squad.atkTier,
      won: run.won,
      finale: run.level.finale.map((f) => foeCount(f)),
      particles: fx.particles.length,
      projectiles: fx.projs.length,
      perf: { ...perf },
    };
  },
  profile() {
    const out: Record<string, number> = {};
    const view = vp();
    const time = (name: string, fn: () => void) => {
      const a = performance.now();
      fn();
      ctx.getImageData(0, 0, 1, 1);
      out[name] = Math.round((performance.now() - a) * 10) / 10;
    };
    time('ground', () => drawGround(view, run, now));
    time('decals', () => drawDecalsAndCorpses(view, run, fx));
    time('world', () => drawWorld(view, run, fx, now));
    time('crowd', () => drawCrowd(view, run, fx, now));
    time('fx', () => {
      drawProjectiles(view, run, fx, now);
      drawParticles(view, run, fx);
    });
    time('fog', () => drawFogAndGrade(view));
    time('hud', () => drawRunHud(view, run, fx, now));
    return out;
  },
  giveUnits(n: number) {
    run.squad.count = n;
    run.squad.cap = Math.max(run.squad.cap, n * 3);
  },
  /** Patch the running squad, e.g. { atkTier: 3, perks: ['barrel_breaker'] }. */
  setSquad(patch: Partial<Squad>) {
    Object.assign(run.squad, patch);
  },
  fastForward(seconds: number, aim?: number) {
    if (screen !== 'run') return;
    for (let t = 0; t < seconds && !run.finished; t += 1 / 30) {
      advanceRun(run, 1 / 30, aim ?? targetX);
      if (run.target) {
        activateSkill(run, 'cry');
        activateSkill(run, 'wall');
      }
    }
  },
};
