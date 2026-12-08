import { useMemo, useState } from 'react';
import {
  InteractiveFigure,
  Segmented,
  Slider,
  SvgLegend,
  SvgStage,
  SvgTex,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
} from '@/interactive/kit';

export type QuantSchemeId = 'per-tensor-int8' | 'per-group-int8' | 'fp8-e4m3' | 'mxfp4';

export interface QuantizationPrecisionInteractiveProps {
  title?: string;
}

interface ChannelSample {
  id: string;
  group: 0 | 1;
  value: number;
  isOutlier?: boolean;
}

const BASE_NORMALS: readonly Omit<ChannelSample, 'isOutlier'>[] = [
  { id: 'c0', group: 0, value: 0.42 },
  { id: 'c1', group: 0, value: 0.04 },
  { id: 'c2', group: 0, value: 0.31 },
  { id: 'c4', group: 1, value: 0.45 },
  { id: 'c5', group: 1, value: 0.03 },
  { id: 'c6', group: 1, value: 0.19 },
  { id: 'c7', group: 1, value: 0.28 },
];

const E2M1_POS: readonly number[] = [0, 0.5, 1, 1.5, 2, 3, 4, 6];

function buildE4M3PosLevels(): number[] {
  const vals = new Set<number>([0]);
  for (let e = 0; e <= 15; e++) {
    for (let m = 0; m <= 7; m++) {
      if (e === 15 && m === 7) continue; // NaN codepoint
      const val = e === 0 ? Math.pow(2, 1 - 7) * (m / 8) : Math.pow(2, e - 7) * (1 + m / 8);
      vals.add(val);
    }
  }
  return [...vals].sort((a, b) => a - b);
}

const E4M3_POS = buildE4M3PosLevels();

function snapNearest(x: number, levels: readonly number[]): number {
  let best = levels[0];
  let bestDist = Math.abs(x - best);
  for (let i = 1; i < levels.length; i++) {
    const d = Math.abs(x - levels[i]);
    if (d < bestDist) {
      bestDist = d;
      best = levels[i];
    }
  }
  return best;
}

function quantizeInt8(val: number, scale: number): number {
  if (scale <= 0) return val;
  const q = Math.min(127, Math.round(val / scale));
  return q * scale;
}

function computeUe8m0Scale(amax: number): { exp: number; scale: number } {
  const safeMax = Math.max(amax, 1e-12);
  const exp = Math.ceil(Math.log2(safeMax / 6.0));
  return { exp, scale: Math.pow(2, exp) };
}

interface QuantizedResult {
  schemeLabel: string;
  scaleTex: string;
  g0Levels: number[];
  g1Levels: number[];
  isGrouped: boolean;
  normalItems: Array<{
    id: string;
    group: 0 | 1;
    orig: number;
    quant: number;
    err: number;
    zeroed: boolean;
  }>;
  c3Orig: number;
  c3Quant: number;
  c3Err: number;
  sqnrDb: number;
  zeroCount: number;
  maxNormErr: number;
}

