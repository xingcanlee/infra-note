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
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  usePhaseSequence,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type InterleaveMode = '1' | '4';

export interface DcpSlotStepState {
  stepIndex: number;
  formulaTex: string;
}

const LOGICAL_BLOCK_TABLE = [3, 7] as const;
const BLOCK_SIZE = 4;
const KERNEL_BLOCK_SIZE = 2;
const DCP_SIZE = 2;
const VIRTUAL_BLOCK_SIZE = BLOCK_SIZE * DCP_SIZE;

function computeSlotInfo(
  pos: number,
  interleave: number,
  rank: number,
): {
  isLocal: boolean;
  localPos: number;
  slotId: number;
  ownerRank: number;
} {
  const vBlkIdx = Math.floor(pos / VIRTUAL_BLOCK_SIZE);
  const vBlkOff = pos % VIRTUAL_BLOCK_SIZE;
  const ownerRank = Math.floor(vBlkOff / interleave) % DCP_SIZE;
  const isLocal = ownerRank === rank;
  const rounds = Math.floor(vBlkOff / (interleave * DCP_SIZE));
  const rem = vBlkOff % interleave;
  const localOff = rounds * interleave + rem;
  const localPos = vBlkIdx * BLOCK_SIZE + localOff;
  const blkIdx = Math.floor(localPos / BLOCK_SIZE);
  const blkOff = localPos % BLOCK_SIZE;
  const physBlk = LOGICAL_BLOCK_TABLE[blkIdx] ?? 0;
  const slotId = isLocal ? physBlk * BLOCK_SIZE + blkOff : -1;
  return { isLocal, localPos, slotId, ownerRank };
}

export function buildDcpSlotMappingSteps(): Step<DcpSlotStepState>[] {
  assertMaxHues(['active', 'done', 'highlight']);
  return [
    {
      label: '虚拟块划分',
      state: {
        stepIndex: 0,
        formulaTex: '$B_{\\text{virt}} = B_s \\times \\text{dcp\\_size} = 4 \\times 2 = 8$',
      },
      caption:
        '把两个相邻调度块合并为 1 个容量 8 的虚拟块：位置 0..7 落入虚拟块 0（页表项 3），位置 8..15 落入虚拟块 1（页表项 7）。',
    },
    {
      label: '交错归属判定',
      state: {
        stepIndex: 1,
        formulaTex: '$\\text{rank} = \\lfloor (p \\bmod 8) / I \\rfloor \\bmod 2$',
      },
      caption:
        '按交错粒度划分归属：粒度取 1 时奇偶逐 token 交错；粒度取 4 时整块连续归属，满足 SFA 与 PD 传输对齐约束。',
    },
    {
      label: '物理槽位映射',
      state: {
        stepIndex: 2,
        formulaTex:
          '$\\text{slot} = \\text{block\\_table}[\\lfloor p_{\\text{local}}/4 \\rfloor] \\times 4 + (p_{\\text{local}} \\bmod 4)$',
      },
      caption:
        '每张卡仅保留自身拥有位置的有效物理槽位（12..15 与 28..31），非本地位置统一填为 PAD_SLOT_ID = -1。',
    },
    {
      label: '算子块与 SFA 索引',
      state: {
        stepIndex: 3,
        formulaTex:
          '$B=4,\\; B_k=2 \\Rightarrow [3, 7] \\to [6, 7, 14, 15],\\; \\text{Indexer 全量复制}$',
      },
      caption:
        '进入算子前 AttentionGroup 把管理器块表 [3, 7] 展开为算子块 [6, 7, 14, 15]；SFA 开启 DCP 时主 KV 分片，但 LightningIndexer 缓存须每卡全量复制。',
    },
  ];
}

