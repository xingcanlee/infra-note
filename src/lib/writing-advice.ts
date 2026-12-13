import { visit, SKIP } from 'unist-util-visit';
import { toString } from 'mdast-util-to-string';
import { parseArticle, figures } from './article-audit';

interface Advice {
  file: string;
  line: number;
  excerpt: string;
  reason: string;
}
export function reviewWriting(raw: string, file: string): Advice[] {
  const hints: Advice[] = [];
  const tree = parseArticle(raw, file);
  let questions = 0;
  function advise(line: number, excerpt: string, reason: string) {
    hints.push({ file, line, excerpt: excerpt.trim().slice(0, 84), reason });
  }
  function reviewTitle(title: string, line: number) {
    if (
      /^从.{0,12}\d+.{0,8}(?:到|找出|找到|变成).{0,12}\d+/.test(title) ||
      /\d+\s*(?:格|槽|个位置|块).{0,8}[A-Z](?:\s|能|会|该).*[?？]$/.test(title)
    )
      advise(line, title, '数字是否依赖正文示例？可用技术对象和操作命名。');
  }
  for (const { title, at } of figures(tree, file).captions) {
    reviewTitle(title.replace(/^图\s*\d+[a-z]?：\s*/, ''), Number(at.split(':').at(-1)));
  }
  visit(tree, (node, _index, parent) => {
    const line = node.position?.start.line ?? 1;
    if (node.type === 'footnoteDefinition') return SKIP;
    if (node.type === 'heading') {
      const title = toString(node);
      questions = /[?？]$/.test(title) ? questions + 1 : 0;
      if (questions === 3) advise(line, title, '连续问句。单独读目录，检查能否直接定位机制。');
      reviewTitle(title, line);
      if (title.length > 48) advise(line, title, '标题较长，考虑把次要细节移到正文。');
    }
    if (node.type === 'code' && node.lang === 'python' && node.value.split('\n').length > 90)
      advise(line, node.value, '代码较长，检查是否需要折叠或链接原文件。');
    if (node.type !== 'paragraph') return;
    const visible = toString(node);
    let text = '',
      codes = 0;
    visit(node, (n) => {
      if (n.type === 'text') text += n.value;
      if (n.type === 'inlineCode') codes++;
    });
    if (!text.trim()) return;
    if (
      /本文(?:将|沿|聚焦)|至此.{0,35}(?:打通|闭环)|(?:穿透|串联|拆解).{0,10}(?:主线|大子系统)|赋能|抓手|收口/.test(
        text,
      )
    )
      advise(line, visible, '检查开场或过渡句。直接交代发生的操作和条件。');
    if (/(?:吞吐|延迟|速度|性能).{0,10}(?:暴涨|暴降|大幅|飞跃|彻底)/.test(text))
      advise(line, visible, '核对测试条件、比较基线和数据来源。');
    const sentences = text.split(/[。！？]/);
    const dense = sentences.find((s) => s.length > 98 || (s.match(/；/g)?.length ?? 0) > 1);
    if (dense || sentences.some((s, i) => s.length > 75 && sentences[i + 1]?.length > 75))
      advise(line, visible, '检查长句中的主语和因果条件，保留必要限定。');
    if (
      text.length > (parent?.type === 'listItem' ? 180 : 360) ||
      codes > 12 ||
      (text.match(/[（(]/g)?.length ?? 0) > 5
    )
      advise(line, visible, '信息密集，考虑分段或把并列项列成表格。');
  });
  return hints.sort((a, b) => a.line - b.line);
}
