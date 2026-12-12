import { expect, it, vi } from 'vitest';
import { computeDsv3LayerBreakdown } from './PrefillFlopsInteractive';

vi.mock('virtual:wisp/locale', () => ({ lang: 'zh-CN' }));

it('keeps the full KV expansion when only a quarter of the queries are new', () => {
  const base = computeDsv3LayerBreakdown(4096, 0);
  const hit = computeDsv3LayerBreakdown(4096, 3072);
  const expansion = (2 * 4096 * 512 * 128 * (128 + 128)) / 1e9;
  expect(hit.moe).toBeCloseTo(base.moe / 4);
  expect(hit.proj).toBeCloseTo(expansion + (base.proj - expansion) / 4);
  // Causal attention retains 1 - p² of the pairs, but only 1 - p of the output projection.
  const outputProjection = (2 * 4096 * 128 * 128 * 7168) / 1e9;
  const pairs = (base.attn - outputProjection) * (1 - 0.75 ** 2);
  expect(hit.attn).toBeCloseTo(pairs + outputProjection / 4);
  expect(hit.total).toBeCloseTo(hit.proj + hit.attn + hit.moe);
});
