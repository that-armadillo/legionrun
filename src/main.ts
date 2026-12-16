import {
  type HeroId,
  type PerkId,
  type SkillId,
  type Squad,
  type ProjStyle,
  type UnitType,
  CAP_PER_BATTLE,
  HEROES,
  PERKS,
  SOLDIER,
  SOLDIER_STATS,
  TIER_STEP,
  WEAPONS,
  cloneSquad,
  createHeroSquad,
  heroById,
  perkById,
  skillSpec,
  weaponAt,
} from './sim';
import {
  type Foe,
  type Level,
  type RewardKind,
  type RunState,
  FOE_RANGE,
  FOE_WIDTH,
  LANES,
  RUN_SPEED,
  STEER_SPEED,
  X_LIMIT,
  activateSkill,
  advanceRun,
  runProgress,
  type Mode,
  foeCount,
  gateLabel,
  rewardLabel,
  generateLevel,
  mulberry32,
  startRun,
} from './run';
import { FRAMES, barrelSprite, bridgeTexture, drawHudIcon, drawRewardIcon, drawSoldier, roadTexture, setBiome, treeSprite } from './art';
import { sfx } from './audio';
import { ENEMY, INK, PAPER_LIGHT, PLAYER, biomeFor } from './biome';

type Screen = 'intro' | 'run' | 'result';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const ui = document.getElementById('ui') as HTMLElement;
const bottom = document.getElementById('bottom') as HTMLElement;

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

// ---------- persistence ----------
const SAVE_KEY = 'legionrun.save';
const BEST_KEY = 'legionrun.best';
const HERO_KEY = 'legionrun.hero';
interface SavedRun {
  battle: number;
  runSeed: number;
  squad: Squad;
}
function loadHeroPref(): HeroId {
  try {
    const v = localStorage.getItem(HERO_KEY) as HeroId | null;
    if (v && HEROES.some((h) => h.id === v)) return v;
  } catch {
    // ignore
  }
  return 'vanguard';
}
function saveHeroPref(id: HeroId) {
  try {
    localStorage.setItem(HERO_KEY, id);
  } catch {
    // ignore
  }
}
function loadBest(): number {
  try {
    const v = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(v) && v >= 1 ? Math.floor(v) : 1;
  } catch {
    return 1;
  }
}
function recordBest(b: number) {
  if (b <= bestBattle) return;
  bestBattle = b;
  try {
    localStorage.setItem(BEST_KEY, String(bestBattle));
  } catch {
    // ignore
  }
}
function loadSave(): SavedRun | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<SavedRun>;
    if (
      typeof d.battle === 'number' &&
      d.battle >= 1 &&
      typeof d.runSeed === 'number' &&
      d.squad &&
      typeof d.squad.count === 'number' &&
      d.squad.count > 0 &&
      typeof d.squad.cap === 'number'
    ) {
      return {
        battle: Math.floor(d.battle),
        runSeed: Math.floor(d.runSeed),
        squad: {
          count: Math.max(1, Math.floor(d.squad.count)),
          atkTier: Math.max(0, Math.min(WEAPONS.length - 1, Math.floor(d.squad.atkTier || 0))),
          defTier: Math.max(0, Math.floor(d.squad.defTier || 0)),
          cap: Math.max(1, Math.floor(d.squad.cap)),
          fireRate: typeof d.squad.fireRate === 'number' && d.squad.fireRate >= 1 ? d.squad.fireRate : 1,
          heroId: d.squad.heroId && HEROES.some((h) => h.id === d.squad!.heroId) ? d.squad.heroId : 'vanguard',
          perks: Array.isArray(d.squad.perks)
            ? d.squad.perks.filter((p): p is PerkId => PERKS.some((k) => k.id === p))
            : [],
        },
      };
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}
function writeSave() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ battle, runSeed, squad }));
  } catch {
    // ignore
  }
}
function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // ignore
  }
}

// ---------- game state ----------
/** Even battles are 'hold' battles: the squad stands still and the world flows in. */
const modeFor = (b: number): Mode => (b % 2 === 0 ? 'hold' : 'march');
const params = new URLSearchParams(location.search);
const hasUrlOverride = params.has('battle') || params.has('seed');
let bestBattle = loadBest();
const restored = !hasUrlOverride ? loadSave() : null;
let selectedHero: HeroId = restored?.squad.heroId ?? loadHeroPref();
let screen: Screen = 'intro';
let battle = restored ? restored.battle : Math.max(1, Number(params.get('battle')) || 1);
let runSeed = restored ? restored.runSeed : params.has('seed') ? Math.max(1, Number(params.get('seed')) || 1) : Math.floor(Math.random() * 1e6);
let squad: Squad = restored ? restored.squad : createHeroSquad(selectedHero, battle);
recordBest(battle);
let level: Level = generateLevel(battle, runSeed, modeFor(battle));
let run: RunState = startRun(level, cloneSquad(squad));
let targetX = 0;
let dragging = false;
let resultAt = 0;
const keys = new Set<string>();
let now = 0;

// ---------- visual effects state (cosmetic only; the simulation never reads these) ----------
interface Particle {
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
  // World-anchored particles (corpses, decals) live on the road, not on the screen.
  wx?: number;
  wz?: number;
  type?: UnitType;
  enemy?: boolean;
  tier?: number;
  dir?: number;
  reward?: RewardKind;
}
interface Proj {
  u: number;
  dur: number;
  type: ProjStyle;
  fromFoe: Foe | null;
  toFoe: Foe | null;
  arc: number;
  jx: number;
  jd: number;
  jy: number;
}
interface Floater {
  text: string;
  color: string;
  born: number;
  x: number;
  y: number;
  life: number;
  size: number;
  stack?: boolean;
}
let particles: Particle[] = [];
let projs: Proj[] = [];
let floaters: Floater[] = [];
const foeDmg = new Map<Foe, number>();
const foeFlash = new Map<Foe, number>();
const foeRecoil = new Map<Foe, number>();
const foeWasAlive = new Map<Foe, boolean>();
let foeFlushAt = 0;
let shake = 0;
let vignette = 0;
let crowdPop = 0;
let prevTotal = 0;
let shotAcc = 0;
let foeShotAcc = 0;
let dustAcc = 0;
let lastLossText = 0;
let prevPhase: RunState['phase'] = 'run';
let finaleBannerUntil = 0;
const perf = { ground: 0, world: 0, crowd: 0, fx: 0 };
let crowdPts: CrowdPoint[] = [];

interface CrowdPoint {
  x: number;
  d: number;
  t: UnitType;
  k: number;
}

const REWARD_COLORS: Record<RewardKind, string> = {
  recruit: '#d9a441',
  atk: '#7a5bd0',
  def: '#2d7a7a',
  cap: '#2f6a4f',
  rapid: '#c96a2b',
  shield: '#3a8aa8',
};

const armyChips = (n: number, atk: number, def: number, fireRate = 1) =>
  `<span class="chip"><span class="dot" style="background:${PLAYER}"></span>${n} soldiers</span> <span class="chip">${weaponAt(atk).name}${fireRate > 1.01 ? ` ×${fireRate.toFixed(2).replace(/\.?0+$/, '')}` : ''}</span> <span class="chip">Armour ${def}</span>`;

// ---------- screens (DOM) ----------
function setUI(html: string) {
  ui.innerHTML = html;
}

/** Build the next battle's level and a fresh run, so the intro backdrop and HUD match the card. */
function prepareBattle() {
  level = generateLevel(battle, runSeed, modeFor(battle));
  run = startRun(level, cloneSquad(squad));
  resetEffects();
  showIntro();
}

function startFreshRun(seed = Math.floor(Math.random() * 1e6)) {
  clearSave();
  battle = 1;
  runSeed = seed;
  squad = createHeroSquad(selectedHero, 1);
  prepareBattle();
}

function selectHero(id: HeroId) {
  selectedHero = id;
  saveHeroPref(id);
  squad = createHeroSquad(id, battle);
  run = startRun(level, cloneSquad(squad));
  showIntro();
}

function perkChips(perks?: PerkId[]): string {
  if (!perks || perks.length === 0) return '';
  return `<div class="row" style="margin-top:6px">${perks.map((id) => `<span class="chip" title="${perkById(id).desc}">${perkById(id).name}</span>`).join('')}</div>`;
}

