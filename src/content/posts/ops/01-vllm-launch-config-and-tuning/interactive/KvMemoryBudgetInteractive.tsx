import { useState } from 'react';
import {
  InteractiveCell,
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
  type AnyTone,
} from '@/interactive/kit';

type MaxLenId = '8192' | '32768' | '131072';
type TpId = '1' | '2' | '4' | '8';
type SegmentId = 'weights' | 'act' | 'kv' | 'margin';

const HBM_GIB = 80;
const GIB = 1024 ** 3;
const KIB = 1024;
const TOTAL_WEIGHTS_GIB = 132.0;
const ACT_CG_GIB = 5.0;
const LAYERS = 80;
const KV_HEADS = 8;
const HEAD_DIM = 128;
const KV_BYTES = 2;
const BLOCK_SIZE = 64;

const MAX_LEN_LABELS: Record<MaxLenId, string> = {
  '8192': '8K',
  '32768': '32K',
  '131072': '128K',
};

interface MemoryStats {
  util: number;
  maxLen: number;
  maxLenShort: string;
  tp: number;
  budgetGib: number;
  unreservedGib: number;
  weightsGib: number;
  nonKvGib: number;
  kvGib: number;
  deficitGib: number;
  isOom: boolean;
  tokKib: number;
  blkMib: number;
  blocks: number;
  totalTokens: number;
  maxSeqs: number;
  fullSeqs: number;
  seqBlocks: number;
  seqGib: number;
}

function computeMemoryStats(util: number, maxLenId: MaxLenId, tpId: TpId): MemoryStats {
  const maxLen = Number(maxLenId);
  const tp = Number(tpId);
  const budgetGib = HBM_GIB * util;
  const unreservedGib = Math.max(0, HBM_GIB - budgetGib);
  const weightsGib = TOTAL_WEIGHTS_GIB / tp;
  const nonKvGib = weightsGib + ACT_CG_GIB;
  const availBytes = Math.max(0, Math.round(HBM_GIB * GIB * util) - Math.round(nonKvGib * GIB));
  const kvGib = availBytes / GIB;
  const deficitGib = Math.max(0, nonKvGib - budgetGib);
  const isOom = availBytes === 0;

  const bytesPerTok = LAYERS * (KV_HEADS / tp) * (2 * HEAD_DIM) * KV_BYTES;
  const blockBytes = BLOCK_SIZE * bytesPerTok;
  const blocks = Math.floor(availBytes / blockBytes);
  const totalTokens = blocks * BLOCK_SIZE;
  const maxSeqs = totalTokens / maxLen;
  const fullSeqs = Math.floor(maxSeqs);
  const seqBlocks = Math.ceil(maxLen / BLOCK_SIZE);
  const seqGib = (maxLen * bytesPerTok) / GIB;

  return {
    util,
    maxLen,
    maxLenShort: MAX_LEN_LABELS[maxLenId],
    tp,
    budgetGib,
    unreservedGib,
    weightsGib,
    nonKvGib,
    kvGib,
    deficitGib,
    isOom,
    tokKib: bytesPerTok / KIB,
    blkMib: blockBytes / (1024 * 1024),
    blocks,
    totalTokens,
    maxSeqs,
    fullSeqs,
    seqBlocks,
    seqGib,
  };
}

interface SegSpec {
  id: SegmentId;
  label: string;
  tone: AnyTone;
  gib: number;
  x: number;
  w: number;
  hatched?: boolean;
  dashed?: boolean;
  detail: string;
}

