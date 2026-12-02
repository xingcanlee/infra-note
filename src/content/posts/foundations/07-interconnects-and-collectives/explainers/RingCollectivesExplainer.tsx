import { useMemo } from 'react';
import { RichText, type Step } from 'astro-wisp/explainers';
import { motion } from 'motion/react';
import {
  AnimatedNumber,
  SPRING,
  StageBlock,
  StatStrip,
  StepExplainer,
  assertMaxHues,
  toneStrokeVar,
  type AnyTone,
} from '@/explainers/kit';

export interface RingCollectivesState {
  phase: string;
  subStep: string;
  formulaTex: string;
  streaming: boolean;
  arrowTone: AnyTone;
  shards: [number[], number[], number[], number[]];
  fillRatios: [number[], number[], number[], number[]];
  activeIdx: [number, number, number, number];
  doneIndices: [number[], number[], number[], number[]];
  transfers: [string, string, string, string];
  cumLatency: string;
  treeCompare: string;
  bwEfficiency: string;
}

const INIT_SHARDS: [number[], number[], number[], number[]] = [
  [1, 2, 0, 4],
  [3, 1, 2, 0],
  [0, 4, 1, 2],
  [2, 1, 3, 2],
];
const SHARDS_RS_DONE: [number[], number[], number[], number[]] = [
  [1, 8, 4, 6],
  [4, 1, 6, 6],
  [4, 5, 1, 8],
  [6, 6, 4, 2],
];
const SHARDS_AG_MID: [number[], number[], number[], number[]] = [
  [6, 8, 4, 8],
  [6, 8, 6, 6],
  [4, 8, 6, 8],
  [6, 6, 6, 8],
];
const SHARDS_FINAL: [number[], number[], number[], number[]] = [
  [6, 8, 6, 8],
  [6, 8, 6, 8],
  [6, 8, 6, 8],
  [6, 8, 6, 8],
];

