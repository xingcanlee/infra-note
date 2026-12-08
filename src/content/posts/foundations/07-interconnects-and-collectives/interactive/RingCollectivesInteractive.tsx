import { useMemo, useRef, useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  SvgLegend,
  SvgStage,
  SvgTex,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  usePhaseSequence,
  type AnyTone,
} from '@/interactive/kit';

export interface RingCollectivesState {
  phase: string;
  subStep: string;
  formulaTex: string;
  streaming: boolean;
  arrowTone: AnyTone;
  shards: [number[], number[], number[], number[]];
  fillRatios: [number[], number[], number[], number[]];
  activeIdx: [number, number, number, number];
  doneIndices: [number[], number[], number[], number[]];
  transfers: [string, string, string, string];
  cumLatency: string;
  treeCompare: string;
  bwEfficiency: string;
}

const INIT_SHARDS: readonly [number[], number[], number[], number[]] = [
  [1, 2, 0, 4],
  [3, 1, 2, 0],
  [0, 4, 1, 2],
  [2, 1, 3, 2],
];

const SHARDS_RS_DONE: [number[], number[], number[], number[]] = [
  [1, 8, 4, 6],
  [4, 1, 6, 6],
  [4, 5, 1, 8],
  [6, 6, 4, 2],
];
const SHARDS_AG_MID: [number[], number[], number[], number[]] = [
  [6, 8, 4, 8],
  [6, 8, 6, 6],
  [4, 8, 6, 8],
  [6, 6, 6, 8],
];
const SHARDS_FINAL: [number[], number[], number[], number[]] = [
  [6, 8, 6, 8],
  [6, 8, 6, 8],
  [6, 8, 6, 8],
  [6, 8, 6, 8],
];

