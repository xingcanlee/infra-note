import { useMemo, useRef, useState } from 'react';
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

export type StepPhase = 'prefill' | 'decode1' | 'decode2';

const BLOCK_SIZE = 4;
const TOTAL_TOKENS = 9;
const NUM_PHYS_BLOCKS = 8;
const LOGICAL_BLOCKS_A = [7, 1, 3] as const;

export interface PagedMappingStepState {
  phase: StepPhase;
  formulaTex: string;
}

export function buildPagedMappingSteps(): Step<PagedMappingStepState>[] {
  assertMaxHues(['active', 'done', 'highlight']);
  return [
    {
      label: 'Prefill (t0..t6)',
      state: {
        phase: 'prefill',
        formulaTex: '$k=\\lfloor 6/4 \\rfloor=1,\\; p=\\text{bt}[1]=1,\\; o=2,\\; \\text{slot}=6$',
      },
      caption: '按需申请 2 个离散物理块，消除连续预留槽位浪费。',
    },
    {
      label: 'Decode 步 1 (写入 t7)',
      state: {
        phase: 'decode1',
        formulaTex: '$k=\\lfloor 7/4 \\rfloor=1,\\; p=\\text{bt}[1]=1,\\; o=3,\\; \\text{slot}=7$',
      },
      caption: '优先填满未满尾块空槽，无需申请新物理块。',
    },
    {
      label: 'Decode 步 2 (分配 P3)',
      state: {
        phase: 'decode2',
        formulaTex: '$k=\\lfloor 8/4 \\rfloor=2,\\; p=\\text{bt}[2]=3,\\; o=0,\\; \\text{slot}=12$',
      },
      caption: '尾块写满后按需挂入 P3，跨过已被其他请求占用的 P2，实现零外部碎片扩张。',
    },
  ];
}

interface PhysBlockSpec {
  id: number;
  tag: string;
  usedSlots: number;
  isTailBlock: boolean;
  tone: AnyTone;
  dashed?: boolean;
  tokenBase?: number;
  isOtherReq?: boolean;
}

function buildPhysicalPool(filledCount: number): PhysBlockSpec[] {
  const hasL1 = filledCount >= 5;
  const hasL2 = filledCount >= 9;

  return Array.from({ length: NUM_PHYS_BLOCKS }, (_, p) => {
    if (p === 7) {
      return {
        id: 7,
        tag: 'P7 · L0',
        usedSlots: Math.min(BLOCK_SIZE, filledCount),
        isTailBlock: !hasL1,
        tone: 'active',
        tokenBase: 0,
      };
    }
    if (p === 1) {
      if (hasL1) {
        return {
          id: 1,
          tag: 'P1 · L1',
          usedSlots: Math.min(BLOCK_SIZE, filledCount - BLOCK_SIZE),
          isTailBlock: !hasL2,
          tone: 'active',
          tokenBase: 4,
        };
      }
      return { id: 1, tag: 'P1', usedSlots: 0, isTailBlock: false, tone: 'neutral', dashed: true };
    }
    if (p === 3) {
      if (hasL2) {
        return {
          id: 3,
          tag: 'P3 · L2',
          usedSlots: 1,
          isTailBlock: true,
          tone: 'active',
          tokenBase: 8,
        };
      }
      return { id: 3, tag: 'P3', usedSlots: 0, isTailBlock: false, tone: 'neutral', dashed: true };
    }
    if (p === 2) {
      return {
        id: 2,
        tag: 'P2 · 其他请求',
        usedSlots: BLOCK_SIZE,
        isTailBlock: false,
        tone: 'neutral',
        isOtherReq: true,
      };
    }
    return { id: p, tag: `P${p}`, usedSlots: 0, isTailBlock: false, tone: 'neutral', dashed: true };
  });
}

function tokX(idx: number): number {
  const blk = Math.floor(idx / BLOCK_SIZE);
  const off = idx % BLOCK_SIZE;
  return 76 + blk * 200 + off * 46;
}

