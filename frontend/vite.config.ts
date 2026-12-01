import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, '');
  const apiTarget = env.VITE_API_TARGET || 'https://82.27.77.11.sslip.io';
  const proxyEntry = {
    target: apiTarget,
    changeOrigin: true,
    secure: true,
  };

  return {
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
        '/api': proxyEntry,
        '/media': proxyEntry,
        '/static': proxyEntry,
        '/admin': proxyEntry,
        '/swagger': proxyEntry,
        '/redoc': proxyEntry,
      },
    },
  };
});
