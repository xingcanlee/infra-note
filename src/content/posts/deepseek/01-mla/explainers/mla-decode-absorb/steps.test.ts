import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import MlaDecodeAbsorbExplainer from './index';
import {
  ATTN_WEIGHTS,
  O_HEAD_ABSORBED,
  O_HEAD_UNABSORBED,
  Q_TILDE,
  RAW_DOTS,
  buildMlaDecodeAbsorbSteps,
} from './steps';

describe('mla-decode-absorb 5-step equivalence invariants', () => {
  it('matches absorbed and unabsorbed dot products and head outputs', () => {
    expect(Q_TILDE).toEqual([2, 1]);
    expect(RAW_DOTS).toEqual([4, 5]);
    expect(ATTN_WEIGHTS[0] + ATTN_WEIGHTS[1]).toBeCloseTo(1, 10);
    expect(O_HEAD_ABSORBED[0]).toBeCloseTo(O_HEAD_UNABSORBED[0], 10);
    expect(O_HEAD_ABSORBED[1]).toBeCloseTo(O_HEAD_UNABSORBED[1], 10);
  });

  it('builds 5 valid StepExplainer steps with balanced math and clean captions', () => {
    const steps = buildMlaDecodeAbsorbSteps();
    expect(steps).toHaveLength(5);
    for (const s of steps) {
      expect(s.label?.trim().length).toBeGreaterThan(0);
      expect(s.caption.trim().length).toBeGreaterThan(0);
      expect(s.caption).not.toMatch(/`|\*\*|[!！]|[「」『』]/);
      const unescaped = s.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
    }
  });

  it('renders clean SSR markup', () => {
    const html = renderToStaticMarkup(
      createElement(MlaDecodeAbsorbExplainer, {
        title: '图 4：MLA Decode 五步双向矩阵吸收推演',
      }),
    );
    expect(html).toContain('wisp-explainer');
    expect(html).toContain('wisp-block');
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