export default function DcpSlotMappingInteractive({
  title = '图 7：DCP 虚拟块交错分片、槽位映射与算子块展开',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const figureRef = useRef<HTMLElement>(null);
  const [interleaveStr, setInterleaveStr] = useState<InterleaveMode>('1');
  const [manualPos, setManualPos] = useState<number | null>(null);
  const [hoverPos, setHoverPos] = useState<number | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const isPinned = hoverPos !== null || manualPos !== null;

  const seq = usePhaseSequence({
    beats: 16,
    beatMs: 520,
    holdMs: 2200,
    resetKey: interleaveStr,
    autoPlay: true,
    paused: isPinned,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          setHoverPos(null);
          setManualPos(null);
          setInterleaveStr((prev) => (prev === '1' ? '4' : '1'));
        }
      : undefined,
  });

  const interleave = Number(interleaveStr);
  const tracePos = isPinned ? (hoverPos ?? manualPos!) : seq.beat;
  const r0 = computeSlotInfo(tracePos, interleave, 0);
  const r1 = computeSlotInfo(tracePos, interleave, 1);
  const owner = r0.ownerRank;
  const activeRankInfo = owner === 0 ? r0 : r1;
  const vBlkIdx = Math.floor(tracePos / VIRTUAL_BLOCK_SIZE);

  const sfaNote =
    interleave === 4
      ? '当前满足 SFA 对齐约束 ($I = B_s = 4$)：主 KV 1:2 分片，LightningIndexer 每卡全量复制。'
      : '提示：SFA 稀疏模型要求交错粒度 $I = B_s = 4$，以便 LightningIndexer 全量对齐复制。';

  const caption = `交错粒度 $I=${interleave}$、当前追踪 $t_{${tracePos}}$（虚拟块 ${vBlkIdx}，页表项 ${LOGICAL_BLOCK_TABLE[vBlkIdx]}）：归属 Rank ${owner}，局部位置 $p_{\\text{local}}=${activeRankInfo.localPos}$ 映射至物理槽 ${activeRankInfo.slotId}（对端卡填 -1）；算子前块表 $[3, 7]$ 按 $B=4 \\to B_k=2$ 展开为 $[6, 7, 14, 15]$。${sfaNote}`;

  return (
    <InteractiveFigure
      title={title}
      label="DCP 虚拟块交错与双端槽位映射"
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
        label: tourPlaying ? '停止交错映射连播' : '交错粒度与槽位连播',
      }}
      caption={caption}
      onReset={() => {
        setTourPlaying(false);
        setInterleaveStr('1');
        setManualPos(null);
        setHoverPos(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 cp_kv_cache_interleave_size"
          value={interleaveStr}
          onChange={(nextInterleave) => {
            setTourPlaying(false);
            setHoverPos(null);
            setManualPos(null);
            if (nextInterleave === interleaveStr) seq.restart();
            else setInterleaveStr(nextInterleave);
          }}
          options={[
            { id: '1', label: 'interleave = 1 (逐 token 交错)' },
            { id: '4', label: 'interleave = 4 (对齐块大小)' },
          ]}
        />
      }
      controls={
        <div className="wisp-step-meta" style={{ width: '100%' }}>
          <div className="wisp-step-meta__controls">
            <span className="wisp-stage-hint">
              自动逐 token 扫过 16 槽映射 · 悬停或点击 token 定格追踪（再点恢复）
            </span>
          </div>
          <span className="wisp-play-status">
            {`t${tracePos} → R${owner} · p_local=${activeRankInfo.localPos} · slot=${activeRankInfo.slotId}`}
          </span>
        </div>
      }
    >
      <DcpSvgStage
        interleave={interleave}
        tracePos={tracePos}
        isPinned={isPinned}
        onSelectPos={(pos) => {
          setTourPlaying(false);
          setManualPos((prev) => (prev === pos ? null : pos));
        }}
        onHoverPos={setHoverPos}
      />
    </InteractiveFigure>
  );
}

