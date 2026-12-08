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
      label: '上游误判',
      state: {
        mode: 'naive',
        formulaTex:
          '$\\text{rem} = \\text{cap}(3) - \\text{non\\_null}(2) = 1\\;(\\text{错扣共享块 } B_4)$',
      },
      caption: '上游直接把全部非空块计入可回收额度，误将 ref_cnt=2 的共享块算作可释放容量。',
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
    note: '滑窗空块哨兵，逆序遇到即 break 停止扫描。',
  },
  {
    id: 4,
    slotIdx: 1,
    x: 264,
    title: 'B4 (共享块)',
    refCnt: 2,
    isNull: false,
    tone: 'highlight',
    note: '被兄弟请求 Req B 共同持有，释放仅降为 ref_cnt=1 而并未回池。',
  },
  {
    id: 5,
    slotIdx: 2,
    x: 496,
    title: 'B5 (独占块)',
    refCnt: 1,
    isNull: false,
    tone: 'done',
    note: '仅 Req A 持有，释放即可立即归还空闲队列。',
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
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${mode}-${selBlock}`,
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
  const recyclable = isNaive ? 2 : 1;
  const remaining = 3 - recyclable;
  const inspectId = hoverBlock ?? selBlock;
  const sel = BLOCKS.find((b) => b.id === inspectId) ?? BLOCKS[1];

  const caption = isNaive
    ? `上游误判（$\\text{cap}(3) - |\\{B_4, B_5\\}| = 1$）：把全部非空块算作可回收容量，而当前检查 ${sel.title}（$\\text{ref\\_cnt}=${sel.refCnt}$）——${sel.note}`
    : `昇腾修复（$\\text{cap}(3) - \\sum[\\text{ref}=1] = 2$）：尾部倒序遍历跳过共享块并遇 $B_0$ 早停，当前检查 ${sel.title}（$\\text{ref\\_cnt}=${sel.refCnt}$）——${sel.note}`;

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
        setSelBlock(4);
        setHoverBlock(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换准入配额计算方式"
          value={mode}
          onChange={(nextMode) => {
            setTourPlaying(false);
            setHoverBlock(null);
            setSelBlock(4);
            if (nextMode === mode) seq.restart();
            else setMode(nextMode);
          }}
          options={[
            { id: 'naive', label: '上游误判（计全部非空块）' },
            { id: 'patched', label: '昇腾修复（仅计 ref_cnt==1）' },
          ]}
        />
      }
      controls={
        <div className="wisp-step-meta" style={{ width: '100%' }}>
          <div className="wisp-step-meta__controls">
            <span className="wisp-stage-hint">悬停或点击块表单元检查扫描路径与引用计数</span>
          </div>
          <span className="wisp-play-status">{`cap = 3 · 可回收 = ${recyclable} · 余量 = ${remaining}`}</span>
        </div>
      }
    >
      <AdmissionSvg
        mode={mode}
        beat={effBeat}
        inspectId={inspectId}
        onSelectBlock={(id) => {
          setTourPlaying(false);
          setSelBlock(id);
        }}
        onHoverBlock={setHoverBlock}
        remaining={remaining}
      />
    </InteractiveFigure>
  );
}

function AdmissionSvg({
  mode,
  beat,
  inspectId,
  onSelectBlock,
  onHoverBlock,
  remaining,
}: {
  mode: AdmissionMode;
  beat: number;
  inspectId: number;
  onSelectBlock: (id: number) => void;
  onHoverBlock: (id: number | null) => void;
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
        tex={
          isNaive
            ? '\\text{cap}(3) - |\\{B_4,B_5\\}| = 1'
            : '\\text{cap}(3) - \\sum[\\text{ref}=1] = 2'
        }
      />

      {/* Reverse sweep arrows: B5 -> B4 -> B0 */}
      <FlowPath
        d="M 582 88 C 582 54, 350 54, 350 88"
        tone={isNaive ? 'error' : 'done'}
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
          text={isNaive ? '非空全计 ($+1,+1$)' : '计 $B_5$，跳过 $B_4$ ($\\text{ref}=2$)'}
        />
      </g>

      <FlowPath
        d="M 350 88 C 350 54, 118 54, 118 88"
        tone={isNaive ? 'error' : 'highlight'}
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
      <line x1={204} y1={115} x2={264} y2={115} stroke="var(--wisp-border)" strokeWidth={1.2} />
      <line x1={436} y1={115} x2={496} y2={115} stroke="var(--wisp-border)" strokeWidth={1.2} />

      {/* Three compact physical block cards */}
      {BLOCKS.map((blk) => {
        const isInspect = inspectId === blk.id;
        const countedWrong = isNaive && blk.id === 4;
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
                  ? '哨兵块 → break'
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
          ratio={(3 - remaining) / 3}
          label="算入可回收块数"
          valueText={`${3 - remaining} / 3 块`}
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
          label="放行新请求余量"
          valueText={`${remaining} / 3 块`}
          tone={isNaive ? 'error' : 'done'}
        />
      </g>
    </SvgStage>
  );
}