function evaluateQuantization(scheme: QuantSchemeId, amp: number): QuantizedResult {
  const c3Orig = Number((0.775 * amp).toFixed(2));
  const g0Max = Math.max(0.42, c3Orig);
  const g1Max = 0.45;
  const globalMax = Math.max(g0Max, g1Max);

  let schemeLabel: string;
  let scaleTex: string;
  let g0Levels: number[] = [];
  let g1Levels: number[] = [];
  let isGrouped = false;

  const quantizeVal = (val: number, group: 0 | 1): number => {
    if (scheme === 'per-tensor-int8') {
      const s = globalMax / 127;
      return quantizeInt8(val, s);
    }
    if (scheme === 'per-group-int8') {
      const s = (group === 0 ? g0Max : g1Max) / 127;
      return quantizeInt8(val, s);
    }
    if (scheme === 'fp8-e4m3') {
      const s = globalMax / 448;
      return snapNearest(val / s, E4M3_POS) * s;
    }
    const { scale } = computeUe8m0Scale(group === 0 ? g0Max : g1Max);
    return snapNearest(val / scale, E2M1_POS) * scale;
  };

  if (scheme === 'per-tensor-int8') {
    const s = globalMax / 127;
    schemeLabel = 'Per-Tensor INT8（全局共享线性步长）';
    scaleTex = `$s = \\frac{${globalMax.toFixed(2)}}{127} = ${s.toFixed(4)}$`;
    const levels: number[] = [];
    for (let k = 0; k <= 127; k++) {
      const v = k * s;
      if (v <= 0.58) levels.push(v);
    }
    g0Levels = levels;
    g1Levels = levels;
  } else if (scheme === 'per-group-int8') {
    isGrouped = true;
    const s0 = g0Max / 127;
    const s1 = g1Max / 127;
    schemeLabel = 'Per-Group INT8（g=128 分组隔离缩放）';
    scaleTex = `$s_0 = \\frac{${g0Max.toFixed(2)}}{127} = ${s0.toFixed(4)},\\; s_1 = ${s1.toFixed(4)}$`;
    for (let k = 0; k <= 127; k++) {
      const v0 = k * s0;
      if (v0 <= 0.58) g0Levels.push(v0);
      const v1 = k * s1;
      if (v1 <= 0.58) g1Levels.push(v1);
    }
  } else if (scheme === 'fp8-e4m3') {
    const s = globalMax / 448;
    schemeLabel = 'FP8 E4M3FN（4-bit 指数非均匀对数刻度）';
    scaleTex = `$s = \\frac{${globalMax.toFixed(2)}}{448} = ${s.toFixed(4)}$`;
    const levels = E4M3_POS.map((v) => v * s).filter((v) => v <= 0.58);
    g0Levels = levels;
    g1Levels = levels;
  } else {
    isGrouped = true;
    const u0 = computeUe8m0Scale(g0Max);
    const u1 = computeUe8m0Scale(g1Max);
    schemeLabel = 'MXFP4（E2M1 微缩放 + UE8M0 幂次尺度）';
    scaleTex = `$s_0 = 2^{${u0.exp}} = ${u0.scale < 1 ? u0.scale.toFixed(3) : u0.scale},\\; s_1 = 2^{${u1.exp}} = ${u1.scale.toFixed(3)}$`;
    g0Levels = E2M1_POS.map((v) => v * u0.scale).filter((v) => v <= 0.58);
    g1Levels = E2M1_POS.map((v) => v * u1.scale).filter((v) => v <= 0.58);
  }

  let sigSum = 0;
  let errSum = 0;
  let zeroCount = 0;
  let maxNormErr = 0;

  const normalItems = BASE_NORMALS.map((ch) => {
    const quant = quantizeVal(ch.value, ch.group);
    const err = Math.abs(ch.value - quant);
    const zeroed = quant === 0 && ch.value > 0;
    if (zeroed) zeroCount += 1;
    sigSum += ch.value * ch.value;
    errSum += err * err;
    if (err > maxNormErr) maxNormErr = err;
    return {
      id: ch.id,
      group: ch.group,
      orig: ch.value,
      quant,
      err,
      zeroed,
    };
  });

  const c3Quant = quantizeVal(c3Orig, 0);
  const c3Err = Math.abs(c3Orig - c3Quant);
  const sqnrDb = errSum < 1e-12 ? 48.0 : Math.max(0, 10 * Math.log10(sigSum / errSum));

  return {
    schemeLabel,
    scaleTex,
    g0Levels,
    g1Levels,
    isGrouped,
    normalItems,
    c3Orig,
    c3Quant,
    c3Err,
    sqnrDb,
    zeroCount,
    maxNormErr,
  };
}

function thinGridLevels(levels: readonly number[], yMax: number, plotH: number): number[] {
  const minPxGap = 6.5;
  const kept: number[] = [];
  let lastY = Infinity;
  for (const lv of levels) {
    if (lv <= 0 || lv > yMax) continue;
    const y = (lv / yMax) * plotH;
    if (Math.abs(y - lastY) >= minPxGap || kept.length === 0) {
      kept.push(lv);
      lastY = y;
    }
  }
  return kept;
}

