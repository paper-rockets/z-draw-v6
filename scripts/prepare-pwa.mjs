import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const assets = [];
for (const directory of ['assets', 'fonts', 'draco']) {
  const directoryPath = path.join(dist, directory);
  if (!fs.existsSync(directoryPath)) continue;
  for (const relative of fs.readdirSync(directoryPath, { recursive: true })) {
    if (/\.(?:js|css|wasm|woff2?|ttf|otf)$/.test(relative)) {
      assets.push(`./${directory}/${relative.replaceAll('\\', '/')}`);
    }
  }
}
assets.sort();
const source = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
const version = createHash('sha256').update(source).update(assets.join('\n'))
  .update(fs.readFileSync(path.join(dist, 'index.html'))).digest('hex').slice(0, 12);
const worker = source.replace("const CACHE_VERSION = 'v4';", `const CACHE_VERSION = '${version}';`)
  .replace('const BUILD_PRECACHE = [];', `const BUILD_PRECACHE = ${JSON.stringify(assets, null, 2)};`);
fs.writeFileSync(path.join(dist, 'sw.js'), worker);
console.log(`[PWA] Release ${version}: ${assets.length} app assets prepared for offline installation.`);
