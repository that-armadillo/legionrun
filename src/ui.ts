// DOM overlays: intro, campaign node map, camp, event, battle result, pause, and skill bar.
import {
  type HeroId,
  type PerkId,
  type RunTotals,
  type SkillId,
  type Squad,
  CAP_PER_BATTLE,
  HEROES,
  PERKS,
  WEAPONS,
  heroById,
  perkById,
  skillSpec,
  weaponAt,
} from './sim';
import { ARMOUR_CUT, type Level, type RunState, enemySetup, levelWarlord, mulberry32 } from './run';
import { WARLORDS, warlordFor } from './warlords';
import {
  type CampaignMap,
  type MapNode,
  NODE_INFO,
  getAvailableNodes,
  getCampOptions,
  getEventForNode,
} from './map';
import { type MetaState } from './storage';
import { sfx } from './audio';
import { INK, PLAYER, biomeFor } from './biome';
import { type FxState } from './fx';
import { unit } from './render';

export const SPEEDS = [
  { label: 'Calm', value: 0.55 },
  { label: 'Normal', value: 0.8 },
  { label: 'Fast', value: 1.0 },
  { label: 'Frantic', value: 1.25 },
];

export interface UIStateView {
  battle: number;
  runSeed: number;
  selectedHero: HeroId;
  squad: Squad;
  level: Level;
  run: RunState;
  map: CampaignMap | null;
  endless: boolean;
  hard: boolean;
  totals: RunTotals;
  meta: MetaState;
  speed: number;
  paused: boolean;
  now: number;
  W: number;
  H: number;
  hasSavedRun: boolean;
}

export interface UIActions {
  setUI: (html: string) => void;
  setBottom: (html: string) => void;
  getBottom: () => HTMLElement;
  getUI: () => HTMLElement;
  selectHero: (id: HeroId) => void;
  toggleHard: (v: boolean) => void;
  startRunPhase: () => void;
  startFreshRun: (seed?: number) => void;
  resumeSavedRun: () => void;
  pickNode: (node: MapNode) => void;
  afterNonCombatNode: (msg: string) => void;
  afterBattleLoot: (nextSquad: Squad) => void;
  continueEndless: () => void;
  useSkill: (id: SkillId) => void;
  setPaused: (p: boolean) => void;
  togglePause: () => void;
  toggleMute: () => void;
  setSpeed: (v: number) => void;
  openGuide: () => void;
  fx: FxState;
}

const armyLine = (n: number, cap: number, atk: number, def: number, fireRate = 1) =>
  `<b>${n}</b>/${cap} soldiers&nbsp;· ${weaponAt(atk).unitName}${fireRate > 1.01 ? ` ×${fireRate.toFixed(2).replace(/\.?0+$/, '')}` : ''}&nbsp;· Armour&nbsp;${def}`;

const armyChips = (n: number, atk: number, def: number, fireRate = 1) =>
  `<span class="chip"><span class="dot" style="background:${PLAYER}"></span>${n} soldiers</span> <span class="chip">${weaponAt(atk).name}${fireRate > 1.01 ? ` ×${fireRate.toFixed(2).replace(/\.?0+$/, '')}` : ''}</span> <span class="chip">Armour ${def}</span>`;

export function perkChips(perks?: PerkId[]): string {
  if (!perks || perks.length === 0) return '';
  return `<div class="row" style="margin-top:6px">${perks.map((id) => `<span class="chip" title="${perkById(id).desc}">${perkById(id).name}</span>`).join('')}</div>`;
}

function recapGrid(st: UIStateView): string {
  const hero = heroById(st.squad.heroId);
  return `
    <div class="recap-grid">
      <div><b>Commander:</b> ${hero ? hero.name : 'Marcus'}</div>
      <div><b>Battles Won:</b> ${st.totals.battlesWon}</div>
      <div><b>Gates Hit:</b> ${st.totals.gatesHit}</div>
      <div><b>Barrels Broken:</b> ${st.totals.barrelsBroken}</div>
      <div><b>Spoils Gained:</b> +${st.totals.spoilsGained}</div>
      <div><b>Soldiers Lost:</b> ${st.totals.lost}</div>
    </div>`;
}

