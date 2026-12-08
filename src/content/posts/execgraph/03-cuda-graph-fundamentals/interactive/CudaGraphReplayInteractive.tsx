import { useRef, useState } from 'react';
import {
  FlowPath,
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
  type ScrubberTrackBlock,
} from '@/interactive/kit';

export type ReplayBatchSize = '1' | '8';

const N_OPS = 16;
const EAGER_LAUNCH_US = 10;
const GRAPH_LAUNCH_US = 25;
const DURATION_US = 175;

interface OpWindow {
  start: number;
  dur: number;
}

function buildSchedule(batch: ReplayBatchSize): {
  kernelUs: number;
  eagerEnd: number;
  graphEnd: number;
  eagerCompute: OpWindow[];
  graphCompute: OpWindow[];
  tracks: ScrubberTrack[];
} {
  const kernelUs = batch === '1' ? 2.5 : 8.5;
  const eagerLaunchBlocks: ScrubberTrackBlock[] = [];
  const eagerGpuBlocks: ScrubberTrackBlock[] = [
    { start: 0, dur: EAGER_LAUNCH_US, label: '等待发射', tone: 'error', hatched: true },
  ];
  const eagerCompute: OpWindow[] = [];

  for (let i = 0; i < N_OPS; i++) {
    const lStart = i * EAGER_LAUNCH_US;
    eagerLaunchBlocks.push({
      start: lStart,
      dur: EAGER_LAUNCH_US,
      label: i === 0 ? 'cudaLaunch' : undefined,
      tone: 'active',
    });

    const kStart = lStart + EAGER_LAUNCH_US;
    eagerCompute.push({ start: kStart, dur: kernelUs });
    eagerGpuBlocks.push({
      start: kStart,
      dur: kernelUs,
      tone: 'done',
    });

    if (i < N_OPS - 1) {
      const nextStart = (i + 1) * EAGER_LAUNCH_US + EAGER_LAUNCH_US;
      const gap = nextStart - (kStart + kernelUs);
      if (gap > 0) {
        eagerGpuBlocks.push({
          start: kStart + kernelUs,
          dur: gap,
          tone: 'error',
          hatched: true,
        });
      }
    }
  }

  const graphLaunchBlocks: ScrubberTrackBlock[] = [
    { start: 0, dur: GRAPH_LAUNCH_US, label: 'cudaGraphLaunch', tone: 'active' },
  ];
  const graphGpuBlocks: ScrubberTrackBlock[] = [
    { start: 0, dur: GRAPH_LAUNCH_US, label: '等待图发射', tone: 'neutral', dashed: true },
  ];
  const graphCompute: OpWindow[] = [];

  for (let i = 0; i < N_OPS; i++) {
    const kStart = GRAPH_LAUNCH_US + i * kernelUs;
    graphCompute.push({ start: kStart, dur: kernelUs });
    graphGpuBlocks.push({
      start: kStart,
      dur: kernelUs,
      tone: 'done',
    });
  }

  const eagerEnd = N_OPS * EAGER_LAUNCH_US + kernelUs;
  const graphEnd = GRAPH_LAUNCH_US + N_OPS * kernelUs;

  const tracks: ScrubberTrack[] = [
    {
      id: 'eager-cpu',
      label: 'Eager CPU',
      sublabel: '16x cudaLaunch',
      blocks: eagerLaunchBlocks,
    },
    {
      id: 'eager-gpu',
      label: 'Eager GPU',
      sublabel: batch === '1' ? '微秒级算子空等' : '窄间隙串行',
      blocks: eagerGpuBlocks,
    },
    {
      id: 'graph-cpu',
      label: 'Graph CPU',
      sublabel: '1x GraphLaunch',
      blocks: graphLaunchBlocks,
    },
    {
      id: 'graph-gpu',
      label: 'Graph GPU',
      sublabel: '片上连续排空',
      blocks: graphGpuBlocks,
    },
  ];

  return { kernelUs, eagerEnd, graphEnd, eagerCompute, graphCompute, tracks };
}

