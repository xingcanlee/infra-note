import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import satori from 'satori';
import sharp from 'sharp';

const require = createRequire(import.meta.url);

interface PaletteJson {
  color: {
    base: {
      bg: { light: string };
      fg: { light: string };
      muted: { light: string };
      border: { light: string };
      accent: { light: string };
      surface: { light: string };
    };
  };
}

const palette: PaletteJson = JSON.parse(
  readFileSync(resolve(process.cwd(), 'design/palette.json'), 'utf8'),
);

const COLORS = {
  bg: palette.color.base.bg.light,
  fg: palette.color.base.fg.light,
  muted: palette.color.base.muted.light,
  border: palette.color.base.border.light,
  accent: palette.color.base.accent.light,
  surface: palette.color.base.surface.light,
};

interface FontSlice {
  id: number;
  file: string;
  ranges: Array<[number, number]>;
}

const fontBufferCache = new Map<string, Buffer>();

function readFontCached(file: string): Buffer {
  let buf = fontBufferCache.get(file);
  if (!buf) {
    buf = readFileSync(file);
    fontBufferCache.set(file, buf);
  }
  return buf;
}

function parseFontSlices(cssPath: string): FontSlice[] {
  const dir = dirname(cssPath);
  const css = readFileSync(cssPath, 'utf8');
  const slices: FontSlice[] = [];
  const blockRe = /@font-face\s*\{([\s\S]*?)\}/g;
  let id = 0;
  for (const m of css.matchAll(blockRe)) {
    const body = m[1]!;
    const urlMatch = /url\(([^)]+\.woff)\)\s*format\(['"]woff['"]\)/.exec(body);
    const rangeMatch = /unicode-range:\s*([^;]+);/.exec(body);
    if (!urlMatch || !rangeMatch) continue;
    const rel = urlMatch[1]!.replace(/^['"]|['"]$/g, '');
    const file = join(dir, rel);
    const ranges: Array<[number, number]> = [];
    for (const part of rangeMatch[1]!.split(',')) {
      const cleaned = part.trim().replace(/^U\+/i, '');
      const [a, b] = cleaned.split('-');
      if (!a) continue;
      const start = Number.parseInt(a, 16);
      const end = b ? Number.parseInt(b, 16) : start;
      if (!Number.isNaN(start) && !Number.isNaN(end)) ranges.push([start, end]);
    }
    slices.push({ id: id++, file, ranges });
  }
  return slices;
}

const interDir = dirname(require.resolve('@fontsource/inter/package.json'));
const notoDir = dirname(require.resolve('@fontsource/noto-sans-sc/package.json'));

const inter400 = readFontCached(join(interDir, 'files/inter-latin-400-normal.woff'));
const inter700 = readFontCached(join(interDir, 'files/inter-latin-700-normal.woff'));
const noto400Slices = parseFontSlices(join(notoDir, '400.css'));
const noto700Slices = parseFontSlices(join(notoDir, '700.css'));

function collectNotoFonts(
  text: string,
  slices: FontSlice[],
  weight: 400 | 700,
): Array<{ name: string; data: Buffer; weight: 400 | 700; style: 'normal' }> {
  const codePoints = new Set<number>();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && cp > 0x7f) codePoints.add(cp);
  }
  if (codePoints.size === 0) return [];
  const picked: FontSlice[] = [];
  const seen = new Set<number>();
  for (const cp of codePoints) {
    for (const s of slices) {
      if (!seen.has(s.id) && s.ranges.some(([a, b]) => cp >= a && cp <= b)) {
        seen.add(s.id);
        picked.push(s);
      }
    }
  }
  return picked.map((s) => ({
    name: `NotoSC_${weight}_${s.id}`,
    data: readFontCached(s.file),
    weight,
    style: 'normal' as const,
  }));
}

function splitChapter(rawTitle: string): { chapterNo: string; title: string } {
  const m = /^(\d{1,3})[\s　]+(.+)$/.exec(rawTitle.trim());
  return m ? { chapterNo: m[1]!, title: m[2]! } : { chapterNo: '', title: rawTitle.trim() };
}

function clampText(text: string, maxChars: number): string {
  const arr = [...text];
  if (arr.length <= maxChars) return text;
  let cut = arr.slice(0, maxChars - 1).join('');
  if (/[A-Za-z0-9]/.test(cut.at(-1) ?? '') && /[A-Za-z0-9]/.test(arr[maxChars - 1] ?? '')) {
    const trimmed = cut.replace(/[A-Za-z0-9]+$/, '').replace(/[\s、，,：:]+$/, '');
    if (trimmed.length >= Math.floor(maxChars * 0.5)) cut = trimmed;
  }
  return `${cut}…`;
}

function splitTitleLines(title: string): string[] {
  const chars = [...title];
  if (chars.length <= 16) return [title];
  const colonIdx = title.indexOf('：');
  if (colonIdx > 0 && colonIdx < title.length - 1) {
    const head = title.slice(0, colonIdx + 1);
    const tail = title.slice(colonIdx + 1).trim();
    if (head && tail) return [head, tail];
  }
  return [title];
}

type SatoriNode = {
  type: string;
  props: Record<string, unknown>;
};

function h(
  type: string,
  props: Record<string, unknown>,
  ...children: Array<SatoriNode | string | null | undefined>
): SatoriNode {
  const flat = children.filter((c): c is SatoriNode | string => c !== null && c !== undefined);
  return {
    type,
    props: {
      ...props,
      children: flat.length === 0 ? undefined : flat.length === 1 ? flat[0] : flat,
    },
  };
}

function brandMarkNode(size = 24): SatoriNode {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 16 16' },
    h('rect', { x: 1, y: 1, width: 6.2, height: 6.2, rx: 1.6, fill: COLORS.accent }),
    h('rect', { x: 8.8, y: 1, width: 6.2, height: 6.2, rx: 1.6, fill: COLORS.fg }),
    h('rect', { x: 1, y: 8.8, width: 6.2, height: 6.2, rx: 1.6, fill: COLORS.fg }),
    h('rect', { x: 8.8, y: 8.8, width: 6.2, height: 6.2, rx: 1.6, fill: COLORS.fg }),
  );
}

