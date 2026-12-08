import { useMemo, useRef, useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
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

export type SoftmaxAlgoMode = 'online' | 'standard';

export interface OnlineSoftmaxState {
  stepIndex: number;
  formulaTex: string;
  k0Tone: AnyTone;
  k1Tone: AnyTone;
  outHbmTone: AnyTone;
  tileTitle: string;
  tileTone: AnyTone;
  tileValues: (number | null)[][];
  tileColLabels: string[];
  tileSelected: ReadonlySet<string>;
  statsValues: (number | null)[][];
  statsTone: AnyTone;
  statsSelected: ReadonlySet<string>;
  accTitle: string;
  accTone: AnyTone;
  accValues: (number | null)[][];
  accSelected: ReadonlySet<string>;
  focusTarget: 'tile' | 'stats' | 'acc';
  focusLabel: string;
  phaseText: string;
  peakSramText: string;
  rescaleText: string;
  accuracyText: string;
}

const S0_TILE = [
  [1.0, 3.0],
  [4.0, 2.0],
];
const S1_TILE = [
  [5.0, 2.0],
  [1.0, 2.0],
];
const S2_TILE = [
  [4.0, 3.0],
  [6.0, 1.0],
];
const P_FINAL_TILE = [
  [0.216, 0.079],
  [0.844, 0.006],
];

const STATS_B0 = [
  [3.0, 1.0, 1.135],
  [4.0, 1.0, 1.135],
];
const STATS_B1 = [
  [5.0, 0.135, 1.203],
  [4.0, 1.0, 1.32],
];
const STATS_B2 = [
  [5.0, 1.0, 1.706],
  [6.0, 0.135, 1.185],
];

const O_B0 = [
  [0.135, 2.0],
  [1.0, 0.271],
];
const O_B2 = [
  [2.437, 1.599],
  [1.1, 0.862],
];
const O_FINAL = [
  [1.428, 1.349],
  [0.833, 0.653],
];

const ALL_2X2 = new Set(['0,0', '0,1', '1,0', '1,1']);
const ROW0_2X2 = new Set(['0,0', '0,1']);
const STAT_M_ALPHA = new Set(['0,0', '0,1', '1,0', '1,1']);
const STAT_ROW0_MA = new Set(['0,0', '0,1']);
const STAT_L_COL = new Set(['0,2', '1,2']);

export function buildOnlineSoftmaxSteps(): Step<OnlineSoftmaxState>[] {
  assertMaxHues(['active', 'done', 'error']);

  return [
    {
      label: 'Block 0 初始统计',
      state: {
        stepIndex: 0,
        formulaTex:
          '$S^{(0)} = [[1,3],[4,2]] \\implies m^{(0)}=[3,4],\\; \\ell^{(0)}=[1.135,1.135],\\; \\tilde{O}^{(0)}$',
        k0Tone: 'active',
        k1Tone: 'mask',
        outHbmTone: 'mask',
        tileTitle: 'Block 0 得分 $S^{(0)}$',
        tileTone: 'active',
        tileValues: S0_TILE,
        tileColLabels: ['$k_0$', '$k_1$'],
        tileSelected: ALL_2X2,
        statsValues: STATS_B0,
        statsTone: 'active',
        statsSelected: STAT_M_ALPHA,
        accTitle: '唯一 $\\tilde{O}^{(0)}$ (片上)',
        accTone: 'done',
        accValues: O_B0,
        accSelected: ALL_2X2,
        focusTarget: 'tile',
        focusLabel: 'Block 0 入片上',
        phaseText: '1/4 Block 0 初始统计',
        peakSramText: '$2\\times 2$ 分块驻留',
        rescaleText: '$m^{(0)}=[3.0, 4.0]$',
        accuracyText: '零 HBM 中间矩阵',
      },
      caption:
        '载入第 0 块 $K^{(0)}, V^{(0)}$ 到片上 SRAM，算出局部得分 $S^{(0)}=[[1,3],[4,2]]$、行最大值 $m^{(0)}=[3,4]$ 与局部指数和 $\\ell^{(0)}=[1.135,1.135]$，写入唯一累加器 $\\tilde{O}^{(0)}$。',
    },
    {
      label: 'Block 1 行 0 重缩放',
      state: {
        stepIndex: 1,
        formulaTex:
          '$m_0: 3\\to 5 \\implies \\alpha_0 = e^{m_{\\text{old}}-m_{\\text{new}}} = e^{3-5} = 0.135$',
        k0Tone: 'visited',
        k1Tone: 'active',
        outHbmTone: 'mask',
        tileTitle: 'Block 1 覆盖 $S^{(1)}$',
        tileTone: 'active',
        tileValues: S1_TILE,
        tileColLabels: ['$k_2$', '$k_3$'],
        tileSelected: ROW0_2X2,
        statsValues: STATS_B1,
        statsTone: 'active',
        statsSelected: STAT_ROW0_MA,
        accTitle: '唯一 $\\tilde{O}$ (重缩放)',
        accTone: 'done',
        accValues: O_B0,
        accSelected: ROW0_2X2,
        focusTarget: 'stats',
        focusLabel: '$\\alpha = e^{m_{\\text{old}}-m_{\\text{new}}}$',
        phaseText: '2/4 Block 1 重缩放',
        peakSramText: '原地覆盖 Tile 缓冲',
        rescaleText: '$\\alpha=[0.135, 1.0]$',
        accuracyText: '$r_0$ 最大值 $3\\to 5$',
      },
      caption:
        '换入第 1 块 $K^{(1)}, V^{(1)}$ 覆盖分块缓冲，第 0 行最大值从 $3$ 跃升至 $5$，求得衰减因子 $\\alpha_0 = e^{m_{\\text{old}}-m_{\\text{new}}} = e^{3-5}=0.135$ 并就地重缩放 $\\tilde{O}_0$。',
    },
    {
      label: 'Block 2 行 1 重缩放',
      state: {
        stepIndex: 2,
        formulaTex: '$m_1: 4\\to 6 \\implies \\alpha_1 = e^{4-6} = 0.135,\\; \\ell=[1.706,1.185]$',
        k0Tone: 'visited',
        k1Tone: 'active',
        outHbmTone: 'mask',
        tileTitle: 'Block 2 覆盖 $S^{(2)}$',
        tileTone: 'active',
        tileValues: S2_TILE,
        tileColLabels: ['$k_4$', '$k_5$'],
        tileSelected: ALL_2X2,
        statsValues: STATS_B2,
        statsTone: 'done',
        statsSelected: STAT_M_ALPHA,
        accTitle: '唯一 $\\tilde{O}$ (就地累加)',
        accTone: 'done',
        accValues: O_B2,
        accSelected: ALL_2X2,
        focusTarget: 'acc',
        focusLabel: '就地覆盖 $\\tilde{O}$',
        phaseText: '3/4 Block 2 重缩放',
        peakSramText: '无额外 $\\tilde{O}$ 副本',
        rescaleText: '$\\ell=[1.706, 1.185]$',
        accuracyText: '$r_1$ 最大值 $4\\to 6$',
      },
      caption:
        '换入第 2 块 $K^{(2)}, V^{(2)}$，第 1 行最大值从 $4$ 跃升至 $6$（$\\alpha_1=e^{4-6}=0.135$），片上唯一累加器 $\\tilde{O}$ 就地重缩放并汇入新块贡献。',
    },
    {
      label: '尾声归一写回',
      state: {
        stepIndex: 3,
        formulaTex: '$O = \\tilde{O} / \\ell \\;\\longrightarrow\\; \\text{仅 1 次写回 HBM}$',
        k0Tone: 'visited',
        k1Tone: 'visited',
        outHbmTone: 'done',
        tileTitle: '分块生命周期结束',
        tileTone: 'neutral',
        tileValues: P_FINAL_TILE,
        tileColLabels: ['$k_4$', '$k_5$'],
        tileSelected: new Set(),
        statsValues: STATS_B2,
        statsTone: 'done',
        statsSelected: STAT_L_COL,
        accTitle: '最终 $O = \\tilde{O} / \\ell$',
        accTone: 'done',
        accValues: O_FINAL,
        accSelected: ALL_2X2,
        focusTarget: 'acc',
        focusLabel: '1 次写回 HBM',
        phaseText: '4/4 归一写回',
        peakSramText: 'HBM 读写 $\\Theta(Nd)$',
        rescaleText: '$O = \\tilde{O} / \\ell$',
        accuracyText: '单次写回 HBM',
      },
      caption:
        '遍历全部 K/V 分块后，片上将唯一累加器 $\\tilde{O}$ 一次性除以 $\\ell=[1.706, 1.185]$，把最终输出 $O$ 单次写回 HBM。',
    },
  ];
}

type PhaseKey = '0' | '1' | '2' | '3';

export default function OnlineSoftmaxInteractive({
  title = '图 2：Online Softmax 片上单一累加器就地重缩放流程',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);
  const figureRef = useRef<HTMLElement>(null);
  const [algoMode, setAlgoMode] = useState<SoftmaxAlgoMode>('online');
  const [phaseIdx, setPhaseIdx] = useState<number>(1); // default Block 1 so e^{m_old - m_new} is immediately visible
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${algoMode}-${phaseIdx}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying ? () => setPhaseIdx((prev) => (prev + 1) % 4) : undefined,
  });

  const caption = useMemo(() => {
    if (algoMode === 'standard') {
      switch (phaseIdx) {
        case 0:
          return '标准 Softmax（Block 0）：Kernel 1 算出部分得分后仍须凑齐完整 $[N, N]$ 矩阵 $S$ 写回慢速 HBM，片上无法提前归一化。';
        case 1:
          return '标准 Softmax（Block 1）：Kernel 2 从 HBM 重读整份 $[N, N]$ 矩阵 $S$，跨整行求全局最大值 $m$ 与分母 $\\ell$。';
        case 2:
          return '标准 Softmax（Block 2）：Kernel 2 把 $[N, N]$ 概率矩阵 $P$ 再次写回 HBM，Kernel 3 再重读 $P$ 与 $V$ 相乘。';
        case 3:
        default:
          return '标准 Softmax（归一写回）：累计 HBM 往返流量高达 $\\Theta(Nd + N^2)$，片外带宽远早于算力触顶。';
      }
    }
    switch (phaseIdx) {
      case 0:
        return 'Online Softmax（Block 0）：慢速通道载入 $K^{(0)}, V^{(0)}$，片上算出 $m^{(0)}=[3, 4]$、$\\ell^{(0)}=[1.135, 1.135]$ 与初始累加器 $\\tilde{O}^{(0)}$。';
      case 1:
        return 'Online Softmax（Block 1）：第 0 行最大值从 $3$ 跃升至 $5$，立即算出重缩放因子 $\\alpha_0 = e^{m_{\\text{old}}-m_{\\text{new}}} = e^{3-5}=0.135$，就地缩放旧累加器并加上新块贡献。';
      case 2:
        return 'Online Softmax（Block 2）：换入新块原地覆盖片上得分缓冲，第 1 行最大值由 $4$ 跃升至 $6$（$\\alpha_1 = e^{4-6}=0.135$），全程零 HBM 中间写回。';
      case 3:
      default:
        return 'Online Softmax（尾声归一）：遍历完毕后一次性除以 $\\ell^{(2)}=[1.706, 1.185]$ 得到最终 $O$ 并单次写回 HBM，流量仅 $\\Theta(Nd)$。';
    }
  }, [algoMode, phaseIdx]);

  return (
    <InteractiveFigure
      title={title}
      label="HBM 慢速总线与片上 SRAM 快速通路的 Online Softmax 原地重缩放舞台"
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
        setAlgoMode('online');
        setPhaseIdx(1);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 Softmax 实现路径"
          value={algoMode}
          onChange={(nextMode) => {
            setTourPlaying(false);
            if (nextMode === algoMode) seq.restart();
            else setAlgoMode(nextMode);
          }}
          options={[
            { id: 'online', label: 'Online Softmax' },
            { id: 'standard', label: '标准 Softmax' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented<PhaseKey>
              ariaLabel="选择分块计算阶段"
              value={String(phaseIdx) as PhaseKey}
              onChange={(k) => {
                setTourPlaying(false);
                const next = Number(k);
                if (next === phaseIdx) seq.restart();
                else setPhaseIdx(next);
              }}
              options={[
                { id: '0', label: 'Block 0' },
                { id: '1', label: 'Block 1' },
                { id: '2', label: 'Block 2' },
                { id: '3', label: '归一' },
              ]}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-tl-bar__hint">
              {algoMode === 'online'
                ? '点击 Block 0 / 1 / 2 / 归一 观察片上累加器重缩放'
                : '对比标准三趟 Kernel 往返 HBM 写回 N×N 中间矩阵'}
            </span>
          </div>
        </div>
      }
      caption={caption}
    >
      <OnlineSoftmaxSvg algoMode={algoMode} phaseIdx={phaseIdx} beat={seq.beat} />
    </InteractiveFigure>
  );
}

function OnlineSoftmaxSvg({
  algoMode,
  phaseIdx,
  beat,
}: {
  algoMode: SoftmaxAlgoMode;
  phaseIdx: number;
  beat: number;
}) {
  const { hatch } = useSvgDefs();
  const isStandard = algoMode === 'standard';

  const curM0 = phaseIdx === 0 ? 3.0 : 5.0;
  const curAlpha0 = phaseIdx === 1 ? 0.135 : 1.0;
  const curL0 = phaseIdx === 0 ? 1.135 : phaseIdx === 1 ? 1.203 : 1.706;
  const curO0 = phaseIdx === 0 ? 2.0 : phaseIdx === 1 ? 2.017 : phaseIdx === 2 ? 2.437 : 1.428;
  const oldOScaled0 = phaseIdx === 0 ? 2.0 : phaseIdx === 1 ? 0.27 : phaseIdx === 2 ? 2.017 : 1.182;
  const newOContrib0 = phaseIdx === 0 ? 0 : phaseIdx === 1 ? 1.747 : phaseIdx === 2 ? 0.42 : 0.246;

  const curM1 = phaseIdx <= 1 ? 4.0 : 6.0;
  const curAlpha1 = phaseIdx === 2 ? 0.135 : 1.0;
  const curL1 = phaseIdx === 0 ? 1.135 : phaseIdx === 1 ? 1.32 : 1.185;
  const curO1 = phaseIdx === 0 ? 1.0 : phaseIdx === 1 ? 1.1 : phaseIdx === 2 ? 1.599 : 1.349;
  const oldOScaled1 = phaseIdx === 0 ? 1.0 : phaseIdx === 1 ? 1.0 : phaseIdx === 2 ? 0.149 : 0.126;
  const newOContrib1 = phaseIdx === 0 ? 0 : phaseIdx === 1 ? 0.1 : phaseIdx === 2 ? 1.45 : 1.223;

  const loadB0 = !isStandard && phaseIdx === 0;
  const loadB1 = !isStandard && phaseIdx === 1;
  const loadB2 = !isStandard && phaseIdx === 2;
  const writeOut = phaseIdx === 3;

  const activeTile =
    phaseIdx === 0 ? S0_TILE : phaseIdx === 1 ? S1_TILE : phaseIdx === 2 ? S2_TILE : P_FINAL_TILE;

  return (
    <SvgStage
      width={700}
      height={310}
      ariaLabel="HBM 慢速总线与片上 SRAM 快速通路的 Online Softmax 逐块重缩放阶段舞台"
    >
      {/* Left Zone: HBM Global Memory (clean stack, no heavy outer box) */}
      <text x={16} y={20} className="wisp-svg-title">
        HBM 显存
      </text>

      {[
        {
          y: 36,
          tex: 'Q_{0:2}',
          tone: 'active' as const,
          act: true,
          hat: false,
        },
        {
          y: 72,
          tex: 'K^{(0)}, V^{(0)}',
          tone: loadB0 || isStandard ? ('active' as const) : ('neutral' as const),
          act: loadB0 || (isStandard && phaseIdx === 0),
          hat: false,
        },
        {
          y: 108,
          tex: 'K^{(1)}, V^{(1)}',
          tone: loadB1 || isStandard ? ('active' as const) : ('neutral' as const),
          act: loadB1 || (isStandard && phaseIdx === 1),
          hat: false,
        },
        {
          y: 144,
          tex: 'K^{(2)}, V^{(2)}',
          tone: loadB2 || isStandard ? ('active' as const) : ('neutral' as const),
          act: loadB2 || (isStandard && phaseIdx === 2),
          hat: false,
        },
        {
          y: 180,
          tex: isStandard ? 'S, P \\in \\mathbb{R}^{N\\times N}' : 'O\\;(\\text{仅写 1 次})',
          tone: isStandard
            ? ('error' as const)
            : writeOut
              ? ('done' as const)
              : ('neutral' as const),
          act: isStandard || writeOut,
          hat: isStandard,
        },
      ].map((slot, idx) => (
        <g key={`hbm-${idx}`} className="wisp-svg-fade" opacity={slot.act || slot.hat ? 1 : 0.45}>
          {slot.act && beat === 0 && (
            <rect
              x={13.5}
              y={slot.y - 2.5}
              width={141}
              height={33}
              rx={4.5}
              fill="none"
              stroke={toneStrokeVar(slot.tone)}
              strokeWidth={1.8}
              className="wisp-svg-pulse"
              pointerEvents="none"
            />
          )}
          <rect
            x={16}
            y={slot.y}
            width={136}
            height={28}
            rx={3}
            fill={slot.hat ? hatch(slot.tone) : toneFillVar(slot.tone)}
            stroke={toneStrokeVar(slot.tone)}
            strokeWidth={slot.act ? 1.6 : 1}
            strokeDasharray={!slot.act && !slot.hat ? '3 2' : undefined}
          />
          <SvgTex
            x={84}
            y={slot.y + 14}
            width={126}
            height={22}
            tex={slot.tex}
            tone={slot.tone}
            size={11.5}
          />
        </g>
      ))}

      {/* Middle Bus: HBM <-> SRAM FlowPaths */}
      <FlowPath
        d="M 152 86 L 216 86"
        tone="active"
        flow={(loadB0 || (isStandard && phaseIdx === 0)) && beat >= 0}
        dimmed={!loadB0 && !(isStandard && phaseIdx === 0)}
        speed="slow"
        strokeWidth={2}
      />
      <FlowPath
        d="M 152 122 L 216 122"
        tone="active"
        flow={(loadB1 || (isStandard && phaseIdx === 1)) && beat >= 0}
        dimmed={!loadB1 && !(isStandard && phaseIdx === 1)}
        speed="slow"
        strokeWidth={2}
      />
      <FlowPath
        d="M 152 158 L 216 158"
        tone="active"
        flow={(loadB2 || (isStandard && phaseIdx === 2)) && beat >= 0}
        dimmed={!loadB2 && !(isStandard && phaseIdx === 2)}
        speed="slow"
        strokeWidth={2}
      />
      <FlowPath
        d="M 216 194 L 152 194"
        tone={isStandard ? 'error' : 'done'}
        flow={(isStandard ? phaseIdx <= 2 : writeOut) && beat >= 3}
        dimmed={(!isStandard && !writeOut) || beat < 3}
        arrowStart={isStandard}
        arrowEnd
        speed="slow"
        strokeWidth={2.2}
      />

      {/* Right Zone: On-chip SRAM */}
      <text x={222} y={20} className="wisp-svg-title">
        片上 SRAM
      </text>
      <SvgTex
        x={684}
        y={16}
        width={370}
        height={22}
        anchor="end"
        tex={
          isStandard
            ? '\\text{三趟写回 } N\\times N\\;\\text{中间矩阵}'
            : '\\alpha = e^{m_{\\text{old}}-m_{\\text{new}}},\\quad \\tilde{O} \\leftarrow \\alpha\\tilde{O} + \\tilde{P}V'
        }
        tone={isStandard ? 'error' : 'done'}
        size={12}
      />

      {/* Tile 2x2 matrix inside SRAM */}
      <SvgTex
        x={272}
        y={42}
        width={96}
        height={22}
        tex={phaseIdx <= 2 ? `S^{(${phaseIdx})}` : 'P\\;(\\text{尾声})'}
        tone="active"
        size={12}
      />
      {activeTile.map((row, ri) =>
        row.map((val, ci) => (
          <g
            key={`tile-${ri}-${ci}`}
            className="wisp-svg-fade"
            opacity={phaseIdx === 3 ? 0.4 : beat >= 1 ? 1 : 0.55}
          >
            <rect
              x={226 + ci * 48}
              y={58 + ri * 40}
              width={42}
              height={32}
              rx={3}
              fill={toneFillVar('active')}
              stroke={toneStrokeVar('active')}
              strokeWidth={beat === 1 && phaseIdx <= 2 ? 1.6 : 1}
            />
            <text
              x={247 + ci * 48}
              y={78 + ri * 40}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill="var(--wisp-fg)"
            >
              {val.toFixed(phaseIdx === 3 ? 2 : 1)}
            </text>
          </g>
        )),
      )}

      {/* On-chip FlowPaths */}
      <FlowPath
        d="M 322 98 L 354 98"
        tone="active"
        flow={phaseIdx <= 2 && beat >= 1}
        dimmed={beat < 1}
        speed="fast"
        strokeWidth={2}
      />
      <FlowPath
        d="M 498 118 L 530 118"
        tone="done"
        flow={phaseIdx >= 1 && beat >= 2}
        dimmed={beat < 2}
        speed="fast"
        strokeWidth={2}
      />

      {/* Middle inside SRAM: (m, alpha, l) bars */}
      <SvgTex
        x={426}
        y={42}
        width={136}
        height={22}
        tex="(m,\; e^{m_{\text{old}}-m_{\text{new}}},\; \ell)"
        size={11.5}
      />
      {[
        { row: 'r_0', y: 58, m: curM0, alpha: curAlpha0, l: curL0, rescaled: phaseIdx === 1 },
        { row: 'r_1', y: 144, m: curM1, alpha: curAlpha1, l: curL1, rescaled: phaseIdx === 2 },
      ].map((st) => (
        <g key={st.row} className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.55}>
          <SvgTex
            x={360}
            y={st.y + 10}
            width={130}
            height={18}
            anchor="start"
            tex={`${st.row}:\\; m=${st.m.toFixed(1)},\\; \\ell=${st.l.toFixed(2)}`}
            tone={st.rescaled ? 'done' : undefined}
            size={11}
          />
          <rect
            x={360}
            y={st.y + 22}
            width={130}
            height={10}
            rx={2}
            fill="var(--wisp-surface)"
            stroke="var(--wisp-border)"
            strokeWidth={0.8}
          />
          <rect
            x={360}
            y={st.y + 22}
            width={Math.round((st.m / 6.0) * 130)}
            height={10}
            rx={2}
            fill={toneFillVar('active')}
            stroke={toneStrokeVar('active')}
            strokeWidth={1}
          />

          <SvgTex
            x={360}
            y={st.y + 46}
            width={136}
            height={18}
            anchor="start"
            tex={`e^{m_{\\text{old}}-m_{\\text{new}}}=${st.alpha.toFixed(3)}`}
            tone={st.alpha < 1 ? 'error' : undefined}
            muted={st.alpha >= 1}
            size={11}
          />
          <rect
            x={360}
            y={st.y + 58}
            width={130}
            height={10}
            rx={2}
            fill="var(--wisp-surface)"
            stroke="var(--wisp-border)"
            strokeWidth={0.8}
          />
          <rect
            x={360}
            y={st.y + 58}
            width={Math.max(4, Math.round(st.alpha * 130))}
            height={10}
            rx={2}
            fill={toneFillVar(st.alpha < 1 ? 'error' : 'done')}
            stroke={toneStrokeVar(st.alpha < 1 ? 'error' : 'done')}
            strokeWidth={1}
          />
        </g>
      ))}

      {/* Right inside SRAM: Unique Accumulator O_tilde */}
      <SvgTex
        x={610}
        y={42}
        width={130}
        height={22}
        tex={phaseIdx === 3 ? 'O = \\tilde{O} / \\ell' : '\\text{唯一累加器 } \\tilde{O}'}
        tone="done"
        size={12}
      />
      {[
        { row: 'r_0', y: 64, total: curO0, oldPart: oldOScaled0, newPart: newOContrib0 },
        { row: 'r_1', y: 150, total: curO1, oldPart: oldOScaled1, newPart: newOContrib1 },
      ].map((oBar) => {
        const oldW = Math.max(4, Math.round((oBar.oldPart / 2.6) * 144));
        const newW = Math.round((oBar.newPart / 2.6) * 144);
        return (
          <g key={`obar-${oBar.row}`} className="wisp-svg-fade" opacity={beat >= 3 ? 1 : 0.55}>
            <SvgTex
              x={536}
              y={oBar.y + 10}
              width={140}
              height={18}
              anchor="start"
              tex={`${oBar.row}:\\; ${oBar.total.toFixed(3)}`}
              size={11.5}
            />
            {beat === 3 && (
              <rect
                x={533.5}
                y={oBar.y + 19.5}
                width={149}
                height={29}
                rx={4.5}
                fill="none"
                stroke={toneStrokeVar('done')}
                strokeWidth={1.7}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={536}
              y={oBar.y + 22}
              width={144}
              height={24}
              rx={3}
              fill="var(--wisp-surface)"
              stroke="var(--wisp-border)"
              strokeWidth={0.8}
            />
            <rect
              x={536}
              y={oBar.y + 22}
              width={oldW}
              height={24}
              rx={2}
              fill={toneFillVar('active')}
              stroke={toneStrokeVar('active')}
              strokeWidth={1}
            />
            {newW > 0 && (
              <rect
                x={536 + oldW}
                y={oBar.y + 22}
                width={newW}
                height={24}
                rx={2}
                fill={toneFillVar('done')}
                stroke={toneStrokeVar('done')}
                strokeWidth={1}
              />
            )}
          </g>
        );
      })}

      {/* Bottom Legend + single VisualBar */}
      <SvgLegend
        x={16}
        y={246}
        itemGap={132}
        items={[
          { label: 'α·旧累加值', tone: 'active' },
          { label: '新块贡献 / 写回', tone: 'done' },
          { label: 'N×N 往返 / 衰减', tone: 'error', hatched: isStandard },
        ]}
      />
      <VisualBar
        x={16}
        y={276}
        labelWidth={88}
        maxWidth={410}
        ratio={isStandard ? 1.0 : 0.25}
        label="HBM 往返量"
        valueText={isStandard ? 'Θ(Nd + N²) 带宽墙' : 'Θ(Nd) 省 75%+'}
        tone={isStandard ? 'error' : 'done'}
        hatched={isStandard}
      />
    </SvgStage>
  );
}
