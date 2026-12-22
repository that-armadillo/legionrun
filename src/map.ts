// Pure, deterministic campaign node map, camp options, and tactical events.
import { type Squad, CAP_PER_BATTLE, WEAPONS, weaponAt } from './sim';
import { mulberry32 } from './run';

export type NodeKind = 'march' | 'hold' | 'elite' | 'camp' | 'event' | 'boss';

export interface MapNode {
  id: string;
  step: number; // 0..4
  lane: number; // 0..2 visual column in step
  battle: number; // 1..5
  kind: NodeKind;
  next: string[];
}

export interface CampaignMap {
  seed: number;
  nodes: MapNode[];
  currentId: string | null; // null before step 0 is picked
  visitedIds: string[];
}

export const NODE_INFO: Record<NodeKind, { label: string; desc: string; badge: string }> = {
  march: { label: 'March', desc: 'Advance through open ground', badge: 'MARCH' },
  hold: { label: 'Hold Bridge', desc: 'Defend a stone bridge against waves', badge: 'HOLD' },
  elite: { label: 'Elite Clash', desc: 'Stronger foes, bonus perk draft', badge: 'ELITE' },
  camp: { label: 'War Camp', desc: 'Reinforce, expand cap, or forge gear', badge: 'CAMP' },
  event: { label: 'Outpost', desc: 'A tactical dilemma on the road', badge: 'EVENT' },
  boss: { label: 'Warlord', desc: 'Boss finale with lane barrages & raiders', badge: 'BOSS' },
};

export function generateCampaignMap(seed: number): CampaignMap {
  const rnd = mulberry32(seed * 4999 + 17);
  const step1Kinds: [NodeKind, NodeKind] = rnd() < 0.5 ? ['hold', 'march'] : ['hold', 'event'];
  const step2Kinds: NodeKind[] = ['elite', 'camp', rnd() < 0.5 ? 'march' : 'hold'];
  const step3Kinds: [NodeKind, NodeKind] = rnd() < 0.5 ? ['hold', 'event'] : ['elite', 'camp'];

  const nodes: MapNode[] = [
    { id: '0-0', step: 0, lane: 1, battle: 1, kind: 'march', next: ['1-0', '1-1'] },
    { id: '1-0', step: 1, lane: 0, battle: 2, kind: step1Kinds[0], next: ['2-0', '2-1'] },
    { id: '1-1', step: 1, lane: 2, battle: 2, kind: step1Kinds[1], next: ['2-1', '2-2'] },
    { id: '2-0', step: 2, lane: 0, battle: 3, kind: step2Kinds[0], next: ['3-0'] },
    { id: '2-1', step: 2, lane: 1, battle: 3, kind: step2Kinds[1], next: ['3-0', '3-1'] },
    { id: '2-2', step: 2, lane: 2, battle: 3, kind: step2Kinds[2], next: ['3-1'] },
    { id: '3-0', step: 3, lane: 0, battle: 4, kind: step3Kinds[0], next: ['4-0'] },
    { id: '3-1', step: 3, lane: 2, battle: 4, kind: step3Kinds[1], next: ['4-0'] },
    { id: '4-0', step: 4, lane: 1, battle: 5, kind: 'boss', next: [] },
  ];

  return { seed, nodes, currentId: null, visitedIds: [] };
}

export function getNode(map: CampaignMap, id: string): MapNode | undefined {
  return map.nodes.find((n) => n.id === id);
}

export function getAvailableNodes(map: CampaignMap): MapNode[] {
  if (!map.currentId) {
    return map.nodes.filter((n) => n.step === 0);
  }
  const cur = getNode(map, map.currentId);
  if (!cur) return [];
  return cur.next.map((id) => getNode(map, id)).filter((n): n is MapNode => !!n);
}

export function selectMapNode(map: CampaignMap, nodeId: string): MapNode | null {
  const avail = getAvailableNodes(map);
  const picked = avail.find((n) => n.id === nodeId);
  if (!picked) return null;
  map.currentId = picked.id;
  if (!map.visitedIds.includes(picked.id)) map.visitedIds.push(picked.id);
  return picked;
}

export interface CampOption {
  label: string;
  desc: string;
  apply: (s: Squad) => string;
}

