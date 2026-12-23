// In-game soldier and guard sheet, through the game's own renderer. Needs `npm run dev` on :5173.
// Usage: node art/tools/soldier_shots.mjs
// Writes art/reference/extra/soldier-sheet.png: soldier (standing guard, marching, idle), guard, porter and
// woodcutter from the front, side and back, by day and by night. The graphics gallery has no turned figures
// and no march column, so this page load gets extra gallery entries patched in; the game code is untouched.
import process from 'node:process';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  ({ chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs'));
}
const FIGURES = [
  ['soldier', 'stand-guard'],
  ['soldier', 'march'],
  ['soldier', 'idle'],
  ['guard', 'stand-guard'],
  ['guard', 'walk'],
  ['porter', 'idle'],
  ['woodcutter', 'idle'],
];
const VIEWS = [
  ['front', 0],
  ['side', Math.PI / 2],
  ['back', Math.PI],
];
const extra = [...new Set(FIGURES.map((f) => f[1]))].flatMap((clip) =>
  VIEWS.map(([v, yaw]) => ({ label: `${clip}-${v}`, clip, yaw })),
);
const b = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const p = await b.newPage({ viewport: { width: 130, height: 500 }, deviceScaleFactor: 2 });
p.on('console', (m) => {
  if (m.type() === 'error') console.log('ERR', m.text());
});
await p.route('**/galleryLayout.ts*', async (route) => {
  const res = await route.fetch();
  let src = await res.text();
  for (const [from, to] of [
    ['clips(job).forEach(', `[...clips(job), ...${JSON.stringify(extra)}].forEach(`],
    ['yaw: c.pace ?', 'yaw: c.yaw ?? c.pace ?'],
    ['yaw: c.yaw ?? c.pace ? Math.PI / 2 : 0', 'yaw: c.yaw ?? (c.pace ? Math.PI / 2 : 0)'],
  ]) {
    if (!src.includes(from)) {
      console.log(`galleryLayout.ts changed: "${from}" not found`);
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
  shots = [];
for (const hour of [12, 22]) {
  await p.evaluate((h) => {
    window.gallery.setHour(h);
    window.gallery.labels(false);
    window.gallery.setClock(600);
  }, hour);
  for (const [view] of VIEWS)
    for (const [job, clip] of FIGURES) {
      await p.evaluate((id) => window.gallery.focus(id, 40), `s:${job}:${clip}-${view}`);
      await p.waitForTimeout(400);
      shots.push(
        (await p.screenshot({ clip: { x: 5, y: 175, width: 120, height: 120 } })).toString('base64'),
      );
    }
}
const png = await p.evaluate(
  async ({ shots, figures, views, C }) => {
    const c = document.createElement('canvas'),
      n = figures.length;
    c.width = 90 + n * C;
    c.height = 26 + (shots.length / n) * C;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    g.font = '16px sans-serif';
    figures.forEach((f, k) => g.fillText(f.join(' · '), 90 + k * C + 6, 18));
    for (const [i, s] of shots.entries()) {
      const r = Math.floor(i / n),
        im = new Image();
      im.src = 'data:image/png;base64,' + s;
      await im.decode();
      if (i % n === 0) g.fillText(`${views[r % 3]} ${r < 3 ? 'day' : 'night'}`, 4, 26 + r * C + C / 2);
      g.drawImage(im, 90 + (i % n) * C, 26 + r * C, C, C);
    }
    return c.toDataURL('image/png').split(',')[1];
  },
  { shots, figures: FIGURES, views: VIEWS.map((v) => v[0]), C },
);
fs.writeFileSync('art/reference/extra/soldier-sheet.png', Buffer.from(png, 'base64'));
await b.close();
console.log('art/reference/extra/soldier-sheet.png');
