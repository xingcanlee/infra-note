import type { APIRoute, GetStaticPaths } from 'astro';
import { getPosts, summarizeSeries, type PostEntry } from 'astro-wisp/utils';
import { renderOgPng } from '../../../lib/og';

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await getPosts();
  const series = summarizeSeries(posts);
  const seriesTitleMap = new Map(
    series.map((s) => [s.id, { title: s.title.split(/[：:]/)[0]!.trim(), total: s.items.length }]),
  );

  return posts.map((post) => {
    const info = post.data.series ? seriesTitleMap.get(post.data.series.id) : undefined;
    const kicker = info
      ? `${info.title} · ${post.data.series!.order} / ${info.total}`
      : (post.data.category ?? 'LLM 推理系统笔记');
    return {
      params: { id: post.id },
      props: { post, kicker },
    };
  });
};

export const GET: APIRoute = async ({ props }) => {
  const { post, kicker } = props as { post: PostEntry; kicker: string };
  const png = await renderOgPng({
    kind: 'post',
    title: post.data.title,
    subtitle: post.data.description,
    kicker,
    footerLeft: 'xingcanlee.github.io/infra-note',
  });

  return new Response(new Uint8Array(png), {
    headers: { 'Content-Type': 'image/png' },
  });
};
