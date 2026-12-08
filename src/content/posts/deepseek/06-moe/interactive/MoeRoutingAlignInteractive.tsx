import { useRef, useState } from 'react';
import { RichText, type Step } from '@/interactive/kit';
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
  usePhaseSequence,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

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

const BASE_SCORES = [0.84, 0.72, 0.41, 0.56, 0.49, 0.36];

export function buildMoeRoutingAlignSteps(): Step<MoeRoutingAlignState>[] {
  assertMaxHues(['active', 'done', 'error']);

  return [
    {
      label: '分组热点拥堵',
      state: {
        stepIndex: 0,
        phaseLabel: '分组门控热点拥堵',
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
        phaseLabel: '偏置选路与无偏加权分离',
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
        '无辅助损失路由仅在 Top-2 选路阶段叠加偏置 $s_{i,t}+b_i$（对 $E_0$ 降权、抬升 $E_3$），但门控权重 $g_{i,t}$ 仍只用原始分数 $s_{i,t}$ 归一化。',
    },
    {
      label: '符号反馈均衡',
      state: {
        stepIndex: 2,
        phaseLabel: '免梯度符号规则均衡负载',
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
        phaseLabel: '按专家编号重排并对齐分块',
        formulaTex:
          '$M_{\\text{pad}} = 6 \\times 4 = 24\\text{ 槽} \\quad (8\\text{ 有效} + 16\\text{ PAD, numel 哨兵})$',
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
        '按专家编号聚拢 8 条有效路由，并用越界哨兵 numel（PAD）补齐到分块大小 4；4 个 token 与 6 个专家共形成 6 块 24 槽。',
    },
  ];
}

type MoeBalanceMode = 'unbiased' | 'biased';

const MODE_OPTIONS = [
  { id: 'unbiased' as const, label: '无偏置（热门拥堵）' },
  { id: 'biased' as const, label: '动态偏置（均衡）' },
] as const;

const TOKENS_PER_EDGE = 48;
const TILE_SIZE = 128;

const ROUTES_BY_MODE: Record<MoeBalanceMode, readonly (readonly [number, number])[]> = {
  unbiased: [
    [0, 1],
    [0, 1],
    [0, 2],
    [0, 2],
    [0, 1],
    [0, 3],
    [1, 2],
    [4, 5],
  ],
  biased: [
    [0, 3],
    [1, 4],
    [2, 5],
    [0, 6],
    [1, 7],
    [2, 6],
    [3, 7],
    [4, 5],
  ],
};

const BIAS_BY_MODE: Record<MoeBalanceMode, readonly number[]> = {
  unbiased: [0, 0, 0, 0, 0, 0, 0, 0],
  biased: [-0.18, -0.11, -0.06, +0.08, +0.09, +0.1, +0.16, +0.16],
};

export default function MoeRoutingAlignInteractive({
  title = '图 4：DeepSeekMoE 无辅助损失偏置路由与块对齐交互推演',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<MoeBalanceMode>('unbiased');
  const [manualExp, setManualExp] = useState<number | null>(null);
  const [hoveredExp, setHoveredExp] = useState<number | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const isPinned = hoveredExp !== null || manualExp !== null;

  const seq = usePhaseSequence({
    beats: 8,
    beatMs: 750,
    holdMs: 2200,
    resetKey: mode,
    autoPlay: true,
    paused: isPinned,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          setMode((prev) => (prev === 'unbiased' ? 'biased' : 'unbiased'));
          setManualExp(null);
          setHoveredExp(null);
        }
      : undefined,
  });

  const activeExp = hoveredExp ?? manualExp ?? seq.beat;
  const routes = ROUTES_BY_MODE[mode];
  const biases = BIAS_BY_MODE[mode];

  const expertCounts = Array.from({ length: 8 }, (_, e) => {
    let cnt = 0;
    for (const [a, b] of routes) {
      if (a === e || b === e) cnt += 1;
    }
    return cnt;
  });

  const expertTokens = expertCounts.map((c) => c * TOKENS_PER_EDGE);
  const expertBlocks = expertTokens.map((t) => (t === 0 ? 0 : Math.ceil(t / TILE_SIZE)));
  const totalValid = expertTokens.reduce((a, b) => a + b, 0);
  const totalBlocks = expertBlocks.reduce((a, b) => a + b, 0);
  const totalSlots = totalBlocks * TILE_SIZE;
  const totalPad = totalSlots - totalValid;
  const effPct = ((totalValid / totalSlots) * 100).toFixed(1);

  const selToks = expertTokens[activeExp];
  const selBlocks = expertBlocks[activeExp];
  const selPad = selBlocks * TILE_SIZE - selToks;
  const selBias = `${biases[activeExp] >= 0 ? '+' : ''}${biases[activeExp].toFixed(2)}`;

  const caption =
    mode === 'unbiased'
      ? `无偏置热点拥堵：热门专家 $E_0$ 吞下 ${expertTokens[0]} token（跨 ${expertBlocks[0]} 块），$E_6, E_7$ 零命中；当前聚焦 $E_${activeExp}$（偏置 $b_${activeExp}=${selBias}$，命中 ${selToks} token → ${selBlocks} 块、${selPad} PAD），全批有效计算仅 ${effPct}%（浪费 ${totalPad} PAD 槽）。`
      : `动态偏置均衡：符号更新 $b_i \\leftarrow b_i + \\gamma\\operatorname{sign}(\\bar{c}-c_i)$ 将 8 专家拉平为每专家 96 token（各占 1 块 128-token 瓦片）；当前聚焦 $E_${activeExp}$（偏置 $b_${activeExp}=${selBias}$，${selToks}+${selPad} PAD），全批有效计算升至 ${effPct}%。`;

  return (
    <InteractiveFigure
      title={title}
      label="DeepSeekMoE Token 到 8 专家扇出路由与 Grouped GEMM 128-token 瓦片对齐"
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
        label: tourPlaying ? '停止跨模式连播' : '跨模式全程连播',
      }}
      headerExtra={
        <Segmented
          options={MODE_OPTIONS}
          value={mode}
          onChange={(nextMode) => {
            setTourPlaying(false);
            setHoveredExp(null);
            setManualExp(null);
            if (nextMode === mode) {
              seq.restart();
            } else {
              setMode(nextMode);
            }
          }}
          ariaLabel="切换无偏置拥堵与动态偏置均衡"
        />
      }
      controls={
        <>
          <div className="wisp-play-bar">
            <span className="wisp-stage-hint">
              <RichText text="选路规则：$\mathrm{Top\text{-}2}(s_{i,t} + b_i)$，门控权重仅用 $s_{i,t}$" />
            </span>
          </div>
          <div className="wisp-play-bar">
            <span className="wisp-play-status">悬停或点击专家 E₀..E₇ 高亮扇出流</span>
          </div>
        </>
      }
      onReset={() => {
        setTourPlaying(false);
        setMode('unbiased');
        setManualExp(null);
        setHoveredExp(null);
        seq.restart();
      }}
      caption={caption}
    >
      <MoeSvgStage
        mode={mode}
        beat={3}
        routes={routes}
        biases={biases}
        expertTokens={expertTokens}
        expertBlocks={expertBlocks}
        activeExp={activeExp}
        onSelectExp={(e) => {
          setTourPlaying(false);
          setManualExp((prev) => (prev === e ? null : e));
        }}
        onHoverExp={setHoveredExp}
        totalValid={totalValid}
        totalSlots={totalSlots}
        totalBlocks={totalBlocks}
      />
    </InteractiveFigure>
  );
}

