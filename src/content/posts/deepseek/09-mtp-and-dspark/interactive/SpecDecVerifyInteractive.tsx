import { useRef, useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  Slider,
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

export type SpecDecPreset = 'reject_resample' | 'accept_bonus';

export interface SpecDecVerifyState {
  stepIndex: number;
  phaseLabel: string;
  formulaTex: string;
  uThreshold: number;
}

const VOCAB = ['A', 'B', 'C', 'D'] as const;
const BASE_DRAFT_Q = [0.2, 0.5, 0.2, 0.1] as const;
const TARGET_P = [0.35, 0.25, 0.3, 0.1] as const;

const PRESET_OPTIONS = [
  { id: 'reject_resample' as const, label: '拒绝重采 (u=0.72)' },
  { id: 'accept_bonus' as const, label: '全收奖励 (u=0.35)' },
] as const;

const TOUR_SCENES: readonly {
  u: number;
  diffScale: number;
  resampledIdx: number;
  tok: number;
}[] = [
  { u: 0.72, diffScale: 1.0, resampledIdx: 0, tok: 1 },
  { u: 0.72, diffScale: 1.0, resampledIdx: 2, tok: 2 },
  { u: 0.35, diffScale: 1.0, resampledIdx: 0, tok: 1 },
  { u: 0.55, diffScale: 0.5, resampledIdx: 0, tok: 0 },
];

export function buildSpecDecVerifySteps(): Step<SpecDecVerifyState>[] {
  assertMaxHues(['active', 'done', 'error']);
  return [
    {
      label: 'Draft 候选',
      state: {
        stepIndex: 0,
        phaseLabel: 'Draft 与目标分布对比',
        formulaTex: '$q=[0.20,0.50,0.20,0.10],\\; p=[0.35,0.25,0.30,0.10]$',
        uThreshold: 0.72,
      },
      caption:
        '4 候选词表 $[A,B,C,D]$ 下，Draft 提出序列 $[A,B,C,D]$，其中 0-based 位置 $1$ 的 B 满足 $q(B)=0.50 > p(B)=0.25$。',
    },
    {
      label: '阈值判定',
      state: {
        stepIndex: 1,
        phaseLabel: '无损拒绝阈值判定',
        formulaTex: '$P(\\text{acc}\\mid B)=\\min(1, 0.25/0.50)=0.50 < u=0.72$',
        uThreshold: 0.72,
      },
      caption:
        '当随机阈值 $u=0.72 > 0.50$ 时，位置 $1$ 的 B 被拒收，后缀 $[C,D]$ 与奖励位一并截断。',
    },
    {
      label: '残差重采',
      state: {
        stepIndex: 2,
        phaseLabel: '归一化残差分布补抽',
        formulaTex: '$P_{\\text{res}}(x)=\\operatorname{norm}(\\max(0,p-q))=[0.60,0,0.40,0]$',
        uThreshold: 0.72,
      },
      caption:
        '从仅保留正差值的残差分布 $P_{\\text{res}}=[0.60,0,0.40,0]$ 重采样替代 token，保持边缘分布 $\\Delta\\mathrm{TV}=0.0000$。',
    },
    {
      label: '全收奖励',
      state: {
        stepIndex: 3,
        phaseLabel: '全接收并激活奖励位',
        formulaTex:
          '$u=0.35 \\le 0.50 \\;\\Longrightarrow\\; \\text{全收 }[A,B,C,D]+\\text{Bonus}$',
        uThreshold: 0.35,
      },
      caption:
        '当 $u \\le 0.50$ 时全部 4 个候选均通过校验，并由末端 0-based 位置 4 的 $p_4$ 额外采样奖励 token。',
    },
  ];
}

export default function SpecDecVerifyInteractive({
  title = '图 3：投机解码无损拒绝采样与边缘等价实验',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const [u, setU] = useState<number>(0.72);
  const [diffScale, setDiffScale] = useState<number>(1.0);
  const [resampledIdx, setResampledIdx] = useState<number>(0);
  const [selectedTok, setSelectedTok] = useState<number>(1);
  const [hoveredTok, setHoveredTok] = useState<number | null>(null);
  const [tourIdx, setTourIdx] = useState<number>(0);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${u.toFixed(2)}-${diffScale.toFixed(2)}-${resampledIdx}-${selectedTok}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const nextIdx = (tourIdx + 1) % TOUR_SCENES.length;
          const scene = TOUR_SCENES[nextIdx] ?? TOUR_SCENES[0];
          setTourIdx(nextIdx);
          setU(scene.u);
          setDiffScale(scene.diffScale);
          setResampledIdx(scene.resampledIdx);
          setSelectedTok(scene.tok);
          setHoveredTok(null);
        }
      : undefined,
  });

  const effBeat = hoveredTok !== null ? seq.totalBeats - 1 : seq.beat;
  const activeTok = hoveredTok ?? selectedTok;

  const draftQ = VOCAB.map((_, i) => TARGET_P[i] + diffScale * (BASE_DRAFT_Q[i] - TARGET_P[i]));
  const acceptRates = VOCAB.map((_, i) =>
    draftQ[i] > 1e-6 ? Math.min(1, TARGET_P[i] / draftQ[i]) : 1,
  );
  const minPQ = VOCAB.map((_, i) => Math.min(TARGET_P[i], draftQ[i]));
  const residualRaw = VOCAB.map((_, i) => Math.max(0, TARGET_P[i] - draftQ[i]));
  const overflowRaw = VOCAB.map((_, i) => Math.max(0, draftQ[i] - TARGET_P[i]));
  const residualZ = residualRaw.reduce((a, b) => a + b, 0);
  const pRes = residualRaw.map((v) => (residualZ > 1e-6 ? v / residualZ : 0));

  const acceptB = acceptRates[1];
  const isRejected = residualZ > 1e-6 && u > acceptB;
  const preset: SpecDecPreset = isRejected ? 'reject_resample' : 'accept_bonus';

  const handleSampleDemo = () => {
    setTourPlaying(false);
    setHoveredTok(null);
    const nextU = Number((0.08 + Math.random() * 0.84).toFixed(2));
    setU(nextU);
    if (residualZ > 1e-6 && nextU > acceptB) {
      const r = Math.random();
      setResampledIdx(r < pRes[0] ? 0 : 2);
    }
    seq.restart();
  };

  const resTokChar = VOCAB[resampledIdx] ?? 'A';
  const focusChar = VOCAB[activeTok];
  const focusInfo = `当前聚焦 $${focusChar}$：$q(${focusChar})=${draftQ[activeTok].toFixed(2)},\\; p(${focusChar})=${TARGET_P[activeTok].toFixed(2)}$，接收上限 $\\min(1, p/q)=${acceptRates[activeTok].toFixed(2)}$。`;

  const caption = isRejected
    ? `位置 $1$（$D_1$）的候选 $B$ 接收上限为 ${acceptB.toFixed(2)}，随机阈值 $u=${u.toFixed(2)} > ${acceptB.toFixed(2)}$ 将其拒收并截断 $C,D$；溢出质量 $Z=${residualZ.toFixed(2)}$ 按 $P_{\\text{res}}=[${pRes[0].toFixed(2)}, 0, ${pRes[2].toFixed(2)}, 0]$ 补抽为 $${resTokChar}^*$，边缘守恒 $\\min(p,q)+(p-q)_+ \\equiv p(x)$。${focusInfo}`
    : `随机阈值 $u=${u.toFixed(2)}$ 未超过各候选接收上限（最低为 $B$ 的 ${acceptB.toFixed(2)}），4 个 Draft 候选全部接收并在末端采样奖励位 $p_4$。${focusInfo}`;

  return (
    <InteractiveFigure
      title={title}
      label="投机解码无损拒绝采样与边缘等价概率分布舞台"
      wide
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
        label: tourPlaying ? '停止跨场景连播' : '跨场景全程连播',
      }}
      headerExtra={
        <Segmented
          options={PRESET_OPTIONS}
          value={preset}
          onChange={(next) => {
            setTourPlaying(false);
            setHoveredTok(null);
            const nextU = next === 'reject_resample' ? 0.72 : 0.35;
            if (Math.abs(nextU - u) < 1e-6) {
              seq.restart();
            } else {
              setU(nextU);
            }
          }}
          ariaLabel="切换拒绝重采与全收奖励预设"
        />
      }
      controls={
        <>
          <div className="wisp-play-bar">
            <div className="wisp-seg">
              <button
                type="button"
                className="wisp-seg__btn"
                data-active="true"
                onClick={handleSampleDemo}
              >
                <span className="wisp-seg__bg" aria-hidden="true" />
                <span className="wisp-seg__lbl">抽样演示</span>
              </button>
            </div>
            <Slider
              label="随机阈值 $u$"
              min={0.05}
              max={0.95}
              step={0.01}
              value={u}
              valueText={u.toFixed(2)}
              onChange={(v) => {
                setTourPlaying(false);
                setU(v);
              }}
            />
          </div>
          <div className="wisp-play-bar">
            <Slider
              label="分布差异度"
              min={0}
              max={1.3}
              step={0.05}
              value={diffScale}
              valueText={`${Math.round(diffScale * 100)}%`}
              onChange={(v) => {
                setTourPlaying(false);
                setDiffScale(v);
              }}
            />
          </div>
        </>
      }
      onReset={() => {
        setTourPlaying(false);
        setU(0.72);
        setDiffScale(1.0);
        setResampledIdx(0);
        setSelectedTok(1);
        setHoveredTok(null);
        setTourIdx(0);
        seq.restart();
      }}
      caption={caption}
    >
      <SpecDecSvgStage
        u={u}
        beat={effBeat}
        draftQ={draftQ}
        minPQ={minPQ}
        residualRaw={residualRaw}
        overflowRaw={overflowRaw}
        pRes={pRes}
        residualZ={residualZ}
        acceptRates={acceptRates}
        isRejected={isRejected}
        resTokChar={resTokChar}
        resampledIdx={resampledIdx}
        activeTok={activeTok}
        onSelectTok={(idx) => {
          setTourPlaying(false);
          if (idx === selectedTok) seq.restart();
          else setSelectedTok(idx);
        }}
        onHoverTok={setHoveredTok}
      />
    </InteractiveFigure>
  );
}

