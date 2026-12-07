import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import { AclTaskUpdateExplainer, buildAclTaskUpdateSteps } from './index';

describe('acl-task-update 5-step in-place TaskUpdate and conditional contract invariants', () => {
  it('tracks TaskGrp capture, update_stream patch, ExternalEvent sync, replay, and contract check across 5 steps', () => {
    const steps = buildAclTaskUpdateSteps();
    expect(steps).toHaveLength(5);
    expect(steps.map((s) => s.label)).toEqual([
      '捕获态锁定基图',
      '并发更新流写入',
      '影子流事件同步',
      '图内直接重放',
      '契约校验与退出',
    ]);

    for (const s of steps) {
      expect(s.label).not.toMatch(/^(?:Step\s*\d+|步骤\s*\d+|\d+\s+)/i);
      expect(s.caption.trim().length).toBeGreaterThan(0);
      expect(s.caption).not.toMatch(/`|\*\*|[!！]|[「」『』]/);
      expect(s.caption).not.toMatch(/点击上方任意|点击.*聚焦/);
      const unescaped = s.caption.replace(/\\\$/g, '');
      expect((unescaped.match(/\$/g) ?? []).length % 2).toBe(0);
      expect(s.state.formulaTex).not.toMatch(/[\t\r\f\b]/);
      expect(s.state.graphSlots).toHaveLength(4);
      expect(s.state.syncSlots).toHaveLength(2);
      expect(s.state.contractSlots).toHaveLength(2);
      expect(s.state.workspaceNeedKiB).toBeLessThanOrEqual(s.state.workspaceCapKiB);
    }

    expect(steps[0].state.paramVersion).toContain('v0');
    expect(steps[1].state.paramVersion).toContain('v1');
    expect(steps[3].state.condValue).toBe(1);
    expect(steps[4].state.condValue).toBe(0);
  });

  it('renders clean SSR markup with StepExplainer, SlotStrip, StageBlock, StatStrip, and no hex/shadows', () => {
    const html = renderToStaticMarkup(
      createElement(AclTaskUpdateExplainer, {
        title: '图 2：ACL Graph 捕获期槽位锁定、影子流同步与原地参数更新五步推演',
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
