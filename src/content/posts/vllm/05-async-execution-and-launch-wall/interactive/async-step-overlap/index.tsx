import { useMemo, useRef, useState } from 'react';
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
} from '@/interactive/kit';
import { buildAsyncStepOverlapSteps } from './steps';

export { buildAsyncStepOverlapSteps };

export interface AsyncStepOverlapInteractiveProps {
  title?: string;
}

type TrackMode = 'sync' | 'async';
type ScenarioMode = 'overlap' | 'deferred';

interface HardwareSnapshot {
  cpuAction: string;
  cpuTex: string;
  cpuBusy: boolean;
  queueSlots: [string, string];
  gpuState: string;
  gpuBubble: boolean;
  copyState: string;
  copyActive: boolean;
  caption: string;
}

function sampleHardware(t: number, track: TrackMode, scenario: ScenarioMode): HardwareSnapshot {
  const isAsync = track === 'async';

  if (scenario === 'deferred') {
    if (!isAsync) {
      if (t < 14) {
        return {
          cpuAction: '调度+发射 Step n+1',
          cpuTex: '\\text{placeholder}=0',
          cpuBusy: true,
          queueSlots: ['Step n+1', '空'],
          gpuState: '空闲等待指令',
          gpuBubble: true,
          copyState: 'copy_stream 空闲',
          copyActive: false,
          caption: `结构化输出同步模式在 $t = ${t.toFixed(0)}\\%$ 由 CPU 发射 Step $n+1$，GPU 处于等待下发的空闲状态。`,
        };
      }
      if (t < 42) {
        return {
          cpuAction: '阻塞 future.result()',
          cpuTex: '\\text{wait D2H}(n+1)',
          cpuBusy: false,
          queueSlots: ['Step n+1', '阻塞'],
          gpuState: '执行 Step n+1',
          gpuBubble: false,
          copyState: '同步 D2H',
          copyActive: true,
          caption: `$t = ${t.toFixed(0)}\\%$ 时 GPU 执行 Step $n+1$，CPU 阻塞在 future.result() 等待真实 token 推进语法 FSM。`,
        };
      }
      if (t < 56) {
        return {
          cpuAction: '更新 FSM + 位掩码',
          cpuTex: '\\text{mask}_{n+2} \\leftarrow \\text{FSM}',
          cpuBusy: true,
          queueSlots: ['准备 Step n+2', '空'],
          gpuState: '等 CPU 掩码气泡',
          gpuBubble: true,
          copyState: 'D2H 已完成',
          copyActive: false,
          caption:
            '同步模式下 CPU 拿到真实 token 后在 $t = 42\\text{–}56\\%$ 计算语法位掩码，GPU 再次空转等待。',
        };
      }
      return {
        cpuAction: '发射 Step n+2',
        cpuTex: '\\text{placeholder}=0',
        cpuBusy: true,
        queueSlots: ['Step n+2', '空'],
        gpuState: '执行 Step n+2',
        gpuBubble: false,
        copyState: 'Step n+2 D2H',
        copyActive: true,
        caption: '掩码就绪后 GPU 恢复执行 Step $n+2$；切换异步轨道可见前向先跑而仅推迟采样。',
      };
    }

    if (t < 42) {
      return {
        cpuAction: '挂起 deferred_step',
        cpuTex: '\\text{placeholder}=+1',
        cpuBusy: true,
        queueSlots: ['Step n+1', 'deferred n+2'],
        gpuState: '执行 Step n+1',
        gpuBubble: false,
        copyState: 'Step n+1 D2H',
        copyActive: true,
        caption:
          '遇到未兑现占位时，step_with_batch_queue 先下发 Step $n+2$ 前向，同时把采样挂起在 deferred_step。',
      };
    }
    if (t < 60) {
      return {
        cpuAction: 'pop(n+1) 算 FSM 掩码',
        cpuTex: '\\text{Draft}_{n+1} \\to \\text{FSM}',
        cpuBusy: true,
        queueSlots: ['Step n+1 已弹', 'deferred n+2'],
        gpuState: '执行 Step n+2 前向',
        gpuBubble: false,
        copyState: 'take_draft_ids',
        copyActive: true,
        caption:
          '关键区别：在 $t = 42\\text{–}60\\%$，GPU 已抢先跑完 Step $n+2$ 前向计算，并行等待 CPU 计算语法位掩码。',
      };
    }
    if (t < 72) {
      return {
        cpuAction: '补发 sample_tokens',
        cpuTex: '\\text{mask}_{n+2} \\to \\text{GPU}',
        cpuBusy: true,
        queueSlots: ['Step n+2', '空'],
        gpuState: '等掩码门控 (12%)',
        gpuBubble: true,
        copyState: 'FSM 就绪',
        copyActive: false,
        caption:
          'Step $n+2$ 前向算完后仅需短暂等待 $12\\%$ 窗口即可补发带掩码的 sample_tokens，显著短于同步路径。',
      };
    }
    return {
      cpuAction: '恢复 2 步异步流水',
      cpuTex: '\\text{placeholder}=+1',
      cpuBusy: true,
      queueSlots: ['Step n+2', 'Step n+3'],
      gpuState: '采样 Step n+2',
      gpuBubble: false,
      copyState: 'Step n+2 D2H',
      copyActive: true,
      caption: '完成 deferred_step 采样后，batch_queue 立即恢复深度 $2$ 流水线。',
    };
  }

  if (!isAsync) {
    if (t < 14) {
      return {
        cpuAction: '调度 + 发射 Step n',
        cpuTex: '\\text{depth}=0\\;(\\text{同步})',
        cpuBusy: true,
        queueSlots: ['Step n', '空 (无队列)'],
        gpuState: '空闲等 CPU 发射',
        gpuBubble: true,
        copyState: 'copy_stream 空闲',
        copyActive: false,
        caption: `同步 step() 在 $t = ${t.toFixed(0)}\\%$ 由 CPU 调度并组装输入，GPU 必须空等主机发射完成。`,
      };
    }
    if (t < 42) {
      return {
        cpuAction: '阻塞 future.result()',
        cpuTex: '\\text{CPU 休眠等待}',
        cpuBusy: false,
        queueSlots: ['Step n', '阻塞'],
        gpuState: '执行 Step n',
        gpuBubble: false,
        copyState: '主线程待同步',
        copyActive: false,
        caption: `$t = ${t.toFixed(0)}\\%$ 时 GPU 执行 Step $n$，CPU 阻塞在 future.result()，无法提前规划 Step $n+1$。`,
      };
    }
    if (t < 66) {
      return {
        cpuAction: '同步 D2H + 调度 n+1',
        cpuTex: '\\text{copy\\_event.sync}()',
        cpuBusy: true,
        queueSlots: ['准备 Step n+1', '空'],
        gpuState: 'GPU 空泡 (24%)',
        gpuBubble: true,
        copyState: 'copy_event.sync()',
        copyActive: true,
        caption: `在 $t = ${t.toFixed(0)}\\%$ 游标处，同步 step() 的 GPU 出现 $24\\%$ 空泡停顿；切换异步轨道立即消除空泡。`,
      };
    }
    if (t < 94) {
      return {
        cpuAction: '阻塞等 Step n+1',
        cpuTex: '\\text{future.result}()',
        cpuBusy: false,
        queueSlots: ['Step n+1', '阻塞'],
        gpuState: '执行 Step n+1',
        gpuBubble: false,
        copyState: '等待完成',
        copyActive: false,
        caption: '每轮都要重复一次“调度 -> 等待 -> 同步回读”串行节拍，完整周期内仅完成 $2$ 步。',
      };
    }
    return {
      cpuAction: '同步回读 Step n+1',
      cpuTex: '\\text{copy\\_event.sync}()',
      cpuBusy: true,
      queueSlots: ['准备 Step n+2', '空'],
      gpuState: '步间空泡再生',
      gpuBubble: true,
      copyState: 'copy_event.sync()',
      copyActive: true,
      caption: 'Step $n+1$ 结束后 GPU 再次进入等待空泡。',
    };
  }

  if (t < 14) {
    return {
      cpuAction: '发射 Step n (不等待)',
      cpuTex: '\\text{placeholder}+=1',
      cpuBusy: true,
      queueSlots: ['Step n', '空 (1/2)'],
      gpuState: '首步发射预热',
      gpuBubble: false,
      copyState: 'copy_stream 待机',
      copyActive: false,
      caption:
        '异步模式发射 Step $n$ 后立即返回，将占位计数加 $1$ 并预填 Draft 为 $-1$，马上继续调度 Step $n+1$。',
    };
  }
  if (t < 42) {
    return {
      cpuAction: '隐藏调度 Step n+1',
      cpuTex: '\\text{depth}=2\\;(\\text{在途})',
      cpuBusy: true,
      queueSlots: ['Step n', 'Step n+1'],
      gpuState: '执行 Step n',
      gpuBubble: false,
      copyState: t >= 34 ? 'copy_stream n D2H' : '等待 main_stream',
      copyActive: t >= 34,
      caption:
        'GPU 执行 Step $n$ 的同时，CPU 已把 Step $n+1$ 压入深度为 $2$ 的 batch_queue，调度耗时完全掩盖。',
    };
  }
  if (t < 70) {
    return {
      cpuAction: 'get_output(n) + 调度 n+2',
      cpuTex: '\\text{HBM}[n] \\to \\text{in}_{n+1}',
      cpuBusy: true,
      queueSlots: ['Step n+1', 'Step n+2'],
      gpuState: '执行 Step n+1 (零空泡)',
      gpuBubble: false,
      copyState: t >= 62 ? 'copy_stream n+1' : 'Step n D2H 完成',
      copyActive: true,
      caption: `在 $t = ${t.toFixed(0)}\\%$ 同一时刻，step_with_batch_queue 通过 HBM 原地直读无缝衔接 Step $n+1$，GPU 空泡彻底消失。`,
    };
  }
  return {
    cpuAction: 'get_output(n+1) + 发射 n+3',
    cpuTex: '\\text{HBM}[n+1] \\to \\text{in}_{n+2}',
    cpuBusy: true,
    queueSlots: ['Step n+2', 'Step n+3'],
    gpuState: '执行 Step n+2 (零空泡)',
    gpuBubble: false,
    copyState: 'n+1/n+2 异步拷贝',
    copyActive: true,
    caption: '稳态满载阶段在完整周期内连续推进 $3$ 步，计算流无任何等待停顿。',
  };
}