function DcpSvgStage({
  interleave,
  tracePos,
  isPinned,
  onSelectPos,
  onHoverPos,
}: {
  interleave: number;
  tracePos: number;
  isPinned: boolean;
  onSelectPos: (pos: number) => void;
  onHoverPos: (pos: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const r0 = computeSlotInfo(tracePos, interleave, 0);
  const r1 = computeSlotInfo(tracePos, interleave, 1);
  const owner = r0.ownerRank;
  const activeRankInfo = owner === 0 ? r0 : r1;
  const vBlkIdx = Math.floor(tracePos / VIRTUAL_BLOCK_SIZE);

  const tokX = (p: number) => 16 + p * 42;
  const selCenterX = tokX(tracePos) + 18.5;
  const targetSlotY = owner === 0 ? 132 : 174;

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="DCP 虚拟序列块、交错分片、双卡本地槽位映射与 Kernel 块展开画布"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={122}
        items={[
          { label: 'R0 本地槽', tone: 'active' },
          { label: 'R1 / 算子块', tone: 'done' },
          { label: 'PAD = -1', tone: 'highlight', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={250}
        anchor="end"
        size={12}
        tex={`r = \\lfloor t / ${interleave} \\rfloor \\bmod 2,\\; B_{\\text{virt}} = ${VIRTUAL_BLOCK_SIZE}`}
      />

      {/* Tier 1: Virtual Sequence Block subtle brackets + 16 Logical Tokens */}
      {[
        { lbl: 'VB 0 (bt[0]=3)', x: 16, w: 330, active: vBlkIdx === 0 },
        { lbl: 'VB 1 (bt[1]=7)', x: 352, w: 332, active: vBlkIdx === 1 },
      ].map((vb) => (
        <g key={vb.lbl} opacity={vb.active ? 1 : 0.45}>
          <line
            x1={vb.x}
            y1={84}
            x2={vb.x + vb.w}
            y2={84}
            stroke="var(--wisp-border)"
            strokeWidth={1.15}
            strokeDasharray="3 3"
          />
          <text
            x={vb.x + vb.w / 2}
            y={96}
            textAnchor="middle"
            className="wisp-svg-mono"
            fill="var(--wisp-muted)"
          >
            {vb.lbl}
          </text>
        </g>
      ))}

      {Array.from({ length: 16 }, (_, p) => {
        const info = computeSlotInfo(p, interleave, 0);
        const tone: AnyTone = info.isLocal ? 'active' : 'done';
        const isSel = p === tracePos;
        const isRevealed = isPinned || p <= tracePos;
        const cx = tokX(p);

        return (
          <InteractiveCell
            key={`tok-${p}`}
            label={`逻辑位置 t${p} 归属 Rank ${info.ownerRank}`}
            active={isSel}
            onActivate={() => onSelectPos(p)}
            onHover={(h) => onHoverPos(h ? p : null)}
          >
            <g className="wisp-svg-fade" opacity={isRevealed ? 1 : 0.34}>
              {isSel && (
                <rect
                  x={cx - 2.5}
                  y={35.5}
                  width={42}
                  height={41}
                  rx={4}
                  fill="none"
                  stroke={toneStrokeVar(tone)}
                  strokeWidth={1.9}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={cx}
                y={38}
                width={37}
                height={36}
                rx={3}
                fill={toneFillVar(tone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                strokeWidth={isSel ? 2.4 : 1.15}
              />
              <text
                x={cx + 18.5}
                y={53}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill={toneStrokeVar(tone)}
              >
                {`t${p}`}
              </text>
              <text x={cx + 18.5} y={67} textAnchor="middle" className="wisp-svg-note">
                {`R${info.ownerRank}`}
              </text>
            </g>
          </InteractiveCell>
        );
      })}

      {/* Trace FlowPath from selected token down into active rank slot */}
      <FlowPath
        d={`M ${selCenterX} 74 C ${selCenterX} 102, ${selCenterX} 114, ${selCenterX} ${targetSlotY}`}
        tone={owner === 0 ? 'active' : 'done'}
        active
        flow
        speed="fast"
        strokeWidth={1.9}
      />
      <text x={16} y={118} className="wisp-svg-title">
        slot_mapping
      </text>
      <g className="wisp-svg-fade" opacity={1}>
        <SvgTex
          x={684}
          y={114}
          width={340}
          anchor="end"
          size={12}
          tone={owner === 0 ? 'active' : 'done'}
          tex={`t_{${tracePos}} \\to p_{\\text{local}}=${activeRankInfo.localPos} \\to \\text{slot}=${activeRankInfo.slotId}`}
        />
      </g>

      {/* Tier 2: Rank 0 & Rank 1 Compact Slot Strips */}
      {[0, 1].map((rank) => {
        const y = rank === 0 ? 132 : 174;
        const rTone: AnyTone = rank === 0 ? 'active' : 'done';
        return (
          <g key={`rank-row-${rank}`}>
            {Array.from({ length: 16 }, (_, p) => {
              const info = computeSlotInfo(p, interleave, rank);
              const isSel = p === tracePos;
              const isRevealed = isPinned || p <= tracePos;
              const cx = tokX(p);
              const cellTone: AnyTone = info.isLocal ? rTone : 'highlight';
              const slotHighlight = isSel;
              return (
                <g
                  key={`slot-${rank}-${p}`}
                  className="wisp-svg-fade"
                  opacity={isRevealed ? (info.isLocal ? 1 : 0.45) : 0.34}
                >
                  <rect
                    x={cx}
                    y={y}
                    width={37}
                    height={32}
                    rx={3}
                    fill={info.isLocal ? toneFillVar(cellTone) : hatch(cellTone)}
                    stroke={slotHighlight ? 'var(--wisp-accent)' : toneStrokeVar(cellTone)}
                    strokeWidth={slotHighlight ? 2.2 : 1}
                  />
                  <text
                    x={cx + 18.5}
                    y={y + 14}
                    textAnchor="middle"
                    className="wisp-svg-mono"
                    fill={toneStrokeVar(cellTone)}
                  >
                    {info.isLocal ? `${info.slotId}` : '-1'}
                  </text>
                  <text x={cx + 18.5} y={y + 26} textAnchor="middle" className="wisp-svg-note">
                    {info.isLocal ? `R${rank}` : 'PAD'}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}

      {/* Gliding focus frame on active rank slot */}
      <g
        className="wisp-svg-glide"
        opacity={1}
        style={{ transform: `translate(${tokX(tracePos) - 2.5}px, ${targetSlotY - 2.5}px)` }}
        pointerEvents="none"
      >
        <rect
          x={0}
          y={0}
          width={42}
          height={37}
          rx={4}
          fill="none"
          stroke={toneStrokeVar(owner === 0 ? 'active' : 'done')}
          strokeWidth={1.9}
          className="wisp-svg-pulse"
        />
      </g>

      {/* Tier 3: BlockTable -> Kernel BlockTable Expansion */}
      <line x1={16} y1={222} x2={684} y2={222} stroke="var(--wisp-border)" strokeWidth={1} />
      <text x={16} y={242} className="wisp-svg-title">
        map_to_kernel_block_table
      </text>
      <SvgTex
        x={684}
        y={239}
        width={210}
        anchor="end"
        muted
        size={12}
        text={`$B=${BLOCK_SIZE} \\to B_k=${KERNEL_BLOCK_SIZE}$ ($1{:}2$ 展开)`}
      />

      {LOGICAL_BLOCK_TABLE.map((pb, idx) => (
        <g key={`bt-${pb}`}>
          <rect
            x={16 + idx * 96}
            y={254}
            width={88}
            height={28}
            rx={3}
            fill={vBlkIdx === idx ? toneFillVar('active') : 'var(--wisp-surface)'}
            stroke={toneStrokeVar('active')}
            strokeWidth={vBlkIdx === idx ? 1.8 : 1}
          />
          <text
            x={60 + idx * 96}
            y={272}
            textAnchor="middle"
            className="wisp-svg-mono"
            fill={toneStrokeVar('active')}
          >
            {`bt[${idx}] = ${pb}`}
          </text>
        </g>
      ))}

      <FlowPath d="M 208 268 L 244 268" tone="done" active flow strokeWidth={1.7} />

      {[6, 7, 14, 15].map((kb, idx) => {
        const isPair = Math.floor(idx / 2) === vBlkIdx;
        return (
          <g
            key={`kbt-${kb}`}
            className="wisp-svg-glide"
            opacity={isPair ? 1 : 0.62}
            style={{ transform: isPair ? 'translateY(-2px)' : 'translateY(0px)' }}
          >
            <rect
              x={250 + idx * 110}
              y={254}
              width={102}
              height={28}
              rx={3}
              fill={toneFillVar('done')}
              stroke={isPair ? 'var(--wisp-accent)' : toneStrokeVar('done')}
              strokeWidth={isPair ? 1.8 : 1.1}
            />
            <text
              x={301 + idx * 110}
              y={272}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={toneStrokeVar('done')}
            >
              {`kbt[${idx}] = ${kb}`}
            </text>
          </g>
        );
      })}

      {/* Minimal SFA constraint note */}
      <SvgTex
        x={16}
        y={303}
        width={420}
        anchor="start"
        size={11.5}
        tone={interleave === 4 ? 'highlight' : undefined}
        muted={interleave !== 4}
        text={
          interleave === 4
            ? 'SFA 对齐生效 ($I = B_s = 4$)：Indexer 每卡全量复制'
            : 'SFA 稀疏模型需设 $I = B_s = 4$ 以对齐 Indexer 全量复制'
        }
      />
      <text x={684} y={307} textAnchor="end" className="wisp-svg-mono" fill="var(--wisp-muted)">
        {isPinned ? `检视 t${tracePos}` : `推进 ${tracePos + 1}/16`}
      </text>
    </SvgStage>
  );
}
