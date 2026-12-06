import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Forge Custom UI needs relative asset paths and everything bundled (no CDN).
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { alias: { '@app': path.resolve(__dirname, '../../src') } },
  server: { fs: { allow: [path.resolve(__dirname, '../..')] } },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000, sourcemap: false },
});
