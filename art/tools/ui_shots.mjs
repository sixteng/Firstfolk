// Render the UI style guide (art/ui/styleguide.html) to reference images in art/reference/ui/.
// usage: node art/tools/ui_shots.mjs   (needs playwright; uses the installed Chrome)
import process from 'node:process';
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// playwright: from the repo, or a global install (PLAYWRIGHT=/path/to/node_modules/playwright)
const { chromium } = await import('playwright').catch(
  () =>
    import(
      pathToFileURL(join(process.env.PLAYWRIGHT ?? '/opt/node-tools/node_modules/playwright', 'index.mjs'))
        .href
    ),
);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const out = join(root, 'art/reference/ui');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(join(root, 'art/ui/styleguide.html')).href);
await page.waitForLoadState('networkidle');
for (const id of ['ingame', 'menu', 'components']) {
  const file = join(out, `ui-${id}.png`);
  await page.locator(`#${id}`).screenshot({ path: file });
  const shared = '/mnt/project-files/art/review';
  if (existsSync(shared)) copyFileSync(file, join(shared, `ui-${id}.png`));
  console.log('wrote', file);
}
await browser.close();
