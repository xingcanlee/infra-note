import { useMemo, type CSSProperties } from 'react';
import { RichText, type Step } from 'astro-wisp/explainers';
import { motion } from 'motion/react';
import {
  AnimatedNumber,
  MatrixGrid,
  SPRING,
  StageBlock,
  StatStrip,
  StepExplainer,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  type AnyTone,
} from '@/explainers/kit';

export interface MoeRoutingAlignState {
  stepIndex: number;
  phaseLabel: string;
  formulaTex: string;
  scoresRaw: number[];
  bias: number[];
  selectedExperts: number[];
  groupMask: boolean[];
  loadGrid: (number | null)[][];
  expertCounts: number[];
  focusArea: 'router' | 'matrix' | 'align';
  avgLoad: string;
  maxLoad: string;
  paddingWaste: string;
  blockStat: string;
}

const TOKEN_LABELS = ['$T_0$', '$T_1$', '$T_2$', '$T_3$'];
const EXPERT_LABELS = ['$E_0$', '$E_1$', '$E_2$', '$E_3$', '$E_4$', '$E_5$'];
const BASE_SCORES = [0.84, 0.72, 0.41, 0.56, 0.49, 0.36];
const BLOCK_SIZE = 4;

const BAR_RAIL: CSSProperties = {
  height: '0.5rem',
  borderRadius: '3px',
  background: 'var(--wisp-bg)',
  border: '1px solid var(--wisp-border)',
  overflow: 'hidden',
};

const EXP_ROW: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '2.2rem minmax(0, 1fr) 4.25rem 2.75rem',
  alignItems: 'center',
  gap: '0.45rem',
};

