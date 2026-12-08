import { useState } from 'react';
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
  type AnyTone,
} from '@/interactive/kit';

export type TopoPresetId = 'tp8' | 'tp2_dp4' | 'tp2_pp2_dp2';

function defaultRankFor(topo: TopoPresetId): number {
  return topo === 'tp8' ? 0 : 2;
}

interface TopoConfig {
  id: TopoPresetId;
  label: string;
  dp: number;
  pp: number;
  tp: number;
}

const TOPO_CONFIGS: Record<TopoPresetId, TopoConfig> = {
  tp8: { id: 'tp8', label: 'TP=8 / DP=1', dp: 1, pp: 1, tp: 8 },
  tp2_dp4: { id: 'tp2_dp4', label: 'TP=2 / DP=4', dp: 4, pp: 1, tp: 2 },
  tp2_pp2_dp2: { id: 'tp2_pp2_dp2', label: 'TP=2 / PP=2 / DP=2', dp: 2, pp: 2, tp: 2 },
};

export interface ParallelTopologyStepState {
  topo: TopoPresetId;
  rank: number;
  formulaTex: string;
}

export function buildParallelTopologySteps(): Step<ParallelTopologyStepState>[] {
  assertMaxHues(['active', 'highlight', 'done']);
  return [
    {
      label: 'TP=8 单副本',
      state: {
        topo: 'tp8',
        rank: 0,
        formulaTex: '$\\text{all\\_ranks}:\\;(1,1,8),\\;\\text{EC}_0 \\to [0..7]$',
      },
      caption: '仅启动 1 个 EngineCore 托管全部 8 卡，层内全员组成单一 TP 集合通信环。',
    },
    {
      label: 'TP=2 / DP=4',
      state: {
        topo: 'tp2_dp4',
        rank: 2,
        formulaTex:
          '$\\text{all\\_ranks}:\\;(4,1,2),\\;\\text{rank}=2 \\Rightarrow \\text{EC}_1,[2,3]$',
      },
      caption: '4 个 EngineCore 各自托管相邻 2 卡组成 TP 环，同偏置卡跨副本连成 DP 环。',
    },
    {
      label: '三维混合并行',
      state: {
        topo: 'tp2_pp2_dp2',
        rank: 2,
        formulaTex: '$\\text{all\\_ranks}:\\;(2,2,2),\\;\\text{rank}=2 \\Rightarrow (0,1,0)$',
      },
      caption: '2 个 EngineCore 各管 4 卡，每卡同时落入互不重叠的 TP、PP 与 DP 三条正交通信环。',
    },
  ];
}

function getCoord(rank: number, cfg: TopoConfig) {
  const tp = rank % cfg.tp;
  const pp = Math.floor(rank / cfg.tp) % cfg.pp;
  const dp = Math.floor(rank / (cfg.tp * cfg.pp));
  return { dp, pp, tp };
}

function gpuX(rank: number): number {
  return 76 + rank * 76;
}

function gpuCenterX(rank: number): number {
  return gpuX(rank) + 33;
}

interface RingPathSpec {
  key: string;
  label: string;
  tone: AnyTone;
  trackY: number;
  stemOffsetX: number;
  peers: number[];
}

