import { useCallback, useMemo, useRef, useState } from 'react';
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
  STREAM_MODE_ORDER,
  STREAM_PIPELINE_MODES,
  STREAM_TICKS,
  STREAM_TOTAL_TIME,
  buildStreamEventPipelineSteps,
  evalStreamTopologyAt,
  type StreamPipelineMode,
} from './steps';

export { buildStreamEventPipelineSteps };

const LEGEND_ITEMS = [
  { label: 'Host 发射', tone: 'active' as const },
  { label: '执行 / Event 放行', tone: 'done' as const },
  { label: '阻塞 / 空泡', tone: 'error' as const, hatched: true },
];

function StreamTopologyStage({
  mode,
  t,
  onSelectMode,
  onSeek,
}: {
  mode: StreamPipelineMode;
  t: number;
  onSelectMode: (id: StreamPipelineMode) => void;
  onSeek: (nextT: number) => void;
}) {
  const { hatch } = useSvgDefs();
  const spec = STREAM_PIPELINE_MODES[mode];
  const snap = useMemo(() => evalStreamTopologyAt(mode, t), [mode, t]);

  const tracks: ScrubberTrack[] = useMemo(
    () =>
      STREAM_MODE_ORDER.map((id) => ({
        id,
        label: STREAM_PIPELINE_MODES[id].label,
        sublabel: STREAM_PIPELINE_MODES[id].sublabel,
        blocks: STREAM_PIPELINE_MODES[id].scrubberBlocks,
      })),
    [],
  );

  const sqeTokens = ['K_1', 'K_2', mode === 'dual_event' ? 'S_1' : 'K_3', 'K_4'] as const;

  return (
    <SvgStage
      height={340}
      ariaLabel="Host CPU、Compute Stream、Comm Stream 与 Event 同步门硬件拓扑与四模式对比"
    >
      {/* 顶部图例与代数不变量 */}
      <SvgLegend x={16} y={10} items={LEGEND_ITEMS} itemGap={122} />
      <SvgTex x={684} y={15} width={260} height={22} anchor="end" tex={spec.headerTex} size={12} />

      {/* 左区：Host CPU (SQE)，无外层装饰灰框 */}
      <text x={16} y={50} className="wisp-svg-title">
        Host CPU (TaskQueue)
      </text>
      {sqeTokens.map((tokTex, i) => {
        const s = i * 12;
        const done = t >= s + 12;
        const cur = t >= s && t < s + 12;
        const blocked = mode === 'host_sync_trap' && i >= 2 && t >= 24 && t < 62;
        const tone = blocked ? 'error' : cur ? 'active' : done ? 'done' : 'neutral';
        const cx = 16 + i * 42;
        return (
          <g key={`hq-${tokTex}-${i}`}>
            {cur && !blocked && (
              <rect
                x={cx - 2}
                y={58}
                width={42}
                height={32}
                rx={4}
                fill="none"
                stroke={toneStrokeVar('active')}
                strokeWidth={1.6}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={cx}
              y={60}
              width={38}
              height={28}
              rx={3}
              fill={blocked ? hatch('error') : toneFillVar(tone)}
              stroke={toneStrokeVar(tone)}
              strokeWidth={cur ? 1.4 : 1}
              strokeDasharray={tone === 'neutral' ? '2 2' : undefined}
            />
            <SvgTex x={cx + 19} y={74} width={34} height={20} tex={tokTex} tone={tone} size={12} />
          </g>
        );
      })}
      {snap.hostSending && (
        <rect
          x={13.5}
          y={101.5}
          width={169}
          height={49}
          rx={5}
          fill="none"
          stroke={toneStrokeVar(snap.hostTone)}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={16}
        y={104}
        width={164}
        height={44}
        rx={4}
        fill={snap.hostHatched ? hatch(snap.hostTone) : toneFillVar(snap.hostTone)}
        stroke={toneStrokeVar(snap.hostTone)}
        strokeWidth={1.1}
      />
      <text
        x={98}
        y={130}
        textAnchor="middle"
        className="wisp-svg-lbl"
        fill={toneStrokeVar(snap.hostTone)}
      >
        {snap.hostShort}
      </text>

      {/* 中区：Compute Stream (SQ0) 与 Comm Stream (SQ1) */}
      {snap.sq0Short.startsWith('执行') && (
        <rect
          x={241.5}
          y={41.5}
          width={225}
          height={53}
          rx={5}
          fill="none"
          stroke={toneStrokeVar(snap.sq0Tone)}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={244}
        y={44}
        width={220}
        height={48}
        rx={4}
        fill={snap.sq0Hatched ? hatch(snap.sq0Tone) : toneFillVar(snap.sq0Tone)}
        stroke={toneStrokeVar(snap.sq0Tone)}
        strokeWidth={1.2}
        strokeDasharray={snap.sq0Dashed ? '4 3' : undefined}
      />
      <text x={256} y={63} className="wisp-svg-title">
        Compute (SQ0)
      </text>
      <text x={256} y={82} className="wisp-svg-lbl">
        {snap.sq0Short}
      </text>

      {mode === 'dual_event' && t >= 26 && t < 70 && (
        <rect
          x={241.5}
          y={101.5}
          width={225}
          height={53}
          rx={5}
          fill="none"
          stroke={toneStrokeVar(snap.sq1Tone)}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={244}
        y={104}
        width={220}
        height={48}
        rx={4}
        fill={snap.sq1Hatched ? hatch(snap.sq1Tone) : toneFillVar(snap.sq1Tone)}
        stroke={toneStrokeVar(snap.sq1Tone)}
        strokeWidth={1.2}
        strokeDasharray={snap.sq1Dashed ? '4 3' : undefined}
      />
      <text x={256} y={123} className="wisp-svg-title">
        Comm (SQ1)
      </text>
      <text x={256} y={142} className="wisp-svg-lbl">
        {snap.sq1Short}
      </text>

      {/* 右区：Event 同步门与 CQ 门，无外层装饰灰框 */}
      <g opacity={mode === 'dual_event' ? 1 : 0.48} className="wisp-svg-fade">
        <rect
          x={526}
          y={44}
          width={158}
          height={48}
          rx={4}
          fill={toneFillVar(snap.forkGateTone)}
          stroke={toneStrokeVar(snap.forkGateTone)}
          strokeWidth={snap.forkGateActive ? 1.4 : 1}
          strokeDasharray={!snap.forkGateActive ? '3 2' : undefined}
        />
        <SvgTex
          x={538}
          y={60}
          width={80}
          height={20}
          anchor="start"
          tex={'E_{\\text{fork}}'}
          tone={snap.forkGateTone}
          size={12.5}
        />
        <text x={538} y={82} className="wisp-svg-lbl">
          {snap.forkShort}
        </text>
      </g>

      <rect
        x={526}
        y={104}
        width={158}
        height={48}
        rx={4}
        fill={snap.joinGateHatched ? hatch(snap.joinGateTone) : toneFillVar(snap.joinGateTone)}
        stroke={toneStrokeVar(snap.joinGateTone)}
        strokeWidth={snap.joinGateActive ? 1.4 : 1}
        strokeDasharray={!snap.joinGateActive ? '3 2' : undefined}
      />
      <SvgTex
        x={538}
        y={120}
        width={120}
        height={20}
        anchor="start"
        tex={snap.joinGateTex}
        tone={snap.joinGateTone}
        size={12.5}
      />
      <text x={538} y={142} className="wisp-svg-lbl">
        {snap.joinShort}
      </text>

      {/* 硬件通道连线 */}
      <FlowPath
        d="M 182 68 L 242 68"
        tone="active"
        active={snap.hostSending}
        flow={snap.hostSending}
        strokeWidth={1.8}
      />
      <FlowPath
        d="M 182 128 L 242 128"
        tone="active"
        active={snap.hostSendingToSq1}
        dimmed={mode !== 'dual_event'}
        flow={snap.hostSendingToSq1}
        strokeWidth={1.6}
      />
      <FlowPath
        d="M 464 58 L 524 58"
        tone="done"
        active={snap.forkGateActive}
        dimmed={mode !== 'dual_event'}
        flow={mode === 'dual_event' && t >= 22 && t <= 36}
        strokeWidth={1.6}
      />
      <FlowPath
        d="M 524 76 L 464 116"
        tone="done"
        active={snap.forkGateActive}
        dimmed={mode !== 'dual_event'}
        flow={mode === 'dual_event' && t >= 26 && t <= 42}
        strokeWidth={1.6}
      />
      <FlowPath
        d="M 464 136 L 524 136"
        tone="done"
        active={mode === 'dual_event' && t >= 70}
        dimmed={mode !== 'dual_event'}
        flow={mode === 'dual_event' && t >= 66 && t <= 76}
        strokeWidth={1.6}
      />
      <FlowPath
        d="M 524 120 L 464 78"
        tone="done"
        active={mode === 'dual_event' && t >= 70}
        dimmed={mode !== 'dual_event'}
        flow={mode === 'dual_event' && t >= 70 && t <= 84}
        strokeWidth={1.6}
      />
      <FlowPath
        d="M 354 44 Q 268 24 182 54"
        tone="error"
        dashed
        active={snap.cqReturnActive}
        dimmed={mode !== 'host_sync_trap'}
        flow={snap.cqReturnActive}
        strokeWidth={1.6}
      />

      {/* 下方 4 轨共享时间轴 */}
      <SvgScrubber
        x={16}
        y={202}
        width={668}
        duration={STREAM_TOTAL_TIME}
        t={t}
        onSeek={onSeek}
        tracks={tracks}
        activeTrackId={mode}
        onSelectTrack={(id) => onSelectMode(id as StreamPipelineMode)}
        labelWidth={154}
        rowHeight={22}
        rowGap={8}
        ticks={[...STREAM_TICKS]}
        unit="μs"
        formatCursor={(val) => `${val.toFixed(0)} μs`}
      />
    </SvgStage>
  );
}

export default function StreamEventPipelineInteractive({ title }: { title?: string }) {
  assertMaxHues(['active', 'done', 'error']);
  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<StreamPipelineMode>('dual_event');
  const timeline = useTimeline({
    duration: STREAM_TOTAL_TIME,
    initialT: 36,
    loop: true,
    autoPlay: true,
    observeRef: figureRef,
  });

  const spec = STREAM_PIPELINE_MODES[mode];
  const snap = useMemo(() => evalStreamTopologyAt(mode, timeline.t), [mode, timeline.t]);
  const resolvedTitle = title ?? '单流排队、多流 Event 同步、发射气泡与主机同步陷阱交互推演';

  const handleSelectMode = useCallback(
    (nextMode: StreamPipelineMode) => {
      setMode(nextMode);
      timeline.replay();
    },
    [timeline],
  );

  const handleReset = useCallback(() => {
    setMode('dual_event');
    timeline.replay();
  }, [timeline]);

  const liveCaption = `${spec.caption} 当前时刻 $t = ${timeline.t.toFixed(0)}\\,\\mu\\text{s}$：${snap.phaseNote}`;

  return (
    <InteractiveFigure
      figureRef={figureRef}
      title={resolvedTitle}
      label={resolvedTitle}
      wide
      caption={liveCaption}
      onReset={handleReset}
      playback={{
        playing: timeline.playing,
        onToggle: timeline.toggle,
        label: timeline.playing ? '暂停时间轴' : '播放时间轴',
      }}
      headerExtra={
        <span className="wisp-pill" data-tone={spec.badgeTone}>
          {spec.syncMechanism}
        </span>
      }
    >
      <StreamTopologyStage
        mode={mode}
        t={timeline.t}
        onSelectMode={handleSelectMode}
        onSeek={timeline.seek}
      />
    </InteractiveFigure>
  );
}
