import { useMemo, useRef, useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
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
  useSvgDefs,
  type AnyTone,
} from '@/explainers/kit';

export type LayoutMode = 'contiguous' | 'paged';
export type StepPhase = 'prefill' | 'decode1' | 'decode2';

export interface PagedMappingStepState {
  mode: LayoutMode;
  phase: StepPhase;
  formulaTex: string;
}

export function buildPagedMappingSteps(): Step<PagedMappingStepState>[] {
  assertMaxHues(['active', 'done', 'error']);
  return [
    {
      label: '连续预分配碎片',
      state: {
        mode: 'contiguous',
        phase: 'prefill',
        formulaTex:
          '$\\text{连续分配 } 12 \\text{ 块} \\Rightarrow 3\\text{ 块有效，} 9\\text{ 块闲置/碎片}$',
      },
      caption: '传统连续预分配必须按 max_len 锁死整段显存，内部预留与外部夹缝浪费大量物理槽。',
    },
    {
      label: 'PagedAttention 两级寻址',
      state: {
        mode: 'paged',
        phase: 'decode2',
        formulaTex:
          '$k=\\lfloor t/4 \\rfloor,\\; b=\\text{bt}[k],\\; o=t\\bmod 4,\\; \\text{slot}=4b+o$',
      },
      caption: 'PagedAttention 按 4-token 块离散分配物理显存，仅末块存在最多 B_s - 1 槽内部余量。',
    },
  ];
}

const LOGICAL_BLOCKS_A = [7, 1, 3] as const;

interface PhysBlockSpec {
  id: number;
  tag: string;
  usedSlots: number;
  tone: AnyTone;
  hatched?: boolean;
  dashed?: boolean;
}

function buildPhysicalPool(mode: LayoutMode, phase: StepPhase): PhysBlockSpec[] {
  const tokensUsedA = phase === 'prefill' ? 7 : phase === 'decode1' ? 8 : 9;
  const hasL2 = phase === 'decode2';

  if (mode === 'contiguous') {
    const out: PhysBlockSpec[] = [];
    for (let b = 0; b < 16; b++) {
      if (b === 0) {
        out.push({ id: 0, tag: 'A·0..3', usedSlots: 4, tone: 'active' });
      } else if (b === 1) {
        out.push({
          id: 1,
          tag: phase === 'prefill' ? 'A·4..6' : 'A·4..7',
          usedSlots: phase === 'prefill' ? 3 : 4,
          tone: 'active',
        });
      } else if (b === 2) {
        out.push(
          hasL2
            ? { id: 2, tag: 'A·t8', usedSlots: 1, tone: 'active' }
            : { id: 2, tag: '内碎片', usedSlots: 0, tone: 'error', hatched: true },
        );
      } else if (b >= 3 && b <= 5) {
        out.push({
          id: b,
          tag: b === 5 ? '内碎片' : '预留',
          usedSlots: 0,
          tone: 'error',
          hatched: true,
        });
      } else if (b === 6 || b === 7) {
        out.push({ id: b, tag: '外碎片', usedSlots: 0, tone: 'error', hatched: true });
      } else if (b === 8) {
        out.push({ id: 8, tag: 'B·0..3', usedSlots: 4, tone: 'done' });
      } else if (b >= 9 && b <= 11) {
        out.push({ id: b, tag: '预留', usedSlots: 0, tone: 'error', hatched: true });
      } else {
        out.push({ id: b, tag: 'free', usedSlots: 0, tone: 'neutral', dashed: true });
      }
    }
    return out;
  }

  return Array.from({ length: 16 }, (_, b) => {
    if (b === 0) {
      return { id: 0, tag: 'null', usedSlots: 0, tone: 'neutral', hatched: true };
    }
    if (b === 7) {
      return { id: 7, tag: 'A·L0', usedSlots: 4, tone: 'active' };
    }
    if (b === 1) {
      return {
        id: 1,
        tag: 'A·L1',
        usedSlots: tokensUsedA >= 8 ? 4 : 3,
        tone: 'active',
      };
    }
    if (b === 3 && hasL2) {
      return { id: 3, tag: 'A·L2', usedSlots: 1, tone: 'active' };
    }
    if (b === 2) {
      return { id: 2, tag: 'B·L0', usedSlots: 4, tone: 'done' };
    }
    return { id: b, tag: 'free', usedSlots: 0, tone: 'neutral', dashed: true };
  });
}

