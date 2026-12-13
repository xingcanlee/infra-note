import { join, relative } from 'node:path';
import { readdirSync, readFileSync } from 'node:fs';
import { pageIndex, checkLinks, type HtmlPage } from '../src/lib/local-links';
const files = new Set<string>();
const pages = new Map<string, HtmlPage>();
for (const file of readdirSync('dist', { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue;
  const path = relative('dist', join(file.parentPath, file.name));
  const name = path.replaceAll('\\', '/');
  if (name.endsWith('.html')) pages.set(name, pageIndex(readFileSync('dist/' + name, 'utf8')));
  files.add(name);
}
if (!pages.has('index.html')) throw Error('Build the site first');
const errors = checkLinks(pages, files, new URL('https://xingcanlee.github.io/infra-note/'));
console.log(
  pages.size,
  'pages,',
  Array.from(pages.values()).reduce((sum, p) => sum + p.links.length, 0),
  'links,',
  errors.length,
  'broken',
);
if (errors.length) {
  console.error([...new Set(errors)].join('\n'));
  process.exitCode = 1;
}
