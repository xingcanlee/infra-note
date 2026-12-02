import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import EngramLookupExplainer from './index';
import { HEADS, LOOKUP_SCENARIOS, buildEngramLookupSteps, computeLookupAt } from './steps';

describe('EngramLookup steps model', () => {
  it('computes exact rolling XOR and prime bucket slots for contextA and contextB', () => {
    expect(LOOKUP_SCENARIOS.contextA.tokens.map((t) => t.cid)).toEqual([14, 9, 308, 12, 88]);
    expect(LOOKUP_SCENARIOS.contextB.tokens.map((t) => t.cid)).toEqual([14, 9, 729, 12, 88]);
    expect(HEADS.map((h) => h.prime)).toEqual([5, 7, 11, 13]);

    const resA = computeLookupAt('contextA', 4);
    expect(resA.g1).toBe(264);
    expect(resA.g2).toBe(348);
    expect(resA.g3).toBe(2952);
    expect(resA.slots).toEqual([3, 10, 16, 24]);
    expect(resA.head3Collides).toBe(true);
    expect(resA.heads[2].collidesWithOther).toBe(false);
    expect(resA.heads[3].collidesWithOther).toBe(true);

    const resB = computeLookupAt('contextB', 4);
    expect(resB.g2).toBe(348);
    expect(resB.g3).toBe(6397);
    expect(resB.slots).toEqual([3, 10, 18, 24]);
    expect(resB.head3Collides).toBe(true);
    expect(resB.heads[2].collidesWithOther).toBe(false);
    expect(resB.heads[3].collidesWithOther).toBe(true);

    // t=0 left padding check: c_0=14 -> g1=42, g2=42, g3=42
    const res0 = computeLookupAt('contextA', 0);
    expect(res0.g2).toBe(42);
    expect(res0.g3).toBe(42);
    expect(res0.slots).toEqual([2, 5, 21, 26]);
  });

  it('produces 4 valid steps with balanced math and clean prose', () => {
    const steps = buildEngramLookupSteps();
    expect(steps).toHaveLength(4);
    expect(steps.map((s) => s.state.phase)).toEqual(['sweep', 'xor', 'bucket', 'gate']);
    for (const step of steps) {
      expect(step.label?.trim().length).toBeGreaterThan(0);
      expect(step.caption).not.toMatch(/`|\*\*|[「」『』!！]/);
      const unescaped = step.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
    }
  });

  it('renders clean SSR markup with LabExplainer, Slider, Segmented, SlotStrip, TimelineGantt, and StatStrip', () => {
    const html = renderToStaticMarkup(
      createElement(EngramLookupExplainer, {
        title: '图 6：后缀滑窗、滚动异或落桶与碰撞门控微实验',
      }),
    );
    expect(html).toContain('wisp-lab');
    expect(html).toContain('wisp-slider');
    expect(html).toContain('wisp-seg');
    expect(html).toContain('wisp-strip');
    expect(html).toContain('wisp-gantt');
    expect(html).toContain('wisp-stats');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
