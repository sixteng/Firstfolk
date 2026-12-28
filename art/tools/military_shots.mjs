// In-game review of the watchtower and the barracks (batch 10, worker H) through the game's own renderer:
// flat and on the steep preset, by day and by night, manned (working) and empty (idle), and turned.
// Needs `npm run dev` on :5173. Usage: node art/tools/military_shots.mjs [id ...]
// Other buildings work too (e.g. armourer): there 'manned' means working and 'empty' idle.
// Writes art/reference/extra/<id>-ingame.png.
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import process from 'node:process';
let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs')); }
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['watchtower', 'barracks'];
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 800, height: 1060 }, deviceScaleFactor: 1 });
await p.goto('http://localhost:5173/debug.html');
await p.evaluate(() => window.gallery.ready());
await p.evaluate(() => { window.gallery.labels(false); window.gallery.pause(true); });
// only the scene: hide the gallery's toolbar
await p.evaluate(() => { for (const e of document.body.querySelectorAll('*')) if (e.tagName !== 'CANVAS' && !e.querySelector('canvas')) e.style.visibility = 'hidden'; });
const steep = { centre: 0, ring: [null, null, null, null, null, null], flatten: false, direction: 3, slope: 6 };
const MANNED = 7, EMPTY = 6;   // indexes into STATES in galleryLayout.ts
const cases = [
  ['flat, day, manned', MANNED, null, 0, 11],
  ['flat, day, empty', EMPTY, null, 0, 11],
  ['flat, night, manned', MANNED, null, 0, 22],
  ['flat, night, empty', EMPTY, null, 0, 22],
  ['turned 120°', MANNED, null, 2, 11],
  ['turned 180°', MANNED, null, 3, 11],
  ['steep, door downhill', MANNED, steep, 0, 11],
  ['steep, night, turned 240°', MANNED, steep, 4, 22],
];
const W = 440, H = 690;
fs.mkdirSync('art/reference/extra', { recursive: true });
for (const type of ids) {
  const shots = [];
  const workshop = !['watchtower', 'barracks', 'guard-tower'].includes(type);
  for (const [label, state, edit, rot, hour] of cases) {
    const id = `b:${type}:${state}`;
    await p.evaluate(({ id, edit, rot, hour }) => {
      const g = window.gallery;
      g.setHour(hour);
      g.setRotation(rot);
      g.setTerrain(id, null);
      if (edit) g.setTerrain(id, edit);
      g.focus(id, 27);
    }, { id, edit, rot, hour });
    await p.evaluate(() => window.gallery.ready());
    await p.waitForTimeout(700);
    shots.push([workshop ? label.replace('manned', 'working').replace('empty', 'idle') : label, (await p.screenshot({ clip: { x: 180, y: 20, width: W, height: H } })).toString('base64')]);
    await p.evaluate((id) => window.gallery.setTerrain(id, null), id);
  }
  const png = await p.evaluate(async ({ shots, W, H }) => {
    const S = 0.7, T = 26;
    const c = document.createElement('canvas');
    c.width = shots.length * W * S; c.height = T + H * S;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000'; g.font = '14px sans-serif';
    for (const [k, [label, data]] of shots.entries()) {
      const img = new Image(); img.src = 'data:image/png;base64,' + data;
      await img.decode();
      g.fillText(label, k * W * S + 6, 18);
      g.drawImage(img, k * W * S, T, W * S, H * S);
    }
    return c.toDataURL('image/png').split(',')[1];
  }, { shots, W, H });
  fs.writeFileSync(`art/reference/extra/${type}-ingame.png`, Buffer.from(png, 'base64'));
  console.log(`wrote art/reference/extra/${type}-ingame.png`);
}
await b.close();