/** A button that throws progress away asks for a second click first. */
function wireConfirm(btnId: string, fn: () => void) {
  const btn = document.getElementById(btnId) as HTMLButtonElement | null;
  if (!btn) return;
  const label = btn.textContent;
  let armed = false;
  btn.onclick = () => {
    if (armed) {
      fn();
      return;
    }
    armed = true;
    btn.textContent = 'Lose this run? Click again';
    btn.classList.add('danger');
    setTimeout(() => {
      armed = false;
      btn.textContent = label;
      btn.classList.remove('danger');
    }, 3000);
  };
}

function wireCopySeed(btnId: string, runSeed: number) {
  const btn = document.getElementById(btnId) as HTMLButtonElement | null;
  if (!btn) return;
  btn.onclick = () => {
    const url = `${location.origin}${location.pathname}?seed=${runSeed}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(
        () => {
          btn.textContent = 'Copied!';
          setTimeout(() => (btn.textContent = `Copy seed #${runSeed}`), 1500);
        },
        () => (btn.textContent = `?seed=${runSeed}`),
      );
    } else {
      btn.textContent = `?seed=${runSeed}`;
    }
  };
}

export function muteIcon() {
  return sfx.isMuted() ? '🔇' : '🔊';
}

/** A keyboard hint, hidden on touch screens. */
const kb = (hint: string) => `<span class="kb">${hint}</span>`;
const soundLabel = () => `Sound: ${sfx.isMuted() ? 'Off' : 'On'}${kb(' (M)')}`;

export function syncMuteButtons() {
  const btn = document.getElementById('mute') as HTMLButtonElement | null;
  if (btn) {
    btn.textContent = muteIcon();
    btn.title = sfx.isMuted() ? 'Unmute (M)' : 'Mute (M)';
    btn.setAttribute('aria-label', btn.title);
  }
  const pBtn = document.getElementById('pause-mute') as HTMLButtonElement | null;
  if (pBtn) pBtn.innerHTML = soundLabel();
}

export function toggleMute(st: UIStateView, fx: FxState, showToast = true) {
  const muted = sfx.toggleMute();
  syncMuteButtons();
  if (showToast && !st.paused) {
    fx.floaters.push({ text: muted ? 'Sound off' : 'Sound on', color: INK, born: st.now, x: st.W / 2, y: st.H * 0.12, life: 1, size: Math.min(unit(st.W, st.H) * 0.04, 24) });
  }
}

