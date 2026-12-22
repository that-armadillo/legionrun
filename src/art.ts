// Procedural art in a paper-and-ink style: flat colour fills, ink outlines, light hatching.
// Everything is drawn once into offscreen canvases and cached.
import { type Biome, type SceneryKind, BIOMES, ENEMY, INK, PAPER_LIGHT, PLAYER } from './biome';
import { type FoeArchetype, type RewardKind } from './run';
import { type WarlordId, WARLORDS } from './warlords';

/** Sprite kinds. Only 'phalanx' (the soldier) is used by the game. */
type UnitType = 'phalanx';

const SCALE = 2; // oversample so sprites stay crisp when scaled down

function make(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.round(w * SCALE);
  c.height = Math.round(h * SCALE);
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.scale(SCALE, SCALE);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  return [c, g];
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fill the current path flat, then outline it in ink. */
function inked(g: CanvasRenderingContext2D, fill: string, w = 2.2) {
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = w;
  g.stroke();
}

function hatch(g: CanvasRenderingContext2D, x: number, y: number, n: number, len: number, gap: number, alpha = 0.4) {
  g.save();
  g.strokeStyle = INK;
  g.globalAlpha = alpha;
  g.lineWidth = 1.1;
  for (let i = 0; i < n; i++) {
    g.beginPath();
    g.moveTo(x + i * gap, y);
    g.lineTo(x + i * gap - len * 0.6, y + len);
    g.stroke();
  }
  g.restore();
}

// ---------------------------------------------------------------- road paper

let roadTex: HTMLCanvasElement | null = null;
/** Paper tile, 256x256 logical pixels. Speckles and fibres give the scroll something to move against. */
export function roadTexture(): HTMLCanvasElement {
  if (roadTex) return roadTex;
  const [c, g] = make(256, 256);
  g.fillStyle = current.road;
  g.fillRect(0, 0, 256, 256);
  const r = rng(11);
  g.fillStyle = INK;
  for (let i = 0; i < 320; i++) {
    g.globalAlpha = 0.05 + r() * 0.1;
    g.fillRect(r() * 256, r() * 256, 1 + r() * 1.6, 1 + r() * 1.6);
  }
  g.strokeStyle = INK;
  g.lineWidth = 1;
  for (let i = 0; i < 26; i++) {
    g.globalAlpha = 0.05 + r() * 0.06;
    const x = r() * 256;
    const y = r() * 246;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (r() - 0.5) * 16, y + 4 + r() * 10);
    g.stroke();
  }
  g.globalAlpha = 1;
  roadTex = c;
  return c;
}

let bridgeTex: HTMLCanvasElement | null = null;
/** Stone flagstone bridge deck tile, 256x256 logical pixels, for Hold the line battles. */
export function bridgeTexture(): HTMLCanvasElement {
  if (bridgeTex) return bridgeTex;
  const [c, g] = make(256, 256);
  g.fillStyle = '#e2dccb';
  g.fillRect(0, 0, 256, 256);
  const r = rng(29);
  // Subtle alternating stone block shading.
  const rows = 8;
  const rowH = 256 / rows;
  for (let row = 0; row < rows; row++) {
    const y = row * rowH;
    const cols = 4;
    const colW = 256 / cols;
    const off = (row % 2) * (colW * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * colW + off;
      const shade = r() < 0.35 ? 'rgba(42,38,34,0.06)' : r() < 0.7 ? 'rgba(255,250,238,0.18)' : 'rgba(42,38,34,0.03)';
      g.fillStyle = shade;
      g.fillRect(x + 1, y + 1, colW - 2, rowH - 2);
      g.strokeStyle = 'rgba(42,38,34,0.22)';
      g.lineWidth = 1.4;
      g.strokeRect(x, y, colW, rowH);
    }
  }
  g.fillStyle = INK;
  for (let i = 0; i < 200; i++) {
    g.globalAlpha = 0.04 + r() * 0.08;
    g.fillRect(r() * 256, r() * 256, 1 + r() * 1.5, 1 + r() * 1.5);
  }
  g.globalAlpha = 1;
  bridgeTex = c;
  return c;
}

