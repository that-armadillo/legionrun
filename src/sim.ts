// Shared unit data: the soldier, weapons, squad helpers. No rendering, no randomness.

/** There is one kind of soldier for now (heroes and unit types may come back as perks). */
export type UnitType = 'phalanx';
export const SOLDIER: UnitType = 'phalanx';

export const SOLDIER_STATS = { label: 'Soldier', hp: 30, atk: 7, def: 3, color: '#4a78b8' };

export const DPS_SCALE = 0.3;
export const TIER_STEP = 0.25;

export type ProjStyle = 'stone' | 'javelin' | 'arrow' | 'bolt';
export interface Weapon {
  name: string;
  unitName: string;
  desc: string;
  /** Damage multiplier of the whole squad. */
  mul: number;
  /** How far ahead the squad can shoot. */
  range: number;
  /** What this rank adds. Ranks keep the traits of the ranks below them. */
  trait: { name: string; short: string; desc: string };
  proj: ProjStyle;
}
/** Weapon & troop rank upgrades found in barrels (Ancient Era progression). */
export const WEAPONS: Weapon[] = [
  { name: 'Sling', unitName: 'Levy Slingers', desc: 'Light skirmishers hurling stones', mul: 1, range: 22, proj: 'stone', trait: { name: 'Levy', short: 'basic troops', desc: 'No special trait' } },
  { name: 'Spears', unitName: 'Militia Spearmen', desc: 'Wooden shields and long spears', mul: 1.3, range: 24, proj: 'javelin', trait: { name: 'Brace', short: 'halves crashes', desc: 'Crashing foes hurt half as much' } },
  { name: 'Pila', unitName: 'Legionaries', desc: 'Tower shields and iron-tipped javelins', mul: 1.65, range: 26, proj: 'javelin', trait: { name: 'Pierce', short: 'hits 2 in line', desc: 'Shots also hit the next group in the lane for 50% damage' } },
  { name: 'Composite Bows', unitName: 'Imperial Archers', desc: 'Gilded breastplates and arcing arrows', mul: 2.1, range: 30, proj: 'arrow', trait: { name: 'Arrow Rain', short: 'hits all lanes', desc: 'Also hits the nearest group in every other lane for 25% damage' } },
  { name: 'Scorpion Bolts', unitName: 'Spartan Elite', desc: 'Crested bronze helms and heavy bolts', mul: 2.7, range: 32, proj: 'bolt', trait: { name: 'Elite', short: 'ignores armour', desc: 'Ignores enemy armour and takes 20% less damage' } },
];
export const BRACE_TIER = 1;
export const PIERCE_TIER = 2;
export const RAIN_TIER = 3;
export const ELITE_TIER = 4;
export const weaponAt = (tier: number): Weapon => WEAPONS[Math.max(0, Math.min(WEAPONS.length - 1, tier))];

export type HeroId = 'vanguard' | 'ranger' | 'charioteer' | 'engineer';

export interface Hero {
  id: HeroId;
  name: string;
  title: string;
  color: string;
  passive: string;
  startSummary: string;
  unlockable?: boolean;
  unlockHint?: string;
  /** Customizes Battle Cry (slot 1) or Shield Wall (slot 2). */
  skills: Record<SkillId, { name: string; desc: string; cooldown: number; duration: number }>;
}

export type PerkId =
  | 'barrel_breaker'
  | 'spoils_master'
  | 'aegis_start'
  | 'quick_orders'
  | 'long_shot'
  | 'fleet_foot'
  | 'gate_bonus'
  | 'finale_fury'
  | 'gate_sniper'
  | 'war_chest';

export interface Perk {
  id: PerkId;
  name: string;
  desc: string;
  unlockable?: boolean;
}

export interface RunTotals {
  battlesWon: number;
  gatesHit: number;
  barrelsBroken: number;
  spoilsGained: number;
  lost: number;
}

export const PERKS: Perk[] = [
  { id: 'barrel_breaker', name: 'Siege Bolts', desc: 'Double damage to barrels; broken barrels explode and hurt nearby foes' },
  { id: 'spoils_master', name: 'Press Gang', desc: '+30% recruits from beaten foes; recruits past your cap become Aegis' },
  { id: 'aegis_start', name: 'Field Barricade', desc: 'Gain Aegis worth 9% of your legion at the start of a battle and again at the finale' },
  { id: 'quick_orders', name: 'Swift Orders', desc: 'Skills recharge 30% faster' },
  { id: 'long_shot', name: 'Extended Range', desc: '+8 firing range and +12% damage' },
  { id: 'fleet_foot', name: 'Outrider Drill', desc: '+35% steering speed; dodging a barrage gives +50% damage for 4s' },
  { id: 'gate_bonus', name: "Recruiter's Standard", desc: '+30% soldiers from + gates (+20 cap)' },
  { id: 'finale_fury', name: 'Last Stand', desc: '+20% damage during the Finale' },
  { id: 'gate_sniper', name: 'Gate Breaker', desc: 'Every red gate can be shot positive, and charges 60% faster', unlockable: true },
  { id: 'war_chest', name: 'War Chest', desc: 'Breaking any barrel grants +6 Aegis', unlockable: true },
];

