import { useMemo, useRef, useState } from 'react';
import {
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  Slider,
  SvgLegend,
  SvgStage,
  SvgTex,
  toneFillVar,
  toneStrokeVar,
  usePhaseSequence,
  type AnyTone,
} from '@/interactive/kit';
import {
  SINKHORN_TRAJECTORY_COL,
  SINKHORN_TRAJECTORY_ROW,
  buildMhcSinkhornSteps,
  computeSinkhornSnapshot,
  type SinkhornHalfStep,
  type SinkhornSnapshot,
} from './steps';

export { buildMhcSinkhornSteps };

export interface MhcSinkhornInteractiveProps {
  title?: string;
}

const MAX_K = 8;

const HALF_STEP_OPTIONS = [
  { id: 'col' as const, label: '列归一半步' },
  { id: 'row' as const, label: '行归一整步' },
] as const;

export default function MhcSinkhornInteractive({ title }: MhcSinkhornInteractiveProps) {
  const figureRef = useRef<HTMLElement>(null);
  const [stepState, setStepState] = useState<{ k: number; half: SinkhornHalfStep }>({
    k: 1,
    half: 'row',
  });
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const iter = stepState.k;
  const halfStep = stepState.half;
  const snap = useMemo(() => computeSinkhornSnapshot(iter, halfStep), [iter, halfStep]);

  const seq = usePhaseSequence({
    beats: 3,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${iter}-${halfStep}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          setStepState((prev) => {
            if (prev.k === 0) return { k: 1, half: 'col' };
            if (prev.half === 'col') return { k: prev.k, half: 'row' };
            if (prev.k >= MAX_K) return { k: 0, half: 'row' };
            return { k: Math.min(MAX_K, prev.k + 1), half: 'col' };
          });
        }
      : undefined,
  });

  const captionText =
    snap.k === 0
      ? '初始正矩阵 $M^{(0)}$ 的列和为 $[2.000, 4.000]$、行和为 $[4.000, 2.000]$；拖动滑块或点击右图节点，观察交替投影如何把四项和拉平到 $1.000$。'
      : halfStep === 'col'
        ? `第 ${snap.k} 轮列归一半步：两列和立刻对齐 $1.000$，此时行和最大偏差为 ${snap.maxRowErr.toFixed(4)}，切回行归一整步即可接力收拢。`
        : `第 ${snap.k} 轮行归一整步：行和对齐 $1.000$，列和最大偏差收敛至 ${snap.maxColErr.toExponential(2)}；8 轮内残差落入 $10^{-6}$ 量级并收敛至对称双随机稳态 $[0.366, 0.634; 0.634, 0.366]$。`;

  return (
    <InteractiveFigure
      title={title}
      label="2×2 Sinkhorn-Knopp 双随机投影收敛舞台"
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
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换投影半步"
          options={HALF_STEP_OPTIONS}
          value={halfStep}
          onChange={(next) => {
            setTourPlaying(false);
            if (next === halfStep) seq.restart();
            else setStepState((prev) => ({ ...prev, half: next }));
          }}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <span className="wisp-tl-bar__hint">点击右侧曲线节点直接跳转对应轮次与半步</span>
          </div>
          <div className="wisp-tl-bar__right">
            <Slider
              label="迭代轮次 $k$"
              min={0}
              max={MAX_K}
              step={1}
              value={iter}
              valueText={`k = ${iter}`}
              onChange={(next) => {
                setTourPlaying(false);
                if (next === iter) seq.restart();
                else setStepState((prev) => ({ ...prev, k: next }));
              }}
            />
          </div>
        </div>
      }
      onReset={() => {
        setTourPlaying(false);
        setStepState({ k: 1, half: 'row' });
        seq.restart();
      }}
      caption={captionText}
    >
      <SinkhornSvgStage
        snap={snap}
        iter={iter}
        halfStep={halfStep}
        beat={seq.beat}
        onJump={(nextK, nextHalf) => {
          setTourPlaying(false);
          if (nextK === iter && nextHalf === halfStep) seq.restart();
          else setStepState({ k: nextK, half: nextHalf });
        }}
      />
    </InteractiveFigure>
  );
}