export function buildRingCollectivesSteps(): Step<RingCollectivesState>[] {
  assertMaxHues(['active', 'done', 'highlight']);

  return [
    {
      label: '初始分片',
      state: {
        phase: '初始分片',
        subStep: '0 / 6 跳',
        formulaTex: '$T_{\\text{Ring}}(P,S) = 2(P-1)\\alpha + 2\\frac{P-1}{P}S\\beta,\\; P=4$',
        streaming: false,
        arrowTone: 'active',
        shards: INIT_SHARDS,
        fillRatios: [
          [0.25, 0.25, 0.25, 0.25],
          [0.25, 0.25, 0.25, 0.25],
          [0.25, 0.25, 0.25, 0.25],
          [0.25, 0.25, 0.25, 0.25],
        ],
        activeIdx: [-1, -1, -1, -1],
        doneIndices: [[], [], [], []],
        transfers: ['$c_0: S/4$', '$c_1: S/4$', '$c_2: S/4$', '$c_3: S/4$'],
        cumLatency: '$0$',
        treeCompare: 'Tree: $4\\alpha + 4S\\beta$',
        bwEfficiency: '每卡均分 4 个 $S/4$ 块',
      },
      caption:
        '初始分片：4 张卡各自持有长为 $S$ 的局部梯度向量（$[1,2,0,4]$、$[3,1,2,0]$、$[0,4,1,2]$、$[2,1,3,2]$），并按卡数均分为 $c_0\\text{–}c_3$ 四个 $S/4$ 微块，准备沿顺时针环网启动。',
    },
    {
      label: 'Reduce-Scatter 归约',
      state: {
        phase: 'ReduceScatter',
        subStep: '3 跳累加',
        formulaTex:
          '$t_{\\text{RS}} = 3\\alpha + \\frac{3}{4}S\\beta \\;\\Longrightarrow\\; \\text{每卡持 1 个全和}$',
        streaming: true,
        arrowTone: 'active',
        shards: SHARDS_RS_DONE,
        fillRatios: [
          [0.25, 1, 0.5, 0.75],
          [0.75, 0.25, 1, 0.75],
          [0.5, 0.75, 0.25, 1],
          [1, 0.75, 0.5, 0.25],
        ],
        activeIdx: [1, 2, 3, 0],
        doneIndices: [[1], [2], [3], [0]],
        transfers: ['$c_2 \\to +4$', '$c_3 \\to +6$', '$c_0 \\to +4$', '$c_1 \\to +6$'],
        cumLatency: '$3\\alpha + 0.75S\\beta$',
        treeCompare: 'Tree 前半程 $2\\alpha + 2S\\beta$',
        bwEfficiency: '4 卡各持 1 个全和',
      },
      caption:
        'Reduce-Scatter 归约：经历 $P-1=3$ 跳顺时针接力，每跳仅传输 $S/4$ 数据并与本地对应分片累加；结束时 $R_0\\text{–}R_3$ 各自收敛出 1 个完整全局和（$c_1=8, c_2=6, c_3=8, c_0=6$）。',
    },
    {
      label: 'AllGather 广播',
      state: {
        phase: 'AllGather',
        subStep: '第 2 跳广播',
        formulaTex:
          '$t_{\\text{AG}} = 2\\alpha + \\frac{2}{4}S\\beta \\;(\\text{纯覆写无加法},\\; 3/4\\text{ 就绪})$',
        streaming: true,
        arrowTone: 'done',
        shards: SHARDS_AG_MID,
        fillRatios: [
          [1, 1, 0.5, 1],
          [1, 1, 1, 0.75],
          [0.5, 1, 1, 1],
          [1, 0.75, 1, 1],
        ],
        activeIdx: [3, 0, 1, 2],
        doneIndices: [
          [0, 1, 3],
          [0, 1, 2],
          [1, 2, 3],
          [2, 3, 0],
        ],
        transfers: ['$c_0=6$', '$c_1=8$', '$c_2=6$', '$c_3=8$'],
        cumLatency: '$5\\alpha + 1.25S\\beta$',
        treeCompare: '无加法纯覆写接力',
        bwEfficiency: '每卡 3/4 分片就绪',
      },
      caption:
        'AllGather 广播：各卡把刚算出的完整求和分片沿环继续顺时针推送并直接覆写下游槽位，无需再做加法归约；第 2 跳后每张卡已集齐 3 个全局和分片。',
    },
    {
      label: '全局一致收敛',
      state: {
        phase: 'AllReduce 收敛',
        subStep: '6 跳完成',
        formulaTex: '$T_{\\text{Ring}} = 6\\alpha + 1.50S\\beta \\;\\;(\\text{75\\% 带宽效率})$',
        streaming: true,
        arrowTone: 'done',
        shards: SHARDS_FINAL,
        fillRatios: [
          [1, 1, 1, 1],
          [1, 1, 1, 1],
          [1, 1, 1, 1],
          [1, 1, 1, 1],
        ],
        activeIdx: [2, 3, 0, 1],
        doneIndices: [
          [0, 1, 2, 3],
          [0, 1, 2, 3],
          [0, 1, 2, 3],
          [0, 1, 2, 3],
        ],
        transfers: ['$c_3=8$', '$c_0=6$', '$c_1=8$', '$c_2=6$'],
        cumLatency: '$6\\alpha + 1.50S\\beta$',
        treeCompare: 'vs Tree $4\\alpha + 4S\\beta$',
        bwEfficiency: '75% ($\\frac{P-1}{P}$) 带宽效率',
      },
      caption:
        '全局一致收敛：第 6 跳补齐每卡最后 1 块分片，4 张卡全部对齐 $[6,8,6,8]$；大消息下 Ring 带宽项 $1.50S\\beta$ 显著优于 Tree 的 $4S\\beta$，小消息下延迟项 $6\\alpha$ 随卡数线性放大。',
    },
  ];
}

/** 2×2 网格按顺时针环形排布：上行 R0 -> R1，下行 R3 <- R2 */
const RING_GRID_ORDER: ReadonlyArray<{
  rank: 0 | 1 | 2 | 3;
  nextRank: 0 | 1 | 2 | 3;
  dirGlyph: string;
  title: string;
}> = [
  { rank: 0, nextRank: 1, dirGlyph: '→', title: 'Rank 0 (GPU/NPU 0)' },
  { rank: 1, nextRank: 2, dirGlyph: '↓', title: 'Rank 1 (GPU/NPU 1)' },
  { rank: 3, nextRank: 0, dirGlyph: '↑', title: 'Rank 3 (GPU/NPU 3)' },
  { rank: 2, nextRank: 3, dirGlyph: '←', title: 'Rank 2 (GPU/NPU 2)' },
];

