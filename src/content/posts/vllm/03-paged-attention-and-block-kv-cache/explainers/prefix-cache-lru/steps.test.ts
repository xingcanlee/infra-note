import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import PrefixCacheLruExplainerDefault, {
  PrefixCacheLruExplainer,
  buildPrefixCacheLruSteps,
} from './index';

describe('prefix-cache-lru 6-block pool chained hash, touch, reverse free, and head eviction', () => {
  it('models chained prefix hit, unhashed prepend, reverse tail append, and head eviction across 6 steps', () => {
    const steps = buildPrefixCacheLruSteps();
    expect(steps).toHaveLength(6);
    expect(PrefixCacheLruExplainerDefault).toBe(PrefixCacheLruExplainer);

    for (const s of steps) {
      expect(s.label).not.toMatch(/^(?:Step\s*\d+|步骤\s*\d+|\d+\s+)/i);
      expect(s.caption.trim().length).toBeGreaterThan(0);
      expect(s.caption).not.toMatch(/`|\*\*|[!！]|[「」『』]/);
      expect(s.caption).not.toMatch(/点击上方任意|点击.*聚焦/);
      const unescaped = s.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
      expect(s.state.formulaTex).not.toMatch(/[\t\r\f\b]/);
      expect(s.state.poolBlocks).toHaveLength(6);
      expect(s.state.freeCount + s.state.activeCount).toBe(6);
      expect(s.state.freeQueue).toHaveLength(s.state.freeCount);
    }

    expect(steps[0].state.freeQueue.map((q) => q.id)).toEqual(['q-4', 'q-5', 'q-6']);
    expect(steps[1].state.freeQueue.map((q) => q.id)).toEqual([
      'q-3',
      'q-4',
      'q-5',
      'q-6',
      'q-2',
      'q-1',
    ]);
    expect(steps[2].state.hitCount).toBe(2);
    expect(steps[2].state.freeQueue.map((q) => q.id)).toEqual(['q-3', 'q-4', 'q-5', 'q-6']);
    expect(steps[4].state.freeQueue.map((q) => q.id)).toEqual([
      'q-4',
      'q-5',
      'q-6',
      'q-3',
      'q-2',
      'q-1',
    ]);
    expect(steps[5].state.evictedCount).toBe(2);
    expect(steps[5].state.freeQueue.map((q) => q.id)).toEqual(['q-1']);
  });

  it('renders clean SSR markup with StepExplainer, SlotStrip, StageBlock, StatStrip, and no hex/shadows', () => {
    const html = renderToStaticMarkup(
      createElement(PrefixCacheLruExplainer, {
        title: '图 6：6 块物理 KV 池的前缀命中摘除、逆序释放与队头驱逐推演',
      }),
    );
    expect(html).toContain('wisp-explainer');
    expect(html).toContain('wisp-step-body');
    expect(html).toContain('wisp-block');
    expect(html).toContain('wisp-strip');
    expect(html).toContain('wisp-stats');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\brx=["']2["']/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
