// Shared unit data: the soldier, weapons, squad helpers. No rendering, no randomness.

/** There is one kind of soldier for now (heroes and unit types may come back as perks). */
export type UnitType = 'phalanx';
export const SOLDIER: UnitType = 'phalanx';

export const SOLDIER_STATS = { label: 'Soldier', hp: 30, atk: 7, def: 3, color: '#4a78b8' };

export const DPS_SCALE = 0.3;
export const TIER_STEP = 0.25;

export type ProjStyle = 'javelin' | 'arrow' | 'bolt' | 'bullet';
export interface Weapon {
  name: string;
  /** Damage multiplier of the whole squad. */
  mul: number;
  proj: ProjStyle;
}
/** Weapon upgrades found in barrels. The index is the squad's attack tier. */
export const WEAPONS: Weapon[] = [
  { name: 'Spears', mul: 1, proj: 'javelin' },
  { name: 'Javelins', mul: 1.3, proj: 'javelin' },
  { name: 'Longbows', mul: 1.65, proj: 'arrow' },
  { name: 'Crossbows', mul: 2.1, proj: 'bolt' },
  { name: 'Rifles', mul: 2.7, proj: 'bullet' },
];
export const weaponAt = (tier: number): Weapon => WEAPONS[Math.max(0, Math.min(WEAPONS.length - 1, tier))];

export type HeroId = 'vanguard' | 'ranger' | 'charioteer';

export interface Hero {
  id: HeroId;
  name: string;
  title: string;
  color: string;
  passive: string;
  startSummary: string;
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
  | 'finale_fury';

export interface Perk {
  id: PerkId;
  name: string;
  desc: string;
}

export const PERKS: Perk[] = [
  { id: 'barrel_breaker', name: 'Siege Bolts', desc: '+40% damage to barrels' },
  { id: 'spoils_master', name: 'Press Gang', desc: '+20% recruits from beaten foes' },
  { id: 'aegis_start', name: 'Field Barricade', desc: 'Start each battle with +8 Aegis hits' },
  { id: 'quick_orders', name: 'Swift Orders', desc: 'Skills recharge 25% faster' },
  { id: 'long_shot', name: 'Extended Range', desc: '+15 firing range ahead' },
  { id: 'fleet_foot', name: 'Outrider Drill', desc: '+25% steering speed' },
  { id: 'gate_bonus', name: "Recruiter's Standard", desc: '+25% soldiers from + gates (+10 cap)' },
  { id: 'finale_fury', name: 'Last Stand', desc: '+25% damage during the Finale' },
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
export const CAP_PER_BATTLE = 40;
export const START_UNITS = 12;

export function newSquad(battle = 1): Squad {
  return { count: START_UNITS, atkTier: 0, defTier: 0, cap: BASE_CAP + CAP_PER_BATTLE * (battle - 1), fireRate: 1, perks: [] };
}

export function createHeroSquad(heroId: HeroId, battle = 1): Squad {
  const s = newSquad(battle);
  s.heroId = heroId;
  if (heroId === 'vanguard') {
    s.defTier += 1;
    s.cap += 30;
  } else if (heroId === 'ranger') {
    s.atkTier = 1;
    s.fireRate = 1.1;
  } else if (heroId === 'charioteer') {
    s.count += 4;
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
    startSummary: '+1 Armour · +30 Cap',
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
    startSummary: 'Starts w/ Javelins · +10% Rate',
    passive: '+14 firing range and +25% damage to barrels.',
    skills: {
      cry: { name: 'Arrow Storm', desc: '+65% damage for 5s', cooldown: 12, duration: 5 },
      wall: SKILLS.wall,
    },
  },
  {
    id: 'charioteer',
    name: 'Darius',
    title: 'Chariot Outrider',
    color: '#b85c2a',
    startSummary: '+4 Soldiers · +25% Steer',
    passive: '60% spoils from beaten foes; +15% Finale damage.',
    skills: {
      cry: { name: 'Chariot Charge', desc: '+50% dmg & -30% dmg taken', cooldown: 11, duration: 5 },
      wall: SKILLS.wall,
    },
  },
];

export const heroById = (id?: HeroId): Hero | undefined => (id ? HEROES.find((h) => h.id === id) : undefined);

export function skillSpec(heroId: HeroId | undefined, id: SkillId) {
  return heroById(heroId)?.skills[id] ?? SKILLS[id];
}