export function showIntro(st: UIStateView, act: UIActions) {
  act.setBottom('');
  const hero = heroById(st.squad.heroId ?? st.selectedHero);
  const unlockedHeroes = new Set(st.meta.unlockedHeroes);
  const heroSection =
    st.battle === 1 && !st.hasSavedRun
      ? `<p><b>Choose your commander:</b></p>
         <div class="heroes heroes-4">${HEROES.map((h, i) => {
           const locked = !unlockedHeroes.has(h.id);
           return `
           <button class="hero-card${h.id === st.selectedHero ? ' selected' : ''}${locked ? ' locked' : ''}" data-hero="${h.id}" ${locked ? 'disabled' : ''}>
             <div class="hero-title"><span class="dot" style="background:${h.color}"></span>${i + 1}. ${h.name}${locked ? ' 🔒' : ''}</div>
             <div class="hero-sub">${locked ? (h.unlockHint ?? 'Locked') : `${h.title} · ${h.startSummary}`}</div>
             <div class="hero-desc">${h.passive}</div>
           </button>`;
         }).join('')}</div>`
      : hero
        ? `<p><b>Commander:</b> <span class="chip"><span class="dot" style="background:${hero.color}"></span>${hero.name} (${hero.title})</span></p>${perkChips(st.squad.perks)}`
        : '';

  const hardToggle =
    st.battle === 1 && !st.hasSavedRun && st.meta.hardUnlocked
      ? `<label class="toggle-row"><input type="checkbox" id="hard-mode" ${st.hard ? 'checked' : ''} /> Hard Campaign (+20% foes)</label>`
      : '';

  const lord = levelWarlord(st.level);
  const modeLabel = lord ? 'Warlord Boss' : st.level.elite ? 'Elite Clash' : st.level.mode === 'hold' ? 'Hold the line' : 'March';
  act.setUI(`
    <div class="card" role="dialog" aria-label="Battle ${st.battle}">
      <div class="card-head">
        <div>
          <h1>Legionrun</h1>
          <h2>Battle ${st.battle} · ${biomeFor(st.battle).name} · ${modeLabel}${st.hard ? ' · Hard' : ''}</h2>
        </div>
        <button class="btn-ghost" id="guide-intro">? Guide</button>
      </div>
      ${heroSection}
      ${hardToggle}
      <div class="matchup">
        <div>${armyLine(st.squad.count, st.squad.cap, st.squad.atkTier, st.squad.defTier, st.squad.fireRate)}</div>
        <div class="matchup-vs">vs</div>
        <div class="matchup-enemy">${st.level.enemy.count} foes</div>
      </div>
      ${lord ? `<p><b>${lord.name}:</b> ${lord.desc}.</p>` : ''}
      <div class="meta-foot">${kb('Steer: ← → / A D or drag · Skills: 1 &amp; 2 · P pause · M mute')}<span class="touch">Drag to steer · Tap the skills at the bottom</span> · Seed #${st.runSeed}${st.meta.bestBattle > 1 ? ` · Best: Battle ${st.meta.bestBattle}` : ''}${st.meta.runsWon > 0 ? ` · Wins: ${st.meta.runsWon}` : ''}</div>
      <div class="row" style="margin-top:10px">
        <button class="primary" id="go">${st.hasSavedRun ? 'Resume campaign' : 'Start run'}</button>
        ${st.hasSavedRun ? '<button id="reset-run">New run</button>' : ''}
      </div>
    </div>`);

  const goBtn = document.getElementById('go') as HTMLButtonElement;
  goBtn.onclick = st.hasSavedRun ? act.resumeSavedRun : act.startRunPhase;
  (document.getElementById('guide-intro') as HTMLButtonElement).onclick = act.openGuide;
  act.getUI().querySelectorAll<HTMLButtonElement>('[data-hero]').forEach((b) => {
    b.onclick = () => act.selectHero(b.dataset.hero as HeroId);
  });
  const hardCb = document.getElementById('hard-mode') as HTMLInputElement | null;
  if (hardCb) hardCb.onchange = () => act.toggleHard(hardCb.checked);
  wireConfirm('reset-run', () => act.startFreshRun());
}

