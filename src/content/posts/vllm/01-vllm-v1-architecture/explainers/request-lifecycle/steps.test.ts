import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import RequestLifecycleExplainer, { buildRequestLifecycleSteps } from './index';
import { PROMPT_TOKENS } from './steps';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

describe('RequestLifecycleExplainer', () => {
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

  it('renders clean 700x300 SSR markup with <=12 text labels, discrete step buttons, and KaTeX', () => {
    const markup = renderToStaticMarkup(
      createElement(RequestLifecycleExplainer, {
        title: '图 5：vLLM V1 请求全生命周期演示',
      }),
    );
    expect(markup).toContain('wisp-explainer');
    expect(markup).toContain('wisp-canvas-fig');
    expect(markup).toContain('wisp-svg-stage');
    expect(markup).toContain('viewBox="0 0 700 300"');
    expect(markup).toContain('wisp-play-bar');
    expect(markup).not.toContain('wisp-scrubber');
    expect(markup).toContain('APIServer');
    expect(markup).toContain('EngineCore');
    expect(markup).toContain('Worker');
    expect(markup).toMatch(/wisp-tex|katex/);
    expect(markup).not.toContain('katex-error');
    const textTags = markup.match(/<text\b/g) ?? [];
    expect(textTags.length).toBeLessThanOrEqual(12);
    expect(markup).not.toMatch(/`|\*\*/);
    expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(markup).not.toMatch(/\bNaN\b/);
    expect(markup).not.toContain('undefined');
  });
});