export const perkById = (id: PerkId): Perk => PERKS.find((p) => p.id === id) ?? PERKS[0];

export interface Squad {
  count: number;
  atkTier: number; // index into WEAPONS
  defTier: number; // armour: each tier cuts damage taken
  /** Leadership: the most units the legion can field (gates cannot grow it past this). */
  cap: number;
  /** Fire-rate multiplier from Volley barrels (starts at 1, stacks even after Rifles). */
  fireRate?: number;
  /** Optional commander chosen at run start. */
  heroId?: HeroId;
  /** Per-run perks drafted after victories. */
  perks?: PerkId[];
}

export const BASE_CAP = 120;
export const CAP_PER_BATTLE = 100;
export const START_UNITS = 12;

export function newSquad(battle = 1): Squad {
  return { count: START_UNITS, atkTier: 0, defTier: 0, cap: BASE_CAP + CAP_PER_BATTLE * (battle - 1), fireRate: 1, perks: [] };
}

export function createHeroSquad(heroId: HeroId, battle = 1): Squad {
  const s = newSquad(battle);
  s.heroId = heroId;
  if (heroId === 'vanguard') {
    s.defTier += 1;
    s.cap += 60;
  } else if (heroId === 'ranger') {
    s.atkTier = 1;
    s.cap -= 10;
  } else if (heroId === 'charioteer') {
    s.count += 12;
  } else if (heroId === 'engineer') {
    s.fireRate = 1.3;
    s.cap += 25;
  }
  return s;
}

export function cloneSquad(s: Squad): Squad {
  return { ...s, fireRate: s.fireRate ?? 1, perks: [...(s.perks ?? [])] };
}

export function hasPerk(s: Squad, id: PerkId): boolean {
  return (s.perks ?? []).includes(id);
}

/** The army waiting at the end of a battle. */
export interface EnemySetup {
  count: number;
  tier: number;
}

export type SkillId = 'cry' | 'wall';
export const SKILLS: Record<SkillId, { name: string; desc: string; cooldown: number; duration: number }> = {
  cry: { name: 'Battle Cry', desc: '+40% damage for 5s', cooldown: 12, duration: 5 },
  wall: { name: 'Shield Wall', desc: '-40% damage taken for 5s', cooldown: 14, duration: 5 },
};

export const HEROES: Hero[] = [
  {
    id: 'vanguard',
    name: 'Marcus',
    title: 'Phalanx Bulwark',
    color: '#3b6ea5',
    startSummary: '+1 Armour · +60 Cap',
    passive: 'Start each battle with +8 Aegis hits; -20% crash damage.',
    skills: {
      cry: SKILLS.cry,
      wall: { name: 'Iron Phalanx', desc: '-55% damage taken + 6 Aegis', cooldown: 14, duration: 5.5 },
    },
  },
  {
    id: 'ranger',
    name: 'Lyra',
    title: 'Hawkeye Archer',
    color: '#2f7a5a',
    startSummary: 'Starts as Spearmen · -10 Cap',
    passive: '+3 firing range and +15% damage to barrels.',
    skills: {
      cry: { name: 'Arrow Storm', desc: '+30% damage for 7s', cooldown: 12, duration: 7 },
      wall: SKILLS.wall,
    },
  },
  {
    id: 'charioteer',
    name: 'Darius',
    title: 'Chariot Outrider',
    color: '#b85c2a',
    startSummary: '+12 Soldiers · +25% Steer',
    passive: '60% spoils from beaten foes; +25% Finale damage.',
    skills: {
      cry: { name: 'Chariot Charge', desc: '+50% dmg & -30% dmg taken', cooldown: 11, duration: 5 },
      wall: SKILLS.wall,
    },
  },
  {
    id: 'engineer',
    name: 'Valeria',
    title: 'Siege Engineer',
    color: '#7a4f9a',
    startSummary: '+30% Rate · +25 Cap',
    passive: '+30% dmg to barrels & gates; barrels grant +3 Aegis.',
    unlockable: true,
    unlockHint: 'Reach Battle 4 or win a campaign',
    skills: {
      cry: { name: 'Overclock', desc: '+75% damage for 4.5s', cooldown: 12, duration: 4.5 },
      wall: SKILLS.wall,
    },
  },
];

export const heroById = (id?: HeroId): Hero | undefined => (id ? HEROES.find((h) => h.id === id) : undefined);

export function skillSpec(heroId: HeroId | undefined, id: SkillId) {
  return heroById(heroId)?.skills[id] ?? SKILLS[id];
}
