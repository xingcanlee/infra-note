import { useMemo, useRef, useState } from 'react';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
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
import {
  buildPrefixCacheLruSteps,
  type PoolBlockSlot,
  type PrefixCacheLruState,
  type QueueNodeSlot,
} from './steps';

export { buildPrefixCacheLruSteps };

export interface PrefixCacheLruInteractiveProps {
  title?: string;
}

const STEP_SHORT_LABELS = [
  '写入入表',
  '逆序释放',
  '命中摘除',
  '追加写',
  '逆序挂尾',
  '队头驱逐',
] as const;

const FOCUS_BY_STEP = [3, 1, 2, 3, 2, 2] as const;

interface HashEntryView {
  key: string;
  texKey: string;
  targetBid: number;
  state: 'empty' | 'cached' | 'hit' | 'evicted';
  desc: string;
}

function getHashEntries(stepIndex: number, beat: number): HashEntryView[] {
  const h0State: HashEntryView['state'] = stepIndex === 2 ? 'hit' : 'cached';

  let h1State: HashEntryView['state'] = 'cached';
  if (stepIndex === 0 && beat === 0) h1State = 'empty';
  else if (stepIndex === 2) h1State = 'hit';
  else if (stepIndex === 5 && beat >= 2) h1State = 'evicted';

  let h2State: HashEntryView['state'] = 'empty';
  if (stepIndex === 3) h2State = beat >= 2 ? 'cached' : 'empty';
  else if (stepIndex === 4) h2State = 'cached';
  else if (stepIndex === 5) h2State = beat >= 1 ? 'evicted' : 'cached';

  return [
    {
      key: 'H0',
      texKey: 'H_0',
      targetBid: 1,
      state: h0State,
      desc: '$A[0..3] \\to B_1$',
    },
    {
      key: 'H1',
      texKey: 'H_1',
      targetBid: 2,
      state: h1State,
      desc:
        h1State === 'evicted'
          ? '已驱逐作废'
          : h1State === 'empty'
            ? '等待写入'
            : '$A[4..7] \\to B_2$',
    },
    {
      key: "H2'",
      texKey: "H_2'",
      targetBid: 3,
      state: h2State,
      desc:
        h2State === 'empty'
          ? '未写入'
          : h2State === 'evicted'
            ? '已驱逐作废'
            : '$B[8..11] \\to B_3$',
    },
  ];
}

function normalizeTone(tone: AnyTone, stepIndex: number, inFreeQueue: boolean): AnyTone {
  if (stepIndex === 5 && tone === 'highlight' && !inFreeQueue) return 'error';
  if (tone === 'highlight') return 'active';
  return tone;
}

function qNode(bid: number, value: string, tone: AnyTone, dashed = false): QueueNodeSlot {
  return {
    id: `q-${bid}`,
    label: `B${bid}`,
    value,
    sublabel: '',
    tone,
    dashed,
  };
}

function mkPool(
  stepIndex: number,
  beat: number,
  base: readonly PoolBlockSlot[],
  queueBids: readonly number[],
): readonly PoolBlockSlot[] {
  if (beat >= 3) return base;
  return base.map((blk, i) => {
    const bid = i + 1;
    const inQ = queueBids.includes(bid);

    if (stepIndex === 0) {
      if (beat === 0 && bid > 1) {
        return {
          ...blk,
          value: 'ref=0',
          tone: 'neutral',
          active: false,
          dimmed: true,
          dashed: true,
        };
      }
      if (beat === 1 && bid > 2) {
        return {
          ...blk,
          value: 'ref=0',
          tone: 'neutral',
          active: false,
          dimmed: true,
          dashed: true,
        };
      }
      return blk;
    }

    if (stepIndex === 1) {
      if (beat === 0 && (bid === 1 || bid === 2)) {
        return { ...blk, value: 'ref=1', tone: 'done', active: true };
      }
      if (beat === 1 && bid === 1) {
        return { ...blk, value: 'ref=1', tone: 'done', active: true };
      }
      return blk;
    }

    if (stepIndex === 2) {
      if (beat === 0 && (bid === 1 || bid === 2)) {
        return { ...blk, value: 'ref=0', tone: 'done', active: false, dimmed: false };
      }
      return blk;
    }

    if (stepIndex === 3) {
      if (beat === 0 && bid === 3) {
        return { ...blk, value: 'ref=0', tone: 'active', active: false, dashed: true };
      }
      return blk;
    }

    if (stepIndex === 4) {
      if (beat === 0 && (bid === 1 || bid === 2)) {
        return { ...blk, value: 'ref=1', tone: 'done', active: true };
      }
      if (beat === 1 && bid === 1) {
        return { ...blk, value: 'ref=1', tone: 'done', active: true };
      }
      return blk;
    }

    if (stepIndex === 5) {
      if (beat === 0 && (bid === 2 || bid === 3)) {
        return { ...blk, value: 'ref=0', tone: 'done', active: false, dashed: false };
      }
      if (beat === 1 && bid === 2) {
        return { ...blk, value: 'ref=0', tone: 'done', active: false, dashed: false };
      }
      if (inQ) return { ...blk, value: 'ref=0' };
      return blk;
    }

    return blk;
  });
}

