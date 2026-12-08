import { useMemo, useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  Slider,
  SvgStage,
  SvgTex,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  type AnyTone,
} from '@/interactive/kit';

const BATCH_STOPS = [1, 4, 16, 64, 128, 256, 512] as const;
const SEQLEN_STOPS = [1, 64, 256, 1024, 2048, 4096] as const;

const D_MODEL = 4096;
const D_FF = 11008;
const D_KV = 512;

export type HardwareChipId = 'h100' | '910b' | '950dt';
export type CvScheduleMode = 'serial' | 'overlap';

interface ChipSpec {
  id: HardwareChipId;
  label: string;
  shortLabel: string;
  bwGBs: number;
  peakTF: number;
  ridge: number;
  tone: AnyTone;
  dash?: string;
  labelOffsetY: number;
}

const CHIPS: readonly ChipSpec[] = [
  {
    id: 'h100',
    label: 'NVIDIA H100 / H800',
    shortLabel: 'H100',
    bwGBs: 3350,
    peakTF: 990,
    ridge: 990000 / 3350,
    tone: 'active',
    labelOffsetY: -8,
  },
  {
    id: '950dt',
    label: '昇腾 950DT (A5)',
    shortLabel: '950DT',
    bwGBs: 4000,
    peakTF: 500,
    ridge: 500000 / 4000,
    tone: 'done',
    dash: '2 3',
    labelOffsetY: -8,
  },
  {
    id: '910b',
    label: '昇腾 910B (A2)',
    shortLabel: '910B',
    bwGBs: 1600,
    peakTF: 320,
    ridge: 320000 / 1600,
    tone: 'done',
    dash: '6 3',
    labelOffsetY: 14,
  },
];

export interface RooflineState {
  batch: number;
  cvMode: CvScheduleMode;
  ai: number;
  h800Perf: number;
  npuPerf: number;
  formulaTex: string;
}

