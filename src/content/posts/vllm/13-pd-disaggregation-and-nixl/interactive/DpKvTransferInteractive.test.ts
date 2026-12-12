import { expect, it, vi } from 'vitest';
import { buildDpKvTransferSteps } from './DpKvTransferInteractive';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

it.each(['pull', 'push'] as const)('tracks independent completion signals in %s', (mode) => {
  const steps = buildDpKvTransferSteps(mode);
  const transfer = steps.filter(({ state }) => state.phase === 2);
  expect(transfer[0].caption).toContain(mode === 'pull' ? 'NIXL READ' : 'NIXL WRITE');
  expect(transfer.map(({ state }) => [state.sending, state.receiving])).toEqual([
    [2, 2],
    [1, 1],
  ]);
  const states = steps.map(({ state }) => state);
  for (const state of states) {
    if (state.sending > 0) expect(state.released).toBe(false);
    if (state.receiving > 0) expect(state.ready).toBe(false);
  }
  expect(states).toContainEqual(expect.objectContaining({ released: true, receiving: 1 }));
  expect(states.at(-1)).toMatchObject({ sending: 0, receiving: 0, released: true, ready: true });
});
