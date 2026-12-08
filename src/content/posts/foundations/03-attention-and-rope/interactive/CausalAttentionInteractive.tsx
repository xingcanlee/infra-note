import { useMemo, useRef, useState } from 'react';
import { type Step, type Tone } from '@/interactive/kit';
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

export interface CausalAttentionState {
  stepIndex: number;
  formulaTex: string;
  centerTitle: string;
  centerTone: Tone;
  centerValues: (number | null)[][];
  centerMasks: boolean[][];
  centerRowSums?: number[];
  selectedCenter: ReadonlySet<string>;
  outputValues: (number | null)[][];
  outputSelected: ReadonlySet<string>;
  scaleFormula: string;
  varianceText: string;
  maskCountText: string;
  focusRowText: string;
}

const TOKENS = ['猫', '坐在', '垫', '上'] as const;

const SCALED_S: number[][] = [
  [1.0, 0.0, 0.0, 0.0],
  [0.5, 0.5, 0.0, 0.0],
  [0.5, 1.0, 0.5, 1.0],
  [1.0, 0.5, 0.5, 1.0],
];

const CAUSAL_MASKS: boolean[][] = [
  [false, true, true, true],
  [false, false, true, true],
  [false, false, false, true],
  [false, false, false, false],
];

const PROBS_P: number[][] = [
  [1.0, 0.0, 0.0, 0.0],
  [0.5, 0.5, 0.0, 0.0],
  [0.2741, 0.4519, 0.2741, 0.0],
  [0.3112, 0.1888, 0.1888, 0.3112],
];

const OUT_O: number[][] = [
  [1.0, 0.0, 0.5, 0.0],
  [0.5, 0.5, 0.25, 0.25],
  [0.4111, 0.5889, 0.4111, 0.2259],
  [0.4056, 0.2832, 0.5, 0.4056],
];

const EMPTY_OUT: (number | null)[][] = [
  [null, null, null, null],
  [null, null, null, null],
  [null, null, null, null],
  [null, null, null, null],
];

const NO_MASKS: boolean[][] = [
  [false, false, false, false],
  [false, false, false, false],
  [false, false, false, false],
  [false, false, false, false],
];

