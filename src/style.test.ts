import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');
const POSTS = join(SRC, 'content', 'posts');
const ABOUT = join(SRC, 'content', 'pages', 'about.md');

const PLAIN_O_RE = /(?<![A-Za-z0-9_])O\([^)\n]+\)/;
const SNAKE_ID_RE = /\b[a-zA-Z]+_[a-zA-Z0-9_]+\b/;
const INLINE_MATH_RE = /(?<![\\$\w])\$(?![\s$])[^$\n]+?(?<![\s\\])\$(?![\d$])/g;

interface DocEntry {
  label: string;
  raw: string;
  isGuide: boolean;
}

function listFiles(dir: string, pred: (file: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...listFiles(full, pred));
    } else if (pred(full)) {
      out.push(full);
    }
  }
  return out.sort();
}

function loadDocs(): DocEntry[] {
  const mdxFiles = listFiles(POSTS, (f) => f.endsWith('.mdx'));
  const docs: DocEntry[] = mdxFiles.map((file) => {
    const raw = readFileSync(file, 'utf8');
    const isGuide = /series:\s*\{\s*id:\s*[a-z0-9-]+\s*,\s*order:\s*1\s*\}/.test(raw);
    return { label: relative(ROOT, file).replace(/\\/g, '/'), raw, isGuide };
  });
  docs.push({
    label: relative(ROOT, ABOUT).replace(/\\/g, '/'),
    raw: readFileSync(ABOUT, 'utf8'),
    isGuide: true,
  });
  return docs;
}

function parseFrontmatterField(raw: string, key: string): string {
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (!fmMatch) return '';
  const re = new RegExp(`^${key}:\\s*(['"])([\\s\\S]*?)\\1\\s*$`, 'm');
  const m = re.exec(fmMatch[1]);
  return m ? m[2] : '';
}

function stripFrontmatter(raw: string): string {
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

function extractMermaidText(rawBody: string): string {
  const parts: string[] = [];
  for (const m of rawBody.matchAll(/^```mermaid\b[^\n]*\n([\s\S]*?)^```/gm)) {
    parts.push(m[0].replace(/\$\$[^$\n]+?\$\$/g, ''));
  }
  return parts.join('\n');
}

function extractJsxAttrs(rawBody: string): string {
  const parts: string[] = [];
  for (const m of rawBody.matchAll(/<(?:Figure|[A-Z]\w*Interactive)\b[\s\S]*?\/>/g)) {
    for (const attr of m[0].matchAll(/\b(?:alt|caption|title)\s*=\s*"([^"]*)"/g)) {
      parts.push(attr[1]);
    }
  }
  return parts.join('\n');
}

function cleanBodyForScan(rawBody: string): string {
  const mermaid = extractMermaidText(rawBody);
  const jsxAttrs = extractJsxAttrs(rawBody);
  let s = rawBody;
  s = s.replace(/^```[\s\S]*?^```/gm, '');
  s = s.replace(/^import\s+[\s\S]*?;\s*$/gm, '');
  s = s.replace(/<(?:Figure|[A-Z]\w*Interactive)\b[\s\S]*?\/>/g, '');
  s = s.replace(/\$\$[\s\S]*?\$\$/g, '');
  s = s.replace(INLINE_MATH_RE, '');
  s = s.replace(/!\[/g, '[');
  s = s.replace(/\]\([^)]*\)/g, ']()');
  return `${s}\n${mermaid}\n${jsxAttrs}`;
}

const docs = loadDocs();

describe('infra-note writing style gate', () => {
  it('enforces title length and heading notation', () => {
    const violations: string[] = [];

    for (const doc of docs) {
      const title = parseFrontmatterField(doc.raw, 'title');
      const maxTitle = doc.isGuide ? 34 : 32;
      if (!title) {
        violations.push(`${doc.label}: missing title`);
      } else {
        if (title.length > maxTitle) {
          violations.push(`${doc.label}: title too long (${title.length} > ${maxTitle}): ${title}`);
        }
        if (PLAIN_O_RE.test(title)) {
          violations.push(`${doc.label}: title contains plain O(...): ${title}`);
        }
        if (SNAKE_ID_RE.test(title)) {
          violations.push(`${doc.label}: title contains underscore identifier: ${title}`);
        }
      }

      const body = stripFrontmatter(doc.raw).replace(/^```[\s\S]*?^```/gm, '');
      for (const m of body.matchAll(/^(#{2,4})\s+(.+)$/gm)) {
        const rawH = m[2].trim();
        const rawNoMath = rawH.replace(INLINE_MATH_RE, '');
        if (PLAIN_O_RE.test(rawNoMath)) {
          violations.push(`${doc.label}: heading contains plain O(...): ${rawH}`);
        }
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('checks punctuation, numeric literals and Mermaid syntax', () => {
    const violations: string[] = [];

    for (const doc of docs) {
      const body = stripFrontmatter(doc.raw);
      const scanText = cleanBodyForScan(body);
      const scanNoCode = scanText
        .replace(/`[^`]+`/g, '')
        .replace(/^>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/gm, '>');

      if (/[「」『』]/.test(scanNoCode)) {
        violations.push(`${doc.label}: corner quotes 「」『』 found`);
      }
      if (/[！!]{2,}/.test(scanNoCode)) {
        violations.push(`${doc.label}: repeated exclamation marks found in prose/visual text`);
      }
      const btNum = scanText.match(/(?<!`)`(\d+(?:\.\d+)?)`(?!`)/g);
      if (btNum) {
        violations.push(`${doc.label}: plain number wrapped in backticks: ${btNum.join(', ')}`);
      }
      const strippedMermaid = extractMermaidText(body);
      if (/[_^]\{[^}]+\}/.test(strippedMermaid)) {
        violations.push(
          `${doc.label}: bare TeX brace subscript/superscript outside $$...$$ in mermaid`,
        );
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('keeps corner quotes out of diagram labels', () => {
    for (const file of listFiles(POSTS, (f) => /\.(drawio|excalidraw)$/.test(f))) {
      const raw = readFileSync(file, 'utf8');
      const labels = file.endsWith('.drawio')
        ? [...raw.matchAll(/\bvalue="([^"]*)"/g)].map((m) => m[1])
        : JSON.parse(raw).elements.map((el: { text?: string }) => el.text);
      expect(labels.join(' '), file).not.toMatch(/[「」『』]/);
    }
  });
  it('keeps frontmatter tags free of numeric error codes and snake_case symbols', () => {
    const violations: string[] = [];
    const postFiles = listFiles(POSTS, (f) => f.endsWith('.mdx'));
    for (const file of postFiles) {
      const raw = readFileSync(file, 'utf8');
      const rel = relative(ROOT, file).replace(/\\/g, '/');
      const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? '';
      const tagLine = /^tags:\s*\[([^\]]*)\]/m.exec(fm);
      if (!tagLine) continue;
      for (const rawTag of tagLine[1].split(',')) {
        const tag = rawTag.trim().replace(/^['"]|['"]$/g, '');
        if (!tag) continue;
        if (/^\d+$/.test(tag)) violations.push(`${rel}: pure-numeric tag "${tag}"`);
        if (/_/.test(tag)) violations.push(`${rel}: underscore in tag "${tag}"`);
      }
    }
    expect(violations, violations.join('\n')).toEqual([]);
  });
});
