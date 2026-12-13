import { useEffect, useRef, useState } from 'react';
import { InteractiveFigure, Slider, SvgStage, type Step } from '@/interactive/kit';
import { computeLayerMetrics } from './metrics';
import './roofline.css';

const BATCH_STOPS = [1, 4, 16, 64, 128, 256, 512] as const;
const SEQLEN_STOPS = [0, 64, 256, 1024, 2048, 4096] as const;

export type HardwareChipId = 'h100' | '910b' | '950dt';

interface ChipSpec {
  id: HardwareChipId;
  label: string;
  shortLabel: string;
  bwGBs: number;
  peakTF: number;
  ridge: number;
  dash?: string;
}

const CHIPS: readonly ChipSpec[] = [
  {
    id: 'h100',
    label: 'NVIDIA H100 / H800',
    shortLabel: 'H100',
    bwGBs: 3350,
    peakTF: 990,
    ridge: 990000 / 3350,
  },
  {
    id: '950dt',
    label: '昇腾 950DT (A5)',
    shortLabel: '950DT',
    bwGBs: 4000,
    peakTF: 500,
    ridge: 500000 / 4000,
    dash: '2 3',
  },
  {
    id: '910b',
    label: '昇腾 910B (A2)',
    shortLabel: '910B',
    bwGBs: 1600,
    peakTF: 320,
    ridge: 320000 / 1600,
    dash: '6 3',
  },
];

export interface RooflineState {
  batch: number;
  ai: number;
  h800Perf: number;
  npuPerf: number;
  formulaTex: string;
}

function buildStateFor(batch: number): RooflineState {
  const m = computeLayerMetrics(batch, 0);
  const h800Pct = ((m.h100Perf / 990) * 100).toFixed(1);
  const npuPct = ((m.p910bPerf / 320) * 100).toFixed(1);
  return {
    batch,
    ai: m.ai,
    h800Perf: m.h100Perf,
    npuPerf: m.p910bPerf,
    formulaTex: `$M=${batch}:\\; I=${m.ai.toFixed(1)}\\;\\text{FLOP/B},\\; \\text{H800 }${h800Pct}\\%,\\; \\text{910B }${npuPct}\\%$`,
  };
}

export function buildRooflineSteps(): Step<RooflineState>[] {
  return [
    {
      label: 'M=1 访存墙',
      state: buildStateFor(1),
      caption:
        '单请求 Decode ($M=1$) 算术强度 $I=1.0\\;\\text{FLOP/B}$，三款芯片均受限于 HBM 带宽斜坡。',
    },
    {
      label: 'M=64 斜坡攀升',
      state: buildStateFor(64),
      caption: '批大小增至 $M=64$，权重被 64 个 token 摊分复用，$I=62.9\\;\\text{FLOP/B}$。',
    },
    {
      label: 'M=256 拐点分化',
      state: buildStateFor(256),
      caption:
        '$M=256$ 时 $I=238.7$ 跨过昇腾 950DT ($125$) 与 910B ($200$) 拐点，率先触达算力平台。',
    },
    {
      label: 'M=512 算力封顶',
      state: buildStateFor(512),
      caption: '$M=512$ 时三款芯片都已达到各自的算力上限。',
    },
  ];
}

