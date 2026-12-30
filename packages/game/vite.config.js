import { gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';

/**
 * Gzips the built model files: about 324 MB becomes 71 MB, and Cloudflare doesn't compress these types itself.
 *
 * The names stay the same; the renderer's fetchModel sees the gzip header and unpacks.
 *
 * @returns {import('vite').Plugin}
 */
function gzipModels() {
  return {
    name: 'gzip-models',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle))
        if (file.type === 'asset' && /\.(glb|bin)$/.test(file.fileName))
          file.source = gzipSync(file.source, { level: 9 });
    },
  };
}

export default defineConfig({
  plugins: [gzipModels()],
  worker: { format: 'es' },
  // three.js (WebGPU build) is most of the bundle; that is expected.
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  server: { port: 5173 },
});
