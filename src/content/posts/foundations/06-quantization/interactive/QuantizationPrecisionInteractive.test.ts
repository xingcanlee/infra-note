import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import QuantizationPrecisionInteractive from './QuantizationPrecisionInteractive';

describe('QuantizationPrecisionInteractive', () => {
  it('renders clean SSR markup with InteractiveFigure, SvgStage, SvgTex, and zero hex/NaN', () => {
    const html = renderToStaticMarkup(
      createElement(QuantizationPrecisionInteractive, {
        title: '图 4：离群通道幅度、量化刻度与分组缩放精度交互对比',
      }),
    );
    expect(html).toContain('wisp-canvas-fig');
    expect(html).toContain('wisp-svg-stage');
    expect(html).toContain('wisp-svg-tex');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toContain('wisp-scrubber');
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