function countFinished(windows: readonly OpWindow[], t: number): number {
  let count = 0;
  for (const w of windows) {
    if (t >= w.start + w.dur - 1e-6) {
      count += 1;
    }
  }
  return count;
}

function findActiveIndex(windows: readonly OpWindow[], t: number): number {
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (t >= w.start && t < w.start + w.dur) {
      return i;
    }
  }
  return -1;
}

export default function CudaGraphReplayInteractive({
  title = '图 3：Eager 主机发射瓶颈与 CUDA Graph 单次重放壁钟时间轴',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const { hatch } = useSvgDefs();
  const figureRef = useRef<HTMLElement>(null);
  const [batch, setBatch] = useState<ReplayBatchSize>('1');
  const tl = useTimeline({
    duration: DURATION_US,
    initialT: 70,
    defaultSpeed: 1,
    loop: true,
    autoPlay: true,
    observeRef: figureRef,
  });

  const sched = buildSchedule(batch);
  const eagerDone = countFinished(sched.eagerCompute, tl.t);
  const graphDone = countFinished(sched.graphCompute, tl.t);
  const speedup = (sched.eagerEnd / sched.graphEnd).toFixed(2);
  const eagerIdleUs = (sched.eagerEnd - N_OPS * sched.kernelUs).toFixed(1);

  const eagerLaunchIdx =
    tl.t < N_OPS * EAGER_LAUNCH_US ? Math.floor(tl.t / EAGER_LAUNCH_US) + 1 : -1;
  const eagerCpuBusy = eagerLaunchIdx > 0;
  const eagerGpuIdx = findActiveIndex(sched.eagerCompute, tl.t);
  const eagerGpuBusy = eagerGpuIdx >= 0;
  const eagerGpuDone = tl.t >= sched.eagerEnd;

  const graphCpuBusy = tl.t < GRAPH_LAUNCH_US;
  const graphGpuIdx = findActiveIndex(sched.graphCompute, tl.t);
  const graphGpuBusy = graphGpuIdx >= 0;
  const graphGpuDone = tl.t >= sched.graphEnd;

  const caption =
    batch === '1'
      ? `小批量 $B=1$（单算子仅 $2.5\\,\\mu\\text{s}$）：Eager 逐次发射让 GPU 累计空等 $${eagerIdleUs}\\,\\mu\\text{s}$；CUDA Graph 用单次 $25\\,\\mu\\text{s}$ 发射换取连续排空，16 算子窗口从 $162.5\\,\\mu\\text{s}$ 缩至 $65.0\\,\\mu\\text{s}$（$${speedup}\\times$）。`
      : `增大至 $B=8$（单算子增至 $8.5\\,\\mu\\text{s}$）：GPU 计算宽度接近 $10\\,\\mu\\text{s}$ 发射间隔，Eager 空等降至 $${eagerIdleUs}\\,\\mu\\text{s}$，CUDA Graph 窗口加速比收敛至 $${speedup}\\times$。`;

  return (
    <InteractiveFigure
      figureRef={figureRef}
      title={title}
      label="Eager 串行发射与 CUDA Graph 单次重放壁钟时间轴对比"
      caption={caption}
      onReset={() => {
        setBatch('1');
        tl.replay();
      }}
      playback={{
        playing: tl.playing,
        onToggle: tl.toggle,
        label: tl.playing ? '暂停时间轴' : '播放时间轴',
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换解码批大小"
          value={batch}
          onChange={(next) => {
            setBatch(next);
            tl.replay();
          }}
          options={[
            { id: '1', label: 'B = 1 (主机发射主导)' },
            { id: '8', label: 'B = 8 (算力接近饱和)' },
          ]}
        />
      }
    >
      <SvgStage width={700} height={372} ariaLabel="Eager 与 CUDA Graph Replay 四轨壁钟时间轴画布">
        <SvgLegend
          x={16}
          y={10}
          itemGap={128}
          items={[
            { label: 'CPU 发射开销', tone: 'active' },
            { label: 'GPU 算子执行', tone: 'done' },
            { label: 'GPU 发射空等', tone: 'error', hatched: true },
          ]}
        />
        <SvgTex
          x={684}
          y={16}
          width={250}
          anchor="end"
          size={11.5}
          tone={batch === '1' ? 'error' : 'done'}
          tex={
            batch === '1'
              ? 'B=1:\\; t_{\\text{kern}}=2.5\\,\\mu\\text{s} \\ll T_{\\text{launch}}'
              : 'B=8:\\; t_{\\text{kern}}=8.5\\,\\mu\\text{s} \\approx T_{\\text{launch}}'
          }
        />

        {/* Live Eager CPU -> GPU status row */}
        {eagerCpuBusy && (
          <rect
            x={13.5}
            y={35.5}
            width={195}
            height={33}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('active')}
            strokeWidth={1.7}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={16}
          y={38}
          width={190}
          height={28}
          rx={4}
          fill={eagerCpuBusy ? toneFillVar('active') : 'var(--wisp-bg)'}
          stroke={toneStrokeVar(eagerCpuBusy ? 'active' : 'done')}
          strokeWidth={eagerCpuBusy ? 1.4 : 1}
        />
        <text
          x={26}
          y={56}
          className="wisp-svg-mono"
          fill={toneStrokeVar(eagerCpuBusy ? 'active' : 'done')}
        >
          {eagerCpuBusy ? `Eager CPU: cudaLaunch #${eagerLaunchIdx}` : 'Eager CPU: 16 次发射完成'}
        </text>
        <FlowPath
          d="M 208 52 L 266 52"
          tone="active"
          active={eagerCpuBusy}
          flow={eagerCpuBusy}
          speed="fast"
          dashed={!eagerCpuBusy}
          strokeWidth={1.8}
        />
        {eagerGpuBusy && (
          <rect
            x={265.5}
            y={35.5}
            width={421}
            height={33}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('done')}
            strokeWidth={1.7}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={268}
          y={38}
          width={416}
          height={28}
          rx={4}
          fill={
            eagerGpuBusy ? toneFillVar('done') : eagerGpuDone ? toneFillVar('done') : hatch('error')
          }
          stroke={toneStrokeVar(eagerGpuBusy || eagerGpuDone ? 'done' : 'error')}
          strokeWidth={eagerGpuBusy ? 1.4 : 1}
        />
        <text
          x={280}
          y={56}
          className="wisp-svg-mono"
          fill={toneStrokeVar(eagerGpuBusy || eagerGpuDone ? 'done' : 'error')}
        >
          {eagerGpuBusy
            ? `Eager GPU: 执行算子 #${eagerGpuIdx + 1} (${sched.kernelUs} us)`
            : eagerGpuDone
              ? `Eager GPU: 16 算子完成 (${sched.eagerEnd.toFixed(1)} us)`
              : 'Eager GPU: 空等主机发射 Doorbell'}
        </text>

        {/* Live Graph CPU -> GPU status row */}
        {graphCpuBusy && (
          <rect
            x={13.5}
            y={71.5}
            width={195}
            height={33}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('active')}
            strokeWidth={1.7}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={16}
          y={74}
          width={190}
          height={28}
          rx={4}
          fill={graphCpuBusy ? toneFillVar('active') : toneFillVar('done')}
          stroke={toneStrokeVar(graphCpuBusy ? 'active' : 'done')}
          strokeWidth={graphCpuBusy ? 1.4 : 1}
        />
        <text
          x={26}
          y={92}
          className="wisp-svg-mono"
          fill={toneStrokeVar(graphCpuBusy ? 'active' : 'done')}
        >
          {graphCpuBusy ? 'Graph CPU: cudaGraphLaunch' : 'Graph CPU: 单次发射已释放'}
        </text>
        <FlowPath
          d="M 208 88 L 266 88"
          tone={graphCpuBusy ? 'active' : 'done'}
          active={graphCpuBusy || graphGpuBusy}
          flow={graphCpuBusy || graphGpuBusy}
          speed="fast"
          dashed={!graphCpuBusy && !graphGpuBusy}
          strokeWidth={1.8}
        />
        {graphGpuBusy && (
          <rect
            x={265.5}
            y={71.5}
            width={421}
            height={33}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('done')}
            strokeWidth={1.7}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={268}
          y={74}
          width={416}
          height={28}
          rx={4}
          fill={graphGpuBusy || graphGpuDone ? toneFillVar('done') : 'var(--wisp-bg)'}
          stroke={toneStrokeVar(graphGpuBusy || graphGpuDone ? 'done' : 'neutral')}
          strokeWidth={graphGpuBusy ? 1.4 : 1}
          strokeDasharray={!graphGpuBusy && !graphGpuDone ? '3 2' : undefined}
        />
        <text
          x={280}
          y={92}
          className="wisp-svg-mono"
          fill={toneStrokeVar(graphGpuBusy || graphGpuDone ? 'done' : 'neutral')}
        >
          {graphGpuBusy
            ? `Graph GPU: 片上连续排空 #${graphGpuIdx + 1} / ${N_OPS}`
            : graphGpuDone
              ? `Graph GPU: 16 算子连续排空 (${sched.graphEnd.toFixed(1)} us)`
              : 'Graph GPU: 等待单次 GraphLaunch'}
        </text>

        <SvgScrubber
          x={16}
          y={122}
          width={668}
          duration={DURATION_US}
          t={tl.t}
          onSeek={tl.seek}
          labelWidth={136}
          rowHeight={24}
          rowGap={10}
          ticks={[0, 35, 70, 105, 140, 175]}
          unit=" us"
          formatCursor={(val) => `${val.toFixed(0)} us`}
          tracks={sched.tracks}
        />

        <line x1={16} y1={280} x2={684} y2={280} stroke="var(--wisp-border)" strokeWidth={1} />

        <VisualBar
          x={16}
          y={292}
          labelWidth={126}
          maxWidth={372}
          height={14}
          ratio={eagerDone / N_OPS}
          label="Eager 完成进度"
          valueText={`${eagerDone} / ${N_OPS} 算子 (${sched.eagerEnd.toFixed(1)} us)`}
          tone={batch === '1' ? 'error' : 'active'}
          hatched={batch === '1'}
        />
        <VisualBar
          x={16}
          y={316}
          labelWidth={126}
          maxWidth={372}
          height={14}
          ratio={graphDone / N_OPS}
          label="Graph 完成进度"
          valueText={`${graphDone} / ${N_OPS} 算子 (${sched.graphEnd.toFixed(1)} us)`}
          tone="done"
        />

        <SvgTex
          x={16}
          y={352}
          width={360}
          anchor="start"
          size={12}
          tone={batch === '1' ? 'done' : 'active'}
          text={
            batch === '1'
              ? `加速比 $${speedup}\\times$（消除 $${eagerIdleUs}\\,\\mu\\text{s}$ 发射空等）`
              : `加速比 $${speedup}\\times$（计算变宽，发射占比收敛）`
          }
        />
        <SvgTex
          x={684}
          y={352}
          width={290}
          anchor="end"
          size={12}
          muted
          tex={`T_{\\text{Eager}}=${sched.eagerEnd.toFixed(1)}\\,\\mu\\text{s} \\;\\text{vs}\\; T_{\\text{Graph}}=${sched.graphEnd.toFixed(1)}\\,\\mu\\text{s}`}
        />
      </SvgStage>
    </InteractiveFigure>
  );
}
