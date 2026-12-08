import { useMemo, useRef, useState } from 'react';
import {
  FlowPath,
  InteractiveFigure,
  Segmented,
  Slider,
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
  type AnyTone,
  type ScrubberTrack,
  type ScrubberTrackBlock,
} from '@/interactive/kit';

export type PrefetchMode = 'serial' | 'overlap';

export interface EngramPrefetchOverlapInteractiveProps {
  title?: string;
}

const TOTAL_TIME = 130;
const TICKS = [0, 32, 65, 98, 130] as const;

const LEGEND_ITEMS = [
  { label: 'Host -> PCIe H2D', tone: 'active' as const },
  { label: 'Layer 计算 / Event', tone: 'done' as const },
  { label: 'PCIe 等待空泡', tone: 'error' as const, hatched: true },
];

interface ScheduleModel {
  computeBlocks: ScrubberTrackBlock[];
  h2dBlocks: ScrubberTrackBlock[];
  stallTotalUs: number;
  totalUs: number;
  l1Stall: readonly [number, number] | null;
  l14Stall: readonly [number, number] | null;
  l1H2d: readonly [number, number];
  l14H2d: readonly [number, number];
  l0Range: readonly [number, number];
  l1Range: readonly [number, number];
  l2_13Range: readonly [number, number];
  l14Range: readonly [number, number];
}

function buildSchedule(depth: number): ScheduleModel {
  const hashDur = 8;
  const l0Dur = 24;
  const h2dDur = 24;
  const l1Dur = 10;
  const midDur = 30;
  const l14Dur = 10;

  const l0Start = hashDur;
  const l0End = l0Start + l0Dur; // 32

  // 提前深度：0 = 无提前拉取(0 μs 掩盖), 1 = 提前半窗(12 μs 掩盖), 2 = 充分提前(24 μs 全掩盖)
  const lead1 = depth === 0 ? 0 : depth === 1 ? 12 : 24;
  const l1H2dStart = l0End - lead1;
  const l1H2dEnd = l1H2dStart + h2dDur;
  const l1StallDur = Math.max(0, l1H2dEnd - l0End);
  const l1Stall: readonly [number, number] | null = l1StallDur > 0 ? [l0End, l1H2dEnd] : null;

  const l1Start = Math.max(l0End, l1H2dEnd);
  const l1End = l1Start + l1Dur;

  const midStart = l1End;
  const midEnd = midStart + midDur;

  const lead14 = depth === 0 ? 0 : depth === 1 ? 12 : 24;
  const l14H2dStart = Math.max(l1H2dEnd, midEnd - lead14);
  const l14H2dEnd = l14H2dStart + h2dDur;
  const l14StallDur = Math.max(0, l14H2dEnd - midEnd);
  const l14Stall: readonly [number, number] | null = l14StallDur > 0 ? [midEnd, l14H2dEnd] : null;

  const l14Start = Math.max(midEnd, l14H2dEnd);
  const l14End = l14Start + l14Dur;

  const computeBlocks: ScrubberTrackBlock[] = [
    { start: 0, dur: hashDur, label: 'Hash', tone: 'active' },
    { start: l0Start, dur: l0Dur, label: 'Layer 0', tone: 'done' },
  ];
  if (l1Stall) {
    computeBlocks.push({
      start: l1Stall[0],
      dur: l1Stall[1] - l1Stall[0],
      label: 'PCIe 空泡',
      tone: 'error',
      hatched: true,
    });
  }
  computeBlocks.push({ start: l1Start, dur: l1Dur, label: 'L1', tone: 'done' });
  computeBlocks.push({ start: midStart, dur: midDur, label: 'L2–L13 窗口', tone: 'done' });
  if (l14Stall) {
    computeBlocks.push({
      start: l14Stall[0],
      dur: l14Stall[1] - l14Stall[0],
      label: 'PCIe 空泡',
      tone: 'error',
      hatched: true,
    });
  }
  computeBlocks.push({ start: l14Start, dur: l14Dur, label: 'L14', tone: 'done' });

  const h2dBlocks: ScrubberTrackBlock[] = [
    { start: l1H2dStart, dur: h2dDur, label: 'L1 Host->HBM', tone: 'active' },
    { start: l14H2dStart, dur: h2dDur, label: 'L14 Host->HBM', tone: 'active' },
  ];

  return {
    computeBlocks,
    h2dBlocks,
    stallTotalUs: l1StallDur + l14StallDur,
    totalUs: l14End,
    l1Stall,
    l14Stall,
    l1H2d: [l1H2dStart, l1H2dEnd],
    l14H2d: [l14H2dStart, l14H2dEnd],
    l0Range: [l0Start, l0End],
    l1Range: [l1Start, l1End],
    l2_13Range: [midStart, midEnd],
    l14Range: [l14Start, l14End],
  };
}

