// Plain JS so the Node-only file plugin needs no @types/node in the shared tsconfig.
import { defineConfig } from 'vite';
import { modFiles } from './server/modFiles.js';

export default defineConfig({
  plugins: [modFiles()],
  server: { port: 5174 },
});
