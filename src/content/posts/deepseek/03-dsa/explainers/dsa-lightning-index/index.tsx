import { useMemo, useState } from 'react';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  Slider,
  SvgLegend,
  SvgStage,
  SvgTex,
  VisualBar,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  type AnyTone,
} from '@/explainers/kit';
import {
  HEAD0_DOT,
  HEAD1_DOT,
  INDEX_SCORES,
  RELU_HEAD0,
  RELU_HEAD1,
  buildDsaLightningIndexSteps,
} from './steps';

export { buildDsaLightningIndexSteps };

export interface DsaLightningIndexExplainerProps {
  title?: string;
}

type IndexViewMode = 'relu' | 'raw';

const MODE_OPTIONS = [
  { id: 'relu' as const, label: 'ReLU 截断' },
  { id: 'raw' as const, label: '原始点积' },
] as const;

const RANKED_SLOTS: readonly number[] = [3, 7, 1, 5, 2, 6, 0, 4];

export default function DsaLightningIndexExplainer({ title }: DsaLightningIndexExplainerProps) {
  const [mode, setMode] = useState<IndexViewMode>('relu');
  const [topK, setTopK] = useState<number>(3);
  const [selectedSlot, setSelectedSlot] = useState<number>(3);
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);

  const activeSlot = hoveredSlot ?? selectedSlot;
  const topKSet = useMemo(() => new Set(RANKED_SLOTS.slice(0, topK)), [topK]);
  const isRelu = mode === 'relu';

  const h0 = isRelu ? RELU_HEAD0[activeSlot] : HEAD0_DOT[activeSlot];
  const h1 = isRelu ? RELU_HEAD1[activeSlot] : HEAD1_DOT[activeSlot];
  const isGathered = topKSet.has(activeSlot);
  const readPct = ((topK / 8) * 100).toFixed(1);

  const caption = isRelu
    ? `ReLU 截负后按 $w=[1.0, 0.5]$ 线性求和得 $I_{7,s} = 1.0\\operatorname{ReLU}(h_0)+0.5\\operatorname{ReLU}(h_1)$；当前聚焦 $k_${activeSlot}$（$h_0=${h0.toFixed(1)},\\; h_1=${h1.toFixed(1)} \\Rightarrow I_{7,${activeSlot}}=${INDEX_SCORES[activeSlot].toFixed(1)}$，${isGathered ? '命中主注意力 Gather' : '低分跳过'}），Top-${topK} 共拉取 ${topK}/8 槽（${readPct}%）。`
    : `原始点积阶段保留负相关性（斜线虚框）：聚焦槽 $k_${activeSlot}$ 的双头原始点积为 $[${HEAD0_DOT[activeSlot].toFixed(1)}, ${HEAD1_DOT[activeSlot].toFixed(1)}]$，切回 ReLU 截断后负值直接归零并免去全局 Softmax。`;

  return (
    <InteractiveFigure
      title={title}
      label="DSA Lightning Indexer 打分与稀疏 Gather 舞台"
      wide
      headerExtra={
        <Segmented
          options={MODE_OPTIONS}
          value={mode}
          onChange={setMode}
          ariaLabel="切换原始点积与 ReLU 截断"
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <span className="wisp-tl-bar__hint">
              {`点击或悬停槽位 k₀..k₇ · 当前 k${activeSlot}: ${RELU_HEAD0[activeSlot].toFixed(1)} + 0.5×${RELU_HEAD1[activeSlot].toFixed(1)} = ${INDEX_SCORES[activeSlot].toFixed(1)}`}
            </span>
          </div>
          <div className="wisp-tl-bar__right">
            <Slider
              label="Top-K 选槽"
              min={2}
              max={8}
              step={1}
              value={topK}
              valueText={`${topK}/8 (${readPct}%)`}
              onChange={setTopK}
            />
          </div>
        </div>
      }
      onReset={() => {
        setMode('relu');
        setTopK(3);
        setSelectedSlot(3);
        setHoveredSlot(null);
      }}
      caption={caption}
    >
      <DsaSvgStage
        isRelu={isRelu}
        topK={topK}
        topKSet={topKSet}
        activeSlot={activeSlot}
        onSelectSlot={setSelectedSlot}
        onHoverSlot={setHoveredSlot}
      />
    </InteractiveFigure>
  );
}

