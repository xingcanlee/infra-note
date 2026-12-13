const D_MODEL = 4096;
const D_FF = 11008;
const D_KV = 1024;

export function computeLayerMetrics(
  batch: number,
  seqLen: number,
): {
  ai: number;
  flopsG: number;
  bytesMB: number;
  h100Perf: number;
  p910bPerf: number;
  p950dtPerf: number;
} {
  const swigluFlops = 6 * batch * D_MODEL * D_FF;
  const swigluWeightBytes = 2 * 3 * D_MODEL * D_FF;
  const swigluActBytes = 2 * batch * (4 * D_MODEL + 2 * D_FF);

  const attnFlops = 4 * batch * seqLen * D_MODEL;
  const attnKvBytes = 4 * batch * seqLen * D_KV;

  const totalFlops = swigluFlops + attnFlops;
  const totalBytes = swigluWeightBytes + swigluActBytes + attnKvBytes;
  const ai = totalFlops / totalBytes;

  return {
    ai,
    flopsG: totalFlops / 1e9,
    bytesMB: totalBytes / 1e6,
    h100Perf: Math.min(990, (ai * 3350) / 1000),
    p910bPerf: Math.min(320, (ai * 1600) / 1000),
    p950dtPerf: Math.min(500, (ai * 4000) / 1000),
  };
}