function BalanceMeter({
  x,
  y,
  w,
  sum,
  texLabel,
  tone,
}: {
  x: number;
  y: number;
  w: number;
  sum: number;
  texLabel: string;
  tone: AnyTone;
}) {
  const midX = x + w / 2;
  const norm = Math.max(-1, Math.min(1, (sum - 1.0) / 1.2));
  const markerX = midX + norm * (w / 2 - 6);
  const aligned = Math.abs(sum - 1) < 0.005;

  return (
    <g>
      <SvgTex
        x={x}
        y={y + 8}
        width={w}
        height={18}
        anchor="start"
        tex={`${texLabel}=${sum.toFixed(3)}`}
        tone={tone}
        size={11.5}
      />
      <rect
        x={x}
        y={y + 19}
        width={w}
        height={10}
        rx={3}
        fill="var(--wisp-bg)"
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      <line
        x1={midX}
        y1={y + 16}
        x2={midX}
        y2={y + 32}
        stroke={toneStrokeVar('done')}
        strokeWidth={1.5}
      />
      <rect
        x={Math.min(midX, markerX)}
        y={y + 21}
        width={Math.max(4, Math.abs(markerX - midX))}
        height={6}
        rx={2}
        fill={toneFillVar(tone)}
        stroke={toneStrokeVar(tone)}
        strokeWidth={1}
      />
      <circle cx={markerX} cy={y + 24} r={aligned ? 4 : 3.5} fill={toneStrokeVar(tone)} />
    </g>
  );
}

