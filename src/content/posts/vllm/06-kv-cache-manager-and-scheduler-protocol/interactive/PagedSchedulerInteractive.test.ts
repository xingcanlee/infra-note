import { expect, it, vi } from 'vitest';
import { getScenarioSteps } from './PagedSchedulerInteractive';
vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

it.each(['prefix', 'normal', 'preempt'] as const)(
  'keeps the block table and budget in sync in %s',
  (scenario) => {
    const steps = getScenarioSteps(scenario);
    const written = new Map<string, number>();
    if (scenario === 'preempt') {
      written.set('A', 9);
      written.set('B', 5);
    }
    for (const [index, step] of steps.entries()) {
      const used = new Set<number>();
      let work = 0;
      for (const req of step.reqs) {
        if (req.status !== 'running') {
          expect(req.blocks).toEqual([]);
          written.delete(req.id);
          continue;
        }
        const prior = written.get(req.id) ?? (scenario === 'prefix' && req.id !== 'A' ? 4 : 0);
        const end = prior + req.sched;
        expect(
          step.slots.filter((slot) => slot.owner === req.id).map((slot) => slot.position),
        ).toEqual(Array.from({ length: req.sched }, (_, i) => prior + i));
        written.set(req.id, end);
        work += req.sched;
        expect(req.blocks).toHaveLength(Math.ceil(end / 4));
        for (const id of req.blocks) used.add(id);
        const last = step.blocks[req.blocks.at(-1)!];
        const start = Math.floor((end - 1) / 4) * 4;
        expect(last.tag).toBe(
          req.id + '[' + (start === end - 1 ? String(start) : start + '..' + (end - 1)) + ']',
        );
      }
      for (const slot of step.slots) {
        if (slot.owner === 'PAD') expect(slot.position).toBe(-1);
        if (slot.owner === '-') expect(slot.position).toBeNull();
      }
      expect(step.used).toBe(work);
      const background = scenario === 'preempt' ? (index < 3 ? 7 : 3) : 0;
      expect(step.free).toBe(15 - used.size - background);
      expect(step.used).toBeLessThanOrEqual(16);
      expect(step.slots.filter((s) => s.owner !== '-' && s.owner !== 'PAD')).toHaveLength(work);
      for (const id of used) {
        const refs = step.reqs.filter((req) => req.blocks.includes(id)).length;
        expect(step.blocks[id].sub).toBe('r=' + refs);
      }
    }
    if (scenario === 'prefix') expect(steps[4].reqs[2].blocks).toEqual(steps[3].reqs[2].blocks);
    const free = {
      prefix: [15, 12, 11, 7, 7, 7],
      normal: [15, 12, 10, 6, 5, 6],
      preempt: [4, 0, 4, 6, 2, 1],
    };
    expect(steps.map((step) => step.free)).toEqual(free[scenario]);
  },
);