function StageContent({
  mode,
  phase,
  selectedPos,
  hoveredPos,
  onSelectPos,
  onHoverPos,
}: {
  mode: LayoutMode;
  phase: StepPhase;
  selectedPos: number;
  hoveredPos: number | null;
  onSelectPos: (pos: number) => void;
  onHoverPos: (pos: number | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const isContig = mode === 'contiguous';
  const tokensUsedA = phase === 'prefill' ? 7 : phase === 'decode1' ? 8 : 9;
  const rawPos = hoveredPos ?? selectedPos;
  const effSel = rawPos >= tokensUsedA && rawPos < 9 ? (phase === 'prefill' ? 5 : 7) : rawPos;
  const isPadSel = effSel === 9;

  const k = Math.floor(effSel / 4);
  const o = effSel % 4;
  const physBlk = isPadSel ? 0 : isContig ? k : (LOGICAL_BLOCKS_A[k] ?? 0);
  const slotId = isPadSel ? -1 : physBlk * 4 + o;
  const pool = buildPhysicalPool(mode, phase);

  const tokX = (idx: number) => 38 + idx * 43;
  const selTokCenterX = tokX(effSel) + 19.5;

  const btX = (idx: number) => 16 + idx * 76;
  const activeBtCenterX = btX(k) + 34;

  const blkCol = physBlk % 8;
  const blkRow = Math.floor(physBlk / 8);
  const blkCenterX = 16 + blkCol * 84.5 + 38;
  const blkTopY = 166 + blkRow * 58;

  const activeSlots = tokensUsedA + 4;
  const totalClaimed = isContig ? 16 * 4 : (tokensUsedA <= 8 ? 3 : 4) * 4;
  const utilRatio = activeSlots / totalClaimed;
  const wasteRatio = 1 - utilRatio;

  const formulaTex = isPadSel
    ? '\\text{PAD} \\Rightarrow \\text{write:}\\; -1,\\quad \\text{read:}\\; B_0\\;(\\text{null})'
    : isContig
      ? `t=${effSel} \\Rightarrow \\text{物理偏移 } ${effSel}\\;(\\text{静态连续，无页表})`
      : `k=\\lfloor ${effSel}/4\\rfloor=${k},\\; b=\\text{bt}[${k}]=${physBlk},\\; o=${o},\\; \\text{slot}=4\\cdot${physBlk}+${o}=${slotId}`;

  return (
    <SvgStage
      width={700}
      height={330}
      ariaLabel="连续预分配碎片与 PagedAttention 两级寻址及 2x8 物理块池对比画布"
    >
      <SvgLegend
        x={16}
        y={8}
        itemGap={176}
        items={[
          { label: 'Req A 逻辑与物理块', tone: 'active' },
          { label: '并发 Req B / 命中槽位', tone: 'done' },
          { label: '预留与碎片浪费', tone: 'error', hatched: true },
        ]}
      />

      {/* Zone 1: Clean Logical Token Strip (no outer framing rect) */}
      {[
        { tex: 'L_0', x: 36, w: 172, visible: true },
        { tex: 'L_1', x: 210, w: 172, visible: true },
        { tex: 'L_2', x: 384, w: 43, visible: phase === 'decode2' },
      ].map((grp) => (
        <g key={grp.tex} className="wisp-svg-fade" opacity={isContig || !grp.visible ? 0.16 : 0.9}>
          <SvgTex
            x={grp.x + grp.w / 2}
            y={34}
            width={40}
            height={18}
            tex={grp.tex}
            tone="active"
            size={11.5}
          />
          <rect
            x={grp.x}
            y={42}
            width={grp.w}
            height={36}
            rx={3}
            fill="none"
            stroke={toneStrokeVar('active')}
            strokeWidth={0.9}
            strokeDasharray="3 3"
          />
        </g>
      ))}

      <SvgTex x={24} y={60} width={22} height={20} tex="A:" tone="active" size={12} />

      {Array.from({ length: 10 }, (_, idx) => {
        const isPad = idx === 9;
        const isUnalloc = !isPad && idx >= tokensUsedA;
        const isSel = idx === effSel;
        const cx = tokX(idx);
        const tone: AnyTone = isPad ? 'error' : isUnalloc ? 'neutral' : isSel ? 'done' : 'active';

        return (
          <InteractiveCell
            key={idx}
            label={isPad ? '尾部对齐 PAD 槽位' : `Req A 第 ${idx} 号 token`}
            active={isSel}
            onActivate={() => {
              if (!isUnalloc) onSelectPos(idx);
            }}
            onHover={(h) => {
              if (!isUnalloc) onHoverPos(h ? idx : null);
            }}
          >
            <g className="wisp-svg-fade" opacity={isUnalloc ? 0.24 : 1}>
              <rect
                x={cx}
                y={45}
                width={39}
                height={30}
                rx={3}
                fill={isPad ? hatch('error') : toneFillVar(tone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                strokeWidth={isSel ? 2.1 : 1.1}
                strokeDasharray={isUnalloc || isPad ? '3 3' : undefined}
              />
              {isPad ? (
                <text
                  x={cx + 19.5}
                  y={64}
                  textAnchor="middle"
                  className="wisp-svg-mono"
                  fill={toneStrokeVar(tone)}
                >
                  PAD
                </text>
              ) : (
                <SvgTex
                  x={cx + 19.5}
                  y={60}
                  width={34}
                  height={20}
                  tex={`t_${idx}`}
                  tone={tone}
                  size={12}
                />
              )}
            </g>
          </InteractiveCell>
        );
      })}

      {/* Req B compact reference strip */}
      <SvgTex x={498} y={60} width={22} height={20} tex="B:" tone="done" size={12} />
      {Array.from({ length: 4 }, (_, idx) => {
        const bx = 514 + idx * 43;
        return (
          <g key={`b-${idx}`}>
            <rect
              x={bx}
              y={45}
              width={39}
              height={30}
              rx={3}
              fill={toneFillVar('done')}
              stroke={toneStrokeVar('done')}
              strokeWidth={1.1}
            />
            <SvgTex
              x={bx + 19.5}
              y={60}
              width={34}
              height={20}
              tex={`b_${idx}`}
              tone="done"
              size={12}
            />
          </g>
        );
      })}

      {/* Level 1 FlowPath: Token -> block_table */}
      {!isContig && !isPadSel && (
        <FlowPath
          d={`M ${selTokCenterX} 76 C ${selTokCenterX} 92, ${activeBtCenterX} 88, ${activeBtCenterX} 102`}
          tone="done"
          flow
          speed="fast"
          strokeWidth={1.9}
        />
      )}

      {/* Zone 2: block_table Capsules + Central SvgTex Addressing Formula */}
      <g className="wisp-svg-fade" opacity={isContig ? 0.26 : 1}>
        {(phase === 'decode2' ? [7, 1, 3] : [7, 1]).map((pb, idx) => {
          const isHitBt = !isContig && !isPadSel && k === idx;
          const bx = btX(idx);
          return (
            <g key={`bt-${idx}`}>
              <rect
                x={bx}
                y={104}
                width={68}
                height={32}
                rx={3}
                fill={isHitBt ? toneFillVar('done') : 'var(--wisp-surface)'}
                stroke={isHitBt ? toneStrokeVar('done') : toneStrokeVar('active')}
                strokeWidth={isHitBt ? 1.9 : 1.1}
              />
              <SvgTex
                x={bx + 34}
                y={120}
                width={64}
                height={22}
                tex={`\\text{bt}[${idx}]=${pb}`}
                tone={isHitBt ? 'done' : 'active'}
                size={11.5}
              />
            </g>
          );
        })}
      </g>

      <SvgTex
        x={264}
        y={120}
        width={420}
        height={28}
        anchor="start"
        tex={formulaTex}
        tone={isPadSel ? 'error' : isContig ? 'error' : 'done'}
        size={12.5}
      />

      {/* Level 2 FlowPath: block_table (or token) -> Physical HBM Block */}
      {isContig ? (
        <FlowPath
          d={
            isPadSel
              ? `M ${selTokCenterX} 76 L ${selTokCenterX} 90 L 248 90 L 248 150 L ${blkCenterX} 150 L ${blkCenterX} ${blkTopY - 2}`
              : `M ${selTokCenterX} 76 C ${selTokCenterX} 126, ${blkCenterX} 126, ${blkCenterX} ${blkTopY - 2}`
          }
          tone={isPadSel ? 'error' : 'done'}
          flow
          dashed={isPadSel}
          strokeWidth={1.9}
        />
      ) : (
        <FlowPath
          d={
            isPadSel
              ? `M ${selTokCenterX} 76 L ${selTokCenterX} 90 L 248 90 L 248 150 L ${blkCenterX} 150 L ${blkCenterX} ${blkTopY - 2}`
              : `M ${activeBtCenterX} 137 C ${activeBtCenterX} 152, ${blkCenterX} 152, ${blkCenterX} ${blkTopY - 2}`
          }
          tone={isPadSel ? 'error' : 'done'}
          flow
          speed="fast"
          dashed={isPadSel}
          strokeWidth={2.0}
        />
      )}

      {/* Zone 3: Spacious 2x8 Physical HBM Block Pool (no outer gray frame) */}
      {pool.map((blk) => {
        const col = blk.id % 8;
        const row = Math.floor(blk.id / 8);
        const bx = 16 + col * 84.5;
        const by = 166 + row * 58;
        const isSpot = blk.id === physBlk;
        const spotTone: AnyTone = isPadSel ? 'error' : 'done';

        return (
          <g key={blk.id} className="wisp-svg-fade">
            <rect
              x={bx}
              y={by}
              width={76}
              height={50}
              rx={3}
              fill={blk.hatched ? hatch(blk.tone) : toneFillVar(blk.tone)}
              stroke={isSpot ? toneStrokeVar(spotTone) : toneStrokeVar(blk.tone)}
              strokeWidth={isSpot ? 2.1 : 1.1}
              strokeDasharray={blk.dashed ? '3 3' : undefined}
            />
            <SvgTex
              x={bx + 17}
              y={by + 15}
              width={26}
              height={18}
              tex={`B_{${blk.id}}`}
              tone={blk.tone}
              size={11.5}
            />
            <text
              x={bx + 70}
              y={by + 18}
              textAnchor="end"
              className="wisp-svg-mono"
              fill={toneStrokeVar(blk.tone)}
            >
              {blk.tag}
            </text>
            {[0, 1, 2, 3].map((slotIdx) => {
              const isHitSlot = isSpot && !isPadSel && slotIdx === o;
              const isFilled = slotIdx < blk.usedSlots;
              return (
                <rect
                  key={slotIdx}
                  x={bx + 7 + slotIdx * 16}
                  y={by + 34}
                  width={13.5}
                  height={8}
                  rx={2}
                  fill={
                    isHitSlot
                      ? toneStrokeVar('done')
                      : isFilled
                        ? toneFillVar(blk.tone)
                        : 'var(--wisp-bg)'
                  }
                  stroke={
                    isHitSlot
                      ? toneStrokeVar('done')
                      : isFilled
                        ? toneStrokeVar(blk.tone)
                        : 'var(--wisp-border)'
                  }
                  strokeWidth={isHitSlot ? 1.4 : 0.8}
                />
              );
            })}
          </g>
        );
      })}

      {/* Zone 4: VisualBar Utilization vs Fragmentation */}
      <VisualBar
        x={16}
        y={298}
        labelWidth={84}
        maxWidth={148}
        ratio={utilRatio}
        label="显存利用率"
        valueText={`${activeSlots}/${totalClaimed} (${Math.round(utilRatio * 100)}%)`}
        tone={isContig ? 'error' : 'done'}
      />
      <VisualBar
        x={368}
        y={298}
        labelWidth={84}
        maxWidth={148}
        ratio={wasteRatio}
        label="预留碎片率"
        valueText={`${totalClaimed - activeSlots}/${totalClaimed} (${Math.round(wasteRatio * 100)}%)`}
        tone={isContig ? 'error' : 'neutral'}
        hatched={isContig}
      />
    </SvgStage>
  );
}

export function PagedMappingExplainer({
  title = '图 1：连续预分配碎片与 PagedAttention 两级寻址',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<LayoutMode>('paged');
  const [phase, setPhase] = useState<StepPhase>('decode2');
  const [selectedPos, setSelectedPos] = useState<number>(5);
  const [hoveredPos, setHoveredPos] = useState<number | null>(null);

  const tokensUsedA = phase === 'prefill' ? 7 : phase === 'decode1' ? 8 : 9;
  const rawPos = hoveredPos ?? selectedPos;
  const effPos = rawPos >= tokensUsedA && rawPos < 9 ? 5 : rawPos;
  const k = Math.floor(effPos / 4);
  const o = effPos % 4;
  const b = effPos === 9 ? 0 : mode === 'contiguous' ? k : (LOGICAL_BLOCKS_A[k] ?? 0);

  const caption = useMemo(() => {
    if (effPos === 9) {
      return '选中尾部 PAD 槽时，写侧置为 slot_mapping = -1（PAD_SLOT_ID）直接跳过写回，读侧重定向至全零块 $B_0$（null_block）防止越界污染。';
    }
    if (mode === 'contiguous') {
      return `传统连续预分配按最大序列长度静态锁死整段物理块，当前 $t = ${effPos}$ 仅用前段槽位，后方预留与外部夹缝全成斜线碎片。`;
    }
    return `PagedAttention 按 $B_s = 4$ 物理块离散映射：逻辑位置 $t = ${effPos}$ 先算逻辑块 $k = \\lfloor ${effPos}/4 \\rfloor = ${k}$，查表得物理块 $b = \\text{bt}[${k}] = ${b}$，加块内偏移 $o = ${o}$ 落入物理槽 ${b * 4 + o}。`;
  }, [mode, effPos, k, b, o]);

  return (
    <InteractiveFigure
      title={title}
      label="连续预分配碎片与 PagedAttention 两级地址映射交互图"
      figureRef={figureRef}
      onReset={() => {
        setMode('paged');
        setPhase('decode2');
        setSelectedPos(5);
        setHoveredPos(null);
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换显存分配模式"
          value={mode}
          onChange={setMode}
          options={[
            { id: 'contiguous', label: '传统连续预分配' },
            { id: 'paged', label: 'PagedAttention 分页' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="切换推理阶段"
              value={phase}
              onChange={setPhase}
              options={[
                { id: 'prefill', label: 'Prefill 7 tok' },
                { id: 'decode1', label: 't=7 填满' },
                { id: 'decode2', label: 't=8 跨块溢出' },
              ]}
            />
          </div>
          <span className="wisp-tl-bar__hint">悬停或点击上方 token 格实时追踪两级寻址连线</span>
        </div>
      }
      caption={caption}
    >
      <StageContent
        mode={mode}
        phase={phase}
        selectedPos={selectedPos}
        hoveredPos={hoveredPos}
        onSelectPos={setSelectedPos}
        onHoverPos={setHoveredPos}
      />
    </InteractiveFigure>
  );
}

export default PagedMappingExplainer;