function SpecDecSvgStage({
  u,
  beat,
  draftQ,
  minPQ,
  residualRaw,
  overflowRaw,
  pRes,
  residualZ,
  acceptRates,
  isRejected,
  resTokChar,
  resampledIdx,
  activeTok,
  onSelectTok,
  onHoverTok,
}: {
  u: number;
  beat: number;
  draftQ: readonly number[];
  minPQ: readonly number[];
  residualRaw: readonly number[];
  overflowRaw: readonly number[];
  pRes: readonly number[];
  residualZ: number;
  acceptRates: readonly number[];
  isRejected: boolean;
  resTokChar: string;
  resampledIdx: number;
  activeTok: number;
  onSelectTok: (idx: number) => void;
  onHoverTok: (idx: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const pipelineSlots = [
    {
      id: 'd0',
      tex: 'D_0: A',
      sub: '必接收',
      tone: 'done' as AnyTone,
      dimmed: false,
      dashed: false,
    },
    {
      id: 'd1',
      tex: isRejected ? `D_1: B \\to ${resTokChar}^*` : 'D_1: B',
      sub: isRejected ? '拒收重采' : '通过校验',
      tone: (isRejected ? 'error' : 'done') as AnyTone,
      dimmed: false,
      dashed: false,
    },
    {
      id: 'd2',
      tex: 'D_2: C',
      sub: isRejected ? '截断' : '通过',
      tone: (isRejected ? 'neutral' : 'done') as AnyTone,
      dimmed: isRejected,
      dashed: isRejected,
    },
    {
      id: 'd3',
      tex: 'D_3: D',
      sub: isRejected ? '截断' : '通过',
      tone: (isRejected ? 'neutral' : 'done') as AnyTone,
      dimmed: isRejected,
      dashed: isRejected,
    },
    {
      id: 'bonus',
      tex: '\\text{Bonus}',
      sub: isRejected ? '未触发' : '采样 $p_4$',
      tone: (isRejected ? 'neutral' : 'done') as AnyTone,
      dimmed: isRejected,
      dashed: isRejected,
    },
  ];

  // Distribution bars (left x=46..412, y=82..234)
  const plotLeft = 46;
  const plotRight = 412;
  const plotTop = 82;
  const plotBottom = 234;
  const plotH = plotBottom - plotTop; // 152px for [0 .. 0.62]
  const maxProb = 0.62;
  const probToY = (val: number) => plotBottom - (val / maxProb) * plotH;
  const probToH = (val: number) => (val / maxProb) * plotH;

  const groupX = (i: number) => 58 + i * 88;
  const barW = 30;

  const threshY = probToY(u * draftQ[1]);
  const threshBadgeY = Math.min(plotBottom - 18, Math.max(plotTop + 2, threshY - 19));

  return (
    <SvgStage width={700} height={310} ariaLabel="投机解码 4 候选分布柱与残差重采样守恒舞台">
      {/* Top 5-slot Validation Pipeline */}
      {pipelineSlots.map((sl, idx) => {
        const sx = 16 + idx * 136;
        const slotVerified = beat >= 3;
        const isProposalPulse = beat === 0 && idx <= 3;
        return (
          <g
            key={sl.id}
            className="wisp-svg-fade"
            opacity={slotVerified ? (sl.dimmed ? 0.45 : 1) : idx <= 3 ? 0.72 : 0.3}
          >
            {isProposalPulse && (
              <rect
                x={sx - 2.5}
                y={7.5}
                width={129}
                height={45}
                rx={5}
                fill="none"
                stroke={toneStrokeVar('active')}
                strokeWidth={1.6}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={sx}
              y={10}
              width={124}
              height={40}
              rx={4}
              className="wisp-svg-glide"
              fill={
                !slotVerified
                  ? 'var(--wisp-surface)'
                  : sl.tone === 'error'
                    ? hatch('error')
                    : toneFillVar(sl.tone)
              }
              stroke={slotVerified ? toneStrokeVar(sl.tone) : 'var(--wisp-border)'}
              strokeWidth={slotVerified && sl.id === 'd1' ? 1.8 : 1.1}
              strokeDasharray={slotVerified && sl.dashed ? '3 2' : undefined}
            />
            <SvgTex
              x={sx + 62}
              y={23}
              width={116}
              height={18}
              tex={sl.tex}
              tone={slotVerified ? (sl.tone === 'neutral' ? undefined : sl.tone) : undefined}
              muted={slotVerified && sl.tone === 'neutral'}
              size={12}
            />
            <SvgTex x={sx + 62} y={40} width={116} height={14} text={sl.sub} muted size={10.5} />
          </g>
        );
      })}

      {/* Left Distribution Grid (no outer gray card) */}
      {[0, 0.2, 0.4, 0.6].map((tk) => {
        const gy = probToY(tk);
        return (
          <g key={`p-tk-${tk}`}>
            <line
              x1={plotLeft}
              y1={gy}
              x2={plotRight}
              y2={gy}
              stroke="var(--wisp-border)"
              strokeWidth={1}
              strokeDasharray={tk === 0 ? undefined : '3 3'}
            />
            <SvgTex
              x={plotLeft - 6}
              y={gy}
              width={32}
              height={18}
              anchor="end"
              tex={tk.toFixed(1)}
              muted
              size={11.5}
            />
          </g>
        );
      })}

      {/* 4 Token Side-by-Side Distribution Bars */}
      {VOCAB.map((tok, idx) => {
        const gx = groupX(idx);
        const q = draftQ[idx];
        const p = TARGET_P[idx];
        const ov = minPQ[idx];
        const res = residualRaw[idx];
        const over = overflowRaw[idx];
        const isFocus = idx === activeTok;

        const qx = gx + 4;
        const px = gx + barW + 8;

        return (
          <InteractiveCell
            key={`tok-dist-${tok}`}
            label={`token ${tok}，Draft q=${q.toFixed(2)}，Target p=${p.toFixed(2)}，接收率 ${(acceptRates[idx] * 100).toFixed(0)}%`}
            active={isFocus}
            onActivate={() => onSelectTok(idx)}
            onHover={(h) => onHoverTok(h ? idx : null)}
          >
            {isFocus && (
              <rect
                x={gx - 2}
                y={70}
                width={barW * 2 + 16}
                height={202}
                rx={4}
                className={beat === 0 ? 'wisp-svg-pulse' : 'wisp-svg-glide'}
                fill="var(--wisp-surface)"
                stroke="var(--wisp-accent)"
                strokeWidth={beat === 0 ? 1.8 : 1.2}
                strokeDasharray="3 2"
              />
            )}

            {/* Left Bar: Draft q(x) */}
            <rect
              x={qx}
              y={probToY(ov)}
              width={barW}
              height={probToH(ov)}
              rx={2}
              className="wisp-svg-glide"
              fill={toneFillVar('done')}
              stroke={toneStrokeVar('done')}
              strokeWidth={1.25}
            />
            {over > 1e-4 && (
              <rect
                x={qx}
                y={probToY(q)}
                width={barW}
                height={probToH(over)}
                rx={2}
                className="wisp-svg-glide"
                fill="var(--wisp-bg)"
                stroke={toneStrokeVar('error')}
                strokeWidth={1.5}
                strokeDasharray="3 2"
              />
            )}
            <SvgTex
              x={qx + barW / 2}
              y={probToY(q) - 9}
              width={34}
              height={16}
              tex={q.toFixed(2)}
              size={11}
            />

            {/* Right Bar: Target p(x) */}
            <rect
              x={px}
              y={probToY(ov)}
              width={barW}
              height={probToH(ov)}
              rx={2}
              fill={toneFillVar('done')}
              stroke={toneStrokeVar('done')}
              strokeWidth={1.25}
            />
            {res > 1e-4 && (
              <rect
                x={px}
                y={probToY(p)}
                width={barW}
                height={probToH(res)}
                rx={2}
                fill={hatch('active')}
                stroke={toneStrokeVar('active')}
                strokeWidth={1.3}
              />
            )}
            <SvgTex
              x={px + barW / 2}
              y={probToY(p) - 9}
              width={34}
              height={16}
              tex={p.toFixed(2)}
              size={11}
            />

            {/* Labels q(x), p(x), Token */}
            <SvgTex
              x={qx + barW / 2}
              y={plotBottom + 11}
              width={30}
              height={16}
              tex="q(x)"
              muted
              size={11}
            />
            <SvgTex
              x={px + barW / 2}
              y={plotBottom + 11}
              width={30}
              height={16}
              tex="p(x)"
              muted
              size={11}
            />
            <SvgTex
              x={gx + barW + 4}
              y={plotBottom + 28}
              width={74}
              height={18}
              tex={`${tok}\\;(${Math.round(acceptRates[idx] * 100)}\\%)`}
              tone={isFocus ? 'active' : undefined}
              size={11.5}
            />
          </InteractiveCell>
        );
      })}

      {/* Horizontal threshold marker u * q(B) */}
      {draftQ[1] > 0 && beat >= 1 && (
        <g pointerEvents="none" className="wisp-svg-glide">
          <line
            x1={groupX(1) + 1}
            y1={threshY}
            x2={groupX(1) + barW + 6}
            y2={threshY}
            stroke={toneStrokeVar(isRejected ? 'error' : 'done')}
            strokeWidth={2}
            strokeDasharray="4 2"
          />
          <rect
            x={groupX(1) - 8}
            y={threshBadgeY}
            width={62}
            height={17}
            rx={3}
            fill="var(--wisp-bg)"
            stroke={toneStrokeVar(isRejected ? 'error' : 'done')}
            strokeWidth={1}
          />
          <SvgTex
            x={groupX(1) + 23}
            y={threshBadgeY + 8.5}
            width={60}
            height={16}
            tex={`u\\cdot q=${(u * draftQ[1]).toFixed(2)}`}
            tone={isRejected ? 'error' : 'done'}
            size={10.5}
          />
        </g>
      )}

      {/* Legend at bottom-left */}
      <SvgLegend
        x={16}
        y={286}
        itemGap={122}
        items={[
          { label: '重叠接受', tone: 'done' },
          { label: '残差补齐', tone: 'active', hatched: true },
          { label: '溢出拒收', tone: 'error', dashed: true },
        ]}
      />

      {/* FlowPath from B's overflow zone -> Residual Resample */}
      {overflowRaw[1] > 1e-4 && beat >= 2 && (
        <FlowPath
          d={`M ${groupX(1) + barW + 4} ${probToY((TARGET_P[1] + draftQ[1]) / 2)} C 350 96, 415 124, 456 124`}
          tone={isRejected ? 'error' : 'active'}
          flow={isRejected && beat >= 2}
          dashed={!isRejected}
          dimmed={!isRejected}
          strokeWidth={isRejected ? 2.1 : 1.3}
        />
      )}

      {/* Right Residual Resample Panel (no outer gray card) */}
      <g className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.35}>
        <SvgTex
          x={456}
          y={82}
          width={228}
          height={22}
          anchor="start"
          tex="P_{\text{res}}(x) = \operatorname{norm}(p-q)_+"
          size={12}
        />

        {VOCAB.map((tok, idx) => {
          const y = 104 + idx * 32;
          const pct = pRes[idx];
          const isResampledTarget = isRejected && idx === resampledIdx;
          return (
            <VisualBar
              key={`pres-${tok}`}
              x={456}
              y={y}
              labelWidth={28}
              maxWidth={112}
              ratio={pct}
              label={`${tok}:`}
              valueText={`${(pct * 100).toFixed(0)}% (+${residualRaw[idx].toFixed(2)})`}
              tone={isResampledTarget ? 'error' : pct > 0 ? 'active' : 'neutral'}
              hatched={pct > 0}
              dimmed={pct === 0}
            />
          );
        })}
      </g>

      {/* Bottom-right Equivalence Conservation Formulas */}
      <g className="wisp-svg-fade" opacity={beat >= 3 ? 1 : 0.38}>
        <SvgTex
          x={570}
          y={254}
          width={228}
          height={22}
          tex="\min(p,q) + (p-q)_+ \equiv p(x)"
          tone="done"
          size={12}
        />
        <SvgTex
          x={570}
          y={282}
          width={228}
          height={20}
          tex={`Z=${residualZ.toFixed(2)},\\; \\Delta\\mathrm{TV}=0.0000`}
          muted
          size={11.5}
        />
      </g>
    </SvgStage>
  );
}
