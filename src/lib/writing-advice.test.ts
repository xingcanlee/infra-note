import { it, expect } from 'vitest';
import { reviewWriting } from './writing-advice';

it('preserves real terminology, literal code and a useful question', () => {
  const raw =
    '## 4 KB 小页与 2 MB 大页\n\n预填充时，异步预取会触发重编译吗？\n\n```text\n本文沿主线拆解七大子系统\n```';
  expect(reviewWriting(raw, 'a.mdx')).toEqual([]);
});
it('reports contextual advice with locations without blocking publication', () => {
  const raw =
    '## 从位置 8 找到槽号 12\n\n本文沿主线拆解七大子系统。\n\n## A 呢？\n## B 呢？\n## C 呢？';
  expect(reviewWriting(raw, 'sample.mdx').map((a) => a.line)).toEqual([1, 3, 7]);
});
it('distinguishes a dense paragraph from code', () => {
  const dense = '甲'.repeat(101) + '。';
  expect(reviewWriting(dense, 'sample.mdx')).toHaveLength(1);
  expect(reviewWriting('`block_size` ' + dense, 'sample.mdx')[0].excerpt).toContain('block_size');
  expect(reviewWriting('`' + dense + '`', 'sample.mdx')).toHaveLength(0);
});
it('reviews example-dependent captions as well as headings', () => {
  const raw = '![碎片](./diagrams/frag.drawio "图 1：空着的 6 格，C 能用吗？")';
  expect(reviewWriting(raw, 'example.mdx')[0]?.excerpt).toBe('空着的 6 格，C 能用吗？');
  expect(reviewWriting('## 4 KB 和 2 MB 的页有什么区别？', 'sample.mdx')).toEqual([]);
});
