import { useMemo, useState } from 'react';
import { KvStepper, useKvPlayback } from '../../../interactive/KvPlayback';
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

const STEP_SHORT_LABELS = ['A 写入', 'A 归还', 'B 命中', 'B 续写', 'B 归还', 'C 取块'] as const;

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
      key: 'h0',
      texKey: 'h_0',
      targetBid: 1,
      state: h0State,
      desc: '$A[0..3] \\to P_1$',
    },
    {
      key: 'h1',
      texKey: 'h_1',
      targetBid: 2,
      state: h1State,
      desc:
        h1State === 'evicted'
          ? '索引已移除'
          : h1State === 'empty'
            ? '等待写入'
            : '$A[4..7] \\to P_2$',
    },
    {
      key: "h2'",
      texKey: "h_2'",
      targetBid: 3,
      state: h2State,
      desc:
        h2State === 'empty'
          ? '未写入'
          : h2State === 'evicted'
            ? '索引已移除'
            : '$B[8..11] \\to P_3$',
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
    label: `P${bid}`,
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
      if (beat <= 1 && (bid === 1 || bid === 2)) {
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
  if (stepIndex === 0) {
    if (beat === 0)
      return [qNode(2, 'None', 'neutral', true), qNode(3, 'None', 'neutral', true), ...finalQueue];
    if (beat === 1) return [qNode(3, 'None', 'neutral', true), ...finalQueue];
    return finalQueue;
  }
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
        qNode(2, 'h1', 'done'),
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
        qNode(2, 'h1', 'done'),
        qNode(1, 'h0', 'done'),
      ];
    }
    if (beat === 1) {
      return [
        qNode(3, 'None', 'active'),
        qNode(4, 'None', 'neutral', true),
        qNode(5, 'None', 'neutral', true),
        qNode(6, 'None', 'neutral', true),
        qNode(2, 'h1', 'done', true),
        qNode(1, 'h0', 'done', true),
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
        qNode(3, "h2'", 'done'),
      ];
    }
    if (beat === 1) {
      return [
        qNode(4, 'None', 'neutral', true),
        qNode(5, 'None', 'neutral', true),
        qNode(6, 'None', 'neutral', true),
        qNode(3, "h2'", 'done'),
        qNode(2, 'h1', 'done'),
      ];
    }
    return finalQueue;
  }
  if (stepIndex === 5) {
    if (beat === 0) {
      return [qNode(3, "h2'", 'done'), qNode(2, 'h1', 'done'), qNode(1, 'h0', 'done')];
    }
    if (beat === 1) {
      return [qNode(2, 'h1', 'done'), qNode(1, 'h0', 'done')];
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
        qn.value === 'h0'
          ? '$h_0$'
          : qn.value === 'h1'
            ? '$h_1$'
            : qn.value === "h2'"
              ? "$h_2'$"
              : qn.value === 'prepend'
                ? 'head'
                : 'None';
      return {
        id: qn.id,
        bid,
        x: queueStartX + idx * stepX,
        w: nodeW,
        texLabel: `P_${bid}`,
        sub,
        tone,
        dashed: qn.dashed,
      };
    }),
    { id: 'tail', bid: null, x: 628, w: 56, texLabel: '\\text{TAIL}', sub: '-1', tone: 'neutral' },
  ];

  const poolSubText = (bid: number, inFree: boolean): string => {
    if (bid === 1) return '$h_0$';
    if (bid === 2) {
      if (stepIndex === 0 && beat === 0) return '空闲';
      return stepIndex === 5 && beat >= 2 ? '驱逐' : '$h_1$';
    }
    if (bid === 3) {
      if (stepIndex === 0) return beat >= 2 ? '$A[8..9]$' : '空闲';
      if (stepIndex === 3) return beat >= 2 ? "$h_2'$" : beat === 1 ? '写入中' : '空闲';
      if (stepIndex === 4) return "$h_2'$";
      if (stepIndex === 5) return beat >= 1 ? '驱逐' : "$h_2'$";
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
        itemGap={144}
        items={[
          { label: '新分配 / 待复用块', tone: 'active' },
          { label: '已缓存 / 前缀命中', tone: 'done' },
          { label: '驱逐作废', tone: 'error', hatched: true },
          { label: 'P0 保留', tone: 'neutral', hatched: true },
        ]}
      />

      {/* Zone 1 Left: 6-block physical pool + P0 sentinel */}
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
          fill={hatch('neutral')}
          stroke={toneStrokeVar('neutral')}
          strokeWidth={1.15}
          strokeDasharray="3 3"
        />
        <SvgTex
          x={blockX(0) + 28}
          y={69}
          width={40}
          height={18}
          tex="P_0"
          tone="neutral"
          size={12}
        />
        <text
          x={blockX(0) + 28}
          y={92}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={toneStrokeVar('neutral')}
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
            label={`物理块 P${bid} ${blk.value}`}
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
                  rx={4}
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
                tex={`P_${bid}`}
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
        {`进度 ${beat + 1}/${totalBeats}`}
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
          d={`M ${blockX(beat === 1 ? 3 : 2) + 28} 168 V 122`}
          tone="error"
          flow
          speed="fast"
          strokeWidth={1.9}
        />
      )}

      {/* Zone 2: FreeKVCacheBlockQueue Doubly-Linked List */}
      <text x={16} y={154} className="wisp-svg-mono" fill="var(--wisp-fg)">
        空闲队列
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
                rx={4}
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
              label={`空闲链表节点 P${bid}`}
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
        label={evictedCountNow > 0 ? '移除索引' : '前缀命中'}
        valueText={evictedCountNow > 0 ? `${evictedCountNow} 块` : `${state.hitCount} 块 (免重算)`}
        tone={evictedCountNow > 0 ? 'error' : 'done'}
        hatched={evictedCountNow > 0}
      />
    </SvgStage>
  );
}

