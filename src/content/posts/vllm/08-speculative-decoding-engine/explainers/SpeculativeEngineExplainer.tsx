import { useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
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
  useSvgDefs,
  type AnyTone,
} from '@/explainers/kit';

export type DraftStepCount = 3 | 5;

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
      caption: 'K=3 样本接受 d1 与 d2、在 pos 12 拒绝 d3 并重采样补出修正 token，游标前进 3 位。',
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
  acceptedDrafts,
  onSelectCut,
}: {
  alpha: number;
  k: DraftStepCount;
  acceptedDrafts: number;
  onSelectCut: (cut: number) => void;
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
              active
              strokeWidth={1.4}
            />
          </g>
        );
      })}

      {/* Middle Band: Single Target Forward Pass */}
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

      {/* Row 2: Verification Output & Interactive Rollback Slots */}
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
        const topText = `pos ${10 + c}`;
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
              active={!hatched}
              dimmed={hatched}
              dashed={hatched}
              flow={isAcceptedDraft || isBonusActive}
              strokeWidth={hatched ? 1.1 : 1.7}
            />
            <InteractiveCell
              label={
                isBonusSlot
                  ? '模拟全部接受并采样 Bonus token'
                  : `模拟在 d${c + 1}（pos ${10 + c}）处触发拒绝`
              }
              active={isCutFocus}
              onActivate={() => onSelectCut(c)}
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
    </SvgStage>
  );
}

export function SpeculativeEngineExplainer({
  title = '图 6：投机解码单步目标验证、拒绝回退与期望产出交互图解',
}: {
  title?: string;
}) {
  assertMaxHues(['done', 'error', 'active']);

  const [alpha, setAlpha] = useState<number>(0.7);
  const [k, setK] = useState<DraftStepCount>(3);
  const [manualCut, setManualCut] = useState<number | null>(null);

  const expected = expectedTokensPerStep(alpha, k);
  const autoCut = Math.min(k, Math.max(0, Math.round(expected - 1)));
  const acceptedDrafts = manualCut !== null ? Math.min(k, manualCut) : autoCut;
  const numSampled = acceptedDrafts + 1;
  const numRejected = k + 1 - numSampled;

  const caption =
    acceptedDrafts === k
      ? `当 $\\alpha=${alpha.toFixed(2)}$、$K=${k}$ 时，全部 ${k} 个候选通过校验并激活末位 Bonus 槽位，单步提交 ${numSampled} 个 token（$\\text{num\\_rejected}=0$），期望产出 $\\frac{1-\\alpha^{${k + 1}}}{1-\\alpha}=${expected.toFixed(2)}$。`
      : `当 $\\alpha=${alpha.toFixed(2)}$、$K=${k}$ 时，前缀接受 ${acceptedDrafts} 个候选并在 $\\text{pos}\\,${10 + acceptedDrafts}$ 拒绝 $d_{${acceptedDrafts + 1}}$，重采样补出 $t_{${11 + acceptedDrafts}}^*$ 后将游标回退 ${numRejected} 步至 ${10 + numSampled}，单步期望产出 ${expected.toFixed(2)} token。`;

  return (
    <InteractiveFigure
      title={title}
      label="投机解码单步目标验证、拒绝回退与期望产出交互图"
      caption={caption}
      onReset={() => {
        setAlpha(0.7);
        setK(3);
        setManualCut(null);
      }}
      headerExtra={
        <Segmented
          ariaLabel="选择 Draft 提议步长 K"
          value={String(k)}
          onChange={(v) => {
            setK(Number(v) as DraftStepCount);
            setManualCut(null);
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
                setAlpha(next);
                setManualCut(null);
              }}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-tl-bar__hint">点击校验槽位可手动模拟拒绝与回退位置</span>
          </div>
        </div>
      }
    >
      <SpeculativeStage
        alpha={alpha}
        k={k}
        acceptedDrafts={acceptedDrafts}
        onSelectCut={setManualCut}
      />
    </InteractiveFigure>
  );
}

export default SpeculativeEngineExplainer;