export function AsyncStepOverlapInteractive({
  title = '图 4：EngineCore 同步步进与 step_with_batch_queue 异步流水推演',
}: AsyncStepOverlapInteractiveProps) {
  assertMaxHues(['active', 'done', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const timeline = useTimeline({
    duration: 100,
    initialT: 48,
    loop: true,
    autoPlay: true,
    observeRef: figureRef,
  });

  const [activeTrack, setActiveTrack] = useState<TrackMode>('async');
  const [scenario, setScenario] = useState<ScenarioMode>('overlap');

  const snap = useMemo(
    () => sampleHardware(timeline.t, activeTrack, scenario),
    [timeline.t, activeTrack, scenario],
  );

  const scrubberTracks: readonly ScrubberTrack[] = useMemo(() => {
    if (scenario === 'deferred') {
      return [
        {
          id: 'sync',
          label: '同步 step()',
          sublabel: '串行等掩码',
          blocks: [
            { start: 0, dur: 14, label: '发射', tone: 'active' },
            { start: 14, dur: 28, label: 'Step n+1', tone: 'done' },
            { start: 42, dur: 14, label: '等掩码', tone: 'error', hatched: true },
            { start: 56, dur: 28, label: 'Step n+2', tone: 'done' },
          ],
        },
        {
          id: 'async',
          label: 'deferred_step',
          sublabel: '前向先跑 · 推迟采样',
          blocks: [
            { start: 0, dur: 14, label: '发射', tone: 'active' },
            { start: 14, dur: 28, label: 'Step n+1', tone: 'done' },
            { start: 42, dur: 18, label: 'n+2 前向', tone: 'done' },
            { start: 60, dur: 12, label: '等掩码', tone: 'error', hatched: true },
            { start: 72, dur: 16, label: '采样 n+2', tone: 'done' },
          ],
        },
      ];
    }

    return [
      {
        id: 'sync',
        label: '同步 step() GPU',
        sublabel: '步间等 D2H 停顿',
        blocks: [
          { start: 0, dur: 14, label: '等CPU', tone: 'error', hatched: true },
          { start: 14, dur: 28, label: 'Step n', tone: 'done' },
          { start: 42, dur: 24, label: 'GPU 空泡 24%', tone: 'error', hatched: true },
          { start: 66, dur: 28, label: 'Step n+1', tone: 'done' },
          { start: 94, dur: 6, label: '空泡', tone: 'error', hatched: true },
        ],
      },
      {
        id: 'async',
        label: 'step_with_batch_queue',
        sublabel: '深度 2 · 零空泡',
        blocks: [
          { start: 0, dur: 14, label: '发射', tone: 'active' },
          { start: 14, dur: 28, label: 'Step n', tone: 'done' },
          { start: 42, dur: 28, label: 'Step n+1 (HBM直读)', tone: 'done' },
          { start: 70, dur: 28, label: 'Step n+2 (零气泡)', tone: 'done' },
        ],
      },
    ];
  }, [scenario]);

  const gpuUtilRatio =
    scenario === 'deferred'
      ? activeTrack === 'async'
        ? 0.72
        : 0.56
      : activeTrack === 'async'
        ? 0.84
        : 0.56;
  const bubbleRatio =
    scenario === 'deferred'
      ? activeTrack === 'async'
        ? 0.12
        : 0.28
      : activeTrack === 'async'
        ? 0
        : 0.44;

  return (
    <InteractiveFigure
      title={title}
      label="EngineCore 同步 step 与异步 step_with_batch_queue 共享时间轴对照"
      figureRef={figureRef}
      onReset={() => {
        setActiveTrack('async');
        setScenario('overlap');
        timeline.replay();
      }}
      playback={{
        playing: timeline.playing,
        onToggle: timeline.toggle,
        label: timeline.playing ? '暂停时间轴' : '播放时间轴',
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换异步流水场景"
          value={scenario}
          onChange={(next) => {
            setScenario(next);
            timeline.replay();
          }}
          options={[
            { id: 'overlap', label: '标准 2 步流水' },
            { id: 'deferred', label: '结构化输出 deferred_step' },
          ]}
        />
      }
      caption={snap.caption}
    >
      <AsyncStageSvg
        t={timeline.t}
        activeTrack={activeTrack}
        snap={snap}
        scrubberTracks={scrubberTracks}
        gpuUtilRatio={gpuUtilRatio}
        bubbleRatio={bubbleRatio}
        onSelectTrack={(id) => {
          setActiveTrack(id as TrackMode);
          timeline.replay();
        }}
        onSeek={timeline.seek}
      />
    </InteractiveFigure>
  );
}

function AsyncStageSvg({
  t,
  activeTrack,
  snap,
  scrubberTracks,
  gpuUtilRatio,
  bubbleRatio,
  onSelectTrack,
  onSeek,
}: {
  t: number;
  activeTrack: TrackMode;
  snap: HardwareSnapshot;
  scrubberTracks: readonly ScrubberTrack[];
  gpuUtilRatio: number;
  bubbleRatio: number;
  onSelectTrack: (id: string) => void;
  onSeek: (nextT: number) => void;
}) {
  const { hatch } = useSvgDefs();
  const isAsync = activeTrack === 'async';

  return (
    <SvgStage
      width={700}
      height={330}
      ariaLabel="CPU EngineCore、batch_queue 命令队列、GPU 计算流与共享时间轴对比画布"
    >
      <SvgLegend
        x={16}
        y={8}
        itemGap={176}
        items={[
          { label: 'CPU 调度 / 队列占位', tone: 'active' },
          { label: 'GPU 主流 / HBM 直读', tone: 'done' },
          { label: '同步阻塞 GPU 空泡', tone: 'error', hatched: true },
        ]}
      />

      {/* Minimalist Top Status Row: CPU EngineCore -> batch_queue -> GPU Device */}
      {snap.cpuBusy && (
        <rect
          x={13.5}
          y={35.5}
          width={201}
          height={107}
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
        width={196}
        height={102}
        rx={4}
        fill={snap.cpuBusy ? toneFillVar('active') : 'var(--wisp-surface)'}
        stroke={toneStrokeVar(snap.cpuBusy ? 'active' : 'error')}
        strokeWidth={1.25}
      />
      <text x={28} y={58} className="wisp-svg-title">
        CPU EngineCore
      </text>
      <text
        x={28}
        y={82}
        className="wisp-svg-mono"
        fill={toneStrokeVar(snap.cpuBusy ? 'active' : 'error')}
      >
        {snap.cpuAction}
      </text>
      <SvgTex
        x={28}
        y={114}
        width={172}
        height={22}
        anchor="start"
        tex={snap.cpuTex}
        tone={snap.cpuBusy ? 'active' : 'error'}
        size={11.5}
      />

      <FlowPath
        d="M 214 89 L 248 89"
        tone={snap.cpuBusy ? 'active' : 'error'}
        active={snap.cpuBusy}
        flow={snap.cpuBusy}
        dashed={!snap.cpuBusy}
        strokeWidth={1.8}
      />

      <rect
        x={250}
        y={38}
        width={194}
        height={102}
        rx={4}
        fill="var(--wisp-surface)"
        stroke={toneStrokeVar(isAsync ? 'active' : 'neutral')}
        strokeWidth={1.2}
      />
      <text x={262} y={58} className="wisp-svg-mono" fill="var(--wisp-fg)">
        batch_queue
      </text>
      <SvgTex
        x={432}
        y={55}
        width={76}
        height={18}
        anchor="end"
        tex={isAsync ? '\\text{depth}=2' : '\\text{depth}=0'}
        muted={!isAsync}
        size={11.5}
      />
      {snap.queueSlots.map((slotLbl, idx) => {
        const sy = 70 + idx * 32;
        const isFilled = !slotLbl.startsWith('空');
        return (
          <g key={idx}>
            <rect
              x={262}
              y={sy}
              width={170}
              height={26}
              rx={3}
              fill={isFilled ? toneFillVar('active') : 'var(--wisp-bg)'}
              stroke={toneStrokeVar(isFilled ? 'active' : 'neutral')}
              strokeWidth={isFilled ? 1.2 : 1}
              strokeDasharray={isFilled ? undefined : '3 3'}
            />
            <text
              x={270}
              y={sy + 17}
              className="wisp-svg-mono"
              fill={toneStrokeVar(isFilled ? 'active' : 'neutral')}
            >
              {`槽 ${idx}: ${slotLbl}`}
            </text>
          </g>
        );
      })}

      <FlowPath
        d="M 446 89 L 480 89"
        tone={snap.gpuBubble ? 'error' : 'done'}
        flow={!snap.gpuBubble}
        dashed={snap.gpuBubble}
        strokeWidth={1.8}
      />

      <rect
        x={482}
        y={38}
        width={202}
        height={102}
        rx={4}
        fill="var(--wisp-surface)"
        stroke={toneStrokeVar(snap.gpuBubble ? 'error' : 'done')}
        strokeWidth={1.25}
      />
      <text x={494} y={58} className="wisp-svg-title">
        GPU Device
      </text>
      {!snap.gpuBubble && (
        <rect
          x={491.5}
          y={67.5}
          width={183}
          height={33}
          rx={4}
          fill="none"
          stroke={toneStrokeVar('done')}
          strokeWidth={1.7}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={494}
        y={70}
        width={178}
        height={28}
        rx={3}
        fill={snap.gpuBubble ? hatch('error') : toneFillVar('done')}
        stroke={toneStrokeVar(snap.gpuBubble ? 'error' : 'done')}
        strokeWidth={1.25}
      />
      <text
        x={502}
        y={88}
        className="wisp-svg-mono"
        fill={toneStrokeVar(snap.gpuBubble ? 'error' : 'done')}
      >
        {snap.gpuState}
      </text>
      {snap.copyActive && (
        <rect
          x={491.5}
          y={101.5}
          width={183}
          height={29}
          rx={4}
          fill="none"
          stroke={toneStrokeVar('active')}
          strokeWidth={1.6}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={494}
        y={104}
        width={178}
        height={24}
        rx={3}
        fill={snap.copyActive ? toneFillVar('active') : 'var(--wisp-bg)'}
        stroke={toneStrokeVar(snap.copyActive ? 'active' : 'neutral')}
        strokeWidth={1}
      />
      <text
        x={502}
        y={120}
        className="wisp-svg-mono"
        fill={toneStrokeVar(snap.copyActive ? 'active' : 'neutral')}
      >
        {snap.copyState}
      </text>

      {/* Shared 2-track SvgScrubber */}
      <SvgScrubber
        x={16}
        y={178}
        width={668}
        duration={100}
        t={t}
        onSeek={onSeek}
        tracks={scrubberTracks}
        activeTrackId={activeTrack}
        onSelectTrack={onSelectTrack}
        labelWidth={158}
        rowHeight={28}
        rowGap={14}
        ticks={[0, 25, 50, 75, 100]}
        unit="%"
        formatCursor={(val) => `${val.toFixed(0)}%`}
      />

      {/* Bottom VisualBar gauges */}
      <VisualBar
        x={16}
        y={296}
        labelWidth={88}
        maxWidth={144}
        ratio={gpuUtilRatio}
        label="GPU 占比"
        valueText={`${Math.round(gpuUtilRatio * 100)}% (${isAsync ? '3 步' : '2 步'})`}
        tone={isAsync ? 'done' : 'active'}
      />
      <VisualBar
        x={368}
        y={296}
        labelWidth={84}
        maxWidth={144}
        ratio={bubbleRatio}
        label="步间空泡"
        valueText={bubbleRatio === 0 ? '0% (消除)' : `${Math.round(bubbleRatio * 100)}% 空等`}
        tone={bubbleRatio === 0 ? 'done' : 'error'}
        hatched={bubbleRatio > 0}
      />
    </SvgStage>
  );
}

export default AsyncStepOverlapInteractive;
