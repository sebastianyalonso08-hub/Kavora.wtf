import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const archivePath = path.join(ROOT, 'uploads.zip');
const outputRoot = path.join(ROOT, 'uploads');

if (!fs.existsSync(archivePath)) {
  throw new Error('uploads.zip is missing. Restore it to the project root.');
}

const archive = unzipSync(fs.readFileSync(archivePath));
let written = 0;

for (const [entryName, bytes] of Object.entries(archive)) {
  if (entryName.endsWith('/')) continue;
  const destination = path.resolve(ROOT, entryName);
  if (destination !== outputRoot && !destination.startsWith(outputRoot + path.sep)) {
    throw new Error(`Unsafe asset path in uploads.zip: ${entryName}`);
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, bytes);
  written += 1;
}

console.log(`KAVORA assets ready: extracted ${written} files from uploads.zip`);
