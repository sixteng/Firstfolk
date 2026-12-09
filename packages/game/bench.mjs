#!/usr/bin/env node
// Simulation benchmarks: per-module tick time at small, medium and large scale.
// `npm run bench [-- --scale small,medium --ticks 600 --warmup 6 --json out.json]`. See docs/perf.md.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
};
const here = fileURLToPath(new URL('.', import.meta.url));
const { module } = await runnerImport(resolve(here, 'src/headless/bench.ts'), {
  root: here,
  logLevel: 'error',
});
const wanted = opt('scale', module.BENCH_SCALES.map((s) => s.name).join(',')).split(',');
const results = [];
for (const scale of module.BENCH_SCALES.filter((s) => wanted.includes(s.name))) {
  results.push(
    module.runBench(scale, {
      seed: Number(opt('seed', 3)),
      warmupDays: Number(opt('warmup', 6)),
      ticks: Number(opt('ticks', 600)),
      clock: () => performance.now(),
      log: (line) => console.error(line),
    }),
  );
}
console.log(module.benchTable(results));
const json = opt('json', null);
if (json) writeFileSync(json, JSON.stringify(results, null, 1) + '\n');
process.exit(0);
