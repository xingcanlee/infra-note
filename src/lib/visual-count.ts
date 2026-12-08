import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface VisualCounts {
  svgDiagramCount: number;
  mermaidCount: number;
  interactiveCount: number;
}

function walkFiles(dir: string, pred: (file: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walkFiles(full, pred));
    } else if (pred(full)) {
      out.push(full);
    }
  }
  return out;
}

let cached: VisualCounts | undefined;

/**
 * 同步统计文章目录下的自制静态图解（.wisp.svg）、Mermaid 图与交互图解数量。
 */
export function getVisualCounts(root = process.cwd()): VisualCounts {
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd && cached) return cached;
  const postsDir = resolve(root, 'src/content/posts');
  const mdxFiles = walkFiles(postsDir, (f) => /\.(md|mdx)$/.test(f));
  const svgDiagramCount = walkFiles(postsDir, (f) => f.endsWith('.wisp.svg')).length;

  let mermaidCount = 0;
  let interactiveCount = 0;
  for (const file of mdxFiles) {
    const raw = readFileSync(file, 'utf8');
    mermaidCount += (raw.match(/^```mermaid\b/gm) ?? []).length;
    interactiveCount += (raw.match(/<[A-Z]\w*Interactive\b/g) ?? []).length;
  }

  const counts = { svgDiagramCount, mermaidCount, interactiveCount };
  if (isProd) cached = counts;
  return counts;
}