export default function KvMemoryBudgetInteractive({
  title = '图 4：80 GiB HBM 单卡显存水位切分与并发容量实时推演',
}: {
  title?: string;
}) {
  assertMaxHues(['violet', 'active', 'highlight']);

  const [util, setUtil] = useState(0.9);
  const [maxLenId, setMaxLenId] = useState<MaxLenId>('32768');
  const [tpId, setTpId] = useState<TpId>('4');
  const [selSeg, setSelSeg] = useState<SegmentId | null>(null);
  const [hoverSeg, setHoverSeg] = useState<SegmentId | null>(null);

  const stats = computeMemoryStats(util, maxLenId, tpId);
  const activeSeg = hoverSeg ?? selSeg;

  const statusText = stats.isOom
    ? `OOM 缺口 ${stats.deficitGib.toFixed(1)} GiB · 0 条并发`
    : `KV ${stats.kvGib.toFixed(1)} GiB · ${stats.blocks.toLocaleString()} 块 · ${stats.maxSeqs.toFixed(1)} 条`;

  const caption = stats.isOom
    ? `当前参数组合（$\\text{TP}=${stats.tp}$，$u=${stats.util.toFixed(2)}$，上限 $${stats.budgetGib.toFixed(1)}\\text{ GiB}$）触发显存不足：权重与激活图池合计 $${stats.nonKvGib.toFixed(1)}\\text{ GiB}$，超出配额 $${stats.deficitGib.toFixed(1)}\\text{ GiB}$，KV Cache 可用空间归零。请提高 TP 切分权重或调高显存水位。`
    : `以 Llama-3.1-70B BF16 部署在 80 GiB H800 为例（$\\text{TP}=${stats.tp}$，$u=${stats.util.toFixed(2)}$）：扣除单卡权重 $${stats.weightsGib.toFixed(1)}\\text{ GiB}$ 与激活图池 $${ACT_CG_GIB.toFixed(1)}\\text{ GiB}$ 后，KV Cache 池余 $${stats.kvGib.toFixed(1)}\\text{ GiB}$（${stats.blocks.toLocaleString()} 块），按满长 ${stats.maxLenShort} 上下文计可支持 ${stats.maxSeqs.toFixed(1)} 条并发。`;

  return (
    <InteractiveFigure
      title={title}
      label="80 GiB HBM 单卡显存水位切分、KV Cache 块配额与并发上限交互推演"
      caption={caption}
      onReset={() => {
        setUtil(0.9);
        setMaxLenId('32768');
        setTpId('4');
        setSelSeg(null);
        setHoverSeg(null);
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换张量并行度 TP"
          value={tpId}
          onChange={setTpId}
          options={[
            { id: '1', label: 'TP=1' },
            { id: '2', label: 'TP=2' },
            { id: '4', label: 'TP=4' },
            { id: '8', label: 'TP=8' },
          ]}
        />
      }
      controls={
        <div className="wisp-step-meta" style={{ width: '100%' }}>
          <div className="wisp-step-meta__controls">
            <Slider
              label="gpu-memory-utilization"
              min={0.75}
              max={0.95}
              step={0.01}
              value={util}
              valueText={util.toFixed(2)}
              onChange={setUtil}
            />
            <Segmented
              ariaLabel="切换 max-model-len 上下文长度"
              value={maxLenId}
              onChange={setMaxLenId}
              options={[
                { id: '8192', label: '8K' },
                { id: '32768', label: '32K' },
                { id: '131072', label: '128K' },
              ]}
            />
          </div>
          <span className="wisp-play-status">{statusText}</span>
        </div>
      }
    >
      <KvBudgetSvgStage
        stats={stats}
        activeSeg={activeSeg}
        onToggleSeg={(id) => setSelSeg((prev) => (prev === id ? null : id))}
        onHoverSeg={setHoverSeg}
      />
    </InteractiveFigure>
  );
}

function KvBudgetSvgStage({
  stats,
  activeSeg,
  onToggleSeg,
  onHoverSeg,
}: {
  stats: MemoryStats;
  activeSeg: SegmentId | null;
  onToggleSeg: (id: SegmentId) => void;
  onHoverSeg: (id: SegmentId | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const barX = 16;
  const barY = 56;
  const barW = 668;
  const barH = 50;
  const toW = (gib: number) => Math.max(0, Math.min(barW, (gib / HBM_GIB) * barW));

  const weightsRawW = toW(stats.weightsGib);
  const actCapGib = Math.max(0, Math.min(ACT_CG_GIB, HBM_GIB - stats.weightsGib));
  const actW = stats.weightsGib >= HBM_GIB ? 0 : toW(actCapGib);
  const kvW = stats.isOom ? 0 : toW(stats.kvGib);
  const marginX = barX + weightsRawW + actW + kvW;
  const marginW = Math.max(0, barX + barW - marginX);
  const budgetX = barX + stats.util * barW;

  const segments: SegSpec[] = [
    {
      id: 'weights',
      label: '模型权重',
      tone: 'violet',
      gib: stats.weightsGib,
      x: barX,
      w: weightsRawW,
      detail: `TP=${stats.tp} 单卡权重 ${stats.weightsGib.toFixed(1)} GiB`,
    },
    {
      id: 'act',
      label: '激活 / 图池',
      tone: 'highlight',
      gib: ACT_CG_GIB,
      x: barX + weightsRawW,
      w: actW,
      detail: `激活峰值与 CUDA Graph 池 ${ACT_CG_GIB.toFixed(1)} GiB`,
    },
    {
      id: 'kv',
      label: 'KV Cache 池',
      tone: 'active',
      gib: stats.kvGib,
      x: barX + weightsRawW + actW,
      w: kvW,
      detail: `${stats.blocks.toLocaleString()} 块 · ${stats.maxSeqs.toFixed(1)} 条 ${stats.maxLenShort}`,
    },
    {
      id: 'margin',
      label: '未申请余量',
      tone: 'slate',
      gib: stats.unreservedGib,
      x: marginX,
      w: marginW,
      hatched: true,
      dashed: true,
      detail: `驱动与通信保留余量 ${stats.unreservedGib.toFixed(1)} GiB`,
    },
  ];

  const focusedSeg = activeSeg ? segments.find((s) => s.id === activeSeg) : null;
  const seqPerCell = stats.maxSeqs <= 20 ? 1 : stats.maxSeqs <= 80 ? 4 : 10;

  return (
    <SvgStage
      width={700}
      height={310}
      ariaLabel="80 GiB HBM 单卡显存分布图与 KV Cache 并发序列容量推演"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={114}
        items={[
          { label: '模型权重', tone: 'violet' },
          { label: 'KV Cache 池', tone: 'active' },
          { label: '激活 / 图池', tone: 'highlight' },
          { label: '未申请余量', tone: 'slate', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={15.5}
        width={196}
        anchor="end"
        size={11.5}
        tone={stats.isOom ? 'highlight' : 'active'}
        tex={
          stats.isOom
            ? `\\text{溢出 } ${stats.deficitGib.toFixed(1)}\\text{ GiB}`
            : `80\\times ${stats.util.toFixed(2)} = ${stats.budgetGib.toFixed(1)}\\text{ GiB 上限}`
        }
      />

      {/* Section header above 80 GiB HBM Map */}
      <text x={16} y={44} className="wisp-svg-title">
        {`80 GiB HBM 单卡物理切分（TP=${stats.tp}）`}
      </text>
      <text x={684} y={44} textAnchor="end" className="wisp-svg-note">
        {focusedSeg ? focusedSeg.detail : '点击或悬停显存分区查看占用口径'}
      </text>

      {/* Base 80 GiB physical frame */}
      <rect
        x={barX}
        y={barY}
        width={barW}
        height={barH}
        rx={4}
        fill="var(--wisp-bg)"
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />

      {segments.map((seg) => {
        if (seg.w <= 0) return null;
        const isSel = activeSeg === seg.id;
        const isDimmed = activeSeg !== null && activeSeg !== seg.id;
        const innerW = Math.max(1, seg.w - 1);
        const textFitFull = seg.w >= 98 && !(seg.id === 'weights' && stats.weightsGib > HBM_GIB);
        const textFitCompact = seg.w >= 40 && !(seg.id === 'weights' && stats.weightsGib > HBM_GIB);
        const segTextColor = seg.tone === 'slate' ? 'var(--wisp-muted)' : toneStrokeVar(seg.tone);

        return (
          <InteractiveCell
            key={seg.id}
            label={`${seg.label}：${seg.gib.toFixed(1)} GiB`}
            active={isSel}
            onActivate={() => onToggleSeg(seg.id)}
            onHover={(h) => onHoverSeg(h ? seg.id : null)}
          >
            <g
              className="wisp-svg-glide"
              opacity={isDimmed ? 0.3 : 1}
              style={{ transform: `translateX(${seg.x}px)` }}
            >
              <rect
                x={0.5}
                y={barY + 1}
                width={innerW}
                height={barH - 2}
                rx={3}
                fill={seg.hatched ? hatch(seg.tone) : toneFillVar(seg.tone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(seg.tone)}
                strokeWidth={isSel ? 2 : 1.15}
                strokeDasharray={seg.dashed ? '3 2' : undefined}
              />
              {textFitFull ? (
                <>
                  <text
                    x={seg.w / 2}
                    y={barY + 21}
                    textAnchor="middle"
                    className="wisp-svg-lbl"
                    fill={segTextColor}
                  >
                    {seg.label}
                  </text>
                  <text
                    x={seg.w / 2}
                    y={barY + 38}
                    textAnchor="middle"
                    className="wisp-svg-mono"
                    fill={segTextColor}
                  >
                    {`${seg.gib.toFixed(1)} GiB`}
                  </text>
                </>
              ) : textFitCompact ? (
                <text
                  x={seg.w / 2}
                  y={barY + 29}
                  textAnchor="middle"
                  className="wisp-svg-mono"
                  fill={segTextColor}
                >
                  {`${seg.gib.toFixed(1)}G`}
                </text>
              ) : null}
            </g>
          </InteractiveCell>
        );
      })}

      {/* OOM overflow indicator when weights + act exceed budget */}
      {stats.isOom && (
        <g>
          <rect
            x={Math.min(barX + barW - 4, budgetX)}
            y={barY + 1}
            width={Math.max(
              4,
              Math.min(barX + barW, barX + toW(stats.nonKvGib)) -
                Math.min(barX + barW - 4, budgetX),
            )}
            height={barH - 2}
            rx={2}
            fill={hatch('highlight')}
            stroke={toneStrokeVar('highlight')}
            strokeWidth={1.6}
            strokeDasharray="3 2"
            pointerEvents="none"
          />
          {stats.weightsGib > HBM_GIB && (
            <g pointerEvents="none">
              <text
                x={barX + 14}
                y={barY + 21}
                textAnchor="start"
                className="wisp-svg-lbl"
                fill={toneStrokeVar('violet')}
              >
                模型权重
              </text>
              <text
                x={barX + 14}
                y={barY + 38}
                textAnchor="start"
                className="wisp-svg-mono"
                fill={toneStrokeVar('highlight')}
              >
                {`${stats.weightsGib.toFixed(1)} GiB > 80 GiB（溢出）`}
              </text>
            </g>
          )}
        </g>
      )}

      {/* gpu-memory-utilization watermark line & top pointer */}
      <g
        className="wisp-svg-glide"
        style={{ transform: `translateX(${budgetX}px)` }}
        pointerEvents="none"
      >
        <polygon points={`0,${barY - 1} -4,${barY - 6} 4,${barY - 6}`} fill="var(--wisp-fg)" />
        <line
          x1={0}
          y1={barY - 1}
          x2={0}
          y2={barY + barH + 5}
          stroke="var(--wisp-fg)"
          strokeWidth={1.5}
          strokeDasharray="3 2"
        />
      </g>

      {/* Scale ticks: 0, 20, 40, 60, 80 GiB */}
      {[0, 20, 40, 60, 80].map((gib) => {
        const tx = barX + (gib / HBM_GIB) * barW;
        const anchor = gib === 0 ? 'start' : gib === 80 ? 'end' : 'middle';
        return (
          <g key={`tick-${gib}`}>
            <line
              x1={tx}
              y1={barY + barH + 1}
              x2={tx}
              y2={barY + barH + 5}
              stroke="var(--wisp-border)"
              strokeWidth={1}
            />
            <text
              x={tx}
              y={barY + barH + 16}
              textAnchor={anchor}
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {gib === 80 ? '80 GiB' : `${gib}`}
            </text>
          </g>
        );
      })}

      {/* Bottom Left: Concurrent Sequence Capacity Grid + VisualBars */}
      <text x={16} y={150} className="wisp-svg-title">
        {`满长 ${stats.maxLenShort} 并发槽位（${stats.fullSeqs} 条整请求）`}
      </text>
      <text x={342} y={150} textAnchor="end" className="wisp-svg-note">
        {`每格 = ${seqPerCell} 条`}
      </text>

      {Array.from({ length: 20 }, (_, idx) => {
        const row = Math.floor(idx / 10);
        const col = idx % 10;
        const sx = 16 + col * 33;
        const sy = 160 + row * 26;
        const sw = 29;
        const sh = 21;
        const capStart = idx * seqPerCell;
        const capEnd = (idx + 1) * seqPerCell;
        const fillRatio = Math.max(0, Math.min(1, (stats.maxSeqs - capStart) / seqPerCell));
        const isFull = stats.maxSeqs >= capEnd;
        const isPartial = fillRatio > 0 && !isFull;

        return (
          <g key={`seq-slot-${idx}`}>
            <rect
              x={sx}
              y={sy}
              width={sw}
              height={sh}
              rx={3}
              fill={isFull ? toneFillVar('active') : 'var(--wisp-bg)'}
              stroke={isFull || isPartial ? toneStrokeVar('active') : 'var(--wisp-border)'}
              strokeWidth={isFull || isPartial ? 1.15 : 0.9}
              strokeDasharray={!isFull && !isPartial ? '2 2' : undefined}
              opacity={isFull || isPartial ? 1 : 0.45}
            />
            {isPartial && (
              <rect
                x={sx + 1}
                y={sy + 1}
                width={Math.max(2, (sw - 2) * fillRatio)}
                height={sh - 2}
                rx={2}
                fill={toneFillVar('active')}
              />
            )}
            <text
              x={sx + sw / 2}
              y={sy + 14}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={isFull || isPartial ? toneStrokeVar('active') : 'var(--wisp-muted)'}
              opacity={isFull || isPartial ? 1 : 0.65}
            >
              {isFull
                ? `${capEnd}`
                : isPartial
                  ? stats.maxSeqs >= 100
                    ? `${Math.floor(stats.maxSeqs)}`
                    : stats.maxSeqs.toFixed(1)
                  : `${capEnd}`}
            </text>
          </g>
        );
      })}

      <text x={16} y={224} className="wisp-svg-note">
        {`单条 ${stats.maxLenShort} 序列占 ${stats.seqBlocks} 块（${stats.seqGib.toFixed(2)} GiB），总块数 ${stats.blocks.toLocaleString()}`}
      </text>

      <VisualBar
        x={16}
        y={236}
        labelWidth={78}
        maxWidth={182}
        height={13}
        ratio={Math.min(1, stats.weightsGib / HBM_GIB)}
        label="模型权重"
        valueText={`${stats.weightsGib.toFixed(1)} GiB`}
        tone="violet"
      />
      <VisualBar
        x={16}
        y={257}
        labelWidth={78}
        maxWidth={182}
        height={13}
        ratio={stats.kvGib / HBM_GIB}
        label="KV Cache"
        valueText={`${stats.kvGib.toFixed(1)} GiB`}
        tone="active"
      />
      <VisualBar
        x={16}
        y={278}
        labelWidth={78}
        maxWidth={182}
        height={13}
        ratio={ACT_CG_GIB / HBM_GIB}
        label="激活 / 图池"
        valueText={`${ACT_CG_GIB.toFixed(1)} GiB`}
        tone="highlight"
      />

      {/* Bottom Right: Live SvgTex Concurrency Formula Card */}
      <rect
        x={364}
        y={138}
        width={320}
        height={160}
        rx={4}
        fill="var(--wisp-surface)"
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      <text x={376} y={155} className="wisp-svg-title">
        实时并发上限推导（Llama-3.1-70B BF16）
      </text>
      <line x1={364} y1={164} x2={684} y2={164} stroke="var(--wisp-border)" strokeWidth={1} />

      <SvgTex
        x={376}
        y={183}
        width={296}
        anchor="start"
        size={11.5}
        tone={stats.isOom ? 'highlight' : undefined}
        tex={
          stats.isOom
            ? `M_{\\text{non}} = ${stats.weightsGib.toFixed(1)} + ${ACT_CG_GIB.toFixed(1)} > ${stats.budgetGib.toFixed(1)}\\text{ GiB}`
            : `M_{\\text{kv}} = 80\\times ${stats.util.toFixed(2)} - (${stats.weightsGib.toFixed(1)}+${ACT_CG_GIB.toFixed(1)}) = ${stats.kvGib.toFixed(1)}\\text{ GiB}`
        }
      />
      <SvgTex
        x={376}
        y={211}
        width={296}
        anchor="start"
        size={11.5}
        tex={`B_{\\text{tok}} = 80\\cdot(8/${stats.tp})\\cdot 512 = ${stats.tokKib}\\text{ KiB},\\; B_{\\text{blk}} = ${stats.blkMib.toFixed(1)}\\text{ MiB}`}
      />
      <SvgTex
        x={376}
        y={239}
        width={296}
        anchor="start"
        size={11.5}
        tex={`N_{\\text{blk}} = ${stats.blocks.toLocaleString()} \\Rightarrow ${stats.totalTokens.toLocaleString()}\\text{ tok}\\;(\\text{bs}=64)`}
      />

      <rect
        x={372}
        y={257}
        width={304}
        height={32}
        rx={3}
        fill={toneFillVar(stats.isOom ? 'highlight' : 'active')}
        stroke={toneStrokeVar(stats.isOom ? 'highlight' : 'active')}
        strokeWidth={1.15}
      />
      <SvgTex
        x={524}
        y={273}
        width={292}
        anchor="middle"
        size={12}
        tone={stats.isOom ? 'highlight' : 'active'}
        tex={
          stats.isOom
            ? 'C_{\\max} = 0.0\\text{ 条（需增大 TP 或显存水位）}'
            : `C_{\\max} = ${stats.totalTokens.toLocaleString()} / ${stats.maxLen} = ${stats.maxSeqs.toFixed(1)}\\text{ 条并发}`
        }
      />
    </SvgStage>
  );
}
