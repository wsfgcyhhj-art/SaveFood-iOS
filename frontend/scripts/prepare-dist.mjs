import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

for (const file of ['index.html', 'styles.css', 'offline.html', 'sw.js']) {
  const src = path.join(root, file);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dist, file));
}

fs.cpSync(path.join(root, 'assets'), path.join(dist, 'assets'), { recursive: true });
fs.cpSync(path.join(root, 'build'), path.join(dist, 'build'), { recursive: true });

const pubDir = path.join(root, 'public');
for (const entry of fs.readdirSync(pubDir, { withFileTypes: true })) {
  if (entry.name === 'downloads') continue;
  fs.cpSync(path.join(pubDir, entry.name), path.join(dist, entry.name), { recursive: true });
}

console.log('Prepared Capacitor webDir at', dist);
