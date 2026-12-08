import { useMemo, useRef, useState } from 'react';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  SvgLegend,
  SvgScrubber,
  SvgStage,
  SvgTex,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  useTimeline,
  type ScrubberTrack,
} from '@/interactive/kit';
import {
  LIFECYCLE_DURATION,
  LIFECYCLE_MILESTONES,
  MODE_SPECS,
  buildRequestLifecycleSteps,
  sampleLifecycleAt,
  type LifecycleSnapshot,
  type ModeKey,
  type ProcessId,
  type ProcessSnapshot,
} from './steps';

export { buildRequestLifecycleSteps };

const MODE_OPTIONS = [
  { id: 'v1' as const, label: MODE_SPECS.v1.label },
  { id: 'single' as const, label: MODE_SPECS.single.label },
] as const;

const TRACKS: readonly ScrubberTrack[] = [
  {
    id: 'v1_api',
    label: 'V1 · APIServer',
    sublabel: '异步分词 / SSE',
    blocks: [
      { start: 0, dur: 3, label: 'A分', tone: 'active' },
      { start: 8, dur: 3, label: 'B分', tone: 'active' },
      { start: 12, dur: 2, label: 'A解', tone: 'active' },
      { start: 16, dur: 3, label: 'C分', tone: 'active' },
      { start: 20, dur: 2, label: 'B解', tone: 'active' },
    ],
  },
  {
    id: 'v1_gpu',
    label: 'V1 · Core+GPU',
    sublabel: '8 ms 零空泡',
    blocks: [
      { start: 3, dur: 1, label: '调', tone: 'done' },
      { start: 4, dur: 8, label: 'GPU Req A', tone: 'done' },
      { start: 11, dur: 1, tone: 'done' },
      { start: 12, dur: 8, label: 'GPU Req B', tone: 'done' },
      { start: 19, dur: 1, tone: 'done' },
      { start: 20, dur: 8, label: 'GPU Req C', tone: 'done' },
    ],
  },
  {
    id: 'single',
    label: '单进程串行',
    sublabel: '14 ms · 6ms 空泡',
    blocks: [
      { start: 0, dur: 3, label: 'A分', tone: 'error', hatched: true },
      { start: 3, dur: 1, tone: 'error', hatched: true },
      { start: 4, dur: 8, label: 'GPU Req A', tone: 'done' },
      { start: 12, dur: 6, label: 'GPU 空泡 6ms', tone: 'error', hatched: true },
      { start: 18, dur: 8, label: 'GPU Req B', tone: 'done' },
      { start: 26, dur: 2, tone: 'error', hatched: true },
    ],
  },
];

const COMPACT_REQ_LABEL: Record<string, string> = {
  事件循环空闲: '异步空闲',
  队列背压就绪: '队列就绪',
  冷启首步预热: '首步前导',
  'Req C 已完成': '本批完成',
};

function compactBadge(raw: string): string {
  return COMPACT_REQ_LABEL[raw] ?? raw;
}

