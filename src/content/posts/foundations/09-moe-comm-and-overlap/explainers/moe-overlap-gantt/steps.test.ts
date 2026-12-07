import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import MoeOverlapGanttExplainer, { buildMoeOverlapGanttSteps } from './index';

describe('moe-overlap-gantt scheduling explainer', () => {
  it('builds 5 valid scheduling steps with balanced KaTeX and clean captions', () => {
    const steps = buildMoeOverlapGanttSteps();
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
      expect(step.state.lanes.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('renders clean SSR markup with StepExplainer, StageBlock, TimelineGantt, StatStrip, and KaTeX', () => {
    const html = renderToStaticMarkup(
      createElement(MoeOverlapGanttExplainer, {
        title: '图 3：MoE 四种通算编排调度甘特图与瓶颈阈值推演',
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