function buildBeatQueue(
  stepIndex: number,
  beat: number,
  finalQueue: readonly QueueNodeSlot[],
): readonly QueueNodeSlot[] {
  if (beat >= 3) return finalQueue;
  if (stepIndex === 0) return finalQueue;
  if (stepIndex === 1) {
    if (beat === 0) {
      return [
        qNode(3, 'prepend', 'active'),
        qNode(4, 'None', 'neutral', true),
        qNode(5, 'None', 'neutral', true),
        qNode(6, 'None', 'neutral', true),
      ];
    }
    if (beat === 1) {
      return [
        qNode(3, 'prepend', 'active'),
        qNode(4, 'None', 'neutral', true),
        qNode(5, 'None', 'neutral', true),
        qNode(6, 'None', 'neutral', true),
        qNode(2, 'H1', 'done'),
      ];
    }
    return finalQueue;
  }
  if (stepIndex === 2) {
    if (beat === 0) {
      return [
        qNode(3, 'None', 'active'),
        qNode(4, 'None', 'neutral', true),
        qNode(5, 'None', 'neutral', true),
        qNode(6, 'None', 'neutral', true),
        qNode(2, 'H1', 'done'),
        qNode(1, 'H0', 'done'),
      ];
    }
    if (beat === 1) {
      return [
        qNode(3, 'None', 'active'),
        qNode(4, 'None', 'neutral', true),
        qNode(5, 'None', 'neutral', true),
        qNode(6, 'None', 'neutral', true),
        qNode(2, 'H1', 'done', true),
        qNode(1, 'H0', 'done', true),
      ];
    }
    return finalQueue;
  }
  if (stepIndex === 3) {
    if (beat === 0) {
      return [
        qNode(3, 'prepend', 'active'),
        qNode(4, 'None', 'neutral', true),
        qNode(5, 'None', 'neutral', true),
        qNode(6, 'None', 'neutral', true),
      ];
    }
    return finalQueue;
  }
  if (stepIndex === 4) {
    if (beat === 0) {
      return [
        qNode(4, 'None', 'neutral', true),
        qNode(5, 'None', 'neutral', true),
        qNode(6, 'None', 'neutral', true),
        qNode(3, "H2'", 'done'),
      ];
    }
    if (beat === 1) {
      return [
        qNode(4, 'None', 'neutral', true),
        qNode(5, 'None', 'neutral', true),
        qNode(6, 'None', 'neutral', true),
        qNode(3, "H2'", 'done'),
        qNode(2, 'H1', 'done'),
      ];
    }
    return finalQueue;
  }
  if (stepIndex === 5) {
    if (beat === 0) {
      return [qNode(3, "H2'", 'done'), qNode(2, 'H1', 'done'), qNode(1, 'H0', 'done')];
    }
    if (beat === 1) {
      return [qNode(2, 'H1', 'done'), qNode(1, 'H0', 'done')];
    }
    return finalQueue;
  }
  return finalQueue;
}