function RingTrack({ spec, activeRank }: { spec: RingPathSpec; activeRank: number }) {
  const hasRing = spec.peers.length > 1;
  const firstCx = gpuCenterX(spec.peers[0]) + spec.stemOffsetX;
  const lastCx = gpuCenterX(spec.peers[spec.peers.length - 1]) + spec.stemOffsetX;
  const retY = spec.trackY + 12;

  return (
    <g className="wisp-svg-fade" opacity={hasRing ? 1 : 0.36}>
      <text
        x={16}
        y={spec.trackY + 4}
        className="wisp-svg-lbl"
        fill={hasRing ? toneStrokeVar(spec.tone) : 'var(--wisp-muted)'}
        fontWeight={600}
      >
        {spec.label}
      </text>

      {hasRing ? (
        <>
          {/* Vertical stems from each peer GPU down to the dedicated ring track */}
          {spec.peers.map((peer) => {
            const sx = gpuCenterX(peer) + spec.stemOffsetX;
            const isSel = peer === activeRank;
            return (
              <g key={`${spec.key}-stem-${peer}`}>
                <line
                  x1={sx}
                  y1={170}
                  x2={sx}
                  y2={spec.trackY}
                  stroke={toneStrokeVar(spec.tone)}
                  strokeWidth={isSel ? 2.1 : 1.4}
                  strokeDasharray={isSel ? undefined : '3 2'}
                />
                <circle
                  cx={sx}
                  cy={spec.trackY}
                  r={isSel ? 3.5 : 2.6}
                  fill={isSel ? toneStrokeVar(spec.tone) : 'var(--wisp-bg)'}
                  stroke={toneStrokeVar(spec.tone)}
                  strokeWidth={1.4}
                />
              </g>
            );
          })}

          {/* Forward segment across ring peers */}
          <FlowPath
            d={`M ${firstCx} ${spec.trackY} L ${lastCx} ${spec.trackY}`}
            tone={spec.tone}
            flow
            speed="normal"
            strokeWidth={1.9}
          />
          {/* Return wrap segment closing the collective ring */}
          <FlowPath
            d={`M ${lastCx} ${spec.trackY} L ${lastCx} ${retY} L ${firstCx} ${retY} L ${firstCx} ${spec.trackY}`}
            tone={spec.tone}
            dashed
            arrowEnd
            strokeWidth={1.25}
          />
        </>
      ) : (
        <>
          <line
            x1={76}
            y1={spec.trackY}
            x2={674}
            y2={spec.trackY}
            stroke="var(--wisp-border)"
            strokeWidth={1}
            strokeDasharray="3 4"
          />
          <text x={375} y={spec.trackY + 4} textAnchor="middle" className="wisp-svg-note">
            当前配置维度为 1，无跨卡通信环
          </text>
        </>
      )}
    </g>
  );
}

