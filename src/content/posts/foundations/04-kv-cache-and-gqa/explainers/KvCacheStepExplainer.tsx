import { useMemo, useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
import {
  MatrixGrid,
  Segmented,
  SlotStrip,
  StageBlock,
  StatStrip,
  StepExplainer,
  assertMaxHues,
  type AnyTone,
  type SlotItem,
} from '@/explainers/kit';

export type KvCacheMode = 'cache' | 'nocache';

export interface KvCacheStepState {
  stepIndex: number;
  t: number;
  formulaTex: string;
  matrixValues: (number | null)[][];
  matrixMasks: boolean[][];
}

const ROW_LABELS = ['$t=1$', '$t=2$', '$t=3$', '$t=4$'];
const COL_LABELS = ['$k_1$', '$k_2$', '$k_3$', '$k_4$'];

const PROBS_ROWS: (number | null)[][] = [
  [1.0, null, null, null],
  [0.5, 0.5, null, null],
  [0.274, 0.452, 0.274, null],
  [0.311, 0.189, 0.189, 0.311],
];

function makeSlots(prefix: 'k' | 'v', filledCount: number, recomputeAll: boolean): SlotItem[] {
  const activeIdx = filledCount - 1;
  return [0, 1, 2, 3].map((idx) => {
    const texLbl = `$${prefix}_${idx + 1}$`;
    if (idx >= filledCount) {
      return {
        id: `${prefix}-${idx}`,
        label: texLbl,
        sublabel: '空槽',
        tone: 'neutral',
        dimmed: true,
        dashed: true,
      };
    }
    if (recomputeAll) {
      return {
        id: `${prefix}-${idx}`,
        label: texLbl,
        sublabel: '重算',
        tone: 'k',
        active: true,
      };
    }
    if (idx === activeIdx) {
      return {
        id: `${prefix}-${idx}`,
        label: texLbl,
        sublabel: '追加',
        tone: prefix,
        active: true,
      };
    }
    return {
      id: `${prefix}-${idx}`,
      label: texLbl,
      sublabel: '命中',
      tone: 'visited',
    };
  });
}

function makeMasks(visibleRows: number): boolean[][] {
  return [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => r >= visibleRows || c > r));
}

function makeValues(visibleRows: number): (number | null)[][] {
  return [0, 1, 2, 3].map((r) =>
    [0, 1, 2, 3].map((c) => (r < visibleRows && c <= r ? PROBS_ROWS[r][c] : null)),
  );
}

function rowSet(r: number): ReadonlySet<string> {
  const s = new Set<string>();
  for (let c = 0; c <= r; c++) s.add(`${r},${c}`);
  return s;
}

function lowerTriangleSet(rows: number): ReadonlySet<string> {
  const s = new Set<string>();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c <= r; c++) s.add(`${r},${c}`);
  }
  return s;
}

