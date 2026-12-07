import { useMemo, useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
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
  useSvgDefs,
  type AnyTone,
} from '@/explainers/kit';

export type KvCacheMode = 'cache' | 'nocache';
export type KvHeadArch = 'mha' | 'gqa' | 'mqa';

export interface KvCacheStepState {
  stepIndex: number;
  t: number;
  formulaTex: string;
  matrixValues: (number | null)[][];
  matrixMasks: boolean[][];
}

const PROBS_ROWS: (number | null)[][] = [
  [1.0, null, null, null],
  [0.5, 0.5, null, null],
  [0.274, 0.452, 0.274, null],
  [0.311, 0.189, 0.189, 0.311],
];

function makeMasks(visibleRows: number): boolean[][] {
  return [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => r >= visibleRows || c > r));
}

function makeValues(visibleRows: number): (number | null)[][] {
  return [0, 1, 2, 3].map((r) =>
    [0, 1, 2, 3].map((c) => (r < visibleRows && c <= r ? PROBS_ROWS[r][c] : null)),
  );
}

export function buildKvCacheStepSteps(): Step<KvCacheStepState>[] {
  assertMaxHues(['active', 'done', 'error']);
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
        '第 1 步（$t=1$）：生成首个 token，投影出 $Q_1, k_1, v_1 \\in \\mathbb{R}^{1 \\times d}$，将 $k_1, v_1$ 写入槽 1；注意力仅计算第 1 行 $1$ 次点积。',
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
        '第 2 步（$t=2$）：启用 KV Cache 时仅计算 $Q_2, k_2, v_2$ 并追加到第 2 槽，历史槽 1 直接复用；若关闭缓存，则需重算全部 $2$ 组键值。',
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
        '第 4 步（$t=4$）：追加 $k_4, v_4$ 后缓存扩至 $[4, d]$；4 步累计仅算 $4$ 次 KV 投影，复杂度由 $O(T^3)$ 降至 $O(T^2)$。',
    },
  ];
}

const HEAD_CFG: Record<KvHeadArch, { nKv: number; g: number; memPct: number; label: string }> = {
  mha: { nKv: 8, g: 1, memPct: 100, label: 'MHA (8:8)' },
  gqa: { nKv: 2, g: 4, memPct: 25, label: 'GQA-2 (8:2)' },
  mqa: { nKv: 1, g: 8, memPct: 12.5, label: 'MQA (8:1)' },
};

type StepKey = '1' | '2' | '3' | '4' | '5' | '6';

export default function KvCacheStepExplainer({
  title = '图 2：Decode 阶段 KV Cache 增量追加与免重算收益（$t=1\\dots 6$）',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);
  const [stepT, setStepT] = useState<number>(4);
  const [cacheMode, setCacheMode] = useState<KvCacheMode>('cache');
  const [headArch, setHeadArch] = useState<KvHeadArch>('gqa');

  const isNoCache = cacheMode === 'nocache';
  const triCells = (stepT * (stepT + 1)) / 2;
  const savedPct = stepT === 1 ? 0 : (((triCells - stepT) / triCells) * 100).toFixed(1);
  const hCfg = HEAD_CFG[headArch];

  const caption = useMemo(() => {
    const kvMsg = isNoCache
      ? `关闭 KV Cache 时，第 $t=${stepT}$ 步被迫重算全三角 ${triCells} 格并丢弃前 ${stepT - 1} 行，累计投影达 ${triCells} 次（$O(T^3)$ 膨胀）。`
      : `启用 KV Cache 时，第 $t=${stepT}$ 步仅新算 $(k_${stepT}, v_${stepT})$ 追加到槽 ${stepT} 并复用前 ${stepT - 1} 槽，累计投影仅 ${stepT} 次（比无缓存节省 ${savedPct}%）。`;
    const headMsg = `${hCfg.label} 让每组 ${hCfg.g} 个查询头共享 1 组 KV，显存占用压至 MHA 的 ${hCfg.memPct}%（渐近算术强度 $I \\approx ${hCfg.g}$）。`;
    return `${kvMsg}${headMsg}`;
  }, [hCfg, isNoCache, savedPct, stepT, triCells]);

  return (
    <InteractiveFigure
      title={title}
      label="Decode 阶段 t=1..6 KV Cache 增量追加、全三角重算对比与 MHA/GQA/MQA 头共享"
      onReset={() => {
        setStepT(4);
        setCacheMode('cache');
        setHeadArch('gqa');
      }}
      headerExtra={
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
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented<StepKey>
              ariaLabel="选择 Decode 步数 t"
              value={String(stepT) as StepKey}
              onChange={(v) => setStepT(Number(v))}
              options={[
                { id: '1', label: 't=1' },
                { id: '2', label: 't=2' },
                { id: '3', label: 't=3' },
                { id: '4', label: 't=4' },
                { id: '5', label: 't=5' },
                { id: '6', label: 't=6' },
              ]}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <Segmented
              ariaLabel="键值头分组架构"
              value={headArch}
              onChange={setHeadArch}
              options={[
                { id: 'mha', label: 'MHA 8:8' },
                { id: 'gqa', label: 'GQA 8:2' },
                { id: 'mqa', label: 'MQA 8:1' },
              ]}
            />
          </div>
        </div>
      }
      caption={caption}
    >
      <KvCacheSvg stepT={stepT} isNoCache={isNoCache} headArch={headArch} onSelectStep={setStepT} />
    </InteractiveFigure>
  );
}

