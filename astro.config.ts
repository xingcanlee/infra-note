import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import wisp from 'astro-wisp';
import { getVisualCounts } from './src/lib/visual-count';

const { svgDiagramCount, mermaidCount, interactiveCount } = getVisualCounts();

export default defineConfig({
  site: 'https://xingcanlee.github.io/infra-note/',
  base: '/infra-note',
  integrations: [
    wisp({
      site: {
        title: 'infra-note',
        description:
          '从零推导的 LLM 推理系统笔记：从公式、硬件约束与双端源码出发，配可交互图解与数值验证，对照 NVIDIA GPU 与华为昇腾 NPU。',
        author: 'xingcanlee',
        authorGithub: 'https://github.com/xingcanlee',
        lang: 'zh-CN',
      },
      nav: [
        { label: '归档', href: '/archive/' },
        { label: '标签', href: '/tags/' },
        { label: '关于', href: '/about/' },
      ],
      social: [{ kind: 'rss', href: '/rss.xml' }],
      home: {
        featuredCount: 6,
        pageSize: 10,
        colophonExtra: [
          { value: String(svgDiagramCount + mermaidCount), label: ' 幅图解' },
          { value: String(interactiveCount), label: ' 个交互图解' },
        ],
      },
      features: {
        codeCopy: true,
        lineNumbers: true,
        math: true,
        mermaid: true,
        toc: true,
        diagramDownload: true,
        codeFold: { enabled: true, maxLines: 24, previewLines: 12 },
      },
      mermaid: { strict: false, adaptive: true },
      rss: { fullText: true },
      taxonomy: { slugMap: {} },
      routes: { about: false, categories: false },
      components: {
        Base: './src/components/Base.astro',
        BrandMark: './src/components/BrandMark.astro',
      },
      customCss: ['./src/styles/brand.css'],
      palette: './design/palette.json',
    }),
    react(),
  ],
});
