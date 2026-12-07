import { useMemo, useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  Slider,
  SvgStage,
  SvgTex,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  type AnyTone,
} from '@/explainers/kit';

export interface RopeRotationState {
  delta: number;
  dist: number;
  m: number;
  n: number;
  dotVal: number;
  formulaTex: string;
}

export type RopeLayoutMode = 'neox' | 'gptj';

const THETAS = [1.0, 0.1, 0.01, 0.001] as const;
const Q_B = [1.2, -0.4, 0.8, 0.3, -0.6, 1.1, 0.2, -0.5] as const;
const K_B = [-0.5, 0.9, 0.4, -1.1, 0.7, 0.2, -0.8, 0.6] as const;

const Q_BASE_RAD = (22 * Math.PI) / 180;
const K_BASE_RAD = (64 * Math.PI) / 180;

function compute8dRopeDot(dist: number): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const q0 = Q_B[i];
    const q1 = Q_B[i + 4];
    const k0 = K_B[i];
    const k1 = K_B[i + 4];
    const ang = dist * THETAS[i];
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    sum += (q0 * k0 + q1 * k1) * c + (q0 * k1 - q1 * k0) * s;
  }
  return sum;
}

export function buildRopeRotationSteps(): Step<RopeRotationState>[] {
  assertMaxHues(['active', 'highlight', 'done']);
  return [
    {
      label: '基线 (0,0)',
      state: {
        delta: 0,
        dist: 0,
        m: 0,
        n: 0,
        dotVal: compute8dRopeDot(0),
        formulaTex:
          '$m=0,\\; n=0,\\; d=0 \\;\\Longrightarrow\\; \\langle R_0 q, R_0 k \\rangle = -0.3500$',
      },
      caption: '未旋转基线 ($m=0, n=0$)：两向量相对距离为 $0$，点积仅由内容决定。',
    },
    {
      label: '偏移 (2,5)',
      state: {
        delta: 2,
        dist: 3,
        m: 2,
        n: 5,
        dotVal: compute8dRopeDot(3),
        formulaTex:
          '$R_2^\\top R_5 = R_3 \\;\\Longrightarrow\\; \\langle R_2 q, R_5 k \\rangle = 0.668685$',
      },
      caption: '保持相对距离 $d=3$ 时，$(m=2, n=5)$ 算出全 8 维点积 $0.668685$。',
    },
    {
      label: '平移 (7,10)',
      state: {
        delta: 7,
        dist: 3,
        m: 7,
        n: 10,
        dotVal: compute8dRopeDot(3),
        formulaTex:
          '$R_7^\\top R_{10} = R_3 \\;\\Longrightarrow\\; \\langle R_7 q, R_{10} k \\rangle = 0.668685$',
      },
      caption: '整体向后平移 5 位到 $(7, 10)$，绿色相对夹角与全 8 维点积保持 $0.668685$ 不变。',
    },
    {
      label: '远距 (19,22)',
      state: {
        delta: 19,
        dist: 3,
        m: 19,
        n: 22,
        dotVal: compute8dRopeDot(3),
        formulaTex:
          '$R_{19}^\\top R_{22} = R_3 \\;\\Longrightarrow\\; \\langle R_{19} q, R_{22} k \\rangle = 0.668685$',
      },
      caption: '平移至 $(19, 22)$ 时高频转过近三圈而低频缓转，相对内积依然保持不变。',
    },
  ];
}