function showIntro() {
  screen = 'intro';
  bottom.innerHTML = '';
  recordBest(battle);
  const hero = heroById(squad.heroId ?? selectedHero);
  const heroSection =
    battle === 1
      ? `<p><b>Choose your commander:</b></p>
         <div class="heroes">${HEROES.map(
           (h, i) => `
           <button class="hero-card${h.id === selectedHero ? ' selected' : ''}" data-hero="${h.id}">
             <div class="hero-title"><span class="dot" style="background:${h.color}"></span>${i + 1}. ${h.name}</div>
             <div class="hero-sub">${h.title} · ${h.startSummary}</div>
             <div class="hero-desc">${h.passive}</div>
           </button>`,
         ).join('')}</div>`
      : hero
        ? `<p><b>Commander:</b> <span class="chip"><span class="dot" style="background:${hero.color}"></span>${hero.name} (${hero.title})</span></p>${perkChips(squad.perks)}`
        : '';
  setUI(`
    <div class="card" role="dialog" aria-label="Battle ${battle}">
      <h1>Legionrun</h1>
      <h2>Battle ${battle} · ${biomeFor(battle).name} · ${level.mode === 'hold' ? 'Hold the line' : 'March'}</h2>
      <p class="muted">${level.mode === 'hold' ? '<b>Hold the line:</b> your legion holds a stone bridge while gates, barrels and foes roll in down the lanes.' : '<b>March:</b> your legion advances through a static world.'}</p>
      ${heroSection}
      <p><b>Your army</b> (cap ${squad.cap}) vs <span class="chip">${level.enemy.count} enemies</span>:</p>
      <div class="row">${armyChips(squad.count, squad.atkTier, squad.defTier, squad.fireRate)}</div>
      <p class="muted"><b>Steer:</b> ← → / A D, or drag. <b>Skills:</b> 1 &amp; 2. <b>P</b> pauses · <b>M</b> mutes · Seed #${runSeed}${bestBattle > 1 ? ` · Best: Battle ${bestBattle}` : ''}</p>
      <div class="row" style="margin-top:10px">
        <button class="primary" id="go">Start run</button>
        ${battle > 1 ? '<button id="reset-run">New run</button>' : ''}
      </div>
    </div>`);
  (document.getElementById('go') as HTMLButtonElement).onclick = startRunPhase;
  document.querySelectorAll<HTMLButtonElement>('[data-hero]').forEach((b) => {
    b.onclick = () => selectHero(b.dataset.hero as HeroId);
  });
  const resetBtn = document.getElementById('reset-run') as HTMLButtonElement | null;
  if (resetBtn) resetBtn.onclick = () => startFreshRun();
}

function resetEffects() {
  particles = [];
  projs = [];
  floaters = [];
  foeDmg.clear();
  foeFlash.clear();
  foeRecoil.clear();
  foeWasAlive.clear();
  shake = 0;
  vignette = 0;
  crowdPop = 0;
  shotAcc = 0;
  foeShotAcc = 0;
  prevPhase = 'run';
  finaleBannerUntil = 0;
  prevTotal = run.squad.count;
  for (const f of [...run.level.foes, ...run.level.finale]) foeWasAlive.set(f, f.alive);
}

// ---------- pause and game speed ----------
const SPEEDS = [
  { label: 'Calm', value: 0.4 },
  { label: 'Normal', value: 0.6 },
  { label: 'Fast', value: 0.85 },
  { label: 'Frantic', value: 1 },
];
const savedSpeed = Number(localStorage.getItem('legionrun.speed'));
let speed = SPEEDS.some((s) => s.value === savedSpeed) ? savedSpeed : 0.6;
let paused = false;

function muteIcon() {
  return sfx.isMuted() ? '🔇' : '🔊';
}

function syncMuteButtons() {
  const btn = document.getElementById('mute') as HTMLButtonElement | null;
  if (btn) {
    btn.textContent = muteIcon();
    btn.title = sfx.isMuted() ? 'Unmute (M)' : 'Mute (M)';
    btn.setAttribute('aria-label', btn.title);
  }
  const pBtn = document.getElementById('pause-mute') as HTMLButtonElement | null;
  if (pBtn) pBtn.textContent = sfx.isMuted() ? 'Sound: Off (M)' : 'Sound: On (M)';
}

function toggleMute(showToast = true) {
  const muted = sfx.toggleMute();
  syncMuteButtons();
  if (showToast && !paused) {
    floaters.push({ text: muted ? 'Sound off' : 'Sound on', color: INK, born: now, x: W / 2, y: H * 0.12, life: 1, size: Math.min(unit() * 0.04, 24) });
  }
}

function setPaused(p: boolean) {
  if (screen !== 'run' || run.finished) return;
  paused = p;
  if (!p) {
    setUI('');
    return;
  }
  setUI(`
    <div class="card" role="dialog" aria-label="Paused">
      <h1>Paused</h1>
      <p class="muted">Game speed (it changes how fast everything moves, not the difficulty):</p>
      <div class="row">${SPEEDS.map((s) => `<button data-speed="${s.value}" class="${s.value === speed ? 'primary' : ''}">${s.label}</button>`).join('')}</div>
      <div class="row" style="margin-top:12px">
        <button class="primary" id="resume">Resume (P)</button>
        <button id="pause-mute">${sfx.isMuted() ? 'Sound: Off (M)' : 'Sound: On (M)'}</button>
      </div>
    </div>`);
  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => {
    b.onclick = () => {
      speed = Number(b.dataset.speed);
      localStorage.setItem('legionrun.speed', String(speed));
      setPaused(true);
    };
  });
  (document.getElementById('resume') as HTMLButtonElement).onclick = () => setPaused(false);
  (document.getElementById('pause-mute') as HTMLButtonElement).onclick = () => toggleMute(false);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  keys.clear();
  dragging = false;
  setPaused(true);
});

function startRunPhase() {
  sfx.unlock();
  run = startRun(level, cloneSquad(squad));
  targetX = 0;
  resetEffects();
  screen = 'run';
  paused = false;
  setUI('');
  bottom.innerHTML = (['cry', 'wall'] as SkillId[])
    .map((id, i) => {
      const sp = skillSpec(run.squad.heroId, id);
      return `<button class="skill" data-skill="${id}"><div class="cd"></div><span>${i + 1}. ${sp.name}</span><small>${sp.desc}</small></button>`;
    })
    .join('');
  bottom.insertAdjacentHTML('beforeend', `<button id="pause" aria-label="Pause" title="Pause (P)">❚❚</button><button id="mute" aria-label="Mute" title="Mute (M)">${muteIcon()}</button>`);
  bottom.querySelectorAll<HTMLButtonElement>('.skill').forEach((b) => {
    b.onclick = () => useSkill(b.dataset.skill as SkillId);
  });
  (document.getElementById('pause') as HTMLButtonElement).onclick = () => setPaused(!paused);
  (document.getElementById('mute') as HTMLButtonElement).onclick = () => toggleMute();
  syncMuteButtons();
}

function useSkill(id: SkillId) {
  if (screen !== 'run' || paused) return;
  if (activateSkill(run, id)) {
    sfx.skill();
    const lead = proj(run.x, 0);
    particles.push({
      kind: 'ring',
      x: lead.sx,
      y: lead.sy - unit() * 0.06,
      vx: 0,
      vy: 0,
      g: 0,
      life: 0.6,
      max: 0.6,
      size: unit() * 0.35,
      color: id === 'cry' ? '#e8a04a' : '#7fa6d8',
    });
  }
}

interface Loot {
  label: string;
  desc?: string;
  isPerk?: boolean;
  apply: (s: Squad) => void;
}
function makeLoot(): Loot[] {
  const rnd = mulberry32(runSeed * 31 + battle);
  const recruits = 12 + 4 * (battle - 1);
  const statPool: Loot[] = [
    { label: '+30 capacity', desc: 'Raise max legion size', apply: (s) => (s.cap += 30) },
    { label: `+${recruits} soldiers`, desc: 'Immediate reinforcements', apply: (s) => (s.count = Math.min(s.cap, s.count + recruits)) },
    { label: 'Armour +1', desc: 'Take less damage from shots & crashes', apply: (s) => (s.defTier += 1) },
  ];
  const tier = run.squad.atkTier;
  if (tier < WEAPONS.length - 1) {
    statPool.push({
      label: `Upgrade to ${weaponAt(tier + 1).name}`,
      desc: 'Higher squad damage',
      apply: (s) => (s.atkTier = Math.min(WEAPONS.length - 1, s.atkTier + 1)),
    });
  } else {
    statPool.push({
      label: 'Volley +15% fire rate',
      desc: 'Faster volleys & DPS',
      apply: (s) => (s.fireRate = Math.round(((s.fireRate ?? 1) + 0.15) * 100) / 100),
    });
  }
  const owned = new Set(run.squad.perks ?? []);
  const unownedPerks = PERKS.filter((p) => !owned.has(p.id));
  const picks: Loot[] = [];
  // Guarantee 1 unowned Per-Run Perk in every victory draft when available.
  if (unownedPerks.length > 0) {
    const p = unownedPerks[Math.floor(rnd() * unownedPerks.length)];
    picks.push({
      label: p.name,
      desc: p.desc,
      isPerk: true,
      apply: (s) => {
        s.perks = [...(s.perks ?? []), p.id];
        if (p.id === 'gate_bonus') s.cap += 10;
      },
    });
  }
  while (picks.length < 3 && statPool.length > 0) {
    const i = Math.floor(rnd() * statPool.length);
    picks.push(statPool.splice(i, 1)[0]);
  }
  return picks;
}