function Plot({ chip, ai, perf }: { chip: ChipSpec; ai: number; perf: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width)
        setWidth(Math.max(276, Math.min(760, Math.floor(entry.contentRect.width))));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const height = width < 480 ? 220 : 280;
  const left = 42,
    right = width - 22,
    top = 29,
    bottom = height - 46;
  const x = (v: number) => left + ((Math.log2(v) + 1) * (right - left)) / 11;
  const y = (v: number) => bottom - (Math.log2(v) * (bottom - top)) / 11;
  const tone = 'var(--wisp-accent)';
  return (
    <div ref={host} className="roof-plot">
      <SvgStage
        width={width}
        height={height}
        ariaLabel={`${chip.shortLabel}，算术强度 ${ai.toFixed(2)} FLOP/B，吞吐上限 ${perf.toFixed(2)} TFLOPS`}
      >
        <g fontSize={12} fill="var(--wisp-muted)">
          <text x={left} y={15}>
            吞吐上限 (TFLOPS)
          </text>
          <text x={right} y={15} textAnchor="end" fill={tone}>
            {chip.shortLabel}
          </text>
          {[1, 4, 16, 64, 256, 1024].map((v) => (
            <g key={v}>
              <path
                d={`M${left} ${y(v)} H${right}`}
                stroke="var(--wisp-border)"
                strokeWidth={0.8}
              />
              <text x={left - 8} y={y(v) + 4} textAnchor="end">
                {v}
              </text>
              <text x={x(v)} y={bottom + 17} textAnchor="middle">
                {v}
              </text>
            </g>
          ))}
          <text x={(left + right) / 2} y={height - 5} textAnchor="middle">
            算术强度 (FLOP/B)
          </text>
        </g>
        {CHIPS.filter((c) => c.id !== chip.id)
          .concat(chip)
          .map((c) => {
            const active = c.id === chip.id;
            const start = Math.max(0.5, 1000 / c.bwGBs);
            return (
              <path
                key={c.id}
                d={`M${x(start)} ${y((start * c.bwGBs) / 1000)} L${x(c.ridge)} ${y(c.peakTF)} H${right}`}
                stroke={active ? tone : 'var(--wisp-subtle)'}
                strokeDasharray={active ? undefined : (c.dash ?? '5 3')}
                strokeWidth={active ? 2.5 : 1.25}
                fill="none"
              />
            );
          })}
        <path
          d={`M${x(ai)} ${bottom} V${y(perf)} H${left}`}
          stroke={tone}
          strokeDasharray="3 4"
          fill="none"
        />
        <circle cx={x(ai)} cy={y(perf)} r={5} stroke="var(--wisp-bg)" strokeWidth={2} fill={tone} />
      </SvgStage>
    </div>
  );
}

export default function RooflineInteractive({
  title = '图 6：Roofline 瓶颈随批量和上下文变化',
}: {
  title?: string;
}) {
  const [chipId, setChipId] = useState<HardwareChipId>('910b');
  const [batchIdx, setBatchIdx] = useState(5);
  const [seqIdx, setSeqIdx] = useState(0);
  const batch = BATCH_STOPS[batchIdx];
  const seq = SEQLEN_STOPS[seqIdx];
  const { ai } = computeLayerMetrics(batch, seq);
  const chip = CHIPS.find((c) => c.id === chipId)!;
  const upper = (c: ChipSpec) => Math.min(c.peakTF, (ai * c.bwGBs) / 1000);
  const perf = upper(chip);
  const changed = chipId !== '910b' || batchIdx !== 5 || seqIdx !== 0;
  return (
    <InteractiveFigure
      title={title}
      caption={`${chip.shortLabel} 的拐点为 ${Number(chip.ridge.toFixed(1))} FLOP/B，当前${ai >= chip.ridge ? '已达算力上限' : '受带宽限制'}。`}
      controls={
        <div className="roof-inputs">
          <Slider
            label="批大小 M"
            min={0}
            max={BATCH_STOPS.length - 1}
            value={batchIdx}
            valueText={String(batch)}
            onChange={setBatchIdx}
          />
          <Slider
            label="上下文 S"
            min={0}
            max={SEQLEN_STOPS.length - 1}
            value={seqIdx}
            valueText={seq === 0 ? '纯 FFN' : String(seq)}
            onChange={setSeqIdx}
          />
          {changed && (
            <button
              type="button"
              className="roof-restore"
              onClick={() => {
                setChipId('910b');
                setBatchIdx(5);
                setSeqIdx(0);
              }}
            >
              恢复默认
            </button>
          )}
        </div>
      }
    >
      <Plot chip={chip} ai={ai} perf={perf} />
      <div className="roof-readout">
        <span>
          当前强度 <strong>{ai.toFixed(2)}</strong> FLOP/B
        </span>
        <span>
          峰值占比 <strong>{((100 * perf) / chip.peakTF).toFixed(1)}%</strong>
        </span>
      </div>
      <div className="roof-legend" role="group" aria-label="选择芯片，对比吞吐上限（TFLOPS）">
        {CHIPS.map((c) => (
          <button
            type="button"
            key={c.id}
            aria-pressed={chipId === c.id}
            onClick={() => setChipId(c.id)}
            title={c.label}
          >
            <span>{c.shortLabel}</span>
            <strong>{Number(upper(c).toFixed(2))}</strong>
          </button>
        ))}
      </div>
    </InteractiveFigure>
  );
}