export function PrefixCacheLruInteractive({
  title = '图 3：块的归还、命中与重新分配',
}: PrefixCacheLruInteractiveProps) {
  assertMaxHues(['active', 'done', 'error']);

  const steps = useMemo(() => buildPrefixCacheLruSteps(), []);
  const [selectedBlock, setSelectedBlock] = useState<number | null>(null);
  const [hoveredBlock, setHoveredBlock] = useState<number | null>(null);
  const player = useKvPlayback(steps.length * 4, 3, 1400, () => {
    setSelectedBlock(null);
    setHoveredBlock(null);
  });
  const stepIndex = Math.floor(player.frame / 4);
  const beat = player.frame % 4;
  const currentStep = steps[stepIndex];
  const pulse = getBeatPulseIds(stepIndex, beat);
  const inspectBlock =
    hoveredBlock ?? selectedBlock ?? pulse.pool[0] ?? pulse.queue[0] ?? FOCUS_BY_STEP[stepIndex];
  const operation = [
    ['P1 写满，登记 h0', 'P2 写满，登记 h1', 'P3 写入 2 个 token', 'A 写入完成'],
    ['P3 未写满，插入队头', 'P2 保留索引，加入队尾', 'P1 保留索引，加入队尾', 'A 释放完成'],
    ['匹配前缀 h0、h1', '定位队列中的 P1、P2', '取出 P1、P2，增加引用', 'B 复用 8 个 token'],
    ['队头 P3 可分配', 'P3 写入位置 8 到 11', '登记新块的索引', 'B 写入完成'],
    ['P3 加入队尾', 'P2 加入队尾', 'P1 加入队尾', 'B 释放完成'],
    [
      'C 分配 P4、P5、P6',
      'C 复用 P3 的空间，删除旧索引',
      'C 复用 P2 的空间，删除 h1',
      '仅剩 P1 可供前缀复用',
    ],
  ][stepIndex][beat];
  const queue = buildBeatQueue(stepIndex, beat, currentStep.state.freeQueue);
  const queueBids = queue.map((node) => Number(node.id.slice(2)));
  const pool = mkPool(stepIndex, beat, currentStep.state.poolBlocks, queueBids);
  const hashes = getHashEntries(stepIndex, beat);
  function selectBlock(id: number) {
    player.pause();
    setSelectedBlock(id);
  }
  const qIdx = queueBids.indexOf(inspectBlock);
  const ref = pool[inspectBlock - 1]?.value.replace('ref=', '');
  const location = qIdx === -1 ? '不在空闲队列里' : `排在空闲队列第 ${qIdx + 1} 位`;
  const dynamicCaption = `${beat < 3 ? STEP_SHORT_LABELS[stepIndex] + '。' : currentStep.caption} $P_${inspectBlock}$ 的引用计数是 ${ref}，${location}。`;

  return (
    <InteractiveFigure
      title={title}
      label="请求用完的块怎样回到空闲队列，下一条请求还能复用哪些块"
      figureRef={player.figureRef}
      demo={player.demo}
      onReset={player.reset}
      controls={
        <>
          <div className="wisp-tl-bar">
            <div className="wisp-tl-bar__left">
              <div className="wisp-play-bar" role="group" aria-label="切换推演阶段">
                {STEP_SHORT_LABELS.map((lbl, idx) => (
                  <button
                    key={lbl}
                    type="button"
                    className="wisp-play-btn"
                    data-active={stepIndex === idx ? 'true' : undefined}
                    aria-pressed={stepIndex === idx}
                    onClick={() => player.preview(idx * 4, idx * 4 + 3)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <KvStepper player={player}>{operation}</KvStepper>
        </>
      }
      caption={dynamicCaption}
    >
      <div className="kv-compact">
        <div className="kv-compact__heading">
          <b>物理块</b>
          <span>
            <Tex tex="P_0" /> 是保留空块，不入队
          </span>
        </div>
        <div className="kv-compact__grid" data-cols="3">
          {pool.map((block, i) => {
            const id = i + 1;
            const hash = hashes.find((h) => h.targetBid === id);
            const indexed = hash?.state === 'hit' || hash?.state === 'cached';
            const inQueue = queueBids.includes(id);
            return (
              <button
                key={id}
                type="button"
                className="kv-compact__cell"
                aria-pressed={id === inspectBlock}
                onClick={() => selectBlock(id)}
                data-kind={
                  hash?.state === 'evicted'
                    ? 'error'
                    : indexed
                      ? 'done'
                      : inQueue
                        ? 'empty'
                        : 'active'
                }
              >
                <b>
                  <Tex tex={`P_${id}`} /> · 引用 {block.value.replace('ref=', '')}
                </b>
                <span>
                  {indexed ? (
                    <>
                      <Tex tex={hash.texKey} />
                      {hash.state === 'hit' ? ' 命中' : ' 可用'}
                    </>
                  ) : hash?.state === 'evicted' ? (
                    '旧索引已删，C 已接手'
                  ) : inQueue ? (
                    '空闲'
                  ) : (
                    '使用中'
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <div className="kv-compact__heading">
          <b>空闲队列</b>
          <span>左侧为队头</span>
        </div>
        <div className="kv-compact__grid" data-cols="6">
          {queueBids.map((id) => (
            <span
              className="kv-compact__cell"
              key={id}
              data-current={pulse.queue.includes(id) || undefined}
              data-selected={id === inspectBlock || undefined}
            >
              <Tex tex={`P_${id}`} />
            </span>
          ))}
        </div>
        <div className="kv-compact__status">
          引用数为 0 的块可以重新分配。索引仍在时，后续请求仍可命中该块。
        </div>
      </div>
      <LruSvgCanvas
        state={currentStep.state}
        stepIndex={stepIndex}
        beat={beat}
        totalBeats={4}
        inspectBlock={inspectBlock}
        onSelectBlock={selectBlock}
        onHoverBlock={setHoveredBlock}
      />
    </InteractiveFigure>
  );
}

export default PrefixCacheLruInteractive;
