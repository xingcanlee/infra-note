import { useMemo, useState } from 'react';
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
} from '@/interactive/kit';

export type CpuBindMode = 'unbound' | 'bound';
export type NpuId = 0 | 1 | 2 | 3;

interface NpuMeta {
  id: NpuId;
  socket: 0 | 1;
  cores: string;
  rcLabel: string;
}

const NPU_CARDS: readonly NpuMeta[] = [
  { id: 0, socket: 0, cores: 'CPU 0–23', rcLabel: 'RC0 · HCCS-0' },
  { id: 1, socket: 0, cores: 'CPU 24–47', rcLabel: 'RC0 · HCCS-1' },
  { id: 2, socket: 1, cores: 'CPU 48–71', rcLabel: 'RC1 · HCCS-2' },
  { id: 3, socket: 1, cores: 'CPU 72–95', rcLabel: 'RC1 · HCCS-3' },
] as const;

function NumaStageSvg({
  mode,
  selectedNpu,
  hoveredNpu,
  onSelectNpu,
  onHoverNpu,
}: {
  mode: CpuBindMode;
  selectedNpu: NpuId;
  hoveredNpu: NpuId | null;
  onSelectNpu: (id: NpuId) => void;
  onHoverNpu: (id: NpuId | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const activeNpuId = hoveredNpu ?? selectedNpu;
  const activeNpu = NPU_CARDS[activeNpuId];
  const isBound = mode === 'bound';

  const targetSocket = activeNpu.socket;
  const workerSocket: 0 | 1 = isBound ? targetSocket : targetSocket === 0 ? 1 : 0;

  const cardGeometry = (id: NpuId) => {
    const xMap: Record<NpuId, number> = { 0: 16, 1: 176, 2: 372, 3: 532 };
    return { x: xMap[id], y: 202, w: 152, h: 66, cx: xMap[id] + 76 };
  };

  const targetCard = cardGeometry(activeNpuId);
  const rcX = targetSocket === 0 ? 144 : 556;

  const penaltyTex = isBound
    ? 'L_{\\text{path}} = L_{\\text{PCIe/HCCS}} \\;\\;(\\Delta_{\\text{UPI}} = 0)'
    : 'L_{\\text{path}} = L_{\\text{PCIe/HCCS}} + L_{\\text{QPI/UPI}} + L_{4\\text{KB}}';

  const renderSocket = (socket: 0 | 1) => {
    const sx = socket === 0 ? 16 : 428;
    const isTargetSock = targetSocket === socket;
    const hasWorker = workerSocket === socket;
    const sockTone: AnyTone = hasWorker ? (isBound ? 'done' : 'error') : 'neutral';

    const workerLabel = hasWorker
      ? isBound
        ? `亲和核池 ${activeNpu.cores}`
        : 'Worker 跨路漂移'
      : isBound
        ? '其他进程核池空闲'
        : '本地核未绑定';

    const pageLabel = hasWorker
      ? isBound
        ? '2M 巨页 · migrate'
        : '4K 散页 · 未迁移'
      : isTargetSock && !isBound
        ? '远端访存目标端'
        : 'NUMA 本地内存池';

    const cacheLabel = hasWorker
      ? isBound
        ? 'ACL_OP_COMPILER_CACHE 本地命中'
        : 'ACL_OP_COMPILER_CACHE 跨路/冷编译'
      : 'ACL_OP_COMPILER_CACHE 待命';

    return (
      <g
        key={`sock-${socket}`}
        className="wisp-svg-fade"
        opacity={hasWorker || isTargetSock ? 1 : 0.62}
      >
        <rect
          x={sx}
          y={42}
          width={256}
          height={104}
          rx={4}
          fill="var(--wisp-surface)"
          stroke={
            hasWorker
              ? toneStrokeVar(sockTone)
              : isTargetSock
                ? toneStrokeVar('active')
                : 'var(--wisp-border)'
          }
          strokeWidth={hasWorker ? 1.8 : 1.1}
        />
        <text x={sx + 10} y={58} className="wisp-svg-title">
          {socket === 0 ? 'Socket 0 (NUMA 0 · CPU 0–47)' : 'Socket 1 (NUMA 1 · CPU 48–95)'}
        </text>

        {/* Worker CPU Pool Box */}
        <rect
          x={sx + 10}
          y={67}
          width={116}
          height={32}
          rx={3}
          fill={hasWorker ? toneFillVar(sockTone) : 'var(--wisp-bg)'}
          stroke={hasWorker ? toneStrokeVar(sockTone) : 'var(--wisp-border)'}
          strokeWidth={1.1}
        />
        <text
          x={sx + 68}
          y={87}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={hasWorker ? toneStrokeVar(sockTone) : 'var(--wisp-muted)'}
        >
          {workerLabel}
        </text>

        {/* HugePage / Memory Page Box */}
        <rect
          x={sx + 132}
          y={67}
          width={114}
          height={32}
          rx={3}
          fill={
            hasWorker && !isBound
              ? hatch('error')
              : hasWorker
                ? toneFillVar('done')
                : 'var(--wisp-bg)'
          }
          stroke={hasWorker ? toneStrokeVar(sockTone) : 'var(--wisp-border)'}
          strokeWidth={1.1}
          strokeDasharray={hasWorker && !isBound ? '3 2' : undefined}
        />
        <text
          x={sx + 189}
          y={87}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={hasWorker ? toneStrokeVar(sockTone) : 'var(--wisp-muted)'}
        >
          {pageLabel}
        </text>

        {/* ACL_OP_COMPILER_CACHE Box */}
        <rect
          x={sx + 10}
          y={106}
          width={236}
          height={30}
          rx={3}
          fill={hasWorker ? (isBound ? toneFillVar('active') : hatch('error')) : 'var(--wisp-bg)'}
          stroke={
            hasWorker
              ? isBound
                ? toneStrokeVar('active')
                : toneStrokeVar('error')
              : 'var(--wisp-border)'
          }
          strokeWidth={1.1}
          strokeDasharray={hasWorker && !isBound ? '3 2' : undefined}
        />
        <text
          x={sx + 128}
          y={125}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={
            hasWorker
              ? isBound
                ? toneStrokeVar('active')
                : toneStrokeVar('error')
              : 'var(--wisp-muted)'
          }
        >
          {cacheLabel}
        </text>
      </g>
    );
  };

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="Host CPU NUMA Socket 0/1 跨 QPI/UPI 访存惩罚与本地 PCIe/HCCS 核绑核对比画布"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={136}
        items={[
          { label: '算子编译缓存 / 通道', tone: 'active' },
          { label: '本地亲和 (HugePage)', tone: 'done' },
          { label: '跨 Socket / 散页惩罚', tone: 'error', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={256}
        anchor="end"
        size={11.5}
        tone={isBound ? 'done' : 'error'}
        tex={penaltyTex}
      />

      {/* Top Tier: Host NUMA Sockets */}
      {renderSocket(0)}
      {renderSocket(1)}

      {/* QPI / UPI Inter-Socket Link */}
      <g>
        <text
          x={350}
          y={71}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={isBound ? 'var(--wisp-muted)' : toneStrokeVar('error')}
        >
          QPI / UPI 互联
        </text>
        <FlowPath
          d={workerSocket === 1 ? 'M 426 86 L 274 86' : 'M 274 86 L 426 86'}
          tone={isBound ? 'neutral' : 'error'}
          active={!isBound}
          dimmed={isBound}
          dashed={isBound}
          flow={!isBound}
          speed="slow"
          arrowStart={!isBound}
          arrowEnd={!isBound}
          strokeWidth={isBound ? 1.3 : 2.3}
        />
        <SvgTex
          x={350}
          y={110}
          width={140}
          size={11}
          tone={isBound ? undefined : 'error'}
          muted={isBound}
          tex={isBound ? '\\text{QPI 流量} = 0' : 'B_{\\text{eff}} < B_{\\text{PCIe}}'}
        />

        {/* Middle Corridor: Local PCIe / HCCS Affinity Paths */}
        <FlowPath
          d="M 144 147 L 144 176"
          tone={targetSocket === 0 ? (isBound ? 'done' : 'error') : 'neutral'}
          dimmed={targetSocket !== 0}
          dashed={targetSocket !== 0}
          arrowEnd={false}
          strokeWidth={targetSocket === 0 ? 1.9 : 1.2}
        />
        <FlowPath
          d="M 556 147 L 556 176"
          tone={targetSocket === 1 ? (isBound ? 'done' : 'error') : 'neutral'}
          dimmed={targetSocket !== 1}
          dashed={targetSocket !== 1}
          arrowEnd={false}
          strokeWidth={targetSocket === 1 ? 1.9 : 1.2}
        />

        <FlowPath
          d={`M ${rcX} 174 C ${rcX} 188, ${targetCard.cx} 186, ${targetCard.cx} 200`}
          tone={isBound ? 'done' : 'error'}
          flow
          speed={isBound ? 'fast' : 'slow'}
          strokeWidth={2.2}
        />

        <text
          x={350}
          y={178}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={isBound ? toneStrokeVar('done') : toneStrokeVar('error')}
        >
          {isBound
            ? `本地 PCIe/HCCS 直连 → NPU ${activeNpuId}`
            : `跨 Socket 绕行 QPI/UPI → RC${targetSocket} → NPU ${activeNpuId}`}
        </text>
      </g>

      {/* Gliding focus ring around selected NPU card */}
      <g
        className="wisp-svg-glide"
        style={{ transform: `translateX(${targetCard.x}px)` }}
        pointerEvents="none"
      >
        <rect
          x={-3}
          y={199}
          width={targetCard.w + 6}
          height={targetCard.h + 6}
          rx={5}
          fill="none"
          stroke={toneStrokeVar(isBound ? 'done' : 'error')}
          strokeWidth={1.9}
        />
      </g>

      {/* Bottom Tier: 4 Clickable NPU Cards */}
      {NPU_CARDS.map((card) => {
        const g = cardGeometry(card.id);
        const isSel = card.id === activeNpuId;
        const cardTone: AnyTone = isSel ? (isBound ? 'done' : 'error') : 'neutral';

        return (
          <InteractiveCell
            key={card.id}
            label={`选择 NPU ${card.id} (Socket ${card.socket})`}
            active={isSel}
            onActivate={() => onSelectNpu(card.id)}
            onHover={(h) => onHoverNpu(h ? card.id : null)}
          >
            <g>
              <rect
                x={g.x}
                y={g.y}
                width={g.w}
                height={g.h}
                rx={4}
                fill={isSel ? toneFillVar(cardTone) : 'var(--wisp-surface)'}
                stroke={isSel ? 'var(--wisp-accent)' : 'var(--wisp-border)'}
                strokeWidth={isSel ? 2.2 : 1.1}
              />
              <text
                x={g.x + 10}
                y={g.y + 20}
                className="wisp-svg-title"
                fill={isSel ? toneStrokeVar(cardTone) : 'var(--wisp-fg)'}
              >
                {`NPU ${card.id}`}
              </text>
              <text
                x={g.x + g.w - 10}
                y={g.y + 20}
                textAnchor="end"
                className="wisp-svg-mono"
                fill="var(--wisp-muted)"
              >
                {`NUMA ${card.socket}`}
              </text>
              <text x={g.x + 10} y={g.y + 38} className="wisp-svg-mono" fill="var(--wisp-muted)">
                {card.rcLabel}
              </text>
              <text
                x={g.x + 10}
                y={g.y + 55}
                className="wisp-svg-mono"
                fill={isSel ? toneStrokeVar(cardTone) : 'var(--wisp-muted)'}
              >
                {isSel
                  ? isBound
                    ? `绑定 ${card.cores}`
                    : `远端 S${workerSocket} → S${card.socket}`
                  : '点击追踪拓扑路径'}
              </text>
            </g>
          </InteractiveCell>
        );
      })}

      {/* Bottom Bandwidth Penalty VisualBar + Cue */}
      <g>
        <VisualBar
          x={16}
          y={289}
          labelWidth={96}
          maxWidth={172}
          height={15}
          ratio={isBound ? 1 : 0.56}
          label="通路有效带宽"
          valueText={isBound ? '本地 PCIe/HCCS 满带宽' : '跨路拥塞降级'}
          tone={isBound ? 'done' : 'error'}
          hatched={!isBound}
        />
        <SvgTex
          x={684}
          y={296}
          width={254}
          anchor="end"
          size={11.5}
          tone={isBound ? 'done' : 'error'}
          tex={
            isBound
              ? '\\text{BW}_{\\text{eff}} = \\text{BW}_{\\text{local}},\\;\\; \\text{TLB} = 2\\text{ MiB}'
              : '\\text{BW}_{\\text{eff}} = \\min(\\text{BW}_{\\text{UPI}}, \\text{BW}_{\\text{PCIe}})'
          }
        />
      </g>
    </SvgStage>
  );
}

export function NumaCpuBindInteractive({
  title = '图 6：NUMA 跨 Socket 访问惩罚与亲和核绑核拓扑追踪',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const [mode, setMode] = useState<CpuBindMode>('unbound');
  const [selectedNpu, setSelectedNpu] = useState<NpuId>(0);
  const [hoveredNpu, setHoveredNpu] = useState<NpuId | null>(null);

  const activeNpuId = hoveredNpu ?? selectedNpu;
  const activeNpu = NPU_CARDS[activeNpuId];
  const remoteSocket = activeNpu.socket === 0 ? 1 : 0;

  const caption = useMemo(() => {
    if (mode === 'unbound') {
      return `未绑核状态下，NPU ${activeNpuId}（位于 NUMA ${activeNpu.socket}）的 Worker 线程与主机页可能漂移至 Socket ${remoteSocket}，H2D 载荷与 ACL_OP_COMPILER_CACHE 须经 QPI/UPI 跨路并承担 4 KB 散页惩罚（$B_{\\text{eff}} < B_{\\text{PCIe}}$）。`;
    }
    return `开启 NUMA 亲和绑核后，NPU ${activeNpuId} 锁定同属 Socket ${activeNpu.socket} 的 ${activeNpu.cores} 核池，配合 migratepages 迁入 2 MiB HugePage 与本地 ACL_OP_COMPILER_CACHE 命中，消除跨路跳数（$\\Delta_{\\text{UPI}} = 0$）。`;
  }, [mode, activeNpuId, activeNpu, remoteSocket]);

  return (
    <InteractiveFigure
      title={title}
      label="Host CPU NUMA 跨 Socket 访问惩罚与亲和绑核对比交互图"
      caption={caption}
      onReset={() => {
        setMode('unbound');
        setSelectedNpu(0);
        setHoveredNpu(null);
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 CPU 绑核模式"
          value={mode}
          onChange={(nextMode) => {
            setHoveredNpu(null);
            setSelectedNpu(0);
            setMode(nextMode);
          }}
          options={[
            { id: 'unbound', label: '未绑定跨 Socket 访问' },
            { id: 'bound', label: 'NUMA 亲和核绑核' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <span className="wisp-tl-bar__hint">
              点击或悬停下方 NPU 卡，查看对应 Socket 核池、HugePage 与算子缓存通路
            </span>
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-play-status">
              {mode === 'bound'
                ? `NPU ${activeNpuId} · Socket ${activeNpu.socket} 本地亲和 (${activeNpu.cores})`
                : `NPU ${activeNpuId} · Socket ${remoteSocket} -> Socket ${activeNpu.socket} 跨路`}
            </span>
          </div>
        </div>
      }
    >
      <NumaStageSvg
        mode={mode}
        selectedNpu={selectedNpu}
        hoveredNpu={hoveredNpu}
        onSelectNpu={setSelectedNpu}
        onHoverNpu={setHoveredNpu}
      />
    </InteractiveFigure>
  );
}

export default NumaCpuBindInteractive;
