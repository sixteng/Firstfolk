#!/usr/bin/env node
// Headless runner: the simulation without a browser. See README.md ("Headless runs").
// Loads the TypeScript through Vite's module runner, so there is no build step.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const USAGE = `Usage: npm run headless -- [options]
  --seed <n>        Game seed (default 1), with normal map settings (as ?seed= in the browser)
  --code <code>     Seed code from the New Game screen (seed plus map settings), e.g. 45AMW-V943C
  --script <file>   Console script to run ("-" reads stdin)
  --exec "<cmds>"   Console commands to run after the script (repeatable)
  --ticks <n>       Ticks to run at the end
  --mod <dir>       Load a mod from a folder with mod.json (and production.json) (repeatable)
  --out <file>      Also write the JSON report to a file
  --quiet           Don't echo statements and their output to stderr
  --scenario <name> Play a scripted scenario instead ("settlement": about two years with
                    homes, food, clothing, a fishing outpost and trade; "stress": a 7×7 grid
                    of busy depot areas for timing; "progression": one of every building as
                    it unlocks, with the day each opened) and report findings
  --years <n>       Years the scenario plays (default 2)
  --days <n>        Days the scenario plays instead; --exec lines then run at the end
  --replay <file>   Write the scenario's replay script (same hash with --script)
  --reveal          Every deposit is known (rule "hidden deposits" off): no prospecting needed.
                    Without it, scenarios build a prospector's hut before a mine
  --no-hints        Rule "surface hints" off
Prints a JSON report (tick, state hash, timing, module stats) to stdout. Exits 1 if a command fails.`;

function parseArgs(argv) {
  const opts = {
    seed: 1,
    code: undefined,
    scripts: [],
    mods: [],
    ticks: 0,
    out: null,
    quiet: false,
    scenario: null,
    years: 2,
    replay: null,
    rules: undefined,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${flag} needs a value`);
      return argv[++i];
    };
    const int = () => {
      const v = Number(value());
      if (!Number.isInteger(v) || v < 0) throw new Error(`${flag} needs a whole number`);
      return v;
    };
    switch (flag) {
      case '--seed':
        opts.seed = int() >>> 0;
        break;
      case '--code':
        opts.code = value();
        break;
      case '--script': {
        const file = value();
        opts.scripts.push(readFileSync(file === '-' ? 0 : file, 'utf8'));
        break;
      }
      case '--exec':
        opts.scripts.push(value());
        break;
      case '--ticks':
        opts.ticks = int();
        break;
      case '--mod':
        opts.mods.push(loadMod(value()));
        break;
      case '--out':
        opts.out = value();
        break;
      case '--scenario':
        opts.scenario = value();
        break;
      case '--years':
        opts.years = int();
        break;
      case '--days':
        opts.days = int();
        break;
      case '--replay':
        opts.replay = value();
        break;
      case '--reveal':
        opts.rules = { ...opts.rules, hiddenDeposits: false };
        break;
      case '--no-hints':
        opts.rules = { ...opts.rules, surfaceHints: false };
        break;
      case '--quiet':
        opts.quiet = true;
        break;
      case '--help':
      case '-h':
        console.log(USAGE);
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown option ${flag}\n${USAGE}`);
    }
  }
  return opts;
}

function loadMod(dir) {
  const mod = JSON.parse(readFileSync(join(dir, 'mod.json'), 'utf8'));
  const production = join(dir, 'production.json');
  if (existsSync(production)) mod.production = JSON.parse(readFileSync(production, 'utf8'));
  const ui = join(dir, 'ui.json');
  if (existsSync(ui)) mod.ui = JSON.parse(readFileSync(ui, 'utf8'));
  return mod;
}

let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

const here = fileURLToPath(new URL('.', import.meta.url));

if (opts.scenario !== null) {
  const scenarios = {
    settlement: ['scenario', 'runSettlementScenario'],
    stress: ['scenario', 'runStressScenario'],
    progression: ['progression', 'runProgressionScenario'],
  };
  if (!(opts.scenario in scenarios)) {
    console.error(`Unknown scenario "${opts.scenario}" (try ${Object.keys(scenarios).join(', ')})`);
    process.exit(2);
  }
  const [file, run] = scenarios[opts.scenario];
  const { module } = await runnerImport(resolve(here, `src/headless/${file}.ts`), {
    root: here,
    logLevel: 'error',
  });
  const { module: common } = await runnerImport(resolve(here, 'src/headless/scenario.ts'), {
    root: here,
    logLevel: 'error',
  });
  let { seed } = opts;
  let map;
  if (opts.code) {
    const settings = await runnerImport(resolve(here, 'src/sim/mapSettings.ts'), {
      root: here,
      logLevel: 'error',
    });
    const parsed = settings.module.parseMapCode(opts.code);
    if (!parsed) {
      console.error(`Not a seed code: ${opts.code}`);
      process.exit(2);
    }
    ({ seed, map } = parsed);
  }
  const report = module[run]({
    seed,
    ...(map ? { map } : {}),
    years: opts.years,
    ...(opts.days === undefined ? {} : { days: opts.days }),
    inspect: opts.scripts,
    mods: opts.mods,
    ...(opts.rules ? { rules: opts.rules } : {}),
    clock: () => performance.now(),
    log: opts.quiet ? undefined : (line) => console.error(line),
  });
  if (opts.replay) writeFileSync(opts.replay, report.replay);
  if (opts.out) writeFileSync(opts.out, JSON.stringify(report, null, 1) + '\n');
  const { replay: _replay, samples, stats, unlocks: _unlocks, ...summary } = report;
  console.log(
    JSON.stringify({ ...summary, timing: stats.timing, days: common.summarizeDays(samples) }, null, 2),
  );
  process.exit(0);
}
const { module } = await runnerImport(resolve(here, 'src/headless/runHeadless.ts'), {
  root: here,
  logLevel: 'error',
});
let report;
try {
  report = module.runHeadless({
    seed: opts.seed,
    ...(opts.code ? { code: opts.code } : {}),
    script: opts.scripts.join('\n'),
    mods: opts.mods,
    ...(opts.rules ? { rules: opts.rules } : {}),
    ticks: opts.ticks,
    clock: () => performance.now(),
    log: opts.quiet ? undefined : (line) => console.error(line),
  });
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
const json = JSON.stringify(report, null, 2);
console.log(json);
if (opts.out) writeFileSync(opts.out, json + '\n');
process.exit(report.ok ? 0 : 1);
