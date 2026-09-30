import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const target = process.argv[2];
if (!target) {
  console.error('usage: node scripts/fix-html-paths.mjs <output-subdir>');
  process.exit(2);
}

const root = path.resolve('.output', target);
const files = (await readdir(root)).filter((f) => f.endsWith('.html'));

if (files.length === 0) {
  console.log(`no html files in ${root}`);
  process.exit(0);
}

let total = 0;
for (const file of files) {
  const filePath = path.join(root, file);
  const before = await readFile(filePath, 'utf8');
  const after = before.replace(
    /(<(?:script|link)[^>]*?(?:src|href))="\/((?:chunks|assets|icon)\/[^"]+)"/g,
    '$1="./$2"',
  );
  if (after === before) continue;
  await writeFile(filePath, after);
  const count = (after.match(/\.\/(?:chunks|assets|icon)\//g) ?? []).length;
  total += count;
  console.log(`  rewrote ${count} refs in ${filePath}`);
}
console.log(`done — ${total} absolute paths collapsed to relative`);