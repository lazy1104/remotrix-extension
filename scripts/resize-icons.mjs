import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const SOURCE = process.argv[2] ?? '/home/caoyucong/workspace/remotrix/assets/icon.png';
const OUT_DIR = path.resolve('public/icon');
const SIZES = [16, 32, 48, 128, 256];

await mkdir(OUT_DIR, { recursive: true });

const meta = await sharp(SOURCE).metadata();
console.log(`source: ${SOURCE} (${meta.width}x${meta.height}, format=${meta.format})`);

for (const size of SIZES) {
  const out = path.join(OUT_DIR, `icon-${size}.png`);
  await sharp(SOURCE).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(out);
  console.log(`wrote ${out}`);
}

for (const name of ['icon.png', 'favicon.png']) {
  const out = path.resolve(name);
  await sharp(SOURCE)
    .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(out);
  console.log(`wrote ${out}`);
}

const readme = `# 图标来源

由 \`scripts/resize-icons.mjs\` 从 Remotrix 主项目
\`assets/icon.png\`（256×256）缩放生成；仓库根目录 \`favicon.png\` / \`icon.png\` 供
OpenCode 等项目图标自动发现。与 Remotrix 仓库共享同一份图标资产，遵循 MIT 许可。
修改前请同步上游。
`;
await writeFile(path.join(OUT_DIR, 'README.md'), readme);
console.log('done');