function getBeatPulseIds(stepIndex: number, beat: number): { pool: number[]; queue: number[] } {
  if (beat >= 3) return { pool: [], queue: [] };
  switch (stepIndex) {
    case 0:
      return { pool: [beat === 0 ? 1 : beat === 1 ? 2 : 3], queue: [] };
    case 1:
      return {
        pool: [beat === 0 ? 3 : beat === 1 ? 2 : 1],
        queue: [beat === 0 ? 3 : beat === 1 ? 2 : 1],
      };
    case 2:
      if (beat === 0) return { pool: [], queue: [1, 2] };
      if (beat === 1) return { pool: [1, 2], queue: [1, 2] };
      return { pool: [1, 2], queue: [3] };
    case 3:
      if (beat === 0) return { pool: [], queue: [3] };
      return { pool: [3], queue: [] };
    case 4:
      return {
        pool: [beat === 0 ? 3 : beat === 1 ? 2 : 1],
        queue: [beat === 0 ? 3 : beat === 1 ? 2 : 1],
      };
    case 5:
      if (beat === 0) return { pool: [4, 5, 6], queue: [] };
      if (beat === 1) return { pool: [3], queue: [] };
      return { pool: [2], queue: [1] };
    default:
      return { pool: [], queue: [] };
  }
}