export function buildRingCollectivesSteps(): Step<RingCollectivesState>[] {
  assertMaxHues(['active', 'done', 'highlight']);

  return [
    {
      label: '初始分片',
      state: {
        phase: '初始分片',
        subStep: '0 / 6 跳',
        formulaTex: '$T_{\\text{Ring}}(N,S) = 2(N-1)\\alpha + 2\\frac{N-1}{N}S\\beta,\\; N=4$',
        streaming: false,
        arrowTone: 'active',
        shards: INIT_SHARDS.map((r) => [...r]) as [number[], number[], number[], number[]],
        fillRatios: [
          [0.25, 0.25, 0.25, 0.25],
          [0.25, 0.25, 0.25, 0.25],
          [0.25, 0.25, 0.25, 0.25],
          [0.25, 0.25, 0.25, 0.25],
        ],
        activeIdx: [-1, -1, -1, -1],
        doneIndices: [[], [], [], []],
        transfers: ['$c_0: S/4$', '$c_1: S/4$', '$c_2: S/4$', '$c_3: S/4$'],
        cumLatency: '$0$',
        treeCompare: 'Tree: $4\\alpha + 4S\\beta$',
        bwEfficiency: '每卡均分 4 个 $S/4$ 块',
      },
      caption:
        '初始分片：4 张卡各自持有长为 $S$ 的局部梯度向量（$[1,2,0,4]$、$[3,1,2,0]$、$[0,4,1,2]$、$[2,1,3,2]$），均分为 $c_0\\text{–}c_3$ 四个 $S/4$ 微块。',
    },
    {
      label: 'Reduce-Scatter 归约',
      state: {
        phase: 'ReduceScatter',
        subStep: '3 跳累加',
        formulaTex:
          '$t_{\\text{RS}} = 3\\alpha + \\frac{3}{4}S\\beta \\;\\Longrightarrow\\; \\text{每卡持 1 个全和}$',
        streaming: true,
        arrowTone: 'active',
        shards: SHARDS_RS_DONE,
        fillRatios: [
          [0.25, 1, 0.5, 0.75],
          [0.75, 0.25, 1, 0.75],
          [0.5, 0.75, 0.25, 1],
          [1, 0.75, 0.5, 0.25],
        ],
        activeIdx: [1, 2, 3, 0],
        doneIndices: [[1], [2], [3], [0]],
        transfers: ['$c_2 \\to +4$', '$c_3 \\to +6$', '$c_0 \\to +4$', '$c_1 \\to +6$'],
        cumLatency: '$3\\alpha + 0.75S\\beta$',
        treeCompare: 'Tree 前半程 $2\\alpha + 2S\\beta$',
        bwEfficiency: '4 卡各持 1 个全和',
      },
      caption:
        'Reduce-Scatter 归约：经历 $N-1=3$ 跳顺时针接力并与本地分片累加，结束时 $R_0\\text{–}R_3$ 各自收敛出 1 个完整全局和（$c_1=8, c_2=6, c_3=8, c_0=6$）。',
    },
    {
      label: 'AllGather 广播',
      state: {
        phase: 'AllGather',
        subStep: '第 2 跳广播',
        formulaTex:
          '$t_{\\text{AG}} = 2\\alpha + \\frac{2}{4}S\\beta \\;(\\text{纯覆写无加法},\\; 3/4\\text{ 就绪})$',
        streaming: true,
        arrowTone: 'done',
        shards: SHARDS_AG_MID,
        fillRatios: [
          [1, 1, 0.5, 1],
          [1, 1, 1, 0.75],
          [0.5, 1, 1, 1],
          [1, 0.75, 1, 1],
        ],
        activeIdx: [3, 0, 1, 2],
        doneIndices: [
          [0, 1, 3],
          [0, 1, 2],
          [1, 2, 3],
          [2, 3, 0],
        ],
        transfers: ['$c_0=6$', '$c_1=8$', '$c_2=6$', '$c_3=8$'],
        cumLatency: '$5\\alpha + 1.25S\\beta$',
        treeCompare: '无加法纯覆写接力',
        bwEfficiency: '每卡 3/4 分片就绪',
      },
      caption:
        'AllGather 广播：各卡把完整求和分片沿环顺时针推送并直接覆写下游槽位，第 2 跳后每张卡集齐 3 个全局和分片。',
    },
    {
      label: '全局一致收敛',
      state: {
        phase: 'AllReduce 收敛',
        subStep: '6 跳完成',
        formulaTex:
          '$T_{\\text{Ring}} = 6\\alpha + 2\\frac{N-1}{N}S\\beta = 6\\alpha + 1.50S\\beta$',
        streaming: true,
        arrowTone: 'done',
        shards: SHARDS_FINAL,
        fillRatios: [
          [1, 1, 1, 1],
          [1, 1, 1, 1],
          [1, 1, 1, 1],
          [1, 1, 1, 1],
        ],
        activeIdx: [2, 3, 0, 1],
        doneIndices: [
          [0, 1, 2, 3],
          [0, 1, 2, 3],
          [0, 1, 2, 3],
          [0, 1, 2, 3],
        ],
        transfers: ['$c_3=8$', '$c_0=6$', '$c_1=8$', '$c_2=6$'],
        cumLatency: '$6\\alpha + 1.50S\\beta$',
        treeCompare: 'vs Tree $4\\alpha + 4S\\beta$',
        bwEfficiency: '75% ($\\frac{N-1}{N}$) 带宽效率',
      },
      caption:
        '全局一致收敛：第 6 跳补齐每卡最后 1 块分片，4 张卡全部对齐 $[6,8,6,8]$；总带宽流量为 $2\\frac{N-1}{N}S\\beta$，效率稳定在 $75\\%$。',
    },
  ];
}

interface HopLinkTransfer {
  fromRank: number;
  toRank: number;
  chunkIdx: number;
  val: number;
  isAdd: boolean;
}

interface RingHopSnapshot {
  hop: number;
  shards: number[][];
  fillCounts: number[][];
  transfers: HopLinkTransfer[];
}

function simulateRingHop(targetHop: number): RingHopSnapshot {
  const shards = INIT_SHARDS.map((r) => [...r]);
  const fillCounts = [
    [1, 1, 1, 1],
    [1, 1, 1, 1],
    [1, 1, 1, 1],
    [1, 1, 1, 1],
  ];
  let transfers: HopLinkTransfer[] = [];

  for (let h = 1; h <= targetHop; h++) {
    const hopTransfers: HopLinkTransfer[] = [];
    if (h <= 3) {
      const nextVals = shards.map((r) => [...r]);
      for (let r = 0; r < 4; r++) {
        const c = (r - (h - 1) + 4) % 4;
        const to = (r + 1) % 4;
        const sendVal = shards[r][c];
        nextVals[to][c] = shards[to][c] + sendVal;
        fillCounts[to][c] = h + 1;
        hopTransfers.push({ fromRank: r, toRank: to, chunkIdx: c, val: sendVal, isAdd: true });
      }
      for (let r = 0; r < 4; r++) shards[r] = nextVals[r];
    } else {
      const ag = h - 3;
      const nextVals = shards.map((r) => [...r]);
      for (let r = 0; r < 4; r++) {
        const c = (r + 1 - (ag - 1) + 4) % 4;
        const to = (r + 1) % 4;
        const sendVal = shards[r][c];
        nextVals[to][c] = sendVal;
        fillCounts[to][c] = 4;
        hopTransfers.push({ fromRank: r, toRank: to, chunkIdx: c, val: sendVal, isAdd: false });
      }
      for (let r = 0; r < 4; r++) shards[r] = nextVals[r];
    }
    transfers = hopTransfers;
  }

  return { hop: targetHop, shards, fillCounts, transfers };
}

