import { existsSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMdx from 'remark-mdx';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { visit } from 'unist-util-visit';
import type { Root } from 'mdast';
import { toString } from 'mdast-util-to-string';

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkMdx);
export function parseArticle(raw: string, file: string): Root {
  // Keep source line numbers intact.
  const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\s*\n/, (m) => m.replace(/[^\n]/g, ''));
  return parser.parse({ value: body, path: file });
}

export interface Mount {
  module: string;
  exported: string;
  at: string;
}
export interface Figure {
  title: string;
  at: string;
}
export function figures(tree: Root, file: string) {
  const imports = new Map<string, { source: string; exported: string }>();
  const mounts: Mount[] = [];
  const captions: Figure[] = [];
  const issues: string[] = [];
  const images: string[] = [];
  const definitions = new Map<string, { url: string; title?: string | null }>();
  visit(tree, 'definition', (n) => {
    definitions.set(n.identifier, n);
  });
  visit(tree, 'mdxjsEsm', (n) => {
    for (const stmt of n.data?.estree?.body ?? []) {
      if (stmt.type !== 'ImportDeclaration') continue;
      for (const item of stmt.specifiers) {
        if (item.type === 'ImportNamespaceSpecifier') continue;
        const exported =
          item.type === 'ImportDefaultSpecifier'
            ? 'default'
            : item.imported.type === 'Identifier'
              ? item.imported.name
              : item.imported.value;
        imports.set(item.local.name, {
          source: String(stmt.source.value),
          exported: String(exported),
        });
      }
    }
  });
  visit(tree, (n) => {
    const at = relative(process.cwd(), file) + ':' + n.position?.start.line;
    if (n.type === 'image' || n.type === 'imageReference') {
      const image = n.type === 'image' ? n : definitions.get(n.identifier);
      if (!image) return;
      images.push(image.url);
      if (!n.alt?.trim()) issues.push(at + ' missing image alt');
      if (image.url.startsWith('./diagrams/') || image.title?.startsWith('图'))
        captions.push({ at, title: image.title ?? '' });
    } else if (n.type === 'code' && n.lang === 'mermaid') {
      captions.push({ at, title: /\bcaption=(["'])(.*?)\1/.exec(n.meta ?? '')?.[2] ?? '' });
    } else if (n.type === 'mdxJsxFlowElement' || n.type === 'mdxJsxTextElement') {
      const name = n.name ?? '';
      const spec = imports.get(name);
      const attrs = new Map(
        n.attributes.flatMap((a) =>
          a.type === 'mdxJsxAttribute' ? [[a.name, a.value] as const] : [],
        ),
      );
      const title = attrs.get('title') ?? attrs.get('caption');
      if (name === 'Figure' || name === 'Diagram') {
        captions.push({ at, title: typeof title === 'string' ? title : '' });
        return;
      }
      if (
        !name.endsWith('Interactive') &&
        !/(?:^|\/)interactive(?:\/|$)/.test(spec?.source ?? '') &&
        !spec?.exported.endsWith('Interactive')
      )
        return;
      if (!spec) {
        issues.push(at + ' missing component import ' + name);
        return;
      }
      if (![...attrs.keys()].some((k) => /^client:(visible|load|idle|media)$/.test(k)))
        issues.push(at + ' missing client hydration for ' + name);
      const base = spec.source.startsWith('@/')
        ? resolve('src', spec.source.slice(2))
        : resolve(dirname(file), spec.source);
      const module =
        [
          base + '.tsx',
          base + '.ts',
          resolve(base, 'index.tsx'),
          resolve(base, 'index.ts'),
          base,
        ].find(existsSync) ?? base;
      mounts.push({
        at,
        module: '/' + relative(process.cwd(), module).replaceAll('\\', '/'),
        exported: spec.exported,
      });
      captions.push({ at, title: typeof title === 'string' ? title : '' });
    }
  });
  return { mounts, images, captions, issues: [...issues, ...checkNumbers(captions)] };
}

export function checkNumbers(figures: Figure[]) {
  const issues: string[] = [];
  let number = 0,
    part = '';
  for (const { title, at } of figures) {
    const match = /^图\s*([1-9]\d*)([a-z]?)：\s*\S/u.exec(title);
    if (!match) {
      issues.push(at + ' missing figure number or caption: ' + title);
      continue;
    }
    const [, id, next] = match;
    const valid =
      Number(id) === number + 1
        ? !next || next === 'a'
        : Number(id) === number && part && next.charCodeAt(0) === part.charCodeAt(0) + 1;
    if (!valid) issues.push(at + ' invalid figure order: ' + title);
    number = Number(id);
    part = next;
  }
  return issues;
}

export async function checkRegistry(
  mounts: Mount[],
  loaders: Record<string, () => Promise<Record<string, unknown>>>,
  entries: { name: string; Component: unknown }[],
) {
  const pending = new Map(entries.map((e) => [e.Component, e.name]));
  const issues: string[] = [];
  if (pending.size !== entries.length) issues.push('duplicate component registration');
  const seen = new Set<unknown>();
  for (const { module, exported, at } of mounts) {
    const component = (await loaders[module]?.())?.[exported];
    if (!component || (!pending.has(component) && !seen.has(component)))
      issues.push(at + ' unregistered ' + module + '#' + exported);
    else {
      pending.delete(component);
      seen.add(component);
    }
  }
  for (const name of pending.values()) issues.push('unused registration: ' + name);
  return issues;
}

export function seriesPlan(markdown: string) {
  const plan = new Map<string, string[]>();
  const tree = unified().use(remarkParse).use(remarkGfm).parse(markdown);
  visit(tree, 'table', (t) => {
    if (toString(t.children[0].children[0]) !== 'order') return;
    const rows = t.children.slice(1);
    const id = toString(rows[0].children[1]).match(/^([\w-]+)\/index\.mdx$/)?.[1];
    if (!id || plan.has(id))
      throw Error('Invalid or duplicate series at line ' + t.position?.start.line);
    const names = rows.map((r, i) => {
      const slug = toString(r.children[1]);
      if (
        toString(r.children[0]) !== String(i + 1) ||
        (i > 0 && !slug.startsWith(String(i).padStart(2, '0') + '-'))
      )
        throw Error('Invalid order for ' + slug);
      return slug;
    });
    plan.set(id, names.slice(1));
  });
  if (!plan.size) throw Error('Missing series tables');
  return plan;
}