export function showMap(st: UIStateView, act: UIActions, banner?: string) {
  act.setBottom('');
  const map = st.map;
  if (!map) return;
  const choices = getAvailableNodes(map).sort((a, b) => a.lane - b.lane);
  const avail = new Set(choices.map((n) => n.id));
  const isFight = (n: MapNode) => n.kind !== 'camp' && n.kind !== 'event';
  const foes = (n: MapNode) => enemySetup(n.battle, { hard: st.hard, elite: n.kind === 'elite', boss: n.kind === 'boss' }).count;
  const info = (n: MapNode) => {
    if (n.kind !== 'boss') return NODE_INFO[n.kind];
    const lord = WARLORDS[warlordFor(n.battle, st.runSeed)];
    return { ...NODE_INFO.boss, label: lord.name, short: lord.short, desc: lord.desc };
  };
  const visited = new Set(map.visitedIds);
  const hero = heroById(st.squad.heroId);

  const stepsHtml = [4, 3, 2, 1, 0]
    .map((step) => {
      const row = map.nodes.filter((n) => n.step === step);
      const cells = [0, 1, 2]
        .map((lane) => {
          const n = row.find((x) => x.lane === lane);
          if (!n) return '<div></div>';
          const { badge, desc, label, short } = { short: undefined, ...info(n) };
          const isAvail = avail.has(n.id);
          const isVisited = visited.has(n.id);
          const cls = `node-btn${isAvail ? ' available' : ''}${isVisited ? ' visited' : ''}${n.kind === 'boss' ? ' boss' : ''}`;
          return `<button class="${cls}" data-node="${n.id}" ${isAvail ? '' : 'disabled'} title="${desc}">
            <div class="node-badge">${badge}</div>
            <div><b>${isAvail ? `${choices.indexOf(n) + 1}. ` : ''}${short ?? label}</b></div>
            <div class="${isFight(n) && !isVisited ? 'node-foes' : 'muted'}">${isVisited ? 'Done' : isFight(n) ? `${foes(n)} foes` : 'No battle'}</div>
          </button>`;
        })
        .join('');
      return `<div class="map-step">${cells}</div>`;
    })
    .join('');

  // Roads between the nodes, in a 3 x 5 grid behind the buttons.
  const roads = map.nodes
    .flatMap((n) => n.next.map((id) => ({ from: n, to: map.nodes.find((x) => x.id === id) })))
    .map(({ from, to }) => {
      if (!to) return '';
      const cls = visited.has(from.id) && visited.has(to.id) ? 'walked' : from.id === map.currentId ? 'open' : '';
      return `<line class="${cls}" x1="${from.lane + 0.5}" y1="${4.5 - from.step}" x2="${to.lane + 0.5}" y2="${4.5 - to.step}" />`;
    })
    .join('');

  act.setUI(`
    <div class="card" role="dialog" aria-label="Campaign Map">
      <div class="card-head">
        <div>
          <h1>Campaign Map</h1>
          <div class="muted" style="font-size:12.5px">Seed #${st.runSeed}${st.hard ? ' · Hard Mode' : ''} · ${hero ? hero.name : 'Marcus'}</div>
        </div>
        <button class="btn-ghost" id="guide-map">? Guide</button>
      </div>
      ${banner ? `<div class="unlock-banner">${banner}</div>` : ''}
      <div class="row">${armyChips(st.squad.count, st.squad.atkTier, st.squad.defTier, st.squad.fireRate)}<span class="chip">Cap ${st.squad.cap}</span></div>
      ${perkChips(st.squad.perks)}
      <div class="map-wrap"><svg class="map-roads" viewBox="0 0 3 5" preserveAspectRatio="none" aria-hidden="true">${roads}</svg>${stepsHtml}</div>
      <div class="map-legend">${choices.map((n, i) => `<div><b>${i + 1}. ${info(n).label}:</b> ${info(n).desc}</div>`).join('')}${map.nodes
        .filter((n) => n.kind === 'boss' && !avail.has(n.id) && !visited.has(n.id))
        .map((n) => `<div><b>Boss, ${info(n).label}:</b> ${info(n).desc}</div>`)
        .join('')}</div>
      <div class="row" style="margin-top:8px">
        <button class="btn-ghost" id="map-new-run">Abandon &amp; New Run</button>
      </div>
    </div>`);

  act.getUI().querySelectorAll<HTMLButtonElement>('[data-node]').forEach((b) => {
    b.onclick = () => {
      const node = map.nodes.find((x) => x.id === b.dataset.node);
      if (node) act.pickNode(node);
    };
  });
  (document.getElementById('guide-map') as HTMLButtonElement).onclick = act.openGuide;
  wireConfirm('map-new-run', () => act.startFreshRun());
}