export function buildMoeRoutingAlignSteps(): Step<MoeRoutingAlignState>[] {
  assertMaxHues(['active', 'highlight', 'done']);

  return [
    {
      label: '组限热点拥堵',
      state: {
        stepIndex: 0,
        phaseLabel: 'Step 1 · 组限门控热点拥堵',
        formulaTex:
          '$g_{i,t} \\propto s_{i,t} \\cdot \\mathbb{I}(\\text{组 } 0\\text{ 保留}),\\; c = [4, 2, 2, 0, 0, 0]$',
        scoresRaw: BASE_SCORES,
        bias: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        selectedExperts: [0, 1],
        groupMask: [true, true, true, false, false, false],
        loadGrid: [
          [1, 1, 0, null, null, null],
          [1, 0, 1, null, null, null],
          [1, 1, 0, null, null, null],
          [1, 0, 1, null, null, null],
        ],
        expertCounts: [4, 2, 2, 0, 0, 0],
        focusArea: 'router',
        avgLoad: '1.33',
        maxLoad: '4 ($E_0$)',
        paddingWaste: '未对齐',
        blockStat: '$b = [0, 0]$',
      },
      caption:
        'Node-Limited 路由先保留组 0（$E_0\\text{–}E_2$）并屏蔽组 1，再以原始分数 $s_{i,t}$ 选 Top-2；此时 4 个 token 全部命中 $E_0$ 造成热点拥堵。',
    },
    {
      label: '偏置选路加权',
      state: {
        stepIndex: 1,
        phaseLabel: 'Step 2 · 偏置选路与无偏加权分离',
        formulaTex:
          '$\\text{Top-}2(s_{i,t} + b_i) \\Rightarrow \\{E_1, E_3\\},\\quad g_{i,t} \\propto s_{i,t}$',
        scoresRaw: BASE_SCORES,
        bias: [-0.24, -0.02, 0.06, 0.22, 0.18, 0.12],
        selectedExperts: [1, 3],
        groupMask: [true, true, true, true, true, true],
        loadGrid: [
          [0, 1, 0, 1, 0, 0],
          [1, 0, 0, 1, 0, 0],
          [0, 1, 0, 0, 1, 0],
          [1, 0, 1, 0, 0, 0],
        ],
        expertCounts: [2, 2, 1, 2, 1, 0],
        focusArea: 'router',
        avgLoad: '1.33',
        maxLoad: '2 (分散)',
        paddingWaste: '待重排',
        blockStat: '$[-0.24, +0.22]$',
      },
      caption:
        '无辅损路由仅在 Top-2 选路阶段叠加偏置 $s_{i,t}+b_i$（对 $E_0$ 降权、抬升 $E_3$），但门控权重 $g_{i,t}$ 仍只用原始分数 $s_{i,t}$ 归一化。',
    },
    {
      label: '符号反馈均衡',
      state: {
        stepIndex: 2,
        phaseLabel: 'Step 3 · 免梯度符号规则均衡负载',
        formulaTex:
          '$b_i \\leftarrow b_i + \\gamma\\operatorname{sign}(\\bar{c} - c_i) \\;\\Rightarrow\\; c = [2, 2, 1, 1, 1, 1]$',
        scoresRaw: BASE_SCORES,
        bias: [-0.14, -0.07, 0.11, 0.18, 0.12, 0.17],
        selectedExperts: [0, 3],
        groupMask: [true, true, true, true, true, true],
        loadGrid: [
          [1, 0, 0, 1, 0, 0],
          [0, 1, 0, 0, 1, 0],
          [0, 0, 1, 0, 0, 1],
          [1, 1, 0, 0, 0, 0],
        ],
        expertCounts: [2, 2, 1, 1, 1, 1],
        focusArea: 'matrix',
        avgLoad: '1.33',
        maxLoad: '2 (全员激活)',
        paddingWaste: '待按专家聚拢',
        blockStat: '$b_5: +0.17$',
      },
      caption:
        '按批内均值 $\\bar{c}=1.33$ 执行免梯度符号更新 $b_i \\leftarrow b_i + \\gamma\\operatorname{sign}(\\bar{c}-c_i)$，抬升空闲 $E_5$ 使其稳定分流，6 个专家全部进入均衡区间。',
    },
    {
      label: '分块填充对齐',
      state: {
        stepIndex: 3,
        phaseLabel: 'Step 4 · 按专家编号重排并对齐分块',
        formulaTex:
          '$M_{\\text{pad}} = 6 \\times 4 = 24\\text{ 槽} \\quad (8\\text{ 有效} + 16\\text{ PAD},-1\\text{ 哨兵})$',
        scoresRaw: BASE_SCORES,
        bias: [-0.14, -0.07, 0.11, 0.18, 0.12, 0.17],
        selectedExperts: [0, 3],
        groupMask: [true, true, true, true, true, true],
        loadGrid: [
          [1, 0, 0, 1, 0, 0],
          [0, 1, 0, 0, 1, 0],
          [0, 0, 1, 0, 0, 1],
          [1, 1, 0, 0, 0, 0],
        ],
        expertCounts: [2, 2, 1, 1, 1, 1],
        focusArea: 'align',
        avgLoad: '8 有效槽',
        maxLoad: '6 块 × 4 槽',
        paddingWaste: '16/24 PAD',
        blockStat: '块大小 4',
      },
      caption:
        '按专家编号聚拢 8 条有效路由，并用 $-1$（PAD）补齐到分块大小 4；4 个 token 与 6 个专家共形成 6 块 24 槽，每块仅包含单一专家。',
    },
  ];
}

