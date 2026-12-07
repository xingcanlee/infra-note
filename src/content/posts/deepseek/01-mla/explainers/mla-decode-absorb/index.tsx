import { useMemo, useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
import {
  MatrixGrid,
  Segmented,
  SlotStrip,
  StageBlock,
  StatStrip,
  StepExplainer,
  type SlotItem,
} from '@/explainers/kit';
import {
  ATTN_WEIGHTS,
  K_UNABSORBED,
  O_HEAD_ABSORBED,
  O_HEAD_UNABSORBED,
  O_TILDE,
  Q_C1,
  Q_TILDE,
  RAW_DOTS,
  V_UNABSORBED,
  W_UK_1,
  W_UV_1,
  buildMlaDecodeAbsorbSteps,
  type MlaDecodeAbsorbState,
  type MlaPathMode,
} from './steps';

export { buildMlaDecodeAbsorbSteps };

export interface MlaDecodeAbsorbExplainerProps {
  title?: string;
}

const MODE_OPTIONS = [
  { id: 'absorbed' as const, label: 'Decode 双向吸收' },
  { id: 'unabsorbed' as const, label: '原始展开对照' },
] as const;

export default function MlaDecodeAbsorbExplainer({
  title = '图 4：MLA Decode 五步双向矩阵吸收推演',
}: MlaDecodeAbsorbExplainerProps) {
  const [mode, setMode] = useState<MlaPathMode>('absorbed');
  const steps = useMemo<Step<MlaDecodeAbsorbState>[]>(() => buildMlaDecodeAbsorbSteps(), []);
  const isAbsorbed = mode === 'absorbed';

  return (
    <StepExplainer
      title={title}
      steps={steps}
      getFormula={(step) => step.state.formulaTex}
      controls={
        <Segmented
          options={MODE_OPTIONS}
          value={mode}
          onChange={setMode}
          ariaLabel="切换吸收路径与展开对照"
        />
      }
    >
      {(step) => {
        const { phase } = step.state;
        const scoreReady = phase === 'score' || phase === 'weighted' || phase === 'project_v';
        const weightedReady = phase === 'weighted' || phase === 'project_v';
        const outReady = phase === 'project_v';

        const kvSlots: SlotItem[] = isAbsorbed
          ? [
              {
                id: 'c1',
                label: '$\\bar{c}_0^{KV}$',
                value: '[1, 2]',
                sublabel: scoreReady ? `点积 ${RAW_DOTS[0]}` : '驻留缓存',
                tone: scoreReady ? 'active' : 'done',
                active: phase === 'compress' || phase === 'score',
              },
              {
                id: 'c2',
                label: '$\\bar{c}_1^{KV}$',
                value: '[2, 1]',
                sublabel: scoreReady ? `点积 ${RAW_DOTS[1]}` : '驻留缓存',
                tone: scoreReady ? 'active' : 'done',
                active: phase === 'compress' || phase === 'score',
              },
            ]
          : [
              {
                id: 'k1v1',
                label: '$k_0^C / v_0^C$',
                value: '[1,3] / [3,2]',
                sublabel: scoreReady ? `点积 ${RAW_DOTS[0]}` : '解压膨胀',
                tone: 'highlight',
                active: phase === 'compress' || phase === 'score',
              },
              {
                id: 'k2v2',
                label: '$k_1^C / v_1^C$',
                value: '[2,3] / [3,1]',
                sublabel: scoreReady ? `点积 ${RAW_DOTS[1]}` : '解压膨胀',
                tone: 'highlight',
                active: phase === 'compress' || phase === 'score',
              },
            ];

        const queryVec = isAbsorbed && phase !== 'compress' ? Q_TILDE : Q_C1;
        const activeOut = outReady
          ? isAbsorbed
            ? O_HEAD_ABSORBED
            : O_HEAD_UNABSORBED
          : weightedReady
            ? O_TILDE
            : null;

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <SlotStrip
              title={
                isAbsorbed
                  ? 'KV Cache 潜空间读数（不解压历史 K/V）'
                  : '原始展开对照（每历史位置需乘 W_UK 与 W_UV）'
              }
              focusLayoutId="mla-kv-focus"
              items={kvSlots}
            />

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))',
                gap: '0.75rem',
              }}
            >
              <StageBlock
                title={isAbsorbed ? '查询变换与吸收权重' : '展开权重矩阵'}
                badge={
                  phase === 'absorb_k'
                    ? 'K 吸收'
                    : phase === 'project_v'
                      ? 'V 还原'
                      : isAbsorbed
                        ? '零历史解压'
                        : '逐历史解压'
                }
                tone={phase === 'absorb_k' || phase === 'project_v' ? 'active' : 'neutral'}
              >
                <MatrixGrid
                  values={
                    phase === 'project_v'
                      ? [
                          [W_UV_1[0][0], W_UV_1[0][1]],
                          [W_UV_1[1][0], W_UV_1[1][1]],
                        ]
                      : isAbsorbed
                        ? [
                            [W_UK_1[0][0], W_UK_1[1][0]],
                            [W_UK_1[0][1], W_UK_1[1][1]],
                          ]
                        : [
                            [K_UNABSORBED[0][0], K_UNABSORBED[0][1]],
                            [K_UNABSORBED[1][0], K_UNABSORBED[1][1]],
                          ]
                  }
                  rowLabels={
                    phase === 'project_v'
                      ? ['$W_{0,0}^{UV}$', '$W_{0,1}^{UV}$']
                      : isAbsorbed
                        ? ['$(W_0^{UK})^\\top_0$', '$(W_0^{UK})^\\top_1$']
                        : ['$k_0^C$', '$k_1^C$']
                  }
                  colLabels={['dim 0', 'dim 1']}
                  decimals={0}
                  tone={phase === 'absorb_k' || phase === 'project_v' ? 'active' : 'done'}
                  compact
                />
              </StageBlock>

              <StageBlock
                title="打分与归约张量"
                badge={outReady ? '等价校验通过' : scoreReady ? 'Softmax 权重' : '准备中'}
                tone={outReady ? 'done' : 'active'}
              >
                <MatrixGrid
                  values={[
                    [queryVec[0], queryVec[1]],
                    scoreReady ? [RAW_DOTS[0], RAW_DOTS[1]] : [null, null],
                    scoreReady ? [ATTN_WEIGHTS[0], ATTN_WEIGHTS[1]] : [null, null],
                    activeOut ? [activeOut[0], activeOut[1]] : [null, null],
                  ]}
                  rowLabels={[
                    isAbsorbed && phase !== 'compress' ? '$\\tilde{q}_{t,0}^C$' : '$q_{t,0}^C$',
                    '内积 $s$',
                    '权重 $\\alpha$',
                    outReady ? '$o_{t,0}$' : '$\\tilde{o}_{t,0}$',
                  ]}
                  colLabels={['分量 0', '分量 1']}
                  decimals={2}
                  tone={outReady ? 'done' : 'active'}
                  compact
                />
              </StageBlock>
            </div>

            <StatStrip
              items={[
                {
                  label: '当前查询向量',
                  value: `[${queryVec[0]}, ${queryVec[1]}]`,
                  tone: phase === 'absorb_k' ? 'active' : 'neutral',
                },
                {
                  label: '历史解压次数',
                  value: isAbsorbed ? '0 次' : `${V_UNABSORBED.length * 2} 次`,
                  tone: isAbsorbed ? 'done' : 'highlight',
                },
                {
                  label: '单头输出偏差',
                  value: Math.abs(O_HEAD_ABSORBED[0] - O_HEAD_UNABSORBED[0]).toExponential(1),
                  tone: 'done',
                },
              ]}
            />
          </div>
        );
      }}
    </StepExplainer>
  );
}