function showResult() {
  screen = 'result';
  bottom.innerHTML = '';
  if (run.won) {
    sfx.win();
    const left = run.squad.count;
    const loot = makeLoot();
    const st = run.stats;
    setUI(`
      <div class="card" role="dialog" aria-label="Victory">
        <h1>Victory!</h1>
        <p><b>Survivors:</b></p><div class="row">${armyChips(left, run.squad.atkTier, run.squad.defTier, run.squad.fireRate)}</div>
        ${perkChips(run.squad.perks)}
        <p class="muted">Gates: ${st.gatesHit} · Barrels: ${st.barrelsBroken} · Spoils: +${st.spoilsGained} · Lost: ${run.lost}. Capacity +${CAP_PER_BATTLE} next battle.</p>
        <p><b>Choose a reward:</b></p>
        <div class="loot">${loot
          .map(
            (l, i) =>
              `<button data-loot="${i}"><span>${i + 1}. ${l.label}${l.desc ? `<small>${l.desc}</small>` : ''}</span>${l.isPerk ? '<span class="perk-tag">PERK</span>' : ''}</button>`,
          )
          .join('')}</div>
      </div>`);
    document.querySelectorAll<HTMLButtonElement>('[data-loot]').forEach((b) => {
      b.onclick = () => {
        const next: Squad = {
          count: left,
          atkTier: run.squad.atkTier,
          defTier: run.squad.defTier,
          cap: run.squad.cap + CAP_PER_BATTLE,
          fireRate: run.squad.fireRate ?? 1,
          heroId: run.squad.heroId,
          perks: [...(run.squad.perks ?? [])],
        };
        loot[Number(b.dataset.loot)].apply(next);
        squad = next;
        battle += 1;
        recordBest(battle);
        writeSave();
        prepareBattle();
      };
    });
  } else {
    sfx.lose();
    clearSave();
    setUI(`
      <div class="card" role="dialog" aria-label="Defeat">
        <h1>Run over</h1>
        <p>Your legion fell in battle ${battle}. A new run starts again from battle 1.</p>
        <p class="muted">Seed #${runSeed} · Best reached: Battle ${bestBattle}</p>
        <div class="row" style="margin-top:10px">
          <button class="primary" id="again">New run</button>
          <button id="retry-seed">Retry seed #${runSeed}</button>
        </div>
      </div>`);
    (document.getElementById('again') as HTMLButtonElement).onclick = () => startFreshRun();
    (document.getElementById('retry-seed') as HTMLButtonElement).onclick = () => startFreshRun(runSeed);
  }
}