function TopologyStage({
  cfg,
  inspectRank,
  onSelectRank,
  onHoverRank,
}: {
  cfg: TopoConfig;
  inspectRank: number;
  onSelectRank: (rank: number) => void;
  onHoverRank: (rank: number | null) => void;
}) {
  const coord = getCoord(inspectRank, cfg);
  const allRanks = [0, 1, 2, 3, 4, 5, 6, 7];

  const tpPeers = allRanks.filter((r) => {
    const c = getCoord(r, cfg);
    return c.dp === coord.dp && c.pp === coord.pp;
  });
  const ppPeers = allRanks.filter((r) => {
    const c = getCoord(r, cfg);
    return c.dp === coord.dp && c.tp === coord.tp;
  });
  const dpPeers = allRanks.filter((r) => {
    const c = getCoord(r, cfg);
    return c.pp === coord.pp && c.tp === coord.tp;
  });

  const tpSet = new Set(tpPeers);
  const ppSet = new Set(ppPeers);
  const dpSet = new Set(dpPeers);

  const gpusPerDp = cfg.pp * cfg.tp;
  const ecW = cfg.dp === 1 ? 168 : cfg.dp === 2 ? 136 : 112;

  const rings: RingPathSpec[] = [
    { key: 'tp', label: 'TP 环', tone: 'active', trackY: 198, stemOffsetX: -16, peers: tpPeers },
    { key: 'pp', label: 'PP 环', tone: 'highlight', trackY: 231, stemOffsetX: 0, peers: ppPeers },
    { key: 'dp', label: 'DP 环', tone: 'done', trackY: 264, stemOffsetX: 16, peers: dpPeers },
  ];

  const reshapeTex = `\\text{all\\_ranks} = \\operatorname{arange}(8).\\operatorname{reshape}(${cfg.dp},\\,${cfg.pp},\\,${cfg.tp})`;
  const rankFormulaTex = `\\text{rank}=${inspectRank} = ${coord.dp}\\cdot(${cfg.pp}\\times${cfg.tp}) + ${coord.pp}\\cdot${cfg.tp} + ${coord.tp}\\;\\Rightarrow\\;\\text{TP}[${tpPeers.join(',')}],\\;\\text{PP}[${ppPeers.join(',')}],\\;\\text{DP}[${dpPeers.join(',')}]`;

  return (
    <SvgStage
      width={700}
      height={310}
      ariaLabel="8 卡运行时并行拓扑与 EngineCore 归属及 TP PP DP 集合通信环交互舞台"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={110}
        items={[
          { label: 'TP 集合通信环', tone: 'active' },
          { label: 'PP 流水线环', tone: 'highlight' },
          { label: 'DP 副本环', tone: 'done' },
        ]}
      />
      <SvgTex x={684} y={16} width={310} anchor="end" size={11.5} tex={reshapeTex} />

      {/* EngineCore ownership row */}
      <text x={16} y={64} className="wisp-svg-lbl" fill="var(--wisp-muted)">
        调度进程
      </text>
      {Array.from({ length: cfg.dp }, (_, dpIdx) => {
        const startRank = dpIdx * gpusPerDp;
        const endRank = startRank + gpusPerDp - 1;
        const leftCx = gpuCenterX(startRank);
        const rightCx = gpuCenterX(endRank);
        const midX = (leftCx + rightCx) / 2;
        const boxX = midX - ecW / 2;
        const ownsInspect = coord.dp === dpIdx;

        return (
          <g key={`ec-${dpIdx}`} className="wisp-svg-fade" opacity={ownsInspect ? 1 : 0.4}>
            <rect
              x={boxX}
              y={42}
              width={ecW}
              height={34}
              rx={4}
              fill={ownsInspect ? toneFillVar('done') : 'var(--wisp-surface)'}
              stroke={ownsInspect ? 'var(--wisp-accent)' : 'var(--wisp-border)'}
              strokeWidth={ownsInspect ? 1.8 : 1.1}
            />
            <text
              x={midX}
              y={57}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={ownsInspect ? toneStrokeVar('done') : 'var(--wisp-fg)'}
            >
              {`EngineCore ${dpIdx}`}
            </text>
            <text x={midX} y={70} textAnchor="middle" className="wisp-svg-note">
              {`管辖 GPU ${startRank}..${endRank}`}
            </text>

            {/* Ownership bus from EngineCore to owned Worker/GPU ranks */}
            <g>
              <line
                x1={midX}
                y1={76}
                x2={midX}
                y2={92}
                stroke={ownsInspect ? 'var(--wisp-accent)' : 'var(--wisp-border)'}
                strokeWidth={ownsInspect ? 1.8 : 1.1}
              />
              <line
                x1={leftCx}
                y1={92}
                x2={rightCx}
                y2={92}
                stroke={ownsInspect ? 'var(--wisp-accent)' : 'var(--wisp-border)'}
                strokeWidth={ownsInspect ? 1.8 : 1.1}
              />
              {Array.from({ length: gpusPerDp }, (__, k) => {
                const r = startRank + k;
                const rx = gpuCenterX(r);
                return (
                  <line
                    key={`own-${r}`}
                    x1={rx}
                    y1={92}
                    x2={rx}
                    y2={112}
                    stroke={
                      r === inspectRank
                        ? 'var(--wisp-accent)'
                        : ownsInspect
                          ? toneStrokeVar('done')
                          : 'var(--wisp-border)'
                    }
                    strokeWidth={r === inspectRank ? 2 : 1.2}
                  />
                );
              })}
            </g>
          </g>
        );
      })}

      {/* Gliding focus ring around selected GPU card */}
      <g
        className="wisp-svg-glide"
        style={{ transform: `translateX(${gpuX(inspectRank)}px)` }}
        pointerEvents="none"
      >
        <rect
          x={-3}
          y={109}
          width={72}
          height={64}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('active')}
          strokeWidth={1.9}
        />
      </g>

      {/* 8 Worker / GPU rank cards */}
      <text x={16} y={144} className="wisp-svg-lbl" fill="var(--wisp-muted)">
        Worker 卡
      </text>
      {allRanks.map((r) => {
        const c = getCoord(r, cfg);
        const x = gpuX(r);
        const cx = gpuCenterX(r);
        const isSel = r === inspectRank;
        const isTpPeer = !isSel && tpSet.has(r);
        const isPpPeer = !isSel && ppSet.has(r);
        const isDpPeer = !isSel && dpSet.has(r);

        let cardTone: AnyTone = 'neutral';
        let roleTag = `EC ${c.dp}`;
        if (isSel) {
          cardTone = 'active';
          roleTag = '当前选中';
        } else if (isTpPeer) {
          cardTone = 'active';
          roleTag = 'TP 邻卡';
        } else if (isPpPeer) {
          cardTone = 'highlight';
          roleTag = 'PP 邻卡';
        } else if (isDpPeer) {
          cardTone = 'done';
          roleTag = 'DP 邻卡';
        }

        const dimmed = !isSel && !isTpPeer && !isPpPeer && !isDpPeer;

        return (
          <InteractiveCell
            key={`gpu-${r}`}
            label={`GPU ${r}（dp=${c.dp}, pp=${c.pp}, tp=${c.tp}）`}
            active={isSel}
            onActivate={() => onSelectRank(r)}
            onHover={(h) => onHoverRank(h ? r : null)}
          >
            <g className="wisp-svg-fade" opacity={dimmed ? 0.34 : 1}>
              <rect
                x={x}
                y={112}
                width={66}
                height={58}
                rx={4}
                fill={isSel || !dimmed ? toneFillVar(cardTone) : 'var(--wisp-surface)'}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(cardTone)}
                strokeWidth={isSel ? 2.4 : 1.25}
              />
              <text
                x={cx}
                y={128}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill={isSel ? 'var(--wisp-accent)' : toneStrokeVar(cardTone)}
              >
                {`GPU ${r}`}
              </text>
              <SvgTex
                x={cx}
                y={144}
                width={60}
                height={18}
                size={10.5}
                tone={dimmed ? undefined : cardTone}
                muted={dimmed}
                tex={`(${c.dp},${c.pp},${c.tp})`}
              />
              <text
                x={cx}
                y={163}
                textAnchor="middle"
                className="wisp-svg-note"
                fill={dimmed ? 'var(--wisp-muted)' : toneStrokeVar(cardTone)}
              >
                {roleTag}
              </text>
            </g>
          </InteractiveCell>
        );
      })}

      {/* Three dedicated orthogonal communicator ring tracks */}
      {rings.map((spec) => (
        <RingTrack key={spec.key} spec={spec} activeRank={inspectRank} />
      ))}

      {/* Bottom linear rank formula */}
      <g>
        <line x1={16} y1={284} x2={684} y2={284} stroke="var(--wisp-border)" strokeWidth={0.8} />
        <SvgTex x={350} y={297} width={660} size={11.5} tex={rankFormulaTex} />
      </g>
    </SvgStage>
  );
}