export default function MoeRoutingAlignExplainer({
  title = '图 3：DeepSeekMoE 无辅损偏置路由与块对齐机制',
}: {
  title?: string;
}) {
  const steps = useMemo(() => buildMoeRoutingAlignSteps(), []);

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label={title}
      wide
      getFormula={(step) => step.state.formulaTex}
    >
      {(step) => {
        const s = step.state;
        const isRouter = s.focusArea === 'router';
        const isMatrix = s.focusArea === 'matrix';
        const isAlign = s.focusArea === 'align';

        const selectedSet = new Set<string>();
        const activePairs: { r: number; c: number; tone: AnyTone }[] = [];
        s.loadGrid.forEach((row, r) => {
          row.forEach((val, c) => {
            if (val === 1) {
              selectedSet.add(`${r},${c}`);
              const tone: AnyTone =
                c === 0 && s.stepIndex === 0 ? 'highlight' : c < 3 ? 'active' : 'done';
              activePairs.push({ r, c, tone });
            }
          });
        });

        const blocksByExpert = EXPERT_LABELS.map((expLbl, expIdx) => {
          const hits = activePairs.filter((p) => p.c === expIdx);
          return { expIdx, expLbl, hits, padCount: BLOCK_SIZE - hits.length };
        });

        return (
          <>
            <div className="wisp-grid-2">
              <StageBlock
                title="无辅损偏置打分与专家负载"
                badge={s.stepIndex === 0 ? '组限热点拥堵' : '偏置选路 $s+b$'}
                tone={isRouter ? (s.stepIndex === 0 ? 'highlight' : 'active') : 'neutral'}
              >
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.45rem',
                    opacity: isAlign ? 0.55 : 1,
                    transition: 'opacity 180ms',
                  }}
                >
                  {EXPERT_LABELS.map((lbl, idx) => {
                    const isMasked = !s.groupMask[idx];
                    const isPicked = s.selectedExperts.includes(idx);
                    const raw = s.scoresRaw[idx];
                    const biased = Math.max(0.05, Math.min(1.05, raw + s.bias[idx]));
                    const count = s.expertCounts[idx];
                    const bText = `${s.bias[idx] >= 0 ? '+' : ''}${s.bias[idx].toFixed(2)}`;

                    return (
                      <div
                        key={`exp-bar-${idx}`}
                        style={{ ...EXP_ROW, opacity: isMasked ? 0.4 : 1 }}
                      >
                        <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                          <RichText text={lbl} />
                        </span>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          <div style={BAR_RAIL}>
                            <motion.div
                              initial={false}
                              animate={{ width: isMasked ? '0%' : `${(raw / 1.05) * 100}%` }}
                              transition={SPRING}
                              style={{
                                height: '100%',
                                background: toneFillVar('active'),
                                borderRight: `2px solid ${toneStrokeVar('active')}`,
                              }}
                            />
                          </div>
                          {s.stepIndex >= 1 && (
                            <div style={BAR_RAIL}>
                              <motion.div
                                initial={false}
                                animate={{ width: `${(biased / 1.05) * 100}%` }}
                                transition={SPRING}
                                style={{
                                  height: '100%',
                                  background: toneFillVar(isPicked ? 'done' : 'highlight'),
                                  borderRight: `2px solid ${toneStrokeVar(isPicked ? 'done' : 'highlight')}`,
                                }}
                              />
                            </div>
                          )}
                        </div>
                        <span
                          style={{
                            fontFamily: 'var(--wisp-font-mono)',
                            fontSize: '0.6875rem',
                            color: isPicked ? toneStrokeVar('done') : 'var(--wisp-muted)',
                            textAlign: 'end',
                          }}
                        >
                          {isMasked ? '组1屏蔽' : isPicked ? 'Top-2' : `b ${bText}`}
                        </span>
                        <span
                          className="wisp-pill"
                          data-tone={count >= 4 ? 'highlight' : count > 0 ? 'done' : 'neutral'}
                          style={{ justifyContent: 'center' }}
                        >
                          <AnimatedNumber value={count} />
                        </span>
                      </div>
                    );
                  })}
                </div>
              </StageBlock>

              <StageBlock
                title="4 Token × 6 Expert 命中负载 $c_i$"
                badge={isMatrix ? 'Batch 负载统计均衡' : undefined}
                tone={isMatrix ? 'highlight' : 'neutral'}
              >
                <MatrixGrid
                  values={s.loadGrid}
                  tone="active"
                  selected={selectedSet}
                  selectedTone="done"
                  masks={s.loadGrid.map((row) => row.map((v) => v === null))}
                  decimals={0}
                  min={0}
                  max={1}
                  dimmed={isAlign}
                  compact
                  rowLabels={TOKEN_LABELS}
                  colLabels={EXPERT_LABELS}
                />
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
                    gap: '0.25rem',
                    paddingTop: '0.25rem',
                    borderTop: '1px solid var(--wisp-border)',
                    fontFamily: 'var(--wisp-font-mono)',
                    fontSize: '0.6875rem',
                    textAlign: 'center',
                  }}
                >
                  {s.expertCounts.map((cnt, i) => (
                    <span
                      key={`cnt-${i}`}
                      style={{
                        color:
                          cnt >= 4
                            ? toneStrokeVar('highlight')
                            : cnt > 0
                              ? 'var(--wisp-fg)'
                              : 'var(--wisp-muted)',
                        fontWeight: 600,
                      }}
                    >
                      c{i}=<AnimatedNumber value={cnt} />
                    </span>
                  ))}
                </div>
              </StageBlock>
            </div>

            <StageBlock
              title="按专家分块对齐矩阵（block_size = 4 · 仅含同专家与 $-1$ 哨兵）"
              badge={isAlign ? '按专家分块对齐' : '重排前路由缓冲（按 Token 顺序）'}
              tone={isAlign ? 'done' : 'neutral'}
            >
              {isAlign ? (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(11.5rem, 1fr))',
                    gap: '0.5rem',
                  }}
                >
                  {blocksByExpert.map((blk) => (
                    <div
                      key={`blk-${blk.expIdx}`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.35rem',
                        padding: '0.45rem',
                        border: `1px solid ${toneStrokeVar('done')}`,
                        borderRadius: '4px',
                        background: 'var(--wisp-bg)',
                      }}
                    >
                      <div
                        style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--wisp-fg)' }}
                      >
                        <RichText
                          text={`块 ${blk.expIdx} · ${blk.expLbl}（${blk.hits.length} 有效 + ${blk.padCount} PAD）`}
                        />
                      </div>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                          gap: '0.25rem',
                        }}
                      >
                        {blk.hits.map((p) => (
                          <motion.div
                            key={`card-${p.r}-${p.c}`}
                            layout
                            layoutId={`moe-route-${p.r}-${p.c}`}
                            transition={SPRING}
                            className="wisp-slot"
                            data-tone={p.tone}
                            data-active="true"
                            style={{ padding: '0.25rem 0.15rem' }}
                          >
                            <div className="wisp-slot__label">
                              <RichText text={`$T_${p.r}$`} />
                            </div>
                            <div className="wisp-slot__sub">
                              <RichText text={`$E_${p.c}$`} />
                            </div>
                          </motion.div>
                        ))}
                        {Array.from({ length: blk.padCount }, (_, pi) => (
                          <div
                            key={`pad-${blk.expIdx}-${pi}`}
                            className="wisp-slot"
                            data-tone="mask"
                            data-dashed="true"
                            data-dimmed="true"
                            style={{ padding: '0.25rem 0.15rem' }}
                          >
                            <div className="wisp-slot__label">PAD</div>
                            <div className="wisp-slot__sub">
                              <RichText text={'$-1$'} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(4.25rem, 1fr))',
                    gap: '0.375rem',
                  }}
                >
                  {activePairs.map((p) => (
                    <motion.div
                      key={`card-${p.r}-${p.c}`}
                      layout
                      layoutId={`moe-route-${p.r}-${p.c}`}
                      transition={SPRING}
                      className="wisp-slot"
                      data-tone={p.tone}
                      data-active={p.c === 0 && s.stepIndex === 0 ? 'true' : undefined}
                    >
                      <div className="wisp-slot__label">
                        <RichText text={`$T_${p.r}$`} />
                      </div>
                      <div className="wisp-slot__sub">
                        <RichText text={`$E_${p.c}$`} />
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </StageBlock>

            <StatStrip
              items={[
                { label: '批均值 $\\bar{c}$', value: s.avgLoad, tone: 'neutral' },
                {
                  label: '峰值专家负载',
                  value: s.maxLoad,
                  tone: s.stepIndex === 0 ? 'highlight' : 'done',
                },
                {
                  label: '分块与填充',
                  value: s.paddingWaste,
                  tone: isAlign ? 'done' : isMatrix ? 'active' : 'neutral',
                },
                { label: '偏置 / 块尺度', value: s.blockStat, tone: 'active' },
              ]}
            />
          </>
        );
      }}
    </StepExplainer>
  );
}
