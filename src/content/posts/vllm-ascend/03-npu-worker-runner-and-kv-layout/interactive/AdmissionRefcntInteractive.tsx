import './held-blocks.css';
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

export type AdmissionMode = 'naive' | 'patched';

export interface AdmissionStepState {
  mode: AdmissionMode;
  formulaTex: string;
}

export function buildAdmissionRefcntSteps(): Step<AdmissionStepState>[] {
  assertMaxHues(['error', 'done', 'highlight']);
  return [
    {
      label: '上游按表长',
      state: {
        mode: 'naive',
        formulaTex: '$3 - 3 = 0$',
      },
      caption: '上游先限制总块数，再扣掉已有表长 3，结果为 0。',
    },
    {
      label: '昇腾 ref==1 修复',
      state: {
        mode: 'patched',
        formulaTex:
          '$\\text{rem} = \\text{cap}(3) - \\sum[\\text{ref}==1](1) = 2\\;(\\text{遇到 } B_0 \\text{ 早停})$',
      },
      caption: '昇腾从尾部倒序扫描并在 null_block 处早停，仅累加 ref_cnt == 1 的独占块。',
    },
  ];
}

interface BlockItem {
  id: number;
  slotIdx: number;
  x: number;
  title: string;
  refCnt: number;
  isNull: boolean;
  tone: AnyTone;
  note: string;
}

const BLOCKS: readonly BlockItem[] = [
  {
    id: 0,
    slotIdx: 0,
    x: 32,
    title: 'B0 (null)',
    refCnt: 0,
    isNull: true,
    tone: 'neutral',
    note: '空块只占表项，昇腾补丁在这里停止扫描。',
  },
  {
    id: 4,
    slotIdx: 1,
    x: 264,
    title: 'B4 (共享块)',
    refCnt: 2,
    isNull: false,
    tone: 'highlight',
    note: 'A 和 B 共同持有。A 释放后还剩 1 个引用，块仍留在 B 的表里。',
  },
  {
    id: 5,
    slotIdx: 2,
    x: 496,
    title: 'B5 (独占块)',
    refCnt: 1,
    isNull: false,
    tone: 'done',
    note: '只有 A 持有，释放后立即回到空闲队列。',
  },
];

const TOUR_MODES: readonly { mode: AdmissionMode; blockId: number }[] = [
  { mode: 'naive', blockId: 4 },
  { mode: 'patched', blockId: 4 },
];