function LruSvgCanvas({
  state,
  stepIndex,
  beat,
  totalBeats,
  inspectBlock,
  onSelectBlock,
  onHoverBlock,
}: {
  state: PrefixCacheLruState;
  stepIndex: number;
  beat: number;
  totalBeats: number;
  inspectBlock: number;
  onSelectBlock: (bid: number) => void;
  onHoverBlock: (bid: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const visQueue = buildBeatQueue(stepIndex, beat, state.freeQueue);
  const queueBids = visQueue.map((q) => Number(q.id.replace('q-', '')));
  const visPool = mkPool(stepIndex, beat, state.poolBlocks, queueBids);
  const hashEntries = getHashEntries(stepIndex, beat);
  const pulseIds = getBeatPulseIds(stepIndex, beat);
  const blockX = (bid: number) => 16 + bid * 64;

  const queueCount = visQueue.length;
  const slotSpan = 532;
  const nodeW = 56;
  const stepX = queueCount > 0 ? Math.min(86, Math.floor(slotSpan / queueCount)) : 86;
  const totalNodesW = queueCount > 0 ? (queueCount - 1) * stepX + nodeW : 0;
  const queueStartX = 84 + Math.floor((slotSpan - totalNodesW) / 2);

  const nodes: {
    id: string;
    bid: number | null;
    x: number;
    w: number;
    texLabel: string;
    sub: string;
    tone: AnyTone;
    dashed?: boolean;
  }[] = [
    { id: 'head', bid: null, x: 16, w: 56, texLabel: '\\text{HEAD}', sub: '-1', tone: 'neutral' },
    ...visQueue.map((qn, idx) => {
      const bid = Number(qn.id.replace('q-', ''));
      const tone = normalizeTone(qn.tone, stepIndex, true);
      const sub =
        qn.value === 'H0'
          ? '$H_0$'
          : qn.value === 'H1'
            ? '$H_1$'
            : qn.value === "H2'"
              ? "$H_2'$"
              : qn.value === 'prepend'
                ? 'head'
                : 'None';
      return {
        id: qn.id,
        bid,
        x: queueStartX + idx * stepX,
        w: nodeW,
        texLabel: `B_${bid}`,
        sub,
        tone,
        dashed: qn.dashed,
      };
    }),
    { id: 'tail', bid: null, x: 628, w: 56, texLabel: '\\text{TAIL}', sub: '-1', tone: 'neutral' },
  ];

  const poolSubText = (bid: number, inFree: boolean): string => {
    if (bid === 1) return '$H_0$';
    if (bid === 2) {
      if (stepIndex === 0 && beat === 0) return '空闲';
      return stepIndex === 5 && beat >= 2 ? '驱逐' : '$H_1$';
    }
    if (bid === 3) {
      if (stepIndex === 0) return beat >= 2 ? '$A[8..9]$' : '空闲';
      if (stepIndex === 3) return beat >= 2 ? "$H_2'$" : beat === 1 ? '写入中' : '空闲';
      if (stepIndex === 4) return "$H_2'$";
      if (stepIndex === 5) return beat >= 1 ? '驱逐' : "$H_2'$";
      return '无哈希';
    }
    if (stepIndex === 5 && inFree === false && bid >= 4) return 'C 占用';
    return inFree ? 'free' : 'C 占用';
  };

  const nodeXFor = (bid: number) => nodes.find((n) => n.bid === bid)?.x ?? queueStartX;
  const activeCountNow = visPool.filter((b) => !b.value.endsWith('=0')).length;
  const freeCountNow = queueBids.length;
  const evictedCountNow =
    stepIndex === 5 ? (beat === 0 ? 0 : beat === 1 ? 1 : 2) : state.evictedCount;

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="6 块物理池、Hash 索引表与 FreeKVCacheBlockQueue 双向链表交互图"
    >
      <SvgLegend
        x={16}
        y={8}
        itemGap={172}
        items={[
          { label: '新分配 / 待复用块', tone: 'active' },
          { label: '已缓存 / 前缀命中', tone: 'done' },
          { label: '驱逐作废 / B0 哨兵', tone: 'error', hatched: true },
        ]}
      />

      {/* Zone 1 Left: 6-block physical pool + B0 sentinel */}
      <text x={16} y={42} className="wisp-svg-title">
        物理 KV 池
      </text>

      <g>
        <rect
          x={blockX(0)}
          y={52}
          width={56}
          height={68}
          rx={3}
          fill={hatch('error')}
          stroke={toneStrokeVar('error')}
          strokeWidth={1.15}
          strokeDasharray="3 3"
        />
        <SvgTex x={blockX(0) + 28} y={69} width={40} height={18} tex="B_0" tone="error" size={12} />
        <text
          x={blockX(0) + 28}
          y={92}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={toneStrokeVar('error')}
        >
          null
        </text>
        <text x={blockX(0) + 28} y={109} textAnchor="middle" className="wisp-svg-note">
          哨兵
        </text>
      </g>

      {visPool.map((blk, i) => {
        const bid = i + 1;
        const x = blockX(bid);
        const inFree = queueBids.includes(bid);
        const isSel = inspectBlock === bid;
        const isPulsing = pulseIds.pool.includes(bid);
        const tone = normalizeTone(blk.tone, stepIndex, inFree);
        const isEvictedReuse =
          stepIndex === 5 && ((beat >= 1 && bid === 3) || (beat >= 2 && bid === 2));
        const refNum = blk.value.replace('ref=', '');

        return (
          <InteractiveCell
            key={blk.id}
            label={`物理块 B${bid} ${blk.value}`}
            active={isSel}
            onActivate={() => onSelectBlock(bid)}
            onHover={(h) => onHoverBlock(h ? bid : null)}
          >
            <g className="wisp-svg-fade" opacity={blk.dimmed && !isSel ? 0.52 : 1}>
              {isPulsing && (
                <rect
                  x={x - 3}
                  y={49}
                  width={62}
                  height={74}
                  rx={5}
                  fill="none"
                  stroke={toneStrokeVar(isEvictedReuse ? 'error' : tone)}
                  strokeWidth={2}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={x}
                y={52}
                width={56}
                height={68}
                rx={3}
                fill={isEvictedReuse ? hatch('error') : toneFillVar(tone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                strokeWidth={isSel || isPulsing ? 2.1 : 1.15}
                strokeDasharray={blk.dashed ? '3 3' : undefined}
              />
              <SvgTex
                x={x + 28}
                y={69}
                width={40}
                height={18}
                tex={`B_${bid}`}
                tone={tone}
                size={12}
              />
              <SvgTex
                x={x + 28}
                y={89}
                width={50}
                height={18}
                tex={`\\text{ref}=${refNum}`}
                size={11}
              />
              <SvgTex
                x={x + 28}
                y={108}
                width={50}
                height={18}
                text={poolSubText(bid, inFree)}
                muted
                size={11}
              />
            </g>
          </InteractiveCell>
        );
      })}

      {/* Zone 1 Right: Hash Index Table */}
      <text x={486} y={42} className="wisp-svg-title">
        Hash 索引表 (APC)
      </text>
      <text x={684} y={42} textAnchor="end" className="wisp-svg-mono" fill="var(--wisp-muted)">
        {`拍 ${beat + 1}/${totalBeats}`}
      </text>

      {hashEntries.map((he, idx) => {
        const hy = 52 + idx * 24;
        const tone: AnyTone =
          he.state === 'evicted'
            ? 'error'
            : he.state === 'hit' || he.state === 'cached'
              ? 'done'
              : 'neutral';
        const isLinked = inspectBlock === he.targetBid && he.state !== 'empty';
        const isHitBeat = stepIndex === 2 && beat === 0 && he.state === 'hit';
        return (
          <g key={he.key} opacity={he.state === 'empty' ? 0.45 : 1}>
            {isHitBeat && (
              <rect
                x={484}
                y={hy - 2}
                width={202}
                height={25}
                rx={4}
                fill="none"
                stroke={toneStrokeVar('done')}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
              />
            )}
            <rect
              x={486}
              y={hy}
              width={198}
              height={21}
              rx={3}
              fill={he.state === 'evicted' ? hatch('error') : toneFillVar(tone)}
              stroke={isLinked ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
              strokeWidth={isLinked || isHitBeat ? 1.8 : 1}
              strokeDasharray={he.state === 'empty' ? '3 3' : undefined}
            />
            <SvgTex
              x={494}
              y={hy + 10.5}
              width={36}
              height={18}
              anchor="start"
              tex={he.texKey}
              tone={tone}
              size={11.5}
            />
            <SvgTex
              x={676}
              y={hy + 10.5}
              width={136}
              height={18}
              anchor="end"
              text={he.desc}
              tone={tone}
              size={11.5}
            />
          </g>
        );
      })}

      {/* Causal step-by-step animated FlowPaths */}
      {stepIndex === 0 && beat <= 1 && (
        <FlowPath
          d={`M ${blockX(beat === 0 ? 1 : 2) + 28} 122 Q ${(blockX(beat === 0 ? 1 : 2) + 512) / 2} 144, 484 ${beat === 0 ? 62 : 86}`}
          tone="done"
          flow
          speed="fast"
          strokeWidth={1.9}
        />
      )}
      {stepIndex === 3 && beat === 2 && (
        <FlowPath
          d={`M ${blockX(3) + 28} 122 Q ${(blockX(3) + 512) / 2} 144, 484 110`}
          tone="done"
          flow
          speed="fast"
          strokeWidth={1.9}
        />
      )}
      {stepIndex === 3 && beat === 1 && (
        <FlowPath
          d={`M 44 190 Q ${blockX(3)} 146, ${blockX(3) + 28} 122`}
          tone="active"
          flow
          speed="fast"
          strokeWidth={1.8}
        />
      )}
      {(stepIndex === 1 || stepIndex === 4) && beat <= 2 && (
        <FlowPath
          d={(() => {
            const bid =
              stepIndex === 1
                ? beat === 0
                  ? 3
                  : beat === 1
                    ? 2
                    : 1
                : beat === 0
                  ? 3
                  : beat === 1
                    ? 2
                    : 1;
            const nx = nodeXFor(bid) + 28;
            return `M ${blockX(bid) + 28} 122 C ${blockX(bid) + 28} 152, ${nx} 152, ${nx} 188`;
          })()}
          tone={stepIndex === 1 && beat === 0 ? 'active' : 'done'}
          flow
          speed="fast"
          strokeWidth={1.85}
        />
      )}
      {stepIndex === 2 && beat === 1 && (
        <>
          <FlowPath
            d={`M ${nodeXFor(1) + 28} 188 C ${nodeXFor(1) + 28} 150, ${blockX(1) + 28} 150, ${blockX(1) + 28} 122`}
            tone="done"
            flow
            speed="fast"
            strokeWidth={1.9}
          />
          <FlowPath
            d={`M ${nodeXFor(2) + 28} 188 C ${nodeXFor(2) + 28} 150, ${blockX(2) + 28} 150, ${blockX(2) + 28} 122`}
            tone="done"
            flow
            speed="fast"
            strokeWidth={1.9}
          />
        </>
      )}
      {stepIndex === 2 && beat >= 2 && (
        <>
          <FlowPath
            d={`M ${blockX(1) + 28} 122 L ${blockX(1) + 28} 142`}
            tone="done"
            flow
            arrowStart
            arrowEnd={false}
            strokeWidth={1.8}
          />
          <FlowPath
            d={`M ${blockX(2) + 28} 122 L ${blockX(2) + 28} 142`}
            tone="done"
            flow
            arrowStart
            arrowEnd={false}
            strokeWidth={1.8}
          />
        </>
      )}
      {stepIndex === 5 && beat >= 1 && (
        <FlowPath
          d={`M 74 190 Q 124 146, ${blockX(beat === 1 ? 3 : 2) + 28} 122`}
          tone="error"
          flow
          speed="fast"
          strokeWidth={1.9}
        />
      )}

      {/* Zone 2: FreeKVCacheBlockQueue Doubly-Linked List */}
      <text x={16} y={154} className="wisp-svg-mono" fill="var(--wisp-fg)">
        FreeKVCacheBlockQueue
      </text>
      <text x={684} y={154} textAnchor="end" className="wisp-svg-note">
        上弧 next · 下弧 prev
      </text>

      {nodes.slice(0, -1).map((curr, idx) => {
        const nextNode = nodes[idx + 1];
        const x1 = curr.x + curr.w;
        const x2 = nextNode.x;
        const midX = (x1 + x2) / 2;
        const isNextOfSel = curr.bid === inspectBlock;
        const isPrevOfSel = nextNode.bid === inspectBlock;
        const touchesSel = isNextOfSel || isPrevOfSel;
        const arcTone: AnyTone = touchesSel ? 'done' : 'active';

        return (
          <g key={`link-${curr.id}-${nextNode.id}`}>
            <FlowPath
              d={`M ${x1} 204 Q ${midX} 174, ${x2} 204`}
              tone={arcTone}
              active={touchesSel}
              flow={isNextOfSel}
              strokeWidth={isNextOfSel ? 2.0 : 1.2}
            />
            <FlowPath
              d={`M ${x2} 228 Q ${midX} 258, ${x1} 228`}
              tone={isPrevOfSel ? 'active' : 'neutral'}
              active={touchesSel}
              dashed={!isPrevOfSel}
              strokeWidth={isPrevOfSel ? 2.0 : 1.1}
            />
            {isNextOfSel && (
              <SvgTex
                x={midX}
                y={173}
                width={44}
                height={16}
                tex={'\\text{next}'}
                tone="done"
                size={11}
              />
            )}
            {isPrevOfSel && (
              <SvgTex
                x={midX}
                y={259}
                width={44}
                height={16}
                tex={'\\text{prev}'}
                tone="active"
                size={11}
              />
            )}
          </g>
        );
      })}

      {nodes.map((nd) => {
        const isSel = nd.bid !== null && nd.bid === inspectBlock;
        const isQPulsing = nd.bid !== null && pulseIds.queue.includes(nd.bid);
        const inner = (
          <g>
            {isQPulsing && (
              <rect
                x={-3}
                y={-3}
                width={nd.w + 6}
                height={52}
                rx={5}
                fill="none"
                stroke={toneStrokeVar(nd.tone)}
                strokeWidth={2}
                className="wisp-svg-pulse"
              />
            )}
            <rect
              x={0}
              y={0}
              width={nd.w}
              height={46}
              rx={3}
              fill={nd.bid === null ? 'var(--wisp-surface)' : toneFillVar(nd.tone)}
              stroke={
                isSel
                  ? 'var(--wisp-accent)'
                  : nd.bid === null
                    ? 'var(--wisp-border)'
                    : toneStrokeVar(nd.tone)
              }
              strokeWidth={isSel || isQPulsing ? 2.1 : 1.15}
              strokeDasharray={nd.dashed ? '3 3' : undefined}
            />
            <SvgTex
              x={nd.w / 2}
              y={16}
              width={nd.w - 6}
              height={18}
              tex={nd.texLabel}
              tone={nd.bid === null ? undefined : nd.tone}
              size={11.5}
            />
            <SvgTex
              x={nd.w / 2}
              y={35}
              width={nd.w - 6}
              height={16}
              text={nd.sub}
              muted
              size={11}
            />
          </g>
        );

        if (nd.bid === null) {
          return (
            <g
              key={nd.id}
              className="wisp-svg-glide"
              style={{ transform: `translate(${nd.x}px, 192px)` }}
            >
              {inner}
            </g>
          );
        }
        const bid = nd.bid;
        return (
          <g
            key={nd.id}
            className="wisp-svg-glide"
            style={{ transform: `translate(${nd.x}px, 192px)` }}
            opacity={nd.dashed ? 0.56 : 1}
          >
            <InteractiveCell
              label={`空闲链表节点 B${bid}`}
              active={isSel}
              onActivate={() => onSelectBlock(bid)}
              onHover={(h) => onHoverBlock(h ? bid : null)}
            >
              {inner}
            </InteractiveCell>
          </g>
        );
      })}

      {/* Zone 3: Compact VisualBar gauges */}
      <VisualBar
        x={16}
        y={288}
        labelWidth={84}
        maxWidth={154}
        ratio={activeCountNow / 6}
        label="活跃占用"
        valueText={`${activeCountNow}/6 (空 ${freeCountNow})`}
        tone="active"
      />
      <VisualBar
        x={368}
        y={288}
        labelWidth={84}
        maxWidth={154}
        ratio={evictedCountNow > 0 ? evictedCountNow / 6 : state.hitCount / 6}
        label={evictedCountNow > 0 ? '淘汰作废' : '前缀命中'}
        valueText={
          evictedCountNow > 0
            ? `${evictedCountNow} 块 (${evictedCountNow === 1 ? "H2'" : "H1, H2'"} 已删)`
            : `${state.hitCount} 块 (免重算)`
        }
        tone={evictedCountNow > 0 ? 'error' : 'done'}
        hatched={evictedCountNow > 0}
      />
    </SvgStage>
  );
}

export function PrefixCacheLruInteractive({
  title = '图 6：6 块物理池的前缀命中摘除、逆序释放与队头驱逐推演',
}: PrefixCacheLruInteractiveProps) {
  assertMaxHues(['active', 'done', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const steps = useMemo(() => buildPrefixCacheLruSteps(), []);
  const [stepIndex, setStepIndex] = useState<number>(2);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);
  const currentStep = steps[stepIndex] ?? steps[0];

  const [selectedBlock, setSelectedBlock] = useState<number>(1);
  const [hoveredBlock, setHoveredBlock] = useState<number | null>(null);
  const inspectBlock = hoveredBlock ?? selectedBlock;

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: stepIndex,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const next = (stepIndex + 1) % steps.length;
          setStepIndex(next);
          setSelectedBlock(FOCUS_BY_STEP[next] ?? 1);
        }
      : undefined,
  });

  const dynamicCaption = useMemo(() => {
    const queueBids = currentStep.state.freeQueue.map((q) => Number(q.id.replace('q-', '')));
    const qIdx = queueBids.indexOf(inspectBlock);
    const refVal = currentStep.state.poolBlocks[inspectBlock - 1]?.value ?? 'ref=0';
    const refNum = refVal.replace('ref=', '');
    const ptrDesc =
      qIdx === -1
        ? '已从空闲链表摘除（prev = None, next = None）'
        : `位于空闲链表，prev = ${qIdx === 0 ? 'HEAD' : `$B_${queueBids[qIdx - 1]}$`}，next = ${qIdx === queueBids.length - 1 ? 'TAIL' : `$B_${queueBids[qIdx + 1]}$`}`;
    return `${currentStep.caption} 当前追踪 $B_${inspectBlock}$（$\\text{ref\\_cnt} = ${refNum}$）：${ptrDesc}。`;
  }, [currentStep, inspectBlock]);

  return (
    <InteractiveFigure
      title={title}
      label="六块物理 KV 池的链式前缀命中、逆序释放 LRU 队列与队头驱逐推演"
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
        label: tourPlaying ? '停止全程连播' : '跨阶段全程连播',
      }}
      onReset={() => {
        setTourPlaying(false);
        setStepIndex(2);
        setSelectedBlock(1);
        setHoveredBlock(null);
        seq.restart();
      }}
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <div className="wisp-play-bar" role="group" aria-label="切换推演阶段">
              {STEP_SHORT_LABELS.map((lbl, idx) => (
                <button
                  key={lbl}
                  type="button"
                  className="wisp-play-btn"
                  data-active={stepIndex === idx ? 'true' : undefined}
                  onClick={() => {
                    setTourPlaying(false);
                    if (idx === stepIndex) {
                      seq.restart();
                    } else {
                      setStepIndex(idx);
                      setSelectedBlock(FOCUS_BY_STEP[idx] ?? 1);
                    }
                  }}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <span className="wisp-tl-bar__hint">
            当前页循环演示动作先后顺序 · 右上角按钮可连续串播全部 6 阶段
          </span>
        </div>
      }
      caption={dynamicCaption}
    >
      <LruSvgCanvas
        state={currentStep.state}
        stepIndex={stepIndex}
        beat={seq.beat}
        totalBeats={seq.totalBeats}
        inspectBlock={inspectBlock}
        onSelectBlock={(bid) => {
          setSelectedBlock(bid);
        }}
        onHoverBlock={setHoveredBlock}
      />
    </InteractiveFigure>
  );
}

export default PrefixCacheLruInteractive;
