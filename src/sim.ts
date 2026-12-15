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

export interface Squad {
  count: number;
  atkTier: number; // index into WEAPONS
  defTier: number; // armour: each tier cuts damage taken
  /** Leadership: the most units the legion can field (gates cannot grow it past this). */
  cap: number;
}

export const BASE_CAP = 120;
export const CAP_PER_BATTLE = 40;
export const START_UNITS = 12;

export function newSquad(battle = 1): Squad {
  return { count: START_UNITS, atkTier: 0, defTier: 0, cap: BASE_CAP + CAP_PER_BATTLE * (battle - 1) };
}

export function cloneSquad(s: Squad): Squad {
  return { ...s };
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