export function buildKvCacheStepSteps(): Step<KvCacheStepState>[] {
  const tones: AnyTone[] = ['q', 'k', 'v'];
  assertMaxHues(tones);

  return [
    {
      label: 't=1 入槽',
      state: {
        stepIndex: 0,
        t: 1,
        formulaTex: '$t=1:\\; \\text{Write}(k_1,v_1) \\to \\text{Slot }1,\\; 1\\text{ 次点积}$',
        matrixValues: makeValues(1),
        matrixMasks: makeMasks(1),
      },
      caption:
        '第 1 步（$t=1$）：生成首个 token，投影出 $Q_1, k_1, v_1 \\in \\mathbb{R}^{1 \\times d}$，将 $k_1, v_1$ 写入槽 1；注意力仅计算第 1 行 $1$ 次点积。切换上方无 Cache 模式可对照全前缀重算行为。',
    },
    {
      label: 't=2 复用',
      state: {
        stepIndex: 1,
        t: 2,
        formulaTex:
          '$t=2:\\; \\text{Append }(k_2,v_2),\\; \\text{Reuse } K_1,\\; \\text{仅算第 2 行}$',
        matrixValues: makeValues(2),
        matrixMasks: makeMasks(2),
      },
      caption:
        '第 2 步（$t=2$）：启用 KV Cache 时仅计算 $Q_2, k_2, v_2$ 并追加到第 2 槽，历史槽 1 直接复用；若关闭缓存，则必须在第 2 步重算全部 $2$ 组键值并丢弃第 1 行输出。',
    },
    {
      label: 't=3 GEMV',
      state: {
        stepIndex: 2,
        t: 3,
        formulaTex:
          '$t=3:\\; Q_3 K_{1:3}^\\top \\Rightarrow \\text{累计 }3\\text{ vs }6\\;(\\text{省 }50\\%)$',
        matrixValues: makeValues(3),
        matrixMasks: makeMasks(3),
      },
      caption:
        '第 3 步（$t=3$）：前两步历史行已定型，$Q_3 [1,d]$ 只需与 $K_{1:3} [3,d]$ 做单行 GEMV；累计 KV 投影次数降为无缓存的一半（$3$ vs $6$）。',
    },
    {
      label: 't=4 成链',
      state: {
        stepIndex: 3,
        t: 4,
        formulaTex: '$t=4:\\; \\sum KV = 4\\text{ vs }10\\; (O(T^3) \\to O(T^2))$',
        matrixValues: makeValues(4),
        matrixMasks: makeMasks(4),
      },
      caption:
        '第 4 步（$t=4$）：追加 $k_4, v_4$ 后缓存扩至 $[4, d]$；4 步累计仅算 $4$ 次 KV 投影，而无缓存路径仅本步就要重算 $[4,d]$ 全三角 $10$ 格并丢弃前 3 行，复杂度由 $O(T^3)$ 降至 $O(T^2)$。',
    },
  ];
}

