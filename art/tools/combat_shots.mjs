// In-game combat sheet, through the game's own renderer. Needs `npm run dev` on :5173.
// Usage: node art/tools/combat_shots.mjs
// Writes art/reference/extra/combat-sheet.png (and copies it to the shared review folder): soldier and raider
// attacking, hit and falling from the side and the front, the two fighting each other, and the raider idle,
// walking and carrying loot; by day and by night. The gallery's own figures are swapped for the ones in each
// shot, and this page load gets two small patches (a figure's exact clip phase and place, and the `back` prop,
// which the renderer doesn't draw yet); the game code is untouched.
import process from 'node:process';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  ({ chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs'));
}
const OUT = 'art/reference/extra/combat-sheet.png';
const SHARED = '/mnt/project-files/art/review/';
const EAST = Math.PI / 2;
const MOVES = [
  ['attack', 0.2],
  ['attack', 0.45],
  ['attack', 0.65],
  ['hit', 0.3],
  ['fall', 0.25],
  ['fall', 0.55],
  ['fall', 0.95], // the last of its 20 frames
];
const label = ([clip, t]) => `${clip} ${t}`;
const solo = (job, yaw, look) => MOVES.map((m) => [label(m), [{ job, clip: m[0], phase: m[1], yaw, look }]]);
/** A soldier on the left against a raider on the right, each at [clip, phase]. */
const duel = (a, b) => [
  `${label(a)} / ${label(b)}`,
  [
    { job: 'soldier', clip: a[0], phase: a[1], yaw: EAST, dx: -0.5, look: 0 },
    { job: 'raider', clip: b[0], phase: b[1], yaw: -EAST, dx: 0.5, look: 9 },
  ],
];
const raider = (clip, phase, yaw, look, good) => [
  `${clip}${good ? ` (${good})` : ''}`,
  [{ job: 'raider', clip, phase, yaw, look, ...(good ? { good } : {}) }],
];
// look: the body is look % 6, the hat, tool and back variant (look >> 3) % 2
const ROWS = [
  ['soldier, side', solo('soldier', EAST, 0)],
  ['raider, side', solo('raider', EAST, 2)],
  ['soldier, front', solo('soldier', 0, 10)],
  ['raider, front', solo('raider', 0, 9)],
  [
    'soldier / raider',
    [
      duel(['attack', 0.2], ['attack', 0.45]),
      duel(['hit', 0.3], ['attack', 0.65]),
      duel(['attack', 0.45], ['attack', 0.05]),
      duel(['attack', 0.65], ['hit', 0.3]),
      duel(['attack', 0.75], ['fall', 0.25]),
      duel(['attack', 0.95], ['fall', 0.55]),
      duel(['stand-guard', 0], ['fall', 0.95]),
    ],
  ],
  [
    'raider, other',
    [
      raider('idle', 0, 0, 2),
      raider('idle', 0, Math.PI, 9),
      raider('walk', 0.1, EAST, 2),
      raider('walk', 0.6, 0, 9),
      raider('walk-carry', 0.1, EAST, 9, 'bread'),
      raider('walk-carry', 0.6, 0, 2, 'wheat'),
      raider('walk-carry', 0.1, Math.PI, 2, 'tools'),
    ],
  ],
];
const PATCHES = [
  [
    '**/three/entities.ts*',
    [
      [/let phase = now/, 'let phase = fig.phase !== undefined ? fig.phase : now'],
      [/let x = p\.x;(\s+let z = p\.y;\s+let yaw = fig\.yaw)/, 'let x = p.x + (fig.dx ?? 0);$1'],
      [/look: tileHash\(fig\.col, fig\.row\) >>> 4/, 'look: fig.look ?? (tileHash(fig.col, fig.row) >>> 4), back: job.back'],
    ],
  ],
  ['**/three/settlers.ts*', [[/\[\s*p\.tool,\s*["']tool["']\s*\]/, '[p.tool, "tool"], [p.back, "back"]']]],
];
const b = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const p = await b.newPage({ viewport: { width: 130, height: 500 }, deviceScaleFactor: 2 });
p.on('console', (m) => {
  if (m.type() === 'error') console.log('ERR', m.text());
});
for (const [url, edits] of PATCHES)
  await p.route(url, async (route) => {
    const res = await route.fetch();
    let src = await res.text();
    for (const [from, to] of edits) {
      if (!from.test(src)) {
        console.log(`${url} changed: ${from} not found`);
        process.exit(1);
      }
      src = src.replace(from, to);
    }
    await route.fulfill({ response: res, body: src });
  });
await p.goto('http://localhost:5173/debug.html');
await p.evaluate(() => window.gallery.ready());
await p.addStyleTag({ content: '.panel { display: none !important }' }); // a narrow window renders fast; keep the panels out
const C = 240,
  L = 130;
const shots = [];
for (const hour of [12, 22]) {
  await p.evaluate((h) => {
    window.gallery.setHour(h);
    window.gallery.labels(false);
    window.gallery.setClock(600);
  }, hour);
  for (const [, cells] of ROWS)
    for (const [, figures] of cells) {
      await p.evaluate((figures) => {
        const api = window.gallery,
          id = 's:porter:work', // a tile with no bush or flowers
          it = api.gallery.item(id);
        api.gallery.frame.figures = figures.map((f) => ({ ...f, col: it.col, row: it.row }));
        api.focus(id, 40);
      }, figures);
      await p.waitForTimeout(400);
      shots.push(
        (await p.screenshot({ clip: { x: 5, y: 175, width: 120, height: 120 } })).toString('base64'),
      );
    }
}
const png = await p.evaluate(
  async ({ shots, rows, C, L }) => {
    const n = rows[0].cells.length,
      R = C + 22,
      c = document.createElement('canvas');
    c.width = L + n * C;
    c.height = (shots.length / n) * R;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    g.font = '14px sans-serif';
    for (const [i, s] of shots.entries()) {
      const r = Math.floor(i / n),
        k = i % n,
        row = rows[r % rows.length],
        im = new Image();
      im.src = 'data:image/png;base64,' + s;
      await im.decode();
      if (k === 0) {
        g.fillText(row.name, 4, r * R + R / 2);
        g.fillText(r < rows.length ? 'day' : 'night', 4, r * R + R / 2 + 18);
      }
      g.fillText(row.cells[k], L + k * C + 6, r * R + 16);
      g.drawImage(im, L + k * C, r * R + 22, C, C);
    }
    return c.toDataURL('image/png').split(',')[1];
  },
  { shots, rows: ROWS.map(([name, cells]) => ({ name, cells: cells.map((c) => c[0]) })), C, L },
);
fs.writeFileSync(OUT, Buffer.from(png, 'base64'));
if (fs.existsSync(SHARED)) fs.copyFileSync(OUT, SHARED + 'combat-sheet.png');
await b.close();
console.log(OUT);