// ---------- input ----------
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  keys.add(k);
  sfx.unlock();
  if (screen === 'run' && ['arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  if (k === 'm') toggleMute();
  if (screen === 'intro') {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      startRunPhase();
      return;
    }
    if (battle === 1 && ['1', '2', '3'].includes(e.key)) {
      const h = HEROES[Number(e.key) - 1];
      if (h) selectHero(h.id);
      return;
    }
  }
  if (screen === 'result') {
    if (!run.won && (e.key === 'Enter' || e.key === ' ')) {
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
  if (screen === 'run' && (k === 'p' || e.key === 'Escape')) setPaused(!paused);
  if (screen === 'run') {
    if (e.key === '1') useSkill('cry');
    if (e.key === '2') useSkill('wall');
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
// A keyup that happens while the window is unfocused never arrives, so forget held keys.
window.addEventListener('blur', () => keys.clear());
const halfW = () => Math.min(W * 0.4, H * 0.42);
function pointerToX(clientX: number) {
  return Math.max(-X_LIMIT, Math.min(X_LIMIT, (clientX - W / 2) / halfW()));
}
canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  if (screen !== 'run' || paused) return;
  dragging = true;
  canvas.setPointerCapture(e.pointerId);
  targetX = pointerToX(e.clientX);
});
canvas.addEventListener('pointermove', (e) => {
  if (screen === 'run' && dragging && !paused) targetX = pointerToX(e.clientX);
});
canvas.addEventListener('pointerup', () => (dragging = false));
canvas.addEventListener('pointercancel', () => (dragging = false));

// ---------- drawing helpers ----------
const unit = () => Math.min(W, H);
/** Height in pixels of a soldier at scale 1 (the squad's own depth). */
const soldierH = () => unit() * 0.1;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const hash = (n: number) => (Math.imul(n + 1, 2654435761) >>> 0) / 4294967296;
function roundRect(x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
const isLight = (c: string) => {
  if (!/^#[0-9a-f]{6}$/i.test(c)) return true;
  const n = parseInt(c.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
};
function text(s: string, x: number, y: number, size: number, color = INK, align: CanvasTextAlign = 'center') {
  ctx.font = `800 ${Math.max(8, size)}px 'Trebuchet MS', system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(2, size * 0.2);
  ctx.strokeStyle = isLight(color) ? 'rgba(42,38,34,0.9)' : 'rgba(248,241,222,0.92)';
  ctx.lineJoin = 'round';
  ctx.strokeText(s, x, y);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}
function panel(x: number, y: number, w: number, h: number) {
  ctx.fillStyle = 'rgba(42,38,34,0.2)';
  roundRect(x + 3, y + 3, w, h, 4);
  ctx.fill();
  roundRect(x, y, w, h, 4);
  ctx.fillStyle = PAPER_LIGHT;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();
}

// ---------- camera ----------
const F = 16;
function proj(x: number, d: number) {
  const s = F / (F + Math.max(d, -F * 0.8));
  const horizon = H * 0.03;
  const base = H * 0.77;
  return { sx: W / 2 + x * halfW() * s, sy: horizon + (base - horizon) * s, s };
}

// ---------- scene ----------
function drawGround() {
  const b = biomeFor(run.level.battle);
  setBiome(b);
  const hold = run.level.mode === 'hold';
  const horizon = H * 0.03;
  const base = H * 0.77;
  const sideBase = hold ? (b.id === 'ember' ? '#8c6a62' : '#9ab4c0') : b.wash;
  const sideDark = hold ? (b.id === 'ember' ? '#75544d' : '#83a0ae') : b.washDark;
  ctx.fillStyle = sideBase;
  ctx.fillRect(0, 0, W, H);
  // Paper road (or flagstone bridge deck in Hold mode) with contour-banded land/water on both sides.
  const tex = hold ? bridgeTexture() : roadTexture();
  const step = 2;
  let prevBand = Number.NaN;
  const rippleShift = hold ? now * 1.2 : 0;
  for (let y = Math.ceil(horizon) + 2; y < H; y += step) {
    const sc = (y - horizon) / (base - horizon);
    if (sc <= 0.02) continue;
    const d = F / sc - F;
    const v = (((run.z + d) * 14) % 256 + 256) % 256;
    const w = 2 * halfW() * sc;
    const band = Math.floor((run.z + d + rippleShift) / (hold ? 5 : 7));
    if (band % 2 !== 0) {
      ctx.fillStyle = sideDark;
      ctx.fillRect(0, y, W / 2 - w / 2, step + 0.6);
      ctx.fillRect(W / 2 + w / 2, y, W / 2 - w / 2, step + 0.6);
    }
    if (prevBand !== band) {
      ctx.fillStyle = hold ? 'rgba(248,241,222,0.28)' : 'rgba(42,38,34,0.2)';
      ctx.fillRect(0, y, W / 2 - w / 2, 1.3);
      ctx.fillRect(W / 2 + w / 2, y, W / 2 - w / 2, 1.3);
      prevBand = band;
    }
    ctx.drawImage(tex, 0, Math.floor(v) * 2, 512, 2, W / 2 - w / 2, y, w, step + 0.6);
  }
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  if (hold) {
    // Stone bridge parapet walls along both edges.
    for (const side of [-1, 1]) {
      const inNear = proj(side * 1.0, -F * 0.8);
      const inFar = proj(side * 1.0, 400);
      const outNear = proj(side * 1.16, -F * 0.8);
      const outFar = proj(side * 1.16, 400);
      ctx.fillStyle = '#c9bfa8';
      ctx.beginPath();
      ctx.moveTo(inNear.sx, inNear.sy);
      ctx.lineTo(outNear.sx, outNear.sy);
      ctx.lineTo(outFar.sx, outFar.sy);
      ctx.lineTo(inFar.sx, inFar.sy);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(inNear.sx, inNear.sy);
      ctx.lineTo(inFar.sx, inFar.sy);
      ctx.moveTo(outNear.sx, outNear.sy);
      ctx.lineTo(outFar.sx, outFar.sy);
      ctx.stroke();
    }
  } else {
    for (const side of [-1, 1]) {
      // Road edge: a bold ink line with a thin partner outside it.
      for (const [off, lw] of [[1.0, 3], [1.07, 1.2]] as const) {
        const a = proj(side * off, -F * 0.8);
        const z = proj(side * off, 400);
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(z.sx, z.sy);
        ctx.stroke();
      }
    }
  }
  // Dashed lane lines, drawn in world space so the dashes scroll with the road.
  ctx.globalAlpha = 0.55;
  for (const x of [-0.33, 0.33]) {
    for (let k = 0; k < 40; k++) {
      const d0 = k * 3 - (run.z % 3);
      const a = proj(x, d0);
      const z = proj(x, d0 + 1.4);
      ctx.lineWidth = Math.max(1, 2.2 * a.s);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(z.sx, z.sy);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

type Drawable = { d: number; draw: () => void };

function drawBridgeMerlon(side: number, d: number) {
  const p = proj(side * 1.09, d);
  const pw = Math.max(4, unit() * 0.048 * p.s);
  const ph = Math.max(5, unit() * 0.056 * p.s);
  if (p.sx + pw < 0 || p.sx - pw > W) return;
  ctx.fillStyle = '#d8cfb8';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.2, 2.2 * p.s);
  ctx.fillRect(p.sx - pw / 2, p.sy - ph, pw, ph);
  ctx.strokeRect(p.sx - pw / 2, p.sy - ph, pw, ph);
  // Capstone highlight.
  ctx.fillStyle = '#ece5d2';
  ctx.fillRect(p.sx - pw * 0.58, p.sy - ph - ph * 0.16, pw * 1.16, ph * 0.22);
  ctx.strokeRect(p.sx - pw * 0.58, p.sy - ph - ph * 0.16, pw * 1.16, ph * 0.22);
}

function drawTree(side: number, i: number, k: number, d: number) {
  const h1 = hash(i * 7 + k * 31 + (side > 0 ? 5 : 0));
  const h2 = hash(i * 13 + k * 17 + 3);
  const h3 = hash(i * 19 + k * 5 + 11);
  const p = proj(side * (1.42 + k * 0.55 + h1 * 0.35), d + (h2 - 0.5) * 3);
  const size = unit() * 0.21 * p.s * (0.8 + h3 * 0.5);
  if (p.sx + size / 2 < 0 || p.sx - size / 2 > W) return;
  const img = treeSprite(Math.floor(h2 * 5));
  ctx.drawImage(img, p.sx - size / 2, p.sy - size * 0.68, size, size);
}

function groupLayout(f: Foe, count: number, cols: number, spacing: number, rowGap: number) {
  const pts: { x: number; d: number }[] = [];
  const rows = Math.ceil(count / cols);
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const inRow = Math.min(cols, count - r * cols);
    const x = LANES[f.lane] + (c - (inRow - 1) / 2) * spacing + (r % 2 ? spacing * 0.25 : 0);
    pts.push({ x, d: (rows - 1 - r) * rowGap });
  }
  return pts;
}

/** 1 when nearer than `near`, fading to 0 at `far`: keeps labels from piling up at the horizon. */
const farFade = (d: number, near: number, far: number) => Math.max(0, Math.min(1, (far - d) / (far - near)));

function foeTier(f: Foe) {
  return Math.round((f.atkMul - 1) / TIER_STEP);
}

function drawFoe(f: Foe, d: number) {
  const recoil = foeRecoil.get(f) ?? 0;
  const dd = d + recoil;
  const p = proj(LANES[f.lane], dd);
  const n = foeCount(f);
  const maxShown = f.big ? 28 : 12;
  const shown = Math.max(1, Math.ceil(maxShown * Math.max(0, f.hp / f.maxHp)));
  const cols = f.big ? 7 : 4;
  const spacing = f.big ? 0.092 : 0.1;
  const flashing = (foeFlash.get(f) ?? 0) > now;
  const h = soldierH() * (f.big ? 1.25 : 0.95);
  const layout = groupLayout(f, shown, cols, spacing, f.big ? 0.5 : 0.55);
  // Faint ground ring so the unit type of the group reads at a glance; highlights when firing on you in the finale.
  const firingOnYou = f.big && run.phase === 'finale' && !run.finished && Math.abs(LANES[f.lane] - run.x) <= FOE_WIDTH;
  if (firingOnYou) {
    const lead = proj(run.x, 1.2);
    ctx.save();
    ctx.strokeStyle = `rgba(200,64,42,${0.25 + 0.15 * Math.sin(now * 9)})`;
    ctx.lineWidth = Math.max(2, 3 * p.s);
    ctx.setLineDash([8, 8]);
    ctx.lineDashOffset = -now * 36;
    ctx.beginPath();
    ctx.moveTo(p.sx, p.sy - h * p.s * 0.15);
    ctx.lineTo(lead.sx, lead.sy - soldierH() * 0.25);
    ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = ENEMY;
  ctx.lineWidth = Math.max(1.5, (firingOnYou ? 3.4 : 2.4) * p.s);
  ctx.setLineDash(firingOnYou ? [] : [7, 5]);
  ctx.beginPath();
  ctx.ellipse(p.sx, p.sy - h * p.s * 0.1, halfW() * p.s * (f.big ? 0.3 : 0.2), h * p.s * 0.35, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // Commander standard on the largest finale flank so the main 50% group stands out immediately.
  if (f.big && run.level.finale.every((other) => other.maxHp <= f.maxHp)) {
    const poleX = p.sx;
    const poleBaseY = p.sy - h * p.s * 0.4;
    const poleH = h * p.s * 1.65;
    const wave = Math.sin(now * 6) * h * p.s * 0.1;
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(2, 3 * p.s);
    ctx.beginPath();
    ctx.moveTo(poleX, poleBaseY);
    ctx.lineTo(poleX, poleBaseY - poleH);
    ctx.stroke();
    ctx.fillStyle = ENEMY;
    ctx.beginPath();
    ctx.moveTo(poleX, poleBaseY - poleH + h * p.s * 0.05);
    ctx.lineTo(poleX + h * p.s * 0.85, poleBaseY - poleH + h * p.s * 0.24 + wave);
    ctx.lineTo(poleX + h * p.s * 0.65, poleBaseY - poleH + h * p.s * 0.4 + wave * 0.6);
    ctx.lineTo(poleX + h * p.s * 0.85, poleBaseY - poleH + h * p.s * 0.54 + wave);
    ctx.lineTo(poleX, poleBaseY - poleH + h * p.s * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Gold trim stripe on the commander banner.
    ctx.fillStyle = '#e8b94a';
    ctx.beginPath();
    ctx.arc(poleX, poleBaseY - poleH, Math.max(2.5, 4 * p.s), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  const sorted = layout.map((q, i) => ({ ...q, i })).sort((a, b) => b.d - a.d);
  for (const q of sorted) {
    const pp = proj(q.x, dd + q.d);
    const frame = Math.floor(now * (f.big ? 4 : 9) + q.i * 1.7) % FRAMES;
    const jitter = flashing ? rand(-1, 1) * 2 : 0;
    drawSoldier(ctx, SOLDIER, true, foeTier(f), frame, pp.sx + jitter, pp.sy, h * pp.s);
  }
  if (flashing) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,240,200,0.28)';
    ctx.beginPath();
    ctx.ellipse(p.sx, p.sy - h * p.s * 0.45, halfW() * p.s * (f.big ? 0.3 : 0.2), h * p.s * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  const labelA = f.big ? 1 : farFade(d, 100, 140);
  if (labelA <= 0) return;
  ctx.globalAlpha = labelA;
  const bw = halfW() * p.s * (f.big ? 0.55 : 0.34);
  const by = p.sy + h * p.s * 0.28;
  const bh = Math.max(5, h * p.s * 0.1);
  ctx.fillStyle = INK;
  ctx.fillRect(p.sx - bw / 2 - 1.5, by - 1.5, bw + 3, bh + 3);
  ctx.fillStyle = ENEMY;
  ctx.fillRect(p.sx - bw / 2, by, bw * Math.max(0, f.hp / f.maxHp), bh);
  text(String(n), p.sx, by + bh + h * p.s * 0.2, Math.max(12, h * p.s * 0.3), INK);
  ctx.globalAlpha = 1;
}

function drawBarrel(f: Foe, d: number) {
  const recoil = foeRecoil.get(f) ?? 0;
  const p = proj(LANES[f.lane], d);
  const img = barrelSprite();
  const w = unit() * 0.12 * p.s;
  const h = (w * 100) / 96;
  const flashing = (foeFlash.get(f) ?? 0) > now;
  const wob = recoil > 0 ? Math.sin(now * 60) * w * 0.03 * recoil * 4 : 0;
  ctx.drawImage(img, p.sx - w / 2 + wob, p.sy - h * 0.9, w, h);
  if (flashing) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35;
    ctx.drawImage(img, p.sx - w / 2 + wob, p.sy - h * 0.9, w, h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
  const labelA = farFade(d, 80, 115);
  if (labelA <= 0) return;
  ctx.globalAlpha = labelA;
  text(String(foeCount(f)), p.sx, p.sy - h * 0.34, Math.max(12, w * 0.34), '#fff7e0');
  if (f.reward) {
    const bob = Math.sin(now * 3 + f.z) * w * 0.05;
    const col = REWARD_COLORS[f.reward.kind];
    drawRewardIcon(ctx, f.reward.kind, p.sx, p.sy - h * 1.08 + bob, w * 0.55, col);
    // Plate naming the prize, so the choice between barrels reads from afar.
    const lab = rewardLabel(run.squad, f.reward);
    const pw = Math.max(w * 1.9, unit() * 0.2 * p.s);
    const ph = pw * 0.36;
    const py = p.sy - h * 1.08 - w * 0.55 - ph * 1.05 + bob;
    ctx.fillStyle = PAPER_LIGHT;
    roundRect(p.sx - pw / 2, py, pw, ph, ph * 0.12);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.5, ph * 0.06);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(p.sx - pw / 2 + 2, py + ph * 0.86, pw - 4, ph * 0.1);
    // The sub line only fits once the plate is big enough; clamped to a minimum size it would spill out.
    const subSize = ph * 0.26;
    text(lab.title, p.sx, py + ph * (subSize >= 8 ? 0.38 : 0.48), Math.min(Math.max(10, ph * 0.46), pw * 0.17), INK);
    if (subSize >= 8) text(lab.sub, p.sx, py + ph * 0.69, Math.min(subSize, pw * 0.11), '#5a5346');
  }
  ctx.globalAlpha = 1;
}

function drawGate(g: Level['gates'][number], d: number) {
  const l = proj(LANES[g.lane] - 0.3, d);
  const r = proj(LANES[g.lane] + 0.3, d);
  const w = r.sx - l.sx;
  const h = unit() * 0.19 * l.s;
  const bad = g.kind === 'sub';
  ctx.globalAlpha = g.done ? 0.35 : 1;
  const pw = Math.max(4, w * 0.07);
  for (const px of [l.sx, r.sx]) {
    ctx.fillStyle = PAPER_LIGHT;
    ctx.fillRect(px - pw / 2, l.sy - h * 1.12, pw, h * 1.12);
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.5, 2.4 * l.s);
    ctx.strokeRect(px - pw / 2, l.sy - h * 1.12, pw, h * 1.12);
  }
  // Cloth banner hanging between the posts.
  const top = l.sy - h * 1.05;
  const ch = h * 0.86;
  ctx.fillStyle = bad ? ENEMY : biomeFor(run.level.battle).gate;
  ctx.beginPath();
  ctx.moveTo(l.sx + pw * 0.4, top);
  ctx.lineTo(r.sx - pw * 0.4, top);
  ctx.lineTo(r.sx - pw * 0.4, top + ch);
  const teeth = 5;
  for (let i = teeth; i >= 0; i--) {
    const xx = l.sx + pw * 0.4 + ((r.sx - l.sx - pw * 0.8) * i) / teeth;
    ctx.lineTo(xx, top + ch + (i % 2 ? h * 0.07 : 0));
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.5, 3 * l.s);
  ctx.stroke();
  // Folds.
  ctx.strokeStyle = 'rgba(248,241,222,0.28)';
  ctx.lineWidth = 1.5;
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.beginPath();
    ctx.moveTo(l.sx + w * f, top);
    ctx.lineTo(l.sx + w * f, top + ch);
    ctx.stroke();
  }
  if (bad) {
    // Diagonal hatching marks a bad gate without relying on colour alone.
    ctx.save();
    ctx.beginPath();
    ctx.rect(l.sx + pw * 0.4, top, w - pw * 0.8, ch);
    ctx.clip();
    ctx.strokeStyle = 'rgba(248,241,222,0.32)';
    ctx.lineWidth = Math.max(1, 2 * l.s);
    for (let hx = l.sx - ch; hx < r.sx; hx += Math.max(6, 11 * l.s)) {
      ctx.beginPath();
      ctx.moveTo(hx, top + ch);
      ctx.lineTo(hx + ch, top);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  text(gateLabel(g), (l.sx + r.sx) / 2, top + ch * 0.55, Math.min(h * 0.5, w * 0.38), g.done ? '#ccc' : '#fff4d6');
}

function drawWorld() {
  const items: Drawable[] = [];
  for (const g of run.level.gates) {
    const d = g.z - run.z;
    if (d < 0.3 || d > 220) continue;
    items.push({ d, draw: () => drawGate(g, d) });
  }
  for (const f of [...run.level.foes, ...run.level.finale]) {
    const d = f.z - run.z;
    if (!f.alive || d < -2 || d > 220) continue;
    items.push({ d, draw: () => (f.reward ? drawBarrel(f, d) : drawFoe(f, d)) });
  }
  if (run.level.mode === 'hold') {
    // Stone bridge battlements along the parapets.
    const sp = 5.5;
    for (let i = 0; i < 38; i++) {
      const d = i * sp - 2;
      if (d < -6) continue;
      for (const side of [-1, 1]) items.push({ d, draw: () => drawBridgeMerlon(side, d) });
    }
  } else {
    const sp = 3.4;
    const first = Math.floor((run.z - 8) / sp);
    for (let i = first; i < first + 62; i++) {
      const d = i * sp - run.z;
      if (d < -10) continue;
      for (const side of [-1, 1]) for (let k = 0; k < 2; k++) items.push({ d: d + k * 0.3, draw: () => drawTree(side, i, k, d) });
    }
  }
  items.sort((a, b) => b.d - a.d);
  for (const it of items) it.draw();
}

// ---------- squad ----------
function layoutCrowd(): CrowdPoint[] {
  const sum = run.squad.count;
  if (sum <= 0) return [];
  const total = Math.min(150, sum);
  const cols = Math.max(2, Math.min(12, Math.round(Math.sqrt(total * 1.7))));
  const spacing = 0.1;
  const rows = Math.ceil(total / cols);
  const pts: CrowdPoint[] = [];
  for (let k = 0; k < total; k++) {
    const r = Math.floor(k / cols);
    const c = k % cols;
    const inRow = Math.min(cols, total - r * cols);
    let x = run.x + (c - (inRow - 1) / 2) * spacing + (r % 2 ? spacing * 0.3 : 0) + (hash(k) - 0.5) * 0.02;
    // Keep the whole formation inside the walls and clear of the bottom skill bar.
    x = Math.max(-0.9, Math.min(0.9, x));
    pts.push({ x, d: 1.4 - r * Math.min(0.65, 3.3 / rows), t: SOLDIER, k });
  }
  return pts;
}

function drawCrowd() {
  crowdPts = layoutCrowd();
  const sum = run.squad.count;
  if (crowdPts.length === 0) return;
  const sorted = [...crowdPts].sort((a, b) => b.d - a.d);
  const pop = 1 + crowdPop * 0.12;
  {
    // A dashed command circle under the legion, like a unit marker on a battle map.
    let minX = run.x - 0.12;
    let maxX = run.x + 0.12;
    for (const q of crowdPts) {
      minX = Math.min(minX, q.x - 0.08);
      maxX = Math.max(maxX, q.x + 0.08);
    }
    minX = Math.max(-0.96, minX);
    maxX = Math.min(0.96, maxX);
    const cx = (minX + maxX) / 2;
    const rx = (maxX - minX) / 2;
    const c = proj(cx, 0.2);
    ctx.strokeStyle = PLAYER;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.ellipse(c.sx, c.sy - soldierH() * 0.2, rx * halfW() * c.s, soldierH() * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
  const plume = heroById(run.squad.heroId)?.color ?? '#d9a441';
  for (const p of sorted) {
    const pr = proj(p.x, p.d);
    const frame = (run.level.mode === 'hold' || run.phase === 'finale' ? 0 : Math.floor(now * 11 + p.k * 1.3)) % FRAMES;
    drawSoldier(ctx, p.t, false, run.squad.atkTier, frame, pr.sx, pr.sy, soldierH() * pr.s * pop, 1, 0, plume);
  }
  const lead = proj(run.x, 1.2);
  const top = lead.sy - soldierH() * 1.35;
  const shieldHits = Math.ceil(run.shield / SOLDIER_STATS.hp - 1e-9);
  panel(lead.sx - unit() * 0.06, top - unit() * 0.03, unit() * 0.12, unit() * 0.06);
  text(String(sum), lead.sx, top, unit() * 0.045 * (1 + crowdPop * 0.25), sum >= run.squad.cap ? '#8a5a10' : INK);
  if (shieldHits > 0) {
    const sx = lead.sx + unit() * 0.068;
    const sw = unit() * 0.072;
    const sh = unit() * 0.044;
    roundRect(sx, top - sh / 2, sw, sh, 4);
    ctx.fillStyle = '#d7ecf3';
    ctx.fill();
    ctx.strokeStyle = '#2a6f8a';
    ctx.lineWidth = 2;
    ctx.stroke();
    drawHudIcon(ctx, 'shield', sx + sh * 0.42, top, sh * 0.56);
    text(String(shieldHits), sx + sh * 0.8 + (sw - sh * 0.8) * 0.45, top, unit() * 0.026, '#2a6f8a');
  }
  if (run.skills.cry.active > 0) {
    ctx.strokeStyle = `rgba(232,160,74,${0.45 + 0.3 * Math.sin(now * 14)})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(lead.sx, lead.sy - unit() * 0.02, unit() * 0.2, unit() * 0.11, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (run.skills.wall.active > 0) {
    ctx.fillStyle = 'rgba(120,160,216,0.16)';
    ctx.strokeStyle = 'rgba(127,166,216,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(lead.sx, lead.sy - unit() * 0.03, unit() * 0.22, unit() * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

// ---------- projectiles and particles ----------
function foeScreen(f: Foe) {
  const d = f.z - run.z + (foeRecoil.get(f) ?? 0);
  return proj(LANES[f.lane], d);
}

/** A rotating dashed ring on whatever the squad is currently shooting. */
function drawTargetMark() {
  const t = run.target;
  if (!t || run.finished) return;
  const p = foeScreen(t);
  const rx = halfW() * p.s * (t.big ? 0.34 : t.reward ? 0.1 : 0.24);
  const cy = p.sy - soldierH() * p.s * (t.reward ? 0.5 : 0.55);
  ctx.save();
  ctx.strokeStyle = t.reward ? '#7a5bd0' : ENEMY;
  ctx.lineWidth = Math.max(2, 3 * p.s);
  ctx.setLineDash([9, 7]);
  ctx.lineDashOffset = -now * 24;
  ctx.beginPath();
  ctx.ellipse(p.sx, cy, rx, rx * 0.75, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawProjectiles() {
  drawTargetMark();
  for (const p of projs) {
    const fromP = p.fromFoe ? foeScreen(p.fromFoe) : proj(run.x + p.jx, p.jd);
    const toP = p.toFoe ? foeScreen(p.toFoe) : proj(run.x + p.jx, 0.5);
    const lift = soldierH();
    const fy = fromP.sy - lift * fromP.s * 0.55;
    const ty = toP.sy - lift * toP.s * (p.toFoe?.reward ? 0.5 : 0.55) + p.jy * unit();
    const fx = fromP.sx + (p.fromFoe ? p.jx * halfW() * fromP.s : 0);
    const at = (u: number) => ({
      x: fx + (toP.sx - fx) * u,
      y: fy + (ty - fy) * u - Math.sin(u * Math.PI) * p.arc * unit() * ((fromP.s + toP.s) / 2),
    });
    const a = at(p.u);
    const b = at(Math.min(1, p.u + 0.05));
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const sc = fromP.s + (toP.s - fromP.s) * p.u;
    const len = unit() * (p.type === 'javelin' ? 0.055 : p.type === 'bullet' ? 0.05 : 0.04) * Math.max(0.55, sc);
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(ang);
    const enemy = !!p.fromFoe;
    if (p.type === 'bullet') {
      const tr = ctx.createLinearGradient(-len * 2.2, 0, 0, 0);
      tr.addColorStop(0, 'rgba(255,200,90,0)');
      tr.addColorStop(1, enemy ? 'rgba(255,120,90,0.9)' : 'rgba(255,236,160,0.95)');
      ctx.fillStyle = tr;
      ctx.fillRect(-len * 2.2, -len * 0.05, len * 2.2, len * 0.1);
      ctx.fillStyle = '#fffbe8';
      ctx.fillRect(-len * 0.1, -len * 0.08, len * 0.3, len * 0.16);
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
      // Arrow / javelin: glowing trail, wooden shaft, bright head.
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

function drawDecalsAndCorpses() {
  for (const p of particles) {
    if (p.wz === undefined || p.wx === undefined) continue;
    if (p.wz - run.z < -3) continue;
    const pr = proj(p.wx, p.wz - run.z);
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
  const dead = particles.filter((p) => p.kind === 'corpse' && p.wz !== undefined && p.wz - run.z >= -3).sort((a, b) => (b.wz ?? 0) - (a.wz ?? 0));
  for (const p of dead) {
    const pr = proj(p.wx ?? 0, (p.wz ?? 0) - run.z);
    const age = p.max - p.life;
    const fade = Math.min(1, p.life / 1.2);
    const toss = Math.max(0, p.vy * age + 0.5 * p.g * age * age) * pr.s;
    const lieAmt = Math.min(1, age / 0.45);
    drawSoldier(ctx, p.type ?? 'phalanx', !!p.enemy, p.tier ?? 0, 0, pr.sx + p.vx * age * pr.s, pr.sy - toss, soldierH() * pr.s, fade * 0.95, (p.dir ?? 1) * lieAmt * (Math.PI / 2) * 0.95);
  }
}

function drawParticles() {
  for (const p of particles) {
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
      // Reward flying from the broken barrel into the squad.
      const lead = proj(run.x, 1.2);
      const u = 1 - a;
      const ex = lead.sx;
      const ey = lead.sy - soldierH() * 0.6;
      const x = p.x + (ex - p.x) * u * u;
      const y = p.y + (ey - p.y) * u * u - Math.sin(u * Math.PI) * unit() * 0.12;
      ctx.globalAlpha = Math.min(1, a * 4);
      drawRewardIcon(ctx, p.reward ?? 'atk', x, y, unit() * 0.06 * (1.3 - u * 0.5), p.color);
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

let gradeCache: HTMLCanvasElement | null = null;
let gradeKey = '';
/** Distance fog, warm grade and edge vignette are static, so render them once per window size. */
function drawFogAndGrade() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const key = `${W}x${H}@${dpr}`;
  if (!gradeCache || gradeKey !== key) {
    const c = document.createElement('canvas');
    c.width = Math.round(W * dpr);
    c.height = Math.round(H * dpr);
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.scale(dpr, dpr);
    const fog = g.createLinearGradient(0, 0, 0, H * 0.3);
    fog.addColorStop(0, 'rgba(243,234,211,1)');
    fog.addColorStop(1, 'rgba(243,234,211,0)');
    g.fillStyle = fog;
    g.fillRect(0, 0, W, H * 0.3);
    const v = g.createRadialGradient(W / 2, H * 0.55, Math.min(W, H) * 0.45, W / 2, H * 0.55, Math.max(W, H) * 0.85);
    v.addColorStop(0, 'rgba(42,38,34,0)');
    v.addColorStop(1, 'rgba(42,38,34,0.16)');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    gradeCache = c;
    gradeKey = key;
  }
  ctx.drawImage(gradeCache, 0, 0, W, H);
}

// ---------- HUD ----------
function drawRunHud() {
  const u = unit();
  const prog = runProgress(run);
  const bw = W * 0.5;
  const bx = W / 2 - bw / 2;
  // Route line like a campaign map: dashed ahead, solid behind, a marker for you and a flag at the enemy.
  const ry = Math.max(18, H * 0.03);
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(bx, ry);
  ctx.lineTo(bx + bw, ry);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(bx, ry);
  ctx.lineTo(bx + bw * prog, ry);
  ctx.stroke();
  ctx.fillStyle = ENEMY;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx + bw, ry + 6);
  ctx.lineTo(bx + bw, ry - 11);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(bx + bw, ry - 11);
  ctx.lineTo(bx + bw + 12, ry - 7);
  ctx.lineTo(bx + bw, ry - 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(bx + bw * prog, ry, 6, 0, Math.PI * 2);
  ctx.fillStyle = PLAYER;
  ctx.fill();
  ctx.stroke();
  // Squad panel: size, weapon, armour, and optional Aegis shield.
  const rowH = u * 0.05;
  const px = Math.max(16, W * 0.025);
  const py = Math.max(30, H * 0.045);
  const n = run.squad.count;
  const shieldHits = Math.ceil(run.shield / SOLDIER_STATS.hp - 1e-9);
  const hasShield = shieldHits > 0;
  panel(px, py, u * 0.36, rowH * (hasShield ? 3.1 : 2.5));
  ctx.fillStyle = PLAYER;
  ctx.beginPath();
  ctx.arc(px + 14, py + rowH * 0.7, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  text(`${n}`, px + 28, py + rowH * 0.7, u * 0.04, INK, 'left');
  const countW = ctx.measureText(`${n}`).width;
  text(`/${run.squad.cap}`, px + 34 + countW, py + rowH * 0.7, u * 0.026, n >= run.squad.cap ? '#8a5a10' : '#6b6458', 'left');
  const iconSz = Math.max(12, u * 0.028);
  const rate = run.squad.fireRate ?? 1;
  const rateTxt = rate > 1.01 ? ` ×${rate.toFixed(2).replace(/\.?0+$/, '')}` : '';
  drawHudIcon(ctx, 'weapon', px + 14, py + rowH * 1.35, iconSz);
  text(`${weaponAt(run.squad.atkTier).name}${rateTxt}`, px + 28, py + rowH * 1.35, u * 0.026, '#8a5a10', 'left');
  drawHudIcon(ctx, 'armour', px + 14, py + rowH * 2.0, iconSz);
  text(`Armour ${run.squad.defTier}`, px + 28, py + rowH * 2.0, u * 0.026, PLAYER, 'left');
  if (hasShield) {
    drawHudIcon(ctx, 'shield', px + 14, py + rowH * 2.65, iconSz);
    text(`Aegis ${shieldHits}`, px + 28, py + rowH * 2.65, u * 0.026, '#2a6f8a', 'left');
  }
  // Remaining finale army.
  let left = 0;
  for (const f of run.level.finale) left += foeCount(f);
  const ew = u * 0.3;
  const ex0 = W - ew - px;
  panel(ex0, py, ew, rowH * 1.9);
  text('ENEMY ARMY', ex0 + ew / 2, py + u * 0.022, u * 0.024, ENEMY);
  text(`${left}`, ex0 + ew / 2, py + u * 0.022 + rowH * 0.95, u * 0.04, INK);
  if (run.phase === 'finale') {
    const threats = run.level.finale.filter((f) => f.alive && Math.abs(LANES[f.lane] - run.x) <= FOE_WIDTH).length;
    const bannerA = finaleBannerUntil > now ? Math.min(1, (finaleBannerUntil - now) * 1.4) : 0;
    if (bannerA > 0) {
      ctx.save();
      ctx.globalAlpha = bannerA;
      const bw2 = Math.min(W * 0.72, u * 0.7);
      const bh2 = Math.min(54, u * 0.09);
      panel(W / 2 - bw2 / 2, H * 0.14 - bh2 / 2, bw2, bh2);
      text(`FINAL CLASH · BATTLE ${run.level.battle}`, W / 2, H * 0.14, Math.min(u * 0.04, 24), ENEMY);
      ctx.restore();
    } else if (!run.finished) {
      const hint = threats > 1 ? `${threats} flanks firing — steer to an edge` : 'FINALE: clear the remaining flanks';
      text(hint, W / 2, H * 0.18, Math.min(u * 0.032, 21), threats > 1 ? ENEMY : '#8a5a10');
    }
  }
}

function drawFloaters() {
  floaters = floaters.filter((f) => now - f.born < f.life);
  for (const f of floaters) {
    const age = now - f.born;
    ctx.globalAlpha = Math.max(0, 1 - (age / f.life) ** 2);
    text(f.text, f.x, f.y - age * unit() * 0.08, f.size, f.color);
    ctx.globalAlpha = 1;
  }
}

function drawVignette() {
  if (vignette <= 0.01) return;
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, 'rgba(150,20,20,0)');
  g.addColorStop(1, `rgba(150,20,20,${Math.min(0.6, vignette)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function updateSkillButtons() {
  bottom.querySelectorAll<HTMLButtonElement>('.skill').forEach((b) => {
    const id = b.dataset.skill as SkillId;
    const s = run.skills[id];
    const disabled = s.cd > 0 || run.finished;
    if (b.disabled !== disabled) b.disabled = disabled;
    // Writing styles every frame forces a style recalc; only write when the rounded value moves.
    const width = `${Math.round((s.cd / skillSpec(run.squad.heroId, id).cooldown) * 1000) / 10}%`;
    const cd = b.querySelector('.cd') as HTMLElement;
    if (cd.style.width !== width) cd.style.width = width;
    const outline = s.active > 0 ? '3px solid #c8402a' : '';
    if (b.style.outline !== outline) b.style.outline = outline;
  });
}

// ---------- effects driven by the simulation ----------
function crowdWorldPoint(): { x: number; d: number } {
  if (crowdPts.length === 0) return { x: run.x, d: 0 };
  const p = crowdPts[Math.floor(Math.random() * crowdPts.length)];
  return { x: p.x, d: p.d };
}
function crowdScreenPoint(): { x: number; y: number } {
  const w = crowdWorldPoint();
  const pr = proj(w.x, w.d);
  return { x: pr.sx, y: pr.sy - soldierH() * 0.5 * pr.s };
}

function burst(x: number, y: number, color: string, n: number, speed: number, kind: Particle['kind'] = 'spark', size = 3) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.4 + Math.random());
    particles.push({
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

function spawnCorpse(wx: number, wz: number, type: UnitType, enemy: boolean, tier: number) {
  particles.push({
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
    particles.push({ kind: 'decal', x: 0, y: 0, vx: 0, vy: 0, g: 0, life: 7, max: 7, size: unit() * rand(0.012, 0.03), color: enemy ? '#c8402a' : '#2f3f7a', wx: wx + rand(-0.03, 0.03), wz: wz + rand(-0.3, 0.3) });
  }
}

function processSimEvents(dt: number) {
  if (run.phase === 'finale' && prevPhase !== 'finale') {
    sfx.finale();
    finaleBannerUntil = now + 2.2;
    shake = Math.max(shake, 0.3);
  }
  prevPhase = run.phase;
  const lead = proj(run.x, 1.2);
  for (const p of run.popups) {
    // Stack messages that are on screen together instead of drawing them on top of each other.
    const size = unit() * 0.04;
    const slot = Math.min(4, floaters.filter((f) => f.stack && now - f.born < 1.1).length);
    floaters.push({ text: p.text, color: p.good ? '#2d6a3a' : '#b8322e', born: now, x: lead.sx, y: lead.sy - soldierH() * 1.9 - slot * size * 1.35, life: 1.8, size, stack: true });
    if (p.kind === 'gate') {
      if (p.good) {
        sfx.gateGood();
        crowdPop = 1;
        const col = '#9ec4f0';
        for (let i = 0; i < 28; i++) {
          particles.push({ kind: 'confetti', x: lead.sx + rand(-1, 1) * unit() * 0.12, y: lead.sy - unit() * 0.05, vx: rand(-220, 220), vy: rand(-520, -180), g: 800, life: rand(0.5, 1), max: 1, size: unit() * 0.01, color: i % 3 === 0 ? '#f1d98a' : col });
        }
      } else {
        sfx.gateBad();
        shake = Math.max(shake, 0.35);
        vignette = Math.max(vignette, 0.25);
      }
    } else if (p.kind === 'pickup') {
      sfx.pickup();
      burst(lead.sx, lead.sy - soldierH(), '#d99a1c', 22, 300);
    } else if (p.kind === 'crash') {
      sfx.crash();
      shake = Math.max(shake, 0.9);
      vignette = Math.max(vignette, 0.45);
      burst(lead.sx, lead.sy - unit() * 0.05, '#b8322e', 24, 380);
    }
  }
  // Squad volleys: the projectile style follows the current weapon.
  const total = run.squad.count;
  if (run.target && !run.finished && total > 0) {
    shotAcc += dt * (14 + Math.min(80, total * 0.55)) * (run.squad.fireRate ?? 1);
    while (shotAcc >= 1) {
      shotAcc -= 1;
      const type = weaponAt(run.squad.atkTier).proj;
      const src = crowdWorldPoint();
      const dur = type === 'arrow' ? 0.4 : type === 'javelin' ? 0.3 : type === 'bullet' ? 0.18 : 0.34;
      projs.push({ u: 0, dur, type, fromFoe: null, toFoe: run.target, arc: type === 'arrow' ? 0.1 : type === 'javelin' ? 0.035 : 0.02, jx: src.x - run.x, jd: src.d, jy: rand(-0.02, 0.02) });
      if (Math.random() < 0.25) {
        const sp = proj(src.x, src.d);
        burst(sp.sx, sp.sy - soldierH() * sp.s * 0.7, '#d99a1c', 2, 110, 'spark', 2.5);
      }
      sfx.shot();
    }
  } else {
    shotAcc = 0;
  }
  // Foes in range shoot back.
  const shooters: Foe[] = [];
  for (const f of [...run.level.foes, ...run.level.finale]) {
    const d = f.z - run.z;
    if (f.alive && !f.reward && d >= 0 && d <= FOE_RANGE && Math.abs(LANES[f.lane] - run.x) <= FOE_WIDTH) shooters.push(f);
  }
  if (shooters.length > 0 && !run.finished) {
    foeShotAcc += dt * 6 * shooters.length;
    while (foeShotAcc >= 1) {
      foeShotAcc -= 1;
      const f = shooters[Math.floor(Math.random() * shooters.length)];
      projs.push({ u: 0, dur: 0.45, type: 'javelin', fromFoe: f, toFoe: null, arc: 0.03, jx: rand(-1, 1) * 0.08, jd: 0, jy: rand(-0.02, 0.02) });
    }
  } else {
    foeShotAcc = 0;
  }
  // Projectile flight and impacts.
  for (const p of projs) {
    p.u += dt / p.dur;
    if (p.u >= 1) {
      if (p.toFoe) {
        const to = foeScreen(p.toFoe);
        const sz = Math.max(0.5, to.s);
        const ix = to.sx + rand(-1, 1) * unit() * 0.035 * to.s;
        const iy = to.sy - soldierH() * to.s * rand(0.2, 0.8);
        if (p.toFoe.reward) {
          burst(ix, iy, '#b98048', 3, 200 * sz, 'chip', Math.max(2, 4 * sz));
          burst(ix, iy, '#d99a1c', 2, 140 * sz, 'spark', 2.5);
        } else {
          burst(ix, iy, '#d99a1c', 3, 170 * sz, 'spark', Math.max(2, 3.5 * sz));
          if (Math.random() < 0.4) burst(ix, iy, '#8a1f1a', 2, 90 * sz, 'puff', Math.max(2, 3 * sz));
        }
        foeFlash.set(p.toFoe, now + 0.07);
        foeRecoil.set(p.toFoe, Math.min(p.toFoe.big ? 0.35 : 0.8, (foeRecoil.get(p.toFoe) ?? 0) + (p.toFoe.big ? 0.05 : 0.14)));
        sfx.hit();
      } else if (p.fromFoe) {
        const c = crowdScreenPoint();
        burst(c.x, c.y, '#e8b0a0', 3, 130);
        vignette = Math.max(vignette, 0.1);
        shake = Math.max(shake, 0.1);
      }
    }
  }
  projs = projs.filter((p) => p.u < 1);
  for (const [f, v] of foeRecoil) foeRecoil.set(f, Math.max(0, v - dt * 1.4));
  // Units lost: soldiers fall in the road behind the formation.
  const nowTotal = run.squad.count;
  if (nowTotal < prevTotal) {
    const k = prevTotal - nowTotal;
    for (let i = 0; i < Math.min(10, k); i++) {
      const w = crowdWorldPoint();
      spawnCorpse(w.x, run.z + w.d, SOLDIER, false, run.squad.atkTier);
    }
    vignette = Math.max(vignette, Math.min(0.5, 0.1 + k * 0.03));
    if (now - lastLossText > 0.3) {
      lastLossText = now;
      const c = crowdScreenPoint();
      floaters.push({ text: `-${k}`, color: '#b8322e', born: now, x: c.x + rand(-12, 12), y: c.y - soldierH() * 0.6, life: 0.8, size: unit() * 0.032 });
    }
  }
  prevTotal = nowTotal;
  // Foes (and barrels) that are destroyed.
  for (const f of [...run.level.foes, ...run.level.finale]) {
    const was = foeWasAlive.get(f) ?? f.alive;
    if (was && !f.alive && f.hp <= 0) {
      const p = foeScreen(f);
      if (f.reward) {
        burst(p.sx, p.sy - unit() * 0.05 * p.s, '#b98048', 16, 380 * Math.max(0.6, p.s), 'chip', Math.max(3, 6 * p.s));
        burst(p.sx, p.sy - unit() * 0.05 * p.s, '#d99a1c', 16, 320 * Math.max(0.6, p.s));
        burst(p.sx, p.sy, '#a89a7a', 8, 120, 'puff', unit() * 0.012);
        const rewardColor = REWARD_COLORS[f.reward.kind];
        particles.push({ kind: 'icon', x: p.sx, y: p.sy - unit() * 0.1 * p.s, vx: 0, vy: 0, g: 0, life: 0.7, max: 0.7, size: 1, color: rewardColor, reward: f.reward.kind });
        shake = Math.max(shake, 0.2);
      } else {
        const cols = f.big ? 7 : 4;
        const shown = f.big ? 14 : 8;
        const lay = groupLayout(f, shown, cols, f.big ? 0.085 : 0.1, f.big ? 0.5 : 0.55);
        for (const q of lay) spawnCorpse(q.x, f.z + q.d, SOLDIER, true, foeTier(f));
        burst(p.sx, p.sy - soldierH() * p.s * 0.5, '#8a8372', f.big ? 30 : 16, 300 * Math.max(0.6, p.s), 'puff', unit() * 0.016 * Math.max(0.6, p.s));
        burst(p.sx, p.sy - soldierH() * p.s * 0.5, '#d99a1c', 16, 360 * Math.max(0.6, p.s));
        if (f.big) floaters.push({ text: 'GROUP DOWN', color: '#8a5a10', born: now, x: p.sx, y: p.sy - soldierH() * p.s * 1.6, life: 1.1, size: unit() * 0.04 });
        sfx.foeDown();
        shake = Math.max(shake, f.big ? 0.7 : 0.3);
      }
    }
    foeWasAlive.set(f, f.alive);
  }
  // Small damage numbers on whatever is being hit.
  for (const h of run.hits) foeDmg.set(h.foe, (foeDmg.get(h.foe) ?? 0) + h.dmg);
  // advanceRun only resets these when it steps; consume them so paused or finished frames don't replay them.
  run.popups = [];
  run.hits = [];
  if (now >= foeFlushAt) {
    foeFlushAt = now + 0.22;
    for (const [f, dmg] of foeDmg) {
      const d = f.z - run.z;
      if (dmg >= 1 && d > 0 && f.alive) {
        const p = foeScreen(f);
        const shown = f.reward ? Math.max(1, Math.round(dmg / 6)) : Math.round(dmg);
        // Offset barrel damage numbers to the side/lower half so they never cover the prize plate.
        const fx = f.reward ? p.sx + (f.lane === 2 ? -1 : 1) * unit() * 0.075 * Math.max(0.6, p.s) + rand(-6, 6) : p.sx + rand(-1, 1) * 18;
        const fy = f.reward ? p.sy - soldierH() * p.s * 0.45 : p.sy - soldierH() * p.s * 1.1;
        floaters.push({ text: `-${shown}`, color: '#8a5a10', born: now, x: fx, y: fy, life: 0.6, size: Math.max(11, unit() * 0.03 * Math.max(0.7, p.s)) });
      }
    }
    foeDmg.clear();
  }
  // Dust kicked up behind the formation.
  if (run.phase === 'run' && run.level.mode === 'march' && !run.finished) {
    dustAcc += dt * 16;
    while (dustAcc >= 1) {
      dustAcc -= 1;
      const c = crowdScreenPoint();
      particles.push({ kind: 'puff', x: c.x, y: c.y + soldierH() * 0.4, vx: rand(-14, 14), vy: rand(10, 30), g: 0, life: 0.6, max: 0.6, size: unit() * 0.008, color: '#9a927c' });
    }
  }
}

function updateParticles(dt: number) {
  for (const p of particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.g * dt;
  }
  particles = particles.filter((p) => p.life > 0);
  shake = Math.max(0, shake - dt * 2.4);
  vignette = Math.max(0, vignette - dt * 0.8);
  crowdPop = Math.max(0, crowdPop - dt * 3);
}

// ---------- main loop ----------
let last = performance.now();
function frame(t: number) {
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  // While paused the whole scene freezes: animations, floaters and shake all key off `now`.
  if (!paused) now += dt;

  if (screen === 'run') {
    let dir = 0;
    if (keys.has('arrowleft') || keys.has('a')) dir -= 1;
    if (keys.has('arrowright') || keys.has('d')) dir += 1;
    if (dir !== 0 && !paused) targetX = Math.max(-X_LIMIT, Math.min(X_LIMIT, targetX + dir * STEER_SPEED * dt * 1.4));
    const simDt = paused ? 0 : dt * speed;
    // Steering stays as responsive as at full speed; only the world slows down.
    if (!paused) advanceRun(run, simDt, targetX, 1 / speed);
    processSimEvents(simDt);
    if (run.finished && resultAt === 0) resultAt = now + 1.4;
    if (resultAt > 0 && now >= resultAt) {
      resultAt = 0;
      showResult();
    }
  } else if (screen === 'intro' && run.level.mode === 'march') {
    run.z = (run.z + RUN_SPEED * 0.4 * dt) % 40;
  }
  updateParticles(screen === 'run' ? (paused ? 0 : dt * speed) : dt);

  ctx.save();
  if (shake > 0 && !paused) {
    const a = shake * unit() * 0.012;
    ctx.translate(rand(-a, a), rand(-a, a));
  }
  const t0 = performance.now();
  drawGround();
  const t1 = performance.now();
  drawDecalsAndCorpses();
  drawWorld();
  const t2 = performance.now();
  drawCrowd();
  const t3 = performance.now();
  drawProjectiles();
  drawParticles();
  const t4 = performance.now();
  perf.ground = perf.ground * 0.9 + (t1 - t0) * 0.1;
  perf.world = perf.world * 0.9 + (t2 - t1) * 0.1;
  perf.crowd = perf.crowd * 0.9 + (t3 - t2) * 0.1;
  perf.fx = perf.fx * 0.9 + (t4 - t3) * 0.1;
  ctx.restore();
  drawFogAndGrade();
  drawVignette();
  drawRunHud();
  drawFloaters();
  if (screen === 'run' || screen === 'result') updateSkillButtons();
  requestAnimationFrame(frame);
}

showIntro();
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
      won: run.won,
      finale: run.level.finale.map((f) => foeCount(f)),
      particles: particles.length,
      projectiles: projs.length,
      perf: { ...perf },
    };
  },
  /** Dev only: time one full render including the GPU flush, per stage (milliseconds). */
  profile() {
    const out: Record<string, number> = {};
    const time = (name: string, fn: () => void) => {
      const a = performance.now();
      fn();
      ctx.getImageData(0, 0, 1, 1);
      out[name] = Math.round((performance.now() - a) * 10) / 10;
    };
    time('ground', drawGround);
    time('decals', drawDecalsAndCorpses);
    time('world', drawWorld);
    time('crowd', drawCrowd);
    time('fx', () => {
      drawProjectiles();
      drawParticles();
    });
    time('fog', drawFogAndGrade);
    time('hud', drawRunHud);
    return out;
  },
  /** Dev only: set the squad size to test crowd rendering. */
  giveUnits(n: number) {
    run.squad.count = n;
    run.squad.cap = Math.max(run.squad.cap, n * 3);
  },
  /** Advance the simulation (with the current steering) without waiting in real time. */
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
