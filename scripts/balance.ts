import { newSquad } from '../src/sim';
import { generateLevel, greedyLane, simulateRun } from '../src/run';

// Bots pick gates only: they never choose between barrel pairs deliberately (they shoot whatever is in their lane).
for (const battle of [1, 2, 3]) {
  for (const mode of ['march', 'hold'] as const) {
    for (const [name, pick] of [['greedy', greedyLane], ['middle', () => 1]] as const) {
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
