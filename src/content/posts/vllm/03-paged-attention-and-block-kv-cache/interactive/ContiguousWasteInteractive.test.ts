import { expect, it, vi } from 'vitest';
import { buildContiguousWasteSteps, buildLinearSlots } from './ContiguousWasteInteractive';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

it('animates each new KV write when request A grows from 2 to 7', () => {
  const decoding = buildContiguousWasteSteps(7).filter(({ state }) => state.stage === 'decode');
  expect(decoding.map(({ state }) => state.writes)).toEqual([[2, 21], [3, 22], [4], [5], [6]]);
  expect(decoding.map(({ state }) => [state.reqALen, state.reqBLen])).toEqual([
    [3, 4],
    [4, 5],
    [5, 5],
    [6, 5],
    [7, 5],
  ]);
});

it('preserves both allocations and checks both gaps without writing request C', () => {
  for (let target = 2; target <= 12; target++) {
    const steps = buildContiguousWasteSteps(target);
    let previous = new Set<number>();
    for (const { state } of steps) {
      const slots = buildLinearSlots(state);
      const used = slots.filter((s) => s.kind === 'used').map((s) => s.id);
      expect(used.filter((id) => !previous.has(id))).toEqual(state.writes);
      previous = new Set(used);
      expect(slots.filter((s) => s.kind === 'external').map((s) => s.id)).toEqual([
        14, 15, 16, 17, 26, 27,
      ]);
      expect(used.length).toEqual(state.reqALen + state.reqBLen);
      if (state.stage === 'eos') {
        expect(slots.filter((s) => s.kind === 'internal')).toHaveLength(17 - target);
      }
    }
    expect(steps.slice(-2).map(({ state }) => state.probe)).toEqual([14, 22]);
  }
});
