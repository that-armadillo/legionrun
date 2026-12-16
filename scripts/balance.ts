import { CAP_PER_BATTLE, HEROES, WEAPONS, cloneSquad, createHeroSquad, newSquad } from '../src/sim';
import { barrelAwareLane, generateLevel, greedyLane, simulateRun } from '../src/run';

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

console.log('\n--- 5-battle campaign simulation by Hero (carry-over) ---');
const N = 60;
for (const hero of HEROES) {
  let clears = 0;
  let totalBattles = 0;
  for (let seed = 1; seed <= N; seed++) {
    let sq = createHeroSquad(hero.id, 1);
    let ok = true;
    for (let b = 1; b <= 5; b++) {
      const mode = b % 2 === 0 ? 'hold' : 'march';
      const lvl = generateLevel(b, seed, mode, { boss: b === 5 });
      const r = simulateRun(lvl, cloneSquad(sq), barrelAwareLane);
      if (!r.won) {
        ok = false;
        break;
      }
      totalBattles++;
      sq = cloneSquad(r.squad);
      sq.cap += CAP_PER_BATTLE;
      // Simple post-battle upgrade: weapon if < Crossbows, else +30 cap.
      if (sq.atkTier < WEAPONS.length - 1 && b % 2 === 1) sq.atkTier += 1;
      else sq.cap += 30;
    }
    if (ok) clears++;
  }
  console.log(`${hero.name} (${hero.id}): campaign clear ${((clears / N) * 100).toFixed(0)}%  avg battles ${(totalBattles / N).toFixed(2)}/5`);
}