type HopKey = '0' | '1' | '2' | '3' | '4' | '5' | '6';

export default function RingCollectivesInteractive({
  title = '图 4：4 卡 Ring AllReduce（ReduceScatter + AllGather）分步推演',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);
  const figureRef = useRef<HTMLElement>(null);
  const [hop, setHop] = useState<number>(3);
  const [selectedChunk, setSelectedChunk] = useState<number | null>(1);
  const [hoveredChunk, setHoveredChunk] = useState<number | null>(null);
  const [selectedRank, setSelectedRank] = useState<number | null>(null);
  const [hoveredRank, setHoveredRank] = useState<number | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 3,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${hop}-${selectedChunk ?? 'n'}-${selectedRank ?? 'n'}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying ? () => setHop((prev) => (prev + 1) % 7) : undefined,
  });

  const snap = useMemo(() => simulateRingHop(hop), [hop]);
  const focusChunk = hoveredChunk ?? selectedChunk;
  const focusRank = hoveredRank ?? selectedRank;
  const effBeat = hoveredChunk !== null || hoveredRank !== null ? seq.totalBeats - 1 : seq.beat;

  const caption = useMemo(() => {
    const latText = hop === 0 ? '$0$' : `$${hop}\\alpha + ${(hop * 0.25).toFixed(2)}S\\beta$`;
    if (hop === 0) {
      return `初始分片（$0/6$ 跳）：$N=4$ 张卡各自持有 $c_0\\text{–}c_3$ 局部切片，准备沿顺时针环 $R_0\\to R_1\\to R_2\\to R_3\\to R_0$ 通信（总流量 $2\\frac{N-1}{N}S\\beta$）。`;
    }
    if (hop <= 3) {
      return `ReduceScatter 第 ${hop}/3 跳（累计延迟 ${latText}）：每卡向顺时针下一跳发送 $S/N$ 分片并与本地相加，第 3 跳结束时各卡收敛出 1 个完整全局和（$[6,8,6,8]$）。`;
    }
    return `AllGather 第 ${hop - 3}/3 跳（累计延迟 ${latText}）：各卡把已收敛的全局和沿环推送并直接覆写下游槽位（无加法），第 6 跳后全员对齐 $[6,8,6,8]$，总流量 $2\\frac{N-1}{N}S\\beta = 1.50S\\beta$。`;
  }, [hop]);

  return (
    <InteractiveFigure
      title={title}
      label="4 卡物理环形拓扑 Ring AllReduce 离散拍推演与分片追踪"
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
      onReset={() => {
        setTourPlaying(false);
        setHop(3);
        setSelectedChunk(1);
        setHoveredChunk(null);
        setSelectedRank(null);
        setHoveredRank(null);
        seq.restart();
      }}
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented<HopKey>
              ariaLabel="选择 Ring AllReduce 拍数"
              value={String(hop) as HopKey}
              onChange={(v) => {
                setTourPlaying(false);
                setHoveredChunk(null);
                setHoveredRank(null);
                const next = Number(v);
                if (next === hop) seq.restart();
                else setHop(next);
              }}
              options={[
                { id: '0', label: '初始' },
                { id: '1', label: 'RS 1' },
                { id: '2', label: 'RS 2' },
                { id: '3', label: 'RS 3' },
                { id: '4', label: 'AG 1' },
                { id: '5', label: 'AG 2' },
                { id: '6', label: 'AG 3' },
              ]}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-tl-bar__hint">点击环形上任意 Rank 或分片高亮通信轨迹</span>
          </div>
        </div>
      }
      caption={caption}
    >
      <RingTopologySvg
        snap={snap}
        beat={effBeat}
        focusChunk={focusChunk}
        focusRank={focusRank}
        onSelectChunk={(c) => {
          setTourPlaying(false);
          setSelectedRank(null);
          setHoveredRank(null);
          if (c === selectedChunk) seq.restart();
          else setSelectedChunk(c);
        }}
        onHoverChunk={setHoveredChunk}
        onSelectRank={(r) => {
          setTourPlaying(false);
          setSelectedChunk(null);
          setHoveredChunk(null);
          if (r === selectedRank) seq.restart();
          else setSelectedRank(r);
        }}
        onHoverRank={setHoveredRank}
      />
    </InteractiveFigure>
  );
}