export default function RopeRotationExplainer({
  title = '图 3：RoPE 二维旋转相对不变性、频谱速度衰减与通道配对模式',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'highlight', 'done']);
  const [tPos, setTPos] = useState(2);
  const [jPos, setJPos] = useState(5);
  const [pairIdx, setPairIdx] = useState(0);
  const [layoutMode, setLayoutMode] = useState<RopeLayoutMode>('neox');

  const dist = jPos - tPos;
  const dotVal = useMemo(() => compute8dRopeDot(dist), [dist]);
  const theta = THETAS[pairIdx] ?? 1.0;

  const caption = useMemo(() => {
    const layoutText =
      layoutMode === 'neox'
        ? 'NeoX 半分将 $(x_i, x_{i+4})$ 配对以利连续访存'
        : 'GPT-J 交错将相邻 $(x_{2i}, x_{2i+1})$ 直接看作复数实虚部';
    return `当前 $t=${tPos},\\; j=${jPos}$（相对位移 $j-t=${dist}$），聚焦第 $m=${pairIdx}$ 对子空间（$\\theta_${pairIdx}=${theta}$）：无论绝对位置如何平移，全 8 维内积恒为 $${dotVal.toFixed(6)}$；${layoutText}。`;
  }, [dist, dotVal, jPos, layoutMode, pairIdx, tPos, theta]);

  return (
    <InteractiveFigure
      title={title}
      label="RoPE 2D 单位圆旋转几何盘、多频角速度与通道配对交互"
      onReset={() => {
        setTPos(2);
        setJPos(5);
        setPairIdx(0);
        setLayoutMode('neox');
      }}
      headerExtra={
        <Segmented
          ariaLabel="通道配对布局"
          value={layoutMode}
          onChange={setLayoutMode}
          options={[
            { id: 'neox', label: 'NeoX 半分' },
            { id: 'gptj', label: 'GPT-J 交错' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Slider
              label="位置 t (Q)"
              min={0}
              max={24}
              step={1}
              value={tPos}
              valueText={`t=${tPos}`}
              onChange={setTPos}
            />
            <Slider
              label="位置 j (K)"
              min={0}
              max={24}
              step={1}
              value={jPos}
              valueText={`j=${jPos}`}
              onChange={setJPos}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <button
              type="button"
              className="wisp-play-btn"
              onClick={() => {
                setTPos((v) => (v < 21 ? v + 1 : 0));
                setJPos((v) => (tPos < 21 ? Math.min(24, v + 1) : Math.max(0, v - tPos)));
              }}
            >
              同步平移 +1 (验不变性)
            </button>
          </div>
        </div>
      }
      caption={caption}
    >
      <RopeSvgStage
        tPos={tPos}
        jPos={jPos}
        pairIdx={pairIdx}
        layoutMode={layoutMode}
        dotVal={dotVal}
        onSelectPair={setPairIdx}
      />
    </InteractiveFigure>
  );
}

const CX = 148;
const CY = 146;
const R_CIRCLE = 84;

function polarToSvg(rad: number, r: number): [number, number] {
  return [CX + r * Math.cos(rad), CY - r * Math.sin(rad)];
}

function RopeSvgStage({
  tPos,
  jPos,
  pairIdx,
  layoutMode,
  dotVal,
  onSelectPair,
}: {
  tPos: number;
  jPos: number;
  pairIdx: number;
  layoutMode: RopeLayoutMode;
  dotVal: number;
  onSelectPair: (idx: number) => void;
}) {
  const theta = THETAS[pairIdx] ?? 1.0;
  const qAng = Q_BASE_RAD + tPos * theta;
  const kAng = K_BASE_RAD + jPos * theta;
  const [qx, qy] = polarToSvg(qAng, R_CIRCLE - 4);
  const [kx, ky] = polarToSvg(kAng, R_CIRCLE - 4);
  const [qlx, qly] = polarToSvg(qAng, R_CIRCLE + 22);
  const [klx, kly] = polarToSvg(kAng, R_CIRCLE + 22);
  const decimals = theta < 0.01 ? 3 : 2;

  const sectorD = useMemo(() => {
    const pts: string[] = [`M ${CX} ${CY}`];
    const span = kAng - qAng;
    const steps = 24;
    for (let s = 0; s <= steps; s++) {
      const [px, py] = polarToSvg(qAng + (span * s) / steps, 42);
      pts.push(`L ${px.toFixed(1)} ${py.toFixed(1)}`);
    }
    pts.push('Z');
    return pts.join(' ');
  }, [qAng, kAng]);

  const pairs: readonly [number, number][] =
    layoutMode === 'neox'
      ? [
          [0, 4],
          [1, 5],
          [2, 6],
          [3, 7],
        ]
      : [
          [0, 1],
          [2, 3],
          [4, 5],
          [6, 7],
        ];
  const activePair = pairs[pairIdx] ?? pairs[0];

  return (
    <SvgStage
      width={700}
      height={300}
      ariaLabel="RoPE 二维单位圆旋转几何盘、可点击频率维度条与 NeoX/GPT-J 通道配对连线"
    >
      {/* Left: 2D Unit Circle (clean open canvas, no big gray box) */}
      <SvgTex
        x={16}
        y={16}
        width={240}
        height={22}
        anchor="start"
        text={`2D 子空间 $m=${pairIdx}$ ($\\theta_${pairIdx}=${theta}$)`}
        size={12}
      />

      <line
        x1={CX - R_CIRCLE - 14}
        y1={CY}
        x2={CX + R_CIRCLE + 14}
        y2={CY}
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      <line
        x1={CX}
        y1={CY - R_CIRCLE - 14}
        x2={CX}
        y2={CY + R_CIRCLE + 14}
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      <circle
        cx={CX}
        cy={CY}
        r={R_CIRCLE}
        fill="var(--wisp-bg)"
        stroke="var(--wisp-muted)"
        strokeWidth={1.1}
        strokeDasharray="4 3"
      />

      {/* Sector wedge between R(t)q and R(j)k */}
      <path
        d={sectorD}
        fill={toneFillVar('done')}
        stroke={toneStrokeVar('done')}
        strokeWidth={1.1}
        opacity={0.78}
      />

      {/* Vectors R(t)q and R(j)k */}
      <FlowPath
        d={`M ${CX} ${CY} L ${qx.toFixed(1)} ${qy.toFixed(1)}`}
        tone="active"
        strokeWidth={2.4}
      />
      <FlowPath
        d={`M ${CX} ${CY} L ${kx.toFixed(1)} ${ky.toFixed(1)}`}
        tone="highlight"
        strokeWidth={2.4}
      />
      <circle cx={CX} cy={CY} r={3.5} fill="var(--wisp-fg)" />

      {/* Vector tip SvgTex labels */}
      <SvgTex
        x={qlx}
        y={qly}
        width={76}
        height={22}
        tex={`\\mathbf{R}(${tPos})q`}
        tone="active"
        size={12}
      />
      <SvgTex
        x={klx}
        y={kly}
        width={76}
        height={22}
        tex={`\\mathbf{R}(${jPos})k`}
        tone="highlight"
        size={12}
      />

      {/* Bottom angle & invariant readout via SvgTex */}
      <SvgTex
        x={CX}
        y={276}
        width={264}
        height={22}
        tex={`(j-t)\\theta_${pairIdx}=${((jPos - tPos) * theta).toFixed(decimals)}\\;\\text{rad},\\; \\langle\\cdot\\rangle=${dotVal.toFixed(4)}`}
        tone="done"
        size={11.5}
      />

      {/* Right Top: Clickable Frequency Dimension Bars */}
      <SvgTex
        x={316}
        y={16}
        width={280}
        height={22}
        anchor="start"
        text="频率子空间 $\theta_m$（点击切换）"
        size={12}
      />

      {THETAS.map((th, idx) => {
        const ry = 36 + idx * 31;
        const isSel = idx === pairIdx;
        const qPhase = (tPos * th) % (2 * Math.PI);
        const barRatio = Math.max(0.05, qPhase / (2 * Math.PI));
        const tone: AnyTone = isSel ? 'done' : 'active';
        const dDec = th < 0.01 ? 3 : 2;

        return (
          <InteractiveCell
            key={`freq-${idx}`}
            label={`选择频率通道对 ${idx}，角速度 ${th}`}
            active={isSel}
            onActivate={() => onSelectPair(idx)}
          >
            <rect
              x={316}
              y={ry}
              width={368}
              height={25}
              rx={3}
              fill={isSel ? toneFillVar('done') : 'var(--wisp-bg)'}
              stroke={isSel ? toneStrokeVar('done') : 'var(--wisp-border)'}
              strokeWidth={isSel ? 1.6 : 1}
            />
            <SvgTex
              x={326}
              y={ry + 12.5}
              width={116}
              height={20}
              anchor="start"
              tex={`m=${idx},\\;\\theta_${idx}=${th}`}
              tone={isSel ? 'done' : undefined}
              size={11.5}
            />

            <rect
              x={458}
              y={ry + 7.5}
              width={106}
              height={10}
              rx={2}
              fill="var(--wisp-surface)"
              stroke="var(--wisp-border)"
              strokeWidth={0.8}
            />
            <rect
              x={458}
              y={ry + 7.5}
              width={Math.round(106 * barRatio)}
              height={10}
              rx={2}
              fill={toneFillVar(tone)}
              stroke={toneStrokeVar(tone)}
              strokeWidth={1}
            />

            <SvgTex
              x={674}
              y={ry + 12.5}
              width={100}
              height={20}
              anchor="end"
              tex={`(j-t)\\theta_${idx}=${((jPos - tPos) * th).toFixed(dDec)}`}
              tone={isSel ? 'done' : undefined}
              muted={!isSel}
              size={11.5}
            />
          </InteractiveCell>
        );
      })}

      {/* Right Bottom: NeoX Half-Split vs GPT-J Interleaved Pairing */}
      <SvgTex
        x={316}
        y={178}
        width={350}
        height={22}
        anchor="start"
        text={
          layoutMode === 'neox'
            ? 'NeoX 半分配对 $(x_i, x_{i+4})$'
            : 'GPT-J 交错配对 $(x_{2i}, x_{2i+1})$'
        }
        size={12}
      />

      {pairs.map(([a, b], idx) => {
        const ax = 324 + a * 45 + 19;
        const bx = 324 + b * 45 + 19;
        const midX = (ax + bx) / 2;
        const archH = layoutMode === 'neox' ? 34 + idx * 5 : 22;
        const isSel = idx === pairIdx;
        return (
          <g key={`arc-${idx}`} opacity={isSel ? 1 : 0.35}>
            <path
              d={`M ${ax} 248 Q ${midX} ${248 - archH}, ${bx} 248`}
              fill="none"
              stroke={toneStrokeVar(isSel ? 'done' : 'active')}
              strokeWidth={isSel ? 2.2 : 1.2}
              strokeDasharray={isSel ? undefined : '3 2'}
            />
          </g>
        );
      })}

      {Array.from({ length: 8 }, (_, ch) => {
        const cx = 324 + ch * 45;
        const inActive = ch === activePair[0] || ch === activePair[1];
        const belongsToIdx = pairs.findIndex(([a, b]) => a === ch || b === ch);
        return (
          <InteractiveCell
            key={`ch-${ch}`}
            label={`通道 x${ch}，属于配对 ${belongsToIdx}`}
            active={inActive}
            onActivate={() => {
              if (belongsToIdx >= 0) onSelectPair(belongsToIdx);
            }}
          >
            <rect
              x={cx}
              y={250}
              width={38}
              height={28}
              rx={3}
              fill={inActive ? toneFillVar('done') : 'var(--wisp-bg)'}
              stroke={inActive ? toneStrokeVar('done') : 'var(--wisp-border)'}
              strokeWidth={inActive ? 1.8 : 1}
            />
            <SvgTex
              x={cx + 19}
              y={264}
              width={34}
              height={20}
              tex={`x_${ch}`}
              tone={inActive ? 'done' : undefined}
              size={12}
            />
          </InteractiveCell>
        );
      })}
    </SvgStage>
  );
}
