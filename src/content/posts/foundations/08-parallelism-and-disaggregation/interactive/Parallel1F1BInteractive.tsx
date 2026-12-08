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
  type ScrubberTrackBlock,
} from '@/interactive/kit';

export type PpScheduleMode = 'gpipe' | '1f1b';
export type MicrobatchCountStr = '4' | '8';

export interface Parallel1F1BInteractiveProps {
  title?: string;
}

type SlotKind = 'F' | 'B' | 'bubble';

interface SlotCell {
  kind: SlotKind;
  mb?: number;
}

interface StageSchedule {
  stageId: string;
  label: string;
  sublabel: string;
  slots: SlotCell[];
  blocks: ScrubberTrackBlock[];
  peakActivations: number;
}

function mergeBlocks(slots: readonly SlotCell[]): ScrubberTrackBlock[] {
  const blocks: ScrubberTrackBlock[] = [];
  let i = 0;
  while (i < slots.length) {
    const cur = slots[i];
    if (cur.kind === 'bubble') {
      let j = i + 1;
      while (j < slots.length && slots[j].kind === 'bubble') j++;
      const dur = j - i;
      blocks.push({
        start: i,
        dur,
        label: dur >= 2 ? '气泡' : undefined,
        tone: 'error',
        hatched: true,
      });
      i = j;
    } else {
      blocks.push({
        start: i,
        dur: 1,
        label: `${cur.kind}${cur.mb}`,
        tone: cur.kind === 'F' ? 'active' : 'highlight',
      });
      i += 1;
    }
  }
  return blocks;
}

function buildPipelineStages(
  mode: PpScheduleMode,
  m: number,
  p = 4,
): {
  totalSlots: number;
  stages: StageSchedule[];
  peakAct0: number;
} {
  const totalSlots = 2 * (m + p - 1);
  const grid: SlotCell[][] = Array.from({ length: p }, () =>
    Array.from({ length: totalSlots }, () => ({ kind: 'bubble' as const })),
  );

  if (mode === 'gpipe') {
    for (let s = 0; s < p; s++) {
      for (let k = 0; k < m; k++) {
        grid[s][s + k] = { kind: 'F', mb: k };
        const bSlot = m + p - 1 + (p - 1 - s) + k;
        grid[s][bSlot] = { kind: 'B', mb: k };
      }
    }
  } else {
    const nextF = new Array<number>(p).fill(0);
    const nextB = new Array<number>(p).fill(0);
    const fDoneAt = Array.from({ length: p }, () => new Array<number>(m).fill(Infinity));
    const bDoneAt = Array.from({ length: p }, () => new Array<number>(m).fill(Infinity));

    for (let t = 0; t < totalSlots; t++) {
      for (let s = 0; s < p; s++) {
        const bIdx = nextB[s];
        const bReady =
          bIdx < m && fDoneAt[s][bIdx] <= t && (s === p - 1 || bDoneAt[s + 1][bIdx] <= t);

        if (bReady) {
          grid[s][t] = { kind: 'B', mb: bIdx };
          bDoneAt[s][bIdx] = t + 1;
          nextB[s] += 1;
          continue;
        }

        const fIdx = nextF[s];
        const inFlight = nextF[s] - nextB[s];
        const fCap = p - s;
        const fReady = fIdx < m && inFlight < fCap && (s === 0 || fDoneAt[s - 1][fIdx] <= t);

        if (fReady) {
          grid[s][t] = { kind: 'F', mb: fIdx };
          fDoneAt[s][fIdx] = t + 1;
          nextF[s] += 1;
        }
      }
    }
  }

  const stages: StageSchedule[] = grid.map((slots, s) => {
    let live = 0;
    let peak = 0;
    for (const cell of slots) {
      if (cell.kind === 'F') live += 1;
      else if (cell.kind === 'B') live -= 1;
      if (live > peak) peak = live;
    }
    return {
      stageId: `P${s}`,
      label: `Stage ${s} (P${s})`,
      sublabel: `峰值 ${peak} 份`,
      slots,
      blocks: mergeBlocks(slots),
      peakActivations: peak,
    };
  });

  return {
    totalSlots,
    stages,
    peakAct0: stages[0]?.peakActivations ?? m,
  };
}

