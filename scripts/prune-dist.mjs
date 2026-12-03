// scripts/prune-dist.mjs
// Prunes dev-only outputs and extra demos from dist/ to keep shipped app under 60 MB.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '../dist');

if (!fs.existsSync(distDir)) {
  console.log('[prune-dist] dist/ does not exist, skipping.');
  process.exit(0);
}

let totalBytesRemoved = 0;
let itemsRemoved = 0;

function getDirectorySize(dirPath) {
  let size = 0;
  if (!fs.existsSync(dirPath)) return 0;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      size += getDirectorySize(fullPath);
    } else if (entry.isFile()) {
      try {
        size += fs.statSync(fullPath).size;
      } catch (_) {}
    }
  }
  return size;
}

function removeFile(filePath) {
  if (fs.existsSync(filePath)) {
    try {
      const stat = fs.statSync(filePath);
      fs.unlinkSync(filePath);
      totalBytesRemoved += stat.size;
      itemsRemoved++;
      console.log(`[prune-dist] Removed file: ${path.relative(distDir, filePath)} (${(stat.size / 1024).toFixed(1)} KB)`);
    } catch (err) {
      console.warn(`[prune-dist] Could not remove ${filePath}:`, err.message);
    }
  }
}

function removeDirectoryRecursive(dirPath) {
  if (fs.existsSync(dirPath)) {
    const size = getDirectorySize(dirPath);
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      totalBytesRemoved += size;
      itemsRemoved++;
      console.log(`[prune-dist] Removed folder: ${path.relative(distDir, dirPath)} (${(size / (1024 * 1024)).toFixed(2)} MB)`);
    } catch (err) {
      console.warn(`[prune-dist] Could not remove directory ${dirPath}:`, err.message);
    }
  }
}

// 1. Remove dist/separated_images/
const separatedImagesDir = path.join(distDir, 'separated_images');
removeDirectoryRecursive(separatedImagesDir);

// 2. Remove non-canonical files in dist/demos/
const demosDir = path.join(distDir, 'demos');
const ALLOWED_DEMOS = new Set([
  'model-contours.json',
  'model-solid.json',
  'model-hybrid.json',
]);

if (fs.existsSync(demosDir)) {
  const demoFiles = fs.readdirSync(demosDir, { withFileTypes: true });
  for (const entry of demoFiles) {
    if (entry.isFile() && !ALLOWED_DEMOS.has(entry.name)) {
      removeFile(path.join(demosDir, entry.name));
    }
  }
}

// 3. Remove dist/shaders.html if present
const shadersHtml = path.join(distDir, 'shaders.html');
removeFile(shadersHtml);

const mbSaved = (totalBytesRemoved / (1024 * 1024)).toFixed(2);
console.log(`[prune-dist] Finished. Removed ${itemsRemoved} items, saved ${mbSaved} MB.`);
