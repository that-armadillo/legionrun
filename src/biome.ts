// The look of a battle: a fixed paper-and-ink base plus a flat colour palette per biome.

export const PAPER = '#f3ead3';
export const PAPER_LIGHT = '#f8f1de';
export const INK = '#2a2622';
export const PLAYER = '#2f3f7a';
export const ENEMY = '#c8402a';

export type SceneryKind = 'round' | 'pine' | 'dune' | 'cactus' | 'rock' | 'spire' | 'bush' | 'ruin' | 'reeds' | 'drift' | 'crack';

export interface Biome {
  id: string;
  name: string;
  /** Flat wash colour of the land beside the road, and its darker hatch partner. */
  wash: string;
  washDark: string;
  /** Scenery fill and its shaded side. */
  leaf: string;
  leafDark: string;
  /** Tint over the road paper. */
  road: string;
  /** Colour of good gates. */
  gate: string;
  scenery: SceneryKind[];
}

export const BIOMES: Biome[] = [
  { id: 'meadow', name: 'Meadow', wash: '#c9d6a6', washDark: '#a9bb80', leaf: '#7fa35e', leafDark: '#5e8247', road: '#f8f1de', gate: '#2f3f7a', scenery: ['round', 'bush', 'round', 'ruin', 'rock'] },
  { id: 'dunes', name: 'Dunes', wash: '#ecd2a0', washDark: '#d6b374', leaf: '#8aa05a', leafDark: '#d3a85c', road: '#f9eed4', gate: '#2d6a6a', scenery: ['dune', 'cactus', 'bush', 'ruin', 'dune'] },
  { id: 'tundra', name: 'Tundra', wash: '#cfdde6', washDark: '#a9bfcf', leaf: '#5f8a8c', leafDark: '#47696d', road: '#f4f1e6', gate: '#3b4f8a', scenery: ['pine', 'drift', 'pine', 'rock', 'drift'] },
  { id: 'gorge', name: 'Gorge', wash: '#a8cfc4', washDark: '#82b2a8', leaf: '#4f9484', leafDark: '#37705f', road: '#f6efdc', gate: '#2f3f7a', scenery: ['round', 'spire', 'reeds', 'pine', 'rock'] },
  { id: 'ember', name: 'Ember fields', wash: '#e8b9a0', washDark: '#d4967a', leaf: '#8a5a4a', leafDark: '#6a4238', road: '#f7ead6', gate: '#5a3d7a', scenery: ['spire', 'crack', 'rock', 'dune', 'spire'] },
];

export const biomeFor = (battle: number): Biome => BIOMES[(battle - 1) % BIOMES.length];
