import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const capDist = path.join(root, 'cap-dist');

if (!fs.existsSync(dist)) {
  throw new Error('dist directory does not exist. Run npm run build first.');
}

fs.rmSync(capDist, { recursive: true, force: true });
fs.mkdirSync(capDist, { recursive: true });

for (const entry of fs.readdirSync(dist, { withFileTypes: true })) {
  if (entry.name === 'downloads') continue;
  fs.cpSync(path.join(dist, entry.name), path.join(capDist, entry.name), { recursive: true });
}

console.log('Prepared Capacitor webDir at', capDist);
