import { useMemo, useState } from 'react';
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
  useSvgDefs,
  type AnyTone,
} from '@/explainers/kit';
import { buildPrefixCacheLruSteps, type PrefixCacheLruState } from './steps';

export { buildPrefixCacheLruSteps };

export interface PrefixCacheLruExplainerProps {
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

interface HashEntryView {
  key: string;
  texKey: string;
  targetBid: number;
  state: 'empty' | 'cached' | 'hit' | 'evicted';
  desc: string;
}

function getHashEntries(stepIndex: number): HashEntryView[] {
  return [
    {
      key: 'H0',
      texKey: 'H_0',
      targetBid: 1,
      state: stepIndex === 2 ? 'hit' : 'cached',
      desc: '$A[0..3] \\to B_1$',
    },
    {
      key: 'H1',
      texKey: 'H_1',
      targetBid: 2,
      state: stepIndex === 2 ? 'hit' : stepIndex === 5 ? 'evicted' : 'cached',
      desc: stepIndex === 5 ? '已驱逐作废' : '$A[4..7] \\to B_2$',
    },
    {
      key: "H2'",
      texKey: "H_2'",
      targetBid: 3,
      state: stepIndex <= 2 ? 'empty' : stepIndex === 5 ? 'evicted' : 'cached',
      desc: stepIndex <= 2 ? '未写入' : stepIndex === 5 ? '已驱逐作废' : '$B[8..11] \\to B_3$',
    },
  ];
}

function normalizeTone(tone: AnyTone, stepIndex: number, inFreeQueue: boolean): AnyTone {
  if (stepIndex === 5 && tone === 'highlight' && !inFreeQueue) return 'error';
  if (tone === 'highlight') return 'active';
  return tone;
}

function LruSvgCanvas({
  state,
  stepIndex,
  inspectBlock,
  onSelectBlock,
  onHoverBlock,
}: {
  state: PrefixCacheLruState;
  stepIndex: number;
  inspectBlock: number;
  onSelectBlock: (bid: number) => void;
  onHoverBlock: (bid: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const queueBids = state.freeQueue.map((q) => Number(q.id.replace('q-', '')));
  const hashEntries = getHashEntries(stepIndex);
  const blockX = (bid: number) => 16 + bid * 64;

  const queueCount = state.freeQueue.length;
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
    ...state.freeQueue.map((qn, idx) => {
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
    if (bid === 2) return stepIndex === 5 ? '驱逐' : '$H_1$';
    if (bid === 3) {
      if (stepIndex === 0) return '$A[8..9]$';
      if (stepIndex === 3 || stepIndex === 4) return "$H_2'$";
      if (stepIndex === 5) return '驱逐';
      return '无哈希';
    }
    return inFree ? 'free' : 'C 占用';
  };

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

      {/* Zone 1 Left: 6-block physical pool + B0 sentinel (no outer gray box) */}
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

      {state.poolBlocks.map((blk, i) => {
        const bid = i + 1;
        const x = blockX(bid);
        const inFree = queueBids.includes(bid);
        const isSel = inspectBlock === bid;
        const tone = normalizeTone(blk.tone, stepIndex, inFree);
        const isEvictedReuse = stepIndex === 5 && (bid === 2 || bid === 3);
        const refNum = blk.value.replace('ref=', '');

        return (
          <InteractiveCell
            key={blk.id}
            label={`物理块 B${bid} ${blk.value}`}
            active={isSel}
            onActivate={() => onSelectBlock(bid)}
            onHover={(h) => onHoverBlock(h ? bid : null)}
          >
            <g className="wisp-svg-fade" opacity={blk.dimmed && !isSel ? 0.56 : 1}>
              <rect
                x={x}
                y={52}
                width={56}
                height={68}
                rx={3}
                fill={isEvictedReuse ? hatch('error') : toneFillVar(tone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                strokeWidth={isSel ? 2.1 : 1.15}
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

      {hashEntries.map((he, idx) => {
        const hy = 52 + idx * 24;
        const tone: AnyTone =
          he.state === 'evicted'
            ? 'error'
            : he.state === 'hit' || he.state === 'cached'
              ? 'done'
              : 'neutral';
        const isLinked = inspectBlock === he.targetBid && he.state !== 'empty';
        return (
          <g key={he.key} opacity={he.state === 'empty' ? 0.45 : 1}>
            <rect
              x={486}
              y={hy}
              width={198}
              height={21}
              rx={3}
              fill={he.state === 'evicted' ? hatch('error') : toneFillVar(tone)}
              stroke={isLinked ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
              strokeWidth={isLinked ? 1.8 : 1}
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

      {/* Touch / Hash hit FlowPath */}
      {stepIndex === 2 && (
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
        const body = (
          <g className="wisp-svg-fade">
            <rect
              x={nd.x}
              y={192}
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
              strokeWidth={isSel ? 2.1 : 1.15}
              strokeDasharray={nd.dashed ? '3 3' : undefined}
            />
            <SvgTex
              x={nd.x + nd.w / 2}
              y={208}
              width={nd.w - 6}
              height={18}
              tex={nd.texLabel}
              tone={nd.bid === null ? undefined : nd.tone}
              size={11.5}
            />
            <SvgTex
              x={nd.x + nd.w / 2}
              y={227}
              width={nd.w - 6}
              height={16}
              text={nd.sub}
              muted
              size={11}
            />
          </g>
        );

        if (nd.bid === null) {
          return <g key={nd.id}>{body}</g>;
        }
        const bid = nd.bid;
        return (
          <InteractiveCell
            key={nd.id}
            label={`空闲链表节点 B${bid}`}
            active={isSel}
            onActivate={() => onSelectBlock(bid)}
            onHover={(h) => onHoverBlock(h ? bid : null)}
          >
            {body}
          </InteractiveCell>
        );
      })}

      {/* Zone 3: Compact VisualBar gauges */}
      <VisualBar
        x={16}
        y={288}
        labelWidth={84}
        maxWidth={154}
        ratio={state.activeCount / 6}
        label="活跃占用"
        valueText={`${state.activeCount}/6 (空 ${state.freeCount})`}
        tone="active"
      />
      <VisualBar
        x={368}
        y={288}
        labelWidth={84}
        maxWidth={154}
        ratio={state.evictedCount > 0 ? state.evictedCount / 6 : state.hitCount / 6}
        label={state.evictedCount > 0 ? '淘汰作废' : '前缀命中'}
        valueText={
          state.evictedCount > 0
            ? `${state.evictedCount} 块 (H1, H2' 已删)`
            : `${state.hitCount} 块 (免重算)`
        }
        tone={state.evictedCount > 0 ? 'error' : 'done'}
        hatched={state.evictedCount > 0}
      />
    </SvgStage>
  );
}

export function PrefixCacheLruExplainer({
  title = '图 6：6 块物理池的前缀命中摘除、逆序释放与队头驱逐推演',
}: PrefixCacheLruExplainerProps) {
  assertMaxHues(['active', 'done', 'error']);

  const steps = useMemo(() => buildPrefixCacheLruSteps(), []);
  const [stepIndex, setStepIndex] = useState<number>(2);
  const currentStep = steps[stepIndex] ?? steps[0];

  const [selectedBlock, setSelectedBlock] = useState<number>(1);
  const [hoveredBlock, setHoveredBlock] = useState<number | null>(null);
  const inspectBlock = hoveredBlock ?? selectedBlock;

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
      onReset={() => {
        setStepIndex(2);
        setSelectedBlock(1);
        setHoveredBlock(null);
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
                  onClick={() => setStepIndex(idx)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <span className="wisp-tl-bar__hint">点击物理块或链表节点追踪 prev/next 与 ref_cnt</span>
        </div>
      }
      caption={dynamicCaption}
    >
      <LruSvgCanvas
        state={currentStep.state}
        stepIndex={stepIndex}
        inspectBlock={inspectBlock}
        onSelectBlock={setSelectedBlock}
        onHoverBlock={setHoveredBlock}
      />
    </InteractiveFigure>
  );
}

export default PrefixCacheLruExplainer;
