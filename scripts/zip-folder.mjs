import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';

const subdir = process.argv[2];
if (!subdir) {
  console.error('usage: node scripts/zip-folder.mjs <output-subdir> [zip-name]');
  process.exit(2);
}

const folder = path.resolve('.output', subdir);
if (!existsSync(folder)) {
  console.error(`not found: ${folder}`);
  process.exit(2);
}

const zipName = process.argv[3] ?? path.basename(folder);
const out = path.resolve('.output', `${zipName}.zip`);
rmSync(out, { force: true });

execFileSync('zip', ['-r', '-q', out, '.'], { cwd: folder });

const size = execFileSync('stat', ['-c', '%s', out]).toString().trim();
console.log(`zipped ${folder} → ${out} (${size} bytes)`);