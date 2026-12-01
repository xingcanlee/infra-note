import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import ShortConvExplainer from './index';
import {
  ALL_CONV_RESULTS_D1,
  ALL_CONV_RESULTS_D3,
  CONV_TOKENS,
  PROBE_POSITIONS,
  buildShortConvSteps,
  computeDilatedConvAt,
  silu,
} from './steps';

describe('ShortConv steps model', () => {
  it('computes exact 1D causal dilated conv (k=4) for both δ=1 and δ=3', () => {
    expect(CONV_TOKENS.slice(0, 5).map((t) => t.text)).toEqual(['北京', '是', '中国', '的', '首']);
    expect(CONV_TOKENS).toHaveLength(10);
    expect(PROBE_POSITIONS).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

    // δ=1 at t=2: taps = [2, 1, 0, -1(pad)] -> 0.5*4 + 0.25*2 - 0.5*1 + 0 = 2.0
    const d1At2 = computeDilatedConvAt(2, 1);
    expect(d1At2.taps.filter((t) => t.isPad)).toHaveLength(1);
    expect(d1At2.y).toBeCloseTo(2.0, 6);

    // δ=1 at t=9: taps = [9, 8, 7, 6] -> 0.5*5 + 0.25*2 - 0.5*0 + 1.0*4 = 7.0
    const d1At9 = ALL_CONV_RESULTS_D1[9];
    expect(d1At9.taps.every((t) => !t.isPad)).toBe(true);
    expect(d1At9.y).toBeCloseTo(7.0, 6);

    // δ=3 at t=2: taps = [2, -1(pad), -4(pad), -7(pad)] -> 0.5*4 = 2.0
    const d3At2 = ALL_CONV_RESULTS_D3[2];
    expect(d3At2.taps.filter((t) => t.isPad)).toHaveLength(3);
    expect(d3At2.y).toBeCloseTo(2.0, 6);

    // δ=3 at t=9: taps = [9, 6, 3, 0] -> 0.5*5 + 0.25*4 - 0.5*3 + 1.0*1 = 3.0
    const d3At9 = ALL_CONV_RESULTS_D3[9];
    expect(d3At9.taps.filter((t) => t.isPad)).toHaveLength(0);
    expect(d3At9.y).toBeCloseTo(3.0, 6);
    expect(d3At9.siluY).toBeCloseTo(silu(3.0), 6);
    expect(d3At9.out).toBeCloseTo(5 + silu(3.0), 6);
  });

  it('produces 4 valid reference steps with balanced math delimiters and clean prose', () => {
    const steps = buildShortConvSteps();
    expect(steps).toHaveLength(4);
    expect(steps.map((s) => s.state.phase)).toEqual(['pad', 'dilation', 'scan', 'tradeoff']);
    for (const step of steps) {
      expect(step.label?.trim().length).toBeGreaterThan(0);
      expect(step.caption).not.toMatch(/`|\*\*|[「」『』!！]/);
      const unescaped = step.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
    }
  });

  it('renders clean SSR markup with LabExplainer, Slider, Segmented, SlotStrip, and StatStrip', () => {
    const html = renderToStaticMarkup(
      createElement(ShortConvExplainer, {
        title: '图 8：ShortConv 一维因果空洞卷积交互演示（$k=4$）',
      }),
    );
    expect(html).toContain('wisp-lab');
    expect(html).toContain('wisp-slider');
    expect(html).toContain('wisp-seg');
    expect(html).toContain('wisp-strip');
    expect(html).toContain('wisp-stats');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
