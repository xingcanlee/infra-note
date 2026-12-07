import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import DboMicrobatchExplainer, { buildDboMicrobatchSteps } from './index';

describe('dbo-microbatch route A vs route B schedule explainer', () => {
  it('builds 5 valid steps covering DBO yield vs single-batch Engram prefetch', () => {
    const steps = buildDboMicrobatchSteps();
    expect(steps).toHaveLength(5);

    for (const [idx, step] of steps.entries()) {
      expect(step.label?.trim().length).toBeGreaterThan(0);
      expect(step.label).not.toMatch(/^(?:Step\s*\d+|步骤\s*\d+|\d+\s+)/i);
      expect(step.caption.trim().length).toBeGreaterThan(0);
      expect(step.caption).not.toMatch(/`|\*\*|[!！]|[「」『』]/);
      expect(step.caption).not.toMatch(/点击上方任意|点击.*聚焦/);
      const unescaped = step.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
      expect(step.state.stepIndex).toBe(idx);
      expect(step.state.routeA.lanes.map((l) => l.id)).toEqual(['a-comp', 'a-comm']);
      expect(step.state.routeB.lanes.map((l) => l.id)).toEqual(['b-main', 'b-pf']);
    }
  });

  it('renders clean SSR markup with StepExplainer, StageBlock, TimelineGantt, StatStrip, and KaTeX', () => {
    const html = renderToStaticMarkup(
      createElement(DboMicrobatchExplainer, {
        title: '图 6：路线 A（GPU DBO 双微批让渡）与路线 B（单批异步 Prefetch）调度对比推演',
      }),
    );
    expect(html).toContain('wisp-explainer');
    expect(html).toContain('wisp-step-body');
    expect(html).toContain('wisp-block');
    expect(html).toContain('wisp-gantt');
    expect(html).toContain('wisp-stats');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\brx=["']2["']/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