export function showCamp(st: UIStateView, act: UIActions) {
  act.setBottom('');
  const opts = getCampOptions(st.squad, st.battle);
  act.setUI(`
    <div class="card" role="dialog" aria-label="War Camp">
      <h1>War Camp</h1>
      <p class="muted">Your legion rests before the next march. Choose one preparation:</p>
      <div class="row">${armyChips(st.squad.count, st.squad.atkTier, st.squad.defTier, st.squad.fireRate)}</div>
      <div class="loot">${opts
        .map((o, i) => `<button data-camp="${i}"><span>${i + 1}. ${o.label}<small>${o.desc}</small></span></button>`)
        .join('')}</div>
    </div>`);
  act.getUI().querySelectorAll<HTMLButtonElement>('[data-camp]').forEach((b) => {
    b.onclick = () => {
      const idx = Number(b.dataset.camp);
      const msg = opts[idx].apply(st.squad);
      act.afterNonCombatNode(msg);
    };
  });
}

export function showEvent(st: UIStateView, act: UIActions, step: number) {
  act.setBottom('');
  const ev = getEventForNode(st.runSeed, step, st.squad);
  act.setUI(`
    <div class="card" role="dialog" aria-label="${ev.title}">
      <h1>${ev.title}</h1>
      <p>${ev.body}</p>
      <div class="row">${armyChips(st.squad.count, st.squad.atkTier, st.squad.defTier, st.squad.fireRate)}</div>
      <div class="loot">${ev.choices
        .map((c, i) => `<button data-ev="${i}" ${c.disabled ? 'disabled' : ''}><span>${i + 1}. ${c.label}<small>${c.desc}</small></span></button>`)
        .join('')}</div>
    </div>`);
  act.getUI().querySelectorAll<HTMLButtonElement>('[data-ev]').forEach((b) => {
    b.onclick = () => {
      const idx = Number(b.dataset.ev);
      const msg = ev.choices[idx].apply(st.squad);
      act.afterNonCombatNode(msg);
    };
  });
}

interface Loot {
  label: string;
  desc?: string;
  tag: 'PERK' | 'UPGRADE' | 'REINFORCE';
  apply: (s: Squad) => void;
}

function makeLoot(st: UIStateView): Loot[] {
  const rnd = mulberry32(st.runSeed * 31 + st.battle);
  const recruits = 25 + 10 * (st.battle - 1);
  const statPool: Loot[] = [
    { label: '+40 capacity', desc: 'Raise max legion size', tag: 'REINFORCE', apply: (s) => (s.cap += 40) },
    { label: `+${recruits} soldiers`, desc: 'Immediate reinforcements', tag: 'REINFORCE', apply: (s) => (s.count = Math.min(s.cap, s.count + recruits)) },
    { label: 'Armour +1', desc: `-${ARMOUR_CUT}% damage from shots, crashes and barrages`, tag: 'UPGRADE', apply: (s) => (s.defTier += 1) },
  ];
  const tier = st.run.squad.atkTier;
  if (tier < WEAPONS.length - 1) {
    const nextW = weaponAt(tier + 1);
    statPool.push({
      label: `Promote to ${nextW.unitName} (${nextW.name})`,
      desc: `${nextW.trait.name}: ${nextW.trait.desc}. +${Math.round((nextW.mul / weaponAt(tier).mul - 1) * 100)}% damage, range ${nextW.range}`,
      tag: 'UPGRADE',
      apply: (s) => (s.atkTier = Math.min(WEAPONS.length - 1, s.atkTier + 1)),
    });
  } else {
    statPool.push({
      label: 'Volley +15% fire rate',
      desc: 'Faster volleys & DPS',
      tag: 'UPGRADE',
      apply: (s) => (s.fireRate = Math.round(((s.fireRate ?? 1) + 0.15) * 100) / 100),
    });
  }
  const owned = new Set(st.run.squad.perks ?? []);
  const unlockedPerks = new Set(st.meta.unlockedPerks);
  const unownedPerks = PERKS.filter((p) => unlockedPerks.has(p.id) && !owned.has(p.id));
  const picks: Loot[] = [];
  const perkCount = st.level.elite && unownedPerks.length >= 2 ? 2 : unownedPerks.length > 0 ? 1 : 0;
  for (let i = 0; i < perkCount; i++) {
    const idx = Math.floor(rnd() * unownedPerks.length);
    const p = unownedPerks.splice(idx, 1)[0];
    picks.push({
      label: p.name,
      desc: p.desc,
      tag: 'PERK',
      apply: (s) => {
        s.perks = [...(s.perks ?? []), p.id];
        if (p.id === 'gate_bonus') s.cap += 20;
      },
    });
  }
  while (picks.length < 3 && statPool.length > 0) {
    const i = Math.floor(rnd() * statPool.length);
    picks.push(statPool.splice(i, 1)[0]);
  }
  return picks;
}

