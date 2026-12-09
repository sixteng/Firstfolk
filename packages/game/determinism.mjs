#!/usr/bin/env node
// Cross-engine determinism check. See README.md ("Determinism check").
// Computes world fingerprints in Node, then opens /determinism.html in every
// headless browser it finds (Firefox over WebDriver BiDi, Chrome/Edge/Chromium
// over the DevTools protocol) and checks they match: main thread and worker.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, runnerImport } from 'vite';

const USAGE = `Usage: npm run determinism -- [options]
  --pin             Write Node's maps to src/sim/worldFingerprints.json (after a deliberate world generation change)
  --node-only       Skip the browsers
  --browser <path>  Use this browser (repeatable); default: every Firefox/Chrome/Edge/Chromium found
                    (also FIREFOX_BIN / CHROME_BIN)
Exits 1 if any engine differs from Node.`;

const args = process.argv.slice(2);
const opts = { pin: false, nodeOnly: false, browsers: [] };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--pin') opts.pin = true;
  else if (args[i] === '--node-only') opts.nodeOnly = true;
  else if (args[i] === '--browser' && args[i + 1]) opts.browsers.push(args[++i]);
  else {
    console.error(USAGE);
    process.exit(2);
  }
}

const here = fileURLToPath(new URL('.', import.meta.url));
const pinFile = resolve(here, 'src/sim/worldFingerprints.json');
const { module: fp } = await runnerImport(resolve(here, 'src/sim/worldFingerprint.ts'), {
  root: here,
  logLevel: 'error',
});
const { module: pinnedModule } = await runnerImport(pinFile, { root: here, logLevel: 'error' });
const pinned = pinnedModule.default ?? pinnedModule;

const node = fp.checkFingerprints(pinned);
if (opts.pin) {
  const out = Object.fromEntries(
    node.map((r) => [r.name, { start: r.actual.start, chunks: r.actual.chunks }]),
  );
  writeFileSync(pinFile, JSON.stringify(out, null, 2) + '\n');
  console.log(`Pinned ${node.length} maps in ${pinFile}`);
  for (const r of node) r.ok = true;
}
const fmt = (f) => `${f.start} ${f.chunks} ${f.played}`;
let failed = false;
console.log('node:');
for (const r of node) {
  console.log(`  ${r.ok ? 'ok  ' : 'DIFF'} ${fmt(r.actual)}  ${r.name}`);
  if (!r.ok) {
    failed = true;
    console.log(`       pinned map ${r.expected ? `${r.expected.start} ${r.expected.chunks}` : 'none'}`);
  }
}
if (opts.nodeOnly) process.exit(failed ? 1 : 0);

// ---- Browsers ----------------------------------------------------------------

function candidates() {
  if (opts.browsers.length) return opts.browsers;
  const list = [process.env.FIREFOX_BIN, process.env.CHROME_BIN].filter(Boolean);
  const pf = [process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(
    Boolean,
  );
  const paths = [
    ...pf.flatMap((p) => [
      join(p, 'Mozilla Firefox', 'firefox.exe'),
      join(p, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ]),
    '/Applications/Firefox.app/Contents/MacOS/firefox',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/firefox',
    '/usr/bin/firefox-esr',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ];
  // One of each kind is enough.
  const seen = new Set();
  for (const p of paths) {
    if (!existsSync(p)) continue;
    const kind = isFirefox(p) ? 'firefox' : /edge/i.test(p) ? 'edge' : 'chrome';
    if (seen.has(kind)) continue;
    seen.add(kind);
    list.push(p);
  }
  return [...new Set(list)];
}

const isFirefox = (p) => /firefox/i.test(p);

/** Start a browser and wait for the line that names its debugging WebSocket. */
function launch(path, profile) {
  const firefox = isFirefox(path);
  const argv = firefox
    ? ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '0']
    : [
        '--headless=new',
        `--user-data-dir=${profile}`,
        '--remote-debugging-port=0',
        '--no-first-run',
        'about:blank',
      ];
  const child = spawn(path, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
  const pattern = firefox ? /WebDriver BiDi listening on (ws:\/\/\S+)/ : /DevTools listening on (ws:\/\/\S+)/;
  const url = new Promise((resolveUrl, reject) => {
    let text = '';
    const onData = (d) => {
      text += d.toString();
      const m = pattern.exec(text);
      if (m) resolveUrl(m[1]);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) =>
      reject(new Error(`${path} exited (${code}) before it was ready:\n${text.slice(-800)}`)),
    );
    setTimeout(() => reject(new Error(`${path} did not start in 30s`)), 30_000);
  });
  return { child, url };
}

/** A tiny JSON-over-WebSocket client: send a method, await its answer by id. */
async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, fail) => {
    ws.onopen = ok;
    ws.onerror = () => fail(new Error(`Cannot connect to ${url}`));
  });
  let next = 1;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    const w = waiting.get(msg.id);
    if (!w) return;
    waiting.delete(msg.id);
    if (msg.error)
      w.fail(new Error(typeof msg.error === 'string' ? `${msg.error}: ${msg.message}` : msg.error.message));
    else w.ok(msg.result);
  };
  const send = (method, params = {}, extra = {}) =>
    new Promise((ok, fail) => {
      const id = next++;
      waiting.set(id, { ok, fail });
      ws.send(JSON.stringify({ id, method, params, ...extra }));
    });
  return { send, close: () => ws.close() };
}

