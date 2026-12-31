import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const envFile = path.resolve('.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, key, raw] = match;
    if (process.env[key] !== undefined) continue;
    let value = raw.trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

const apiKey = process.env.WEB_EXT_API_KEY;
const apiSecret = process.env.WEB_EXT_API_SECRET;
if (!apiKey || !apiSecret) {
  console.error('missing WEB_EXT_API_KEY / WEB_EXT_API_SECRET (AMO API credentials)');
  process.exit(2);
}

const pkg = JSON.parse(readFileSync(path.resolve('package.json'), 'utf8'));
const sourceDir = path.resolve('.output/firefox-mv3');
const sourcesZip = path.resolve('.output', `remotrix-extension-${pkg.version}-sources.zip`);
const artifactsDir = path.resolve('.output/signed-firefox');
if (!existsSync(sourceDir)) {
  console.error(`not found: ${sourceDir} (run pnpm zip:firefox first)`);
  process.exit(2);
}
if (!existsSync(sourcesZip)) {
  console.error(`not found: ${sourcesZip} (run pnpm zip:sources first)`);
  process.exit(2);
}
mkdirSync(artifactsDir, { recursive: true });

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
execFileSync(
  npx,
  [
    '--yes',
    'web-ext@10',
    'sign',
    '--source-dir',
    sourceDir,
    '--artifacts-dir',
    artifactsDir,
    '--channel',
    'unlisted',
    '--upload-source-code',
    sourcesZip,
    '--no-input',
  ],
  { stdio: 'inherit', env: { ...process.env, WEB_EXT_API_KEY: apiKey, WEB_EXT_API_SECRET: apiSecret } },
);
