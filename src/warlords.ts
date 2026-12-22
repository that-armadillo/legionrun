// The Warlords who lead boss finales. Each one changes how you steer and what you shoot first.
import { type FoeArchetype } from './run';

export type WarlordId = 'raider' | 'ironwall' | 'stormbow' | 'siege';

export interface WarlordSpec {
  id: WarlordId;
  name: string;
  /** Short name for the map node and the label over the group. */
  short: string;
  /** What to expect, for the map, the intro and the guide. */
  desc: string;
  /** In-battle reminder, shown between barrages. */
  hint: string;
  color: string;
  barrage: {
    /** 'spread' leaves one lane safe. 'aimed' hits only the lane you stand in. */
    pattern: 'spread' | 'aimed';
    warn: number; // seconds of warning
    pause: number; // seconds between barrages
    dmgMul: number;
    /** A second spread right after the first, with another safe lane and this much warning. */
    followUp?: number;
  };
  summon: { archetype: FoeArchetype; waves: number; first: number; every: number } | null;
  /** The Warlord's own group takes this share of damage while another finale group stands. */
  ward?: number;
}

export const WARLORDS: Record<WarlordId, WarlordSpec> = {
  raider: {
    id: 'raider',
    name: 'Brannok the Raider King',
    short: 'Brannok',
    desc: 'Barrages 2 lanes at once and keeps calling in Raiders',
    hint: 'Shoot the Raiders before they crash',
    color: '#8b1e16',
    barrage: { pattern: 'spread', warn: 1.65, pause: 4.4, dmgMul: 1 },
    summon: { archetype: 'raider', waves: 3, first: 4.5, every: 4.5 },
  },
  ironwall: {
    id: 'ironwall',
    name: 'Orsa the Ironwall',
    short: 'Orsa',
    desc: 'Takes 40% less damage until both flanks fall. Barrages 2 lanes',
    hint: 'Break both flanks to open the shield wall',
    color: '#55606e',
    barrage: { pattern: 'spread', warn: 1.65, pause: 4.4, dmgMul: 1 },
    summon: { archetype: 'shield', waves: 1, first: 5, every: 8 },
    ward: 0.6,
  },
  stormbow: {
    id: 'stormbow',
    name: 'Sethra the Stormbow',
    short: 'Sethra',
    desc: 'Fast, light volleys aimed at the lane you stand in',
    hint: 'Keep moving: volleys follow you',
    color: '#2f6f62',
    barrage: { pattern: 'aimed', warn: 1.15, pause: 1.9, dmgMul: 0.7 },
    summon: { archetype: 'skirmisher', waves: 1, first: 5, every: 8 },
  },
  siege: {
    id: 'siege',
    name: 'Kragg the Siegebreaker',
    short: 'Kragg',
    desc: 'Double barrages: the safe lane moves for the second one',
    hint: 'After a barrage, move again',
    color: '#6b4a1f',
    barrage: { pattern: 'spread', warn: 1.65, pause: 3.6, dmgMul: 1, followUp: 1.15 },
    summon: null,
  },
};

export const WARLORD_IDS = Object.keys(WARLORDS) as WarlordId[];

/** Which Warlord leads this boss battle. The seed picks the first; Endless then rotates through the rest. */
export function warlordFor(battle: number, seed: number): WarlordId {
  return WARLORD_IDS[(Math.abs(Math.floor(seed)) + Math.floor(battle / 5)) % WARLORD_IDS.length];
}
