import { useRef, useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  SvgLegend,
  SvgStage,
  SvgTex,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  usePhaseSequence,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type PhysLayoutMode = 'lbhnc' | 'blhnc' | 'vmm' | 'noncontig';

export interface PhysLayoutStepState {
  mode: PhysLayoutMode;
  vmmPhase: 'warmup' | 'committed';
  formulaTex: string;
}

export function buildPhysicalMemoryLayoutSteps(): Step<PhysLayoutStepState>[] {
  assertMaxHues(['active', 'done', 'highlight']);
  return [
    {
      label: 'LBHNC 按层优先',
      state: {
        mode: 'lbhnc',
        vmmPhase: 'warmup',
        formulaTex: '$\\text{stride}(L_1, B_1) = 480\\text{ B}\\;(\\text{同层物理块连续})$',
      },
      caption: 'LBHNC 把 L 维放在最外层，同一层的全部物理块在显存池中连续排放。',
    },
    {
      label: 'BLHNC 按块优先',
      state: {
        mode: 'blhnc',
        vmmPhase: 'warmup',
        formulaTex: '$\\text{stride}(B_1, L_1) = 384\\text{ B}\\;(\\text{同块多组交错对齐})$',
      },
      caption: 'BLHNC 按物理块交错打包多层，天然适配异构混合模型共享同一显存池。',
    },
  ];
}

interface SliceSeg {
  id: string;
  layer: 0 | 1 | -1;
  blk: number;
  x: number;
  w: number;
  tone: AnyTone;
}

type CellCoord = { l: 0 | 1; b: number };

const SWEEP_ORDERS: Record<Exclude<PhysLayoutMode, 'vmm'>, readonly CellCoord[]> = {
  lbhnc: [
    { l: 0, b: 0 },
    { l: 0, b: 1 },
    { l: 0, b: 2 },
    { l: 0, b: 3 },
    { l: 1, b: 0 },
    { l: 1, b: 1 },
    { l: 1, b: 2 },
    { l: 1, b: 3 },
  ],
  blhnc: [
    { l: 0, b: 0 },
    { l: 1, b: 0 },
    { l: 0, b: 1 },
    { l: 1, b: 1 },
    { l: 0, b: 2 },
    { l: 1, b: 2 },
    { l: 0, b: 3 },
    { l: 1, b: 3 },
  ],
  noncontig: [
    { l: 0, b: 0 },
    { l: 1, b: 0 },
    { l: 0, b: 1 },
    { l: 1, b: 1 },
    { l: 0, b: 2 },
    { l: 1, b: 2 },
  ],
};

const TOUR_STAGES: readonly { mode: PhysLayoutMode; vmmPhase: 'warmup' | 'committed' }[] = [
  { mode: 'lbhnc', vmmPhase: 'warmup' },
  { mode: 'blhnc', vmmPhase: 'warmup' },
  { mode: 'vmm', vmmPhase: 'warmup' },
  { mode: 'vmm', vmmPhase: 'committed' },
  { mode: 'noncontig', vmmPhase: 'warmup' },
];

export default function PhysicalMemoryLayoutInteractive({
  title = '图 4：5D stride、CUDA VMM 与昇腾非连续物理显存池',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<PhysLayoutMode>('blhnc');
  const [vmmPhase, setVmmPhase] = useState<'warmup' | 'committed'>('warmup');
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);
  const [manualCell, setManualCell] = useState<CellCoord | null>(null);
  const [hoverCell, setHoverCell] = useState<CellCoord | null>(null);

  const isPinned = hoverCell !== null || manualCell !== null;
  const sweepOrder = mode === 'vmm' ? null : SWEEP_ORDERS[mode];
  const seqBeats = sweepOrder ? sweepOrder.length : 4;
  const seqBeatMs = mode === 'vmm' ? 1200 : mode === 'noncontig' ? 750 : 650;

  const seq = usePhaseSequence({
    beats: seqBeats,
    beatMs: seqBeatMs,
    holdMs: 2200,
    resetKey: `${mode}-${vmmPhase}`,
    autoPlay: true,
    paused: isPinned,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const curIdx = TOUR_STAGES.findIndex(
            (s) => s.mode === mode && (mode !== 'vmm' || s.vmmPhase === vmmPhase),
          );
          const nextStage =
            TOUR_STAGES[(Math.max(0, curIdx) + 1) % TOUR_STAGES.length] ?? TOUR_STAGES[0];
          setMode(nextStage.mode);
          setVmmPhase(nextStage.vmmPhase);
          setManualCell(null);
          setHoverCell(null);
        }
      : undefined,
  });

  const activeCell: CellCoord = isPinned
    ? (hoverCell ?? manualCell!)
    : sweepOrder
      ? (sweepOrder[seq.beat % sweepOrder.length] ?? sweepOrder[0])
      : { l: 1, b: 1 };
  const effBeat = isPinned ? seq.totalBeats - 1 : seq.beat;
  const lbhncOffset = activeCell.l * 4 * 96 + activeCell.b * 96;
  const blhncOffset = activeCell.b * 2 * 128 + activeCell.l * 128;
  const noncontigOffset = activeCell.b * 128 + activeCell.l * 48;
  const activeOffset =
    mode === 'lbhnc'
      ? lbhncOffset
      : mode === 'blhnc'
        ? blhncOffset
        : mode === 'noncontig'
          ? noncontigOffset
          : activeCell.b * 128;

  const caption =
    mode === 'lbhnc'
      ? `5D 连续 LBHNC（选中 $L_${activeCell.l}, B_${activeCell.b}$，偏移 $${lbhncOffset}\\text{ B}$）：L 维在最外层使同层物理块紧邻排列，$\\text{stride}(L_1,B_1)=480\\text{ B}$。`
      : mode === 'blhnc'
        ? `5D 交错 BLHNC（选中 $L_${activeCell.l}, B_${activeCell.b}$，偏移 $${blhncOffset}\\text{ B}$）：按物理块交错打包多层并对齐 128 B 页尾，支撑异构模型共享显存池。`
        : mode === 'vmm'
          ? `CUDA VMM 虚拟拼接（${vmmPhase === 'warmup' ? '预热仅提交 2 块' : '图捕获后原地 commit 6 块'}）：先保留连续虚址锁定基址指针，编译峰值过后再原地补页而免于重捕获静态图。`
          : `昇腾非连续跨步（选中 $L_${activeCell.l}, B_${activeCell.b}$，偏移 $${noncontigOffset}\\text{ B}$）：2 MiB 对齐显存池用 block_stride = 64 元素（128 B）零拷贝跨越 32 B 对齐缝隙。`;

  return (
    <InteractiveFigure
      title={title}
      label="5D stride 排布、CUDA VMM 动态提交与昇腾非连续跨步视图对比"
      caption={caption}
      figureRef={figureRef}
      demo={{
        playing: tourPlaying,
        onToggle: () => {
          setTourPlaying((prev) => {
            const next = !prev;
            if (next) seq.restart();
            return next;
          });
        },
        label: tourPlaying ? '停止跨阶段连播' : '跨阶段全程连播',
      }}
      onReset={() => {
        setTourPlaying(false);
        setMode('blhnc');
        setVmmPhase('warmup');
        setManualCell(null);
        setHoverCell(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换物理内存排布方式"
          value={mode}
          onChange={(next) => {
            setTourPlaying(false);
            setHoverCell(null);
            setManualCell(null);
            if (next === mode) seq.restart();
            else setMode(next);
          }}
          options={[
            { id: 'lbhnc', label: '5D 连续 (LBHNC)' },
            { id: 'blhnc', label: '5D 交错 (BLHNC)' },
            { id: 'vmm', label: 'CUDA VMM 虚拟拼接' },
            { id: 'noncontig', label: '昇腾非连续跨步' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            {mode === 'vmm' ? (
              <Segmented
                ariaLabel="切换 VMM 提交阶段"
                value={vmmPhase}
                onChange={(next) => {
                  setTourPlaying(false);
                  setHoverCell(null);
                  setManualCell(null);
                  if (next === vmmPhase) seq.restart();
                  else setVmmPhase(next);
                }}
                options={[
                  { id: 'warmup', label: '预热提交 2 块' },
                  { id: 'committed', label: '捕获后 commit 6 块' },
                ]}
              />
            ) : (
              <span className="wisp-tl-bar__hint">
                自动按 stride 顺序扫过 1D 显存池 · 悬停或点击切片定格追踪（再点恢复）
              </span>
            )}
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-play-status">
              {sweepOrder
                ? isPinned
                  ? `检视 L${activeCell.l}·B${activeCell.b} → ${activeOffset} B`
                  : `推进 ${seq.beat + 1}/${sweepOrder.length} · L${activeCell.l}·B${activeCell.b} → ${activeOffset} B`
                : `L${activeCell.l}·B${activeCell.b} → ${activeOffset} B`}
            </span>
          </div>
        </div>
      }
    >
      <MemoryStageSvg
        mode={mode}
        vmmPhase={vmmPhase}
        beat={effBeat}
        sweepOrder={sweepOrder}
        isPinned={isPinned}
        activeCell={activeCell}
        activeOffset={activeOffset}
        onSelectCell={(cell) => {
          setTourPlaying(false);
          setManualCell((prev) => (prev && prev.l === cell.l && prev.b === cell.b ? null : cell));
        }}
        onHoverCell={setHoverCell}
      />
    </InteractiveFigure>
  );
}

function MemoryStageSvg({
  mode,
  vmmPhase,
  beat,
  sweepOrder,
  isPinned,
  activeCell,
  activeOffset,
  onSelectCell,
  onHoverCell,
}: {
  mode: PhysLayoutMode;
  vmmPhase: 'warmup' | 'committed';
  beat: number;
  sweepOrder: readonly CellCoord[] | null;
  isPinned: boolean;
  activeCell: { l: 0 | 1; b: number };
  activeOffset: number;
  onSelectCell: (cell: { l: 0 | 1; b: number }) => void;
  onHoverCell: (cell: { l: 0 | 1; b: number } | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const lbhncSegs: SliceSeg[] = [
    ...[0, 1, 2, 3].map((b) => ({
      id: `l0b${b}`,
      layer: 0 as const,
      blk: b,
      x: 16 + b * 81,
      w: 77,
      tone: 'active' as AnyTone,
    })),
    ...[0, 1, 2, 3].map((b) => ({
      id: `l1b${b}`,
      layer: 1 as const,
      blk: b,
      x: 360 + b * 81,
      w: 77,
      tone: 'done' as AnyTone,
    })),
  ];

  const blhncSegs: SliceSeg[] = [];
  for (let b = 0; b < 4; b++) {
    const base = 16 + b * 169;
    blhncSegs.push(
      { id: `b${b}l0`, layer: 0, blk: b, x: base, w: 60, tone: 'active' },
      { id: `b${b}l1`, layer: 1, blk: b, x: base + 62, w: 60, tone: 'done' },
      { id: `b${b}pad`, layer: -1, blk: b, x: base + 124, w: 36, tone: 'neutral' },
    );
  }

  const activeSegs = mode === 'lbhnc' ? lbhncSegs : blhncSegs;
  const targetSeg = activeSegs.find((s) => s.layer === activeCell.l && s.blk === activeCell.b);

  const cellRect = (l: 0 | 1, b: number) => ({
    x: 64 + b * 156,
    y: l === 0 ? 58 : 100,
    w: 148,
    h: 34,
  });

  const selRect = cellRect(activeCell.l, activeCell.b);
  const srcX = selRect.x + selRect.w / 2;
  const srcY = selRect.y + selRect.h;

  const vmmBlockX = 16 + activeCell.b * 84 + 39;
  const ncBlockX = 16 + Math.min(2, activeCell.b) * 228 + 76;

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="5D 逻辑张量切片网格到 1D 物理显存池、CUDA VMM 与昇腾非连续跨步视图"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={114}
        items={[
          { label: 'Layer 0', tone: 'active' },
          { label: 'Layer 1 / 已映射', tone: 'done' },
          { label: '32B 间隙 / 未提交', tone: 'neutral', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={260}
        anchor="end"
        size={12}
        tone={mode === 'vmm' ? 'highlight' : activeCell.l === 0 ? 'active' : 'done'}
        tex={
          mode === 'lbhnc'
            ? `\\text{offset} = L\\cdot 384 + B\\cdot 96 = ${activeOffset}\\,\\text{B}`
            : mode === 'blhnc'
              ? `\\text{offset} = B\\cdot 256 + L\\cdot 128 = ${activeOffset}\\,\\text{B}`
              : mode === 'vmm'
                ? `\\text{committed} = ${vmmPhase === 'warmup' ? 2 : 6} / 8`
                : `\\text{offset} = B\\cdot 128 + L\\cdot 48 = ${activeOffset}\\,\\text{B}`
        }
      />

      {/* Upper Tier: 5D Logical Tensor Grid with SvgTex axis labels */}
      <text x={16} y={44} className="wisp-svg-title">
        5D [L, B, H, N, C]
      </text>
      {[0, 1, 2, 3].map((b) => (
        <SvgTex
          key={`col-${b}`}
          x={64 + b * 156 + 74}
          y={44}
          width={48}
          muted
          size={12}
          tex={`B_${b}`}
        />
      ))}

      {([0, 1] as const).map((l) => (
        <SvgTex
          key={`row-${l}`}
          x={32}
          y={l === 0 ? 75 : 117}
          width={36}
          size={12.5}
          tone={l === 0 ? 'active' : 'done'}
          tex={`L_${l}`}
        />
      ))}

      {([0, 1] as const).map((l) =>
        [0, 1, 2, 3].map((b) => {
          const r = cellRect(l, b);
          const isSel = activeCell.l === l && activeCell.b === b;
          const tone: AnyTone = l === 0 ? 'active' : 'done';
          const outOfRangeNc = mode === 'noncontig' && b === 3;

          return (
            <InteractiveCell
              key={`grid-${l}-${b}`}
              label={`逻辑切片 L${l} Block ${b}`}
              active={isSel}
              onActivate={() => onSelectCell({ l, b })}
              onHover={(h) => onHoverCell(h ? { l, b } : null)}
            >
              {isSel && (mode !== 'vmm' || beat === 0) && (
                <rect
                  x={r.x - 2.5}
                  y={r.y - 2.5}
                  width={r.w + 5}
                  height={r.h + 5}
                  rx={5}
                  fill="none"
                  stroke={toneStrokeVar(tone)}
                  strokeWidth={1.9}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={r.x}
                y={r.y}
                width={r.w}
                height={r.h}
                rx={3}
                fill={toneFillVar(tone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                strokeWidth={isSel ? 2.4 : 1.15}
                opacity={outOfRangeNc ? 0.42 : 1}
              />
              {isSel && (
                <SvgTex
                  x={r.x + r.w / 2}
                  y={r.y + r.h / 2}
                  width={120}
                  size={11.5}
                  tone={tone}
                  tex={`L_${l}\\cdot B_${b}\\;(96\\,\\text{B})`}
                />
              )}
            </InteractiveCell>
          );
        }),
      )}

      {/* Middle Corridor: Strided Mapping FlowPath */}
      {(mode === 'lbhnc' || mode === 'blhnc') && targetSeg && (
        <FlowPath
          d={`M ${srcX} ${srcY} C ${srcX} 166, ${targetSeg.x + targetSeg.w / 2} 166, ${targetSeg.x + targetSeg.w / 2} 202`}
          tone={activeCell.l === 0 ? 'active' : 'done'}
          active
          flow
          speed="fast"
          strokeWidth={2}
        />
      )}
      {mode === 'vmm' && (
        <FlowPath
          d={`M ${srcX} ${srcY} C ${srcX} 162, ${vmmBlockX} 162, ${vmmBlockX} 198`}
          tone="highlight"
          active={beat >= 1}
          dimmed={beat === 0}
          dashed={beat === 0}
          flow={beat >= 1}
          speed="fast"
          strokeWidth={beat >= 1 ? 2 : 1.2}
        />
      )}
      {mode === 'noncontig' && (
        <FlowPath
          d={`M ${srcX} ${srcY} C ${srcX} 162, ${ncBlockX} 162, ${ncBlockX} 200`}
          tone={activeCell.l === 0 ? 'active' : 'done'}
          active
          flow
          speed="fast"
          strokeWidth={2}
        />
      )}

      {/* Lower Tier: 1D Physical Backing Pool */}
      <g className="wisp-svg-fade" opacity={mode === 'vmm' && beat === 0 ? 0.42 : 1}>
        <text x={16} y={188} className="wisp-svg-title">
          1D HBM 缓冲区
        </text>
        <SvgTex
          x={684}
          y={186}
          width={240}
          anchor="end"
          muted
          size={11.5}
          text={
            mode === 'lbhnc'
              ? '$\\text{stride}(L_1,B_1)=480\\,\\text{B}$'
              : mode === 'blhnc'
                ? '$\\text{stride}(B_1,L_1)=384\\,\\text{B}$'
                : mode === 'vmm'
                  ? 'VA Base 恒定'
                  : '$\\text{block\\_stride}=64\\;(128\\,\\text{B})$'
          }
        />

        {(mode === 'lbhnc' || mode === 'blhnc') && (
          <>
            {activeSegs.map((seg) => {
              const isTarget = seg.layer === activeCell.l && seg.blk === activeCell.b;
              if (seg.layer < 0) {
                const padVisited = isPinned || beat >= seg.blk * 2;
                return (
                  <rect
                    key={seg.id}
                    x={seg.x}
                    y={202}
                    width={seg.w}
                    height={44}
                    rx={3}
                    fill={hatch('neutral')}
                    stroke="var(--wisp-border)"
                    strokeWidth={1}
                    strokeDasharray="3 2"
                    opacity={padVisited ? 1 : 0.32}
                  />
                );
              }
              const layer: 0 | 1 = seg.layer === 0 ? 0 : 1;
              const orderIdx = sweepOrder
                ? sweepOrder.findIndex((c) => c.l === layer && c.b === seg.blk)
                : -1;
              const isVisited = isPinned || (orderIdx >= 0 && orderIdx <= beat);
              return (
                <InteractiveCell
                  key={seg.id}
                  label={`物理段 L${layer} B${seg.blk}`}
                  active={isTarget}
                  onActivate={() => onSelectCell({ l: layer, b: seg.blk })}
                  onHover={(h) => onHoverCell(h ? { l: layer, b: seg.blk } : null)}
                >
                  <g className="wisp-svg-fade" opacity={isVisited ? 1 : 0.32}>
                    {isTarget && (
                      <rect
                        x={seg.x - 2.5}
                        y={199.5}
                        width={seg.w + 5}
                        height={49}
                        rx={4}
                        fill="none"
                        stroke={toneStrokeVar(seg.tone)}
                        strokeWidth={1.8}
                        className="wisp-svg-pulse"
                        pointerEvents="none"
                      />
                    )}
                    <rect
                      x={seg.x}
                      y={202}
                      width={seg.w}
                      height={44}
                      rx={3}
                      fill={toneFillVar(seg.tone)}
                      stroke={isTarget ? 'var(--wisp-accent)' : toneStrokeVar(seg.tone)}
                      strokeWidth={isTarget ? 2.4 : 1.15}
                    />
                    {isTarget && (
                      <SvgTex
                        x={seg.x + seg.w / 2}
                        y={224}
                        width={seg.w}
                        size={11.5}
                        tone={seg.tone}
                        tex={`L_${layer}B_${seg.blk}`}
                      />
                    )}
                  </g>
                </InteractiveCell>
              );
            })}
            <line x1={16} y1={256} x2={684} y2={256} stroke="var(--wisp-border)" strokeWidth={1} />
            <text x={16} y={270} className="wisp-svg-mono" fill="var(--wisp-muted)">
              0 B
            </text>
            <text
              x={358}
              y={270}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {mode === 'lbhnc' ? '384 B' : '512 B'}
            </text>
            <text
              x={684}
              y={270}
              textAnchor="end"
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {mode === 'lbhnc' ? '768 B' : '1024 B'}
            </text>
          </>
        )}

        {mode === 'vmm' && (
          <>
            <rect
              x={16}
              y={198}
              width={668}
              height={22}
              rx={3}
              fill={toneFillVar('highlight')}
              stroke={toneStrokeVar('highlight')}
              strokeWidth={1.2}
            />
            <text x={28} y={213} className="wisp-svg-mono" fill={toneStrokeVar('highlight')}>
              VA Base = 0x7F00_0000
            </text>
            <FlowPath
              d="M 44 220 L 44 234"
              tone="highlight"
              active={beat >= 2}
              dimmed={beat < 2}
              dashed={beat < 2}
              flow={beat >= 2}
              strokeWidth={1.5}
            />

            {Array.from({ length: 8 }, (_, b) => {
              const committedCount = vmmPhase === 'warmup' ? 2 : 6;
              const isCommitted = b < committedCount;
              const bx = 16 + b * 84;
              const isFocused = b === activeCell.b;
              const isNewCommit = vmmPhase === 'committed' && b >= 2 && b < 6;
              const tone: AnyTone = isCommitted ? 'done' : 'neutral';

              return (
                <g key={`vmm-${b}`} opacity={isCommitted ? 1 : 0.55}>
                  {beat === 2 && (isFocused || isNewCommit) && (
                    <rect
                      x={bx - 2.5}
                      y={231.5}
                      width={83}
                      height={43}
                      rx={4}
                      fill="none"
                      stroke={toneStrokeVar(isNewCommit ? 'highlight' : tone)}
                      strokeWidth={1.8}
                      className="wisp-svg-pulse"
                      pointerEvents="none"
                    />
                  )}
                  <rect
                    x={bx}
                    y={234}
                    width={78}
                    height={38}
                    rx={3}
                    fill={isCommitted ? toneFillVar(tone) : hatch(tone)}
                    stroke={isFocused ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                    strokeWidth={isFocused ? 2.2 : isCommitted ? 1.3 : 1}
                    strokeDasharray={isCommitted ? undefined : '4 3'}
                  />
                  <SvgTex
                    x={bx + 39}
                    y={253}
                    width={72}
                    size={11.5}
                    tone={isCommitted ? tone : undefined}
                    muted={!isCommitted}
                    tex={isCommitted ? `B_${b}` : `\\text{VA}_{${b}}`}
                  />
                </g>
              );
            })}
          </>
        )}

        {mode === 'noncontig' && (
          <>
            {[0, 1, 2].map((b) => {
              const bx = 16 + b * 228;
              const isSelBlk = Math.min(2, activeCell.b) === b;
              const blkVisited = isPinned || beat >= b * 2;
              return (
                <g key={`nc-${b}`} className="wisp-svg-fade" opacity={blkVisited ? 1 : 0.32}>
                  {isSelBlk && (
                    <rect
                      x={bx - 2.5}
                      y={197.5}
                      width={157}
                      height={49}
                      rx={4}
                      fill="none"
                      stroke={toneStrokeVar('done')}
                      strokeWidth={1.8}
                      className="wisp-svg-pulse"
                      pointerEvents="none"
                    />
                  )}
                  <rect
                    x={bx}
                    y={200}
                    width={152}
                    height={44}
                    rx={3}
                    fill={toneFillVar(activeCell.l === 0 ? 'active' : 'done')}
                    stroke={isSelBlk ? 'var(--wisp-accent)' : toneStrokeVar('done')}
                    strokeWidth={isSelBlk ? 2.2 : 1.3}
                  />
                  <text
                    x={bx + 76}
                    y={226}
                    textAnchor="middle"
                    className="wisp-svg-mono"
                    fill={toneStrokeVar('done')}
                  >
                    {`Blk ${b} (96 B)`}
                  </text>

                  <rect
                    x={bx + 156}
                    y={200}
                    width={56}
                    height={44}
                    rx={3}
                    fill={hatch('neutral')}
                    stroke="var(--wisp-border)"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                  <SvgTex
                    x={bx + 184}
                    y={222}
                    width={52}
                    muted
                    size={11.5}
                    tex={'32\\,\\text{B}'}
                  />
                </g>
              );
            })}

            <FlowPath
              d="M 16 246 C 88 274, 172 274, 244 246"
              tone="highlight"
              active
              flow
              strokeWidth={1.7}
            />
            <FlowPath
              d="M 244 246 C 316 274, 400 274, 472 246"
              tone="highlight"
              active
              flow
              strokeWidth={1.7}
            />
            <SvgTex
              x={244}
              y={273}
              width={220}
              tone="highlight"
              size={11.5}
              text={'跨步跳过 $32\\,\\text{B}$ 对齐间隙'}
            />
          </>
        )}
      </g>

      {/* Single compact VisualBar + zero-copy tag */}
      <g className="wisp-svg-fade" opacity={mode === 'vmm' && beat === 0 ? 0.35 : 1}>
        <VisualBar
          x={16}
          y={290}
          labelWidth={102}
          maxWidth={198}
          height={15}
          ratio={
            mode === 'vmm' ? (vmmPhase === 'warmup' ? 0.25 : 0.75) : mode === 'lbhnc' ? 1 : 0.75
          }
          label={mode === 'vmm' ? 'HBM 已提交' : '页内载荷密度'}
          valueText={
            mode === 'vmm'
              ? vmmPhase === 'warmup'
                ? '2 / 8 块'
                : '6 / 8 块'
              : mode === 'lbhnc'
                ? '100%'
                : '96 / 128 B (75%)'
          }
          tone={mode === 'noncontig' ? 'done' : 'active'}
        />
        <SvgTex
          x={684}
          y={297}
          width={210}
          anchor="end"
          tone="done"
          size={12}
          text={'视图降维拷贝量 $0\\,\\text{B}$'}
        />
      </g>
    </SvgStage>
  );
}
