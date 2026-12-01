import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import StreamEventPipelineExplainer, { buildStreamEventPipelineSteps } from './index';
import { STREAM_MODE_ORDER, STREAM_PIPELINE_MODES } from './steps';

describe('stream-event-pipeline modes model', () => {
  it('models all 4 stream scheduling modes with persistent lanes', () => {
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
      expect(mode.caption).not.toMatch(/`|\*\*|[「」『』!！]/);
      const unescaped = mode.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
    }

    const k4Dual = STREAM_PIPELINE_MODES.dual_event.lanes[1].blocks.find((b) =>
      b.label.includes('K4'),
    );
    expect(k4Dual?.start).toBe(70);
    expect(STREAM_PIPELINE_MODES.dual_event.arrows).toHaveLength(2);
  });

  it('keeps buildStreamEventPipelineSteps compatible with 4 valid entries', () => {
    const steps = buildStreamEventPipelineSteps();
    expect(steps).toHaveLength(4);
    for (const step of steps) {
      expect(step.label?.trim().length).toBeGreaterThan(0);
      expect(step.caption).not.toMatch(/`|\*\*|[「」『』!！]/);
    }
  });

  it('renders SSR markup with LabExplainer, Segmented, TimelineGantt, StatStrip, and KaTeX', () => {
    const html = renderToStaticMarkup(
      createElement(StreamEventPipelineExplainer, {
        title: '图 1：异构流调度模式对比',
      }),
    );
    expect(html).toContain('wisp-lab');
    expect(html).toContain('wisp-seg');
    expect(html).toContain('wisp-gantt');
    expect(html).toContain('wisp-stats');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\brx=["']2["']/);
  });
});
