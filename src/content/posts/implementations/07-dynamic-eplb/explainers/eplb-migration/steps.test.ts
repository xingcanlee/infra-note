import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import { EplbMigrationExplainer, buildEplbMigrationSteps } from './index';

describe('eplb-migration 4-rank 12-slot rebalance and static-graph hot-swap invariants', () => {
  it('tracks load ratio convergence from 1.500 to 1.100 across 5 clean steps', () => {
    const steps = buildEplbMigrationSteps();
    expect(steps).toHaveLength(5);
    expect(steps.map((s) => s.label)).toEqual([
      '热负载触发重排',
      '贪心复制与装箱',
      '异步 Buffer 迁移',
      '双槽指针原子切换',
      '静态图热更新恢复',
    ]);

    for (const s of steps) {
      expect(s.label).not.toMatch(/^(?:Step\s*\d+|步骤\s*\d+|\d+\s+)/i);
      expect(s.caption.trim().length).toBeGreaterThan(0);
      expect(s.caption).not.toMatch(/`|\*\*|[!！]|[「」『』]/);
      expect(s.caption).not.toMatch(/点击上方任意|点击.*聚焦/);
      const unescaped = s.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
      expect(s.state.formulaTex).not.toMatch(/[\t\r\f\b]/);
      expect(s.state.physicalSlots).toHaveLength(12);
      expect(s.state.replicaCounts).toHaveLength(8);
    }

    expect(steps[0].state.maxMeanRatio).toBeCloseTo(1.5, 3);
    expect(steps[0].state.activeMapName).toBe('Map v0');
    expect(steps[2].state.bufferStagedCount).toBe(8);
    expect(steps[3].state.activeMapName).toBe('Map v1');
    expect(steps[3].state.replicaCounts[0]).toBe(4);
    expect(steps[4].state.maxMeanRatio).toBeCloseTo(1.1, 3);
    expect(steps[4].state.rankLoads).toEqual([33, 33, 27, 27]);
  });

  it('renders clean SSR markup with StepExplainer, SlotStrip, StageBlock, StatStrip, and no hex/shadows', () => {
    const html = renderToStaticMarkup(
      createElement(EplbMigrationExplainer, {
        title: '图 5：四卡 12 槽实例上的动态 EPLB 重排与原子切换推演',
      }),
    );
    expect(html).toContain('wisp-explainer');
    expect(html).toContain('wisp-step-body');
    expect(html).toContain('wisp-block');
    expect(html).toContain('wisp-strip');
    expect(html).toContain('wisp-stats');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\brx=["']2["']/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