export default function AdmissionRefcntInteractive({
  title = '图 3：共享前缀块下的滑窗准入误判与 ref_cnt==1 修复',
}: {
  title?: string;
}) {
  assertMaxHues(['error', 'done', 'highlight']);

  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<AdmissionMode>('patched');
  const [selBlock, setSelBlock] = useState<number>(4);
  const [hoverBlock, setHoverBlock] = useState<number | null>(null);
  const [tail, setTail] = useState<'long' | 'short'>('long');
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${mode}-${tail}-${selBlock}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const curIdx = TOUR_MODES.findIndex((t) => t.mode === mode);
          const next = TOUR_MODES[(curIdx + 1) % TOUR_MODES.length] ?? TOUR_MODES[0];
          setHoverBlock(null);
          setMode(next.mode);
          setSelBlock(next.blockId);
        }
      : undefined,
  });

  const effBeat = hoverBlock !== null ? seq.totalBeats - 1 : seq.beat;

  const isNaive = mode === 'naive';
  const demand = tail === 'long' ? 4 : 1;
  const deduction = isNaive
    ? BLOCKS.length
    : BLOCKS.filter((b) => !b.isNull && b.refCnt === 1).length;
  const remaining = Math.min(demand, Math.max(0, 3 - deduction));
  const inspectId = hoverBlock ?? selBlock;
  const sel = BLOCKS.find((b) => b.id === inspectId) ?? BLOCKS[1];

  const basis = isNaive
    ? '上游扣掉表长 3，连哨兵也占一项。'
    : '从右往左，只有 B5 能由 A 单独归还。';
  const caption = `${basis}本次还需预留 ${remaining} 块，池中若只剩 1 块，${remaining > 1 ? '容量不足' : '通过这项检查'}。选中 ${sel.title}。${sel.note}`;

  return (
    <InteractiveFigure
      title={title}
      label="滑窗请求最大持块准入误判与昇腾 ref_cnt == 1 修复"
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
        label: tourPlaying ? '停止对比连播' : '误判与修复对比连播',
      }}
      caption={caption}
      onReset={() => {
        setTourPlaying(false);
        setMode('patched');
        setTail('long');
        setSelBlock(4);
        setHoverBlock(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换准入计算方式"
          value={mode}
          onChange={(nextMode) => {
            setTourPlaying(false);
            setHoverBlock(null);
            setSelBlock(4);
            if (nextMode === mode) seq.restart();
            else setMode(nextMode);
          }}
          options={[
            { id: 'naive', label: '上游按表长' },
            { id: 'patched', label: '昇腾只扣独占块' },
          ]}
        />
      }
      controls={
        <div className="wisp-step-meta" style={{ width: '100%' }}>
          <div className="wisp-step-meta__controls">
            <Segmented
              ariaLabel="未加上限时还需要的块数"
              value={tail}
              options={[
                { id: 'long', label: '还缺 4 块' },
                { id: 'short', label: '还缺 1 块' },
              ]}
              onChange={(next) => {
                setTourPlaying(false);
                setTail(next);
              }}
            />
          </div>
          <span className="wisp-play-status">{`上限 3 · 扣减 ${deduction} · 预留 ${remaining} 块`}</span>
        </div>
      }
    >
      <div className="held-blocks-chart">
        <AdmissionSvg
          mode={mode}
          beat={effBeat}
          inspectId={inspectId}
          onSelectBlock={(id) => {
            setTourPlaying(false);
            setSelBlock(id);
          }}
          onHoverBlock={setHoverBlock}
          deduction={deduction}
          demand={demand}
          remaining={remaining}
        />
      </div>
      <div className="held-blocks-rows">
        <strong>请求 A 的块表</strong>
        {BLOCKS.map((b) => (
          <button
            type="button"
            key={b.id}
            aria-pressed={inspectId === b.id}
            onClick={() => {
              setTourPlaying(false);
              setHoverBlock(null);
              setSelBlock(b.id);
            }}
          >
            <span>B{b.id}</span>
            <span>
              {b.isNull ? '空块哨兵' : b.refCnt === 1 ? '独占 · 1 个引用' : '共享 · 2 个引用'}
            </span>
            <span>
              {isNaive ? '计入表长' : b.isNull ? '停止' : b.refCnt === 1 ? '可回收' : '跳过'}
            </span>
          </button>
        ))}
        <span>
          预留 {remaining} 块，取 {demand} 和 (3 − {deduction}) 中的较小值
        </span>
      </div>
    </InteractiveFigure>
  );
}