function inRange(t: number, r: readonly [number, number] | null): boolean {
  return r !== null && t >= r[0] && t < r[1];
}

export function EngramPrefetchOverlapInteractive({
  title = '图 15：无提前拉取串行等待与双流提前 H2D 掩盖时序对照',
}: EngramPrefetchOverlapInteractiveProps) {
  assertMaxHues(['active', 'done', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const tl = useTimeline({
    duration: TOTAL_TIME,
    initialT: 40,
    loop: true,
    autoPlay: true,
    observeRef: figureRef,
  });

  const [overlapDepth, setOverlapDepth] = useState<number>(2);
  const mode: PrefetchMode = overlapDepth === 0 ? 'serial' : 'overlap';

  const serialSched = useMemo(() => buildSchedule(0), []);
  const activeSched = useMemo(() => buildSchedule(overlapDepth), [overlapDepth]);

  const handleModeChange = (next: PrefetchMode) => {
    setOverlapDepth(next === 'serial' ? 0 : 2);
    tl.replay();
  };

  const depthText =
    overlapDepth === 0
      ? '0 层 (串行等待)'
      : overlapDepth === 1
        ? '1 层 (半窗掩盖)'
        : '2 层 (充分掩盖)';

  const caption =
    overlapDepth === 0
      ? `时刻 $t=${tl.t.toFixed(0)}\\,\\mu\\text{s}$（无提前拉取串行等待）：主计算流在 Layer 0 与 L13 后各停等 $24\\,\\mu\\text{s}$ PCIe H2D 搬运（共 $48\\,\\mu\\text{s}$ 空泡），单步总耗时 $${activeSched.totalUs}\\,\\mu\\text{s}$。`
      : overlapDepth === 1
        ? `时刻 $t=${tl.t.toFixed(0)}\\,\\mu\\text{s}$（部分提前掩盖）：后台 PCIe 流提前 $12\\,\\mu\\text{s}$ 启动但尚未跑完，空泡缩减至 $${activeSched.stallTotalUs}\\,\\mu\\text{s}$，总耗时降至 $${activeSched.totalUs}\\,\\mu\\text{s}$。`
        : `时刻 $t=${tl.t.toFixed(0)}\\,\\mu\\text{s}$（双流提前 H2D 掩盖）：L1 查表完全藏进 Layer 0 窗口、L14 查表藏进 L2–L13 窗口，PCIe 等待空泡清零（$${activeSched.stallTotalUs}\\,\\mu\\text{s}$），总耗时压至 $${activeSched.totalUs}\\,\\mu\\text{s}$。`;

  return (
    <InteractiveFigure
      figureRef={figureRef}
      title={title}
      label="Engram 主机内存经 PCIe H2D 与主计算流双流提前掩盖的真实时钟推演"
      caption={caption}
      onReset={() => {
        setOverlapDepth(2);
        tl.replay();
      }}
      playback={{
        playing: tl.playing,
        onToggle: tl.toggle,
        label: tl.playing ? '暂停时间轴' : '播放时间轴',
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换串行等待与双流提前 H2D 掩盖"
          value={mode}
          onChange={handleModeChange}
          options={[
            { id: 'serial', label: '无提前拉取串行等待' },
            { id: 'overlap', label: '双流提前 H2D 掩盖' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <Slider
            label="提前掩盖深度"
            min={0}
            max={2}
            step={1}
            value={overlapDepth}
            valueText={depthText}
            onChange={setOverlapDepth}
          />
        </div>
      }
    >
      <EngramOverlapStageSvg
        t={tl.t}
        overlapDepth={overlapDepth}
        serialSched={serialSched}
        activeSched={activeSched}
        onSeek={tl.seek}
        onSelectMode={handleModeChange}
      />
    </InteractiveFigure>
  );
}

function EngramOverlapStageSvg({
  t,
  overlapDepth,
  serialSched,
  activeSched,
  onSeek,
  onSelectMode,
}: {
  t: number;
  overlapDepth: number;
  serialSched: ScheduleModel;
  activeSched: ScheduleModel;
  onSeek: (nextT: number) => void;
  onSelectMode: (mode: PrefetchMode) => void;
}) {
  const { hatch } = useSvgDefs();

  const h2dBusy = inRange(t, activeSched.l1H2d) || inRange(t, activeSched.l14H2d);
  const compStalled = inRange(t, activeSched.l1Stall) || inRange(t, activeSched.l14Stall);
  const compRunning =
    t < 8 ||
    inRange(t, activeSched.l0Range) ||
    inRange(t, activeSched.l1Range) ||
    inRange(t, activeSched.l2_13Range) ||
    inRange(t, activeSched.l14Range);

  const compPhaseText =
    t < 8
      ? 'NgramHash 计算槽号'
      : inRange(t, activeSched.l0Range)
        ? '执行 Layer 0'
        : inRange(t, activeSched.l1Stall)
          ? '阻塞等待 L1 H2D'
          : inRange(t, activeSched.l1Range)
            ? 'L1 Engram 门控注入'
            : inRange(t, activeSched.l2_13Range)
              ? '执行 L2–L13'
              : inRange(t, activeSched.l14Stall)
                ? '阻塞等待 L14 H2D'
                : inRange(t, activeSched.l14Range)
                  ? 'L14 Engram 门控注入'
                  : '本步前向完成';

  const h2dPhaseText = inRange(t, activeSched.l1H2d)
    ? '搬运 L1 2×8 槽位向量'
    : inRange(t, activeSched.l14H2d)
      ? '搬运 L14 2×8 槽位向量'
      : t >= activeSched.totalUs
        ? 'Event E1/E2 已放行'
        : '空闲 / 排队等待';

  const compTone: AnyTone = compStalled ? 'error' : compRunning ? 'done' : 'neutral';
  const h2dTone: AnyTone = h2dBusy ? 'active' : 'neutral';

  const tracks: ScrubberTrack[] = useMemo(
    () => [
      {
        id: 'serial-comp',
        label: '串行 · 主计算流',
        sublabel: '总 130μs · 空泡 48μs',
        blocks: serialSched.computeBlocks,
      },
      {
        id: 'serial-h2d',
        label: '串行 · PCIe H2D',
        sublabel: '阻塞同步查表',
        blocks: serialSched.h2dBlocks,
      },
      {
        id: 'overlap-comp',
        label: overlapDepth === 0 ? '当前 · 主计算流(0层)' : `双流 · 主计算流(${overlapDepth}层)`,
        sublabel: `总 ${activeSched.totalUs}μs · 空泡 ${activeSched.stallTotalUs}μs`,
        blocks: activeSched.computeBlocks,
      },
      {
        id: 'overlap-h2d',
        label: '双流 · PCIe H2D',
        sublabel: 'prefetch_stream 掩盖',
        blocks: activeSched.h2dBlocks,
      },
    ],
    [serialSched, activeSched, overlapDepth],
  );

  return (
    <SvgStage
      width={700}
      height={346}
      ariaLabel="Engram Pinned Host DRAM、PCIe H2D 复制流与 Layer L 计算流及四轨壁钟时间轴"
    >
      <SvgLegend x={16} y={10} items={LEGEND_ITEMS} itemGap={142} />
      <SvgTex
        x={684}
        y={15}
        width={235}
        height={22}
        anchor="end"
        size={11.5}
        tone={activeSched.stallTotalUs === 0 ? 'done' : 'error'}
        tex={`T_{\\text{stall}} = ${activeSched.stallTotalUs}\\,\\mu\\text{s},\\; T_{\\text{step}} = ${activeSched.totalUs}\\,\\mu\\text{s}`}
      />

      {/* 上半区：Pinned Host DRAM -> PCIe H2D Copy Stream -> Layer L Compute Stream */}
      {/* 1. Pinned Host DRAM */}
      {h2dBusy && (
        <rect
          x={13.5}
          y={39.5}
          width={181}
          height={81}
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
        y={42}
        width={176}
        height={76}
        rx={4}
        fill={toneFillVar(h2dBusy ? 'active' : 'neutral')}
        stroke={toneStrokeVar(h2dBusy ? 'active' : 'neutral')}
        strokeWidth={h2dBusy ? 1.6 : 1.1}
      />
      <text x={26} y={61} className="wisp-svg-title" fill={toneStrokeVar('active')}>
        Pinned Host DRAM
      </text>
      <text x={26} y={78} className="wisp-svg-mono" fill="var(--wisp-fg)">
        THP / HostUva / A3 VMM
      </text>
      <text x={26} y={96} className="wisp-svg-note">
        200 GB 静态表 (L1 + L14)
      </text>
      <text x={26} y={110} className="wisp-svg-note">
        64 KB 对齐 · 2 MB 大页映射
      </text>

      {/* 2. PCIe H2D Copy Stream */}
      {h2dBusy && (
        <rect
          x={233.5}
          y={39.5}
          width={205}
          height={81}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('active')}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={236}
        y={42}
        width={200}
        height={76}
        rx={4}
        fill={toneFillVar(h2dTone)}
        stroke={toneStrokeVar(h2dTone)}
        strokeWidth={h2dBusy ? 1.7 : 1.1}
        strokeDasharray={h2dBusy ? undefined : '3 2'}
      />
      <text x={246} y={61} className="wisp-svg-title" fill={toneStrokeVar(h2dTone)}>
        PCIe H2D 异步拉取流
      </text>
      <text x={246} y={78} className="wisp-svg-mono" fill="var(--wisp-fg)">
        {h2dPhaseText}
      </text>
      <SvgTex
        x={336}
        y={102}
        width={184}
        height={18}
        size={11}
        tone={h2dBusy ? 'active' : undefined}
        muted={!h2dBusy}
        tex="\text{lookup} \to \text{staged\_rows} + E_1/E_2"
      />

      {/* 3. Layer L Compute Stream */}
      {compRunning && !compStalled && (
        <rect
          x={477.5}
          y={39.5}
          width={209}
          height={81}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('done')}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={480}
        y={42}
        width={204}
        height={76}
        rx={4}
        fill={compStalled ? hatch('error') : toneFillVar(compTone)}
        stroke={toneStrokeVar(compTone)}
        strokeWidth={compStalled || compRunning ? 1.7 : 1.1}
      />
      <text x={490} y={61} className="wisp-svg-title" fill={toneStrokeVar(compTone)}>
        Layer L 主计算流
      </text>
      <text
        x={490}
        y={78}
        className="wisp-svg-mono"
        fill={compStalled ? toneStrokeVar('error') : 'var(--wisp-fg)'}
      >
        {compPhaseText}
      </text>
      <text x={490} y={97} className="wisp-svg-note">
        {compStalled ? 'PCIe 阻塞等待 Event 放行' : 'wait_lookup() -> Signed-Sqrt 门控'}
      </text>
      <text x={490} y={111} className="wisp-svg-note">
        {overlapDepth === 0 ? '未提前发射：算力停等搬运' : '双流并发：计算与搬运交叠'}
      </text>

      {/* 流向箭头 */}
      <FlowPath
        d="M 192 80 L 234 80"
        tone="active"
        active={h2dBusy}
        flow={h2dBusy}
        strokeWidth={1.8}
      />
      <FlowPath
        d="M 436 80 L 478 80"
        tone={compStalled ? 'error' : 'done'}
        active={
          h2dBusy ||
          compStalled ||
          inRange(t, activeSched.l1Range) ||
          inRange(t, activeSched.l14Range)
        }
        flow={h2dBusy || inRange(t, activeSched.l1Range) || inRange(t, activeSched.l14Range)}
        dashed={compStalled}
        strokeWidth={1.8}
      />

      {/* 中部空泡对比尺度条 */}
      <VisualBar
        x={16}
        y={132}
        maxWidth={430}
        height={16}
        ratio={activeSched.stallTotalUs / 48}
        label="PCIe 等待空泡"
        valueText={`${activeSched.stallTotalUs} / 48 μs (${((activeSched.stallTotalUs / activeSched.totalUs) * 100).toFixed(0)}%)`}
        tone={activeSched.stallTotalUs > 0 ? 'error' : 'done'}
        hatched={activeSched.stallTotalUs > 0}
        labelWidth={102}
      />

      {/* 下半区：真实壁钟四轨对比时间轴 */}
      <SvgScrubber
        x={16}
        y={178}
        width={668}
        duration={TOTAL_TIME}
        t={t}
        onSeek={onSeek}
        tracks={tracks}
        activeTrackId={overlapDepth === 0 ? 'serial-comp' : 'overlap-comp'}
        onSelectTrack={(id) => onSelectMode(id.startsWith('serial') ? 'serial' : 'overlap')}
        labelWidth={158}
        rowHeight={24}
        rowGap={10}
        ticks={[...TICKS]}
        unit="μs"
        formatCursor={(val) => `${val.toFixed(0)} μs`}
      />
    </SvgStage>
  );
}

export default EngramPrefetchOverlapInteractive;
