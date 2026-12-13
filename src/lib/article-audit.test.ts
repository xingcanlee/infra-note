import { it, expect } from 'vitest';
import { figures, parseArticle, checkRegistry, seriesPlan } from './article-audit';
import { pageIndex, checkLinks } from './local-links';

const file = 'src/content/posts/sample/index.mdx';
function read(body: string) {
  return figures(parseArticle(body, file), file);
}
function diagram(no: string) {
  return "![向量 [3, 8, 2, 6]](./diagrams/x.drawio '图 " + no + "：示例')";
}

it('validates the actual image caption, ignoring examples and handling arrays', () => {
  const result = read(
    ['```mdx', diagram('9'), '```', diagram('1a'), diagram('1b'), diagram('2')].join('\n\n'),
  );
  expect(result.issues).toEqual([]);
  expect(result.images).toHaveLength(3);
  expect(read('![x [1, 2]](./diagrams/x.drawio)').issues).toHaveLength(1);
  expect(read([diagram('1'), diagram('1')].join('\n\n')).issues).toHaveLength(1);
  for (const id of ['0', '2', '1b']) expect(read(diagram(id)).issues).toHaveLength(1);
});
it('checks aliases and reused named exports by actual component identity', async () => {
  const sample =
    'import { Example as Chart } from \'./interactive/demo\'\n\n<Chart client:visible title="图 1：样例" />';
  const { mounts } = read(sample);
  const alias = read(sample.replace('{ Example as Chart }', 'Chart').replace('/demo', ''));
  expect(alias.mounts[0]?.exported).toBe('default');
  expect(read('![向量 [3, 8]][chart]\n\n[chart]: ./diagrams/x.drawio').issues[0]).toContain(
    'caption',
  );
  expect(mounts[0].exported).toBe('Example');
  const component = () => null;
  const modules = { [mounts[0].module]: async () => ({ Example: component }) };
  const registry = [{ name: 'Demo', Component: component }];
  expect(await checkRegistry([...mounts, ...mounts], modules, registry)).toEqual([]);
  expect((await checkRegistry(mounts, modules, []))[0]).toContain('index.mdx:3 unregistered');
  expect(await checkRegistry([], modules, registry)).toEqual(['unused registration: Demo']);
  expect(read(sample.replace('client:visible', '')).issues[0]).toContain('hydration');
});
it('checks local and cross-page fragments after decoding and ignores external links', () => {
  const pages = new Map([
    [
      'index.html',
      pageIndex(
        '<h2 id="本页"></h2><a href="#本页"></a><a href="./p/?q=1#%E7%94%B2"></a><a href="https://example.org/"></a>',
      ),
    ],
    [
      'p/index.html',
      pageIndex('<h2 id="甲"></h2><a href="#旧"></a><a href="../#误"></a><a href="./bad/"></a>'),
    ],
  ]);
  const errors = checkLinks(pages, new Set(pages.keys()), new URL('https://test.invalid/note/'));
  expect(errors).toHaveLength(3);
  expect(errors.join(' ')).toMatch(/旧.*误.*bad/);
});
it('rejects a series plan that silently skips a chapter', () => {
  const sample = '| order | slug |\n|---|---|\n|1|demo/index.mdx|\n|2|01-first|';
  expect(seriesPlan(sample).get('demo')).toEqual(['01-first']);
  expect(() => seriesPlan(sample.replace('01-first', '02-second'))).toThrow('Invalid order');
});
