import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import CsaHcaRingInteractive from './index';
import { CLINICAL_TOKENS, buildCsaHcaRingSteps } from './steps';

describe('csa-hca-ring streaming state cache and lcm paging invariants', () => {
  it('tracks the 12-token clinical sequence across 5 steps without numeric label prefixes', () => {
    expect(CLINICAL_TOKENS).toHaveLength(12);
    const steps = buildCsaHcaRingSteps();
    expect(steps).toHaveLength(5);
    expect(steps.map((s) => s.label)).toEqual([
      '流式写入尾部',
      '凑满首窗边界',
      '尾部覆写蓄水',
      '重叠触发写回',
      '滑窗滚动与对齐',
    ]);

    for (const s of steps) {
      expect(s.label).not.toMatch(/^(?:Step\s*\d+|步骤\s*\d+|\d+\s+)/i);
      expect(s.caption.trim().length).toBeGreaterThan(0);
      expect(s.caption).not.toMatch(/`|\*\*|[!！]|[「」『』]/);
      expect(s.caption).not.toMatch(/点击上方任意|点击.*聚焦/);
      const unescaped = s.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
      expect(s.state.formulaTex).not.toMatch(/[\t\r\f\b]/);
    }

    expect(steps[1].state.boundaryFired).toBe(true);
    expect(steps[1].state.boundaryAnchor).toBe(0);
    expect(steps[3].state.boundaryFired).toBe(true);
    expect(steps[3].state.boundaryAnchor).toBe(4);
    expect(steps[4].state.boundaryFired).toBe(true);
    expect(steps[4].state.boundaryAnchor).toBe(8);
    expect(steps[4].state.csaInLcmPage).toBe(3);
    expect(steps[4].state.hcaBuffered).toBe(12);
  });

  it('renders clean SSR markup with InteractiveFigure, SvgStage, t0..t11 strip, PlayControls, and no hex/shadows', () => {
    const html = renderToStaticMarkup(
      createElement(CsaHcaRingInteractive, {
        title: '图 9：12 词流式解码写入环形 FP32 缓冲、边界压缩与 SWA/HCA 协同',
      }),
    );
    expect(html).toContain('wisp-canvas-fig');
    expect(html).toContain('wisp-svg-stage');
    expect(html).toContain('wisp-play-bar');
    expect(html).not.toContain('wisp-scrubber');
    expect(html).toContain('0 0 700 320');
    for (let i = 0; i < 12; i++) {
      expect(html).toContain(`t${i}`);
    }
    expect(html).toContain('wisp-svg-tex');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toContain('katex-error');
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