export default function RingCollectivesExplainer({
  title = '图 1：4 卡 Ring AllReduce（ReduceScatter + AllGather）分步推演',
}: {
  title?: string;
}) {
  const steps = useMemo(() => buildRingCollectivesSteps(), []);

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label="Ring AllReduce 环形集合通信推演"
      wide
      getFormula={(step) => step.state.formulaTex}
    >
      {(step) => {
        const s = step.state;
        const arrowTone = s.arrowTone;

        return (
          <>
            <StageBlock
              title={`顺时针环拓扑 $R_0 \\to R_1 \\to R_2 \\to R_3 \\to R_0$ · ${s.phase}`}
              badge={s.subStep}
              tone={s.streaming ? arrowTone : 'neutral'}
            >
              <div className="wisp-grid-4">
                {([0, 1, 2, 3] as const).map((r) => (
                  <div
                    key={`hop-${r}`}
                    className="wisp-pill"
                    data-tone={s.streaming ? arrowTone : 'neutral'}
                    style={{ justifyContent: 'space-between', padding: '0.25rem 0.5rem' }}
                  >
                    <RichText text={`$R_${r} \\to R_${(r + 1) % 4}$`} />
                    <RichText text={s.transfers[r]} />
                  </div>
                ))}
              </div>
            </StageBlock>

            <div className="wisp-grid-2">
              {RING_GRID_ORDER.map((node) => {
                const vals = s.shards[node.rank];
                const ratios = s.fillRatios[node.rank];
                const act = s.activeIdx[node.rank];
                const doneSet = new Set(s.doneIndices[node.rank]);
                const initVals = INIT_SHARDS[node.rank];
                const cardTone: AnyTone =
                  doneSet.size === 4 ? 'done' : s.streaming ? 'active' : 'neutral';

                return (
                  <StageBlock
                    key={`gpu-${node.rank}`}
                    title={node.title}
                    badge={`${node.dirGlyph} R${node.nextRank}: ${s.transfers[node.rank]}`}
                    tone={cardTone}
                  >
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                        gap: '0.375rem',
                      }}
                    >
                      {vals.map((val, idx) => {
                        const isDone = doneSet.has(idx);
                        const isAct = act === idx;
                        const chunkTone: AnyTone = isDone ? 'done' : isAct ? 'active' : 'neutral';
                        const ratio = ratios[idx] ?? 0.25;

                        return (
                          <motion.div
                            key={`r${node.rank}-c${idx}`}
                            layout
                            transition={SPRING}
                            className="wisp-slot"
                            data-tone={chunkTone}
                            data-active={isAct || isDone ? 'true' : undefined}
                            style={{ padding: '0.35rem 0.25rem', gap: '0.2rem' }}
                          >
                            {isAct && (
                              <motion.span
                                layoutId={`ring-chunk-wave-${idx}`}
                                className="wisp-slot__focus"
                                transition={SPRING}
                                aria-hidden="true"
                              />
                            )}
                            <div className="wisp-slot__sub">
                              <RichText text={`$c_${idx}$`} />
                            </div>
                            <div
                              className="wisp-slot__val"
                              style={{ fontWeight: 700, fontSize: '0.875rem' }}
                            >
                              <AnimatedNumber value={val} />
                            </div>
                            <div className="wisp-slot__sub">{`原${initVals[idx]}`}</div>
                            <div
                              style={{
                                width: '100%',
                                height: '0.375rem',
                                borderRadius: '3px',
                                background: 'var(--wisp-bg)',
                                border: '1px solid var(--wisp-border)',
                                overflow: 'hidden',
                              }}
                            >
                              <motion.div
                                initial={false}
                                animate={{ width: `${Math.round(ratio * 100)}%` }}
                                transition={SPRING}
                                style={{
                                  height: '100%',
                                  background:
                                    chunkTone === 'neutral'
                                      ? 'var(--wisp-muted)'
                                      : toneStrokeVar(chunkTone),
                                }}
                              />
                            </div>
                          </motion.div>
                        );
                      })}
                    </div>
                  </StageBlock>
                );
              })}
            </div>

            <StatStrip
              items={[
                { label: '当前阶段', value: `${s.phase} · ${s.subStep}`, tone: arrowTone },
                { label: 'Ring 累计延迟', value: s.cumLatency, tone: 'highlight' },
                { label: 'Tree 延迟参照 (P=4)', value: s.treeCompare, tone: 'neutral' },
                { label: '算法带宽效率', value: s.bwEfficiency, tone: 'done' },
              ]}
            />
          </>
        );
      }}
    </StepExplainer>
  );
}
