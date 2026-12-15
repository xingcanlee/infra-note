import { useState } from 'react';
import './paged-mapping.css';
import { KvStepper, useKvPlayback } from '../../interactive/KvPlayback';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  SvgLegend,
  SvgStage,
  SvgTex,
  Tex,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

const BLOCK_SIZE = 4;
const NUM_PHYS_BLOCKS = 8;
const LOGICAL_BLOCKS_A = [7, 1, 3] as const;

interface PagedMappingStepState {
  position: number;
  logical: number;
  page: number;
  offset: number;
  slot: number;
}

export function buildPagedMappingSteps(): Step<PagedMappingStepState>[] {
  // Show each write separately. The two prompt chunks contain four and three positions.
  const captions = [
    '首批写入位置 0 到 3。$L_0$ 指向 $P_7$，所以第一笔 KV 写入槽号 28。',
    '位置 1 和位置 0 在同一页。块号不变，块内偏移从 0 变成 1。',
    '位置 2 写入 $P_7$ 的第三格。这一页还剩一格。',
    '位置 3 填满 $P_7$。页表里仍然只有一个块号。',
    '第二批从位置 4 进入 $L_1$，页表变成 [7, 1]。槽号从 31 跳到 4，前 4 个 token 的 KV 不用搬。',
    '位置 5 写入 $P_1$ 的第二格。记住槽号 5，稍后可以回查。',
    '7 个输入全部写完。$P_7$ 存前 4 个，$P_1$ 存后 3 个，还剩一格。',
    '位置 7 填满了 $P_1$。页表仍为 [7, 1]，没有申请新块。',
    '位置 8 写进 $P_3$ 的第一格，槽号是 12。页表变成 [7, 1, 3]。',
  ];
  return captions.map((caption, position) => {
    const logical = Math.floor(position / BLOCK_SIZE);
    const page = LOGICAL_BLOCKS_A[logical];
    const offset = position % BLOCK_SIZE;
    const slot = page * BLOCK_SIZE + offset;
    const label =
      offset === 0
        ? `取得 P${page}`
        : offset === BLOCK_SIZE - 1
          ? `填满 P${page}`
          : `写入 P${page}`;
    return { label, caption, state: { position, logical, page, offset, slot } };
  });
}

const mappingSteps = buildPagedMappingSteps();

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
  return Array.from({ length: NUM_PHYS_BLOCKS }, (_, p) => {
    const logical = LOGICAL_BLOCKS_A.findIndex((page) => page === p);
    const tokenBase = logical * BLOCK_SIZE;
    if (logical >= 0 && tokenBase < filledCount) {
      const usedSlots = Math.min(BLOCK_SIZE, filledCount - tokenBase);
      return {
        id: p,
        tag: `$P_${p}$ · $L_${logical}$`,
        usedSlots,
        isTailBlock: usedSlots < BLOCK_SIZE,
        tone: 'active',
        tokenBase,
      };
    }
    if (p === 0)
      return { id: 0, tag: '$P_0$ · 保留', usedSlots: 0, isTailBlock: false, tone: 'neutral' };
    if (p === 2) {
      return {
        id: 2,
        tag: '$P_2$ · 其他请求',
        usedSlots: BLOCK_SIZE,
        isTailBlock: false,
        tone: 'neutral',
        isOtherReq: true,
      };
    }
    return {
      id: p,
      tag: `$P_${p}$`,
      usedSlots: 0,
      isTailBlock: false,
      tone: 'neutral',
      dashed: true,
    };
  });
}

function tokX(idx: number): number {
  const blk = Math.floor(idx / BLOCK_SIZE);
  const off = idx % BLOCK_SIZE;
  return 76 + blk * 200 + off * 46;
}

