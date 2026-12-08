// @ts-check
/**
 * Dev-server endpoints that read and write mod data on disk.
 * The tool only runs in development, so this is the whole backend.
 *
 *   GET /api/mods                     every mod: { manifest, production } (production is raw JSON or null)
 *   PUT /api/mods/<id>/production     replace that mod's production.json (formatted with the repo's Prettier config)
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';

const MODS_DIR = new URL('../../../mods/', import.meta.url);
const PRODUCTION_FILE = 'production.json';

/** @param {URL} url */
async function readJson(url) {
  try {
    return JSON.parse(await readFile(url, 'utf8'));
  } catch (e) {
    if (/** @type {{code?: string}} */ (e).code === 'ENOENT') return null;
    throw e;
  }
}

async function listMods() {
  const entries = await readdir(MODS_DIR, { withFileTypes: true });
  const mods = [];
  for (const entry of entries.filter((e) => e.isDirectory()).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const dir = new URL(`${entry.name}/`, MODS_DIR);
    const manifest = await readJson(new URL('mod.json', dir));
    if (!manifest) continue;
    mods.push({ dir, manifest, production: await readJson(new URL(PRODUCTION_FILE, dir)) });
  }
  return mods;
}

/** @param {import('node:http').IncomingMessage} req */
async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}

/** @returns {import('vite').Plugin} */
export function modFiles() {
  return {
    name: 'mod-files',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? '';
        if (!url.startsWith('/api/mods')) return next();
        /** @param {number} status @param {unknown} body */
        const send = (status, body) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        try {
          if (req.method === 'GET' && url === '/api/mods') {
            const mods = await listMods();
            return send(
              200,
              mods.map(({ manifest, production }) => ({ manifest, production })),
            );
          }
          const match = /^\/api\/mods\/([\w-]+)\/production$/.exec(url);
          if (req.method === 'PUT' && match) {
            const mod = (await listMods()).find((m) => m.manifest.id === match[1]);
            if (!mod) return send(404, { error: `No mod "${match[1]}"` });
            const data = JSON.parse(await readBody(req));
            const file = new URL(PRODUCTION_FILE, mod.dir);
            const options = (await prettier.resolveConfig(fileURLToPath(file))) ?? {};
            const text = await prettier.format(JSON.stringify(data), { ...options, parser: 'json' });
            await writeFile(file, text, 'utf8');
            return send(200, { ok: true });
          }
          return send(404, { error: 'Unknown endpoint' });
        } catch (e) {
          return send(500, { error: e instanceof Error ? e.message : String(e) });
        }
      });
    },
  };
}