// ---------------------------------------------------------------- scenery

const sceneryCache = new Map<string, HTMLCanvasElement>();
let current: Biome = BIOMES[0];
export function setBiome(b: Biome) {
  if (b.id !== current.id) {
    sceneryCache.clear();
    roadTex = null;
  }
  current = b;
}

function drawScenery(g: CanvasRenderingContext2D, kind: SceneryKind, b: Biome, seed: number) {
  const r = rng(seed);
  const jx = (r() - 0.5) * 4;
  g.save();
  g.translate(jx, 0);
  if (kind === 'round') {
    g.beginPath();
    g.moveTo(32, 44);
    g.lineTo(32, 32);
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.stroke();
    g.beginPath();
    g.arc(32, 22, 15 + r() * 3, 0, Math.PI * 2);
    inked(g, b.leaf);
    g.beginPath();
    g.arc(37, 27, 9, -0.2, Math.PI * 0.9);
    g.strokeStyle = b.leafDark;
    g.lineWidth = 5;
    g.stroke();
    hatch(g, 26, 22, 3, 8, 4);
  } else if (kind === 'pine') {
    g.beginPath();
    g.moveTo(32, 44);
    g.lineTo(32, 38);
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.stroke();
    for (let i = 0; i < 3; i++) {
      const y = 38 - i * 11;
      const w = 16 - i * 3.5;
      g.beginPath();
      g.moveTo(32, y - 14);
      g.lineTo(32 + w, y);
      g.lineTo(32 - w, y);
      g.closePath();
      inked(g, i % 2 ? b.leafDark : b.leaf);
    }
  } else if (kind === 'dune') {
    g.beginPath();
    g.moveTo(4, 44);
    g.quadraticCurveTo(22, 8 + r() * 6, 38, 28);
    g.quadraticCurveTo(50, 36, 60, 44);
    g.closePath();
    inked(g, b.washDark);
    hatch(g, 30, 30, 4, 9, 4, 0.35);
  } else if (kind === 'cactus') {
    g.beginPath();
    g.roundRect(28, 12, 9, 32, 4.5);
    inked(g, b.leaf);
    g.beginPath();
    g.roundRect(17, 22, 8, 5, 2.5);
    g.moveTo(21, 27);
    g.roundRect(17, 22, 5, 14, 2.5);
    inked(g, b.leaf, 1.8);
    g.beginPath();
    g.roundRect(40, 18, 5, 12, 2.5);
    g.roundRect(37, 28, 8, 5, 2.5);
    inked(g, b.leaf, 1.8);
  } else if (kind === 'rock') {
    g.beginPath();
    g.moveTo(10, 44);
    g.lineTo(16, 26);
    g.lineTo(30, 18);
    g.lineTo(46, 28);
    g.lineTo(54, 44);
    g.closePath();
    inked(g, '#bdb6a2');
    g.beginPath();
    g.moveTo(30, 18);
    g.lineTo(46, 28);
    g.lineTo(54, 44);
    g.lineTo(34, 44);
    g.closePath();
    g.fillStyle = 'rgba(42,38,34,0.22)';
    g.fill();
    hatch(g, 36, 30, 3, 8, 4);
  } else if (kind === 'bush') {
    for (const [cx, cy, rr] of [[22, 36, 9], [34, 32, 11], [45, 37, 8]] as const) {
      g.beginPath();
      g.arc(cx, cy, rr, 0, Math.PI * 2);
      inked(g, b.leaf);
    }
    hatch(g, 30, 34, 3, 7, 4);
  } else if (kind === 'ruin') {
    // A standing stone with a capstone, and a fallen block beside it.
    g.beginPath();
    g.moveTo(22, 44);
    g.lineTo(25, 12);
    g.lineTo(39, 12);
    g.lineTo(42, 44);
    g.closePath();
    inked(g, '#d8cfb4');
    g.beginPath();
    g.rect(22, 8, 20, 6);
    inked(g, '#c9bfa0');
    g.beginPath();
    g.rect(44, 36, 12, 8);
    inked(g, '#c9bfa0');
    hatch(g, 28, 18, 3, 16, 4, 0.35);
  } else if (kind === 'reeds') {
    g.strokeStyle = INK;
    g.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const x = 16 + i * 5;
      g.beginPath();
      g.moveTo(x, 44);
      g.quadraticCurveTo(x + (i % 2 ? 4 : -4), 28, x + (i - 3) * 1.5, 12 + (i % 3) * 5);
      g.stroke();
    }
    g.beginPath();
    g.ellipse(32, 44, 24, 4, 0, 0, Math.PI * 2);
    g.strokeStyle = b.leafDark;
    g.lineWidth = 2;
    g.stroke();
  } else if (kind === 'drift') {
    g.beginPath();
    g.moveTo(6, 44);
    g.quadraticCurveTo(20, 28, 34, 34);
    g.quadraticCurveTo(48, 26, 58, 44);
    g.closePath();
    inked(g, '#fbfaf2');
    hatch(g, 24, 38, 4, 5, 5, 0.3);
  } else if (kind === 'crack') {
    g.beginPath();
    g.ellipse(32, 38, 26, 7, 0, 0, Math.PI * 2);
    inked(g, b.leafDark);
    g.strokeStyle = '#e8a34a';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(14, 38);
    g.lineTo(24, 35);
    g.lineTo(31, 40);
    g.lineTo(41, 35);
    g.lineTo(50, 39);
    g.stroke();
  } else {
    g.beginPath();
    g.moveTo(14, 44);
    g.lineTo(24, 20);
    g.lineTo(28, 26);
    g.lineTo(34, 4);
    g.lineTo(44, 30);
    g.lineTo(50, 44);
    g.closePath();
    inked(g, b.leafDark);
    hatch(g, 34, 16, 4, 12, 4, 0.35);
  }
  g.restore();
}