export function Parallel1F1BInteractive({
  title = '图 4：GPipe 与 1F1B 流水线时间轴及气泡率交互对照',
}: Parallel1F1BInteractiveProps) {
  assertMaxHues(['active', 'highlight', 'error']);

  const figRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<PpScheduleMode>('1f1b');
  const [mStr, setMStr] = useState<MicrobatchCountStr>('8');
  const m = Number(mStr);
  const p = 4;
  const totalSlots = 2 * (m + p - 1);

  const timeline = useTimeline({
    duration: totalSlots,
    initialT: 7,
    loop: true,
    autoPlay: true,
    observeRef: figRef,
  });

  const schedule = useMemo(() => buildPipelineStages(mode, m, p), [mode, m]);
  const bubbleRatio = (p - 1) / (p - 1 + m);
  const bubblePct = (bubbleRatio * 100).toFixed(2);
  const clampedT = Math.min(totalSlots, timeline.t);
  const curSlot = Math.min(totalSlots - 1, Math.max(0, Math.floor(clampedT)));

  const caption = useMemo(() => {
    if (mode === 'gpipe') {
      return `GPipe（$p=4,\\; m=${m}$）：所有阶段先排完 $m=${m}$ 次前向再集中执行反向，Stage 0 必须同时驻留 ${schedule.peakAct0} 份激活张量，气泡率 $r_{\\text{bubble}} = ${bubblePct}\\%$。`;
    }
    return `1F1B（$p=4,\\; m=${m}$）：Stage 3 在首轮前向后立即启动反向释放激活，中段前反向交错使 Stage 0 峰值激活压低至 ${schedule.peakAct0} 份，气泡率同样满足 $r_{\\text{bubble}} = ${bubblePct}\\%$。`;
  }, [bubblePct, m, mode, schedule.peakAct0]);

  return (
    <InteractiveFigure
      title={title}
      label="GPipe 与 1F1B 流水线并行四阶段壁钟时间轴交互对照"
      figureRef={figRef}
      onReset={() => {
        setMode('1f1b');
        setMStr('8');
        timeline.replay();
      }}
      playback={{
        playing: timeline.playing,
        onToggle: timeline.toggle,
        label: timeline.playing ? '暂停时间轴' : '播放时间轴',
      }}
      headerExtra={
        <Segmented<PpScheduleMode>
          ariaLabel="切换流水线调度模式"
          value={mode}
          onChange={(next) => {
            setMode(next);
            timeline.replay();
          }}
          options={[
            { id: 'gpipe', label: 'GPipe' },
            { id: '1f1b', label: '1F1B' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <Segmented<MicrobatchCountStr>
            ariaLabel="选择微批数量"
            value={mStr}
            onChange={(next) => {
              setMStr(next);
              timeline.replay();
            }}
            options={[
              { id: '4', label: 'm = 4' },
              { id: '8', label: 'm = 8' },
            ]}
          />
        </div>
      }
      caption={caption}
    >
      <Parallel1F1BSvg
        mode={mode}
        m={m}
        p={p}
        totalSlots={totalSlots}
        curSlot={curSlot}
        t={clampedT}
        stages={schedule.stages}
        peakAct0={schedule.peakAct0}
        bubbleRatio={bubbleRatio}
        bubblePct={bubblePct}
        onSeek={timeline.seek}
      />
    </InteractiveFigure>
  );
}

function Parallel1F1BSvg({
  mode,
  m,
  p,
  totalSlots,
  curSlot,
  t,
  stages,
  peakAct0,
  bubbleRatio,
  bubblePct,
  onSeek,
}: {
  mode: PpScheduleMode;
  m: number;
  p: number;
  totalSlots: number;
  curSlot: number;
  t: number;
  stages: StageSchedule[];
  peakAct0: number;
  bubbleRatio: number;
  bubblePct: string;
  onSeek: (nextT: number) => void;
}) {
  const { hatch } = useSvgDefs();

  const tracks: ScrubberTrack[] = useMemo(
    () =>
      stages.map((st) => ({
        id: st.stageId,
        label: st.label,
        sublabel: st.sublabel,
        blocks: st.blocks,
      })),
    [stages],
  );

  const ticks = useMemo(
    () => (m === 4 ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 4, 8, 12, 16, 20, 22]),
    [m],
  );

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="4 级流水线 GPipe 与 1F1B 调度甘特时间轴与气泡率对比"
    >
      {/* Top Header */}
      <text x={18} y={22} className="wisp-svg-title">
        {`${mode === 'gpipe' ? 'GPipe 同步排空' : '1F1B 前反向交错'}（p=${p}, m=${m}, 总长 ${totalSlots} 槽）`}
      </text>
      <SvgTex
        x={682}
        y={20}
        width={310}
        height={24}
        anchor="end"
        size={12}
        tone="error"
        text={`$r_{\\text{bubble}} = \\frac{p-1}{p-1+m} = \\frac{${p - 1}}{${p - 1}+${m}} = ${bubblePct}\\%$`}
      />

      {/* Live Stage Slot Snapshot Chips (Left) */}
      <text x={18} y={48} className="wisp-svg-note">
        {`slot ${curSlot} 各卡状态`}
      </text>
      {stages.map((st, idx) => {
        const cell = st.slots[curSlot] ?? { kind: 'bubble' as const };
        const tone = cell.kind === 'F' ? 'active' : cell.kind === 'B' ? 'highlight' : 'error';
        const cx = 18 + idx * 104;
        const label =
          cell.kind === 'bubble' ? `${st.stageId}: 气泡` : `${st.stageId}: ${cell.kind}${cell.mb}`;
        const nextCell = idx < stages.length - 1 ? stages[idx + 1].slots[curSlot] : undefined;
        const fwdFlow = cell.kind === 'F';
        const bwdFlow = nextCell?.kind === 'B';
        return (
          <g key={st.stageId}>
            {cell.kind !== 'bubble' && (
              <rect
                x={cx - 2.5}
                y={53.5}
                width={91}
                height={29}
                rx={4}
                fill="none"
                stroke={toneStrokeVar(tone)}
                strokeWidth={1.6}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={cx}
              y={56}
              width={86}
              height={24}
              rx={3}
              fill={cell.kind === 'bubble' ? hatch('error') : toneFillVar(tone)}
              stroke={toneStrokeVar(tone)}
              strokeWidth={1.2}
            />
            <text
              x={cx + 43}
              y={72}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={toneStrokeVar(tone)}
            >
              {label}
            </text>
            {idx < stages.length - 1 && (
              <>
                <FlowPath
                  d={`M ${cx + 87} 63 L ${cx + 103} 63`}
                  tone="active"
                  active={fwdFlow}
                  flow={fwdFlow}
                  speed="fast"
                  dashed={!fwdFlow}
                  strokeWidth={1.4}
                />
                <FlowPath
                  d={`M ${cx + 103} 73 L ${cx + 87} 73`}
                  tone="highlight"
                  active={bwdFlow}
                  flow={bwdFlow}
                  speed="fast"
                  dashed={!bwdFlow}
                  strokeWidth={1.4}
                />
              </>
            )}
          </g>
        );
      })}

      {/* Peak Activation & Bubble VisualBars (Right) */}
      <VisualBar
        x={442}
        y={44}
        labelWidth={82}
        maxWidth={96}
        height={13}
        ratio={peakAct0 / 8}
        label="P0 峰值激活"
        valueText={`${peakAct0} / ${m}`}
        tone={mode === '1f1b' && m === 8 ? 'highlight' : 'active'}
      />
      <VisualBar
        x={442}
        y={68}
        labelWidth={82}
        maxWidth={96}
        height={13}
        ratio={bubbleRatio}
        label="理论气泡率"
        valueText={`${bubblePct}%`}
        tone="error"
        hatched
      />

      {/* Legend & Memory Bound Formula */}
      <SvgLegend
        x={18}
        y={104}
        itemGap={122}
        items={[
          { label: '前向计算 (F)', tone: 'active' },
          { label: '反向计算 (B)', tone: 'highlight' },
          { label: '流水线气泡', tone: 'error', hatched: true },
        ]}
      />
      <SvgTex
        x={682}
        y={109}
        width={250}
        height={22}
        anchor="end"
        size={11.5}
        muted
        text={`P0 峰值激活 $O(${mode === 'gpipe' ? 'm' : 'p'}) = ${peakAct0}$`}
      />

      {/* Shared 4-Stage SvgScrubber */}
      <SvgScrubber
        x={16}
        y={146}
        width={668}
        duration={totalSlots}
        t={t}
        onSeek={onSeek}
        tracks={tracks}
        labelWidth={102}
        rowHeight={26}
        rowGap={9}
        ticks={ticks}
        unit=""
        formatCursor={(val) => `slot ${Math.min(totalSlots - 1, Math.floor(val))}`}
      />
    </SvgStage>
  );
}

export default Parallel1F1BInteractive;
