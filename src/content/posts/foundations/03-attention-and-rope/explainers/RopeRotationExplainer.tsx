import { useMemo, useState } from 'react';
import { RichText, type Step } from 'astro-wisp/explainers';
import { Circle, Coordinates, Polygon, Vector } from 'mafs';
import {
  AnimatedNumber,
  LabExplainer,
  MafsCanvas,
  MafsTex,
  Slider,
  SlotStrip,
  StageBlock,
  StatStrip,
  assertMaxHues,
  toneStrokeVar,
} from '@/explainers/kit';

export interface RopeRotationState {
  delta: number;
  dist: number;
  m: number;
  n: number;
  dotVal: number;
  formulaTex: string;
}

const THETAS = [1.0, 0.1, 0.01, 0.001] as const;
const Q_B = [1.2, -0.4, 0.8, 0.3, -0.6, 1.1, 0.2, -0.5] as const;
const K_B = [-0.5, 0.9, 0.4, -1.1, 0.7, 0.2, -0.8, 0.6] as const;

const Q_BASE_RAD = (20 * Math.PI) / 180;
const K_BASE_RAD = (55 * Math.PI) / 180;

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

function rad2vec(rad: number, radius = 1): [number, number] {
  return [radius * Math.cos(rad), radius * Math.sin(rad)];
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
  title = '图 2：RoPE 二维旋转相对不变性、频谱速度衰减与通道配对模式',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'highlight', 'done']);
  const [delta, setDelta] = useState(2);
  const [dist, setDist] = useState(3);

  const m = delta;
  const n = delta + dist;
  const dotVal = useMemo(() => compute8dRopeDot(dist), [dist]);

  const qAng = Q_BASE_RAD + m * THETAS[0];
  const kAng = K_BASE_RAD + n * THETAS[0];
  const qVec = rad2vec(qAng, 0.96);
  const kVec = rad2vec(kAng, 0.96);
  const qLbl = rad2vec(qAng, 1.15);
  const kLbl = rad2vec(kAng, 1.15);

  const sectorPoints = useMemo(() => {
    const pts: [number, number][] = [[0, 0]];
    const span = kAng - qAng;
    const steps = 20;
    for (let i = 0; i <= steps; i++) {
      pts.push(rad2vec(qAng + (span * i) / steps, 0.45));
    }
    return pts;
  }, [qAng, kAng]);

  const formulaTex = `$m=${m},\\; n=${n},\\; d=n-m=${dist} \\;\\Longrightarrow\\; \\langle R_{${m}}q,\\, R_{${n}}k \\rangle = ${dotVal.toFixed(6)}$`;
  const caption = `当前绝对位置 $m=${m},\\; n=${n}$（整体平移 $\\Delta=${delta}$），相对距离 $d=${dist}$。拖动整体平移 $\\Delta$ 时，$R_m q$、$R_n k$ 与相对扇形在单位圆上同步旋转，夹角与全 8 维点积（$${dotVal.toFixed(6)}$）保持不变；右侧四个频段对照 $\\theta_i = 1.0 \\to 0.001\\;\\text{rad/tok}$ 的多尺度衰减。`;

  return (
    <LabExplainer
      title={title}
      label="RoPE 二维旋转几何与多频衰减交互"
      formula={formulaTex}
      caption={caption}
      onReset={() => {
        setDelta(2);
        setDist(3);
      }}
      controls={
        <>
          <Slider
            label="整体平移 Δ"
            min={0}
            max={20}
            step={1}
            value={delta}
            valueText={`Δ=${delta} (m=${m})`}
            onChange={setDelta}
          />
          <Slider
            label="相对距离 d"
            min={0}
            max={8}
            step={1}
            value={dist}
            valueText={`d=${dist} (n=${n})`}
            onChange={setDist}
          />
        </>
      }
    >
      <div className="wisp-grid-2">
        <StageBlock title={`第 0 对子空间 ($m=${m},\\;n=${n},\\;d=${dist}$)`} tone="active">
          <MafsCanvas
            height={250}
            viewBox={{ x: [-1.4, 1.4], y: [-1.35, 1.35] }}
            ariaLabel="RoPE 单位圆旋转几何画布"
          >
            <Coordinates.Cartesian xAxis={{ labels: false }} yAxis={{ labels: false }} />
            <Circle center={[0, 0]} radius={1} strokeStyle="dashed" weight={1.2} />
            <Polygon points={sectorPoints} color={toneStrokeVar('done')} fillOpacity={0.22} />
            <Vector tail={[0, 0]} tip={qVec} color={toneStrokeVar('active')} weight={2.5} />
            <Vector tail={[0, 0]} tip={kVec} color={toneStrokeVar('highlight')} weight={2.5} />
            <MafsTex at={qLbl} tex={`R_{${m}} q`} color={toneStrokeVar('active')} />
            <MafsTex at={kLbl} tex={`R_{${n}} k`} color={toneStrokeVar('highlight')} />
          </MafsCanvas>
        </StageBlock>

        <div className="wisp-step-body">
          <StageBlock title="4 频段旋转速度 ($\theta_i = 10^{-i}\;\text{rad/tok}$)" tone="neutral">
            <div className="wisp-grid-2">
              {THETAS.map((theta, idx) => (
                <div key={theta} className="wisp-slot" data-tone={idx === 0 ? 'active' : 'neutral'}>
                  <div className="wisp-slot__label">
                    <RichText text={`$\\theta_${idx} = ${theta}$`} />
                  </div>
                  <div className="wisp-slot__val">
                    <AnimatedNumber
                      value={m * theta}
                      format={{
                        minimumFractionDigits: theta < 0.01 ? 3 : 2,
                        maximumFractionDigits: theta < 0.01 ? 3 : 2,
                      }}
                    />{' '}
                    rad
                  </div>
                  <div className="wisp-slot__sub">
                    差角 {(dist * theta).toFixed(theta < 0.01 ? 3 : 2)} rad
                  </div>
                </div>
              ))}
            </div>
          </StageBlock>

          <SlotStrip
            title="两种等效通道配对布局"
            columns={2}
            items={[
              {
                id: 'neox',
                label: 'NeoX 配对 (vLLM 默认)',
                value: '[0..d/2) ↔ [d/2..d)',
                sublabel: '前半 i 与后半 i+d/2 组合',
                tone: 'active',
                active: true,
              },
              {
                id: 'gptj',
                label: 'GPT-J / DeepSeek 复数',
                value: '(0,1), (2,3), (4,5), (6,7)',
                sublabel: '相邻 (2i, 2i+1) · V4 尾切片',
                tone: 'highlight',
                active: true,
              },
            ]}
          />
        </div>
      </div>

      <StatStrip
        items={[
          { label: '查询位置 $m$', value: m, prefix: 'm = ', decimals: 0, tone: 'active' },
          { label: '键位置 $n$', value: n, prefix: 'n = ', decimals: 0, tone: 'highlight' },
          {
            label: '相对距离 $d = n-m$',
            value: dist,
            suffix: ' tokens',
            decimals: 0,
            tone: 'done',
          },
          { label: '全 8 维点积 (不变量)', value: dotVal, decimals: 6, tone: 'done' },
        ]}
      />
    </LabExplainer>
  );
}
