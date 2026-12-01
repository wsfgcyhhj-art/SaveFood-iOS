import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const staticAssetsDir = path.join(rootDir, 'assets');

function copyStaticAssetsPlugin(): Plugin {
  return {
    name: 'savefood-static-assets',
    closeBundle() {
      const target = path.join(rootDir, 'dist', 'assets');
      if (!fs.existsSync(staticAssetsDir)) return;
      fs.mkdirSync(target, { recursive: true });
      fs.cpSync(staticAssetsDir, target, { recursive: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), copyStaticAssetsPlugin()],
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8000',
      '/media': 'http://localhost:8000',
      '/static': 'http://localhost:8000',
      '/admin': 'http://localhost:8000',
    },
  },
});
