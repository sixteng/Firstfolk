// In-game review of the guard tower (batch 10, worker G) through the game's own renderer: manned (working: the
// lanterns light) and empty (idle), on flat ground and on the steep preset, by day and by night, with the
// woodcutter's hut for scale. Needs `npm run dev` on :5173. Usage: node art/tools/guard_tower_shots.mjs
// Writes art/reference/extra/guard-tower-ingame.png.
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs')); }
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1 });
await p.goto('http://localhost:5173/debug.html');
await p.evaluate(() => window.gallery.ready());
await p.evaluate(() => { window.gallery.labels(false); window.gallery.pause(true); });
await p.addStyleTag({ content: 'body > *:not(:has(canvas)):not(canvas) { visibility: hidden }' }); // no toolbar in the pictures
const flat = { centre: 0, slope: 0, ring: [null, null, null, null, null, null], flatten: false };
const cases = [
  ['flat, day', null, 0, 11],
  ['flat, night', null, 0, 22],
  ['flat, turned 120°', null, 2, 11],
  ['steep, door downhill', { ...flat, direction: 3, slope: 6 }, 0, 11],
  ['steep, night', { ...flat, direction: 3, slope: 6 }, 0, 22],
  ['steep, turned 240°', { ...flat, direction: 3, slope: 6 }, 4, 11],
];
const items = [['Manned', 'b:guard-tower:7', 34], ['Empty', 'b:guard-tower:6', 34], ['Woodcutter', 'v:woodcutter:0', 34]];
const shots = {};
for (const [, id, zoom] of items) {
  for (const [label, edit, rot, hour] of cases) {
    await p.evaluate(({ id, edit, rot, zoom, hour }) => {
      const g = window.gallery;
      g.setHour(hour);
      g.setRotation(rot);
      g.setTerrain(id, null);
      if (edit) g.setTerrain(id, edit);
      g.focus(id, zoom);
    }, { id, edit, rot, zoom, hour });
    await p.evaluate(() => window.gallery.ready());
    await p.waitForTimeout(900);
    shots[`${id}|${label}`] = (await p.screenshot({ clip: { x: 290, y: 60, width: 420, height: 620 } })).toString('base64');
  }
  await p.evaluate((id) => window.gallery.setTerrain(id, null), id);
}
const png = await p.evaluate(async ({ items, cases, shots }) => {
  const W = 420, H = 620, L = 130, T = 28, S = 0.5;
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
fs.writeFileSync('art/reference/extra/guard-tower-ingame.png', Buffer.from(png, 'base64'));
console.log('wrote art/reference/extra/guard-tower-ingame.png');
await b.close();
