import { describe, expect, it, vi } from 'vitest';
import { buildHybridSwaPoolSteps } from './HybridSwaPoolInteractive';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

describe('SWA recovery with three positions in flight', () => {
  const immediate = buildHybridSwaPoolSteps().map((step) => step.state);
  const protectedSteps = buildHybridSwaPoolSteps(true).map((step) => step.state);

  it('separates initial allocation from the first eviction at the same progress', () => {
    expect(immediate[0].scheduled).toBe(immediate[1].scheduled);
    expect(immediate[0].swaBt).toEqual([4, 5, 6]);
    expect(immediate[1].swaBt).toEqual([0, 5, 6]);
    expect(protectedSteps[1].swaBt).toEqual([4, 5, 6]);
    expect(protectedSteps[2].swaBt).toEqual([0, 5, 6]);
  });

  it('tracks the old read through reuse and clears the warning at the exclusive boundary', () => {
    expect(immediate.map((step) => step.hazardBlocks)).toEqual([[], [4], [5], [5], [], [6], [6]]);
    expect(immediate[3].fullBt).toContain(5);
    expect(immediate[4].safeBoundary).toBe(8);
    expect(protectedSteps[4].freeHead[0]).toBe(5);
    for (const step of protectedSteps) expect(step.hazardBlocks).toEqual([]);
  });

  it('keeps physical ownership exclusive apart from the null sentinel', () => {
    for (const step of [...immediate, ...protectedSteps]) {
      const ids = [...step.fullBt, ...step.swaBt.filter(Boolean), ...step.freeHead];
      expect(ids).not.toContain(0);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
