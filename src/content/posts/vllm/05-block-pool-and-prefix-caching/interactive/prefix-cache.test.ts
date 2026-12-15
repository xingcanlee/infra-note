import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { compareRequests, initialExample, type Example } from './prefix-cache';
import PrefixCacheInteractive from './PrefixCacheInteractive';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

describe('whole-block local prefix reuse', () => {
  it('shows the full-match boundary before hydration', () => {
    const html = renderToStaticMarkup(createElement(PrefixCacheInteractive));
    expect(html).toContain('复用 8 个，还要算 4 个');
    expect(html).toContain('B · P7');
    expect(html).toContain('B · P1');
    expect(html).toContain('B · 新块');
    expect(html).not.toMatch(/undefined|NaN/);
  });
  it('explains when eviction actually shortens the reusable prefix', () => {
    for (const [length, before, after] of [
      [8, 4, 4],
      [9, 8, 8],
      [12, 8, 8],
      [13, 12, 8],
    ]) {
      const original = compareRequests({ ...initialExample, length });
      const evicted = compareRequests({ ...initialExample, length, evicted: true });
      expect([original.hit, evicted.hit]).toEqual([before, after]);
      expect(evicted.evictionReducedHit).toBe(after < before);
      if (length === 8) expect(evicted.reason).not.toContain('P3');
      else if (after === before) expect(evicted.reason).toContain('即使 P3 还在');
      else expect(evicted.reason).toContain('已经被覆盖');
    }
  });
  it('separates input history from the reuse limit and physical eviction', () => {
    const match = (changes: Partial<Example>) =>
      compareRequests({ ...initialExample, ...changes }).sameDigest;
    expect(match({ evicted: true })).toEqual([true, true, true]);
    expect(match({ change: 'second' })).toEqual([true, false, false]);
    expect(match({ differentSalt: true })).toEqual([false, false, false]);
    expect(match({ length: 9 })).toEqual([true, true, false]);
  });
  it('distinguishes an existing tail from a new page', () => {
    expect(compareRequests(initialExample).rounds).toEqual([
      { start: 8, count: 3, newBlocks: 1 },
      { start: 11, count: 1, newBlocks: 0 },
    ]);
  });
  it('keeps prefix, budget and allocation consistent across all controls', () => {
    const changes: Example['change'][] = ['none', 'first', 'second'];
    for (const [length, aligned] of [
      [8, 4],
      [9, 8],
      [12, 8],
      [13, 12],
    ]) {
      for (const change of changes)
        for (const evicted of [true, false])
          for (const differentSalt of [false, true])
            for (const budget of [3, 16]) {
              const { hit, rounds } = compareRequests({
                length,
                change,
                evicted,
                differentSalt,
                budget,
              });
              expect(hit).toBe(
                differentSalt || change === 'first'
                  ? 0
                  : change === 'second'
                    ? 4
                    : evicted
                      ? Math.min(aligned, 8)
                      : aligned,
              );
              let written = hit,
                blocks = hit / 4;
              for (const round of rounds) {
                expect(round.start).toBe(written);
                expect(round.count).toBe(Math.min(length - written, budget));
                written += round.count;
                blocks += round.newBlocks;
                expect(blocks).toBe(Math.ceil(written / 4));
              }
              expect(written).toBe(length);
            }
    }
  });
});
