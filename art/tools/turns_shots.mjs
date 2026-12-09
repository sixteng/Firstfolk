// In-game turned sheets through the game's own renderer (/debug.html "turned N°"). Needs `npm run dev` on :5173.
import process from 'node:process';
// Usage: node art/tools/turns_shots.mjs art/reference/extra <name> <zoom> <gallery ids...>, e.g. mill 5 v:mill:0 v:mill:1
// Writes <outDir>/<name>-turns-ingame.png: one row per id, columns turned 0..300°.
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs')); }
const [out, name, zoom, ...ids] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1 });
p.on('console', (m) => { if (m.type() === 'error') console.log('ERR', m.text()); });
await p.goto('http://localhost:5173/debug.html');
await p.evaluate(() => window.gallery.ready());
await p.evaluate(() => { window.gallery.setHour(12); window.gallery.labels(false); });
const shots = {};
for (let r = 0; r < 6; r++) {
  await p.evaluate((r) => window.gallery.setRotation(r), r);
  await p.evaluate(() => window.gallery.ready());
  for (const id of ids) {
    await p.evaluate(({ id, z }) => window.gallery.focus(id, z), { id, z: Number(zoom) });
    await p.waitForTimeout(700);
    shots[`${id}|${r}`] = (await p.screenshot({ clip: { x: 340, y: 160, width: 320, height: 320 } })).toString('base64');
  }
}
const png = await p.evaluate(async ({ ids, shots }) => {
  const C = 320, L = 0, T = 26, c = document.createElement('canvas');
  c.width = 6 * C; c.height = T + ids.length * C;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#000'; g.font = '18px sans-serif';
  for (let r = 0; r < 6; r++) g.fillText(`turned ${r * 60}°`, r * C + 8, 19);
  for (const [k, id] of ids.entries()) for (let r = 0; r < 6; r++) {
    const im = new Image(); im.src = 'data:image/png;base64,' + shots[`${id}|${r}`]; await im.decode();
    g.drawImage(im, L + r * C, T + k * C, C, C);
    g.fillText(id, r * C + 6, T + k * C + C - 8);
  }
  return c.toDataURL('image/png').split(',')[1];
}, { ids, shots });
fs.writeFileSync(`${out}/${name}-turns-ingame.png`, Buffer.from(png, 'base64'));
await b.close();
console.log('wrote', `${out}/${name}-turns-ingame.png`);
