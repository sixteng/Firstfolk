import { defineConfig } from 'vite';

export default defineConfig({
  worker: { format: 'es' },
  // three.js (WebGPU build) is most of the bundle; that is expected.
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  server: { port: 5173 },
});