function SinkhornSvgStage({
  snap,
  iter,
  halfStep,
  beat,
  onJump,
}: {
  snap: SinkhornSnapshot;
  iter: number;
  halfStep: SinkhornHalfStep;
  beat: number;
  onJump: (k: number, h: SinkhornHalfStep) => void;
}) {
  const isConverged = snap.maxErr < 0.005;
  const colTone: AnyTone =
    snap.maxColErr < 0.005 ? 'done' : snap.k > 0 && halfStep === 'col' ? 'active' : 'error';
  const rowTone: AnyTone =
    snap.maxRowErr < 0.005 ? 'done' : snap.k > 0 && halfStep === 'row' ? 'active' : 'error';

  // Left half geometry (x=16..328)
  const cellX = (c: number) => 28 + c * 86;
  const cellY = (r: number) => 52 + r * 64;

  // Right half log convergence plot (k = 0..8)
  const plotX0 = 408;
  const plotY0 = 42;
  const plotW = 268;
  const plotH = 204;
  const logMin = -6;
  const logMax = 0.65;

  const xToSvg = (kVal: number) => plotX0 + (kVal / MAX_K) * plotW;
  const yToSvg = (errVal: number) => {
    const clamped = Math.max(1e-6, Math.min(4.2, errVal));
    const lv = Math.log10(clamped);
    const ratio = (logMax - lv) / (logMax - logMin);
    return plotY0 + ratio * plotH;
  };

  const colPts = SINKHORN_TRAJECTORY_COL.slice(1, MAX_K + 1).map((pt) => ({
    k: pt.k,
    xVal: pt.k - 0.5,
    yVal: pt.maxErr,
    half: 'col' as const,
  }));
  const rowPts = SINKHORN_TRAJECTORY_ROW.slice(0, MAX_K + 1).map((pt) => ({
    k: pt.k,
    xVal: pt.k,
    yVal: pt.maxErr,
    half: 'row' as const,
  }));

  const altPts: Array<{ k: number; xVal: number; yVal: number; half: SinkhornHalfStep }> = [
    rowPts[0],
  ];
  for (let k = 1; k <= MAX_K; k++) {
    altPts.push(colPts[k - 1]);
    altPts.push(rowPts[k]);
  }

  const altPathD = altPts
    .map(
      (pt, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${xToSvg(pt.xVal).toFixed(1)} ${yToSvg(pt.yVal).toFixed(1)}`,
    )
    .join(' ');
  const rowPathD = rowPts
    .map(
      (pt, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${xToSvg(pt.xVal).toFixed(1)} ${yToSvg(pt.yVal).toFixed(1)}`,
    )
    .join(' ');

  const curX = snap.k === 0 ? 0 : halfStep === 'col' ? snap.k - 0.5 : snap.k;
  const curSvgX = xToSvg(curX);
  const curSvgY = yToSvg(snap.maxErr);

  const yTicks = [0, -2, -4, -6] as const;

  return (
    <SvgStage width={700} height={300} ariaLabel="2×2 Sinkhorn-Knopp 矩阵几何格与对数收敛曲线舞台">
      {/* Left Header (no outer gray boxes) */}
      <SvgTex
        x={16}
        y={20}
        width={210}
        height={24}
        anchor="start"
        tex={
          snap.k === 0
            ? 'M^{(0)} \\;(\\text{未归一})'
            : halfStep === 'col'
              ? `\\mathcal{T}_c(M^{(${snap.k - 1})})`
              : `M^{(${snap.k})} = \\mathcal{T}_r\\mathcal{T}_c(M^{(${snap.k - 1})})`
        }
        size={12.5}
      />
      <SvgTex
        x={322}
        y={20}
        width={100}
        height={22}
        anchor="end"
        text={isConverged ? '双随机稳态' : snap.k === 0 ? '初态偏差' : '交替投影中'}
        tone={isConverged ? 'done' : 'active'}
        size={11.5}
      />

      {/* 2x2 Geometric Cells */}
      {[0, 1].map((r) =>
        [0, 1].map((c) => {
          const val = snap.matrix[r][c];
          const x = cellX(c);
          const y = cellY(r);
          const cellTone: AnyTone = isConverged ? 'done' : 'active';
          return (
            <g key={`m-${r}-${c}`}>
              {beat === 0 && (
                <rect
                  x={x - 2.5}
                  y={y - 2.5}
                  width={85}
                  height={59}
                  rx={5.5}
                  fill="none"
                  stroke={toneStrokeVar(cellTone)}
                  strokeWidth={1.8}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={x}
                y={y}
                width={80}
                height={54}
                rx={4}
                fill={toneFillVar(cellTone)}
                stroke={toneStrokeVar(cellTone)}
                strokeWidth={isConverged ? 1.6 : 1.2}
              />
              <SvgTex
                x={x + 8}
                y={y + 15}
                width={42}
                height={16}
                anchor="start"
                tex={`M_{${r},${c}}`}
                muted
                size={11}
              />
              <SvgTex x={x + 40} y={y + 37} width={70} height={22} tex={val.toFixed(3)} size={14} />
            </g>
          );
        }),
      )}

      {/* Row Sum Balance Gauges */}
      <g
        className="wisp-svg-fade"
        opacity={beat >= 1 ? (snap.k > 0 && halfStep === 'row' ? 1 : 0.85) : 0.55}
      >
        {[0, 1].map((r) => (
          <BalanceMeter
            key={`r-gauge-${r}`}
            x={208}
            y={cellY(r) + 10}
            w={114}
            sum={snap.rowSums[r]}
            texLabel={`r_${r}`}
            tone={rowTone}
          />
        ))}
      </g>

      {/* Column Sum Balance Gauges */}
      <g
        className="wisp-svg-fade"
        opacity={beat >= 1 ? (snap.k > 0 && halfStep === 'col' ? 1 : 0.85) : 0.55}
      >
        {[0, 1].map((c) => (
          <BalanceMeter
            key={`c-gauge-${c}`}
            x={cellX(c)}
            y={188}
            w={80}
            sum={snap.colSums[c]}
            texLabel={`c_${c}`}
            tone={colTone}
          />
        ))}
      </g>

      {/* Left Bottom Compact Error Readout */}
      <SvgTex
        x={16}
        y={258}
        width={316}
        height={24}
        anchor="start"
        tex={`\\max|\\text{err}| = ${snap.maxErr.toExponential(2)} \\;(\\text{稳态 } 0.366/0.634)`}
        tone={isConverged ? 'done' : 'active'}
        size={11.5}
      />

      {/* Right Panel: k = 0..8 Log Convergence Plot */}
      <SvgLegend
        x={386}
        y={10}
        itemGap={122}
        items={[
          { label: '行归一整步', tone: 'done' },
          { label: '列归一半步', tone: 'active', dashed: true },
        ]}
      />

      {/* Horizontal log grid lines & LaTeX 10^0..10^-6 ticks */}
      {yTicks.map((exp) => {
        const gy = yToSvg(10 ** exp);
        return (
          <g key={`ytick-${exp}`}>
            <line
              x1={plotX0}
              y1={gy}
              x2={plotX0 + plotW}
              y2={gy}
              stroke="var(--wisp-border)"
              strokeWidth={1}
              strokeDasharray={exp === 0 ? undefined : '3 3'}
            />
            <SvgTex
              x={plotX0 - 6}
              y={gy}
              width={40}
              height={18}
              anchor="end"
              tex={`10^{${exp}}`}
              muted
              size={11.5}
            />
          </g>
        );
      })}

      {/* Axes */}
      <line
        x1={plotX0}
        y1={plotY0 + plotH}
        x2={plotX0 + plotW}
        y2={plotY0 + plotH}
        stroke="var(--wisp-border)"
        strokeWidth={1.2}
      />
      <line
        x1={plotX0}
        y1={plotY0}
        x2={plotX0}
        y2={plotY0 + plotH}
        stroke="var(--wisp-border)"
        strokeWidth={1.2}
      />

      {Array.from({ length: MAX_K + 1 }, (_, k) => {
        const gx = xToSvg(k);
        return (
          <g key={`xtick-${k}`}>
            <line
              x1={gx}
              y1={plotY0 + plotH}
              x2={gx}
              y2={plotY0 + plotH + 4}
              stroke="var(--wisp-border)"
              strokeWidth={1}
            />
            <text
              x={gx}
              y={plotY0 + plotH + 17}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={k === iter ? 'var(--wisp-accent)' : 'var(--wisp-muted)'}
            >
              {String(k)}
            </text>
          </g>
        );
      })}
      <SvgTex
        x={plotX0 + plotW / 2}
        y={284}
        width={150}
        height={20}
        tex="\text{迭代轮次 } k"
        muted
        size={11.5}
      />

      {/* Trajectories */}
      <path
        d={altPathD}
        fill="none"
        stroke={toneStrokeVar('active')}
        strokeWidth={1.4}
        strokeDasharray="3 3"
        opacity={0.78}
      />
      <path d={rowPathD} fill="none" stroke={toneStrokeVar('done')} strokeWidth={2} />

      {/* Vertical active cursor */}
      <line
        x1={curSvgX}
        y1={plotY0}
        x2={curSvgX}
        y2={plotY0 + plotH}
        stroke="var(--wisp-accent)"
        strokeWidth={1.25}
        strokeDasharray="3 2"
        className="wisp-svg-glide"
        opacity={beat >= 2 ? 1 : 0.4}
      />

      {/* Clickable col half-step nodes */}
      {colPts.map((pt) => {
        const px = xToSvg(pt.xVal);
        const py = yToSvg(pt.yVal);
        const isCurrent = iter === pt.k && halfStep === 'col';
        return (
          <InteractiveCell
            key={`col-pt-${pt.k}`}
            label={`跳转至第 ${pt.k} 轮列归一半步，偏差 ${pt.yVal.toExponential(2)}`}
            active={isCurrent}
            onActivate={() => onJump(pt.k, 'col')}
          >
            <circle cx={px} cy={py} r={10} fill="transparent" />
            <circle
              cx={px}
              cy={py}
              r={isCurrent ? 5.5 : 3.2}
              fill={isCurrent ? 'var(--wisp-accent)' : 'var(--wisp-bg)'}
              stroke={toneStrokeVar('active')}
              strokeWidth={1.6}
            />
          </InteractiveCell>
        );
      })}

      {/* Clickable row full-step nodes */}
      {rowPts.map((pt) => {
        const px = xToSvg(pt.xVal);
        const py = yToSvg(pt.yVal);
        const isCurrent = iter === pt.k && (halfStep === 'row' || pt.k === 0);
        return (
          <InteractiveCell
            key={`row-pt-${pt.k}`}
            label={`跳转至第 ${pt.k} 轮整步，偏差 ${pt.yVal.toExponential(2)}`}
            active={isCurrent}
            onActivate={() => onJump(pt.k, 'row')}
          >
            <circle cx={px} cy={py} r={11} fill="transparent" />
            <circle
              cx={px}
              cy={py}
              r={isCurrent ? 6 : 4}
              fill={isCurrent ? 'var(--wisp-accent)' : toneStrokeVar('done')}
              stroke="var(--wisp-bg)"
              strokeWidth={1.5}
            />
          </InteractiveCell>
        );
      })}

      {/* Active readout pill inside plot */}
      <g className="wisp-svg-glide" opacity={beat >= 2 ? 1 : 0.4}>
        <rect
          x={curSvgX > 556 ? curSvgX - 118 : curSvgX + 8}
          y={Math.max(plotY0 + 4, Math.min(plotY0 + plotH - 28, curSvgY - 14))}
          width={110}
          height={22}
          rx={3}
          fill="var(--wisp-bg)"
          stroke="var(--wisp-accent)"
          strokeWidth={1.2}
          pointerEvents="none"
        />
        <SvgTex
          x={(curSvgX > 556 ? curSvgX - 118 : curSvgX + 8) + 55}
          y={Math.max(plotY0 + 4, Math.min(plotY0 + plotH - 28, curSvgY - 14)) + 11}
          width={106}
          height={20}
          tex={`k=${curX}: ${snap.maxErr.toExponential(1)}`}
          size={11}
        />
      </g>
    </SvgStage>
  );
}