/** A map symbol for the current biome: a tree, a dune, a rock... Feet sit at 68% of the height. */
export function treeSprite(variant: number): HTMLCanvasElement {
  const kind = current.scenery[variant % current.scenery.length];
  const key = `${current.id}|${kind}|${variant}`;
  const hit = sceneryCache.get(key);
  if (hit) return hit;
  const [c, g] = make(64, 64);
  drawScenery(g, kind, current, variant * 17 + 3);
  sceneryCache.set(key, c);
  return c;
}

// ---------------------------------------------------------------- barrel

let barrelTex: HTMLCanvasElement | null = null;
export function barrelSprite(): HTMLCanvasElement {
  if (barrelTex) return barrelTex;
  const [c, g] = make(96, 100);
  g.fillStyle = 'rgba(42,38,34,0.2)';
  g.beginPath();
  g.ellipse(48, 90, 36, 8, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(14, 30);
  g.quadraticCurveTo(3, 58, 14, 86);
  g.lineTo(82, 86);
  g.quadraticCurveTo(93, 58, 82, 30);
  g.closePath();
  inked(g, '#d9a441', 3);
  g.beginPath();
  g.ellipse(48, 30, 34, 9, 0, 0, Math.PI * 2);
  inked(g, '#ecc46e', 3);
  g.strokeStyle = INK;
  g.lineWidth = 2.4;
  for (const y of [44, 72]) {
    g.beginPath();
    g.moveTo(8, y);
    g.quadraticCurveTo(48, y + 9, 88, y);
    g.stroke();
  }
  hatch(g, 62, 48, 5, 18, 5, 0.35);
  barrelTex = c;
  return c;
}

// ---------------------------------------------------------------- soldiers

export const FRAMES = 8;
export const SPRITE_W = 80;
export const SPRITE_H = 112;
export const SPRITE_FEET = 104;
const spriteCache = new Map<string, HTMLCanvasElement>();

function weapon(g: CanvasRenderingContext2D, tier: number, x: number) {
  g.strokeStyle = INK;
  g.lineWidth = 2.6;
  if (tier === 0) {
    // Leather sling held aloft.
    g.strokeStyle = '#7a5a3a';
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(x - 4, 82);
    g.quadraticCurveTo(x + 8, 56, x - 2, 42);
    g.stroke();
    g.fillStyle = '#5a5346';
    g.beginPath();
    g.arc(x - 2, 42, 3.6, 0, Math.PI * 2);
    g.fill();
  } else if (tier <= 2) {
    // Tier 1: Spear; Tier 2: Legionary Pilum with weighted iron shank.
    const top = tier === 1 ? 14 : 20;
    g.beginPath();
    g.moveTo(x, 100);
    g.lineTo(x, top);
    g.stroke();
    if (tier === 2) {
      g.strokeStyle = '#9aa4b2';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, 38);
      g.lineTo(x, top);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(x, top - 9);
    g.lineTo(x + 4, top + 1);
    g.lineTo(x - 4, top + 1);
    g.closePath();
    inked(g, '#e8e0c8', 1.8);
  } else if (tier === 3) {
    // Composite recurve bow.
    g.beginPath();
    g.moveTo(x - 4, 36);
    g.quadraticCurveTo(x + 14, 68, x - 4, 100);
    g.stroke();
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(x - 4, 36);
    g.lineTo(x - 4, 100);
    g.stroke();
  } else {
    // Tier 4: Heavy Scorpion bolt-thrower.
    g.beginPath();
    g.moveTo(x - 11, 64);
    g.lineTo(x + 11, 64);
    g.stroke();
    g.lineWidth = 3.6;
    g.beginPath();
    g.moveTo(x, 54);
    g.lineTo(x, 92);
    g.stroke();
  }
}

/** Each Warlord's gold headgear, readable at a glance: crown, crossed bar, wings or tower. */
function warlordHelm(g: CanvasRenderingContext2D, id: WarlordId, bob: number) {
  const shape: Record<WarlordId, [number, number][]> = {
    raider: [[30, 39], [34, 28], [40, 36], [46, 28], [50, 39]],
    ironwall: [[29, 40], [29, 33], [37, 33], [37, 25], [43, 25], [43, 33], [51, 33], [51, 40]],
    stormbow: [[32, 40], [19, 25], [34, 32], [40, 24], [46, 32], [61, 25], [48, 40]],
    siege: [[29, 40], [29, 26], [34, 26], [34, 31], [38, 31], [38, 26], [42, 26], [42, 31], [46, 31], [46, 26], [51, 26], [51, 40]],
  };
  g.beginPath();
  for (const [x, y] of shape[id]) g.lineTo(x, y - bob);
  g.closePath();
  inked(g, '#e8b94a', 1.8);
}

/** A cached soldier frame. Player units are seen from behind, enemies from the front. */
export function soldierSprite(
  _type: UnitType,
  enemy: boolean,
  tier: number,
  frame: number,
  plume = '#d9a441',
  archetype: FoeArchetype = 'soldier',
  warlord: WarlordId = 'raider',
): HTMLCanvasElement {
  const t = Math.max(0, Math.min(4, tier));
  const f = ((frame % FRAMES) + FRAMES) % FRAMES;
  const arch = enemy ? archetype : 'soldier';
  const key = `${enemy ? 1 : 0}|${t}|${f}|${enemy ? (arch === 'boss' ? `boss-${warlord}` : arch) : plume}`;
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const [c, g] = make(SPRITE_W, SPRITE_H);
  const team = enemy
    ? arch === 'raider'
      ? '#9e2a1b'
      : arch === 'skirmisher'
        ? '#b85d28'
        : arch === 'boss'
          ? WARLORDS[warlord].color
          : ENEMY
    : t === 0
      ? '#526494'
      : t === 4
        ? '#263466'
        : PLAYER;
  const ph = (f / FRAMES) * Math.PI * 2;
  const bob = Math.abs(Math.sin(ph)) * 2.5;
  const step = Math.sin(ph) * 4;
  g.fillStyle = 'rgba(42,38,34,0.22)';
  g.beginPath();
  g.ellipse(40, 104, 19, 5, 0, 0, Math.PI * 2);
  g.fill();
  // Legs.
  g.strokeStyle = INK;
  g.lineWidth = 5;
  for (const [x, s] of [[34, step], [46, -step]] as const) {
    g.beginPath();
    g.moveTo(x, 90 - bob);
    g.lineTo(x, 101 - Math.max(0, s));
    g.stroke();
  }
  // Weapon behind the body on the right, shield on the left.
  weapon(g, t, 58);
  // Body.
  g.beginPath();
  g.moveTo(28, 92 - bob);
  g.quadraticCurveTo(26, 68 - bob, 31, 62 - bob);
  g.lineTo(49, 62 - bob);
  g.quadraticCurveTo(54, 68 - bob, 52, 92 - bob);
  g.closePath();
  inked(g, team, 2.6);
  if ((enemy && arch === 'boss') || (!enemy && t >= 3)) {
    g.strokeStyle = '#e8b94a';
    g.lineWidth = 2.4;
    g.strokeRect(33, 66 - bob, 14, 12);
  } else if (!enemy && t === 2) {
    g.strokeStyle = '#b8c0ce';
    g.lineWidth = 2.2;
    g.strokeRect(33, 66 - bob, 14, 11);
  }
  hatch(g, 40, 70 - bob, 4, 14, 3.5, 0.3);
  if ((enemy && (arch === 'shield' || (arch === 'boss' && warlord === 'ironwall'))) || (!enemy && t === 2)) {
    // Tall rectangular tower shield / legionary scutum.
    g.beginPath();
    g.roundRect(16, 56 - bob, 18, 30, 3);
    inked(g, enemy ? '#b8b2a2' : '#7b8ecc', 2.4);
    g.strokeStyle = enemy ? '#6b6458' : '#e8b94a';
    g.lineWidth = 2;
    g.strokeRect(19, 60 - bob, 12, 22);
  } else {
    const rShield = !enemy && t === 0 ? 7.5 : !enemy && t === 4 ? 11 : 10;
    g.beginPath();
    g.arc(27, 76 - bob, rShield, 0, Math.PI * 2);
    inked(g, enemy ? '#e6a08c' : t === 0 ? '#a88a58' : t === 4 ? '#d9a441' : '#6f82c4', 2.4);
    g.beginPath();
    g.arc(27, 76 - bob, 3.2, 0, Math.PI * 2);
    g.fillStyle = INK;
    g.fill();
  }
  // Head and helmet.
  g.beginPath();
  g.arc(40, 52 - bob, 11, 0, Math.PI * 2);
  inked(g, enemy ? '#f1d9b0' : team, 2.6);
  g.beginPath();
  g.arc(40, 49 - bob, 11.6, Math.PI * 1.05, Math.PI * 1.95);
  g.lineTo(40, 49 - bob);
  g.closePath();
  inked(g, arch === 'skirmisher' || (!enemy && t === 0) ? '#5f4b36' : !enemy && t === 4 ? '#c99738' : INK, 1.6);
  if (enemy && arch === 'raider') {
    g.strokeStyle = '#ece5d2';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(31, 44 - bob);
    g.quadraticCurveTo(25, 34 - bob, 29, 28 - bob);
    g.moveTo(49, 44 - bob);
    g.quadraticCurveTo(55, 34 - bob, 51, 28 - bob);
    g.stroke();
  } else if (enemy && arch === 'boss') {
    warlordHelm(g, warlord, bob);
  }
  if (enemy) {
    g.fillStyle = INK;
    g.fillRect(35, 53 - bob, 2.6, 2.6);
    g.fillRect(43, 53 - bob, 2.6, 2.6);
  } else if (t >= 1) {
    // Plume grows from a short tuft (tier 1) to a full Spartan crest (tier 4).
    g.beginPath();
    if (t >= 4) {
      g.moveTo(34, 38 - bob);
      g.quadraticCurveTo(42, 22 - bob, 48, 35 - bob);
      g.lineWidth = 5;
    } else {
      g.moveTo(40, 38 - bob);
      g.quadraticCurveTo(46, 30 - bob, 42, (t >= 3 ? 22 : 26) - bob);
      g.lineWidth = t >= 3 ? 4 : 3;
    }
    g.strokeStyle = plume;
    g.stroke();
  }
  spriteCache.set(key, c);
  return c;
}

/** Draw a sprite with its feet at (x, y) and the given pixel height. */
export function drawSoldier(
  g: CanvasRenderingContext2D,
  type: UnitType,
  enemy: boolean,
  tier: number,
  frame: number,
  x: number,
  y: number,
  height: number,
  alpha = 1,
  lie = 0,
  plume?: string,
  archetype?: FoeArchetype,
  warlord?: WarlordId,
) {
  const img = soldierSprite(type, enemy, tier, frame, plume, archetype, warlord);
  const w = (height * SPRITE_W) / SPRITE_H;
  const feet = (SPRITE_FEET / SPRITE_H) * height;
  g.globalAlpha = alpha;
  if (lie !== 0) {
    g.save();
    g.translate(x, y);
    g.rotate(lie);
    g.drawImage(img, -w / 2, -feet, w, height);
    g.restore();
  } else {
    g.drawImage(img, x - w / 2, y - feet, w, height);
  }
  g.globalAlpha = 1;
}

/** Draw the commander's standard fluttering at the front of the player's squad. */
export function drawCommanderBanner(g: CanvasRenderingContext2D, x: number, y: number, h: number, color: string, now: number) {
  const poleH = h * 1.45;
  const wave = Math.sin(now * 6) * h * 0.08;
  g.save();
  g.strokeStyle = INK;
  g.lineWidth = Math.max(2, h * 0.055);
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x, y - poleH);
  g.stroke();
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x, y - poleH + h * 0.05);
  g.lineTo(x + h * 0.65, y - poleH + h * 0.22 + wave);
  g.lineTo(x + h * 0.48, y - poleH + h * 0.36 + wave * 0.6);
  g.lineTo(x + h * 0.65, y - poleH + h * 0.5 + wave);
  g.lineTo(x, y - poleH + h * 0.55);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = '#f1d98a';
  g.beginPath();
  g.arc(x, y - poleH, Math.max(2.5, h * 0.07), 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.restore();
}