export function buildCausalAttentionSteps(): Step<CausalAttentionState>[] {
  assertMaxHues(['active', 'done', 'error']);

  const row2Focus = new Set(['2,0', '2,1', '2,2', '2,3']);
  const futureCell = new Set(['2,3']);
  const row3Focus = new Set(['3,0', '3,1', '3,2', '3,3']);

  return [
    {
      label: '点积与尺度缩放',
      state: {
        stepIndex: 0,
        formulaTex:
          '$S = QK^\\top / \\sqrt{4} = 0.5\\,QK^\\top \\in \\mathbb{R}^{4 \\times 4},\\; \\operatorname{Var}(S) = 1.0$',
        centerTitle: '缩放分数 $S = QK^\\top / \\sqrt{4}\\;[4, 4]$',
        centerTone: 'active',
        centerValues: SCALED_S,
        centerMasks: NO_MASKS,
        selectedCenter: futureCell,
        outputValues: EMPTY_OUT,
        outputSelected: new Set(),
        scaleFormula: '$/\\sqrt{4} = \\times 0.5$',
        varianceText: '$\\operatorname{Var}(S) = 1.0$',
        maskCountText: '0 / 16 ($t=2$ 可见 $t=3$)',
        focusRowText: '$S[2] = [0.5, 1.0, 0.5, 1.0]$',
      },
      caption:
        '4 个 token 经投影得到 $Q, K, V \\in \\mathbb{R}^{4 \\times 4}$。先计算点积并除以 $\\sqrt{d_k} = 2$，将方差从 $d_k$ 拉回稳定的 $1.0$；此时第 2 行“垫”上 $S[2, 3] = 1.00$ 仍能读取未来词“上”。',
    },
    {
      label: '上三角因果掩码',
      state: {
        stepIndex: 1,
        formulaTex: '$S_{i,j} \\leftarrow -\\infty\\; (j > i),\\quad 6/16\\text{ 未来单元屏蔽}$',
        centerTitle: '因果掩码 $S + M_{\\text{triu}}\\;[4, 4]$',
        centerTone: 'error',
        centerValues: SCALED_S,
        centerMasks: CAUSAL_MASKS,
        selectedCenter: row2Focus,
        outputValues: EMPTY_OUT,
        outputSelected: new Set(),
        scaleFormula: '上三角置 $-\\infty$',
        varianceText: '保留当前及左侧因果历史',
        maskCountText: '6 / 16 未来单元置 $-\\infty$',
        focusRowText: '$S[2] \\to [0.5, 1.0, 0.5, -\\infty]$',
      },
      caption:
        '对主对角线上方（$j > i$）叠加因果掩码 $M_{\\text{triu}}$，把 6 个未来位置置为 $-\\infty$（斜线遮蔽）。第 $t=2$ 行仅保留 $[0.5, 1.0, 0.5, -\\infty]$，阻断未来信息泄露。',
    },
    {
      label: '行内 Softmax 归一',
      state: {
        stepIndex: 2,
        formulaTex:
          '$P = \\operatorname{softmax}(S + M_{\\text{triu}}),\\; \\sum_j P_{i,j} = 1.00$',
        centerTitle: '逐行 Softmax 概率 $P\\;[4, 4]$',
        centerTone: 'active',
        centerValues: PROBS_P,
        centerMasks: CAUSAL_MASKS,
        centerRowSums: [1.0, 1.0, 1.0, 1.0],
        selectedCenter: row2Focus,
        outputValues: EMPTY_OUT,
        outputSelected: new Set(),
        scaleFormula: '$\\exp(-\\infty) = 0.000$',
        varianceText: '每行归一至 1.00',
        maskCountText: '6 / 16 权重归零',
        focusRowText: '$t=2$ 聚焦“坐在”(0.452)',
      },
      caption:
        '逐行执行 Softmax：$\\exp(-\\infty) = 0$ 使未来权重清零，$t=2$ 行得到 $[0.274, 0.452, 0.274, 0]$，最聚焦于动词“坐在”；$t=3$ 行则均衡关注句首“猫”（$0.311$）与自身“上”（$0.311$）。',
    },
    {
      label: '加权聚合输出',
      state: {
        stepIndex: 3,
        formulaTex: '$O = P \\cdot V \\in \\mathbb{R}^{4 \\times 4},\\quad \\text{复杂度 } O(T^2)$',
        centerTitle: '注意力权重矩阵 $P\\;[4, 4]$',
        centerTone: 'done',
        centerValues: PROBS_P,
        centerMasks: CAUSAL_MASKS,
        centerRowSums: [1.0, 1.0, 1.0, 1.0],
        selectedCenter: row3Focus,
        outputValues: OUT_O,
        outputSelected: row3Focus,
        scaleFormula: '$O = P \\cdot V$',
        varianceText: '4 个 token 上下文融合完成',
        maskCountText: '复杂度 $O(T^2)$：需 Flash/KV',
        focusRowText: '$O_3$:[.41,.28,.50,.41]',
      },
      caption:
        '最后由 $O = P \\cdot V$ 将各历史 token 的值向量按权重聚合，写出输出矩阵 $O \\in \\mathbb{R}^{4 \\times 4}$。行末位置“上”的输出 $[0.406, 0.283, 0.500, 0.406]$ 已融入主语“猫”的语义。',
    },
  ];
}

type StageKey = '0' | '1' | '2' | '3';

