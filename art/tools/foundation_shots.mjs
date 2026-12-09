// In-game review of the terrace foundations (foundation-cap/-course/-steps) through the game's own
// renderer: the woodcutter, a depot and the HQ on slopes from the debug gallery's terrain presets,
// at a few turns. Needs `npm run dev` on :5173. Usage: node art/tools/foundation_shots.mjs
// Writes art/reference/extra/foundation-ingame.png.
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs')); }
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1 });
await p.goto('http://localhost:5173/debug.html');
await p.evaluate(() => window.gallery.ready());
await p.evaluate(() => { window.gallery.setHour(11); window.gallery.labels(false); window.gallery.pause(true); });
const flat = { centre: 0, slope: 0, ring: [null, null, null, null, null, null], flatten: false };
// Direction 3 rises to the north, so the ground falls to the south: the way an unturned door faces.
const cases = [
  ['steep slope, door downhill', { ...flat, direction: 3, slope: 3 }, 0],
  ['very steep, door downhill', { ...flat, direction: 3, slope: 6 }, 0],
  ['very steep, turned 60°', { ...flat, direction: 3, slope: 6 }, 1],
  ['very steep, turned 120°', { ...flat, direction: 3, slope: 6 }, 2],
  ['very steep, door uphill', { ...flat, direction: 3, slope: 6 }, 3],
  ['ridge', { ...flat, direction: 0, centre: 3, ring: [3, -3, -3, 3, -3, -3] }, 0],
];
const items = [['woodcutter', 'v:woodcutter:0', 26], ['depot', 'd:0', 22], ['HQ', 'hq', 16]];
const shots = {};
for (const [, id, zoom] of items) {
  for (const [label, edit, rot] of cases) {
    await p.evaluate(({ id, edit, rot, zoom }) => {
      const g = window.gallery;
      g.setRotation(rot);
      g.setTerrain(id, null);
      g.setTerrain(id, edit);
      g.focus(id, zoom);
    }, { id, edit, rot, zoom });
    await p.evaluate(() => window.gallery.ready());
    await p.waitForTimeout(700);
    shots[`${id}|${label}`] = (await p.screenshot({ clip: { x: 250, y: 120, width: 500, height: 520 } })).toString('base64');
  }
  await p.evaluate((id) => window.gallery.setTerrain(id, null), id);
}
const png = await p.evaluate(async ({ items, cases, shots }) => {
  const W = 500, H = 520, L = 120, T = 28, S = 0.5;
  const c = document.createElement('canvas');
  c.width = L + cases.length * W * S; c.height = T + items.length * H * S;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#000'; g.font = '13px sans-serif';
  cases.forEach(([label], k) => g.fillText(label, L + k * W * S + 6, 18));
  for (const [r, [name, id]] of items.entries()) {
    g.fillText(name, 8, T + r * H * S + H * S / 2);
    for (const [k, [label]] of cases.entries()) {
      const img = new Image(); img.src = 'data:image/png;base64,' + shots[`${id}|${label}`];
      await img.decode();
      g.drawImage(img, L + k * W * S, T + r * H * S, W * S, H * S);
    }
  }
  return c.toDataURL('image/png').split(',')[1];
}, { items, cases, shots });
fs.mkdirSync('art/reference/extra', { recursive: true });
fs.writeFileSync('art/reference/extra/foundation-ingame.png', Buffer.from(png, 'base64'));
console.log('wrote art/reference/extra/foundation-ingame.png');
await b.close();
