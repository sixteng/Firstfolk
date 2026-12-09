// In-game settler review: every job x clip from the graphics gallery, through the game's own renderer.
// Needs `npm run dev` on :5173. Usage: node art/tools/settler_shots.mjs [jobFilter]
// Writes art/reference/extra/settlers-ingame-<n>.png (12 jobs per sheet; columns idle, walk, walk-carry, work, work-hammer, work-prospect).
import process from 'node:process';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs')); }
const filter = process.argv[2] ?? '';
const out = 'art/reference/extra';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 2 });
await p.goto('http://localhost:5173/debug.html');
await p.evaluate(() => window.gallery.ready());
await p.evaluate(() => { window.gallery.setHour(12); window.gallery.labels(false); window.gallery.pause(true); });
const ids = await p.evaluate((f) => window.gallery.gallery.items.filter((i) => i.id.startsWith('s:') && i.id.includes(f)).map((i) => i.id), filter);
const shots = {};
for (const id of ids) {
  await p.evaluate((id) => window.gallery.focus(id, 40), id);
  // Pacing figures (walk, walk-carry) stand on their own tile at clock 0; the others keep the clock
  // where it is, so the sheet shows a moment mid-clip.
  await p.evaluate((walk) => window.gallery.setClock(walk ? 120 : 600), id.includes(':walk'));
  await p.waitForTimeout(500);
  shots[id] = (await p.screenshot({ clip: { x: 440, y: 250, width: 120, height: 120 } })).toString('base64');
}
// Compose sheets in the page itself (no image library needed).
const jobs = [...new Set(ids.map((i) => i.split(':')[1]))];
const clips = [...new Set(ids.map((i) => i.split(':')[2]))];
for (let s = 0; s * 12 < jobs.length; s++) {
  const js = jobs.slice(s * 12, s * 12 + 12);
  const png = await p.evaluate(async ({ js, clips, shots }) => {
    const C = 240, L = 130, c = document.createElement('canvas');
    c.width = L + clips.length * C; c.height = 24 + js.length * C;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000'; g.font = '16px sans-serif';
    clips.forEach((cl, k) => g.fillText(cl, L + k * C + 8, 18));
    for (const [r, j] of js.entries()) {
      g.fillText(j, 6, 24 + r * C + C / 2);
      for (const [k, cl] of clips.entries()) {
        const d = shots[`s:${j}:${cl}`]; if (!d) continue;
        const im = new Image(); im.src = 'data:image/png;base64,' + d; await im.decode();
        g.drawImage(im, L + k * C, 24 + r * C, C, C);
      }
    }
    return c.toDataURL('image/png').split(',')[1];
  }, { js, clips, shots });
  fs.writeFileSync(`${out}/settlers-ingame-${s + 1}.png`, Buffer.from(png, 'base64'));
  console.log(`${out}/settlers-ingame-${s + 1}.png`);
}
await b.close();
