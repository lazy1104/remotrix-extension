import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const pkg = JSON.parse(readFileSync(path.resolve('package.json'), 'utf8'));
const outDir = path.resolve('.output');
mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `remotrix-extension-${pkg.version}-sources.zip`);
rmSync(out, { force: true });

const excludes = [
  '.git/*',
  '.kilo/*',
  '.output/*',
  '.wxt/*',
  'node_modules/*',
  'dist/*',
  'web-ext-artifacts/*',
  '*.zip',
  '*.log',
  '.DS_Store',
  '.env',
  '.env.*',
];

execFileSync('zip', ['-r', '-q', out, '.', '-x', ...excludes]);
console.log(`zipped sources → ${out}`);