export function getCampOptions(squad: Squad, battle: number): CampOption[] {
  const recruits = 16 + 5 * (battle - 1);
  const tier = squad.atkTier;
  const canUpgradeWeapon = tier < WEAPONS.length - 1;
  return [
    {
      label: `Rally +${recruits} soldiers`,
      desc: 'Reinforce your ranks (also +15 capacity)',
      apply: (s) => {
        s.cap += 15 + CAP_PER_BATTLE;
        const before = s.count;
        s.count = Math.min(s.cap, s.count + recruits);
        return `Rallied +${s.count - before} soldiers and +15 cap.`;
      },
    },
    {
      label: 'Expand Camp (+40 Cap)',
      desc: 'Raise leadership capacity & gain +8 soldiers',
      apply: (s) => {
        s.cap += 40 + CAP_PER_BATTLE;
        const before = s.count;
        s.count = Math.min(s.cap, s.count + 8);
        return `Capacity raised by 40; +${s.count - before} soldiers joined.`;
      },
    },
    canUpgradeWeapon
      ? {
          label: `Field Forge: ${weaponAt(tier + 1).name}`,
          desc: `${weaponAt(tier + 1).unitName}: ${weaponAt(tier + 1).trait.desc}. Also +1 Armour`,
          apply: (s) => {
            s.cap += CAP_PER_BATTLE;
            s.atkTier = Math.min(WEAPONS.length - 1, s.atkTier + 1);
            s.defTier += 1;
            return `Forged ${weaponAt(s.atkTier).name} and +1 Armour.`;
          },
        }
      : {
          label: 'Field Forge: Volley +20%',
          desc: 'Faster fire rate & +1 Armour',
          apply: (s) => {
            s.cap += CAP_PER_BATTLE;
            s.fireRate = Math.round(((s.fireRate ?? 1) + 0.2) * 100) / 100;
            s.defTier += 1;
            return 'Drilled +20% fire rate and +1 Armour.';
          },
        },
  ];
}

export interface EventChoice {
  label: string;
  desc: string;
  disabled?: boolean;
  apply: (s: Squad) => string;
}

export interface GameEvent {
  title: string;
  body: string;
  choices: EventChoice[];
}

export function getEventForNode(seed: number, step: number, squad: Squad): GameEvent {
  const rnd = mulberry32(seed * 313 + step * 97);
  const idx = Math.floor(rnd() * 3);
  if (idx === 0) {
    const cost = Math.min(6, Math.max(2, Math.floor(squad.count * 0.15)));
    return {
      title: 'Abandoned Armoury',
      body: 'Your scouts spot a locked supply wagon guarded by a collapsed palisade.',
      choices: [
        {
          label: `Force the lock (-${cost} soldiers)`,
          desc: 'Gain +1 Armour and +15% Volley rate',
          disabled: squad.count <= cost + 2,
          apply: (s) => {
            s.cap += CAP_PER_BATTLE;
            s.count = Math.max(1, s.count - cost);
            s.defTier += 1;
            s.fireRate = Math.round(((s.fireRate ?? 1) + 0.15) * 100) / 100;
            return `Lost ${cost} soldiers, gained +1 Armour & +15% fire rate.`;
          },
        },
        {
          label: 'Salvage the perimeter',
          desc: 'Safely recruit +10 soldiers',
          apply: (s) => {
            s.cap += CAP_PER_BATTLE;
            const before = s.count;
            s.count = Math.min(s.cap, s.count + 10);
            return `Recruited +${s.count - before} soldiers safely.`;
          },
        },
      ],
    };
  }
  if (idx === 1) {
    return {
      title: 'Mercenary Caravan',
      body: 'A band of seasoned outriders offers to march under your banner.',
      choices: [
        {
          label: 'Hire the vanguard',
          desc: '+18 soldiers & +20 capacity',
          apply: (s) => {
            s.cap += 20 + CAP_PER_BATTLE;
            const before = s.count;
            s.count = Math.min(s.cap, s.count + 18);
            return `Hired +${s.count - before} mercenaries (+20 cap).`;
          },
        },
        {
          label: 'Buy their weapons',
          desc: squad.atkTier < WEAPONS.length - 1 ? `${weaponAt(squad.atkTier + 1).unitName}: ${weaponAt(squad.atkTier + 1).trait.desc}` : '+20% fire rate',
          apply: (s) => {
            s.cap += CAP_PER_BATTLE;
            if (s.atkTier < WEAPONS.length - 1) {
              s.atkTier += 1;
              return `Upgraded weapons to ${weaponAt(s.atkTier).name}.`;
            }
            s.fireRate = Math.round(((s.fireRate ?? 1) + 0.2) * 100) / 100;
            return 'Drilled +20% fire rate.';
          },
        },
      ],
    };
  }
  return {
    title: 'Crossroads Shrine',
    body: 'An ancient tactical marker stands at the fork in the road.',
    choices: [
      {
        label: 'Swear the Iron Oath',
        desc: '+2 Armour, but -10 capacity',
        apply: (s) => {
          s.cap = Math.max(s.count, s.cap + CAP_PER_BATTLE - 10);
          s.defTier += 2;
          return 'Gained +2 Armour (-10 capacity).';
        },
      },
      {
        label: 'Sound the Mustering Horn',
        desc: '+30 capacity & +12 soldiers',
        apply: (s) => {
          s.cap += 30 + CAP_PER_BATTLE;
          const before = s.count;
          s.count = Math.min(s.cap, s.count + 12);
          return `Gained +30 capacity and +${s.count - before} soldiers.`;
        },
      },
    ],
  };
}
