import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import MooncakePdFlowInteractive, { buildMooncakePdFlowSteps } from './index';
import { PD_MODES, evalPdTopologyAt } from './steps';

describe('MooncakePdFlowInteractive', () => {
  it('defines 4 PD transfer modes with balanced math and clean copy', () => {
    expect(PD_MODES.map((m) => m.id)).toEqual(['pull', 'push', 'd2rh', 'host-hit']);

    const steps = buildMooncakePdFlowSteps();
    expect(steps).toHaveLength(4);

    for (const mode of PD_MODES) {
      expect(mode.tabLabel.trim().length).toBeGreaterThan(0);
      expect(mode.caption).not.toMatch(/`|\*\*|[「」『』!！]/);
      const unescaped = mode.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
      expect(mode.blocks.length).toBeGreaterThan(0);
    }

    const pullAt9 = evalPdTopologyAt('pull', 9.5);
    expect(pullAt9.rdmaActive).toBe(true);
    expect(pullAt9.pFooterHatched).toBe(true);

    const hitAt2 = evalPdTopologyAt('host-hit', 2.0);
    expect(hitAt2.linkDramD).toBe(true);
    expect(hitAt2.linkPRdma).toBe(false);
  });

  it('renders SSR markup with InteractiveFigure, SvgStage, SvgScrubber, header playback, and KaTeX math', () => {
    const html = renderToStaticMarkup(
      createElement(MooncakePdFlowInteractive, {
        title: '图 1：Mooncake PD 分离四模式时序交互实验',
      }),
    );
    expect(html).toContain('wisp-canvas-fig');
    expect(html).toContain('wisp-svg-stage');
    expect(html).toContain('viewBox="0 0 700 340"');
    expect(html).toContain('wisp-svg-tex');
    expect(html).toContain('wisp-scrubber');
    expect(html).toContain('wisp-interactive__demo');
    expect(html).toContain('Pull 算完拉取');
    expect(html).toContain('Push 逐层重叠');
    expect(html).toContain('D2RH 驻留 Host');
    expect(html).toContain('Host 前缀命中');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
