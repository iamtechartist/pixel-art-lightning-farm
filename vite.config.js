import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// files in public/ keep their names, so the model is fetched with a hash of its contents: a new model is a new address
const farm = createHash('sha1').update(readFileSync(new URL('./public/farm.glb', import.meta.url))).digest('hex').slice(0, 8);

export default defineConfig({
  base: './',
  define: { __FARM_V__: JSON.stringify(farm) },
  build: { target: 'esnext', chunkSizeWarningLimit: 2000 },
});