// ---------------------------------------------------------------- icons

/** Reward glyphs for barrels: spear (weapons), shield (armour), soldier+ (recruits), banner (cap), arrows (volley), aegis (overshield). */
export function drawRewardIcon(g: CanvasRenderingContext2D, kind: RewardKind, x: number, y: number, size: number, color: string) {
  g.save();
  g.translate(x, y);
  g.scale(size / 40, size / 40);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.beginPath();
  g.arc(0, 0, 22, 0, Math.PI * 2);
  g.fillStyle = PAPER_LIGHT;
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.stroke();
  g.beginPath();
  g.arc(0, 0, 18, 0, Math.PI * 2);
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.stroke();
  g.strokeStyle = INK;
  g.lineWidth = 3;
  if (kind === 'atk') {
    g.beginPath();
    g.moveTo(-9, 10);
    g.lineTo(8, -9);
    g.stroke();
    g.beginPath();
    g.moveTo(13, -14);
    g.lineTo(11, -5);
    g.lineTo(4, -11);
    g.closePath();
    inked(g, '#e8e0c8', 2);
  } else if (kind === 'def') {
    g.beginPath();
    g.moveTo(-10, -11);
    g.lineTo(10, -11);
    g.lineTo(10, 2);
    g.quadraticCurveTo(10, 11, 0, 15);
    g.quadraticCurveTo(-10, 11, -10, 2);
    g.closePath();
    inked(g, color, 2.4);
  } else if (kind === 'cap') {
    // Leadership banner on a staff.
    g.beginPath();
    g.moveTo(-8, 13);
    g.lineTo(-8, -12);
    g.stroke();
    g.beginPath();
    g.moveTo(-8, -11);
    g.lineTo(12, -5);
    g.lineTo(-8, 3);
    g.closePath();
    inked(g, color, 2.2);
  } else if (kind === 'rapid') {
    // Three fast streaks / arrows.
    for (const [ox, oy] of [[-7, 6], [0, 0], [7, -6]] as const) {
      g.beginPath();
      g.moveTo(ox - 5, oy + 5);
      g.lineTo(ox + 5, oy - 5);
      g.stroke();
      g.beginPath();
      g.moveTo(ox + 7, oy - 7);
      g.lineTo(ox + 6, oy - 1);
      g.lineTo(ox + 1, oy - 6);
      g.closePath();
      inked(g, color, 1.6);
    }
  } else if (kind === 'shield') {
    // Radiant aegis barrier.
    g.beginPath();
    g.arc(0, 0, 11, 0, Math.PI * 2);
    inked(g, color, 2.4);
    g.beginPath();
    g.moveTo(0, -6);
    g.lineTo(0, 6);
    g.moveTo(-6, 0);
    g.lineTo(6, 0);
    g.strokeStyle = PAPER_LIGHT;
    g.lineWidth = 2.6;
    g.stroke();
  } else {
    g.beginPath();
    g.arc(-3, -7, 4.5, 0, Math.PI * 2);
    inked(g, PLAYER, 2);
    g.beginPath();
    g.moveTo(-10, 11);
    g.quadraticCurveTo(-10, 0, -3, 0);
    g.quadraticCurveTo(4, 0, 4, 11);
    g.closePath();
    inked(g, PLAYER, 2);
    g.beginPath();
    g.moveTo(10, -2);
    g.lineTo(10, 8);
    g.moveTo(5, 3);
    g.lineTo(15, 3);
    g.stroke();
  }
  g.restore();
}