const EXPR = 'JSON.stringify(window.determinism ?? null)';

/** Open the page and return a function that reads `window.determinism`. */
async function openPage(path, wsUrl, pageUrl) {
  const c = await connect(wsUrl);
  if (isFirefox(path)) {
    const bidi = wsUrl.endsWith('/session') ? wsUrl : `${wsUrl.replace(/\/$/, '')}/session`;
    c.close();
    const s = await connect(bidi);
    await s.send('session.new', { capabilities: {} });
    const tree = await s.send('browsingContext.getTree', {});
    const context = tree.contexts[0].context;
    await s.send('browsingContext.navigate', { context, url: pageUrl, wait: 'complete' });
    return {
      read: async () => {
        const r = await s.send('script.evaluate', {
          expression: EXPR,
          target: { context },
          awaitPromise: false,
        });
        return r.result?.value ?? 'null';
      },
      close: () => s.close(),
    };
  }
  const { targetId } = await c.send('Target.createTarget', { url: pageUrl });
  const { sessionId } = await c.send('Target.attachToTarget', { targetId, flatten: true });
  return {
    read: async () => {
      const r = await c.send('Runtime.evaluate', { expression: EXPR, returnByValue: true }, { sessionId });
      return r.result?.value ?? 'null';
    },
    close: () => c.close(),
  };
}

async function checkBrowser(path, pageUrl) {
  const profile = mkdtempSync(join(tmpdir(), 'firstfolk-determinism-'));
  const { child, url } = launch(path, profile);
  try {
    const page = await openPage(path, await url, pageUrl);
    const deadline = Date.now() + 180_000;
    let report = null;
    while (!report && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 500));
      report = JSON.parse(await page.read());
    }
    page.close();
    if (!report) throw new Error('page gave no result in 3 minutes');
    if (report.error) throw new Error(`page failed: ${report.error}`);
    return report;
  } finally {
    child.kill();
    await new Promise((r) => (child.exitCode !== null ? r() : child.once('exit', r)));
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      // The browser may still hold a file on Windows; it is only a temp folder.
    }
  }
}

const browsers = candidates();
if (browsers.length === 0) {
  console.log('No Firefox, Chrome, Edge or Chromium found: pass --browser <path>.');
  process.exit(1);
}

const server = await createServer({ root: here, logLevel: 'error', server: { port: 0, strictPort: false } });
await server.listen();
const address = server.httpServer.address();
const pageUrl = `http://localhost:${address.port}/determinism.html`;
try {
  for (const path of browsers) {
    let report;
    try {
      report = await checkBrowser(path, pageUrl);
    } catch (error) {
      failed = true;
      console.log(`${path}:\n  ERROR ${error.message}`);
      continue;
    }
    console.log(`${report.engine}:`);
    for (const [i, n] of node.entries()) {
      for (const [where, r] of [
        ['main  ', report.main[i]],
        ['worker', report.worker[i]],
      ]) {
        const same = fmt(r.actual) === fmt(n.actual);
        if (!same) failed = true;
        console.log(`  ${same ? 'ok  ' : 'DIFF'} ${where} ${fmt(r.actual)}  ${n.name}`);
      }
    }
  }
} finally {
  // Never leave a dev server running.
  await server.close();
}
console.log(failed ? 'FAIL: an engine differs.' : 'PASS: every engine gives the same worlds and play.');
process.exit(failed ? 1 : 0);