function computeLayerMetrics(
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

  const ctxTokens = seqLen <= 1 ? 0 : seqLen;
  const attnFlops = 4 * batch * ctxTokens * D_MODEL;
  const attnKvBytes = 4 * batch * ctxTokens * D_KV;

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

function buildStateFor(batch: number, cvMode: CvScheduleMode): RooflineState {
  const m = computeLayerMetrics(batch, 1);
  const h800Pct = ((m.h100Perf / 990) * 100).toFixed(1);
  const npuPct = ((m.p910bPerf / 320) * 100).toFixed(1);
  const cvSuffix =
    cvMode === 'overlap' ? '\\;(\\text{CV 重叠 }1.50\\times)' : '\\;(\\text{CV 串行})';
  return {
    batch,
    cvMode,
    ai: m.ai,
    h800Perf: m.h100Perf,
    npuPerf: m.p910bPerf,
    formulaTex: `$M=${batch}:\\; I=${m.ai.toFixed(1)}\\;\\text{FLOP/B},\\; \\text{H800 }${h800Pct}\\%,\\; \\text{910B }${npuPct}\\%${cvSuffix}$`,
  };
}

export function buildRooflineSteps(): Step<RooflineState>[] {
  assertMaxHues(['active', 'done', 'error']);
  return [
    {
      label: 'M=1 访存墙',
      state: buildStateFor(1, 'serial'),
      caption:
        '单请求 Decode ($M=1$) 算术强度 $I=1.0\\;\\text{FLOP/B}$，三款芯片均受限于 HBM 带宽斜坡。',
    },
    {
      label: 'M=64 斜坡攀升',
      state: buildStateFor(64, 'serial'),
      caption: '批大小增至 $M=64$，权重被 64 个 token 摊分复用，$I=62.9\\;\\text{FLOP/B}$。',
    },
    {
      label: 'M=256 拐点分化',
      state: buildStateFor(256, 'serial'),
      caption:
        '$M=256$ 时 $I=238.7$ 跨过昇腾 950DT ($125$) 与 910B ($200$) 拐点，率先触达算力平台。',
    },
    {
      label: 'M=512 算力封顶',
      state: buildStateFor(512, 'overlap'),
      caption:
        '$M=512$ 时全部芯片跨越拐点进入算力平台，启用异步 CV 流水将总跨度压至 $22.5\\;\\mu\\text{s}$。',
    },
  ];
}

// Log-log plot inside SvgStage viewBox="0 0 700 320" (x in [16, 684])
const PLOT_X = 64;
const PLOT_Y = 30;
const PLOT_W = 604;
const PLOT_H = 210;
const LOG_X_MIN = Math.log2(0.5);
const LOG_X_MAX = Math.log2(1024);
const LOG_Y_MIN = Math.log2(1);
const LOG_Y_MAX = Math.log2(2048);

function mapX(ai: number): number {
  const lx = Math.max(LOG_X_MIN, Math.min(LOG_X_MAX, Math.log2(Math.max(0.5, ai))));
  return PLOT_X + ((lx - LOG_X_MIN) / (LOG_X_MAX - LOG_X_MIN)) * PLOT_W;
}

function mapY(perf: number): number {
  const ly = Math.max(LOG_Y_MIN, Math.min(LOG_Y_MAX, Math.log2(Math.max(1, perf))));
  return PLOT_Y + PLOT_H - ((ly - LOG_Y_MIN) / (LOG_Y_MAX - LOG_Y_MIN)) * PLOT_H;
}

const X_TICKS = [1, 4, 16, 64, 256, 1024] as const;
const Y_TICKS = [4, 16, 64, 256, 1024] as const;

export default function RooflineInteractive({
  title = '图 6：双硬件对数 Roofline 拐点、Decode/Prefill 状态迁移与 Cube/Vector 重叠',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);
  const [chipId, setChipId] = useState<HardwareChipId>('910b');
  const [batchIdx, setBatchIdx] = useState(5);
  const [seqIdx, setSeqIdx] = useState(0);
  const [cvMode, setCvMode] = useState<CvScheduleMode>('overlap');

  const batch = BATCH_STOPS[batchIdx] ?? 256;
  const seqLen = SEQLEN_STOPS[seqIdx] ?? 1;
  const metrics = useMemo(() => computeLayerMetrics(batch, seqLen), [batch, seqLen]);
  const activeChip = CHIPS.find((c) => c.id === chipId) ?? CHIPS[2];

  const perfMap: Record<HardwareChipId, number> = {
    h100: metrics.h100Perf,
    '910b': metrics.p910bPerf,
    '950dt': metrics.p950dtPerf,
  };
  const activePerf = perfMap[chipId];
  const activeUtil = activePerf / activeChip.peakTF;
  const isComputeBound = metrics.ai >= activeChip.ridge;

  const caption = useMemo(() => {
    const seqNote =
      seqLen <= 1
        ? '权重复用推升算术强度'
        : `上下文 $S=${seqLen}$ 引入 KV 读写，将算术强度拉回 $I=${metrics.ai.toFixed(1)}\\;\\text{FLOP/B}$`;
    const regimeNote = isComputeBound
      ? `${activeChip.label} 已跨过拐点 $I^*=${Number(activeChip.ridge.toFixed(1))}$，触达 $${activeChip.peakTF}\\;\\text{TF}$ 算力封顶。`
      : `${activeChip.label} 仍位于带宽斜坡（$${(activeUtil * 100).toFixed(1)}\\%$ 峰值），受限于 $${activeChip.bwGBs}\\;\\text{GB/s}$ HBM 带宽。`;
    const cvNote =
      cvMode === 'overlap'
        ? '启用 Cube/Vector 异步重叠可将两块执行跨度由 $27.0\\;\\mu\\text{s}$ 压至 $22.5\\;\\mu\\text{s}$（$1.50\\times$ 提速）。'
        : 'Cube/Vector 串行基线耗时 $27.0\\;\\mu\\text{s}$，含 $13.5\\;\\mu\\text{s}$ 交替停等空泡。';
    return `当前 $M=${batch}$、${seqNote}：${regimeNote}${cvNote}`;
  }, [activeChip, activeUtil, batch, cvMode, isComputeBound, metrics.ai, seqLen]);

  return (
    <InteractiveFigure
      title={title}
      label="双硬件对数 Roofline 曲线与拐点交互"
      onReset={() => {
        setChipId('910b');
        setBatchIdx(5);
        setSeqIdx(0);
        setCvMode('overlap');
      }}
      headerExtra={
        <Segmented
          ariaLabel="选择聚焦芯片"
          value={chipId}
          onChange={setChipId}
          options={[
            { id: 'h100', label: 'H100' },
            { id: '910b', label: '昇腾 910B' },
            { id: '950dt', label: '昇腾 950DT' },
          ]}
        />
      }
      controls={
        <div className="wisp-step-meta" style={{ width: '100%' }}>
          <div className="wisp-step-meta__controls">
            <Slider
              label="Batch M"
              min={0}
              max={BATCH_STOPS.length - 1}
              step={1}
              value={batchIdx}
              valueText={`M=${batch}`}
              onChange={setBatchIdx}
            />
            <Slider
              label="上下文 S"
              min={0}
              max={SEQLEN_STOPS.length - 1}
              step={1}
              value={seqIdx}
              valueText={seqLen <= 1 ? '1 (纯 FFN)' : `${seqLen}`}
              onChange={setSeqIdx}
            />
          </div>
          <Segmented
            ariaLabel="Cube 与 Vector 调度模式"
            value={cvMode}
            onChange={setCvMode}
            options={[
              { id: 'serial', label: 'CV 串行 (27.0 μs)' },
              { id: 'overlap', label: 'CV 重叠 (22.5 μs)' },
            ]}
          />
        </div>
      }
      caption={caption}
    >
      <RooflineSvgCanvas
        chipId={chipId}
        onSelectChip={setChipId}
        ai={metrics.ai}
        perfMap={perfMap}
        activeChip={activeChip}
        activePerf={activePerf}
        activeUtil={activeUtil}
        isComputeBound={isComputeBound}
      />
    </InteractiveFigure>
  );
}

function RooflineSvgCanvas({
  chipId,
  onSelectChip,
  ai,
  perfMap,
  activeChip,
  activePerf,
  activeUtil,
  isComputeBound,
}: {
  chipId: HardwareChipId;
  onSelectChip: (id: HardwareChipId) => void;
  ai: number;
  perfMap: Record<HardwareChipId, number>;
  activeChip: ChipSpec;
  activePerf: number;
  activeUtil: number;
  isComputeBound: boolean;
}) {
  const opX = mapX(ai);
  const opY = mapY(activePerf);
  const ridgeX = mapX(activeChip.ridge);
  const opLabelLeft = opX > PLOT_X + PLOT_W - 150;

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="NVIDIA H100 与昇腾 910B 950DT 对数 Roofline 曲线与拐点对比图"
    >
      {/* Clean axes */}
      <line
        x1={PLOT_X}
        y1={PLOT_Y}
        x2={PLOT_X}
        y2={PLOT_Y + PLOT_H}
        stroke="var(--wisp-border)"
        strokeWidth={1.2}
      />
      <line
        x1={PLOT_X}
        y1={PLOT_Y + PLOT_H}
        x2={PLOT_X + PLOT_W}
        y2={PLOT_Y + PLOT_H}
        stroke="var(--wisp-border)"
        strokeWidth={1.2}
      />

      {/* Light grid lines & ticks */}
      {X_TICKS.map((tk) => {
        const tx = mapX(tk);
        return (
          <g key={`xt-${tk}`}>
            <line
              x1={tx}
              y1={PLOT_Y}
              x2={tx}
              y2={PLOT_Y + PLOT_H}
              stroke="var(--wisp-border)"
              strokeWidth={0.7}
              strokeDasharray="2 4"
              opacity={0.55}
            />
            <text
              x={tx}
              y={PLOT_Y + PLOT_H + 15}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {String(tk)}
            </text>
          </g>
        );
      })}
      {Y_TICKS.map((tk) => {
        const ty = mapY(tk);
        return (
          <g key={`yt-${tk}`}>
            <line
              x1={PLOT_X}
              y1={ty}
              x2={PLOT_X + PLOT_W}
              y2={ty}
              stroke="var(--wisp-border)"
              strokeWidth={0.7}
              strokeDasharray="2 4"
              opacity={0.55}
            />
            <text
              x={PLOT_X - 8}
              y={ty + 4}
              textAnchor="end"
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {String(tk)}
            </text>
          </g>
        );
      })}

      {/* Axis labels via SvgTex */}
      <SvgTex
        x={PLOT_X}
        y={14}
        width={150}
        height={22}
        anchor="start"
        text="吞吐 $P$ (TFLOPS)"
        muted
        size={12}
      />
      <SvgTex
        x={PLOT_X + PLOT_W / 2}
        y={272}
        width={220}
        height={22}
        text="算术强度 $I$ (FLOP/B)"
        muted
        size={12}
      />

      {/* Regime annotations (highlight active bottleneck regime gently) */}
      <g>
        {!isComputeBound && (
          <circle cx={PLOT_X + 6} cy={PLOT_Y + 14} r={3} fill={toneStrokeVar('active')} />
        )}
        <SvgTex
          x={PLOT_X + 12}
          y={PLOT_Y + 14}
          width={140}
          height={22}
          anchor="start"
          text="带宽斜坡 $I < I^*$"
          tone="active"
          size={11.5}
        />
      </g>
      <g>
        {isComputeBound && (
          <circle cx={PLOT_X + PLOT_W - 118} cy={PLOT_Y + 14} r={3} fill={toneStrokeVar('done')} />
        )}
        <SvgTex
          x={PLOT_X + PLOT_W - 6}
          y={PLOT_Y + 14}
          width={150}
          height={22}
          anchor="end"
          text="算力平台 $P_{\text{peak}}$"
          tone="done"
          size={11.5}
        />
      </g>

      {/* Roofline curves for all 3 chips */}
      {CHIPS.map((c) => {
        const isSel = c.id === chipId;
        const x0 = mapX(0.5);
        const y0 = mapY(Math.min(c.peakTF, (0.5 * c.bwGBs) / 1000));
        const xK = mapX(c.ridge);
        const yK = mapY(c.peakTF);
        const x1 = mapX(1024);
        const d = `M ${x0} ${y0} L ${xK} ${yK} L ${x1} ${yK}`;
        return (
          <InteractiveCell
            key={c.id}
            label={`切换芯片 ${c.label}`}
            active={isSel}
            onActivate={() => onSelectChip(c.id)}
          >
            <g className="wisp-svg-fade" opacity={isSel ? 1 : 0.42}>
              <path
                d={d}
                fill="none"
                stroke={toneStrokeVar(c.tone)}
                strokeWidth={isSel ? 2.6 : 1.5}
                strokeDasharray={c.dash}
                strokeLinejoin="round"
              />
              <circle
                cx={xK}
                cy={yK}
                r={isSel ? 4.5 : 3}
                fill="var(--wisp-bg)"
                stroke={toneStrokeVar(c.tone)}
                strokeWidth={1.8}
              />
              <text
                x={x1 - 4}
                y={yK + c.labelOffsetY}
                textAnchor="end"
                className="wisp-svg-mono"
                fill={toneStrokeVar(c.tone)}
              >
                {`${c.shortLabel} (${c.peakTF} TF)`}
              </text>
            </g>
          </InteractiveCell>
        );
      })}

      {/* Vertical ridge line & SvgTex ridge label (glides smoothly on chip switch) */}
      <g className="wisp-svg-glide" style={{ transform: `translateX(${ridgeX}px)` }}>
        <line
          x1={0}
          y1={PLOT_Y}
          x2={0}
          y2={PLOT_Y + PLOT_H}
          stroke={toneStrokeVar(activeChip.tone)}
          strokeWidth={1.2}
          strokeDasharray="4 3"
        />
        <SvgTex
          x={0}
          y={14}
          width={120}
          height={22}
          tex={`I^* = ${Number(activeChip.ridge.toFixed(1))}`}
          tone={activeChip.tone}
          size={12}
        />
      </g>

      {/* Operating point crosshairs */}
      <g className="wisp-svg-glide" style={{ transform: `translateX(${opX}px)` }}>
        <line
          x1={0}
          y1={opY}
          x2={0}
          y2={PLOT_Y + PLOT_H}
          stroke="var(--wisp-fg)"
          strokeWidth={1.1}
          strokeDasharray="3 2"
          opacity={0.75}
        />
      </g>
      <g className="wisp-svg-glide" style={{ transform: `translateY(${opY}px)` }}>
        <line
          x1={PLOT_X}
          y1={0}
          x2={opX}
          y2={0}
          stroke="var(--wisp-fg)"
          strokeWidth={1.1}
          strokeDasharray="3 2"
          opacity={0.75}
        />
      </g>

      {/* Secondary dots on non-selected chips */}
      {CHIPS.filter((c) => c.id !== chipId).map((c) => (
        <g
          key={`ghost-${c.id}`}
          className="wisp-svg-glide"
          style={{ transform: `translate(${opX}px, ${mapY(perfMap[c.id])}px)` }}
        >
          <circle
            cx={0}
            cy={0}
            r={3.5}
            fill="var(--wisp-bg)"
            stroke={toneStrokeVar(c.tone)}
            strokeWidth={1.5}
            opacity={0.75}
          />
        </g>
      ))}

      {/* Active operating point + halo + SvgTex readout */}
      <g className="wisp-svg-glide" style={{ transform: `translate(${opX}px, ${opY}px)` }}>
        <circle
          cx={0}
          cy={0}
          r={10.5}
          fill="none"
          stroke={toneStrokeVar(activeChip.tone)}
          strokeWidth={1.5}
          opacity={0.45}
          pointerEvents="none"
        />
        <circle
          cx={0}
          cy={0}
          r={6}
          fill={toneFillVar(activeChip.tone)}
          stroke={toneStrokeVar(activeChip.tone)}
          strokeWidth={2.4}
        />
      </g>
      <SvgTex
        x={opLabelLeft ? opX - 12 : opX + 12}
        y={Math.min(PLOT_Y + PLOT_H - 18, Math.max(PLOT_Y + 34, opY - 12))}
        width={148}
        height={22}
        anchor={opLabelLeft ? 'end' : 'start'}
        tex={`I=${ai.toFixed(1)},\\; P=${activePerf.toFixed(1)}\\,\\text{TF}`}
        tone={activeChip.tone}
        size={11.5}
      />

      {/* Bottom single VisualBar */}
      <VisualBar
        x={PLOT_X}
        y={294}
        labelWidth={92}
        maxWidth={380}
        ratio={activeUtil}
        label={`${activeChip.shortLabel} 利用率`}
        valueText={`${(activeUtil * 100).toFixed(1)}% (${activePerf.toFixed(1)} TF)`}
        tone={activeChip.tone}
      />
    </SvgStage>
  );
}