export function showCampaignVictory(st: UIStateView, act: UIActions, newlyUnlocked: string[]) {
  act.setBottom('');
  const unlockHtml =
    newlyUnlocked.length > 0
      ? `<div class="unlock-banner">Unlocked: ${newlyUnlocked.join(' · ')}</div>`
      : '';
  act.setUI(`
    <div class="card" role="dialog" aria-label="Campaign Victory">
      <h1>Campaign Victory!</h1>
      <p>You defeated ${WARLORDS[st.level.warlord ?? warlordFor(5, st.runSeed)].name} and conquered the 5-stage campaign. In Endless, a different Warlord waits every 5th battle.</p>
      ${unlockHtml}
      <div class="row">${armyChips(st.squad.count, st.squad.atkTier, st.squad.defTier, st.squad.fireRate)}</div>
      ${perkChips(st.squad.perks)}
      ${recapGrid(st)}
      <div class="row" style="margin-top:10px">
        <button class="primary" id="endless-go">Continue Endless</button>
        <button id="win-new">New run</button>
        <button id="copy-seed-win">Copy seed #${st.runSeed}</button>
      </div>
    </div>`);
  (document.getElementById('endless-go') as HTMLButtonElement).onclick = act.continueEndless;
  (document.getElementById('win-new') as HTMLButtonElement).onclick = () => act.startFreshRun();
  wireCopySeed('copy-seed-win', st.runSeed);
}

export function showResult(st: UIStateView, act: UIActions) {
  act.setBottom('');
  if (st.run.won) {
    sfx.win();
    const left = st.run.squad.count;
    const loot = makeLoot(st);
    const rSt = st.run.stats;
    act.setUI(`
      <div class="card" role="dialog" aria-label="Victory">
        <h1>${st.level.warlord ? `${WARLORDS[st.level.warlord].short} Defeated!` : 'Victory!'}</h1>
        <p><b>Survivors:</b></p><div class="row">${armyChips(left, st.run.squad.atkTier, st.run.squad.defTier, st.run.squad.fireRate)}</div>
        ${perkChips(st.run.squad.perks)}
        <p class="muted">Gates: ${rSt.gatesHit} · Barrels: ${rSt.barrelsBroken} · Spoils: +${rSt.spoilsGained} · Lost: ${st.run.lost}. Capacity +${CAP_PER_BATTLE} next battle.</p>
        <p><b>Choose a reward (Permanent Perk or Army Upgrade):</b></p>
        <p class="muted" style="font-size:12px;margin-top:0"><b>PERK</b> = unique passive for this run · <b>UPGRADE</b> = weapon/armour · <b>REINFORCE</b> = soldiers/cap</p>
        <div class="loot">${loot
          .map(
            (l, i) => {
              const tagCls = l.tag === 'PERK' ? 'perk-tag' : l.tag === 'UPGRADE' ? 'upgrade-tag' : 'reinforce-tag';
              return `<button data-loot="${i}"><span>${i + 1}. ${l.label}${l.desc ? `<small>${l.desc}</small>` : ''}</span><span class="${tagCls}">${l.tag}</span></button>`;
            },
          )
          .join('')}</div>
      </div>`);
    act.getUI().querySelectorAll<HTMLButtonElement>('[data-loot]').forEach((b) => {
      b.onclick = () => {
        const next: Squad = {
          count: left,
          atkTier: st.run.squad.atkTier,
          defTier: st.run.squad.defTier,
          cap: st.run.squad.cap + CAP_PER_BATTLE,
          fireRate: st.run.squad.fireRate ?? 1,
          heroId: st.run.squad.heroId,
          perks: [...(st.run.squad.perks ?? [])],
        };
        loot[Number(b.dataset.loot)].apply(next);
        act.afterBattleLoot(next);
      };
    });
  } else {
    sfx.lose();
    act.setUI(`
      <div class="card" role="dialog" aria-label="Defeat">
        <h1>Run over</h1>
        <p>Your legion fell in battle ${st.battle}. A new run starts again from battle 1.</p>
        ${perkChips(st.run.squad.perks)}
        ${recapGrid(st)}
        <p class="muted">Seed #${st.runSeed} · Best reached: Battle ${st.meta.bestBattle}</p>
        <div class="row" style="margin-top:10px">
          <button class="primary" id="again">New run</button>
          <button id="retry-seed">Retry seed #${st.runSeed}</button>
          <button id="copy-seed-lose">Copy seed #${st.runSeed}</button>
        </div>
      </div>`);
    (document.getElementById('again') as HTMLButtonElement).onclick = () => act.startFreshRun();
    (document.getElementById('retry-seed') as HTMLButtonElement).onclick = () => act.startFreshRun(st.runSeed);
    wireCopySeed('copy-seed-lose', st.runSeed);
  }
}

