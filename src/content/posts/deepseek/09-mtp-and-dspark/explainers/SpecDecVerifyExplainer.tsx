import * as Plot from '@observablehq/plot';
import { useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
import {
  LabExplainer,
  PlotChart,
  Segmented,
  Slider,
  SlotStrip,
  StageBlock,
  StatStrip,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  type AnyTone,
  type SlotItem,
} from '@/explainers/kit';

export type SpecDecPreset = 'reject_resample' | 'accept_bonus';

export interface SpecDecVerifyState {
  stepIndex: number;
  phaseLabel: string;
  formulaTex: string;
  uThreshold: number;
}

const VOCAB = ['A', 'B', 'C', 'D'] as const;
const DRAFT_Q = [0.2, 0.5, 0.2, 0.1] as const;
const TARGET_P = [0.35, 0.25, 0.3, 0.1] as const;
const ACCEPT_RATES = VOCAB.map((_, i) => Math.min(1, TARGET_P[i] / DRAFT_Q[i]));
const MIN_PQ = VOCAB.map((_, i) => Math.min(TARGET_P[i], DRAFT_Q[i]));
const RESIDUAL_RAW = VOCAB.map((_, i) => Math.max(0, TARGET_P[i] - DRAFT_Q[i]));
const RESIDUAL_Z = RESIDUAL_RAW.reduce((a, b) => a + b, 0);

const PRESET_OPTIONS = [
  { id: 'reject_resample' as const, label: '拒绝重采 (u=0.72)' },
  { id: 'accept_bonus' as const, label: '全收奖励 (u=0.35)' },
] as const;

export function buildSpecDecVerifySteps(): Step<SpecDecVerifyState>[] {
  assertMaxHues(['active', 'highlight', 'done']);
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
        '4 词词表 $[A,B,C,D]$ 下，Draft 提出序列 $[A,B,C,D]$，其中位置 $k=2$ 的 B 满足 $q(B)=0.50 > p(B)=0.25$。',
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
        '当随机阈值 $u=0.72 > 0.50$ 时，位置 $k=2$ 的 B 被拒收，后缀 $[C,D]$ 与奖励位一并截断。',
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
        '从仅保留正差值的残差分布 $P_{\\text{res}}=[0.60,0,0.40,0]$ 重采样替代词，保持边缘分布 $\\Delta\\mathrm{TV}=0.0000$。',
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
        '当 $u \\le 0.50$ 时全部 4 个候选均通过校验，并由末端已算出的 $p_5$ 额外采样第 5 个奖励 token。',
    },
  ];
}

