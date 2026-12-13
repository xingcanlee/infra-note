import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

import { AclTaskUpdateInteractive, buildAclTaskUpdateSteps } from './index';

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
      expect(s.state.workspaceNeedKiB).toBeLessThanOrEqual(s.state.workspaceCapKiB);
    }

    expect(steps[0].state.paramVersion).toContain('v0');
    expect(steps[1].state.paramVersion).toContain('v1');
    expect(steps[1].state.patchActive).toBe(true);
    expect(steps[3].state.condValue).toBe(1);
    expect(steps[4].state.condValue).toBe(0);
  });

  it('renders clean SSR markup with InteractiveFigure, SvgStage, MiniCodePanel, a five-stage selector, and SvgTex (no SvgScrubber)', () => {
    const html = renderToStaticMarkup(
      createElement(AclTaskUpdateInteractive, {
        title: '图 2：ACL Graph 捕获期槽位锁定、影子流同步与原地参数更新五步推演',
      }),
    );
    expect(html).toContain('wisp-canvas-fig');
    expect(html).toContain('wisp-svg-stage');
    expect(html).toContain('viewBox="0 0 700 320"');
    expect(html).toContain('wisp-svg-tex');
    const selector = html.match(
      /<label class="wisp-choice"><span>切换 ACL Graph 推演阶段<\/span><select[^>]*>(.*?)<\/select>/,
    )?.[1];
    expect(selector).toBeDefined();
    const options = Array.from(
      (selector ?? '').matchAll(/<option value="(\d+)"([^>]*)>([^<]+)<\/option>/g),
    );
    expect(options.map(([, id, , label]) => [id, label])).toEqual(
      buildAclTaskUpdateSteps().map((step, index) => [String(index), step.label]),
    );
    expect(
      options.filter(([, , attrs]) => attrs.includes('selected')).map(([, , , label]) => label),
    ).toEqual(['并发更新流写入']);
    expect(html).not.toContain('wisp-seg__btn');
    expect(html).not.toContain('wisp-scrubber');
    expect(html).toContain('LogicSQ');
    expect(html).toContain('CondHandle');
    expect(html).toContain('isUpdateSinkSqe');
    expect(html).toMatch(/wisp-tex|katex/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\bNaN\b/);
    expect(html).not.toContain('undefined');
  });
});