/** Tiny ink-and-paper vector icons for the HUD (replaces mismatched OS emojis). */
export function drawHudIcon(g: CanvasRenderingContext2D, kind: 'weapon' | 'armour' | 'shield', x: number, y: number, size: number) {
  g.save();
  g.translate(x, y);
  g.scale(size / 20, size / 20);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = INK;
  g.lineWidth = 2.2;
  if (kind === 'weapon') {
    g.beginPath();
    g.moveTo(-7, 7);
    g.lineTo(5, -5);
    g.stroke();
    g.beginPath();
    g.moveTo(9, -9);
    g.lineTo(7, -1);
    g.lineTo(1, -7);
    g.closePath();
    inked(g, '#d9a441', 1.6);
  } else if (kind === 'armour') {
    g.beginPath();
    g.moveTo(-6, -7);
    g.lineTo(6, -7);
    g.lineTo(6, 1);
    g.quadraticCurveTo(6, 7, 0, 9);
    g.quadraticCurveTo(-6, 7, -6, 1);
    g.closePath();
    inked(g, '#6f82c4', 1.8);
  } else {
    g.beginPath();
    g.arc(0, 0, 7, 0, Math.PI * 2);
    inked(g, '#4f9fb8', 1.8);
    g.beginPath();
    g.moveTo(0, -3.5);
    g.lineTo(0, 3.5);
    g.moveTo(-3.5, 0);
    g.lineTo(3.5, 0);
    g.strokeStyle = PAPER_LIGHT;
    g.lineWidth = 1.8;
    g.stroke();
  }
  g.restore();
}