function KvCacheSvg({
  stepT,
  isNoCache,
  headArch,
  onSelectStep,
}: {
  stepT: number;
  isNoCache: boolean;
  headArch: KvHeadArch;
  onSelectStep: (t: number) => void;
}) {
  const { hatch } = useSvgDefs();
  const triCells = (stepT * (stepT + 1)) / 2;
  const hCfg = HEAD_CFG[headArch];

  return (
    <SvgStage
      width={700}
      height={310}
      ariaLabel="t=1..6 Decode KV Cache 增量计算三角矩阵、HBM 槽位与 MHA/GQA/MQA 头共享对照"
    >
      {/* Left Zone: 6x6 Causal Computation Triangle (no heavy outer box) */}
      <SvgTex
        x={16}
        y={16}
        width={296}
        height={22}
        anchor="start"
        tex={
          isNoCache
            ? `\\sum_{i=1}^{${stepT}} i = ${triCells}\\;\\text{次计算 (无缓存)}`
            : `q_${stepT} K_{1:${stepT}}^\\top\\;(\\text{仅算第 }${stepT}\\text{ 行})`
        }
        tone={isNoCache ? 'error' : 'done'}
        size={12}
      />

      {/* Column headers k_1..k_6 */}
      {[0, 1, 2, 3, 4, 5].map((c) => (
        <SvgTex
          key={`col-${c}`}
          x={48 + c * 44 + 20}
          y={41}
          width={38}
          height={20}
          tex={`k_${c + 1}`}
          muted={c >= stepT}
          size={11.5}
        />
      ))}

      {/* 6x6 grid cells */}
      {[0, 1, 2, 3, 4, 5].map((r) => {
        const ry = 54 + r * 28;
        const rowVisible = r < stepT;
        const isCurrentRow = r === stepT - 1;

        return (
          <g key={`row-${r}`}>
            <InteractiveCell
              label={`跳至第 ${r + 1} 步`}
              active={isCurrentRow}
              onActivate={() => onSelectStep(r + 1)}
            >
              <SvgTex
                x={38}
                y={ry + 11.5}
                width={30}
                height={20}
                anchor="end"
                tex={`q_${r + 1}`}
                tone={isCurrentRow ? (isNoCache ? 'error' : 'done') : undefined}
                muted={!isCurrentRow}
                size={11.5}
              />
              {[0, 1, 2, 3, 4, 5].map((c) => {
                const cx = 48 + c * 44;
                const inTriangle = c <= r;
                const isFuture = !rowVisible || !inTriangle;
                const isNewCol = isCurrentRow && c === stepT - 1;
                const activeCell = !isFuture && (isNoCache || isCurrentRow);

                let fill = 'var(--wisp-bg)';
                let stroke = 'var(--wisp-border)';

                if (!isFuture) {
                  if (isNoCache) {
                    fill = hatch('error');
                    stroke = toneStrokeVar('error');
                  } else if (isNewCol) {
                    fill = toneFillVar('done');
                    stroke = toneStrokeVar('done');
                  } else {
                    fill = toneFillVar('active');
                    stroke = toneStrokeVar('active');
                  }
                }

                return (
                  <rect
                    key={`c-${r}-${c}`}
                    x={cx}
                    y={ry}
                    width={40}
                    height={23}
                    rx={2}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={isCurrentRow && !isFuture ? 1.5 : 0.85}
                    strokeDasharray={isFuture ? '2 2' : undefined}
                    opacity={isFuture ? 0.22 : activeCell ? 1 : 0.36}
                  />
                );
              })}
            </InteractiveCell>
          </g>
        );
      })}

      {/* FlowPath connecting HBM K Cache -> Active row */}
      <FlowPath
        d={`M 358 60 C 334 60, 334 ${54 + (stepT - 1) * 28 + 11.5}, 312 ${54 + (stepT - 1) * 28 + 11.5}`}
        tone={isNoCache ? 'error' : 'active'}
        flow={!isNoCache}
        dashed={isNoCache}
        strokeWidth={1.8}
      />

      {/* Right Top: HBM K/V Cache Slots */}
      <SvgTex
        x={360}
        y={16}
        width={324}
        height={22}
        anchor="start"
        text={
          isNoCache
            ? '无缓存：每步覆盖重算 $K, V \\in \\mathbb{R}^{t\\times d}$'
            : `HBM KV 槽（追加槽 $${stepT}$，复用 $1\\dots ${stepT - 1}$）`
        }
        size={12}
      />

      {(['K', 'V'] as const).map((kind, ki) => {
        const sy = 44 + ki * 34;
        return (
          <g key={kind}>
            <text x={364} y={sy + 17} className="wisp-svg-mono" fill="var(--wisp-fg)">
              {`${kind}:`}
            </text>
            {[0, 1, 2, 3, 4, 5].map((idx) => {
              const sx = 388 + idx * 50;
              const filled = idx < stepT;
              const isNew = idx === stepT - 1;
              const tone: AnyTone = !filled
                ? 'neutral'
                : isNoCache
                  ? 'error'
                  : isNew
                    ? 'done'
                    : 'active';
              return (
                <InteractiveCell
                  key={`${kind}-${idx}`}
                  label={`槽位 ${idx + 1}`}
                  active={isNew}
                  onActivate={() => onSelectStep(idx + 1)}
                >
                  <g opacity={filled ? 1 : 0.35}>
                    <rect
                      x={sx}
                      y={sy}
                      width={45}
                      height={26}
                      rx={3}
                      fill={filled && isNoCache ? hatch('error') : toneFillVar(tone)}
                      stroke={isNew && filled ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                      strokeWidth={isNew && filled ? 1.7 : 1}
                      strokeDasharray={!filled ? '3 2' : undefined}
                    />
                    <SvgTex
                      x={sx + 22.5}
                      y={sy + 13}
                      width={42}
                      height={20}
                      tex={`${kind.toLowerCase()}_${idx + 1}`}
                      tone={filled ? tone : undefined}
                      muted={!filled}
                      size={11.5}
                    />
                  </g>
                </InteractiveCell>
              );
            })}
          </g>
        );
      })}

      {/* Right Bottom: MHA / GQA / MQA Head Sharing */}
      <SvgTex
        x={360}
        y={136}
        width={324}
        height={22}
        anchor="start"
        text={`头分组：${hCfg.label}（$I \\approx ${hCfg.g}\\;\\text{FLOP/B}$）`}
        size={12}
      />

      {Array.from({ length: 8 }, (_, q) => {
        const qx = 360 + q * 41;
        const kvIdx = Math.floor(q / hCfg.g);
        const kvSlotW = 324 / hCfg.nKv;
        const kvCenterX = 360 + kvIdx * kvSlotW + (kvSlotW - 5) / 2;

        return (
          <g key={`qh-${q}`}>
            <rect
              x={qx}
              y={156}
              width={35}
              height={22}
              rx={2}
              fill={toneFillVar('active')}
              stroke={toneStrokeVar('active')}
              strokeWidth={1}
            />
            <SvgTex
              x={qx + 17.5}
              y={167}
              width={32}
              height={18}
              tex={`q_${q}`}
              tone="active"
              size={11}
            />
            <FlowPath
              d={`M ${qx + 17.5} 178 L ${kvCenterX} 200`}
              tone="done"
              arrowEnd={false}
              strokeWidth={1.25}
            />
          </g>
        );
      })}

      {Array.from({ length: hCfg.nKv }, (_, k) => {
        const kvSlotW = 324 / hCfg.nKv;
        const kx = 360 + k * kvSlotW;
        return (
          <g key={`kvh-${k}`}>
            <rect
              x={kx}
              y={200}
              width={kvSlotW - 5}
              height={24}
              rx={3}
              fill={toneFillVar('done')}
              stroke={toneStrokeVar('done')}
              strokeWidth={1.3}
            />
            <SvgTex
              x={kx + (kvSlotW - 5) / 2}
              y={212}
              width={kvSlotW - 8}
              height={20}
              tex={hCfg.nKv === 1 ? '\\text{共享 } KV_0' : `KV_${k}`}
              tone="done"
              size={11.5}
            />
          </g>
        );
      })}

      {/* Bottom Legend + VisualBars */}
      <SvgLegend
        x={16}
        y={246}
        itemGap={122}
        items={[
          { label: '复用历史槽', tone: 'active' },
          { label: '增量追加/省存', tone: 'done' },
          { label: '无缓存全重算', tone: 'error', hatched: true },
        ]}
      />

      <VisualBar
        x={16}
        y={278}
        labelWidth={84}
        maxWidth={144}
        ratio={(isNoCache ? triCells : stepT) / 21}
        label="累计 KV 投影"
        valueText={isNoCache ? `${triCells} 次` : `${stepT} vs ${triCells}`}
        tone={isNoCache ? 'error' : 'done'}
        hatched={isNoCache}
      />
      <VisualBar
        x={360}
        y={278}
        labelWidth={84}
        maxWidth={144}
        ratio={hCfg.memPct / 100}
        label="KV 显存占比"
        valueText={`${hCfg.memPct}%`}
        tone={headArch === 'mha' ? 'active' : 'done'}
      />
    </SvgStage>
  );
}
