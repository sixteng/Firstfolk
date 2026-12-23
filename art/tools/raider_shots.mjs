// In-game review of the raiders' camp (batch 10b, worker C) through the game's own renderer: the camp lit
// (raiders home, with a stolen heap on its out sockets), unlit (raiders out) and burnt, beside a forest
// edge, by day and by night. Needs `npm run dev` on :5173. Usage: node art/tools/raider_shots.mjs
// Writes art/reference/extra/raider-camp-ingame.png (and copies it to the shared review folder).
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs')); }
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1 });
await p.goto('http://localhost:5173/debug.html');
await p.evaluate(() => window.gallery.ready());
const WORKING = 7, IDLE = 6;    // STATES in galleryLayout.ts
const rows = [
  ['Camp, raiders home', `b:raider-camp:${WORKING}`, true],
  ['Camp, raiders out', `b:raider-camp:${IDLE}`, false],
  ['Burnt camp', `b:raider-camp-burnt:${WORKING}`, false],
];
const flat = { centre: 0, slope: 0, ring: [null, null, null, null, null, null], flatten: false };
const cases = [
  ['close, day', null, 24, 11],
  ['close, night', null, 24, 22],
  ['play zoom, day', null, 2.2, 11],
  ['play zoom, night', null, 2.2, 22],
  ['slope 3 (steepest site)', { ...flat, direction: 3, slope: 3 }, 24, 11],
];
await p.evaluate((rows) => {
  const api = window.gallery;
  api.labels(false);
  api.pause(false);
  for (const b of api.gallery.frame.buildings) if (b.type.startsWith('raider-camp')) b.workers = 0;   // as the game sends it
  const it = api.gallery.item(rows[0][1]), goods = api.gallery.frame.goods, loot = [];
  for (const [good, n] of [['bread', 6], ['tools', 4], ['planks', 6], ['wheat', 5], ['cloth', 4], ['beer', 3]])
    loot.push(it.col, it.row, goods.indexOf(good), n);
  api.gallery.frame.piles = Int32Array.from([...(api.gallery.frame.piles ?? []), ...loot]);
}, rows);
const shots = {};
for (const [, id] of rows) {
  // Woods behind and to the left of this camp only (the gallery's rows are close together).
  const woods = (on) => p.evaluate(({ id, on }) => {
    const api = window.gallery, g = api.gallery, it = g.item(id);
    for (let dr = -4; dr <= 1; dr++)
      for (let dc = -4; dc <= 4; dc++) {
        if (dr > -2 && dc > -3) continue;
        const i = (it.row + dr) * g.cols + it.col + dc;
        if (g.footprint[i] === 0) g.trees[i] = on && (dc * 3 + dr * 5 + 99) % 4 ? 4 - ((dc + dr + 99) % 2) : 0;
      }
    api.setTerrain(id, { centre: 1 });     // a changed edit reloads the ground, with the woods in it
    api.setTerrain(id, null);
  }, { id, on });
  await woods(true);
  for (const [label, edit, zoom, hour] of cases) {
    await p.evaluate(({ id, edit, zoom, hour }) => {
      const g = window.gallery;
      g.setHour(hour);
      g.setTerrain(id, edit);
      g.focus(id, zoom);
    }, { id, edit, zoom, hour });
    await p.evaluate(() => window.gallery.ready());
    await p.waitForTimeout(1800);            // let the smoke rise
    shots[`${id}|${label}`] = (await p.screenshot({ clip: { x: 230, y: 110, width: 540, height: 480 } })).toString('base64');
  }
  await woods(false);
}
const png = await p.evaluate(async ({ rows, cases, shots }) => {
  const W = 540, H = 480, L = 130, T = 28, S = 0.7;
  const c = document.createElement('canvas');
  c.width = L + cases.length * W * S; c.height = T + rows.length * H * S;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#000'; g.font = '13px sans-serif';
  cases.forEach(([label], k) => g.fillText(label, L + k * W * S + 6, 18));
  for (const [r, [name, id]] of rows.entries()) {
    g.fillText(name, 8, T + r * H * S + H * S / 2);
    for (const [k, [label]] of cases.entries()) {
      const img = new Image(); img.src = 'data:image/png;base64,' + shots[`${id}|${label}`];
      await img.decode();
      g.drawImage(img, L + k * W * S, T + r * H * S, W * S, H * S);
    }
  }
  return c.toDataURL('image/png').split(',')[1];
}, { rows, cases, shots });
const out = 'art/reference/extra/raider-camp-ingame.png';
fs.writeFileSync(out, Buffer.from(png, 'base64'));
if (fs.existsSync('/mnt/project-files/art/review/')) fs.copyFileSync(out, '/mnt/project-files/art/review/raider-camp-ingame.png');
console.log('wrote', out);
await b.close();