export function QuantizationPrecisionInteractive({
  title = '图 4：离群通道幅度、量化刻度与分组缩放精度交互对比',
}: QuantizationPrecisionInteractiveProps) {
  assertMaxHues(['active', 'done', 'error']);

  const [scheme, setScheme] = useState<QuantSchemeId>('per-tensor-int8');
  const [amp, setAmp] = useState<number>(16);

  const res = useMemo(() => evaluateQuantization(scheme, amp), [scheme, amp]);

  const caption = useMemo(() => {
    const c3Str = res.c3Orig.toFixed(2);
    if (scheme === 'per-tensor-int8') {
      return `Per-Tensor INT8（离群倍数 ${amp}×，$c_3=${c3Str}$）：全局步长被迫拉宽至 $s=${(res.c3Orig / 127).toFixed(4)}$，正常通道中有 ${res.zeroCount}/7 个因 $|x|<s/2$ 截断归零，正常通道 SQNR 为 ${res.sqnrDb.toFixed(1)} dB。`;
    }
    if (scheme === 'per-group-int8') {
      return `Per-Group INT8（$g=128$，$c_3=${c3Str}$）：含离群点的 Group 0 刻度仍被拉宽，而 Group 1 独立定标为 $s_1=${(0.45 / 127).toFixed(4)}$，保住 $c_4\\text{–}c_7$ 精度并将整体正常通道 SQNR 推高至 ${res.sqnrDb.toFixed(1)} dB。`;
    }
    if (scheme === 'fp8-e4m3') {
      return `FP8 E4M3FN（$c_3=${c3Str}$）：4 bit 指数在接近 0 处排布高密度对数刻度，即使共用全局尺度也没有通道归零，正常通道 SQNR 维持在 ${res.sqnrDb.toFixed(1)} dB。`;
    }
    return `MXFP4（$c_3=${c3Str}$）：E2M1 仅有 7 个正幅值且 UE8M0 按 2 的幂次取整，含离群点的 Group 0 因 $s_0=${computeUe8m0Scale(Math.max(0.42, res.c3Orig)).scale}$ 导致小幅值归零，而隔离组 Group 1 守住主要数值轮廓。`;
  }, [amp, res, scheme]);

  return (
    <InteractiveFigure
      title={title}
      label="离群通道幅值与不同量化格式刻度精度交互对照"
      onReset={() => {
        setScheme('per-tensor-int8');
        setAmp(16);
      }}
      controls={
        <div className="wisp-step-meta" style={{ width: '100%' }}>
          <div className="wisp-step-meta__controls">
            <Segmented<QuantSchemeId>
              ariaLabel="选择量化格式与缩放粒度"
              value={scheme}
              onChange={setScheme}
              options={[
                { id: 'per-tensor-int8', label: 'Per-Tensor INT8' },
                { id: 'per-group-int8', label: 'Per-Group INT8 (g=128)' },
                { id: 'fp8-e4m3', label: 'FP8 E4M3' },
                { id: 'mxfp4', label: 'MXFP4' },
              ]}
            />
          </div>
          <Slider
            label="离群幅度"
            min={1}
            max={16}
            step={1}
            value={amp}
            valueText={`${amp}×`}
            onChange={setAmp}
          />
        </div>
      }
      caption={caption}
    >
      <QuantizationSvg res={res} amp={amp} />
    </InteractiveFigure>
  );
}