// Ring layout inside viewBox="0 0 700 320" (x in [16, 684])
const RANK_BOXES: ReadonlyArray<{ rank: number; x: number; y: number }> = [
  { rank: 0, x: 16, y: 12 },
  { rank: 1, x: 480, y: 12 },
  { rank: 2, x: 480, y: 174 },
  { rank: 3, x: 16, y: 174 },
];

const RING_EDGES: ReadonlyArray<{
  from: number;
  to: number;
  d: string;
  badgeX: number;
  badgeY: number;
}> = [
  { from: 0, to: 1, d: 'M 222 59 L 476 59', badgeX: 350, badgeY: 42 },
  { from: 1, to: 2, d: 'M 582 108 L 582 170', badgeX: 634, badgeY: 139 },
  { from: 2, to: 3, d: 'M 478 221 L 224 221', badgeX: 350, badgeY: 238 },
  { from: 3, to: 0, d: 'M 118 172 L 118 110', badgeX: 66, badgeY: 139 },
];

function RingTopologySvg({
  snap,
  beat,
  focusChunk,
  focusRank,
  onSelectChunk,
  onHoverChunk,
  onSelectRank,
  onHoverRank,
}: {
  snap: RingHopSnapshot;
  beat: number;
  focusChunk: number | null;
  focusRank: number | null;
  onSelectChunk: (c: number) => void;
  onHoverChunk: (c: number | null) => void;
  onSelectRank: (r: number) => void;
  onHoverRank: (r: number | null) => void;
}) {
  const { hop, shards, fillCounts, transfers } = snap;
  const isRS = hop >= 1 && hop <= 3;
  const isAG = hop >= 4;

  const phaseTex =
    hop === 0
      ? '\\text{初始分片 } (0/6)'
      : isRS
        ? `\\text{ReduceScatter } (${hop}/3)`
        : `\\text{AllGather } (${hop - 3}/3)`;

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="4 卡顺时针物理环形拓扑 SVG：Rank 0 到 Rank 3 分片流动与追踪"
    >
      {/* Ring FlowPaths between 4 Rank Cards */}
      {RING_EDGES.map((edge) => {
        const tx = transfers.find((tr) => tr.fromRank === edge.from);
        const matchesChunk = focusChunk !== null && tx?.chunkIdx === focusChunk;
        const matchesRank =
          focusRank !== null && (edge.from === focusRank || edge.to === focusRank);
        const isSpot = matchesChunk || matchesRank;
        const baseTone: AnyTone =
          hop === 0 ? 'neutral' : isSpot ? 'highlight' : isAG ? 'done' : 'active';

        return (
          <g key={`edge-${edge.from}-${edge.to}`}>
            <FlowPath
              d={edge.d}
              tone={baseTone}
              flow={hop >= 1 && beat >= 1}
              dimmed={hop >= 1 && beat < 1}
              speed={isSpot ? 'fast' : 'normal'}
              dashed={hop === 0}
              strokeWidth={isSpot ? 2.6 : 1.7}
            />
            {tx && beat >= 1 && (
              <SvgTex
                x={edge.badgeX}
                y={edge.badgeY}
                width={90}
                height={20}
                tex={tx.isAdd ? `c_${tx.chunkIdx}: +${tx.val}` : `c_${tx.chunkIdx}=${tx.val}`}
                tone={baseTone}
                size={11.5}
              />
            )}
          </g>
        );
      })}

      {/* Center Hub: open whitespace summary with SvgTex (no big gray box) */}
      <SvgTex
        x={350}
        y={114}
        width={220}
        height={22}
        tex={phaseTex}
        tone={hop === 0 ? 'active' : isAG ? 'done' : 'active'}
        size={12.5}
      />
      <SvgTex
        x={350}
        y={142}
        width={230}
        height={26}
        tex="T_{\text{bw}} = 2\frac{N-1}{N} S\beta\quad (N=4)"
        tone="active"
        size={12}
      />
      <SvgTex
        x={350}
        y={170}
        width={220}
        height={22}
        tex={`t = ${hop}\\alpha + ${(hop * 0.25).toFixed(2)}S\\beta`}
        tone={isAG ? 'done' : undefined}
        muted={hop === 0}
        size={11.5}
      />

      {/* 4 Rank Cards */}
      {RANK_BOXES.map((rb) => {
        const vals = shards[rb.rank];
        const fills = fillCounts[rb.rank];
        const isRankSpot = focusRank === rb.rank;
        const allDone = fills.every((f) => f === 4);
        const cardTone: AnyTone = isRankSpot
          ? 'highlight'
          : allDone
            ? 'done'
            : hop >= 1
              ? 'active'
              : 'neutral';

        return (
          <g key={`rank-${rb.rank}`}>
            <rect
              x={rb.x}
              y={rb.y}
              width={204}
              height={94}
              rx={4}
              fill="var(--wisp-bg)"
              stroke={isRankSpot ? 'var(--wisp-accent)' : toneStrokeVar(cardTone)}
              strokeWidth={isRankSpot ? 2.1 : 1.2}
            />
            <InteractiveCell
              label={`选中 Rank ${rb.rank}`}
              active={isRankSpot}
              onActivate={() => onSelectRank(rb.rank)}
              onHover={(h) => onHoverRank(h ? rb.rank : null)}
            >
              <rect
                x={rb.x + 6}
                y={rb.y + 5}
                width={192}
                height={20}
                rx={3}
                fill={isRankSpot ? toneFillVar('highlight') : 'var(--wisp-surface)'}
                stroke={isRankSpot ? toneStrokeVar('highlight') : 'var(--wisp-border)'}
                strokeWidth={0.85}
              />
              <text
                x={rb.x + 14}
                y={rb.y + 19}
                className="wisp-svg-title"
                fill={isRankSpot ? toneStrokeVar('highlight') : 'var(--wisp-fg)'}
              >
                {`Rank ${rb.rank}`}
              </text>
            </InteractiveCell>

            {/* 4 shard cells c_0..c_3 */}
            {vals.map((val, c) => {
              const sx = rb.x + 8 + c * 48;
              const sy = rb.y + 30;
              const fc = fills[c];
              const isDone = fc === 4;
              const isChunkSpot = focusChunk === c;
              const cTone: AnyTone = isChunkSpot
                ? 'highlight'
                : isDone
                  ? 'done'
                  : fc > 1
                    ? 'active'
                    : 'neutral';

              const isTxSend =
                beat === 0 && transfers.some((tr) => tr.fromRank === rb.rank && tr.chunkIdx === c);
              const isTxRecv =
                beat >= 2 && transfers.some((tr) => tr.toRank === rb.rank && tr.chunkIdx === c);

              return (
                <InteractiveCell
                  key={`r${rb.rank}-c${c}`}
                  label={`Rank ${rb.rank} 分片 c${c}，当前值 ${val}`}
                  active={isChunkSpot}
                  onActivate={() => onSelectChunk(c)}
                  onHover={(h) => onHoverChunk(h ? c : null)}
                >
                  {(isTxSend || (beat === 2 && isTxRecv)) && (
                    <rect
                      x={sx - 2.5}
                      y={sy - 2.5}
                      width={49}
                      height={61}
                      rx={4.5}
                      fill="none"
                      stroke={toneStrokeVar(isTxSend ? 'active' : 'done')}
                      strokeWidth={1.8}
                      className="wisp-svg-pulse"
                      pointerEvents="none"
                    />
                  )}
                  <rect
                    x={sx}
                    y={sy}
                    width={44}
                    height={56}
                    rx={3}
                    fill={toneFillVar(cTone)}
                    stroke={isChunkSpot ? 'var(--wisp-accent)' : toneStrokeVar(cTone)}
                    strokeWidth={isChunkSpot ? 2 : 1.1}
                  />
                  <SvgTex
                    x={sx + 22}
                    y={sy + 12}
                    width={40}
                    height={18}
                    tex={`c_${c}`}
                    tone={cTone}
                    size={11.5}
                  />
                  <text
                    x={sx + 22}
                    y={sy + 35}
                    textAnchor="middle"
                    className="wisp-svg-title"
                    fill="var(--wisp-fg)"
                  >
                    {String(val)}
                  </text>
                  <rect
                    x={sx + 5}
                    y={sy + 44}
                    width={34}
                    height={6}
                    rx={2}
                    fill="var(--wisp-bg)"
                    stroke="var(--wisp-border)"
                    strokeWidth={0.7}
                  />
                  <rect
                    x={sx + 5}
                    y={sy + 44}
                    width={Math.round((34 * fc) / 4)}
                    height={6}
                    rx={2}
                    fill={toneStrokeVar(cTone)}
                  />
                </InteractiveCell>
              );
            })}
          </g>
        );
      })}

      {/* Bottom Legend */}
      <SvgLegend
        x={16}
        y={292}
        itemGap={156}
        items={[
          { label: 'ReduceScatter 归约', tone: 'active' },
          { label: '全和收敛 / AllGather', tone: 'done' },
          { label: '追踪轨迹高亮', tone: 'highlight' },
        ]}
      />
    </SvgStage>
  );
}