function HeadPlotStrip({
  x,
  y,
  w,
  texTitle,
  rawVals,
  reluVals,
  isRelu,
  activeSlot,
  onSelectSlot,
  onHoverSlot,
}: {
  x: number;
  y: number;
  w: number;
  texTitle: string;
  rawVals: readonly number[];
  reluVals: readonly number[];
  isRelu: boolean;
  activeSlot: number;
  onSelectSlot: (idx: number) => void;
  onHoverSlot: (idx: number | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const vals = isRelu ? reluVals : rawVals;
  const baselineY = y + 68;
  const colW = w / 8;

  return (
    <g>
      <SvgTex x={x} y={y + 10} width={w} height={22} anchor="start" tex={texTitle} size={12} />
      <line
        x1={x}
        y1={baselineY}
        x2={x + w}
        y2={baselineY}
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />

      {vals.map((val, idx) => {
        const cx = x + idx * colW;
        const barW = Math.min(24, colW - 10);
        const bx = cx + (colW - barW) / 2;
        const isPos = val > 0;
        const isNeg = val < 0;
        const rawWasNeg = rawVals[idx] < 0;
        const isFocus = idx === activeSlot;

        const barH = isPos
          ? Math.max(4, Math.min(40, (val / 4.2) * 40))
          : isNeg
            ? Math.max(4, Math.min(20, (Math.abs(val) / 1.6) * 20))
            : 0;

        return (
          <InteractiveCell
            key={`h-bar-${idx}`}
            label={`槽位 k${idx} 打分 ${val.toFixed(1)}`}
            active={isFocus}
            onActivate={() => onSelectSlot(idx)}
            onHover={(h) => onHoverSlot(h ? idx : null)}
          >
            {isFocus && (
              <rect
                x={cx + 2}
                y={y + 22}
                width={colW - 4}
                height={70}
                rx={3}
                fill="var(--wisp-surface)"
                stroke="var(--wisp-accent)"
                strokeWidth={1.2}
                strokeDasharray="3 2"
              />
            )}
            {isPos && (
              <rect
                x={bx}
                y={baselineY - barH}
                width={barW}
                height={barH}
                rx={2}
                fill={toneFillVar('active')}
                stroke={toneStrokeVar('active')}
                strokeWidth={1.2}
              />
            )}
            {isNeg && (
              <rect
                x={bx}
                y={baselineY}
                width={barW}
                height={barH}
                rx={2}
                fill={hatch('error')}
                stroke={toneStrokeVar('error')}
                strokeWidth={1.2}
                strokeDasharray="2 2"
              />
            )}
            {isRelu && rawWasNeg && (
              <line
                x1={bx}
                y1={baselineY}
                x2={bx + barW}
                y2={baselineY}
                stroke={toneStrokeVar('error')}
                strokeWidth={1.8}
                strokeDasharray="2 2"
              />
            )}
            <SvgTex
              x={cx + colW / 2}
              y={y + 84}
              width={colW}
              height={16}
              tex={`k_{${idx}}`}
              tone={isFocus ? 'active' : undefined}
              muted={!isFocus}
              size={11}
            />
          </InteractiveCell>
        );
      })}
    </g>
  );
}

function DsaSvgStage({
  isRelu,
  topK,
  topKSet,
  activeSlot,
  onSelectSlot,
  onHoverSlot,
}: {
  isRelu: boolean;
  topK: number;
  topKSet: Set<number>;
  activeSlot: number;
  onSelectSlot: (idx: number) => void;
  onHoverSlot: (idx: number | null) => void;
}) {
  const { hatch } = useSvgDefs();
  // 8 slots across x in [16, 684]: step=84, w=76
  const slotX = (i: number) => 16 + i * 84;
  const slotCenter = (i: number) => slotX(i) + 38;
  const gatherHubX = 186;
  const gatherHubY = 272;
  const gatheredList = Array.from({ length: 8 }, (_, i) => i).filter((i) => topKSet.has(i));
  const readPct = ((topK / 8) * 100).toFixed(1);

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="DSA Lightning Indexer 双头打分、ReLU 加权汇总与稀疏 Gather 连线舞台"
    >
      {/* Top: 2 Indexer Head Plots (no outer gray boxes) */}
      <HeadPlotStrip
        x={16}
        y={10}
        w={316}
        texTitle="h_0 = q_{7,0}^I \cdot k_s^I,\; w_0 = 1.0"
        rawVals={HEAD0_DOT}
        reluVals={RELU_HEAD0}
        isRelu={isRelu}
        activeSlot={activeSlot}
        onSelectSlot={onSelectSlot}
        onHoverSlot={onHoverSlot}
      />
      <HeadPlotStrip
        x={368}
        y={10}
        w={316}
        texTitle="h_1 = q_{7,1}^I \cdot k_s^I,\; w_1 = 0.5"
        rawVals={HEAD1_DOT}
        reluVals={RELU_HEAD1}
        isRelu={isRelu}
        activeSlot={activeSlot}
        onSelectSlot={onSelectSlot}
        onHoverSlot={onHoverSlot}
      />

      {/* Middle: Weighted Index Score I_{7,s} */}
      <SvgTex
        x={16}
        y={128}
        width={290}
        height={24}
        anchor="start"
        tex="I_{7,s} = 1.0\,\mathrm{ReLU}(h_0) + 0.5\,\mathrm{ReLU}(h_1)"
        size={12}
      />
      <SvgLegend
        x={402}
        y={122}
        itemGap={94}
        items={[
          { label: 'Top-K', tone: 'done' },
          { label: '候选正分', tone: 'active' },
          { label: '截负跳过', tone: 'error', hatched: true },
        ]}
      />

      {INDEX_SCORES.map((score, idx) => {
        const sx = slotX(idx);
        const isSelected = topKSet.has(idx);
        const isFocus = idx === activeSlot;
        const barH = score > 0 ? Math.max(5, Math.min(30, (score / 5.4) * 30)) : 0;
        const tone: AnyTone = isSelected ? 'done' : score > 0 ? 'active' : 'error';

        return (
          <InteractiveCell
            key={`idx-slot-${idx}`}
            label={`索引槽 k${idx}，总分 ${score.toFixed(1)}，${isSelected ? 'Top-K 选中' : '未选中'}`}
            active={isFocus}
            onActivate={() => onSelectSlot(idx)}
            onHover={(h) => onHoverSlot(h ? idx : null)}
          >
            <rect
              x={sx}
              y={146}
              width={76}
              height={64}
              rx={4}
              fill={
                isSelected ? toneFillVar('done') : score === 0 ? hatch('error') : 'var(--wisp-bg)'
              }
              stroke={isFocus ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
              strokeWidth={isFocus ? 2.2 : isSelected ? 1.5 : 1}
              strokeDasharray={!isSelected ? '3 2' : undefined}
              opacity={!isSelected && !isFocus ? 0.62 : 1}
            />
            {barH > 0 && (
              <rect
                x={sx + 10}
                y={188 - barH}
                width={56}
                height={barH}
                rx={2}
                fill={toneStrokeVar(tone)}
                fillOpacity={0.24}
              />
            )}
            <text
              x={sx + 38}
              y={162}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={isSelected ? toneStrokeVar('done') : 'var(--wisp-fg)'}
            >
              {score.toFixed(1)}
            </text>
            <SvgTex
              x={sx + 38}
              y={199}
              width={68}
              height={18}
              tex={`k_{${idx}}${isSelected ? '^\\star' : ''}`}
              tone={isFocus ? 'active' : tone}
              size={12}
            />
          </InteractiveCell>
        );
      })}

      {/* Sparse Gather FlowPaths from Top-K slots -> Main MQA Gather Pool */}
      {INDEX_SCORES.map((_, idx) => {
        const isSelected = topKSet.has(idx);
        const isFocus = idx === activeSlot;
        if (!isSelected && !isFocus) return null;
        return (
          <FlowPath
            key={`gather-fp-${idx}`}
            d={`M ${slotCenter(idx)} 210 C ${slotCenter(idx)} 246, ${gatherHubX} 246, ${gatherHubX} ${gatherHubY}`}
            tone={isSelected ? 'done' : 'error'}
            flow={isSelected}
            dashed={!isSelected}
            strokeWidth={isFocus ? 2.2 : 1.4}
          />
        );
      })}

      {/* Bottom: Gather Pill + Single KV Read Ratio VisualBar */}
      <rect
        x={16}
        y={272}
        width={340}
        height={34}
        rx={4}
        fill={toneFillVar('done')}
        stroke={toneStrokeVar('done')}
        strokeWidth={1.3}
      />
      <SvgTex
        x={186}
        y={289}
        width={324}
        height={24}
        tex={`\\mathrm{Top\\text{-}}${topK}(I_{7,:}) \\to \\{${gatheredList.map((i) => `k_${i}`).join(',\\,')}\\}`}
        tone="done"
        size={12}
      />

      <VisualBar
        x={384}
        y={282}
        labelWidth={70}
        maxWidth={154}
        ratio={topK / 8}
        label="KV 读取率"
        valueText={`${topK}/8 (${readPct}%)`}
        tone={topK === 8 ? 'error' : 'done'}
        hatched={topK === 8}
      />
    </SvgStage>
  );
}