function MoeSvgStage({
  mode,
  beat,
  routes,
  biases,
  expertTokens,
  expertBlocks,
  activeExp,
  onSelectExp,
  onHoverExp,
  totalValid,
  totalSlots,
  totalBlocks,
}: {
  mode: MoeBalanceMode;
  beat: number;
  routes: readonly (readonly [number, number])[];
  biases: readonly number[];
  expertTokens: readonly number[];
  expertBlocks: readonly number[];
  activeExp: number;
  onSelectExp: (e: number) => void;
  onHoverExp: (e: number | null) => void;
  totalValid: number;
  totalSlots: number;
  totalBlocks: number;
}) {
  const { hatch } = useSvgDefs();
  const rowY = (i: number) => 36 + i * 28;
  const tileScaleW = 82;
  const tileOriginX = 368;

  const isBalanced = mode === 'biased';
  const effRatio = totalValid / totalSlots;
  const maxWaves = Math.max(...expertBlocks);

  return (
    <SvgStage
      width={700}
      height={310}
      ariaLabel="Token 到 8 专家扇出路由与 Grouped GEMM 128-token 瓦片对齐舞台"
    >
      {/* Top Titles & Legend (no outer gray boxes) */}
      <text x={16} y={20} className="wisp-svg-title">
        Token → 8 专家 Top-2 扇出
      </text>
      <text x={352} y={20} className="wisp-svg-title">
        128-token 瓦片对齐
      </text>
      <SvgLegend
        x={494}
        y={10}
        itemGap={66}
        items={[
          { label: '有效', tone: 'done' },
          { label: '过载', tone: 'active' },
          { label: 'PAD', tone: 'error', hatched: true },
        ]}
      />

      {/* Token Batch Nodes T0..T7 */}
      {routes.map((targets, tIdx) => {
        const y = rowY(tIdx);
        const hitsActive = targets[0] === activeExp || targets[1] === activeExp;
        return (
          <g key={`tok-grp-${tIdx}`}>
            {hitsActive && (
              <rect
                x={13.5}
                y={y - 2.5}
                width={61}
                height={27}
                rx={4}
                fill="none"
                stroke={toneStrokeVar('active')}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={16}
              y={y}
              width={56}
              height={22}
              rx={3}
              fill={hitsActive ? toneFillVar('active') : 'var(--wisp-bg)'}
              stroke={hitsActive ? toneStrokeVar('active') : 'var(--wisp-border)'}
              strokeWidth={hitsActive ? 1.5 : 1}
            />
            <SvgTex
              x={44}
              y={y + 11}
              width={52}
              height={18}
              tex={`T_{${tIdx}}`}
              tone={hitsActive ? 'active' : undefined}
              size={11.5}
            />
          </g>
        );
      })}

      {/* Fan-out Bezier FlowPaths T -> E */}
      {routes.map((targets, tIdx) =>
        targets.map((eIdx) => {
          const isFocus = eIdx === activeExp;
          const y1 = rowY(tIdx) + 11;
          const y2 = rowY(eIdx) + 11;
          const overloaded = !isBalanced && expertTokens[eIdx] > TILE_SIZE;
          const pathTone: AnyTone = isFocus
            ? overloaded
              ? 'error'
              : 'done'
            : overloaded
              ? 'error'
              : 'active';

          return (
            <FlowPath
              key={`route-${tIdx}-${eIdx}`}
              d={`M 72 ${y1} C 122 ${y1}, 126 ${y2}, 172 ${y2}`}
              tone={pathTone}
              flow={isFocus && beat >= 1}
              active={isFocus && beat >= 1}
              dimmed={!isFocus || beat === 0}
              arrowEnd={isFocus && beat >= 1}
              strokeWidth={isFocus && beat >= 1 ? 2 : 1.05}
            />
          );
        }),
      )}

      {/* 8 Expert Nodes E0..E7 with SvgTex bias b_i */}
      {expertTokens.map((toks, eIdx) => {
        const y = rowY(eIdx);
        const isSel = eIdx === activeExp;
        const overloaded = !isBalanced && toks > TILE_SIZE;
        const idle = toks === 0;
        const tone: AnyTone = idle ? 'neutral' : overloaded ? 'error' : 'done';
        const b = biases[eIdx];
        const bLabel = `${b >= 0 ? '+' : ''}${b.toFixed(2)}`;
        const expActive = beat >= 2;

        return (
          <InteractiveCell
            key={`exp-node-${eIdx}`}
            label={`专家 E${eIdx}，命中 ${toks} token，偏置 ${bLabel}`}
            active={isSel}
            onActivate={() => onSelectExp(eIdx)}
            onHover={(h) => onHoverExp(h ? eIdx : null)}
          >
            {isSel && (
              <rect
                x={171.5}
                y={y - 2.5}
                width={147}
                height={27}
                rx={4}
                fill="none"
                stroke={toneStrokeVar(tone)}
                strokeWidth={1.9}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={174}
              y={y}
              width={142}
              height={22}
              rx={3}
              fill={idle ? 'var(--wisp-bg)' : toneFillVar(tone)}
              stroke={isSel && expActive ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
              strokeWidth={isSel && expActive ? 2.1 : 1.1}
              strokeDasharray={idle ? '3 2' : undefined}
              opacity={idle ? 0.62 : expActive ? 1 : 0.48}
            />
            <SvgTex
              x={180}
              y={y + 11}
              width={68}
              height={18}
              anchor="start"
              tex={`E_{${eIdx}}:${toks}`}
              tone={idle ? undefined : tone}
              muted={idle}
              size={11.5}
            />
            <SvgTex
              x={310}
              y={y + 11}
              width={64}
              height={18}
              anchor="end"
              tex={b === 0 ? `b_{${eIdx}}=0` : `b_{${eIdx}}=${bLabel}`}
              muted={b === 0}
              size={11}
            />
          </InteractiveCell>
        );
      })}

      {/* Vertical 128-token tile guides */}
      {[1, 2, 3].map((blk) => {
        const gx = tileOriginX + blk * tileScaleW;
        return (
          <g key={`tile-guide-${blk}`}>
            <line
              x1={gx}
              y1={34}
              x2={gx}
              y2={258}
              stroke="var(--wisp-border)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <text x={gx - tileScaleW / 2} y={268} textAnchor="middle" className="wisp-svg-note">
              {`Tile ${blk} (128)`}
            </text>
          </g>
        );
      })}

      {/* Right Half: 128-token Aligned Physical Tiles */}
      {expertTokens.map((toks, eIdx) => {
        const y = rowY(eIdx);
        const blocks = expertBlocks[eIdx];
        const isSel = eIdx === activeExp;
        const pad = blocks * TILE_SIZE - toks;
        const validW = (toks / TILE_SIZE) * tileScaleW;
        const totalTileW = blocks * tileScaleW;
        const padW = totalTileW - validW;
        const overloaded = !isBalanced && blocks >= 2;
        const validTone: AnyTone = overloaded ? 'active' : 'done';

        return (
          <InteractiveCell
            key={`tile-row-${eIdx}`}
            label={`E${eIdx} 分块对齐：${toks} 有效 + ${pad} PAD`}
            active={isSel}
            onActivate={() => onSelectExp(eIdx)}
            onHover={(h) => onHoverExp(h ? eIdx : null)}
          >
            <SvgTex
              x={362}
              y={y + 11}
              width={24}
              height={18}
              anchor="end"
              tex={`E_{${eIdx}}`}
              tone={isSel ? 'active' : undefined}
              muted={!isSel}
              size={11.5}
            />

            {isSel && (
              <rect
                x={tileOriginX - 2.5}
                y={y - 1.5}
                width={(blocks === 0 ? tileScaleW : totalTileW) + 5}
                height={25}
                rx={4}
                fill="none"
                stroke={blocks === 0 ? 'var(--wisp-accent)' : toneStrokeVar(validTone)}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}

            {blocks === 0 ? (
              <rect
                x={tileOriginX}
                y={y + 1}
                width={tileScaleW}
                height={20}
                rx={3}
                fill="var(--wisp-bg)"
                stroke={isSel ? 'var(--wisp-accent)' : 'var(--wisp-border)'}
                strokeWidth={isSel ? 1.8 : 1}
                strokeDasharray="3 2"
                opacity={isSel ? 0.9 : 0.5}
              />
            ) : (
              <g className="wisp-svg-fade" opacity={beat >= 3 ? 1 : 0.35}>
                <rect
                  x={tileOriginX}
                  y={y + 1}
                  width={Math.max(4, validW)}
                  height={20}
                  rx={2}
                  className="wisp-svg-glide"
                  fill={toneFillVar(validTone)}
                  stroke={isSel && beat >= 3 ? 'var(--wisp-accent)' : toneStrokeVar(validTone)}
                  strokeWidth={isSel && beat >= 3 ? 1.8 : 1.1}
                />
                {padW > 0 && (
                  <rect
                    x={tileOriginX + validW}
                    y={y + 1}
                    width={padW}
                    height={20}
                    rx={2}
                    className="wisp-svg-glide"
                    fill={hatch('error')}
                    stroke={toneStrokeVar('error')}
                    strokeWidth={1.1}
                    strokeDasharray="2 2"
                  />
                )}
                {Array.from({ length: blocks }, (_, bIdx) => (
                  <rect
                    key={`bframe-${eIdx}-${bIdx}`}
                    x={tileOriginX + bIdx * tileScaleW}
                    y={y + 1}
                    width={tileScaleW}
                    height={20}
                    rx={2}
                    className="wisp-svg-glide"
                    fill="none"
                    stroke={isSel && beat >= 3 ? 'var(--wisp-accent)' : 'var(--wisp-fg)'}
                    strokeOpacity={isSel && beat >= 3 ? 0.9 : 0.25}
                    strokeWidth={isSel && beat >= 3 ? 1.5 : 1}
                  />
                ))}
              </g>
            )}

            <SvgTex
              x={blocks === 0 ? tileOriginX + tileScaleW + 6 : tileOriginX + totalTileW + 6}
              y={y + 11}
              width={66}
              height={18}
              anchor="start"
              tex={blocks === 0 ? '\\text{空闲}' : `${toks}+${pad}\\text{P}`}
              tone={blocks === 0 ? undefined : pad > 64 ? 'error' : undefined}
              muted={blocks === 0}
              size={11}
            />
          </InteractiveCell>
        );
      })}

      {/* Bottom Single VisualBar */}
      <g className="wisp-svg-fade" opacity={beat >= 3 ? 1 : 0.4}>
        <VisualBar
          x={16}
          y={284}
          labelWidth={94}
          maxWidth={340}
          ratio={effRatio}
          label="有效计算占比"
          valueText={`${totalValid}/${totalSlots} (${(effRatio * 100).toFixed(1)}%)`}
          tone={isBalanced ? 'done' : 'error'}
          hatched={!isBalanced}
        />
        <SvgTex
          x={684}
          y={291}
          width={130}
          height={20}
          anchor="end"
          tex={`\\text{共 }${totalBlocks}\\text{ 块}\\;(\\le ${maxWaves}\\text{ 波})`}
          muted
          size={11.5}
        />
      </g>
    </SvgStage>
  );
}