function AddressPath({ d, phase }: { d: string; phase: number }) {
  return (
    <g>
      <FlowPath d={d} tone="done" strokeWidth={1.7} />
      <path
        className="kv-address-trace"
        d={d}
        pathLength={1}
        stroke={toneStrokeVar('done')}
        style={{ animationDelay: phase * 300 + 'ms' }}
        strokeWidth={4}
        strokeLinecap="round"
        fill="none"
        pointerEvents="none"
      />
    </g>
  );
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

  const { logical: j, offset: o, page: physBlk, slot: slotId } = mappingSteps[effPos].state;
  const pool = buildPhysicalPool(filledCount);

  const selTokCenterX = tokX(effPos) + 20;
  const formulaEntryX = Math.max(384, Math.min(620, selTokCenterX));
  const rowCenterY = 140 + j * 26;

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
        itemGap={84}
        items={[
          { label: '有效槽位', tone: 'active' },
          { label: '命中寻址', tone: 'done' },
          { label: '末块余量', tone: 'highlight', hatched: true, dashed: true },
          { label: '空闲块', tone: 'neutral', dashed: true },
        ]}
      />
      <g>
        <rect
          x={352}
          y={8}
          width={11}
          height={11}
          rx={3}
          fill={hatch('neutral')}
          stroke={toneStrokeVar('neutral')}
          strokeWidth={1.1}
        />
        <text x={368} y={17.5} className="wisp-svg-note">
          其他请求 / P0 保留
        </text>
      </g>

      <text x={684} y={20} textAnchor="end" className="wisp-svg-mono" fill="var(--wisp-muted)">
        {isPinned
          ? `查看位置 ${effPos} · 显存 32 槽`
          : `已写入 ${filledCount} 个 token · 显存 32 槽`}
      </text>

      {/* Zone 1: Logical Token Sequence L0, L1, L2 (4 slots per logical block) */}
      {[
        { tex: 'L_0\\;[0..3]', x: 72, w: 186, visible: true },
        { tex: 'L_1\\;[4..7]', x: 272, w: 186, visible: filledCount >= 5 },
        { tex: 'L_2\\;[8..11]', x: 472, w: 186, visible: filledCount >= 9 },
      ].map((grp) => (
        <g key={grp.tex} className="wisp-svg-fade">
          <SvgTex
            x={grp.x + grp.w / 2}
            y={34}
            width={76}
            height={16}
            tex={grp.tex}
            tone={grp.visible ? 'active' : 'neutral'}
            size={11}
          />
          <rect
            x={grp.x}
            y={43}
            opacity={grp.visible ? 0.92 : 0.28}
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
        const isValidPos = idx < mappingSteps.length;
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
            label={`逻辑 token t${idx}`}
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
      <AddressPath key={'query-' + effPos} d={arrow1Path} phase={0} />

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
        逻辑块号
      </text>
      <text x={164} y={118} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-muted)">
        物理块与槽号范围
      </text>
      <text x={272} y={118} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-muted)">
        已用槽位
      </text>

      {LOGICAL_BLOCKS_A.map((pb, idx) => {
        const allocated = filledCount >= idx * BLOCK_SIZE + 1;
        const isHitRow = j === idx;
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
            <SvgTex
              x={56}
              y={rowY + 13}
              width={54}
              height={20}
              size={12}
              tone={isHitRow ? 'done' : undefined}
              tex={`L_${idx}`}
            />
            <SvgTex
              x={164}
              y={rowY + 13}
              width={130}
              height={20}
              size={11}
              tone={isHitRow ? 'done' : undefined}
              text={
                allocated
                  ? `$P_${pb}$（槽 ${pb * BLOCK_SIZE} 到 ${(pb + 1) * BLOCK_SIZE - 1}）`
                  : '未分配'
              }
            />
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
      <AddressPath
        key={'table-' + effPos}
        d={`M 343 ${rowCenterY} L 313 ${rowCenterY}`}
        phase={1}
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
        页表映射寻址（逻辑位置 {effPos}）
      </text>
      <SvgTex
        x={358}
        y={142}
        width={316}
        height={22}
        anchor="start"
        tex={`\\text{块号与偏移：}\\; j=\\lfloor ${effPos}/4\\rfloor=${j},\\quad o=${effPos}\\bmod 4=${o}`}
        tone="active"
        size={11.5}
      />
      <SvgTex
        x={358}
        y={168}
        width={316}
        height={22}
        anchor="start"
        tex={`\\text{查页表得：}\\; b=\\text{block\\_table}[${j}]=${physBlk}`}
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
      <AddressPath
        key={'slot-' + effPos}
        d={`M 164 207 C 164 226, ${hitSlotCenterX} 226, ${hitSlotCenterX} 245`}
        phase={2}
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
                  ? `t_${blk.tokenBase + s}`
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
                        : blk.isOtherReq || blk.id === 0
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
                    <SvgTex
                      x={sx + 8.5}
                      y={by + 17}
                      width={17}
                      height={16}
                      size={10}
                      tone={isHitSlot ? 'done' : blk.tone}
                      tex={tokTxt}
                    />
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

            <SvgTex
              x={bx + 39}
              y={by + 62}
              width={78}
              height={18}
              size={10.5}
              tone={isSpotBlk ? 'done' : blk.tone}
              text={blk.tag}
            />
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
        label="末块余量（最多 3 槽）"
        valueText={`${slackSlots}/${claimedSlots} (${Math.round(slackRatio * 100)}%)`}
        tone="highlight"
        hatched={slackSlots > 0}
      />
    </SvgStage>
  );
}

export function PagedMappingInteractive({
  title = '图 2：从逻辑位置到物理槽号',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const [manualPos, setManualPos] = useState<number | null>(null);
  const [hoveredPos, setHoveredPos] = useState<number | null>(null);
  const player = useKvPlayback(mappingSteps.length, 0, 1350, () => {
    setManualPos(null);
    setHoveredPos(null);
  });
  // Reading a previous slot should leave every allocated page intact.
  const step = mappingSteps[player.frame];
  const filledCount = step.state.position + 1;
  const inspectPos = player.playing ? null : (hoveredPos ?? manualPos);
  const isPinned = inspectPos !== null && inspectPos < filledCount;
  const effPos = isPinned ? inspectPos : step.state.position;
  const { page, slot, offset } = mappingSteps[effPos].state;
  function selectPosition(pos: number) {
    if (pos >= filledCount) return;
    player.pause();
    setManualPos((prev) => (prev === pos ? null : pos));
  }
  const caption = isPinned
    ? `位置 ${effPos} 在 P${page} 的第 ${offset + 1} 格，对应槽号 ${slot}。请求 A 已写入 ${filledCount} 个 token。`
    : step.caption;

  return (
    <InteractiveFigure
      title={title}
      label="PagedAttention 逻辑块、页表与一维物理槽位映射交互图"
      figureRef={player.figureRef}
      demo={player.demo}
      onReset={player.reset}
      controls={
        <>
          <KvStepper player={player}>
            {isPinned ? '回查' : step.label} · 位置 {effPos} · 槽号 {slot}
          </KvStepper>
        </>
      }
      caption={caption}
    >
      <div className="kv-compact">
        <div className="kv-compact__heading">
          <b>请求 A 已写入 {filledCount} 个 token</b>
          <span>页表 [{LOGICAL_BLOCKS_A.slice(0, step.state.logical + 1).join(', ')}]</span>
        </div>
        {LOGICAL_BLOCKS_A.map((physical, logical) => {
          const allocated = logical * BLOCK_SIZE < filledCount;
          return (
            <div key={physical} className="kv-compact__pages">
              <span>
                <Tex tex={`L_${logical}`} />
                <br />
                {allocated ? <Tex tex={`P_${physical}`} /> : '未分配'}
              </span>
              <div className="kv-compact__grid">
                {Array.from({ length: BLOCK_SIZE }, (_, offset) => {
                  const position = logical * BLOCK_SIZE + offset;
                  const address = physical * BLOCK_SIZE + offset;
                  return position < filledCount ? (
                    <button
                      type="button"
                      key={offset}
                      className="kv-compact__cell"
                      data-kind={position === effPos ? 'done' : 'active'}
                      aria-pressed={position === manualPos}
                      data-selected={position === effPos || undefined}
                      onClick={() => selectPosition(position)}
                    >
                      <b>位置 {position}</b>
                      <span>槽 {address}</span>
                    </button>
                  ) : (
                    <span key={offset} className="kv-compact__cell" data-kind="empty">
                      {allocated ? '空槽 ' + address : '未分配'}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
        <div className="kv-compact__status">
          位置 {effPos} 在 <Tex tex={`P_${page}`} />
          ，块内偏移为 {offset}，槽号为{' '}
          <Tex tex={`${page} \\times ${BLOCK_SIZE} + ${offset} = ${slot}`} />。
        </div>
      </div>
      <StageContent
        effPos={effPos}
        filledCount={filledCount}
        isPinned={isPinned}
        onSelectPos={selectPosition}
        onHoverPos={(pos) =>
          setHoveredPos(!player.playing && pos !== null && pos < filledCount ? pos : null)
        }
      />
    </InteractiveFigure>
  );
}

export default PagedMappingInteractive;
