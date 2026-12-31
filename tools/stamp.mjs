// Adds the release id to every script, style and data address in a built copy of the site.
// GitHub Pages lets browsers keep files for 10 minutes, so without this a reload after a release
// can show the old page, or mix old and new scripts. Run on the deploy copy only, never the source.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [site, version] = process.argv.slice(2);
if (!site || !/^\w+$/.test(version ?? '')) {
  console.error('Usage: node tools/stamp.mjs <site folder> <version>');
  process.exit(1);
}
const tag = `?v=${version}`;

function rewrite(path, pattern) {
  const before = readFileSync(path, 'utf8');
  const after = before.replace(pattern, (match, start, address, end) => `${start}${address}${tag}${end}`);
  writeFileSync(path, after);
  return before !== after;
}

if (!rewrite(join(site, 'index.html'), /((?:src|href)=")((?:js|css)\/[^"]+)(")/g)) {
  throw new Error('index.html has no script or style to stamp');
}
for (const name of readdirSync(join(site, 'js'), { recursive: true })) {
  if (!name.endsWith('.js')) continue;
  const path = join(site, 'js', name);
  rewrite(path, /(from ')(\.{1,2}\/[^']+\.js)(')/g);
  rewrite(path, /(fetch\(')(data\/[^']+\.json)(')/g);
}
