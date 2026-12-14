import './draft-positions.css';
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

export type DraftStepCount = 3 | 5;

const DRAFT_K_MODES: readonly DraftStepCount[] = [3, 5];

export interface SpeculativeEngineStepState {
  alpha: number;
  k: DraftStepCount;
  cut: number;
  formulaTex: string;
}

export function expectedTokensPerStep(alpha: number, k: number): number {
  if (Math.abs(1 - alpha) < 1e-6) return k + 1;
  return (1 - Math.pow(alpha, k + 1)) / (1 - alpha);
}

export function buildSpeculativeEngineSteps(): Step<SpeculativeEngineStepState>[] {
  assertMaxHues(['done', 'error', 'active']);
  return [
    {
      label: '低接受率回退',
      state: {
        alpha: 0.45,
        k: 3,
        cut: 1,
        formulaTex: '$\\frac{1-0.45^4}{1-0.45}=1.74,\\;\\text{rejected}=2$',
      },
      caption: '接受率偏低时，前序早早被拒导致后段候选与 Bonus 槽位一并截断，游标回退较多。',
    },
    {
      label: 'K=3 混合拒绝',
      state: {
        alpha: 0.7,
        k: 3,
        cut: 2,
        formulaTex: '$\\frac{1-0.70^4}{1-0.70}=2.53,\\;\\text{rejected}=1$',
      },
      caption:
        'K=3 样本接受 d1 与 d2。用位置 12 的分数校验位置 13 的 d3，改采 t13*，游标前进 3 位。',
    },
    {
      label: '高接受率全收',
      state: {
        alpha: 0.95,
        k: 5,
        cut: 5,
        formulaTex: '$\\frac{1-0.95^6}{1-0.95}=5.30,\\;\\text{Bonus 激活}$',
      },
      caption: '当全部 K 个候选均通过目标校验时，末位额外采样 Bonus token，单次前向推进 K+1 步。',
    },
  ];
}

