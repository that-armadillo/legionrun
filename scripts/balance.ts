// Bot win rates. Parts run on their own, so they can go in parallel:
//   npx tsx scripts/balance.ts fresh | campaign | hard     (no argument runs all three)
// campaign and hard also take one bot: greedy | barrelAware
import { CAP_PER_BATTLE, HEROES, PERKS, type Squad, WEAPONS, cloneSquad, createHeroSquad, newSquad } from '../src/sim';
import { type Mode, barrelAwareLane, generateLevel, greedyLane, mulberry32, simulateRun } from '../src/run';
import { generateCampaignMap, getAvailableNodes, getCampOptions, getEventForNode, selectMapNode } from '../src/map';
import { WARLORD_IDS } from '../src/warlords';

function freshSquads() {
  console.log('--- Per-battle win rates (fresh squad) ---');
  for (const battle of [1, 2, 3]) {
    for (const mode of ['march', 'hold'] as const) {
      for (const [name, pick] of [
        ['greedy', greedyLane],
        ['barrelAware', barrelAwareLane],
        ['middle', () => 1],
      ] as const) {
        let wins = 0;
        let army = 0;
        let left = 0;
        const N = 80;
        for (let seed = 1; seed <= N; seed++) {
          const r = simulateRun(generateLevel(battle, seed, mode), newSquad(battle), pick);
          army += r.squad.count + r.lost;
          if (r.won) {
            wins++;
            left += r.squad.count;
          }
        }
        console.log(
          `battle ${battle} ${mode} ${name}: win ${((wins / N) * 100).toFixed(0)}%  avg army peak ${(army / N).toFixed(0)}  avg survivors(win) ${wins ? (left / wins).toFixed(0) : '-'}`,
        );
      }
    }
  }
}

/** A random reward, close to what the victory screen offers. */
function randomLoot(s: Squad, battle: number, elite: boolean, rnd: () => number) {
  const pool: (() => void)[] = [
    () => (s.cap += 40),
    () => (s.count = Math.min(s.cap, s.count + 25 + 10 * (battle - 1))),
    () => (s.defTier += 1),
    () => {
      if (s.atkTier < WEAPONS.length - 1) s.atkTier += 1;
      else s.fireRate = (s.fireRate ?? 1) + 0.15;
    },
  ];
  const perks = PERKS.filter((p) => !p.unlockable && !(s.perks ?? []).includes(p.id));
  for (let i = 0; i < (elite ? 2 : 1) && perks.length > 0; i++) {
    pool.push(() => (s.perks = [...(s.perks ?? []), perks[Math.floor(rnd() * perks.length)].id]));
  }
  pool[Math.floor(rnd() * pool.length)]();
}

/** Walks the real campaign map with random routes, camps, events and rewards, then on into Endless. */
function campaign(hard: boolean) {
  const N = 80;
  const LAST = 10;
  console.log(`--- Campaign map${hard ? ' (Hard)' : ''}: clear rate, then win % of battles 1-${LAST} (6+ is Endless) ---`);
  for (const [name, pick] of [
    ['greedy', greedyLane],
    ['barrelAware', barrelAwareLane],
  ] as const) {
    if (process.argv[3] && process.argv[3] !== name) continue;
    for (const hero of HEROES) {
      const fought = new Array(LAST + 1).fill(0);
      const won = new Array(LAST + 1).fill(0);
      const fill = new Array(LAST + 1).fill(0);
      const finale = new Array(LAST + 1).fill(0);
      const rank = new Array(LAST + 1).fill(0);
      const lordWins = WARLORD_IDS.map(() => 0);
      for (let seed = 1; seed <= N; seed++) {
        const rnd = mulberry32(seed * 77);
        const map = generateCampaignMap(seed);
        let sq = createHeroSquad(hero.id, 1);
        for (let b = 1; b <= LAST; b++) {
          let mode: Mode = b % 2 ? 'march' : 'hold';
          let elite = false;
          let boss = b % 5 === 0;
          if (b <= 5) {
            const nodes = getAvailableNodes(map);
            const node = nodes[Math.floor(rnd() * nodes.length)];
            selectMapNode(map, node.id);
            if (node.kind === 'camp' || node.kind === 'event') {
              const options = node.kind === 'camp' ? getCampOptions(sq, b) : getEventForNode(seed, node.step, sq).choices.filter((c) => !c.disabled);
              options[Math.floor(rnd() * options.length)].apply(sq);
              continue;
            }
            if (node.kind === 'hold' || node.kind === 'march') mode = node.kind;
            elite = node.kind === 'elite';
            boss = node.kind === 'boss';
          }
          fought[b]++;
          fill[b] += sq.count / sq.cap;
          rank[b] += sq.atkTier + 1;
          // The same army against every Warlord, to compare them fairly.
          if (b === 5) WARLORD_IDS.forEach((warlord, i) => {
            if (simulateRun(generateLevel(b, seed, mode, { boss, hard, warlord }), cloneSquad(sq), pick).won) lordWins[i]++;
          });
          const r = simulateRun(generateLevel(b, seed, mode, { elite, boss, hard }), cloneSquad(sq), pick);
          finale[b] += r.finaleT;
          if (!r.won) break;
          won[b]++;
          sq = cloneSquad(r.squad);
          sq.cap += CAP_PER_BATTLE;
          randomLoot(sq, b, elite, rnd);
        }
      }
      const rates = fought.slice(1).map((n, i) => (n ? Math.round((won[i + 1] / n) * 100) : '-'));
      console.log(`${name.padEnd(12)} ${hero.name.padEnd(8)} clear ${Math.round((won[5] / N) * 100)}%  by battle: ${rates.join(' ')}`);
      const avg = (a: number[], digits: number, mul = 1) => a.slice(1, 7).map((v, i) => (fought[i + 1] ? ((v / fought[i + 1]) * mul).toFixed(digits) : '-')).join(' ');
      console.log(`${' '.repeat(22)}b1-6: start fill % ${avg(fill, 0, 100)} · rank ${avg(rank, 1)} · finale s ${avg(finale, 0)}`);
      console.log(`${' '.repeat(22)}b5 win % by Warlord: ${WARLORD_IDS.map((id, i) => `${id} ${fought[5] ? Math.round((lordWins[i] / fought[5]) * 100) : '-'}`).join(' · ')}`);
    }
  }
}

declare const process: { argv: string[] }; // no @types/node in this project
const part = process.argv[2];
if (!part || part === 'fresh') freshSquads();
if (!part || part === 'campaign') campaign(false);
if (!part || part === 'hard') campaign(true);
