import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import StreamEventPipelineInteractive, { buildStreamEventPipelineSteps } from './index';
import { STREAM_MODE_ORDER, STREAM_PIPELINE_MODES, evalStreamTopologyAt } from './steps';

describe('stream-event-pipeline modes model', () => {
  it('models all 4 stream scheduling modes with persistent lanes and accurate event timing', () => {
    expect(STREAM_MODE_ORDER).toEqual([
      'single_fifo',
      'dual_event',
      'launch_bubble',
      'host_sync_trap',
    ]);

    for (const id of STREAM_MODE_ORDER) {
      const mode = STREAM_PIPELINE_MODES[id];
      expect(mode.lanes).toHaveLength(3);
      expect(mode.lanes.map((l) => l.id)).toEqual(['host', 'sq0', 'sq1']);
      expect(mode.scrubberBlocks.length).toBeGreaterThan(0);
      expect(mode.caption).not.toMatch(/`|\*\*|[「」『』!！]/);
      const unescaped = mode.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
    }

    const k4Dual = STREAM_PIPELINE_MODES.dual_event.lanes[1].blocks.find((b) =>
      b.label.includes('K4'),
    );
    expect(k4Dual?.start).toBe(70);
    expect(STREAM_PIPELINE_MODES.dual_event.arrows).toHaveLength(2);

    const dualAt36 = evalStreamTopologyAt('dual_event', 36);
    expect(dualAt36.forkGateActive).toBe(true);
    expect(dualAt36.cqReturnActive).toBe(false);

    const trapAt36 = evalStreamTopologyAt('host_sync_trap', 36);
    expect(trapAt36.hostHatched).toBe(true);
    expect(trapAt36.cqReturnActive).toBe(true);
  });

  it('keeps buildStreamEventPipelineSteps compatible with 4 valid entries', () => {
    const steps = buildStreamEventPipelineSteps();
    expect(steps).toHaveLength(4);
    for (const step of steps) {
      expect(step.label?.trim().length).toBeGreaterThan(0);
      expect(step.caption).not.toMatch(/`|\*\*|[「」『』!！]/);
    }
  });

  it('renders SSR markup with InteractiveFigure, SvgStage, SvgScrubber, header playback, and KaTeX', () => {
    const html = renderToStaticMarkup(
      createElement(StreamEventPipelineInteractive, {
        title: '图 1：异构流调度模式对比',
      }),
    );
    expect(html).toContain('wisp-canvas-fig');
    expect(html).toContain('wisp-svg-stage');
    expect(html).toContain('viewBox="0 0 700 340"');
    expect(html).toContain('wisp-svg-tex');
    expect(html).toContain('wisp-scrubber');
    expect(html).toContain('wisp-interactive__demo');
    expect(html).toContain('单流排队');
    expect(html).toContain('多流 Event 同步');
    expect(html).toContain('发射气泡');
    expect(html).toContain('Host Sync 陷阱');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