function SpeculativeStage({
  alpha,
  k,
  beat,
  acceptedDrafts,
  onSelectCut,
  onHoverCut,
}: {
  alpha: number;
  k: DraftStepCount;
  beat: number;
  acceptedDrafts: number;
  onSelectCut: (cut: number) => void;
  onHoverCut: (cut: number | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const cols = k + 1;
  const xStart = 114;
  const slotW = k === 3 ? 122 : 84;
  const gap = k === 3 ? 20 : 12;
  const stride = slotW + gap;
  const xEnd = xStart + cols * slotW + (cols - 1) * gap;

  const expected = expectedTokensPerStep(alpha, k);
  const numSampled = acceptedDrafts + 1;
  const numRejected = cols - numSampled;
  const newComputed = 10 + numSampled;

  const topFormulaTex = `E[\\text{tok/step}] = \\frac{1 - \\alpha^{${k + 1}}}{1 - \\alpha} = ${expected.toFixed(2)}`;
  const rollbackTex = `\\text{num\\_sampled}=${numSampled},\\quad \\text{num\\_rejected}=${numRejected},\\quad \\text{num\\_computed\\_tokens}:\\; 10 \\to ${newComputed}`;

  return (
    <SvgStage
      width={700}
      height={325}
      ariaLabel="投机解码 Draft 提议、单次 Target 并行验证与拒绝回退交互舞台"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={110}
        items={[
          { label: '接受前缀', tone: 'done' },
          { label: '拒绝与截断', tone: 'error', hatched: true },
          { label: 'Target / Bonus', tone: 'active' },
        ]}
      />
      <SvgTex x={684} y={16} width={250} anchor="end" size={12} tone="active" tex={topFormulaTex} />

      {/* Row 1: Draft Proposals */}
      <text x={16} y={62} className="wisp-svg-lbl" fill="var(--wisp-muted)">
        输入槽位
      </text>
      <SvgTex x={16} y={79} width={86} anchor="start" size={11} muted tex={`1 + K = ${cols}`} />

      {Array.from({ length: cols }, (_, c) => {
        const sx = xStart + c * stride;
        const cx = sx + slotW / 2;
        const isBase = c === 0;
        const prob = Math.pow(alpha, c);

        return (
          <g key={`prop-${c}`}>
            {!isBase && beat === 0 && (
              <rect
                x={sx - 2.5}
                y={41.5}
                width={slotW + 5}
                height={51}
                rx={5}
                fill="none"
                stroke={toneStrokeVar('active')}
                strokeWidth={1.7}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={sx}
              y={44}
              width={slotW}
              height={46}
              rx={4}
              fill={isBase ? 'var(--wisp-surface)' : toneFillVar('active')}
              stroke={isBase ? 'var(--wisp-border)' : toneStrokeVar('active')}
              strokeWidth={1.2}
            />
            <text
              x={cx}
              y={61}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={isBase ? 'var(--wisp-fg)' : toneStrokeVar('active')}
            >
              {isBase ? 't10 (基准)' : `d${c} (Draft)`}
            </text>
            <SvgTex
              x={cx}
              y={78}
              width={slotW - 8}
              height={16}
              size={10.5}
              muted={isBase}
              tone={isBase ? undefined : 'active'}
              tex={isBase ? '\\text{pos } 10' : `\\alpha^{${c}}=${prob.toFixed(2)}`}
            />

            {/* Arrow into Target Single Forward Pass */}
            <FlowPath
              d={`M ${cx} 90 L ${cx} 110`}
              tone={isBase ? 'neutral' : 'active'}
              flow={beat >= 1 && !isBase}
              dimmed={beat === 0}
              active={beat >= 1}
              strokeWidth={1.4}
            />
          </g>
        );
      })}

      {/* Middle Band: Single Target Forward Pass */}
      <g className="wisp-svg-fade" opacity={beat >= 1 ? 1 : 0.32}>
        {beat === 1 && (
          <rect
            x={xStart - 2.5}
            y={107.5}
            width={xEnd - xStart + 5}
            height={31}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('active')}
            strokeWidth={1.8}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={xStart}
          y={110}
          width={xEnd - xStart}
          height={26}
          rx={4}
          fill={toneFillVar('active')}
          stroke={toneStrokeVar('active')}
          strokeWidth={1.4}
        />
        <text
          x={(xStart + xEnd) / 2}
          y={127}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={toneStrokeVar('active')}
        >
          {`Target 单次前向并行校验 (${cols} 槽位 · 1 次权重读取) + RejectionSampler`}
        </text>
      </g>

      {/* Row 2: Verification Output & Interactive Rollback Slots */}
      <g className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.32}>
        <text x={16} y={175} className="wisp-svg-lbl" fill="var(--wisp-muted)">
          校验裁决
        </text>
        <SvgTex
          x={16}
          y={192}
          width={88}
          anchor="start"
          size={11}
          tone={numRejected > 0 ? 'error' : 'done'}
          tex={`\\text{rej}=${numRejected}`}
        />

        {/* Gliding cut/bonus focus outline */}
        <g
          className="wisp-svg-glide"
          style={{ transform: `translateX(${xStart + acceptedDrafts * stride}px)` }}
          pointerEvents="none"
        >
          <rect
            x={-3}
            y={153}
            width={slotW + 6}
            height={60}
            rx={5}
            fill="none"
            stroke={toneStrokeVar(acceptedDrafts === k ? 'active' : 'error')}
            strokeWidth={1.9}
            className={beat >= 2 ? 'wisp-svg-pulse' : undefined}
          />
        </g>

        {Array.from({ length: cols }, (_, c) => {
          const sx = xStart + c * stride;
          const cx = sx + slotW / 2;
          const isBonusSlot = c === k;
          const isAcceptedDraft = !isBonusSlot && c < acceptedDrafts;
          const isRejectedPoint = !isBonusSlot && c === acceptedDrafts;
          const isDiscardedTail = !isBonusSlot && c > acceptedDrafts;
          const isBonusActive = isBonusSlot && acceptedDrafts === k;

          let tone: AnyTone;
          let hatched = false;
          const topText = `分数 ${10 + c}`;
          let midText: string;
          let subText: string;

          if (isAcceptedDraft) {
            tone = 'done';
            midText = `d${c + 1} ✓`;
            subText = '接受';
          } else if (isRejectedPoint) {
            tone = 'error';
            midText = `t${11 + c}*`;
            subText = `拒 d${c + 1} 重采`;
          } else if (isDiscardedTail) {
            tone = 'error';
            hatched = true;
            midText = '作废';
            subText = '后缀截断';
          } else if (isBonusActive) {
            tone = 'active';
            midText = 'Bonus';
            subText = '全收奖励';
          } else {
            tone = 'error';
            hatched = true;
            midText = '作废';
            subText = 'Bonus 丢弃';
          }

          const isCutFocus = isRejectedPoint || isBonusActive;

          return (
            <g key={`ver-${c}`}>
              <FlowPath
                d={`M ${cx} 136 L ${cx} 156`}
                tone={tone}
                active={!hatched && beat >= 2}
                dimmed={hatched || beat < 2}
                dashed={hatched}
                flow={beat >= 2 && (isAcceptedDraft || isBonusActive)}
                strokeWidth={hatched ? 1.1 : 1.7}
              />
              <InteractiveCell
                label={
                  isBonusSlot
                    ? '模拟全部接受并采样 Bonus token'
                    : `模拟在 d${c + 1}（位置 ${11 + c}，用位置 ${10 + c} 打分）处触发拒绝`
                }
                active={isCutFocus}
                onActivate={() => onSelectCut(c)}
                onHover={(h) => onHoverCut(h ? c : null)}
              >
                <rect
                  x={sx}
                  y={156}
                  width={slotW}
                  height={54}
                  rx={4}
                  fill={hatched ? hatch('error') : toneFillVar(tone)}
                  stroke={isCutFocus ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                  strokeWidth={isCutFocus ? 2.2 : 1.25}
                  strokeDasharray={hatched ? '3 3' : undefined}
                />
                <text
                  x={cx}
                  y={172}
                  textAnchor="middle"
                  className="wisp-svg-note"
                  fill={toneStrokeVar(tone)}
                >
                  {topText}
                </text>
                <text
                  x={cx}
                  y={189}
                  textAnchor="middle"
                  className="wisp-svg-mono"
                  fill={toneStrokeVar(tone)}
                >
                  {midText}
                </text>
                <text
                  x={cx}
                  y={203}
                  textAnchor="middle"
                  className="wisp-svg-note"
                  fill={toneStrokeVar(tone)}
                >
                  {subText}
                </text>
              </InteractiveCell>
            </g>
          );
        })}

        {/* Zone 3: Cursor Rollback & Expected Yield Bars */}
        <line x1={16} y1={222} x2={684} y2={222} stroke="var(--wisp-border)" strokeWidth={0.8} />
        <SvgTex x={350} y={238} width={660} size={11.5} tex={rollbackTex} />

        <VisualBar
          x={16}
          y={258}
          labelWidth={108}
          maxWidth={430}
          height={16}
          ratio={expected / cols}
          label="理论期望产出"
          valueText={`${expected.toFixed(2)} / ${cols} tok`}
          tone="active"
        />
        <VisualBar
          x={16}
          y={288}
          labelWidth={108}
          maxWidth={430}
          height={16}
          ratio={numSampled / cols}
          label="本步有效留存"
          valueText={`${numSampled} / ${cols} 槽 (回退 ${numRejected})`}
          tone={acceptedDrafts === k ? 'active' : 'done'}
        />
      </g>
    </SvgStage>
  );
}

export function SpeculativeEngineInteractive({
  title = '图 6：投机解码单步目标验证、拒绝回退与期望产出交互图解',
}: {
  title?: string;
}) {
  assertMaxHues(['done', 'error', 'active']);

  const figureRef = useRef<HTMLElement>(null);
  const [alpha, setAlpha] = useState<number>(0.7);
  const [k, setK] = useState<DraftStepCount>(3);
  const [manualCut, setManualCut] = useState<number | null>(null);
  const [hoveredCut, setHoveredCut] = useState<number | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 3,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${k}-${alpha.toFixed(2)}-${manualCut ?? 'auto'}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const nextK = DRAFT_K_MODES[(DRAFT_K_MODES.indexOf(k) + 1) % DRAFT_K_MODES.length];
          setK(nextK);
          setManualCut(null);
          setHoveredCut(null);
        }
      : undefined,
  });

  const expected = expectedTokensPerStep(alpha, k);
  const autoCut = Math.min(k, Math.max(0, Math.round(expected - 1)));
  const activeCut = hoveredCut ?? manualCut;
  const acceptedDrafts = activeCut !== null ? Math.min(k, activeCut) : autoCut;
  const effBeat = hoveredCut !== null ? seq.totalBeats - 1 : seq.beat;
  const numSampled = acceptedDrafts + 1;
  const numRejected = k + 1 - numSampled;

  const outcome =
    acceptedDrafts === k
      ? `全部 ${k} 个候选通过，额外采样一个 Bonus token。`
      : `用位置 ${10 + acceptedDrafts} 的分数校验位置 ${11 + acceptedDrafts} 的 d${acceptedDrafts + 1}，拒绝后改采 t${11 + acceptedDrafts}*。下一轮覆盖位置 ${11 + acceptedDrafts} 的旧 KV。`;
  const caption = `${activeCut === null ? '按期望取整演示' : '指定断点演示'}。${outcome}这次提交 ${numSampled} 个 token，游标回退 ${numRejected} 位至 ${10 + numSampled}。理论期望为 ${expected.toFixed(2)} 个。`;

  return (
    <InteractiveFigure
      title={title}
      label="投机解码单步目标验证、拒绝回退与期望产出交互图"
      caption={caption}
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
        label: tourPlaying ? '停止步长轮播' : 'K=3 与 K=5 步长连播',
      }}
      onReset={() => {
        setTourPlaying(false);
        setAlpha(0.7);
        setK(3);
        setManualCut(null);
        setHoveredCut(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="选择 Draft 提议步长 K"
          value={String(k)}
          onChange={(v) => {
            setTourPlaying(false);
            setHoveredCut(null);
            setManualCut(null);
            const nextK = Number(v) as DraftStepCount;
            if (nextK === k) seq.restart();
            else setK(nextK);
          }}
          options={[
            { id: '3', label: 'K = 3' },
            { id: '5', label: 'K = 5' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Slider
              label="接受率 $\alpha$"
              min={0.4}
              max={0.95}
              step={0.05}
              value={alpha}
              valueText={alpha.toFixed(2)}
              onChange={(next) => {
                setTourPlaying(false);
                setHoveredCut(null);
                setAlpha(next);
                setManualCut(null);
              }}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-tl-bar__hint">点击候选模拟拒绝，点击全收查看奖励位置</span>
          </div>
        </div>
      }
    >
      <div className="draft-positions-chart">
        <SpeculativeStage
          alpha={alpha}
          k={k}
          beat={effBeat}
          acceptedDrafts={acceptedDrafts}
          onSelectCut={(cut) => {
            setTourPlaying(false);
            if (cut === manualCut) seq.restart();
            else setManualCut(cut);
          }}
          onHoverCut={setHoveredCut}
        />
      </div>
      <div className="draft-positions-rows">
        <strong>选择首个被拒绝的候选</strong>
        {Array.from({ length: k + 1 }, (_, i) => (
          <button
            type="button"
            key={i}
            aria-pressed={acceptedDrafts === i}
            onClick={() => {
              setTourPlaying(false);
              setHoveredCut(null);
              setManualCut(i);
            }}
          >
            <span>{i === k ? '全收' : `d${i + 1}`}</span>
            <span>{i === k ? '采样 Bonus' : `位置 ${10 + i} 给 ${11 + i} 打分`}</span>
            <span>
              {i < acceptedDrafts
                ? '接受'
                : i > acceptedDrafts
                  ? '跳过'
                  : i === k
                    ? '追加'
                    : `改采 t${11 + i}*`}
            </span>
          </button>
        ))}
        <span>
          提交 {numSampled} 个 · 回退 {numRejected} 位 · 游标 {10 + numSampled}
        </span>
      </div>
    </InteractiveFigure>
  );
}

export default SpeculativeEngineInteractive;
