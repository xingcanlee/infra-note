import { describe, expect, it } from 'vitest';
import { computeLayerMetrics } from './metrics';
describe('Roofline model', () => {
  it('charges 8 MiB of KV reads per sequence at 2048 tokens with 4:1 GQA', () => {
    const pure = computeLayerMetrics(256, 0);
    const withKv = computeLayerMetrics(256, 2048);
    expect(pure.ai).toBeCloseTo(238.66, 2);
    expect(withKv.bytesMB - pure.bytesMB).toBeCloseTo((256 * 8 * 1024 ** 2) / 1e6, 5);
    expect(withKv.ai).toBeCloseTo(31.93, 2);
    expect(pure.p910bPerf).toBe(320);
    expect(withKv.p910bPerf).toBeLessThan(320);
  });
});