export interface OgCardInput {
  kind: 'home' | 'post';
  title: string;
  subtitle?: string;
  kicker?: string;
  footerLeft: string;
}

export async function renderOgPng(input: OgCardInput): Promise<Buffer> {
  const isHome = input.kind === 'home';
  const { chapterNo, title } = isHome
    ? { chapterNo: '', title: input.title }
    : splitChapter(input.title);

  const clampedTitle = clampText(title, isHome ? 24 : 44);
  const titleLines = isHome ? [clampedTitle] : splitTitleLines(clampedTitle);
  const clampedSub = input.subtitle ? clampText(input.subtitle, 82) : '';
  const kickerText = input.kicker ?? '';

  const text400 = `${kickerText || 'LLM 推理系统技术笔记'}${clampedSub}${input.footerLeft}${chapterNo}`;
  const text700 = `${clampedTitle}infra-note`;

  const noto400 = collectNotoFonts(text400, noto400Slices, 400);
  const noto700 = collectNotoFonts(text700, noto700Slices, 700);
  const fonts: Array<{ name: string; data: Buffer; weight: 400 | 700; style: 'normal' }> = [
    { name: 'Inter', data: inter400, weight: 400, style: 'normal' },
    { name: 'Inter', data: inter700, weight: 700, style: 'normal' },
    ...noto400,
    ...noto700,
  ];
  const fontFamily = ['Inter', ...noto400.map((f) => f.name), ...noto700.map((f) => f.name)].join(
    ', ',
  );

  const longestLine = Math.max(...titleLines.map((l) => [...l].length));
  const titleSize = isHome ? 76 : longestLine > 22 ? 46 : 52;

  const tree = h(
    'div',
    {
      style: {
        width: '1200px',
        height: '630px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: COLORS.bg,
        color: COLORS.fg,
        fontFamily,
      },
    },
    h(
      'div',
      {
        style: {
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '56px 72px 44px',
        },
      },
      // 顶部栏：系列归属或站点副标题
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: '20px',
            borderBottom: `1px solid ${COLORS.border}`,
          },
        },
        h(
          'div',
          {
            style: {
              display: 'flex',
              fontSize: '24px',
              fontWeight: 400,
              color: COLORS.muted,
            },
          },
          kickerText || 'LLM 推理系统技术笔记',
        ),
      ),
      // 中部标题与摘要
      h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '22px',
            marginBlock: 'auto',
            paddingBlock: '24px',
          },
        },
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'flex-start',
              gap: '22px',
            },
          },
          chapterNo
            ? h(
                'div',
                {
                  style: {
                    display: 'flex',
                    fontSize: `${titleSize}px`,
                    fontWeight: 400,
                    lineHeight: 1.28,
                    color: COLORS.accent,
                  },
                },
                chapterNo,
              )
            : null,
          h(
            'div',
            {
              style: {
                display: 'flex',
                flexDirection: 'column',
                flex: 1,
                fontSize: `${titleSize}px`,
                fontWeight: 700,
                lineHeight: 1.28,
                color: COLORS.fg,
              },
            },
            ...titleLines.map((line) => h('div', { style: { display: 'flex' } }, line)),
          ),
        ),
        clampedSub
          ? h(
              'div',
              {
                style: {
                  display: 'flex',
                  fontSize: isHome ? '26px' : '23px',
                  fontWeight: 400,
                  lineHeight: 1.55,
                  color: COLORS.muted,
                },
              },
              clampedSub,
            )
          : null,
      ),
      // 底部：左侧统计/摘要 + 右侧品牌标记与字标
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingTop: '20px',
            borderTop: `1px solid ${COLORS.border}`,
          },
        },
        h(
          'div',
          {
            style: {
              display: 'flex',
              fontSize: '21px',
              fontWeight: 400,
              color: COLORS.muted,
            },
          },
          input.footerLeft,
        ),
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
            },
          },
          brandMarkNode(22),
          h(
            'div',
            {
              style: {
                display: 'flex',
                fontSize: '23px',
                fontWeight: 700,
                color: COLORS.fg,
              },
            },
            'infra-note',
          ),
        ),
      ),
    ),
    // 底部 6px accent 收口线
    h('div', {
      style: {
        width: '1200px',
        height: '6px',
        backgroundColor: COLORS.accent,
      },
    }),
  );

  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], {
    width: 1200,
    height: 630,
    fonts,
  });

  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}
