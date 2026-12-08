import { getPosts, summarizeSeries } from 'astro-wisp/utils';
import { getVisualCounts } from './visual-count';

export interface SiteStats {
  seriesCount: number;
  postCount: number;
  guideCount: number;
  chapterCount: number;
  svgDiagramCount: number;
  mermaidCount: number;
  interactiveCount: number;
  visualCount: number;
}

let cached: Promise<SiteStats> | undefined;

async function computeSiteStats(): Promise<SiteStats> {
  const posts = await getPosts();
  const series = summarizeSeries(posts);
  const guideCount = posts.filter((p) => p.data.series?.order === 1).length;
  const chapterCount = posts.length - guideCount;
  const { svgDiagramCount, mermaidCount, interactiveCount } = getVisualCounts();

  return {
    seriesCount: series.length,
    postCount: posts.length,
    guideCount,
    chapterCount,
    svgDiagramCount,
    mermaidCount,
    interactiveCount,
    visualCount: svgDiagramCount + mermaidCount + interactiveCount,
  };
}

/**
 * 构建期汇总站点内容与图解统计（全部源自 content collection 与文章目录真实文件）。
 */
export function getSiteStats(): Promise<SiteStats> {
  if (!import.meta.env.PROD) {
    return computeSiteStats();
  }
  if (!cached) {
    cached = computeSiteStats();
  }
  return cached;
}