export function renderBottomBar(st: UIStateView, act: UIActions) {
  const html = (['cry', 'wall'] as SkillId[])
    .map((id, i) => {
      const sp = skillSpec(st.run.squad.heroId, id);
      return `<button class="skill" data-skill="${id}"><div class="cd"></div><span><span class="kb">${i + 1}. </span>${sp.name}</span><small>${sp.desc}</small></button>`;
    })
    .join('');
  act.setBottom(html + `<button class="tool" id="pause" aria-label="Pause" title="Pause (P)">❚❚</button><button class="tool" id="guide-hud" aria-label="Guide" title="Field Guide (H)">?</button><button class="tool" id="mute" aria-label="Mute" title="Mute (M)">${muteIcon()}</button>`);
  const bottom = act.getBottom();
  bottom.querySelectorAll<HTMLButtonElement>('.skill').forEach((b) => {
    b.onclick = () => act.useSkill(b.dataset.skill as SkillId);
  });
  (document.getElementById('pause') as HTMLButtonElement).onclick = act.togglePause;
  (document.getElementById('guide-hud') as HTMLButtonElement).onclick = act.openGuide;
  (document.getElementById('mute') as HTMLButtonElement).onclick = act.toggleMute;
  syncMuteButtons();
}

export function updateSkillButtons(bottom: HTMLElement, run: RunState) {
  bottom.querySelectorAll<HTMLButtonElement>('.skill').forEach((b) => {
    const id = b.dataset.skill as SkillId;
    const s = run.skills[id];
    const disabled = s.cd > 0 || run.finished;
    if (b.disabled !== disabled) b.disabled = disabled;
    const width = `${Math.round((s.cd / skillSpec(run.squad.heroId, id).cooldown) * 1000) / 10}%`;
    const cd = b.querySelector('.cd') as HTMLElement;
    if (cd.style.width !== width) cd.style.width = width;
    const outline = s.active > 0 ? '3px solid #c8402a' : '';
    if (b.style.outline !== outline) b.style.outline = outline;
  });
}

