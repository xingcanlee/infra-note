import { useMemo, useState, type CSSProperties } from 'react';
import { RichText } from 'astro-wisp/explainers';
import { motion } from 'motion/react';
import {
  AnimatedNumber,
  SPRING,
  Segmented,
  StageBlock,
  StatStrip,
  StepExplainer,
  toneFillVar,
  toneStrokeVar,
  type AnyTone,
} from '@/explainers/kit';
import {
  GATHER_MODE_SPECS,
  HEAD0_DOT,
  HEAD1_DOT,
  INDEX_SCORES,
  RELU_HEAD0,
  RELU_HEAD1,
  buildDsaLightningIndexSteps,
  type DsaGatherMode,
} from './steps';

export { buildDsaLightningIndexSteps };

export interface DsaLightningIndexExplainerProps {
  title?: string;
}

const GATHER_OPTIONS = [
  { id: 'top2' as const, label: 'Top-2' },
  { id: 'top3' as const, label: 'Top-3' },
  { id: 'all' as const, label: '全量' },
] as const;

const COL_8: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
  gap: '0.35rem',
};
const COL_STACK: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '0.2rem',
};
const MONO_SM: CSSProperties = {
  fontFamily: 'var(--wisp-font-mono)',
  fontSize: '0.6875rem',
  fontWeight: 600,
};

function HeadScorePlot({
  titleText,
  weightBadge,
  rawVals,
  reluVals,
  isRaw,
  dimmed,
}: {
  titleText: string;
  weightBadge: string;
  rawVals: readonly number[];
  reluVals: readonly number[];
  isRaw: boolean;
  dimmed: boolean;
}) {
  const vals = isRaw ? rawVals : reluVals;

  return (
    <StageBlock title={titleText} badge={weightBadge} tone={dimmed ? 'neutral' : 'active'}>
      <div style={{ ...COL_8, opacity: dimmed ? 0.5 : 1, transition: 'opacity 180ms' }}>
        {vals.map((val, idx) => {
          const rawNeg = rawVals[idx] < 0;
          const isNegNow = val < 0;
          const posPct = val > 0 ? Math.max(12, Math.min(100, (val / 4.2) * 100)) : 0;
          const negPct = isNegNow ? Math.max(18, Math.min(100, (Math.abs(val) / 1.6) * 100)) : 0;

          return (
            <div key={`head-col-${idx}`} style={COL_STACK}>
              <span
                style={{
                  ...MONO_SM,
                  color: isNegNow
                    ? toneStrokeVar('highlight')
                    : val === 0
                      ? 'var(--wisp-muted)'
                      : 'var(--wisp-fg)',
                }}
              >
                {val.toFixed(1)}
              </span>
              <div
                style={{
                  width: '100%',
                  height: '2.25rem',
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'center',
                  borderBottom: '1px solid var(--wisp-border)',
                }}
              >
                <motion.div
                  initial={false}
                  animate={{ height: posPct > 0 ? `${posPct}%` : '2px' }}
                  transition={SPRING}
                  style={{
                    width: '74%',
                    borderRadius: '3px 3px 0 0',
                    background: posPct > 0 ? toneFillVar('active') : 'transparent',
                    border:
                      posPct > 0
                        ? `1.25px solid ${toneStrokeVar('active')}`
                        : rawNeg && !isRaw
                          ? '1px dashed var(--wisp-muted)'
                          : '1px solid transparent',
                  }}
                />
              </div>
              <div
                style={{
                  width: '100%',
                  height: '1.1rem',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'center',
                }}
              >
                <motion.div
                  initial={false}
                  animate={{ height: negPct > 0 ? `${negPct}%` : '0%' }}
                  transition={SPRING}
                  style={{
                    width: '74%',
                    borderRadius: '0 0 3px 3px',
                    background: negPct > 0 ? toneFillVar('highlight') : 'transparent',
                    border: negPct > 0 ? `1.25px solid ${toneStrokeVar('highlight')}` : 'none',
                  }}
                />
              </div>
              <span style={{ fontSize: '0.6875rem', color: 'var(--wisp-muted)' }}>
                <RichText text={`$s_${idx}$`} />
              </span>
            </div>
          );
        })}
      </div>
    </StageBlock>
  );
}

