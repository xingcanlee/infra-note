import * as Plot from '@observablehq/plot';
import { useEffect, useRef, useState } from 'react';
import { useIsClient } from './tokens';

export type PlotOptions = Parameters<typeof Plot.plot>[0];

export interface PlotChartProps {
  build: (width: number) => PlotOptions;
  height?: number;
  ariaLabel: string;
  deps: readonly unknown[];
}

/**
 * @observablehq/plot 响应式容器：
 * - 自动测量容器宽度，按 Wisp 字体与纸面令牌渲染标准 SVG 科研图表
 * - 服务端渲染干净语义占位，零 Node DOM 报错
 */
export function PlotChart({ build, height = 280, ariaLabel, deps }: PlotChartProps) {
  const isClient = useIsClient();
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);

  useEffect(() => {
    if (!isClient) return;
    const el = hostRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 120) setWidth(w);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isClient]);

  useEffect(() => {
    if (!isClient) return;
    const el = hostRef.current;
    if (!el) return;
    el.setAttribute('data-wisp-scroll', '');
    const opts = build(width);
    const chart = Plot.plot({
      width,
      height,
      style: {
        background: 'transparent',
        color: 'var(--wisp-fg)',
        fontFamily: 'var(--wisp-font-sans)',
        fontSize: '12px',
        overflow: 'visible',
      },
      ...opts,
    });
    el.replaceChildren(chart);
    document.dispatchEvent(new Event('wisp:overflow'));
    return () => {
      chart.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClient, width, height, ...deps]);

  return (
    <div role="img" aria-label={ariaLabel}>
      <div ref={hostRef} className="wisp-plot-host" style={{ minHeight: height }} />
    </div>
  );
}
