import pinned from '../sim/worldFingerprints.json';
import {
  checkFingerprints,
  type Fingerprint,
  type FingerprintResult,
  type PinnedMap,
} from '../sim/worldFingerprint';

/**
 * `/determinism.html`: world fingerprints in this browser, on the main thread
 * and in a worker, against the pinned world generation. `npm run determinism`
 * also compares the played hashes with Node's. Results go to
 * `window.determinism` for scripts.
 */
interface Report {
  engine: string;
  main: FingerprintResult[];
  worker: FingerprintResult[];
  /** Every case matches the pinned map and main thread equals worker. */
  ok: boolean;
}

declare global {
  interface Window {
    determinism?: Report | { error: string };
  }
}

const out = document.getElementById('out')!;

function runWorker(): Promise<FingerprintResult[]> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FingerprintResult[]>) => {
      resolve(e.data);
      w.terminate();
    };
    w.onerror = (e) => reject(new Error(e.message || 'worker failed'));
  });
}

const same = (a: Fingerprint, b: Fingerprint) =>
  a.start === b.start && a.chunks === b.chunks && a.played === b.played;

function row(cells: string[], bad: boolean): string {
  return `<tr class="${bad ? 'bad' : ''}">${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
}

async function run(): Promise<void> {
  const main = checkFingerprints(pinned as Record<string, PinnedMap>);
  const worker = await runWorker();
  const ok = main.every((m, i) => m.ok && worker[i]!.ok && same(m.actual, worker[i]!.actual));
  const report: Report = { engine: navigator.userAgent, main, worker, ok };
  window.determinism = report;
  const rows = main.map((m, i) => {
    const w = worker[i]!;
    const f = (x: Fingerprint) => `${x.start} ${x.chunks} ${x.played}`;
    const pin = m.expected ? `${m.expected.start} ${m.expected.chunks}` : 'not pinned';
    return row([m.name, pin, f(m.actual), f(w.actual)], !(m.ok && w.ok && same(m.actual, w.actual)));
  });
  out.innerHTML = `<p class="${ok ? 'pass' : 'fail'}">${ok ? 'PASS' : 'FAIL'}: ${navigator.userAgent}</p>
<table><tr><th>Case</th><th>Pinned</th><th>Main thread</th><th>Worker</th></tr>${rows.join('')}</table>
<p>Each cell: start · chunks · played. Pinned maps come from Node (src/sim/worldFingerprints.json); <code>npm run determinism</code> also checks the played hash against Node.</p>`;
}

run().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  window.determinism = { error: message };
  out.textContent = `ERROR: ${message}`;
});