export function renderPauseOverlay(st: UIStateView, act: UIActions) {
  if (!st.paused) {
    act.setUI('');
    return;
  }
  act.setUI(`
    <div class="card" role="dialog" aria-label="Paused">
      <h1>Paused</h1>
      <div class="row">${armyChips(st.run.squad.count, st.run.squad.atkTier, st.run.squad.defTier, st.run.squad.fireRate)}<span class="chip">Cap ${st.run.squad.cap}</span></div>
      ${perkChips(st.run.squad.perks)}
      <p class="muted">Game speed (it changes how fast everything moves, not the difficulty):</p>
      <div class="row">${SPEEDS.map((s) => `<button data-speed="${s.value}" class="${s.value === st.speed ? 'primary' : ''}">${s.label}</button>`).join('')}</div>
      <div class="row" style="margin-top:12px">
        <button class="primary" id="resume">Resume${kb(' (P)')}</button>
        <button id="guide-pause">? Field Guide</button>
        <button id="pause-mute">${soundLabel()}</button>
        <button id="pause-abandon">Abandon run</button>
      </div>
    </div>`);
  act.getUI().querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => {
    b.onclick = () => {
      act.setSpeed(Number(b.dataset.speed));
      renderPauseOverlay({ ...st, speed: Number(b.dataset.speed) }, act);
    };
  });
  (document.getElementById('resume') as HTMLButtonElement).onclick = () => act.setPaused(false);
  wireConfirm('pause-abandon', () => act.startFreshRun());
  (document.getElementById('guide-pause') as HTMLButtonElement).onclick = act.openGuide;
  (document.getElementById('pause-mute') as HTMLButtonElement).onclick = () => toggleMute(st, act.fx, false);
}

export function showHelp(root: HTMLElement, onClose: () => void) {
  const rankRows = WEAPONS.map(
    (w, i) => `<li><b>${i + 1}. ${w.unitName}</b> (${w.name}, ×${w.mul} damage, range ${w.range})${i > 0 ? `: <b>${w.trait.name}.</b> ${w.trait.desc}` : ''}</li>`,
  ).join('');
  root.innerHTML = `
    <div class="card" role="dialog" aria-label="Field Guide">
      <h1>Field Guide</h1>
      <div class="guide-sec">
        <h3>Armour vs. Aegis</h3>
        <ul class="guide-list">
          <li><b>Armour:</b> Each tier cuts ${ARMOUR_CUT}% off all enemy shots, crashes, and barrages.</li>
          <li><b>Aegis:</b> Temporary overshield hits (shown as a blue shield badge next to your troop count) that absorb damage <i>before</i> any soldier dies.</li>
        </ul>
      </div>
      <div class="guide-sec">
        <h3>Ancient Era Troop &amp; Weapon Ranks</h3>
        <ul class="guide-list">${rankRows}</ul>
        <div class="muted">Every rank keeps the traits of the ranks below it. The dotted line across the road shows how far you can shoot.</div>
      </div>
      <div class="guide-sec">
        <h3>Battle Mechanics &amp; Controls</h3>
        <ul class="guide-list">
          <li><b>Steer:</b> ← → / A D or drag. Auto-fire hits the nearest target in your lane.</li>
          <li><b>Skills (1 &amp; 2):</b> Dashed rings around your squad and buff pills below the HUD show active skill timers.</li>
          <li><b>Chargeable Gates (▲ SHOOT):</b> Fire at marked red gates to tick them up and flip them positive. The board shows the full prize, which always beats the <b>+</b> gates beside it.</li>
          <li><b>Hold the line:</b> You stand still and foes charge in waves of two groups. Break the first, then turn to the second or slip into the open lane.</li>
          <li><b>Weapon barrels</b> give Volley fire rate once you carry the best weapon.</li>
          <li><b>Foes:</b> <b>Raiders</b> charge fast and crash hard; <b>Shields</b> have heavy armour; <b>Skirmishers</b> outrange everything below Imperial Archers.</li>
          <li><b>Warlords:</b> ${Object.values(WARLORDS).map((w) => `<b>${w.name}</b>: ${w.desc}`).join('; ')}.</li>
        </ul>
      </div>
      <div class="row" style="margin-top:10px">
        <button class="primary" id="close-guide">Close${kb(' (H / Esc)')}</button>
      </div>
    </div>`;
  const close = document.getElementById('close-guide') as HTMLButtonElement;
  close.onclick = onClose;
  close.focus({ preventScroll: true });
}
