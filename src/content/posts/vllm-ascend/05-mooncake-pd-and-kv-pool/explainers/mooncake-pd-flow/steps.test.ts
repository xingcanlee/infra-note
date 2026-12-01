import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import MooncakePdFlowExplainer, { buildMooncakePdFlowSteps } from './index';
import { PD_MODES } from './steps';

describe('MooncakePdFlowExplainer', () => {
  it('defines 4 PD transfer modes with balanced math and clean copy', () => {
    expect(PD_MODES.map((m) => m.id)).toEqual(['pull', 'push', 'd2rh', 'host-hit']);

    const steps = buildMooncakePdFlowSteps();
    expect(steps).toHaveLength(4);

    for (const mode of PD_MODES) {
      expect(mode.tabLabel.trim().length).toBeGreaterThan(0);
      expect(mode.caption).not.toMatch(/`|\*\*|[「」『』!！]/);
      const unescaped = mode.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
      expect(mode.lanes).toHaveLength(4);
    }
  });

  it('renders SSR markup with LabExplainer, Segmented, SlotStrip, TimelineGantt, and KaTeX math', () => {
    const html = renderToStaticMarkup(
      createElement(MooncakePdFlowExplainer, {
        title: '图 1：Mooncake PD 分离四模式时序交互实验',
      }),
    );
    expect(markupHasControls(html)).toBe(true);
    expect(html).toContain('Pull 算完拉取');
    expect(html).toContain('Push 逐层重叠');
    expect(html).toContain('D2RH 驻留 Host');
    expect(html).toContain('Host 前缀命中');
    expect(html).toContain('wisp-gantt');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(markupHasNoRx2(html)).toBe(true);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});

function markupHasControls(html: string) {
  return html.includes('wisp-seg') && html.includes('wisp-strip');
}

function markupHasNoRx2(html: string) {
  return !/\brx=["']2["']/.test(html);
}