function AdmissionSvg({
  mode,
  beat,
  inspectId,
  onSelectBlock,
  onHoverBlock,
  deduction,
  demand,
  remaining,
}: {
  mode: AdmissionMode;
  beat: number;
  inspectId: number;
  onSelectBlock: (id: number) => void;
  onHoverBlock: (id: number | null) => void;
  deduction: number;
  demand: number;
  remaining: number;
}) {
  const { hatch } = useSvgDefs();
  const isNaive = mode === 'naive';

  return (
    <SvgStage
      width={700}
      height={285}
      ariaLabel="Req A 滑窗请求持块链表倒序扫描与共享块引用计数交互图"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={114}
        items={[
          { label: '独占 (ref=1)', tone: 'done' },
          { label: '共享 (ref=2)', tone: 'highlight' },
          { label: '哨兵 null', tone: 'neutral', dashed: true },
          { label: '误扣风险', tone: 'error', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={210}
        anchor="end"
        size={12.5}
        tone={isNaive ? 'error' : 'done'}
        tex={`\\min(${demand},3-${deduction})=${remaining}`}
      />

      {!isNaive && (
        <>
          <FlowPath
            d="M 582 88 C 582 54, 350 54, 350 88"
            tone="done"
            active={beat >= 1}
            dimmed={beat < 1}
            flow={beat >= 1}
            strokeWidth={1.9}
          />
          <g className="wisp-svg-fade" opacity={beat >= 1 ? 1 : 0.25}>
            <SvgTex
              x={466}
              y={52}
              width={190}
              size={12}
              tone={isNaive ? 'error' : 'done'}
              text={'计 $B_5$，跳过 $B_4$ ($\\text{ref}=2$)'}
            />
          </g>

          <FlowPath
            d="M 350 88 C 350 54, 118 54, 118 88"
            tone="highlight"
            active={beat >= 2}
            dimmed={beat < 2}
            flow={beat >= 2}
            dashed
            strokeWidth={1.6}
          />
          <g className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.25}>
            <SvgTex x={234} y={52} width={150} muted size={12} text="遇 $B_0$ (null) 早停" />
          </g>

          {/* Req A horizontal chain connectors */}
        </>
      )}
      {isNaive && (
        <text x={350} y={65} className="wisp-svg-title" textAnchor="middle">
          表长 3，包含 B0 和 B4
        </text>
      )}
      <line x1={204} y1={115} x2={264} y2={115} stroke="var(--wisp-border)" strokeWidth={1.2} />
      <line x1={436} y1={115} x2={496} y2={115} stroke="var(--wisp-border)" strokeWidth={1.2} />

      {/* Three compact physical block cards */}
      {BLOCKS.map((blk) => {
        const isInspect = inspectId === blk.id;
        const countedWrong = isNaive && blk.id !== 5;
        const boxTone: AnyTone = countedWrong ? 'error' : blk.tone;
        const isBeatTarget =
          (beat === 0 && blk.id === 5) ||
          (beat === 1 && blk.id === 4) ||
          (beat === 2 && blk.id === 0);

        return (
          <InteractiveCell
            key={blk.id}
            label={`物理块 ${blk.title}`}
            active={isInspect}
            onActivate={() => onSelectBlock(blk.id)}
            onHover={(h) => onHoverBlock(h ? blk.id : null)}
          >
            {isBeatTarget && (
              <rect
                x={blk.x - 3}
                y={87}
                width={178}
                height={56}
                rx={5}
                fill="none"
                stroke={toneStrokeVar(boxTone)}
                strokeWidth={2}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={blk.x}
              y={90}
              width={172}
              height={50}
              rx={4}
              fill={blk.isNull || countedWrong ? hatch(boxTone) : toneFillVar(boxTone)}
              stroke={isInspect ? 'var(--wisp-accent)' : toneStrokeVar(boxTone)}
              strokeWidth={isInspect ? 2.4 : 1.3}
              strokeDasharray={blk.isNull ? '4 3' : undefined}
            />
            <text
              x={blk.x + 86}
              y={110}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={blk.isNull ? 'var(--wisp-muted)' : toneStrokeVar(boxTone)}
            >
              {`[${blk.slotIdx}] ${blk.title}`}
            </text>
            <SvgTex
              x={blk.x + 86}
              y={128}
              width={156}
              size={11.5}
              tone={blk.isNull ? undefined : boxTone}
              muted={blk.isNull}
              text={
                blk.id === 0
                  ? isNaive
                    ? '哨兵也占一项'
                    : '遇哨兵停止'
                  : blk.id === 4
                    ? isNaive
                      ? '$\\text{ref}=2$（误计 $-1$）'
                      : '$\\text{ref}=2$（跳过不计）'
                    : '$\\text{ref}=1$（可回池 $+1$）'
              }
            />
          </InteractiveCell>
        );
      })}

      {/* Sibling Req B holding shared ref on B4 */}
      <FlowPath
        d="M 350 166 L 350 142"
        tone="highlight"
        active={beat >= 1}
        dimmed={beat < 1}
        flow={beat >= 1}
        strokeWidth={1.8}
      />
      <rect
        x={264}
        y={166}
        width={172}
        height={26}
        rx={3}
        fill={toneFillVar('highlight')}
        stroke={inspectId === 4 ? 'var(--wisp-accent)' : toneStrokeVar('highlight')}
        strokeWidth={inspectId === 4 ? 1.8 : 1.2}
      />
      <text
        x={350}
        y={183}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill={toneStrokeVar('highlight')}
      >
        Req B 共享持有 B4
      </text>

      {/* Bottom VisualBar Admission Quota Comparison */}
      <line x1={16} y1={210} x2={684} y2={210} stroke="var(--wisp-border)" strokeWidth={1} />
      <g
        className="wisp-svg-glide"
        opacity={beat >= 3 ? 1 : 0.4}
        style={{ transform: beat >= 3 ? 'translateY(0px)' : 'translateY(4px)' }}
      >
        {beat === 3 && (
          <rect
            x={124}
            y={249}
            width={418}
            height={22}
            rx={4}
            fill="none"
            stroke={toneStrokeVar(isNaive ? 'error' : 'done')}
            strokeWidth={1.8}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <VisualBar
          x={16}
          y={224}
          labelWidth={112}
          maxWidth={410}
          height={16}
          ratio={deduction / 3}
          label="上限扣减项"
          valueText={`${deduction} / 3 块`}
          tone={isNaive ? 'error' : 'done'}
          hatched={isNaive}
        />
        <VisualBar
          x={16}
          y={252}
          labelWidth={112}
          maxWidth={410}
          height={16}
          ratio={remaining / 3}
          label="当前请求预留"
          valueText={`${remaining} / 3 块`}
          tone={isNaive ? 'error' : 'done'}
        />
      </g>
    </SvgStage>
  );
}