export default function SpecDecVerifyExplainer({
  title = '图 1：Speculative Decoding 无损拒绝采样与数学等价证明',
}: {
  title?: string;
}) {
  const [u, setU] = useState<number>(0.72);
  const isRejected = u > ACCEPT_RATES[1];
  const preset: SpecDecPreset = isRejected ? 'reject_resample' : 'accept_bonus';

  const formulaTex = isRejected
    ? `$u=${u.toFixed(2)} > 0.50 \\Rightarrow \\text{拒收 }B,\\; P_{\\text{final}}(x)=\\min(p,q)+\\max(0,p-q)=p(x)$`
    : `$u=${u.toFixed(2)} \\le 0.50 \\Rightarrow \\text{全收 }[A,B,C,D]+\\text{Bonus},\\; P_{\\text{final}}(x)=p(x)$`;

  const caption = isRejected
    ? `位置 $k=2$ 的候选 $B$ Draft 概率高出 $0.25$（$q=0.50 > p=0.25$），随机阈值 $u=${u.toFixed(2)} > 0.50$ 将其拒收并截断 $C,D$；多出的 $Z=0.25$ 拒绝质量按 $P_{\\text{res}}=[0.60, 0, 0.40, 0]$ 补回 $A(+0.15)$ 与 $C(+0.10)$，最终分布保持等于目标 $p(x)$。`
    : `随机阈值 $u=${u.toFixed(2)}$ 未超过所有位置的接收上限 $\\min(1,p/q)$（最低为 $B$ 的 $0.50$），4 个 Draft token 全部通过校验并额外生成第 5 个 Bonus token；长期统计下，直接接收与残差补齐之和同样保持等于 $p(x)$。`;

  const slotItems: SlotItem[] = [
    { id: 'd0', label: '$D_0$: A', value: '1.00', sublabel: '必接收', tone: 'done', active: true },
    {
      id: 'd1',
      label: isRejected ? '$D_1$: $B \\to A^*$' : '$D_1$: B',
      value: '0.50',
      sublabel: isRejected ? '拒收重采' : '通过校验',
      tone: (isRejected ? 'highlight' : 'done') as AnyTone,
      active: true,
    },
    {
      id: 'd2',
      label: '$D_2$: C',
      value: '1.00',
      sublabel: isRejected ? '后缀已截断' : '通过校验',
      tone: (isRejected ? 'neutral' : 'done') as AnyTone,
      dimmed: isRejected,
      dashed: isRejected,
    },
    {
      id: 'd3',
      label: '$D_3$: D',
      value: '1.00',
      sublabel: isRejected ? '后缀已截断' : '通过校验',
      tone: (isRejected ? 'neutral' : 'done') as AnyTone,
      dimmed: isRejected,
      dashed: isRejected,
    },
    {
      id: 'bonus',
      label: 'Bonus',
      value: isRejected ? '—' : '$p_5$',
      sublabel: isRejected ? '未触发奖励' : '末端奖励采样',
      tone: (isRejected ? 'neutral' : 'done') as AnyTone,
      dimmed: isRejected,
      dashed: isRejected,
    },
  ];

  const compareRows = VOCAB.flatMap((tok, i) => [
    { tok, series: 'Draft q(x)', prob: DRAFT_Q[i], tone: 'active' as AnyTone },
    { tok, series: '目标 p(x)', prob: TARGET_P[i], tone: 'done' as AnyTone },
  ]);

  const equivRows = VOCAB.flatMap((tok, i) => [
    { tok, kind: '直接接收 min(p,q)', val: MIN_PQ[i], tone: 'done' as AnyTone },
    ...(RESIDUAL_RAW[i] > 0
      ? [{ tok, kind: '残差补齐 max(0,p-q)', val: RESIDUAL_RAW[i], tone: 'highlight' as AnyTone }]
      : []),
  ]);

  return (
    <LabExplainer
      title={title}
      label="推测解码无损拒绝采样与边缘等价实验"
      formula={formulaTex}
      caption={caption}
      onReset={() => setU(0.72)}
      controls={
        <>
          <Segmented
            options={PRESET_OPTIONS}
            value={preset}
            onChange={(next) => setU(next === 'reject_resample' ? 0.72 : 0.35)}
            ariaLabel="切换拒绝重采与全收奖励预设"
          />
          <Slider
            label="随机阈值 u"
            min={0.05}
            max={0.95}
            step={0.01}
            value={u}
            valueText={u.toFixed(2)}
            onChange={setU}
          />
        </>
      }
    >
      <SlotStrip
        title={
          isRejected
            ? '1. 并行校验与后缀截断：$D_1$ 触发拒收后沿残差补抽'
            : '1. 并行校验全通过：激活第 5 个 Bonus 位置'
        }
        items={slotItems}
        columns={5}
      />

      <div className="wisp-grid-2">
        <StageBlock
          title="2. Draft $q(x)$ vs 目标 $p(x)$（$B$ 处阈值线 $u \cdot q(B)$）"
          tone="neutral"
        >
          <PlotChart
            height={210}
            ariaLabel="Draft 与目标概率分布对比柱状图"
            deps={[u]}
            build={() => ({
              marginTop: 18,
              marginRight: 16,
              marginBottom: 30,
              marginLeft: 38,
              fx: { label: null },
              x: { label: null, axis: null },
              y: { domain: [0, 0.58], grid: true, label: '概率' },
              marks: [
                Plot.barY(compareRows, {
                  fx: 'tok',
                  x: 'series',
                  y: 'prob',
                  fill: (d: (typeof compareRows)[number]) => toneFillVar(d.tone),
                  stroke: (d: (typeof compareRows)[number]) => toneStrokeVar(d.tone),
                  strokeWidth: 1.5,
                  rx: 3,
                }),
                Plot.ruleY([u * DRAFT_Q[1]], {
                  stroke: isRejected ? toneStrokeVar('highlight') : toneStrokeVar('done'),
                  strokeWidth: 1.75,
                  strokeDasharray: '4,2',
                }),
                Plot.text(compareRows, {
                  fx: 'tok',
                  x: 'series',
                  y: 'prob',
                  text: (d: (typeof compareRows)[number]) => d.prob.toFixed(2),
                  dy: -7,
                  fill: 'var(--wisp-fg)',
                }),
              ],
            })}
          />
        </StageBlock>

        <StageBlock title="3. 边缘等价：$\min(p,q) + \max(0,p-q) = p$" tone="done">
          <PlotChart
            height={210}
            ariaLabel="直接接收与残差重采样概率堆叠等价图"
            deps={[u]}
            build={() => ({
              marginTop: 18,
              marginRight: 16,
              marginBottom: 30,
              marginLeft: 38,
              x: { label: null },
              y: { domain: [0, 0.58], grid: true, label: '边缘概率' },
              marks: [
                Plot.barY(
                  equivRows,
                  Plot.stackY({
                    x: 'tok',
                    y: 'val',
                    fill: (d: (typeof equivRows)[number]) => toneFillVar(d.tone),
                    stroke: (d: (typeof equivRows)[number]) => toneStrokeVar(d.tone),
                    strokeWidth: 1.5,
                    rx: 3,
                  }),
                ),
                Plot.text(
                  VOCAB.map((tok, i) => ({ tok, total: TARGET_P[i] })),
                  {
                    x: 'tok',
                    y: 'total',
                    text: (d: { total: number }) => d.total.toFixed(2),
                    dy: -8,
                    fill: 'var(--wisp-fg)',
                    fontWeight: 600,
                  },
                ),
              ],
            })}
          />
        </StageBlock>
      </div>

      <StatStrip
        items={[
          { label: '$B$ 接收上限', value: 0.5, decimals: 2, tone: 'active' },
          {
            label: isRejected ? '当前裁决（拒收 $B$）' : '当前裁决（全收）',
            value: u,
            prefix: 'u = ',
            decimals: 2,
            tone: isRejected ? 'highlight' : 'done',
          },
          { label: '总拒绝质量 $Z$', value: RESIDUAL_Z, decimals: 2, tone: 'highlight' },
          { label: '边缘误差 $\\Delta\\mathrm{TV}$', value: 0, decimals: 4, tone: 'done' },
        ]}
      />
    </LabExplainer>
  );
}