function StageContent({
  effPos,
  filledCount,
  isPinned,
  onSelectPos,
  onHoverPos,
}: {
  effPos: number;
  filledCount: number;
  isPinned: boolean;
  onSelectPos: (pos: number) => void;
  onHoverPos: (pos: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const k = Math.floor(effPos / BLOCK_SIZE);
  const o = effPos % BLOCK_SIZE;
  const physBlk = LOGICAL_BLOCKS_A[k] ?? 7;
  const slotId = physBlk * BLOCK_SIZE + o;
  const pool = buildPhysicalPool(filledCount);

  const selTokCenterX = tokX(effPos) + 20;
  const formulaEntryX = Math.max(384, Math.min(620, selTokCenterX));
  const rowCenterY = 140 + k * 26;

  const blockX = (p: number) => 17 + p * 84;
  const slotX = (p: number, s: number) => blockX(p) + 2 + s * 18.5;
  const hitSlotCenterX = slotX(physBlk, o) + 8.5;

  const claimedBlocks = Math.ceil(filledCount / BLOCK_SIZE);
  const claimedSlots = claimedBlocks * BLOCK_SIZE;
  const slackSlots = claimedSlots - filledCount;
  const utilRatio = filledCount / claimedSlots;
  const slackRatio = slackSlots / claimedSlots;

  const arrow1Path =
    Math.abs(selTokCenterX - formulaEntryX) < 4
      ? `M ${selTokCenterX} 77 L ${formulaEntryX} 101`
      : `M ${selTokCenterX} 77 C ${selTokCenterX} 90, ${formulaEntryX} 88, ${formulaEntryX} 101`;

  return (
    <SvgStage
      width={700}
      height={374}
      ariaLabel="PagedAttention 逻辑块、页表与一维物理显存槽位映射画布"
    >
      <SvgLegend
        x={16}
        y={8}
        itemGap={92}
        items={[
          { label: '有效槽位', tone: 'active' },
          { label: '命中寻址', tone: 'done' },
          { label: '末块余量', tone: 'highlight', hatched: true, dashed: true },
          { label: '空闲块', tone: 'neutral', dashed: true },
        ]}
      />
      <g>
        <rect
          x={384}
          y={8}
          width={11}
          height={11}
          rx={3}
          fill={hatch('neutral')}
          stroke={toneStrokeVar('neutral')}
          strokeWidth={1.1}
        />
        <text x={400} y={17.5} className="wisp-svg-note">
          其他请求
        </text>
      </g>

      <text x={684} y={20} textAnchor="end" className="wisp-svg-mono" fill="var(--wisp-muted)">
        {isPinned ? `检视 t${effPos} · 显存 32 槽` : `当前序列：${filledCount} tokens · 显存 32 槽`}
      </text>

      {/* Zone 1: Logical Token Sequence L0, L1, L2 (4 slots per logical block) */}
      {[
        { tex: 'L_0\\;[0..3]', x: 72, w: 186, visible: true },
        { tex: 'L_1\\;[4..7]', x: 272, w: 186, visible: filledCount >= 5 },
        { tex: 'L_2\\;[8..11]', x: 472, w: 186, visible: filledCount >= 9 },
      ].map((grp) => (
        <g key={grp.tex} className="wisp-svg-fade" opacity={grp.visible ? 0.92 : 0.28}>
          <SvgTex
            x={grp.x + grp.w / 2}
            y={34}
            width={76}
            height={16}
            tex={grp.tex}
            tone="active"
            size={11}
          />
          <rect
            x={grp.x}
            y={43}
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

      <text x={62} y={65} textAnchor="end" className="wisp-svg-mono" fill={toneStrokeVar('active')}>
        逻辑序列
      </text>

      {Array.from({ length: 12 }, (_, idx) => {
        const cx = tokX(idx);
        const isValidPos = idx < TOTAL_TOKENS;
        if (!isValidPos) {
          return (
            <g key={idx} className="wisp-svg-fade" opacity={filledCount >= 9 ? 0.65 : 0.22}>
              <rect
                x={cx}
                y={46}
                width={40}
                height={30}
                rx={3}
                fill={hatch('highlight')}
                stroke={toneStrokeVar('highlight')}
                strokeWidth={0.9}
                strokeDasharray="3 2"
              />
            </g>
          );
        }

        const isQueued = idx >= filledCount;
        const isSel = idx === effPos;
        const tone: AnyTone = isQueued ? 'neutral' : isSel ? 'done' : 'active';

        return (
          <InteractiveCell
            key={idx}
            label={`逻辑 token t_${idx}`}
            active={isSel}
            onActivate={() => onSelectPos(idx)}
            onHover={(h) => onHoverPos(h ? idx : null)}
          >
            <g className="wisp-svg-fade" opacity={isQueued ? 0.35 : 1}>
              {isSel && (
                <rect
                  x={cx - 2.5}
                  y={43.5}
                  width={45}
                  height={35}
                  rx={4}
                  fill="none"
                  stroke={toneStrokeVar('done')}
                  strokeWidth={1.9}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={cx}
                y={46}
                width={40}
                height={30}
                rx={3}
                fill={toneFillVar(tone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                strokeWidth={isSel ? 2.1 : 1.1}
                strokeDasharray={isQueued ? '3 3' : undefined}
              />
              <SvgTex
                x={cx + 20}
                y={61}
                width={34}
                height={20}
                tex={`t_${idx}`}
                tone={tone}
                size={12}
              />
            </g>
          </InteractiveCell>
        );
      })}

      {/* Z-Flow Step 1: Token -> Formula Calculation Box */}
      <FlowPath d={arrow1Path} tone="done" flow speed="fast" strokeWidth={1.9} />

      {/* Zone 2 Left: Structured OS-Style Page Table (block_table) */}
      <rect
        x={16}
        y={102}
        width={296}
        height={104}
        rx={4}
        fill="var(--wisp-surface)"
        stroke="var(--wisp-border)"
        strokeWidth={1.2}
      />
      <rect x={16} y={102} width={296} height={24} rx={4} fill="var(--wisp-bg)" />
      <line x1={16} y1={126} x2={312} y2={126} stroke="var(--wisp-border)" strokeWidth={1} />
      <line x1={96} y1={102} x2={96} y2={206} stroke="var(--wisp-border)" strokeWidth={0.9} />
      <line x1={232} y1={102} x2={232} y2={206} stroke="var(--wisp-border)" strokeWidth={0.9} />

      <text x={56} y={118} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-muted)">
        逻辑块 k
      </text>
      <text x={164} y={118} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-muted)">
        物理块 p (物理槽)
      </text>
      <text x={272} y={118} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-muted)">
        已用槽位
      </text>

      {LOGICAL_BLOCKS_A.map((pb, idx) => {
        const allocated = filledCount >= idx * BLOCK_SIZE + 1;
        const isHitRow = k === idx;
        const rowY = 127 + idx * 26;
        const entryUsed = Math.max(0, Math.min(BLOCK_SIZE, filledCount - idx * BLOCK_SIZE));

        return (
          <g key={`row-${idx}`} className="wisp-svg-fade" opacity={allocated ? 1 : 0.42}>
            {isHitRow && (
              <rect
                x={18}
                y={rowY + 1}
                width={292}
                height={24}
                rx={3}
                fill={toneFillVar('done')}
                stroke={toneStrokeVar('done')}
                strokeWidth={1.5}
              />
            )}
            {idx < 2 && (
              <line
                x1={16}
                y1={rowY + 26}
                x2={312}
                y2={rowY + 26}
                stroke="var(--wisp-border)"
                strokeWidth={0.8}
              />
            )}
            <text
              x={56}
              y={rowY + 17}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={isHitRow ? toneStrokeVar('done') : 'var(--wisp-fg)'}
            >
              L{idx}
            </text>
            <text
              x={164}
              y={rowY + 17}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={isHitRow ? toneStrokeVar('done') : 'var(--wisp-fg)'}
            >
              {allocated ? `P${pb} (槽 ${pb * 4}..${pb * 4 + 3})` : '未分配'}
            </text>
            <text
              x={272}
              y={rowY + 17}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={isHitRow ? toneStrokeVar('done') : 'var(--wisp-muted)'}
            >
              {allocated ? `${entryUsed} / 4` : '—'}
            </text>
          </g>
        );
      })}

      {/* Z-Flow Step 2: Formula Card Left -> Active Page Table Row Right */}
      <FlowPath
        d={`M 343 ${rowCenterY} L 313 ${rowCenterY}`}
        tone="done"
        flow
        speed="fast"
        strokeWidth={1.9}
      />

      {/* Zone 2 Right: Address Translation Card */}
      <rect
        x={344}
        y={102}
        width={340}
        height={104}
        rx={4}
        fill="var(--wisp-surface)"
        stroke="var(--wisp-border)"
        strokeWidth={1.2}
      />
      <text x={358} y={120} className="wisp-svg-mono" fill="var(--wisp-muted)">
        页表映射寻址（逻辑位置 t = {effPos}）
      </text>
      <SvgTex
        x={358}
        y={142}
        width={316}
        height={22}
        anchor="start"
        tex={`\\text{块号与偏移：}\\; k=\\lfloor ${effPos}/4\\rfloor=${k},\\quad o=${effPos}\\bmod 4=${o}`}
        tone="active"
        size={11.5}
      />
      <SvgTex
        x={358}
        y={168}
        width={316}
        height={22}
        anchor="start"
        tex={`\\text{查页表得：}\\; p=\\text{block\\_table}[${k}]=P_{${physBlk}}`}
        tone="done"
        size={11.5}
      />
      <SvgTex
        x={358}
        y={193}
        width={316}
        height={22}
        anchor="start"
        tex={`\\text{物理槽位：}\\; \\text{slot}=4\\cdot ${physBlk}+${o}=${slotId}`}
        tone="done"
        size={11.5}
      />

      {/* Z-Flow Step 3: Active Page Table Row Bottom -> Exact Physical Slot in 1D HBM Strip */}
      <FlowPath
        d={`M 164 207 C 164 226, ${hitSlotCenterX} 226, ${hitSlotCenterX} 245`}
        tone="done"
        flow
        speed="fast"
        strokeWidth={2.0}
      />

      {/* Zone 3: 1D Linear Physical HBM Strip (8 Physical Blocks P0..P7 = 32 Slots) */}
      {pool.map((blk) => {
        const bx = blockX(blk.id);
        const by = 246;
        const isSpotBlk = blk.id === physBlk;

        return (
          <g key={blk.id} className="wisp-svg-fade">
            {isSpotBlk && (
              <rect
                x={bx - 2}
                y={by - 2}
                width={82}
                height={78}
                rx={5}
                fill="none"
                stroke={toneStrokeVar('done')}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={bx}
              y={by}
              width={78}
              height={74}
              rx={4}
              fill="var(--wisp-surface)"
              stroke={isSpotBlk ? toneStrokeVar('done') : toneStrokeVar(blk.tone)}
              strokeWidth={isSpotBlk ? 1.8 : 1.1}
              strokeDasharray={blk.dashed ? '3 3' : undefined}
            />

            {[0, 1, 2, 3].map((s) => {
              const sx = slotX(blk.id, s);
              const absSlot = blk.id * BLOCK_SIZE + s;
              const isFilled = s < blk.usedSlots;
              const isHitSlot = isSpotBlk && s === o;
              const isTailSlack = blk.isTailBlock && !isFilled;
              const tokTxt =
                !blk.isOtherReq && isFilled && blk.tokenBase !== undefined
                  ? `t${blk.tokenBase + s}`
                  : '';

              return (
                <g key={absSlot}>
                  <rect
                    x={sx}
                    y={by + 4}
                    width={17}
                    height={46}
                    rx={2.5}
                    fill={
                      isHitSlot
                        ? toneFillVar('done')
                        : blk.isOtherReq
                          ? hatch('neutral')
                          : isFilled
                            ? toneFillVar(blk.tone)
                            : isTailSlack
                              ? hatch('highlight')
                              : 'var(--wisp-bg)'
                    }
                    stroke={
                      isHitSlot
                        ? toneStrokeVar('done')
                        : isFilled
                          ? toneStrokeVar(blk.tone)
                          : isTailSlack
                            ? toneStrokeVar('highlight')
                            : 'var(--wisp-border)'
                    }
                    strokeWidth={isHitSlot ? 1.8 : 0.9}
                    strokeDasharray={isTailSlack ? '3 2' : undefined}
                  />
                  {tokTxt && (
                    <text
                      x={sx + 8.5}
                      y={by + 21}
                      textAnchor="middle"
                      fontSize={9.5}
                      className="wisp-svg-mono"
                      fill={isHitSlot ? toneStrokeVar('done') : toneStrokeVar(blk.tone)}
                    >
                      {tokTxt}
                    </text>
                  )}
                  <text
                    x={sx + 8.5}
                    y={by + 42}
                    textAnchor="middle"
                    fontSize={9}
                    className="wisp-svg-mono"
                    fill={isHitSlot ? toneStrokeVar('done') : 'var(--wisp-muted)'}
                  >
                    {absSlot}
                  </text>
                </g>
              );
            })}

            <text
              x={bx + 39}
              y={by + 66}
              textAnchor="middle"
              fontSize={9.5}
              className="wisp-svg-mono"
              fill={isSpotBlk ? toneStrokeVar('done') : toneStrokeVar(blk.tone)}
            >
              {blk.tag}
            </text>
          </g>
        );
      })}

      {/* Zone 4: Utilization vs Bounded Tail Slack */}
      <VisualBar
        x={16}
        y={342}
        labelWidth={106}
        maxWidth={140}
        ratio={utilRatio}
        label="已申请块利用率"
        valueText={`${filledCount}/${claimedSlots} (${Math.round(utilRatio * 100)}%)`}
        tone="done"
      />
      <VisualBar
        x={364}
        y={342}
        labelWidth={106}
        maxWidth={140}
        ratio={slackRatio}
        label="末块余量 (<=3槽)"
        valueText={`${slackSlots}/${claimedSlots} (${Math.round(slackRatio * 100)}%)`}
        tone="highlight"
        hatched={slackSlots > 0}
      />
    </SvgStage>
  );
}

export function PagedMappingInteractive({
  title = '图 2：PagedAttention 逻辑块、页表与物理槽位映射交互推演',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const figureRef = useRef<HTMLElement>(null);
  const [playing, setPlaying] = useState<boolean>(true);
  const [manualPos, setManualPos] = useState<number | null>(null);
  const [hoveredPos, setHoveredPos] = useState<number | null>(null);

  const isPinned = hoveredPos !== null || manualPos !== null;

  const seq = usePhaseSequence({
    beats: TOTAL_TOKENS,
    beatMs: 850,
    holdMs: 2400,
    resetKey: 0,
    autoPlay: true,
    paused: !playing || isPinned,
    observeRef: figureRef,
  });

  const effPos = isPinned ? (hoveredPos ?? manualPos!) : seq.beat;
  const filledCount = isPinned
    ? Math.max(7, effPos + 1)
    : Math.max(7, Math.min(TOTAL_TOKENS, effPos + 1));
  const activePhase: StepPhase = effPos <= 6 ? 'prefill' : effPos === 7 ? 'decode1' : 'decode2';

  const caption = useMemo(() => {
    if (effPos <= 6) {
      return '按需申请 2 个离散物理块，消除连续预留槽位浪费。';
    }
    if (effPos === 7) {
      return '优先填满未满尾块空槽，无需申请新物理块。';
    }
    return '尾块写满后按需挂入 P3，跨过已被其他请求占用的 P2，实现零外部碎片扩张。';
  }, [effPos]);

  return (
    <InteractiveFigure
      title={title}
      label="PagedAttention 逻辑块、页表与一维物理槽位映射交互图"
      figureRef={figureRef}
      demo={{
        playing: playing && !isPinned,
        onToggle: () => {
          setManualPos(null);
          setHoveredPos(null);
          setPlaying((prev) => !prev);
        },
        label: playing && !isPinned ? '暂停推演' : '继续推演',
      }}
      onReset={() => {
        setManualPos(null);
        setHoveredPos(null);
        setPlaying(true);
        seq.restart();
      }}
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="切换推理阶段"
              value={activePhase}
              onChange={(nextPhase) => {
                setManualPos(null);
                setHoveredPos(null);
                setPlaying(true);
                seq.jumpTo(nextPhase === 'prefill' ? 6 : nextPhase === 'decode1' ? 7 : 8);
              }}
              options={[
                { id: 'prefill', label: 'Prefill (t0..t6)' },
                { id: 'decode1', label: 'Decode 步 1 (写入 t7)' },
                { id: 'decode2', label: 'Decode 步 2 (分配 P3)' },
              ]}
            />
          </div>
        </div>
      }
      caption={caption}
    >
      <StageContent
        effPos={effPos}
        filledCount={filledCount}
        isPinned={isPinned}
        onSelectPos={(pos) => {
          setManualPos((prev) => (prev === pos ? null : pos));
        }}
        onHoverPos={setHoveredPos}
      />
    </InteractiveFigure>
  );
}

export default PagedMappingInteractive;
