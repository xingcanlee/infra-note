import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import MoeOverlapGanttInteractive, { buildMoeOverlapGanttSteps } from './index';
import { buildDynamicMoeSchedules } from './steps';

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

  it('recomputes dynamic schedules across comm/comp ratios', () => {
    const balanced = buildDynamicMoeSchedules(0.6);
    expect(balanced).toHaveLength(4);
    expect(balanced[0].stepTime).toBeCloseTo(9.6, 1);
    expect(balanced[1].stepTime).toBeCloseTo(8.0, 1);
    expect(balanced[2].stepTime).toBeCloseTo(6.8, 1);
    expect(balanced[3].stepTime).toBeCloseTo(6.0, 1);

    const commBound = buildDynamicMoeSchedules(1.3);
    expect(commBound[2].exposedBubble).toBeGreaterThan(1.0);
    expect(commBound[3].exposedBubble).toBeGreaterThan(0.5);
  });

  it('renders clean SSR markup with InteractiveFigure, SvgStage, SvgScrubber, TimelineControls, and KaTeX', () => {
    const html = renderToStaticMarkup(
      createElement(MoeOverlapGanttInteractive, {
        title: '图 3：MoE 四种通算编排调度甘特图与瓶颈阈值推演',
      }),
    );
    expect(html).toContain('wisp-canvas-fig');
    expect(html).toContain('wisp-svg-stage');
    expect(html).toContain('wisp-scrubber');
    expect(html).toContain('wisp-tl-bar');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
