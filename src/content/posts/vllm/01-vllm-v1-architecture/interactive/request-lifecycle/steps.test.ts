import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import RequestLifecycleInteractive, { buildRequestLifecycleSteps } from './index';
import { PROMPT_TOKENS, sampleLifecycleAt } from './steps';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

describe('RequestLifecycleInteractive', () => {
  it('defines 5 ordered lifecycle steps with valid math and tokens', () => {
    expect(PROMPT_TOKENS.map((t) => t.id)).toEqual([15496, 2159, 44, 151645]);

    const steps = buildRequestLifecycleSteps();
    expect(steps).toHaveLength(5);
    expect(steps.map((s) => s.state.phase)).toEqual([
      'tokenize_pack',
      'ipc',
      'schedule',
      'execute',
      'stream',
    ]);

    for (const step of steps) {
      expect(step.label?.trim().length).toBeGreaterThan(0);
      expect(step.label).not.toMatch(/^(?:Step\s*\d+|步骤\s*\d+)/i);
      expect(step.caption.trim().length).toBeGreaterThan(0);
      expect(step.caption).not.toMatch(/`|\*\*|[「」『』!！]/);
      expect(step.caption).not.toMatch(/点击上方任意|点击.*聚焦/);

      const unescaped = step.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
      expect(step.state.formulaTex).not.toMatch(/[\t\r\f\b]/);
    }
  });

  it('contrasts concurrent multi-process execution in V1 against mutual exclusion in single mode', () => {
    const v1At13 = sampleLifecycleAt(13, 'v1');
    expect(v1At13.activeProcessCount).toBeGreaterThanOrEqual(2);
    expect(v1At13.api.active).toBe(true);
    expect(v1At13.worker.active).toBe(true);
    expect(v1At13.workerBubble).toBe(false);
    expect(v1At13.gpuBubbleMs).toBe(0);

    const singleAt13 = sampleLifecycleAt(13, 'single');
    expect(singleAt13.activeProcessCount).toBe(1);
    expect(singleAt13.api.active).toBe(true);
    expect(singleAt13.worker.active).toBe(false);
    expect(singleAt13.workerBubble).toBe(true);
    expect(singleAt13.gpuBubbleMs).toBeGreaterThan(0);

    const v1End = sampleLifecycleAt(28, 'v1');
    const singleEnd = sampleLifecycleAt(28, 'single');
    expect(v1End.completedSteps).toBe(3);
    expect(singleEnd.completedSteps).toBe(2);
    expect(v1End.gpuBusyMs).toBeGreaterThan(singleEnd.gpuBusyMs);
  });

  it('renders clean 700x384 SSR markup with timeline scrubber, playback buttons, and KaTeX', () => {
    const markup = renderToStaticMarkup(
      createElement(RequestLifecycleInteractive, {
        title: '图 5：vLLM V1 请求全生命周期演示',
      }),
    );
    expect(markup).toContain('wisp-interactive');
    expect(markup).toContain('wisp-canvas-fig');
    expect(markup).toContain('wisp-svg-stage');
    expect(markup).toContain('viewBox="0 0 700 384"');
    expect(markup).toContain('wisp-scrubber');
    expect(markup).toContain('wisp-play-btn');
    expect(markup).toContain('APIServer');
    expect(markup).toContain('EngineCore');
    expect(markup).toContain('Worker GPU');
    expect(markup).toMatch(/wisp-tex|katex/);
    expect(markup).not.toContain('katex-error');
    expect(markup).not.toMatch(/`|\*\*/);
    expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(markup).not.toMatch(/\bNaN\b/);
    expect(markup).not.toContain('undefined');
  });
});