export default function CausalAttentionInteractive({
  title = '图 5：4 个 token 因果自注意力计算全链路（$QK^\\top / \\sqrt{d_k} \\to \\text{Mask} \\to \\text{Softmax} \\to PV$）',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);
  const figureRef = useRef<HTMLElement>(null);
  const [stageIdx, setStageIdx] = useState<number>(2);
  const [manualRow, setManualRow] = useState<number | null>(null);
  const [hoveredRow, setHoveredRow] = useState<number | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const isPinned = hoveredRow !== null || manualRow !== null;

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: String(stageIdx),
    autoPlay: true,
    paused: isPinned,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          setStageIdx((prev) => (prev + 1) % 4);
          setManualRow(null);
          setHoveredRow(null);
        }
      : undefined,
  });

  const focusRow = isPinned ? (hoveredRow ?? manualRow!) : seq.beat;
  const tok = TOKENS[focusRow];

  const caption = useMemo(() => {
    const probs = PROBS_P[focusRow].slice(0, focusRow + 1).map((v) => v.toFixed(3));
    const scores = SCALED_S[focusRow].map((v) => v.toFixed(1));
    switch (stageIdx) {
      case 0:
        return `点积缩放（聚焦 $q_${focusRow}$ “${tok}”）：除以 $\\sqrt{d_k}=2$ 将方差拉回 $1.0$，原始打分 $[${scores.join(', ')}]$ 尚未屏蔽右侧未来词。`;
      case 1:
        return `因果掩码（聚焦 $q_${focusRow}$ “${tok}”）：主对角线上方 $6/16$ 未来格置为 $-\\infty$（斜线遮蔽），仅保留 $0\\dots ${focusRow}$ 历史可见。`;
      case 2:
        return `逐行 Softmax（聚焦 $q_${focusRow}$ “${tok}”）：$\\exp(-\\infty)=0$ 自动清零未来权重，可见历史概率为 $[${probs.join(', ')}]$（总和 $1.00$），连线粗细实时反映各词权重。`;
      case 3:
      default: {
        const outVec = OUT_O[focusRow].map((v) => v.toFixed(3));
        return `加权聚合 $O = P \\cdot V$（聚焦 $q_${focusRow}$ “${tok}”）：将可见值向量按 $[${probs.join(', ')}]$ 加权汇入输出 $O_${focusRow} = [${outVec.join(', ')}]$。`;
      }
    }
  }, [focusRow, stageIdx, tok]);

  return (
    <InteractiveFigure
      title={title}
      label="4×4 因果自注意力流式矩阵与权重连线追踪"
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
      }}
      onReset={() => {
        setTourPlaying(false);
        setStageIdx(2);
        setManualRow(null);
        setHoveredRow(null);
        seq.restart();
      }}
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented<StageKey>
              ariaLabel="选择因果注意力阶段"
              value={String(stageIdx) as StageKey}
              onChange={(k) => {
                setTourPlaying(false);
                setHoveredRow(null);
                setManualRow(null);
                const next = Number(k);
                if (next === stageIdx) seq.restart();
                else setStageIdx(next);
              }}
              options={[
                { id: '0', label: '1. 缩放打分' },
                { id: '1', label: '2. 因果掩码' },
                { id: '2', label: '3. Softmax' },
                { id: '3', label: '4. 加权求和' },
              ]}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-tl-bar__hint">悬停或点击左侧 Query 行追踪可见历史</span>
          </div>
        </div>
      }
      caption={caption}
    >
      <CausalAttentionSvg
        stageIdx={stageIdx}
        focusRow={focusRow}
        isPinned={isPinned}
        onSelectRow={(r) => {
          setTourPlaying(false);
          setManualRow((prev) => (prev === r ? null : r));
        }}
        onHoverRow={setHoveredRow}
      />
    </InteractiveFigure>
  );
}

function rowY(r: number): number {
  return 64 + r * 42;
}
function colX(c: number): number {
  return 160 + c * 56;
}

