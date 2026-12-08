import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import Parallel1F1BInteractive from './Parallel1F1BInteractive';

describe('Parallel1F1BInteractive', () => {
  it('renders clean SSR markup with InteractiveFigure, SvgStage, SvgScrubber, TimelineControls, and KaTeX', () => {
    const html = renderToStaticMarkup(
      createElement(Parallel1F1BInteractive, {
        title: '图 4：GPipe 与 1F1B 流水线时间轴及气泡率交互对照',
      }),
    );
    expect(html).toContain('wisp-canvas-fig');
    expect(html).toContain('wisp-svg-stage');
    expect(html).toContain('wisp-scrubber');
    expect(html).toContain('wisp-tl-bar');
    expect(html).toContain('wisp-svg-tex');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
