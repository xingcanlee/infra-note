import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { reviewWriting } from '../src/lib/writing-advice';

const root = 'src/content/posts';
const requested = process.argv.slice(2);
const files = requested.length
  ? requested
  : [
      ...readdirSync(root, { recursive: true, encoding: 'utf8' })
        .filter((p) => p.endsWith('.mdx'))
        .map((p) => join(root, p)),
      'src/content/pages/about.md',
    ];
const suggestions = files.flatMap((file) => reviewWriting(readFileSync(file, 'utf8'), file));
for (const { file, line, excerpt, reason } of suggestions)
  console.log(file + ':' + line + ' ' + reason + '  ' + excerpt.replaceAll('\n', ' '));
console.log(files.length + ' 份文档，' + suggestions.length + ' 条审稿建议。由作者按语境取舍。');