export function ParallelTopologyInteractive({
  title = '图 5：8 卡并行拓扑映射与 TP / PP / DP 集合通信环交互图解',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'highlight', 'done']);

  const [topo, setTopo] = useState<TopoPresetId>('tp2_pp2_dp2');
  const [selRank, setSelRank] = useState<number>(2);
  const [hoverRank, setHoverRank] = useState<number | null>(null);

  const cfg = TOPO_CONFIGS[topo];
  const inspectRank = hoverRank ?? selRank;
  const coord = getCoord(inspectRank, cfg);

  const caption = `当前切分为 $(${cfg.dp},\\,${cfg.pp},\\,${cfg.tp})$：GPU ${inspectRank} 由 $\\text{EngineCore}\\;${coord.dp}$ 调度，坐标为 $(\\text{dp}=${coord.dp},\\,\\text{pp}=${coord.pp},\\,\\text{tp}=${coord.tp})$。点击或悬停任意卡格可实时切换归属与三条正交通信环。`;

  return (
    <InteractiveFigure
      title={title}
      label="8 卡并行拓扑映射与 TP PP DP 集合通信环交互图"
      caption={caption}
      onReset={() => {
        setTopo('tp2_pp2_dp2');
        setSelRank(2);
        setHoverRank(null);
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 8 卡并行拓扑配置"
          value={topo}
          onChange={(nextTopo) => {
            setHoverRank(null);
            setSelRank(defaultRankFor(nextTopo));
            setTopo(nextTopo);
          }}
          options={[
            { id: 'tp8', label: 'TP=8 / DP=1' },
            { id: 'tp2_dp4', label: 'TP=2 / DP=4' },
            { id: 'tp2_pp2_dp2', label: 'TP=2 / PP=2 / DP=2' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <span className="wisp-tl-bar__hint">
              点击或悬停下方 GPU 卡，追踪 EngineCore 归属与集合通信环
            </span>
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-play-status">{`DP=${cfg.dp} · PP=${cfg.pp} · TP=${cfg.tp} · Rank ${inspectRank}`}</span>
          </div>
        </div>
      }
    >
      <TopologyStage
        cfg={cfg}
        inspectRank={inspectRank}
        onSelectRank={setSelRank}
        onHoverRank={setHoverRank}
      />
    </InteractiveFigure>
  );
}

export default ParallelTopologyInteractive;