export default function DsaLightningIndexExplainer({ title }: DsaLightningIndexExplainerProps) {
  const steps = useMemo(() => buildDsaLightningIndexSteps(), []);
  const [gatherMode, setGatherMode] = useState<DsaGatherMode>('top3');
  const gatherSpec = GATHER_MODE_SPECS[gatherMode];

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label="DSA Lightning Indexer 打分与稀疏 Gather 流程"
      getFormula={(s) => s.state.formulaTex}
    >
      {(step) => {
        const st = step.state;
        const isRaw = st.phase === 'raw_dot';
        const isRelu = st.phase === 'relu_zero';
        const isSum = st.phase === 'weighted_sum';
        const isGather = st.phase === 'sparse_gather';

        const activeSlots = isGather ? gatherSpec.slots : [];
        const showIndexBars = isSum || isGather;
        const readPct = isGather ? Number(((activeSlots.length / 8) * 100).toFixed(1)) : 100;

        return (
          <>
            {isGather && (
              <div className="wisp-step-meta">
                <Segmented
                  options={GATHER_OPTIONS}
                  value={gatherMode}
                  onChange={setGatherMode}
                  ariaLabel="切换稀疏 Gather 选槽规模"
                />
                <span className="wisp-pill" data-tone="done">
                  <RichText text={gatherSpec.summary} />
                </span>
              </div>
            )}

            <div className="wisp-grid-2">
              <HeadScorePlot
                titleText={'索引头 0：$q_{7,0}^I \\cdot k_s^I$'}
                weightBadge={'$w_0 = 1.0$'}
                rawVals={HEAD0_DOT}
                reluVals={RELU_HEAD0}
                isRaw={isRaw}
                dimmed={isGather}
              />
              <HeadScorePlot
                titleText={'索引头 1：$q_{7,1}^I \\cdot k_s^I$'}
                weightBadge={'$w_1 = 0.5$'}
                rawVals={HEAD1_DOT}
                reluVals={RELU_HEAD1}
                isRaw={isRaw}
                dimmed={isGather}
              />
            </div>

            <StageBlock
              title={
                isGather
                  ? `Step 4 · 稀疏 Gather（${gatherSpec.label}：读 ${activeSlots.length}/8 槽位）`
                  : isSum
                    ? 'Step 3 · 双头 ReLU 加权求和索引分 $I_{7,s}$'
                    : isRelu
                      ? 'Step 2 · 负分已归零，待加权求和得 $I_{7,s}$'
                      : 'Step 1 · 原始点积计算中（$H^I=2,\\; w=[1.0, 0.5]$）'
              }
              badge={showIndexBars ? '$I_{7,s} = 1.0\\,h_0^+ + 0.5\\,h_1^+$' : '等待两路聚合'}
              tone={isGather ? 'done' : showIndexBars ? 'active' : 'neutral'}
            >
              <div
                style={{
                  ...COL_8,
                  alignItems: 'end',
                  opacity: showIndexBars ? 1 : 0.4,
                  transition: 'opacity 180ms',
                }}
              >
                {INDEX_SCORES.map((score, idx) => {
                  const isSelected = activeSlots.includes(idx);
                  const isSkipped = isGather && !isSelected;
                  const barTone: AnyTone = isGather
                    ? isSelected
                      ? 'done'
                      : 'mask'
                    : showIndexBars && score > 0
                      ? 'active'
                      : 'neutral';
                  const barPct =
                    showIndexBars && score > 0 ? Math.max(8, Math.round((score / 5.4) * 100)) : 4;

                  return (
                    <div
                      key={`sum-bar-${idx}`}
                      style={{ ...COL_STACK, opacity: isSkipped ? 0.35 : 1 }}
                    >
                      <span
                        style={{
                          ...MONO_SM,
                          color: score === 0 || isSkipped ? 'var(--wisp-muted)' : 'var(--wisp-fg)',
                        }}
                      >
                        {showIndexBars ? (
                          <AnimatedNumber
                            value={score}
                            format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                          />
                        ) : (
                          '—'
                        )}
                      </span>
                      <div
                        style={{
                          width: '100%',
                          height: '2.5rem',
                          display: 'flex',
                          alignItems: 'flex-end',
                          justifyContent: 'center',
                          padding: '2px',
                          borderRadius: '3px',
                          background: 'var(--wisp-bg)',
                          border: '1px solid var(--wisp-border)',
                        }}
                      >
                        <motion.div
                          initial={false}
                          animate={{ height: `${barPct}%` }}
                          transition={SPRING}
                          style={{
                            width: '72%',
                            borderRadius: '3px',
                            background:
                              barTone === 'neutral' || barTone === 'mask'
                                ? 'var(--wisp-surface)'
                                : toneFillVar(barTone),
                            border: `1.5px ${isSkipped ? 'dashed' : 'solid'} ${
                              barTone === 'neutral' || barTone === 'mask'
                                ? 'var(--wisp-border)'
                                : toneStrokeVar(barTone)
                            }`,
                          }}
                        />
                      </div>
                      {!(isGather && isSelected) ? (
                        <motion.div
                          layout
                          layoutId={`dsa-kv-tok-${idx}`}
                          transition={SPRING}
                          className="wisp-pill"
                          data-tone={score > 0 ? 'active' : 'neutral'}
                          style={{ fontSize: '0.6875rem', padding: '0.1rem 0.3rem' }}
                        >
                          <RichText text={`$k_${idx}$`} />
                        </motion.div>
                      ) : (
                        <span
                          className="wisp-pill"
                          data-tone="done"
                          style={{
                            fontSize: '0.6875rem',
                            padding: '0.1rem 0.3rem',
                            borderStyle: 'dashed',
                            opacity: 0.65,
                          }}
                        >
                          已拉取
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </StageBlock>

            <StageBlock
              title={
                isGather
                  ? `主注意力稀疏 Gather：仅拉取 $${activeSlots.map((i) => `s_${i}`).join(', ')}$（${readPct}%）`
                  : '主注意力槽位汇聚区（等待 Top-k 稀疏选槽）'
              }
              badge={isGather ? `${activeSlots.length} / 8 槽` : '待选槽'}
              tone={isGather ? 'done' : 'neutral'}
            >
              {isGather ? (
                <div
                  style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}
                >
                  {activeSlots.map((slotIdx) => (
                    <motion.div
                      key={`gathered-${slotIdx}`}
                      layout
                      layoutId={`dsa-kv-tok-${slotIdx}`}
                      transition={SPRING}
                      className="wisp-pill"
                      data-tone="done"
                      style={{ padding: '0.3rem 0.6rem', fontWeight: 600, gap: '0.35rem' }}
                    >
                      <RichText text={`$s_${slotIdx}$ ($k_${slotIdx}, v_${slotIdx}$)`} />
                      <span style={{ fontFamily: 'var(--wisp-font-mono)', opacity: 0.85 }}>
                        {INDEX_SCORES[slotIdx].toFixed(1)}
                      </span>
                    </motion.div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: '0.75rem', color: 'var(--wisp-muted)' }}>
                  <RichText
                    text={
                      '将在第 4 步按排序后的索引分 $I_{7,s}$ 仅拉取前 $k$ 个历史槽位参与主注意力计算。'
                    }
                  />
                </div>
              )}
            </StageBlock>

            <StatStrip
              items={[
                { label: '索引头数 $H^I$', value: '2 头 ($w=[1.0, 0.5]$)', tone: 'active' },
                {
                  label: '激活历史槽位',
                  value: isGather ? activeSlots.length : 8,
                  suffix: ' / 8 槽',
                  decimals: 0,
                  tone: isGather ? 'done' : 'active',
                },
                {
                  label: 'KV 读取占比',
                  value: readPct,
                  suffix: '%',
                  decimals: 1,
                  tone: isGather && activeSlots.length < 8 ? 'done' : 'highlight',
                },
                { label: '峰值索引分 ($s_3$)', value: 5.1, decimals: 1, tone: 'done' },
              ]}
            />
          </>
        );
      }}
    </StepExplainer>
  );
}
