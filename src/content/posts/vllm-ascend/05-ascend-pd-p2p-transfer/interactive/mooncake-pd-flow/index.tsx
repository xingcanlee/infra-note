import { useMemo, useRef, useState } from 'react';
import {
  FlowPath,
  InteractiveFigure,
  SvgLegend,
  SvgScrubber,
  SvgStage,
  SvgTex,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  useTimeline,
  type ScrubberTrack,
} from '@/interactive/kit';
import {
  PD_AXIS_MAX_MS,
  PD_MODES,
  PD_TICKS,
  buildMooncakePdFlowSteps,
  evalPdTopologyAt,
  type PdLayerVisualState,
  type PdModeId,
} from './steps';

export { buildMooncakePdFlowSteps };

const LEGEND_ITEMS = [
  { label: 'KV 传输 / 缓冲', tone: 'active' as const },
  { label: '计算 / 命中解码', tone: 'done' as const },
  { label: '锁块等待 / 拥堵', tone: 'error' as const, hatched: true },
];

function LayerChip({
  x,
  y,
  w,
  h,
  cell,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  cell: PdLayerVisualState;
}) {
  const { hatch } = useSvgDefs();
  const fill = cell.hatched ? hatch(cell.tone) : toneFillVar(cell.tone);
  const isLive =
    !cell.dashed &&
    !cell.hatched &&
    (cell.status === '计算' ||
      cell.status === '在途' ||
      cell.status === '写入' ||
      cell.status === 'H2D');
  return (
    <g className="wisp-svg-fade" opacity={cell.tone === 'neutral' && cell.dashed ? 0.6 : 1}>
      {isLive && (
        <rect
          x={x - 2}
          y={y - 2}
          width={w + 4}
          height={h + 4}
          rx={4}
          fill="none"
          stroke={toneStrokeVar(cell.tone)}
          strokeWidth={1.6}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={3}
        fill={fill}
        stroke={toneStrokeVar(cell.tone)}
        strokeWidth={1.1}
        strokeDasharray={cell.dashed ? '3 2' : undefined}
      />
      <SvgTex
        x={x + w / 2}
        y={y + 10.5}
        width={44}
        height={18}
        tex={cell.tex}
        tone={cell.tone}
        size={12}
      />
      <text x={x + w / 2} y={y + 27} textAnchor="middle" className="wisp-svg-note">
        {cell.status}
      </text>
    </g>
  );
}

function CompactChip({
  x,
  y,
  w,
  h,
  cell,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  cell: PdLayerVisualState;
}) {
  const { hatch } = useSvgDefs();
  const isLive =
    !cell.dashed &&
    (cell.status === '拉取' ||
      cell.status === '推写' ||
      cell.status === 'Hop1' ||
      cell.status === 'H2D' ||
      cell.status === '查表');
  return (
    <g className="wisp-svg-fade" opacity={cell.tone === 'neutral' && cell.dashed ? 0.58 : 1}>
      {isLive && (
        <rect
          x={x - 2}
          y={y - 2}
          width={w + 4}
          height={h + 4}
          rx={4}
          fill="none"
          stroke={toneStrokeVar(cell.tone)}
          strokeWidth={1.5}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={3}
        fill={cell.hatched ? hatch(cell.tone) : toneFillVar(cell.tone)}
        stroke={toneStrokeVar(cell.tone)}
        strokeWidth={1}
        strokeDasharray={cell.dashed ? '2 2' : undefined}
      />
      <SvgTex
        x={x + w / 2}
        y={y + h / 2}
        width={34}
        height={18}
        tex={cell.tex}
        tone={cell.tone}
        size={11.5}
      />
    </g>
  );
}

function PdTopologyStage({
  mode,
  t,
  onSelectMode,
  onSeek,
}: {
  mode: PdModeId;
  t: number;
  onSelectMode: (id: PdModeId) => void;
  onSeek: (nextT: number) => void;
}) {
  const { hatch } = useSvgDefs();
  const modeSpec = PD_MODES.find((m) => m.id === mode) ?? PD_MODES[0];
  const snap = useMemo(() => evalPdTopologyAt(mode, t), [mode, t]);

  const tracks: ScrubberTrack[] = useMemo(
    () =>
      PD_MODES.map((m) => ({
        id: m.id,
        label: m.tabLabel,
        sublabel: m.sublabel,
        blocks: m.blocks,
      })),
    [],
  );

  return (
    <SvgStage height={340} ariaLabel="Mooncake PD 分离硬件拓扑与四模式共享时间轴交互对比">
      {/* 顶部图例与当前模式核心代数式 */}
      <SvgLegend x={16} y={10} items={LEGEND_ITEMS} itemGap={114} />
      <SvgTex
        x={684}
        y={15}
        width={290}
        height={22}
        anchor="end"
        tex={modeSpec.headerTex}
        size={12}
      />

      {/* 左区：Prefill (TP4 HBM)，无外层装饰灰框 */}
      <g opacity={mode === 'host-hit' ? 0.54 : 1} className="wisp-svg-fade">
        <text x={16} y={48} className="wisp-svg-title">
          Prefill (TP4 HBM)
        </text>
        {snap.pLayers.map((cell, idx) => {
          const col = idx % 2;
          const row = Math.floor(idx / 2);
          return (
            <LayerChip
              key={`p-${cell.id}`}
              x={16 + col * 88}
              y={58 + row * 38}
              w={80}
              h={32}
              cell={cell}
            />
          );
        })}
        <rect
          x={16}
          y={136}
          width={168}
          height={22}
          rx={3}
          fill={snap.pFooterHatched ? hatch(snap.pFooterTone) : toneFillVar(snap.pFooterTone)}
          stroke={toneStrokeVar(snap.pFooterTone)}
          strokeWidth={1}
        />
        <text
          x={100}
          y={151}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={toneStrokeVar(snap.pFooterTone)}
        >
          {snap.pFooter}
        </text>
      </g>

      {/* 中区上层：RDMA / HCCS 跨机通道 */}
      <g opacity={snap.rdmaActive ? 1 : 0.72} className="wisp-svg-fade">
        {snap.rdmaActive && (
          <rect
            x={245.5}
            y={43.5}
            width={209}
            height={57}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('active')}
            strokeWidth={1.6}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={248}
          y={46}
          width={204}
          height={52}
          rx={4}
          fill={snap.rdmaActive ? toneFillVar('active') : 'var(--wisp-bg)'}
          stroke={snap.rdmaActive ? toneStrokeVar('active') : 'var(--wisp-border)'}
          strokeWidth={snap.rdmaActive ? 1.3 : 1}
        />
        <text x={256} y={62} className="wisp-svg-lbl">
          RDMA / HCCS
        </text>
        <text x={444} y={62} textAnchor="end" className="wisp-svg-note">
          {snap.rdmaText}
        </text>
        {snap.rdmaLayers.map((cell, idx) => (
          <CompactChip
            key={`rdma-${cell.id}`}
            x={256 + idx * 48}
            y={70}
            w={42}
            h={20}
            cell={cell}
          />
        ))}
      </g>

      {/* 中区下层：Host DRAM 2 MiB 大页缓存池 */}
      <g opacity={snap.dramActive ? 1 : 0.56} className="wisp-svg-fade">
        {(snap.linkRdmaDram || snap.linkDramD) && (
          <rect
            x={245.5}
            y={111.5}
            width={209}
            height={57}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('active')}
            strokeWidth={1.6}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={248}
          y={114}
          width={204}
          height={52}
          rx={4}
          fill={snap.dramActive ? toneFillVar('active') : 'var(--wisp-bg)'}
          stroke={snap.dramActive ? toneStrokeVar('active') : 'var(--wisp-border)'}
          strokeWidth={snap.dramActive ? 1.3 : 1}
          strokeDasharray={!snap.dramActive ? '3 2' : undefined}
        />
        <text x={256} y={130} className="wisp-svg-lbl">
          Host DRAM (2 MiB)
        </text>
        <text x={444} y={130} textAnchor="end" className="wisp-svg-note">
          {snap.dramText}
        </text>
        {snap.dramLayers.map((cell, idx) => (
          <CompactChip
            key={`dram-${cell.id}`}
            x={256 + idx * 48}
            y={138}
            w={42}
            h={20}
            cell={cell}
          />
        ))}
      </g>

      {/* 右区：Decode (TP2 HBM)，无外层装饰灰框 */}
      <text x={516} y={48} className="wisp-svg-title">
        Decode (TP2 HBM)
      </text>
      {snap.dLayers.map((cell, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        return (
          <LayerChip
            key={`d-${cell.id}`}
            x={516 + col * 88}
            y={58 + row * 38}
            w={80}
            h={32}
            cell={cell}
          />
        );
      })}
      <rect
        x={516}
        y={136}
        width={168}
        height={22}
        rx={3}
        fill={snap.dFooterHatched ? hatch(snap.dFooterTone) : toneFillVar(snap.dFooterTone)}
        stroke={toneStrokeVar(snap.dFooterTone)}
        strokeWidth={1}
      />
      <text
        x={600}
        y={151}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill={toneStrokeVar(snap.dFooterTone)}
      >
        {snap.dFooter}
      </text>

      {/* 跨区硬件传输连线 */}
      <FlowPath
        d="M 186 72 L 246 72"
        tone="active"
        active={snap.linkPRdma}
        dimmed={mode === 'host-hit'}
        flow={snap.linkPRdma}
        strokeWidth={1.8}
      />
      <FlowPath
        d="M 454 72 L 514 72"
        tone="active"
        active={snap.linkRdmaD}
        dimmed={mode === 'd2rh' || mode === 'host-hit'}
        flow={snap.linkRdmaD}
        strokeWidth={1.8}
      />
      <FlowPath
        d="M 350 98 L 350 114"
        tone="active"
        active={snap.linkRdmaDram}
        dimmed={mode !== 'd2rh'}
        flow={snap.linkRdmaDram}
        strokeWidth={1.6}
      />
      <FlowPath
        d="M 454 140 L 514 140"
        tone="active"
        active={snap.linkDramD}
        dimmed={mode === 'pull' || mode === 'push'}
        flow={snap.linkDramD}
        strokeWidth={1.8}
      />

      {/* 下方 4 轨共享时间轴对照 */}
      <SvgScrubber
        x={16}
        y={202}
        width={668}
        duration={PD_AXIS_MAX_MS}
        t={t}
        onSeek={onSeek}
        tracks={tracks}
        activeTrackId={mode}
        onSelectTrack={(id) => onSelectMode(id as PdModeId)}
        labelWidth={184}
        rowHeight={22}
        rowGap={8}
        ticks={[...PD_TICKS]}
        unit="ms"
        formatCursor={(val) => `${val.toFixed(1)} ms`}
      />
    </SvgStage>
  );
}

export default function MooncakePdFlowInteractive({
  title = '图 1：Mooncake PD 分离四模式时序交互实验',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);
  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<PdModeId>('pull');
  const timeline = useTimeline({
    duration: PD_AXIS_MAX_MS,
    initialT: 9.5,
    loop: true,
    autoPlay: true,
    observeRef: figureRef,
  });

  const modeSpec = useMemo(() => PD_MODES.find((m) => m.id === mode) ?? PD_MODES[0], [mode]);
  const snap = useMemo(() => evalPdTopologyAt(mode, timeline.t), [mode, timeline.t]);
  const liveCaption = `${modeSpec.caption} 当前时刻 $t = ${timeline.t.toFixed(1)}\\text{ ms}$：${snap.phaseNote}`;

  const handleSelectMode = (nextMode: PdModeId) => {
    setMode(nextMode);
    timeline.replay();
  };

  const handleReset = () => {
    setMode('pull');
    timeline.replay();
  };

  return (
    <InteractiveFigure
      figureRef={figureRef}
      title={title}
      label="Mooncake PD 分离硬件拓扑与四模式共享时间轴"
      wide
      caption={liveCaption}
      onReset={handleReset}
      playback={{
        playing: timeline.playing,
        onToggle: timeline.toggle,
        label: timeline.playing ? '暂停时间轴' : '播放时间轴',
      }}
      headerExtra={
        <span className="wisp-pill" data-tone={modeSpec.vramLockMs === 0 ? 'done' : 'active'}>
          {modeSpec.modeName}
        </span>
      }
    >
      <PdTopologyStage
        mode={mode}
        t={timeline.t}
        onSelectMode={handleSelectMode}
        onSeek={timeline.seek}
      />
    </InteractiveFigure>
  );
}
