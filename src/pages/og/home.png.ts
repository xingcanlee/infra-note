import type { APIRoute } from 'astro';
import { renderOgPng } from '../../lib/og';
import { getSiteStats } from '../../lib/site-stats';

export const GET: APIRoute = async () => {
  const stats = await getSiteStats();
  const png = await renderOgPng({
    kind: 'home',
    title: 'infra-note',
    subtitle: '从零推导的 LLM 推理系统笔记：公式、硬件约束、双端源码与可交互图解',
    kicker: 'NVIDIA GPU × 华为昇腾 NPU 对照工程笔记',
    footerLeft: `${stats.seriesCount} 个系列 · ${stats.postCount} 篇 · ${stats.svgDiagramCount + stats.mermaidCount} 幅图解 · ${stats.interactiveCount} 个交互图解`,
  });

  return new Response(new Uint8Array(png), {
    headers: { 'Content-Type': 'image/png' },
  });
};
