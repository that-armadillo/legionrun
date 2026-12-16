// Persistence for active campaign saves, hero preference, game speed, and unlocks-only meta-progression.
import { type HeroId, type PerkId, type RunTotals, type Squad, HEROES, PERKS, WEAPONS } from './sim';
import { type CampaignMap } from './map';

const SAVE_KEY = 'legionrun.save';
const BEST_KEY = 'legionrun.best';
const HERO_KEY = 'legionrun.hero';
const SPEED_KEY = 'legionrun.speed';
const META_KEY = 'legionrun.meta';

export interface SavedRun {
  battle: number;
  runSeed: number;
  squad: Squad;
  map: CampaignMap | null;
  endless: boolean;
  hard: boolean;
  totals: RunTotals;
}

export interface MetaState {
  runsWon: number;
  bossesDefeated: number;
  bestBattle: number;
  unlockedHeroes: HeroId[];
  unlockedPerks: PerkId[];
  hardUnlocked: boolean;
}

const DEFAULT_UNLOCKED_HEROES: HeroId[] = ['vanguard', 'ranger', 'charioteer'];
const DEFAULT_UNLOCKED_PERKS: PerkId[] = PERKS.filter((p) => !p.unlockable).map((p) => p.id);

export function loadHeroPref(): HeroId {
  try {
    const v = localStorage.getItem(HERO_KEY) as HeroId | null;
    if (v && HEROES.some((h) => h.id === v)) return v;
  } catch {
    // ignore
  }
  return 'vanguard';
}

export function saveHeroPref(id: HeroId) {
  try {
    localStorage.setItem(HERO_KEY, id);
  } catch {
    // ignore
  }
}

export function loadSpeed(speeds: { value: number }[], fallback = 0.6): number {
  try {
    const v = Number(localStorage.getItem(SPEED_KEY));
    if (speeds.some((s) => s.value === v)) return v;
  } catch {
    // ignore
  }
  return fallback;
}

export function saveSpeed(v: number) {
  try {
    localStorage.setItem(SPEED_KEY, String(v));
  } catch {
    // ignore
  }
}

export function loadBest(): number {
  try {
    const v = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(v) && v >= 1 ? Math.floor(v) : 1;
  } catch {
    return 1;
  }
}

export function saveBest(b: number) {
  try {
    localStorage.setItem(BEST_KEY, String(b));
  } catch {
    // ignore
  }
}

export function loadMeta(): MetaState {
  const base: MetaState = {
    runsWon: 0,
    bossesDefeated: 0,
    bestBattle: loadBest(),
    unlockedHeroes: [...DEFAULT_UNLOCKED_HEROES],
    unlockedPerks: [...DEFAULT_UNLOCKED_PERKS],
    hardUnlocked: false,
  };
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return base;
    const m = JSON.parse(raw) as Partial<MetaState>;
    const heroes = new Set<HeroId>(DEFAULT_UNLOCKED_HEROES);
    if (Array.isArray(m.unlockedHeroes)) {
      for (const h of m.unlockedHeroes) if (HEROES.some((x) => x.id === h)) heroes.add(h);
    }
    const perks = new Set<PerkId>(DEFAULT_UNLOCKED_PERKS);
    if (Array.isArray(m.unlockedPerks)) {
      for (const p of m.unlockedPerks) if (PERKS.some((x) => x.id === p)) perks.add(p);
    }
    return {
      runsWon: typeof m.runsWon === 'number' ? Math.max(0, Math.floor(m.runsWon)) : 0,
      bossesDefeated: typeof m.bossesDefeated === 'number' ? Math.max(0, Math.floor(m.bossesDefeated)) : 0,
      bestBattle: typeof m.bestBattle === 'number' ? Math.max(base.bestBattle, Math.floor(m.bestBattle)) : base.bestBattle,
      unlockedHeroes: [...heroes],
      unlockedPerks: [...perks],
      hardUnlocked: !!m.hardUnlocked,
    };
  } catch {
    return base;
  }
}

export function saveMeta(meta: MetaState) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
    saveBest(meta.bestBattle);
  } catch {
    // ignore
  }
}

/** Record battle/campaign progress and return names of any newly unlocked features. */
export function recordProgress(meta: MetaState, battle: number, wonCampaign: boolean): string[] {
  const unlocked: string[] = [];
  if (battle > meta.bestBattle) meta.bestBattle = battle;
  if (battle >= 4 || wonCampaign) {
    if (!meta.unlockedHeroes.includes('engineer')) {
      meta.unlockedHeroes.push('engineer');
      unlocked.push('Commander: Valeria (Siege Engineer)');
    }
    if (!meta.unlockedPerks.includes('gate_sniper')) {
      meta.unlockedPerks.push('gate_sniper');
      unlocked.push('Perk: Gate Breaker');
    }
    if (!meta.unlockedPerks.includes('war_chest')) {
      meta.unlockedPerks.push('war_chest');
      unlocked.push('Perk: War Chest');
    }
  }
  if (wonCampaign) {
    meta.runsWon += 1;
    meta.bossesDefeated += 1;
    if (!meta.hardUnlocked) {
      meta.hardUnlocked = true;
      unlocked.push('Mode: Hard Campaign (+20% foes)');
    }
  }
  saveMeta(meta);
  return unlocked;
}

export function loadSave(): SavedRun | null {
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
        map: d.map && Array.isArray(d.map.nodes) ? d.map : null,
        endless: !!d.endless,
        hard: !!d.hard,
        totals: {
          battlesWon: d.totals?.battlesWon ?? Math.max(0, Math.floor(d.battle) - 1),
          gatesHit: d.totals?.gatesHit ?? 0,
          barrelsBroken: d.totals?.barrelsBroken ?? 0,
          spoilsGained: d.totals?.spoilsGained ?? 0,
          lost: d.totals?.lost ?? 0,
        },
      };
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}

export function writeSave(save: SavedRun) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // ignore
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // ignore
  }
}