function QuantizationSvg({ res, amp }: { res: QuantizedResult; amp: number }) {
  const { hatch } = useSvgDefs();

  const plotLeft = 56;
  const plotRight = 432;
  const plotTop = 54;
  const plotBottom = 242;
  const plotH = plotBottom - plotTop;
  const yMax = 0.55;

  const valToY = (v: number) => plotBottom - (Math.min(yMax, Math.max(0, v)) / yMax) * plotH;

  const xPositions = [84, 134, 184, 248, 298, 348, 398];
  const barW = 28;
  const dividerX = 216;

  const g0DisplayGrid = useMemo(
    () => thinGridLevels(res.g0Levels, yMax, plotH),
    [res.g0Levels, plotH],
  );
  const g1DisplayGrid = useMemo(
    () => thinGridLevels(res.g1Levels, yMax, plotH),
    [res.g1Levels, plotH],
  );

  const yTicks = [0, 0.15, 0.3, 0.45, 0.55];
  const outlierRatio = Math.min(1, res.c3Orig / 14.0);
  const outlierQuantRatio = Math.min(1, res.c3Quant / 14.0);

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="不同量化格式与缩放粒度下的正常通道量化刻度与误差分布"
    >
      {/* Top Header */}
      <text x={18} y={22} className="wisp-svg-title">
        {res.schemeLabel}
      </text>
      <SvgTex x={682} y={20} width={330} height={24} anchor="end" size={12} text={res.scaleTex} />

      {/* Group Region Headers */}
      {res.isGrouped ? (
        <>
          <text x={134} y={44} textAnchor="middle" className="wisp-svg-note">
            Group 0（含离群 c3）
          </text>
          <text x={323} y={44} textAnchor="middle" className="wisp-svg-note">
            Group 1（独立尺度隔离）
          </text>
        </>
      ) : (
        <text x={244} y={44} textAnchor="middle" className="wisp-svg-note">
          常规通道精度窗口（0.00–0.55，共享全局尺度）
        </text>
      )}

      {/* Quantization Grid Levels */}
      {g0DisplayGrid.map((lv, i) => {
        const gy = valToY(lv);
        return (
          <line
            key={`g0-${i}`}
            x1={plotLeft}
            y1={0}
            x2={res.isGrouped ? dividerX - 4 : plotRight}
            y2={0}
            className="wisp-svg-glide"
            style={{ transform: `translateY(${gy}px)` }}
            stroke={toneStrokeVar('active')}
            strokeOpacity={g0DisplayGrid.length > 14 ? 0.2 : 0.36}
            strokeWidth={0.9}
            strokeDasharray={res.g0Levels.length <= 16 ? undefined : '2 2'}
          />
        );
      })}
      {res.isGrouped &&
        g1DisplayGrid.map((lv, i) => {
          const gy = valToY(lv);
          return (
            <line
              key={`g1-${i}`}
              x1={dividerX + 4}
              y1={0}
              x2={plotRight}
              y2={0}
              className="wisp-svg-glide"
              style={{ transform: `translateY(${gy}px)` }}
              stroke={toneStrokeVar('done')}
              strokeOpacity={g1DisplayGrid.length > 14 ? 0.22 : 0.4}
              strokeWidth={0.9}
              strokeDasharray={res.g1Levels.length <= 16 ? undefined : '2 2'}
            />
          );
        })}

      {/* Axes */}
      <line
        x1={plotLeft}
        y1={plotTop}
        x2={plotLeft}
        y2={plotBottom}
        stroke="var(--wisp-border)"
        strokeWidth={1.2}
      />
      <line
        x1={plotLeft}
        y1={plotBottom}
        x2={plotRight}
        y2={plotBottom}
        stroke="var(--wisp-border)"
        strokeWidth={1.2}
      />
      {yTicks.map((tk) => {
        const ty = valToY(tk);
        return (
          <g key={`ytk-${tk}`}>
            <line
              x1={plotLeft - 4}
              y1={ty}
              x2={plotLeft}
              y2={ty}
              stroke="var(--wisp-border)"
              strokeWidth={1}
            />
            <text
              x={plotLeft - 7}
              y={ty + 3.5}
              textAnchor="end"
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {tk.toFixed(2)}
            </text>
          </g>
        );
      })}

      {/* Group Divider */}
      {res.isGrouped && (
        <line
          x1={dividerX}
          y1={plotTop - 2}
          x2={dividerX}
          y2={plotBottom + 14}
          stroke="var(--wisp-border)"
          strokeWidth={1.2}
          strokeDasharray="4 3"
        />
      )}

      {/* Normal Channel Bars */}
      {res.normalItems.map((item, idx) => {
        const cx = xPositions[idx];
        const bx = cx - barW / 2;
        const yOrig = valToY(item.orig);
        const yQuant = valToY(item.quant);
        const origH = plotBottom - yOrig;
        const quantH = plotBottom - yQuant;
        const errTop = Math.min(yOrig, yQuant);
        const errH = Math.abs(yOrig - yQuant);

        return (
          <g key={item.id}>
            {item.zeroed ? (
              <>
                <rect
                  x={bx}
                  y={yOrig}
                  width={barW}
                  height={Math.max(4, origH)}
                  rx={2}
                  fill={hatch('error')}
                  stroke={toneStrokeVar('error')}
                  strokeWidth={1.3}
                />
                <text
                  x={cx}
                  y={Math.min(plotBottom - 4, yOrig - 4)}
                  textAnchor="middle"
                  className="wisp-svg-mono"
                  fill={toneStrokeVar('error')}
                >
                  0
                </text>
              </>
            ) : (
              <>
                <rect
                  x={bx}
                  y={yQuant}
                  width={barW}
                  height={Math.max(2, quantH)}
                  rx={2}
                  fill={toneFillVar('active')}
                  stroke={toneStrokeVar('active')}
                  strokeWidth={1.2}
                />
                {errH >= 2 && (
                  <rect
                    x={bx}
                    y={errTop}
                    width={barW}
                    height={errH}
                    rx={1}
                    fill={hatch('error')}
                    stroke={toneStrokeVar('error')}
                    strokeWidth={1}
                  />
                )}
                {item.err > 0.002 && (
                  <line
                    x1={bx - 3}
                    y1={yOrig}
                    x2={bx + barW + 3}
                    y2={yOrig}
                    stroke="var(--wisp-fg)"
                    strokeWidth={1.3}
                    strokeDasharray="3 2"
                  />
                )}
              </>
            )}
            <g
              className="wisp-svg-glide"
              style={{ transform: `translateY(${yQuant}px)` }}
              pointerEvents="none"
            >
              <circle
                cx={cx}
                cy={0}
                r={2.5}
                fill={item.zeroed ? toneStrokeVar('error') : toneStrokeVar('active')}
              />
            </g>
            <text
              x={cx}
              y={plotBottom + 16}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill="var(--wisp-fg)"
            >
              {item.id}
            </text>
          </g>
        );
      })}

      {/* Panel Separator */}
      <line x1={448} y1={48} x2={448} y2={256} stroke="var(--wisp-border)" strokeWidth={1} />

      {/* Right Panel: Outlier c3 + Metrics */}
      <text x={464} y={58} className="wisp-svg-lbl">
        {`离群通道 c3（${amp}×）`}
      </text>
      <text
        x={682}
        y={58}
        textAnchor="end"
        className="wisp-svg-mono"
        fill={amp >= 8 ? toneStrokeVar('error') : 'var(--wisp-fg)'}
      >
        {`${res.c3Orig.toFixed(2)} → ${res.c3Quant.toFixed(2)}`}
      </text>

      {/* Outlier Bar (0..14 scale) */}
      <rect
        x={464}
        y={68}
        width={218}
        height={18}
        rx={3}
        fill="var(--wisp-bg)"
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      <rect
        x={464}
        y={68}
        width={Math.max(4, 218 * Math.min(outlierRatio, outlierQuantRatio))}
        height={18}
        rx={3}
        fill={toneFillVar(amp >= 8 ? 'error' : 'active')}
        stroke={toneStrokeVar(amp >= 8 ? 'error' : 'active')}
        strokeWidth={1.25}
      />
      {res.c3Err > 0.04 && (
        <rect
          x={464 + 218 * Math.min(outlierRatio, outlierQuantRatio)}
          y={68}
          width={Math.max(3, 218 * Math.abs(outlierRatio - outlierQuantRatio))}
          height={18}
          rx={2}
          fill={hatch('error')}
          stroke={toneStrokeVar('error')}
          strokeWidth={1.1}
        />
      )}
      <g
        className="wisp-svg-glide"
        style={{ transform: `translateX(${464 + 218 * outlierQuantRatio}px)` }}
        pointerEvents="none"
      >
        <line x1={0} y1={66} x2={0} y2={88} stroke="var(--wisp-fg)" strokeWidth={1.5} />
      </g>

      <SvgTex
        x={464}
        y={106}
        width={218}
        height={22}
        anchor="start"
        size={11.5}
        muted
        text={`$c_3 / c_{\\text{norm,max}} = ${(res.c3Orig / 0.45).toFixed(1)}\\times$`}
      />

      {/* SQNR & Zeroed VisualBars */}
      <VisualBar
        x={464}
        y={136}
        labelWidth={72}
        maxWidth={96}
        height={14}
        ratio={res.sqnrDb / 45}
        label="正常 SQNR"
        valueText={`${res.sqnrDb.toFixed(1)} dB`}
        tone={res.sqnrDb >= 28 ? 'done' : res.sqnrDb >= 16 ? 'active' : 'error'}
      />
      <VisualBar
        x={464}
        y={168}
        labelWidth={72}
        maxWidth={96}
        height={14}
        ratio={res.zeroCount / 7}
        label="归零通道"
        valueText={`${res.zeroCount} / 7`}
        tone={res.zeroCount > 0 ? 'error' : 'done'}
        hatched={res.zeroCount > 0}
      />

      {/* Dynamic Error Formula */}
      <SvgTex
        x={464}
        y={214}
        width={218}
        height={28}
        anchor="start"
        size={11.5}
        text={`$\\text{SQNR} = 10\\log_{10}\\frac{\\sum x^2}{\\sum (x-\\hat{x})^2}$`}
      />

      {/* Bottom Legend + Max Error */}
      <SvgLegend
        x={18}
        y={290}
        itemGap={132}
        items={[
          { label: '量化重建值', tone: 'active' },
          { label: '舍入/归零误差', tone: 'error', hatched: true },
          { label: '隔离高保真', tone: 'done' },
        ]}
      />
      <SvgTex
        x={682}
        y={295}
        width={220}
        height={22}
        anchor="end"
        size={11.5}
        tone={res.maxNormErr > 0.05 ? 'error' : 'done'}
        text={`$\\max |x_i - \\hat{x}_i| = ${res.maxNormErr.toFixed(4)}$`}
      />
    </SvgStage>
  );
}

export default QuantizationPrecisionInteractive;