export default function RequestLifecycleInteractive({
  title = '图 5：vLLM V1 请求全生命周期演示',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const timeline = useTimeline({
    duration: LIFECYCLE_DURATION,
    initialT: 13,
    loop: true,
    autoPlay: true,
    observeRef: figureRef,
  });

  const [mode, setMode] = useState<ModeKey>('v1');
  const snap = useMemo(() => sampleLifecycleAt(timeline.t, mode), [timeline.t, mode]);

  const handleModeChange = (nextMode: ModeKey) => {
    setMode(nextMode);
    timeline.replay();
  };

  const handleSelectTrack = (trackId: string) => {
    const nextMode: ModeKey = trackId === 'single' ? 'single' : 'v1';
    if (nextMode !== mode) {
      setMode(nextMode);
      timeline.replay();
    }
  };

  const handleActivateProcess = (id: ProcessId) => {
    if (id === 'api') {
      timeline.seek(mode === 'v1' ? 13 : 1.5);
    } else if (id === 'core') {
      timeline.seek(mode === 'v1' ? 11.5 : 3.5);
    } else {
      timeline.seek(mode === 'v1' ? 21 : 15);
    }
  };

  return (
    <InteractiveFigure
      figureRef={figureRef}
      title={title}
      label="vLLM V1 三层异步流水线与单进程串行阻塞全生命周期对比动画"
      onReset={() => {
        setMode('v1');
        timeline.replay();
      }}
      playback={{
        playing: timeline.playing,
        onToggle: timeline.toggle,
        label: timeline.playing ? '暂停时间轴' : '播放时间轴',
      }}
      headerExtra={
        <Segmented
          options={MODE_OPTIONS}
          value={mode}
          onChange={handleModeChange}
          ariaLabel="切换架构执行模式"
        />
      }
      controls={
        <div className="wisp-play-bar" role="group" aria-label="跳转关键时刻">
          {LIFECYCLE_MILESTONES.map((ms) => (
            <button
              key={ms.id}
              type="button"
              className="wisp-play-btn"
              data-active={Math.abs(timeline.t - ms.t) < 0.75 ? 'true' : undefined}
              onClick={() => timeline.seek(ms.t)}
            >
              {ms.label}
            </button>
          ))}
        </div>
      }
      caption={snap.caption}
    >
      <LifecycleStageSvg
        snap={snap}
        onSeek={timeline.seek}
        onSelectTrack={handleSelectTrack}
        onActivateProcess={handleActivateProcess}
      />
    </InteractiveFigure>
  );
}

function LifecycleStageSvg({
  snap,
  onSeek,
  onSelectTrack,
  onActivateProcess,
}: {
  snap: LifecycleSnapshot;
  onSeek: (nextT: number) => void;
  onSelectTrack: (trackId: string) => void;
  onActivateProcess: (id: ProcessId) => void;
}) {
  const { hatch } = useSvgDefs();
  const isV1 = snap.mode === 'v1';

  const hasIpcFwd = snap.packets.some((p) => p.bridge === 'ipc' && p.direction === 'fwd');
  const hasIpcRet = snap.packets.some((p) => p.bridge === 'ipc' && p.direction === 'ret');
  const hasShmFwd = snap.packets.some((p) => p.bridge === 'shm' && p.direction === 'fwd');
  const hasShmRet = snap.packets.some((p) => p.bridge === 'shm' && p.direction === 'ret');

  const renderProcessBox = (
    proc: ProcessSnapshot,
    x: number,
    titleText: string,
    ariaLabel: string,
  ) => {
    const isSel = proc.active;
    const fillVal = proc.bubble
      ? hatch('error')
      : isSel
        ? toneFillVar(proc.tone)
        : 'var(--wisp-surface)';
    const strokeVal = isSel
      ? toneStrokeVar(proc.tone)
      : proc.bubble
        ? toneStrokeVar('error')
        : 'var(--wisp-border)';
    const badgeFill = proc.bubble ? toneFillVar('error') : 'var(--wisp-bg)';
    const badgeColor = proc.bubble
      ? toneStrokeVar('error')
      : isSel
        ? toneStrokeVar(proc.tone)
        : 'var(--wisp-muted)';
    const barW = Math.round(152 * Math.max(0, Math.min(1, proc.progress)));

    return (
      <InteractiveCell
        label={ariaLabel}
        active={isSel}
        onActivate={() => onActivateProcess(proc.id)}
      >
        <rect
          x={x}
          y={54}
          width={172}
          height={98}
          rx={4}
          fill={fillVal}
          stroke={strokeVal}
          strokeWidth={isSel ? 2 : 1.15}
          strokeDasharray={proc.bubble ? '4 2' : undefined}
        />
        <text
          x={x + 10}
          y={71}
          className="wisp-svg-title"
          fill={isSel || proc.bubble ? strokeVal : 'var(--wisp-fg)'}
        >
          {titleText}
        </text>
        <rect
          x={x + 98}
          y={59}
          width={64}
          height={16}
          rx={3}
          fill={badgeFill}
          stroke={isSel || proc.bubble ? strokeVal : 'var(--wisp-border)'}
          strokeWidth={0.9}
        />
        <text x={x + 130} y={71} textAnchor="middle" className="wisp-svg-mono" fill={badgeColor}>
          {compactBadge(proc.reqTag)}
        </text>

        <text
          x={x + 10}
          y={94}
          className="wisp-svg-lbl"
          fill={
            isSel ? 'var(--wisp-fg)' : proc.bubble ? toneStrokeVar('error') : 'var(--wisp-muted)'
          }
        >
          {proc.action}
        </text>

        <SvgTex
          x={x + 86}
          y={114}
          width={156}
          height={20}
          size={11}
          tex={proc.tex}
          tone={isSel || proc.bubble ? proc.tone : undefined}
          muted={!isSel && !proc.bubble}
        />

        {/* Smooth animated execution progress bar inside process box */}
        <rect
          x={x + 10}
          y={135}
          width={152}
          height={8}
          rx={2}
          fill="var(--wisp-bg)"
          stroke="var(--wisp-border)"
          strokeWidth={0.8}
        />
        {barW > 0 && (
          <rect
            x={x + 10}
            y={135}
            width={barW}
            height={8}
            rx={2}
            fill={proc.bubble ? toneStrokeVar('error') : toneStrokeVar(proc.tone)}
          />
        )}
      </InteractiveCell>
    );
  };

  return (
    <SvgStage
      width={700}
      height={384}
      ariaLabel="vLLM V1 三层异步并发与单进程同步阻塞实时动态对比舞台"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={130}
        items={[
          { label: '前端分词 / SSE', tone: 'active' },
          { label: 'Core / GPU 流水', tone: 'done' },
          { label: '串行 GPU 空泡', tone: 'error', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={15}
        width={260}
        height={22}
        anchor="end"
        size={11.5}
        tone={isV1 ? 'done' : 'error'}
        tex={
          isV1
            ? 'T_{\\text{step}}=\\max(1,\\;8)=8\\text{ ms}'
            : 'T_{\\text{naive}}=3+1+8+2=14\\text{ ms}'
        }
      />

      {/* Mode isolation banner around the 3 process cards */}
      {!isV1 ? (
        <g>
          <rect
            x={10}
            y={34}
            width={680}
            height={126}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('error')}
            strokeDasharray="5 3"
            strokeWidth={1.15}
          />
          <text x={18} y={47} className="wisp-svg-lbl" fill={toneStrokeVar('error')}>
            单进程同步主循环（严格互斥 · 当前仅 1 环节推进）
          </text>
        </g>
      ) : (
        <text x={16} y={47} className="wisp-svg-lbl" fill="var(--wisp-muted)">
          {`三层独立进程异步解耦流水（当前并发推进 ${snap.activeProcessCount} 个进程）`}
        </text>
      )}

      {renderProcessBox(snap.api, 16, 'APIServer', 'APIServer 前端进程模块')}
      {renderProcessBox(snap.core, 264, 'EngineCore', 'EngineCore 调度与块管理模块')}
      {renderProcessBox(snap.worker, 512, 'Worker GPU', 'Worker GPU 执行模块')}

      {/* Bridge 1: APIServer <-> EngineCore */}
      <FlowPath
        d="M 192 88 L 260 88"
        tone="active"
        active={isV1 || hasIpcFwd}
        flow={isV1 || hasIpcFwd}
        speed={hasIpcFwd ? 'fast' : 'slow'}
        dashed={!isV1 && !hasIpcFwd}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 260 124 L 192 124"
        tone="active"
        active={isV1 || hasIpcRet}
        flow={isV1 || hasIpcRet}
        speed={hasIpcRet ? 'fast' : 'slow'}
        dashed={!isV1 && !hasIpcRet}
        strokeWidth={1.7}
      />
      <text
        x={226}
        y={110}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill={isV1 ? toneStrokeVar('active') : 'var(--wisp-muted)'}
      >
        {isV1 ? 'ZMQ IPC' : '同步调用'}
      </text>

      {/* Bridge 2: EngineCore <-> Worker */}
      <FlowPath
        d="M 440 88 L 508 88"
        tone="done"
        active={isV1 || hasShmFwd || snap.worker.active}
        flow={isV1 || hasShmFwd}
        speed={hasShmFwd ? 'fast' : 'normal'}
        dashed={!isV1 && !hasShmFwd}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 508 124 L 440 124"
        tone="done"
        active={isV1 || hasShmRet}
        flow={isV1 || hasShmRet}
        speed={hasShmRet ? 'fast' : 'slow'}
        dashed={!isV1 && !hasShmRet}
        strokeWidth={1.7}
      />
      <text
        x={474}
        y={110}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill={isV1 ? toneStrokeVar('done') : 'var(--wisp-muted)'}
      >
        {isV1 ? 'shm_mq' : '同步回读'}
      </text>

      {/* Continuously gliding cross-process payload packets */}
      {snap.packets.map((pkt) => {
        const xStart = pkt.bridge === 'ipc' ? 194 : 442;
        const xEnd = pkt.bridge === 'ipc' ? 258 : 506;
        const px =
          pkt.direction === 'fwd'
            ? xStart + pkt.progress * (xEnd - xStart)
            : xEnd - pkt.progress * (xEnd - xStart);
        const py = pkt.direction === 'fwd' ? 88 : 124;
        const labelY = pkt.direction === 'fwd' ? 72 : 142;

        return (
          <g key={pkt.id} pointerEvents="none">
            <circle cx={px} cy={py} r={9} fill={toneFillVar(pkt.tone)} opacity={0.45} />
            <circle
              cx={px}
              cy={py}
              r={5.2}
              fill={toneStrokeVar(pkt.tone)}
              stroke="var(--wisp-bg)"
              strokeWidth={1.2}
            />
            <SvgTex
              x={px}
              y={labelY}
              width={60}
              height={18}
              size={10.5}
              tex={pkt.tex}
              tone={pkt.tone}
            />
          </g>
        );
      })}

      {/* Synchronized Multi-Lane Scrubber Comparing V1 vs Single-Process at the same t */}
      <SvgScrubber
        x={16}
        y={192}
        width={668}
        duration={LIFECYCLE_DURATION}
        t={snap.t}
        onSeek={onSeek}
        tracks={TRACKS}
        activeTrackId={isV1 ? 'v1_gpu' : 'single'}
        onSelectTrack={onSelectTrack}
        labelWidth={136}
        rowHeight={24}
        rowGap={10}
        ticks={[0, 4, 8, 12, 16, 20, 24, 28]}
        unit="ms"
        formatCursor={(val) => `t=${val.toFixed(1)}ms`}
      />

      {/* Live Equation Row */}
      <SvgTex
        x={350}
        y={324}
        width={660}
        height={24}
        size={12.5}
        tone={isV1 ? 'done' : snap.workerBubble ? 'error' : 'active'}
        tex={snap.formulaTex}
      />

      {/* Live Cumulative Metrics */}
      <line x1={16} y1={344} x2={684} y2={344} stroke="var(--wisp-border)" strokeWidth={1} />
      <VisualBar
        x={16}
        y={354}
        labelWidth={96}
        maxWidth={146}
        height={14}
        ratio={Math.min(1, snap.gpuBusyMs / 24)}
        label="累计 GPU 计算"
        valueText={`${snap.gpuBusyMs.toFixed(1)} ms (${snap.completedSteps} 步)`}
        tone="done"
      />
      <VisualBar
        x={364}
        y={354}
        labelWidth={96}
        maxWidth={146}
        height={14}
        ratio={Math.min(1, snap.gpuBubbleMs / 8)}
        label="步间 GPU 空泡"
        valueText={isV1 ? '0.0 ms (零空泡)' : `${snap.gpuBubbleMs.toFixed(1)} ms (每步 6ms)`}
        tone={isV1 ? 'done' : 'error'}
        hatched={!isV1 && snap.gpuBubbleMs > 0}
      />
    </SvgStage>
  );
}
