import * as Plot from '@observablehq/plot';
import { RichText } from 'astro-wisp/explainers';
import { useMemo, useState } from 'react';
import {
  AnimatedNumber,
  LabExplainer,
  MatrixGrid,
  PlotChart,
  Segmented,
  Slider,
  StageBlock,
  StatStrip,
  toneStrokeVar,
} from '@/explainers/kit';
import {
  SINKHORN_TRAJECTORY_COL,
  SINKHORN_TRAJECTORY_ROW,
  buildMhcSinkhornSteps,
  computeSinkhornSnapshot,
  type SinkhornHalfStep,
} from './steps';

export { buildMhcSinkhornSteps };

export interface MhcSinkhornExplainerProps {
  title?: string;
}

const HALF_STEP_OPTIONS = [
  { id: 'col' as const, label: '列归一半步' },
  { id: 'row' as const, label: '行归一整步' },
] as const;

export default function MhcSinkhornExplainer({ title }: MhcSinkhornExplainerProps) {
  const [iter, setIter] = useState<number>(1);
  const [halfStep, setHalfStep] = useState<SinkhornHalfStep>('row');

  const snap = useMemo(() => computeSinkhornSnapshot(iter, halfStep), [iter, halfStep]);

  const colSumTone =
    snap.maxColErr < 0.005 ? 'done' : snap.k > 0 && halfStep === 'col' ? 'active' : 'highlight';
  const rowSumTone =
    snap.maxRowErr < 0.005 ? 'done' : snap.k > 0 && halfStep === 'row' ? 'active' : 'highlight';
  const isConverged = snap.maxErr < 0.005;

  const curPlotX = snap.k === 0 ? 0 : snap.halfStep === 'col' ? snap.k - 0.5 : snap.k;
  const curPlotY = Math.max(1e-6, snap.maxErr);

  const formulaTex =
    snap.k === 0
      ? `$\\mathbf{M}^{(0)} = \\begin{bmatrix}1 & 3\\\\ 1 & 1\\end{bmatrix},\\; \\max|\\text{sum}-1| = ${snap.maxErr.toFixed(2)}$`
      : halfStep === 'col'
        ? `$\\mathcal{T}_c(\\mathbf{M}^{(${snap.k - 1})}),\\; \\text{列和}=[1.00, 1.00],\\; \\text{行和}=[${snap.rowSums[0].toFixed(3)}, ${snap.rowSums[1].toFixed(3)}]$`
        : `$\\mathbf{M}^{(${snap.k})} = \\mathcal{T}_r\\mathcal{T}_c(\\mathbf{M}^{(${snap.k - 1})}),\\; \\max|\\text{sum}-1| = ${snap.maxErr.toFixed(4)}$`;

  const captionText =
    snap.k === 0
      ? '初始正矩阵 $\\mathbf{M}^{(0)}$ 的列和为 $[2.00, 4.00]$、行和为 $[4.00, 2.00]$，拖动滑块可逐轮观察交替投影如何把四项和拉平到 $1.00$。'
      : halfStep === 'col'
        ? `第 ${snap.k} 轮列归一半步：两列和立刻对齐 $1.000$，此时行和仍偏离（最大偏差 ${snap.maxRowErr.toFixed(4)}），切回行归一整步即可接力收拢。`
        : `第 ${snap.k} 轮行归一整步：行和对齐 $1.000$，列和最大偏差收敛至 ${snap.maxColErr.toFixed(4)}；到第 20 轮时矩阵稳定落在对称双随机稳态。`;

  const matrixTitle =
    snap.k === 0
      ? '初始矩阵 $\\mathbf{M}^{(0)}$'
      : halfStep === 'col'
        ? `第 ${snap.k} 轮列归一 $\\mathcal{T}_c(\\mathbf{M}^{(${snap.k - 1})})$`
        : `第 ${snap.k} 轮整步 $\\mathbf{M}^{(${snap.k})}$`;

  const colPoints = useMemo(
    () =>
      SINKHORN_TRAJECTORY_COL.map((pt) => ({
        x: pt.k === 0 ? 0 : pt.k - 0.5,
        y: Math.max(1e-6, pt.maxErr),
      })),
    [],
  );

  const rowPoints = useMemo(
    () =>
      SINKHORN_TRAJECTORY_ROW.map((pt) => ({
        x: pt.k,
        y: Math.max(1e-6, pt.maxErr),
      })),
    [],
  );

  return (
    <LabExplainer
      title={title}
      label="2×2 Sinkhorn-Knopp 双随机投影收敛微实验"
      stageMinHeight={290}
      formula={formulaTex}
      caption={captionText}
      onReset={() => {
        setIter(1);
        setHalfStep('row');
      }}
      controls={
        <>
          <Slider
            label="迭代轮次 k"
            min={0}
            max={20}
            step={1}
            value={iter}
            valueText={`k = ${iter}`}
            onChange={setIter}
          />
          <Segmented
            ariaLabel="切换投影半步"
            options={HALF_STEP_OPTIONS}
            value={halfStep}
            onChange={setHalfStep}
          />
        </>
      }
    >
      <div className="wisp-grid-2">
        <StageBlock
          title={matrixTitle}
          badge={isConverged ? '双随机稳态' : snap.k === 0 ? '未归一' : '收敛中'}
          tone={isConverged ? 'done' : 'active'}
        >
          <MatrixGrid
            values={snap.matrix}
            tone={isConverged ? 'done' : 'active'}
            rowLabels={['行 0', '行 1']}
            colLabels={['列 0', '列 1']}
            rowSums={snap.rowSums}
            decimals={3}
            min={0}
            max={3}
          />

          <div className="wisp-strip wisp-strip--compact">
            {snap.colSums.map((cs, ci) => (
              <div key={`csum-${ci}`} className="wisp-slot" data-tone={colSumTone}>
                <div className="wisp-slot__sub">{`列 ${ci} 和`}</div>
                <div className="wisp-slot__val">
                  <AnimatedNumber
                    value={cs}
                    format={{ minimumFractionDigits: 3, maximumFractionDigits: 3 }}
                  />
                </div>
              </div>
            ))}
            <div className="wisp-slot" data-tone="neutral">
              <div className="wisp-slot__sub">行/列目标</div>
              <div className="wisp-slot__val">1.000</div>
            </div>
          </div>

          <div className="wisp-formula-line">
            <RichText
              text={
                '极限稳态：$\\frac{1}{1+\\sqrt{3}}\\approx 0.366,\\; \\frac{\\sqrt{3}}{1+\\sqrt{3}}\\approx 0.634$'
              }
            />
          </div>
        </StageBlock>

        <StageBlock
          title="行列和最大偏差收敛轨迹（对数纵轴）"
          badge={`k = ${snap.k}`}
          tone="neutral"
        >
          <PlotChart
            height={200}
            ariaLabel="2×2 Sinkhorn-Knopp 矩阵元素与残差收敛曲线"
            deps={[iter, halfStep]}
            build={() => ({
              marginTop: 14,
              marginRight: 16,
              marginBottom: 30,
              marginLeft: 48,
              x: { domain: [0, 20], label: '迭代轮次 k' },
              y: { type: 'log', domain: [1e-6, 4], grid: true, label: '最大偏差' },
              marks: [
                Plot.line(colPoints, {
                  x: 'x',
                  y: 'y',
                  stroke: toneStrokeVar('active'),
                  strokeWidth: 1.5,
                  strokeDasharray: '4,3',
                  strokeOpacity: 0.75,
                }),
                Plot.line(rowPoints, {
                  x: 'x',
                  y: 'y',
                  stroke: toneStrokeVar('done'),
                  strokeWidth: 2,
                }),
                Plot.ruleX([curPlotX], {
                  stroke: toneStrokeVar('highlight'),
                  strokeWidth: 1.5,
                  strokeDasharray: '3,2',
                }),
                Plot.dot([{ x: curPlotX, y: curPlotY }], {
                  x: 'x',
                  y: 'y',
                  r: 5,
                  fill: toneStrokeVar('highlight'),
                  stroke: 'var(--wisp-bg)',
                  strokeWidth: 1.5,
                }),
              ],
            })}
          />
        </StageBlock>
      </div>

      <StatStrip
        items={[
          { label: '最大行偏差', value: snap.maxRowErr, decimals: 4, tone: rowSumTone },
          { label: '最大列偏差', value: snap.maxColErr, decimals: 4, tone: colSumTone },
          {
            label: '最大总偏差',
            value: snap.maxErr,
            decimals: 4,
            tone: isConverged ? 'done' : 'highlight',
          },
          {
            label: '稳态判定',
            value: isConverged ? '双随机稳态' : snap.k === 0 ? '未归一' : '交替投影中',
            tone: isConverged ? 'done' : 'active',
          },
        ]}
      />
    </LabExplainer>
  );
}
