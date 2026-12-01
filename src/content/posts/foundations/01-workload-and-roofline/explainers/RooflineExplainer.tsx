import * as Plot from '@observablehq/plot';
import { useMemo, useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
import {
  LabExplainer,
  PlotChart,
  Segmented,
  Slider,
  StatStrip,
  TimelineGantt,
  assertMaxHues,
  toneStrokeVar,
  type GanttLane,
} from '@/explainers/kit';

const BATCH_STOPS = [1, 4, 16, 64, 128, 256, 512] as const;

const D_MODEL = 4096;
const D_FF = 11008;
const H800_BW = 3350;
const H800_PEAK = 990;
const NPU_BW = 1600;
const NPU_PEAK = 320;

export type CvScheduleMode = 'serial' | 'overlap';

export interface RooflineState {
  batch: number;
  cvMode: CvScheduleMode;
  ai: number;
  h800Perf: number;
  npuPerf: number;
  formulaTex: string;
}

function computeSwigluMetrics(batch: number): { ai: number; h800Perf: number; npuPerf: number } {
  const weightElems = 3 * D_MODEL * D_FF;
  const actElemsPerTok = 4 * D_MODEL + 2 * D_FF;
  const ai = (3 * batch * D_MODEL * D_FF) / (weightElems + batch * actElemsPerTok);
  const h800Perf = Math.min(H800_PEAK, (ai * H800_BW) / 1000);
  const npuPerf = Math.min(NPU_PEAK, (ai * NPU_BW) / 1000);
  return { ai, h800Perf, npuPerf };
}

function buildCvTimeline(cvMode: CvScheduleMode): { lanes: GanttLane[]; totalTime: number } {
  if (cvMode === 'serial') {
    return {
      totalTime: 27,
      lanes: [
        {
          id: 'cube',
          title: 'Cube Unit',
          subtitle: 'GEMM 矩阵乘',
          blocks: [
            { start: 0, dur: 9, label: 'Tile0 GEMM', tone: 'activation' },
            { start: 9, dur: 4.5, label: '空等 Vector', kind: 'bubble' },
            { start: 13.5, dur: 9, label: 'Tile1 GEMM', tone: 'activation' },
            { start: 22.5, dur: 4.5, label: '空等 Vector', kind: 'bubble' },
          ],
        },
        {
          id: 'vector',
          title: 'Vector Unit',
          subtitle: 'Norm / SiLU',
          blocks: [
            { start: 0, dur: 9, label: '空等 Cube', kind: 'bubble' },
            { start: 9, dur: 4.5, label: 'Tile0 Vec', tone: 'highlight' },
            { start: 13.5, dur: 9, label: '空等 Cube', kind: 'bubble' },
            { start: 22.5, dur: 4.5, label: 'Tile1 Vec', tone: 'highlight' },
          ],
        },
      ],
    };
  }

  return {
    totalTime: 22.5,
    lanes: [
      {
        id: 'cube',
        title: 'Cube Unit',
        subtitle: 'GEMM 连续打满',
        blocks: [
          { start: 0, dur: 9, label: 'Tile0 GEMM', tone: 'activation', active: true },
          { start: 9, dur: 9, label: 'Tile1 GEMM', tone: 'activation', active: true },
        ],
      },
      {
        id: 'vector',
        title: 'Vector Unit',
        subtitle: '与下一块重叠',
        blocks: [
          { start: 9, dur: 4.5, label: 'Tile0 Vec', tone: 'highlight', active: true },
          { start: 13.5, dur: 4.5, label: '空等 Cube', kind: 'bubble' },
          { start: 18, dur: 4.5, label: 'Tile1 Vec', tone: 'highlight', active: true },
        ],
      },
    ],
  };
}

function buildStateFor(batch: number, cvMode: CvScheduleMode): RooflineState {
  const { ai, h800Perf, npuPerf } = computeSwigluMetrics(batch);
  const h800Pct = ((h800Perf / H800_PEAK) * 100).toFixed(1);
  const npuPct = ((npuPerf / NPU_PEAK) * 100).toFixed(1);
  const cvSuffix =
    cvMode === 'overlap' ? '\\;(\\text{CV 重叠 }1.50\\times)' : '\\;(\\text{CV 串行})';
  return {
    batch,
    cvMode,
    ai,
    h800Perf,
    npuPerf,
    formulaTex: `$M=${batch}:\\; I=${ai.toFixed(1)}\\;\\text{FLOP/B},\\; \\text{H800 }${h800Pct}\\%,\\; \\text{910B }${npuPct}\\%${cvSuffix}$`,
  };
}

export function buildRooflineSteps(): Step<RooflineState>[] {
  assertMaxHues(['active', 'activation', 'highlight']);
  return [
    {
      label: 'M=1 访存墙',
      state: buildStateFor(1, 'serial'),
      caption:
        '单请求 Decode ($M=1$) 算术强度 $I=1.0\\;\\text{FLOP/B}$，双平台受限于 HBM 带宽斜坡。',
    },
    {
      label: 'M=64 斜坡攀升',
      state: buildStateFor(64, 'serial'),
      caption: '批大小增至 $M=64$，权重被 64 个 token 摊分复用，$I=62.9\\;\\text{FLOP/B}$。',
    },
    {
      label: 'M=256 拐点分化',
      state: buildStateFor(256, 'serial'),
      caption: '$M=256$ 时 $I=238.7$ 落于 $200$ 与 $295.5$ 之间，昇腾 910B 率先触达算力平台。',
    },
    {
      label: 'M=512 算力封顶',
      state: buildStateFor(512, 'overlap'),
      caption:
        '$M=512$ 时双平台全部跨越拐点进入算力平台，启用异步 CV 流水将总跨度压至 $22.5\\;\\mu\\text{s}$。',
    },
  ];
}

const AI_SAMPLE_GRID = [0.5, 1, 2, 4, 8, 16, 32, 64, 128, 200, 295.5, 512, 1024];

export default function RooflineExplainer({
  title = '图 4：双硬件对数 Roofline 拐点、Decode/Prefill 状态迁移与 Cube/Vector 重叠',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'activation', 'highlight']);
  const [batchIdx, setBatchIdx] = useState(0);
  const [cvMode, setCvMode] = useState<CvScheduleMode>('serial');

  const batch = BATCH_STOPS[batchIdx] ?? 1;
  const { ai, h800Perf, npuPerf } = useMemo(() => computeSwigluMetrics(batch), [batch]);
  const timeline = useMemo(() => buildCvTimeline(cvMode), [cvMode]);

  const h800Bound = ai < 295.5 ? '带宽斜坡' : '算力平台';
  const npuBound = ai < 200.0 ? '带宽斜坡' : '算力平台';
  const regimeLabel = ai < 200 ? '双侧带宽墙' : ai < 295.5 ? '拐点分化区间' : '双侧算力墙';

  const formulaTex = `$M=${batch}:\\; I=${ai.toFixed(1)}\\;\\text{FLOP/B}\\;\\Longrightarrow\\;\\text{H800 }${h800Perf.toFixed(1)}\\text{ TF},\\;\\text{910B }${npuPerf.toFixed(1)}\\text{ TF}$`;

  const caption =
    ai < 200
      ? `当前并发 $M=${batch}$，SwiGLU 权重被 ${batch} 个 token 复用，算术强度 $I=${ai.toFixed(2)}\\;\\text{FLOP/B}$ 仍位于两道硬件拐点左侧，H800（${((h800Perf / H800_PEAK) * 100).toFixed(1)}%）与昇腾 910B 剖面（${((npuPerf / NPU_PEAK) * 100).toFixed(1)}%）均受限于 HBM 带宽；${cvMode === 'overlap' ? 'CV 流水重叠将两块执行跨度由 $27.0\\;\\mu\\text{s}$ 压至 $22.5\\;\\mu\\text{s}$。' : '当前为 CV 串行基线（$27.0\\;\\mu\\text{s}$），可切换流水重叠消除空等气泡。'}`
      : ai < 295.5
        ? `当前并发 $M=${batch}$，算术强度 $I=${ai.toFixed(2)}\\;\\text{FLOP/B}$ 落入 $200.0$ 与 $295.5$ 两道拐点之间：昇腾 910B 剖面率先跨过 $I^*=200$ 封顶 $320\\;\\text{TF}$，H800 仍在带宽斜坡运行于 ${h800Perf.toFixed(1)}\\;\\text{TF}$。`
        : `当前并发 $M=${batch}$，算术强度 $I=${ai.toFixed(2)}\\;\\text{FLOP/B}$ 超过双平台拐点，H800（$990\\;\\text{TF}$）与昇腾 910B 剖面（$320\\;\\text{TF}$）均稳定进入水平算力平台；${cvMode === 'overlap' ? '异步 CV 双流水把 Vector 归约掩盖在下一块 Cube GEMM 后，重叠区提速 $1.50\\times$。' : '建议切换到流水重叠观察 Cube 与 Vector 如何并行消除气泡。'}`;

  return (
    <LabExplainer
      title={title}
      label="对数 Roofline 曲线与 CV 流水重叠交互"
      formula={formulaTex}
      caption={caption}
      onReset={() => {
        setBatchIdx(0);
        setCvMode('serial');
      }}
      controls={
        <>
          <Slider
            label="并发规模 M"
            min={0}
            max={BATCH_STOPS.length - 1}
            step={1}
            value={batchIdx}
            valueText={`M = ${batch}`}
            onChange={setBatchIdx}
          />
          <Segmented
            ariaLabel="昇腾 Cube/Vector 调度模式"
            value={cvMode}
            onChange={setCvMode}
            options={[
              { id: 'serial', label: 'Cube/Vector 串行' },
              { id: 'overlap', label: '流水重叠' },
            ]}
          />
        </>
      }
    >
      <PlotChart
        height={240}
        ariaLabel="H800 与昇腾 910B 剖面对数 Roofline 曲线"
        deps={[ai, h800Perf, npuPerf]}
        build={() => {
          const h800Curve = AI_SAMPLE_GRID.map((x) => ({
            ai: x,
            perf: Math.min(H800_PEAK, (x * H800_BW) / 1000),
          }));
          const npuCurve = AI_SAMPLE_GRID.map((x) => ({
            ai: x,
            perf: Math.min(NPU_PEAK, (x * NPU_BW) / 1000),
          }));
          const activePts = [
            {
              ai,
              perf: h800Perf,
              label: `H800 ${h800Perf.toFixed(1)} TF`,
              tone: 'active' as const,
            },
            {
              ai,
              perf: npuPerf,
              label: `910B ${npuPerf.toFixed(1)} TF`,
              tone: 'activation' as const,
            },
          ];
          return {
            marginTop: 22,
            marginRight: 28,
            marginBottom: 38,
            marginLeft: 54,
            x: {
              type: 'log',
              domain: [0.5, 1024],
              ticks: [1, 4, 16, 64, 256, 1024],
              tickFormat: (d: number) => String(d),
              label: '算术强度 I (FLOP/Byte, 对数刻度)',
              grid: true,
            },
            y: {
              type: 'log',
              domain: [1, 2048],
              ticks: [1, 4, 16, 64, 256, 1024],
              tickFormat: (d: number) => String(d),
              label: '吞吐 (TFLOPS)',
              grid: true,
            },
            marks: [
              Plot.ruleX([200], {
                stroke: toneStrokeVar('activation'),
                strokeDasharray: '3,3',
                strokeOpacity: 0.6,
              }),
              Plot.ruleX([295.5], {
                stroke: toneStrokeVar('active'),
                strokeDasharray: '3,3',
                strokeOpacity: 0.6,
              }),
              Plot.ruleX([ai], {
                stroke: toneStrokeVar('highlight'),
                strokeWidth: 1.5,
                strokeDasharray: '4,2',
              }),
              Plot.line(h800Curve, {
                x: 'ai',
                y: 'perf',
                stroke: toneStrokeVar('active'),
                strokeWidth: 2,
              }),
              Plot.line(npuCurve, {
                x: 'ai',
                y: 'perf',
                stroke: toneStrokeVar('activation'),
                strokeWidth: 2,
                strokeDasharray: '5,3',
              }),
              Plot.dot(activePts, {
                x: 'ai',
                y: 'perf',
                r: 5,
                fill: 'var(--wisp-bg)',
                stroke: (d: (typeof activePts)[number]) => toneStrokeVar(d.tone),
                strokeWidth: 2.5,
              }),
              Plot.text([activePts[0]], {
                x: 'ai',
                y: 'perf',
                text: 'label',
                dx: ai < 200 ? 10 : -10,
                dy: -12,
                textAnchor: ai < 200 ? 'start' : 'end',
                fill: toneStrokeVar('active'),
                fontWeight: 600,
              }),
              Plot.text([activePts[1]], {
                x: 'ai',
                y: 'perf',
                text: 'label',
                dx: ai < 200 ? 10 : -10,
                dy: 14,
                textAnchor: ai < 200 ? 'start' : 'end',
                fill: toneStrokeVar('activation'),
                fontWeight: 600,
              }),
            ],
          };
        }}
      />

      <TimelineGantt
        title={
          cvMode === 'overlap'
            ? '昇腾 Cube + Vector 异步 CV 重叠流水线（重叠区提速 $1.50\\times$，跨度 $22.5\\;\\mu\\text{s}$）'
            : '昇腾 Cube + Vector 串行等待基线（两块分块共 $27.0\\;\\mu\\text{s}$）'
        }
        lanes={timeline.lanes}
        totalTime={27}
        unit="μs"
        ticks={[0, 9, 13.5, 18, 22.5, 27]}
        markerAt={timeline.totalTime}
        markerLabel={`跨度 ${timeline.totalTime} μs`}
      />

      <StatStrip
        items={[
          { label: '当前工况', value: regimeLabel, tone: 'highlight' },
          { label: '算术强度 $I$', value: ai, suffix: ' FLOP/B', decimals: 2, tone: 'neutral' },
          {
            label: `H800 (${h800Bound})`,
            value: h800Perf,
            suffix: ' TF',
            decimals: 1,
            tone: 'active',
          },
          {
            label: `910B (${npuBound})`,
            value: npuPerf,
            suffix: ' TF',
            decimals: 1,
            tone: 'activation',
          },
        ]}
      />
    </LabExplainer>
  );
}
