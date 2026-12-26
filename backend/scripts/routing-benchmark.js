import { runRoutingBenchmark, summarizeRuns, SCENARIOS } from '../src/routing/benchmark.js';

const seeds = [1, 7, 19, 42, 101, 202, 303, 404, 505, 2026];
const results = SCENARIOS.map(scenario => {
  const runs = seeds.map(seed => runRoutingBenchmark({scenario,seed}));
  return { scenario, trials: runs.length, nearest: summarizeRuns(runs,'nearest'), intelligent: summarizeRuns(runs,'intelligent'), runs };
});
console.log(JSON.stringify({ mode:'synthetic-routing-benchmark', seeds, results }, null, 2));