function CausalAttentionSvg({
  stageIdx,
  focusRow,
  isPinned,
  onSelectRow,
  onHoverRow,
}: {
  stageIdx: number;
  focusRow: number;
  isPinned: boolean;
  onSelectRow: (r: number) => void;
  onHoverRow: (r: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const stageTex =
    stageIdx === 0
      ? 'S = QK^\\top / \\sqrt{d_k}\\quad (d_k = 4)'
      : stageIdx === 1
        ? 'S + M_{\\text{triu}}\\quad (S_{i,j} \\leftarrow -\\infty,\\; j > i)'
        : stageIdx === 2
          ? 'P = \\operatorname{softmax}(S + M_{\\text{triu}})'
          : 'O = P \\cdot V';

  return (
    <SvgStage
      width={700}
      height={300}
      ariaLabel="4x4 因果自注意力 Q K 矩阵乘、上三角斜线遮蔽与按权重汇聚 V 输出舞台"
    >
      {/* Top stage formula via SvgTex */}
      <SvgTex
        x={269}
        y={16}
        width={300}
        height={24}
        tex={stageTex}
        tone={stageIdx === 1 ? 'error' : stageIdx === 3 ? 'done' : 'active'}
        size={12.5}
      />
      <text x={684} y={20} textAnchor="end" className="wisp-svg-mono" fill="var(--wisp-muted)">
        {isPinned ? `检视 q${focusRow}` : `行 q${focusRow} (${focusRow + 1}/4)`}
      </text>

      {/* Column headers: K^T */}
      {TOKENS.map((tok, c) => {
        const isFuture = stageIdx >= 1 && c > focusRow;
        const cx = colX(c);
        return (
          <g key={`k-${c}`} opacity={isFuture ? 0.38 : 1}>
            <rect
              x={cx}
              y={34}
              width={50}
              height={24}
              rx={3}
              fill={isFuture ? hatch('error') : toneFillVar('active')}
              stroke={toneStrokeVar(isFuture ? 'error' : 'active')}
              strokeWidth={1.1}
              strokeDasharray={isFuture ? '3 2' : undefined}
            />
            <SvgTex
              x={cx + 25}
              y={46}
              width={48}
              height={22}
              text={`$k_${c}$ ${tok}`}
              tone={isFuture ? 'error' : 'active'}
              size={11.5}
            />
          </g>
        );
      })}

      {/* Left Column: Query Q */}
      <SvgTex x={62} y={46} width={84} height={22} tex="Q" size={12.5} />
      {TOKENS.map((tok, r) => {
        const isFocus = r === focusRow;
        const ry = rowY(r);
        return (
          <g key={`q-${r}`}>
            <InteractiveCell
              label={`Query 行 q${r} (${tok})`}
              active={isFocus}
              onActivate={() => onSelectRow(r)}
              onHover={(h) => onHoverRow(h ? r : null)}
            >
              {isFocus && (
                <rect
                  x={13}
                  y={ry - 3}
                  width={98}
                  height={40}
                  rx={6}
                  fill="none"
                  stroke={toneStrokeVar('active')}
                  strokeWidth={1.8}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={16}
                y={ry}
                width={92}
                height={34}
                rx={4}
                fill={isFocus ? toneFillVar('active') : 'var(--wisp-surface)'}
                stroke={isFocus ? 'var(--wisp-accent)' : 'var(--wisp-border)'}
                strokeWidth={isFocus ? 2 : 1}
              />
              <SvgTex
                x={62}
                y={ry + 17}
                width={86}
                height={22}
                text={`$q_${r}$ ${tok}`}
                tone={isFocus ? 'active' : undefined}
                size={11.5}
              />
            </InteractiveCell>
            <FlowPath
              d={`M 108 ${ry + 17} L 156 ${ry + 17}`}
              tone="active"
              active={isFocus}
              dimmed={!isFocus}
              flow={isFocus}
              strokeWidth={isFocus ? 2 : 1}
            />
          </g>
        );
      })}

      {/* Center: 4x4 Matrix Grid */}
      {TOKENS.map((_, r) => {
        const isFocusRow = r === focusRow;
        const ry = rowY(r);
        return TOKENS.map((__, c) => {
          const cx = colX(c);
          const isFuture = c > r;
          const isMasked = stageIdx >= 1 && isFuture;
          const isLeak = stageIdx === 0 && isFuture;
          const val = stageIdx >= 2 ? PROBS_P[r][c] : SCALED_S[r][c];
          const tone: AnyTone = isMasked || isLeak ? 'error' : 'active';
          const numText = isMasked ? '0.00' : val.toFixed(stageIdx >= 2 ? 2 : 1);

          return (
            <InteractiveCell
              key={`cell-${r}-${c}`}
              label={`注意力单元 (${r}, ${c})`}
              active={isFocusRow && !isMasked}
              onActivate={() => onSelectRow(r)}
              onHover={(h) => onHoverRow(h ? r : null)}
            >
              <g className="wisp-svg-fade" opacity={isFocusRow ? 1 : 0.42}>
                {isFocusRow && !isMasked && (
                  <rect
                    x={cx - 2}
                    y={ry - 2}
                    width={54}
                    height={38}
                    rx={4}
                    fill="none"
                    stroke={toneStrokeVar(tone)}
                    strokeWidth={1.6}
                    className="wisp-svg-pulse"
                    pointerEvents="none"
                  />
                )}
                <rect
                  x={cx}
                  y={ry}
                  width={50}
                  height={34}
                  rx={3}
                  fill={
                    isMasked
                      ? hatch('error')
                      : isLeak
                        ? toneFillVar('error')
                        : toneFillVar('active')
                  }
                  fillOpacity={isMasked ? 0.9 : isLeak ? 0.45 : 0.25 + val * 0.75}
                  stroke={isFocusRow && !isMasked ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                  strokeWidth={isFocusRow ? 1.5 : 0.9}
                  strokeDasharray={isMasked || isLeak ? '3 2' : undefined}
                />
                {isMasked && stageIdx === 1 ? (
                  <SvgTex
                    x={cx + 25}
                    y={ry + 17}
                    width={46}
                    height={22}
                    tex="-\infty"
                    tone="error"
                    size={11.5}
                  />
                ) : (
                  <text
                    x={cx + 25}
                    y={ry + 21}
                    textAnchor="middle"
                    className="wisp-svg-mono"
                    fill={isMasked || isLeak ? toneStrokeVar('error') : 'var(--wisp-fg)'}
                  >
                    {numText}
                  </text>
                )}
              </g>
            </InteractiveCell>
          );
        });
      })}

      {/* Right-center: Value V & Output O */}
      <SvgTex x={499} y={46} width={80} height={22} tex="V" size={12.5} />
      <SvgTex x={639} y={46} width={96} height={22} tex="O = P \cdot V" size={12} />

      {TOKENS.map((tok, c) => {
        const cy = rowY(c);
        const startY = rowY(focusRow) + 17;
        const isMasked = stageIdx >= 1 && c > focusRow;
        const weight = stageIdx >= 2 ? PROBS_P[focusRow][c] : isMasked ? 0 : SCALED_S[focusRow][c];
        const pathW = isMasked ? 1 : 1.0 + weight * 4.6;
        const isFlowing = !isMasked && weight > 0;

        return (
          <g key={`v-flow-${c}`}>
            <FlowPath
              d={`M 380 ${startY} C 416 ${startY}, 422 ${cy + 17}, 454 ${cy + 17}`}
              tone={isMasked ? 'error' : stageIdx === 0 && c > focusRow ? 'error' : 'active'}
              dashed={isMasked}
              dimmed={isMasked}
              flow={isFlowing}
              speed={weight >= 0.4 ? 'fast' : 'normal'}
              strokeWidth={pathW}
            />

            <g className="wisp-svg-fade" opacity={isMasked ? 0.3 : 1}>
              <rect
                x={456}
                y={cy}
                width={86}
                height={34}
                rx={4}
                fill={isMasked ? hatch('error') : toneFillVar('done')}
                stroke={toneStrokeVar(isMasked ? 'error' : 'done')}
                strokeWidth={isMasked ? 1 : 1.3}
                strokeDasharray={isMasked ? '3 2' : undefined}
              />
              <SvgTex
                x={499}
                y={cy + 17}
                width={80}
                height={22}
                text={`$v_${c}$ ${tok}`}
                tone={isMasked ? 'error' : 'done'}
                size={11.5}
              />
            </g>

            <FlowPath
              d={`M 542 ${cy + 17} C 566 ${cy + 17}, 568 ${startY}, 592 ${startY}`}
              tone={isMasked ? 'error' : 'done'}
              dashed={isMasked}
              dimmed={isMasked || stageIdx < 3}
              flow={stageIdx === 3 && !isMasked && weight > 0}
              speed={weight >= 0.4 ? 'fast' : 'normal'}
              strokeWidth={stageIdx === 3 && !isMasked ? pathW : 1}
            />
          </g>
        );
      })}

      {/* Far Right: Output O rows */}
      {TOKENS.map((tok, r) => {
        const ry = rowY(r);
        const isFocus = r === focusRow;
        const isReady = stageIdx === 3;
        return (
          <g key={`out-${r}`} className="wisp-svg-fade" opacity={isFocus ? 1 : 0.4}>
            {isReady && isFocus && (
              <rect
                x={591}
                y={ry - 3}
                width={96}
                height={40}
                rx={6}
                fill="none"
                stroke={toneStrokeVar('done')}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={594}
              y={ry}
              width={90}
              height={34}
              rx={4}
              fill={isReady && isFocus ? toneFillVar('done') : 'var(--wisp-surface)'}
              stroke={
                isReady && isFocus
                  ? toneStrokeVar('done')
                  : isFocus
                    ? 'var(--wisp-accent)'
                    : 'var(--wisp-border)'
              }
              strokeWidth={isReady && isFocus ? 1.8 : 1}
              strokeDasharray={isReady ? undefined : '3 2'}
            />
            <SvgTex
              x={639}
              y={ry + 17}
              width={84}
              height={22}
              text={`$O_${r}$ ${tok}`}
              tone={isReady && isFocus ? 'done' : undefined}
              muted={!isFocus}
              size={11.5}
            />
          </g>
        );
      })}

      {/* Bottom Legend + single VisualBar */}
      <SvgLegend
        x={16}
        y={246}
        itemGap={140}
        items={[
          { label: '查询与概率流', tone: 'active' },
          { label: '值聚合输出', tone: 'done' },
          { label: '未来屏蔽 -∞', tone: 'error', hatched: true },
        ]}
      />
      <VisualBar
        x={16}
        y={274}
        labelWidth={86}
        maxWidth={430}
        ratio={(focusRow + 1) / 4}
        label={`q${focusRow} 可见历史`}
        valueText={`${focusRow + 1} / 4 个词${stageIdx >= 1 ? '（已屏蔽未来）' : '（未掩码）'}`}
        tone={stageIdx === 0 && focusRow < 3 ? 'error' : 'active'}
      />
    </SvgStage>
  );
}
