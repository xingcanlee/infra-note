import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import AsyncStepOverlapInteractive, { buildAsyncStepOverlapSteps } from './index';

describe('async-step-overlap sync vs step_with_batch_queue explainer', () => {
  it('builds 5 valid steps covering placeholder scheduling, HBM handoff, and deferred fallback', () => {
    const steps = buildAsyncStepOverlapSteps();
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
      expect(step.state.syncPath.lanes.map((l) => l.id)).toEqual(['sync-cpu', 'sync-gpu']);
      expect(step.state.asyncPath.lanes.map((l) => l.id)).toEqual([
        'async-cpu',
        'async-gpu',
        'async-copy',
      ]);
    }
  });

  it('renders clean SSR markup with InteractiveFigure, SvgStage, SvgScrubber, header playback, and KaTeX', () => {
    const html = renderToStaticMarkup(
      createElement(AsyncStepOverlapInteractive, {
        title: '图 4：EngineCore 同步步进与 step_with_batch_queue 异步流水推演',
      }),
    );
    expect(html).toContain('wisp-interactive');
    expect(html).toContain('wisp-canvas-fig');
    expect(html).toContain('wisp-svg-stage');
    expect(html).toContain('viewBox="0 0 700 330"');
    expect(html).toContain('wisp-scrubber');
    expect(html).toContain('wisp-interactive__demo');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toContain('katex-error');
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