export default function KvCacheStepExplainer({
  title = '图 1：Decode 阶段 KV Cache 增量追加与免重算收益（$t=1\\dots 4$）',
}: {
  title?: string;
}) {
  const steps = useMemo(() => buildKvCacheStepSteps(), []);
  const [cacheMode, setCacheMode] = useState<KvCacheMode>('cache');
  const isNoCache = cacheMode === 'nocache';

  return (
    <StepExplainer
      title={title}
      label="Decode 阶段 KV Cache 增量追加交互推导"
      steps={steps}
      controls={
        <Segmented
          ariaLabel="KV Cache 模式切换"
          value={cacheMode}
          onChange={setCacheMode}
          options={[
            { id: 'cache', label: '启用 KV Cache' },
            { id: 'nocache', label: '无 Cache 全重算' },
          ]}
        />
      }
      getFormula={(step) => {
        const t = step.state.t;
        const triCells = (t * (t + 1)) / 2;
        return isNoCache
          ? `$t=${t}:\\; \\text{无 Cache 本步算 } ${t}\\text{ KV},\\; \\text{累计 } ${triCells}\\text{ 次}$`
          : step.state.formulaTex;
      }}
    >
      {(step) => {
        const s = step.state;
        const t = s.t;
        const triCells = (t * (t + 1)) / 2;
        const savedPct = t === 1 ? 0 : ((triCells - t) / triCells) * 100;

        const kSlots = makeSlots('k', t, isNoCache);
        const vSlots = makeSlots('v', t, isNoCache);
        const selectedCells = isNoCache ? lowerTriangleSet(t) : rowSet(t - 1);

        return (
          <>
            <SlotStrip
              columns={3}
              compact
              items={[
                {
                  id: 'io-q',
                  label: isNoCache ? `重算查询 $Q_{1:${t}}$` : `当前查询 $Q_${t}$`,
                  value: isNoCache ? `$[${t}, d]$` : '$[1, d]$',
                  sublabel: isNoCache ? '整段重算' : '单 token GEMV',
                  tone: 'q',
                  active: true,
                },
                {
                  id: 'io-kv',
                  label: isNoCache ? `重算 $K_{1:${t}}, V_{1:${t}}$` : `增量 $k_${t}, v_${t}$`,
                  value: isNoCache ? `${t} 组全算` : `追加槽 ${t}`,
                  sublabel: isNoCache ? '每步丢弃历史重算' : `复用前 ${t - 1} 槽`,
                  tone: 'k',
                  active: true,
                },
                {
                  id: 'io-out',
                  label: isNoCache ? `输出 $O_{1:${t}}$` : `输出 $O_${t}$`,
                  value: isNoCache && t > 1 ? `$[${t}, d]$ 丢${t - 1}留1` : '$[1, d]$',
                  sublabel: `当前步 $t=${t}$`,
                  tone: isNoCache ? 'k' : 'v',
                  active: true,
                },
              ]}
            />

            <div className="wisp-grid-2">
              <StageBlock
                title="片外 HBM 键值槽位追加 ($[t, d]$)"
                badge={isNoCache ? '全量重算覆盖' : `写入槽 ${t}`}
                tone={isNoCache ? 'k' : 'v'}
              >
                <SlotStrip
                  title="$K$ Cache $[t, d]$"
                  items={kSlots}
                  focusLayoutId={isNoCache ? undefined : 'kv-k-slot'}
                  columns={4}
                  compact
                />
                <SlotStrip
                  title="$V$ Cache $[t, d]$"
                  items={vSlots}
                  focusLayoutId={isNoCache ? undefined : 'kv-v-slot'}
                  columns={4}
                  compact
                />
              </StageBlock>

              <StageBlock
                title={
                  isNoCache
                    ? `无 Cache 全三角重算 (${triCells} 格)`
                    : t === 1
                      ? '注意力权重矩阵 (单行增量)'
                      : `注意力权重矩阵 (复用 $k_{1:${t - 1}}$)`
                }
                badge={isNoCache ? `重算 ${triCells} 格` : `仅算第 ${t} 行`}
                tone={isNoCache ? 'k' : 'q'}
              >
                <MatrixGrid
                  values={s.matrixValues}
                  tone={isNoCache ? 'k' : 'q'}
                  selectedTone={isNoCache ? 'k' : 'q'}
                  masks={s.matrixMasks}
                  maskText="--"
                  selected={selectedCells}
                  rowLabels={ROW_LABELS}
                  colLabels={COL_LABELS}
                  decimals={2}
                  min={0}
                  max={1}
                  compact
                />
              </StageBlock>
            </div>

            <StageBlock
              title={'GQA 头分组共享映射（$n_q=8,\\; n_{kv}=2,\\; g=4$）'}
              badge="共享 KV 减至 25%"
              tone="q"
            >
              <SlotStrip
                columns={2}
                compact
                items={[
                  {
                    id: 'gqa-g0',
                    label: 'KV 组 0 ($K^{(0)}, V^{(0)}$)',
                    value: `${t} 槽共享`,
                    sublabel: '服务查询头 $Q_0, Q_1, Q_2, Q_3$',
                    tone: isNoCache ? 'k' : 'v',
                    active: true,
                  },
                  {
                    id: 'gqa-g1',
                    label: 'KV 组 1 ($K^{(1)}, V^{(1)}$)',
                    value: `${t} 槽共享`,
                    sublabel: '服务查询头 $Q_4, Q_5, Q_6, Q_7$',
                    tone: isNoCache ? 'k' : 'v',
                    active: true,
                  },
                ]}
              />
            </StageBlock>

            <StatStrip
              items={[
                {
                  label: '当前上下文',
                  value: t,
                  prefix: 't = ',
                  suffix: ' / 4',
                  decimals: 0,
                  tone: 'q',
                },
                {
                  label: '本步核心计算',
                  value: isNoCache ? triCells : t,
                  suffix: isNoCache ? ' 格全三角' : ' 次点积 (1 KV)',
                  decimals: 0,
                  tone: 'k',
                },
                {
                  label: '累计 KV 投影',
                  value: isNoCache ? triCells : t,
                  suffix: isNoCache ? ' 次 (无缓存)' : ` 次 (vs ${triCells})`,
                  decimals: 0,
                  tone: isNoCache ? 'k' : 'v',
                },
                {
                  label: '免重算节省',
                  value: isNoCache ? 0 : savedPct,
                  suffix: '%',
                  decimals: 1,
                  tone: isNoCache ? 'neutral' : 'v',
                },
              ]}
            />
          </>
        );
      }}
    </StepExplainer>
  );
}
