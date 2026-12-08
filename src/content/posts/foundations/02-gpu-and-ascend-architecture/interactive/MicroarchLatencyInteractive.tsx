import { useMemo, useRef, useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
  InteractiveFigure,
  Segmented,
  Slider,
  SvgLegend,
  SvgScrubber,
  SvgStage,
  SvgTex,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  useTimeline,
  type AnyTone,
  type ScrubberTrack,
  type ScrubberTrackBlock,
} from '@/interactive/kit';

type WarpCellState = 'issue' | 'stall' | 'ready';

export type LatencyArchMode = 'gpu' | 'ascend';
export type AscendBufferMode = 'serial' | 'pingpong';

interface CycleRowCell {
  cycle: number;
  state: WarpCellState;
}

export interface MicroarchLatencyState {
  mode: LatencyArchMode;
  warpCount: number;
  ascendMode: AscendBufferMode;
  formulaTex: string;
}

const TOTAL_CYCLES = 12;
const STALL_CYCLES = 5;
const MAX_WARPS = 9;

function simulateWarpSchedule(numWarps: number): {
  warpRows: { label: string; cells: CycleRowCell[] }[];
  schedulerRow: (number | null)[];
  busyCount: number;
} {
  const readyAt = new Array<number>(numWarps).fill(0);
  const rows: CycleRowCell[][] = Array.from({ length: numWarps }, () => []);
  const schedulerRow: (number | null)[] = [];
  let rrCursor = 0;
  let busyCount = 0;

  for (let c = 0; c < TOTAL_CYCLES; c++) {
    let picked: number | null = null;
    for (let offset = 0; offset < numWarps; offset++) {
      const idx = (rrCursor + offset) % numWarps;
      if (readyAt[idx] <= c) {
        picked = idx;
        break;
      }
    }

    if (picked !== null) {
      rrCursor = (picked + 1) % numWarps;
      readyAt[picked] = c + 1 + STALL_CYCLES;
      busyCount++;
    }
    schedulerRow.push(picked);

    for (let w = 0; w < numWarps; w++) {
      const state: WarpCellState = w === picked ? 'issue' : readyAt[w] > c ? 'stall' : 'ready';
      rows[w].push({ cycle: c, state });
    }
  }

  return {
    warpRows: rows.map((cells, w) => ({ label: `Warp ${w}`, cells })),
    schedulerRow,
    busyCount,
  };
}

function compressWarpToScrubber(cells: CycleRowCell[]): ScrubberTrackBlock[] {
  const blocks: ScrubberTrackBlock[] = [];
  let i = 0;
  while (i < cells.length) {
    const st = cells[i].state;
    let j = i + 1;
    while (j < cells.length && cells[j].state === st) j++;
    const dur = j - i;
    if (st === 'issue') {
      blocks.push({ start: i, dur, label: '发射', tone: 'done' });
    } else if (st === 'ready') {
      blocks.push({ start: i, dur, label: dur >= 2 ? 'Ready' : undefined, tone: 'active' });
    } else {
      blocks.push({
        start: i,
        dur,
        label: dur >= 2 ? 'HBM 等' : '等',
        tone: 'error',
        hatched: true,
      });
    }
    i = j;
  }
  return blocks;
}

function buildGpuScrubberTracks(
  schedulerRow: (number | null)[],
  warpRows: { label: string; cells: CycleRowCell[] }[],
): ScrubberTrack[] {
  const issueBlocks: ScrubberTrackBlock[] = schedulerRow.map((picked, c) =>
    picked !== null
      ? { start: c, dur: 1, label: `W${picked}`, tone: 'done' }
      : { start: c, dur: 1, label: '空泡', tone: 'error', hatched: true },
  );

  const visibleWarps = warpRows.slice(0, 4).map((row, wi) => ({
    id: `warp-${wi}`,
    label: row.label,
    sublabel: wi === 0 ? '1拍发+5拍等' : undefined,
    blocks: compressWarpToScrubber(row.cells),
  }));

  return [
    {
      id: 'sm-issue',
      label: 'SM 发射流',
      sublabel: '每拍至多 1 Warp',
      blocks: issueBlocks,
    },
    ...visibleWarps,
  ];
}

interface AscendUnitBlock {
  start: number;
  dur: number;
  label: string;
  tile?: string;
  buf?: 'A' | 'B';
  kind: 'mte2' | 'cube' | 'fixpipe' | 'vector' | 'bubble';
}

function buildAscendTracks(ascendMode: AscendBufferMode): {
  tracks: ScrubberTrack[];
  raw: Record<'mte2' | 'cube' | 'fixpipe' | 'vector', AscendUnitBlock[]>;
} {
  const raw: Record<'mte2' | 'cube' | 'fixpipe' | 'vector', AscendUnitBlock[]> =
    ascendMode === 'serial'
      ? {
          mte2: [
            { start: 0, dur: 4, label: 'T0 搬入', tile: 'T0', buf: 'A', kind: 'mte2' },
            { start: 4, dur: 10, label: '空泡', kind: 'bubble' },
            { start: 14, dur: 4, label: 'T1 搬入', tile: 'T1', buf: 'A', kind: 'mte2' },
            { start: 18, dur: 10, label: '空泡', kind: 'bubble' },
          ],
          cube: [
            { start: 0, dur: 4, label: '等数', kind: 'bubble' },
            { start: 4, dur: 6, label: 'T0 GEMM', tile: 'T0', buf: 'A', kind: 'cube' },
            { start: 10, dur: 8, label: '空泡', kind: 'bubble' },
            { start: 18, dur: 6, label: 'T1 GEMM', tile: 'T1', buf: 'A', kind: 'cube' },
            { start: 24, dur: 4, label: '空泡', kind: 'bubble' },
          ],
          fixpipe: [
            { start: 0, dur: 10, label: '空等', kind: 'bubble' },
            { start: 10, dur: 2, label: 'T0', tile: 'T0', kind: 'fixpipe' },
            { start: 12, dur: 12, label: '空等', kind: 'bubble' },
            { start: 24, dur: 2, label: 'T1', tile: 'T1', kind: 'fixpipe' },
            { start: 26, dur: 2, label: '空等', kind: 'bubble' },
          ],
          vector: [
            { start: 0, dur: 12, label: '空等前序', kind: 'bubble' },
            { start: 12, dur: 2, label: 'V0', tile: 'T0', kind: 'vector' },
            { start: 14, dur: 12, label: '空等前序', kind: 'bubble' },
            { start: 26, dur: 2, label: 'V1', tile: 'T1', kind: 'vector' },
          ],
        }
      : {
          mte2: [
            { start: 0, dur: 4, label: 'T0 (BufA)', tile: 'T0', buf: 'A', kind: 'mte2' },
            { start: 4, dur: 4, label: 'T1 (BufB)', tile: 'T1', buf: 'B', kind: 'mte2' },
            { start: 8, dur: 2, label: '闲', kind: 'bubble' },
            { start: 10, dur: 4, label: 'T2 (BufA)', tile: 'T2', buf: 'A', kind: 'mte2' },
            { start: 14, dur: 2, label: '闲', kind: 'bubble' },
            { start: 16, dur: 4, label: 'T3 (BufB)', tile: 'T3', buf: 'B', kind: 'mte2' },
            { start: 20, dur: 8, label: '收尾', kind: 'bubble' },
          ],
          cube: [
            { start: 0, dur: 4, label: '等首块', kind: 'bubble' },
            { start: 4, dur: 6, label: 'T0 GEMM', tile: 'T0', buf: 'A', kind: 'cube' },
            { start: 10, dur: 6, label: 'T1 GEMM', tile: 'T1', buf: 'B', kind: 'cube' },
            { start: 16, dur: 6, label: 'T2 GEMM', tile: 'T2', buf: 'A', kind: 'cube' },
            { start: 22, dur: 6, label: 'T3 GEMM', tile: 'T3', buf: 'B', kind: 'cube' },
          ],
          fixpipe: [
            { start: 0, dur: 10, label: '等首块', kind: 'bubble' },
            { start: 10, dur: 2, label: 'T0', tile: 'T0', kind: 'fixpipe' },
            { start: 12, dur: 4, label: '闲', kind: 'bubble' },
            { start: 16, dur: 2, label: 'T1', tile: 'T1', kind: 'fixpipe' },
            { start: 18, dur: 4, label: '闲', kind: 'bubble' },
            { start: 22, dur: 2, label: 'T2', tile: 'T2', kind: 'fixpipe' },
            { start: 24, dur: 4, label: '闲', kind: 'bubble' },
          ],
          vector: [
            { start: 0, dur: 12, label: '首块启动窗', kind: 'bubble' },
            { start: 12, dur: 4, label: 'V0 (2V)', tile: 'T0', kind: 'vector' },
            { start: 16, dur: 2, label: '闲', kind: 'bubble' },
            { start: 18, dur: 4, label: 'V1 (2V)', tile: 'T1', kind: 'vector' },
            { start: 22, dur: 2, label: '闲', kind: 'bubble' },
            { start: 24, dur: 4, label: 'V2 (2V)', tile: 'T2', kind: 'vector' },
          ],
        };

  const toScrubber = (blocks: AscendUnitBlock[]): ScrubberTrackBlock[] =>
    blocks.map((b) => ({
      start: b.start,
      dur: b.dur,
      label: b.label,
      tone: b.kind === 'bubble' ? 'error' : b.kind === 'mte2' ? 'active' : 'done',
      hatched: b.kind === 'bubble',
    }));

  const tracks: ScrubberTrack[] = [
    { id: 'mte2', label: 'MTE2 搬入', sublabel: 'HBM → L1/UB', blocks: toScrubber(raw.mte2) },
    { id: 'cube', label: 'Cube 矩阵乘', sublabel: '16×16×16 MMAD', blocks: toScrubber(raw.cube) },
    { id: 'fixpipe', label: 'FixPipe 迁出', sublabel: 'L0C → UB', blocks: toScrubber(raw.fixpipe) },
    {
      id: 'vector',
      label: '2×Vector (1C2V)',
      sublabel: '192 KB UB 归约',
      blocks: toScrubber(raw.vector),
    },
  ];

  return { tracks, raw };
}

export function buildMicroarchLatencySteps(): Step<MicroarchLatencyState>[] {
  assertMaxHues(['active', 'done', 'error']);
  return [
    {
      label: '2 Warp 饥饿',
      state: {
        mode: 'gpu',
        warpCount: 2,
        ascendMode: 'serial',
        formulaTex: '$W=2 < 6 \\;\\Longrightarrow\\; \\text{Util}=33\\%$',
      },
      caption: '仅驻留 2 个 Warp 时，调度器每轮发射后留出大量空泡。',
    },
    {
      label: '6 Warp 满载',
      state: {
        mode: 'gpu',
        warpCount: 6,
        ascendMode: 'serial',
        formulaTex: '$W=1+5=6 \\;\\Longrightarrow\\; \\text{Util}=100\\%$',
      },
      caption: '驻留增至 6 个 Warp 时恰好掩盖 5 拍 HBM 延迟，空泡完全消除。',
    },
    {
      label: '昇腾串行',
      state: {
        mode: 'ascend',
        warpCount: 6,
        ascendMode: 'serial',
        formulaTex:
          '$T = T_{\\text{MTE2}} + T_{\\text{Cube}} + T_{\\text{FixPipe}} + T_{\\text{Vec}}$',
      },
      caption: '昇腾单缓冲下搬运与计算依次空等，Cube 利用率仅 43%。',
    },
    {
      label: '昇腾乒乓',
      state: {
        mode: 'ascend',
        warpCount: 6,
        ascendMode: 'pingpong',
        formulaTex:
          '$\\text{Ping-Pong }(A/B) + 1\\text{C}2\\text{V} \\;\\Longrightarrow\\; \\text{Cube 稳态 } 100\\%$',
      },
      caption: '启用乒乓双缓冲与 CV 并行后，Cube 稳态连续满载消除空泡。',
    },
  ];
}

export default function MicroarchLatencyInteractive({
  title = '图 6：延迟隐藏机制对比——NVIDIA SM Warp 调度与 Occupancy vs 昇腾双缓冲与 CV 流水',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);
  const figRef = useRef<HTMLElement>(null);
  const [archMode, setArchMode] = useState<LatencyArchMode>('gpu');
  const [warpCount, setWarpCount] = useState(3);
  const [ascendMode, setAscendMode] = useState<AscendBufferMode>('pingpong');

  const duration = archMode === 'gpu' ? TOTAL_CYCLES : 28;
  const timeline = useTimeline({
    duration,
    initialT: 5.4,
    loop: true,
    autoPlay: true,
    observeRef: figRef,
  });

  const gpuSim = useMemo(() => simulateWarpSchedule(warpCount), [warpCount]);
  const gpuTracks = useMemo(
    () => buildGpuScrubberTracks(gpuSim.schedulerRow, gpuSim.warpRows),
    [gpuSim],
  );
  const ascendData = useMemo(() => buildAscendTracks(ascendMode), [ascendMode]);

  const curCycle = Math.min(duration - 1, Math.max(0, Math.floor(timeline.t)));
  const utilPct = Math.round((gpuSim.busyCount / TOTAL_CYCLES) * 100);
  const bubbleCount = TOTAL_CYCLES - gpuSim.busyCount;

  const caption = useMemo(() => {
    if (archMode === 'gpu') {
      if (warpCount < 6) {
        return `当前 GPU SM 驻留 $W=${warpCount}$ 个 Warp（第 $${curCycle}$ 拍）：每 Warp 发射 $1$ 拍后等 HBM $5$ 拍，小于掩盖阈值 $W_{\\min}=1+5=6$，导致 $12$ 拍内留出 $${bubbleCount}$ 拍空泡（发射率 $${utilPct}\\%$）。`;
      }
      if (warpCount === 6) {
        return `恰达掩盖阈值 $W=1+L_{\\text{HBM}}=6$（第 $${curCycle}$ 拍）：$W_0\\text{–}W_5$ 轮转填满每拍空档，SM 发射率达 $100\\%$ 零空泡。`;
      }
      return `驻留增至 $W=${warpCount}$ 个 Warp（第 $${curCycle}$ 拍）：SM 发射率已封顶 $100\\%$，多余 Warp 停留在 Ready 队列并挤占寄存器与 SMEM 配额。`;
    }
    return ascendMode === 'serial'
      ? `昇腾 DaVinci 单缓冲串行（第 $${curCycle}$ 拍）：无硬件 Warp 池顶班，总时延 $T = T_{\\text{MTE2}}+T_{\\text{Cube}}+T_{\\text{FixPipe}}+T_{\\text{Vec}}$，Cube 利用率仅 $43\\%$。`
      : `昇腾 1C2V 乒乓双缓冲（第 $${curCycle}$ 拍）：MTE2 异步预载下一块进另一半缓冲（Buf A/B），$2\\times\\text{Vector}$ 归约掩盖在 Cube 之后，总跨度收敛至 $\\max(T_{\\text{MTE2}}, T_{\\text{Cube}})$。`;
  }, [archMode, ascendMode, bubbleCount, curCycle, utilPct, warpCount]);

  const switchArch = (next: LatencyArchMode) => {
    setArchMode(next);
    timeline.replay();
  };

  return (
    <InteractiveFigure
      title={title}
      label="GPU Warp 调度与昇腾 1C2V 双缓冲流水实时状态与时间轴对比"
      figureRef={figRef}
      onReset={() => {
        setArchMode('gpu');
        setWarpCount(3);
        setAscendMode('pingpong');
        timeline.replay();
      }}
      playback={{
        playing: timeline.playing,
        onToggle: timeline.toggle,
        label: timeline.playing ? '暂停时间轴' : '播放时间轴',
      }}
      headerExtra={
        <Segmented
          ariaLabel="硬件微架构对比模式"
          value={archMode}
          onChange={switchArch}
          options={[
            { id: 'gpu', label: 'NVIDIA SM Warp 池' },
            { id: 'ascend', label: '昇腾 1C2V 流水' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          {archMode === 'gpu' ? (
            <Slider
              label="Warp 数 W"
              min={2}
              max={MAX_WARPS}
              step={1}
              value={warpCount}
              valueText={`W=${warpCount}`}
              onChange={setWarpCount}
            />
          ) : (
            <Segmented
              ariaLabel="昇腾单双缓冲模式"
              value={ascendMode}
              onChange={(next) => {
                setAscendMode(next);
                timeline.replay();
              }}
              options={[
                { id: 'serial', label: '单缓冲串行' },
                { id: 'pingpong', label: '乒乓双缓冲' },
              ]}
            />
          )}
        </div>
      }
      caption={caption}
    >
      {archMode === 'gpu' ? (
        <GpuMicroarchSvg
          warpCount={warpCount}
          gpuSim={gpuSim}
          tracks={gpuTracks}
          t={timeline.t}
          curCycle={curCycle}
          utilPct={utilPct}
          onSeek={timeline.seek}
        />
      ) : (
        <AscendMicroarchSvg
          ascendMode={ascendMode}
          ascendData={ascendData}
          t={timeline.t}
          onSeek={timeline.seek}
        />
      )}
    </InteractiveFigure>
  );
}

function GpuMicroarchSvg({
  warpCount,
  gpuSim,
  tracks,
  t,
  curCycle,
  utilPct,
  onSeek,
}: {
  warpCount: number;
  gpuSim: ReturnType<typeof simulateWarpSchedule>;
  tracks: ScrubberTrack[];
  t: number;
  curCycle: number;
  utilPct: number;
  onSeek: (nextT: number) => void;
}) {
  const { hatch } = useSvgDefs();
  const picked = gpuSim.schedulerRow[curCycle] ?? null;
  const utilTone: AnyTone = utilPct === 100 ? 'done' : utilPct >= 60 ? 'active' : 'error';

  return (
    <SvgStage width={700} height={350} ariaLabel="NVIDIA SM Warp 池实时调度状态与时间轴游标">
      {/* Header with SvgTex math */}
      <text x={16} y={20} className="wisp-svg-title">
        SM 驻留 Warp 池
      </text>
      <SvgTex
        x={142}
        y={16}
        width={220}
        height={22}
        anchor="start"
        tex={`W=${warpCount},\\; W_{\\min}=1+5=6`}
        tone={warpCount >= 6 ? 'done' : 'active'}
        size={12}
      />
      <SvgTex
        x={684}
        y={16}
        width={200}
        height={22}
        anchor="end"
        tex={`\\text{Util}=${gpuSim.busyCount}/12=${utilPct}\\%`}
        tone={utilTone}
        size={12}
      />

      {/* Minimalist Warp pills (no heavy outer box) */}
      {gpuSim.warpRows.map((row, w) => {
        const col = w % 3;
        const r = Math.floor(w / 3);
        const wx = 16 + col * 136;
        const wy = 36 + r * 30;
        const st = row.cells[curCycle]?.state ?? 'ready';
        const tone: AnyTone = st === 'issue' ? 'done' : st === 'ready' ? 'active' : 'error';
        const stateText = st === 'issue' ? '发射' : st === 'ready' ? 'Ready' : 'HBM 等';

        return (
          <g key={`wp-${w}`}>
            {st === 'issue' && (
              <rect
                x={wx - 2.5}
                y={wy - 2.5}
                width={131}
                height={29}
                rx={4}
                fill="none"
                stroke={toneStrokeVar('done')}
                strokeWidth={1.7}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={wx}
              y={wy}
              width={126}
              height={24}
              rx={3}
              fill={st === 'stall' ? hatch('error') : toneFillVar(tone)}
              stroke={toneStrokeVar(tone)}
              strokeWidth={st === 'issue' ? 1.8 : 1}
            />
            <text x={wx + 9} y={wy + 16} className="wisp-svg-mono" fill={toneStrokeVar(tone)}>
              {`W${w}`}
            </text>
            <text
              x={wx + 117}
              y={wy + 16}
              textAnchor="end"
              className="wisp-svg-note"
              fill={st === 'issue' ? toneStrokeVar('done') : 'var(--wisp-fg)'}
            >
              {stateText}
            </text>
          </g>
        );
      })}

      {/* Center FlowPath into Tensor Core */}
      <FlowPath
        d="M 424 78 L 494 78"
        tone={picked !== null ? 'done' : 'error'}
        flow={picked !== null}
        dashed={picked === null}
        speed="fast"
        strokeWidth={2.2}
      />
      <text
        x={459}
        y={68}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill={toneStrokeVar(picked !== null ? 'done' : 'error')}
      >
        {picked !== null ? `W${picked}` : 'Stall'}
      </text>

      {/* Top right: Tensor Core minimalist block */}
      {picked !== null && (
        <rect
          x={497.5}
          y={39.5}
          width={189}
          height={77}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('done')}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={500}
        y={42}
        width={184}
        height={72}
        rx={4}
        fill={picked !== null ? toneFillVar('done') : hatch('error')}
        stroke={toneStrokeVar(picked !== null ? 'done' : 'error')}
        strokeWidth={1.6}
      />
      <text
        x={592}
        y={68}
        textAnchor="middle"
        className="wisp-svg-title"
        fill={toneStrokeVar(picked !== null ? 'done' : 'error')}
      >
        {picked !== null ? `Tensor Core: W${picked}` : 'Tensor Core: 空泡'}
      </text>
      <text x={592} y={90} textAnchor="middle" className="wisp-svg-note">
        {picked !== null ? '单拍零开销发射' : '全部 Warp 等 HBM'}
      </text>

      {/* Legend */}
      <SvgLegend
        x={16}
        y={140}
        itemGap={128}
        items={[
          { label: '算力发射', tone: 'done' },
          { label: 'Ready 排队', tone: 'active' },
          { label: 'HBM 空泡', tone: 'error', hatched: true },
        ]}
      />

      {/* Scrubber */}
      <SvgScrubber
        x={16}
        y={178}
        width={668}
        duration={TOTAL_CYCLES}
        t={t}
        onSeek={onSeek}
        tracks={tracks}
        labelWidth={118}
        rowHeight={22}
        rowGap={7}
        ticks={[0, 3, 6, 9, 12]}
        unit="拍"
        formatCursor={(val) => `${Math.min(11, Math.floor(val))}拍`}
      />
    </SvgStage>
  );
}

function findBlockAt(blocks: readonly AscendUnitBlock[], t: number): AscendUnitBlock | undefined {
  return blocks.find((b) => t >= b.start && t < b.start + b.dur) ?? blocks[blocks.length - 1];
}

function AscendMicroarchSvg({
  ascendMode,
  ascendData,
  t,
  onSeek,
}: {
  ascendMode: AscendBufferMode;
  ascendData: ReturnType<typeof buildAscendTracks>;
  t: number;
  onSeek: (nextT: number) => void;
}) {
  const { hatch } = useSvgDefs();
  const { tracks, raw } = ascendData;
  const mteBlk = findBlockAt(raw.mte2, t);
  const cubeBlk = findBlockAt(raw.cube, t);
  const fixBlk = findBlockAt(raw.fixpipe, t);
  const vecBlk = findBlockAt(raw.vector, t);

  const mteBusy = mteBlk && mteBlk.kind !== 'bubble';
  const cubeBusy = cubeBlk && cubeBlk.kind !== 'bubble';
  const fixBusy = fixBlk && fixBlk.kind !== 'bubble';
  const vecBusy = vecBlk && vecBlk.kind !== 'bubble';

  const bufAActive = (mteBusy && mteBlk?.buf === 'A') || (cubeBusy && cubeBlk?.buf === 'A');
  const bufBActive = (mteBusy && mteBlk?.buf === 'B') || (cubeBusy && cubeBlk?.buf === 'B');

  return (
    <SvgStage
      width={700}
      height={350}
      ariaLabel="昇腾 1C2V MTE2、双缓冲 UB、Cube 与 2×Vector 异步流水实时状态"
    >
      {/* Header with SvgTex latency formula */}
      <text x={16} y={20} className="wisp-svg-title">
        昇腾 DaVinci 1C2V 核组
      </text>
      <SvgTex
        x={684}
        y={16}
        width={380}
        height={22}
        anchor="end"
        tex={
          ascendMode === 'serial'
            ? 'T = T_{\\text{MTE2}} + T_{\\text{Cube}} + T_{\\text{Fix}} + T_{\\text{Vec}}'
            : '\\text{Ping-Pong }(A/B) \\implies T \\approx \\max(T_{\\text{MTE2}},\\, T_{\\text{Cube}})'
        }
        tone={ascendMode === 'serial' ? 'error' : 'done'}
        size={12}
      />

      {/* 1. MTE2 */}
      {mteBusy && (
        <rect
          x={13.5}
          y={37.5}
          width={121}
          height={89}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('active')}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={16}
        y={40}
        width={116}
        height={84}
        rx={4}
        fill={mteBusy ? toneFillVar('active') : hatch('error')}
        stroke={toneStrokeVar(mteBusy ? 'active' : 'error')}
        strokeWidth={1.5}
      />
      <text
        x={74}
        y={68}
        textAnchor="middle"
        className="wisp-svg-title"
        fill={toneStrokeVar(mteBusy ? 'active' : 'error')}
      >
        MTE2
      </text>
      <text x={74} y={90} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-fg)">
        {mteBusy ? mteBlk?.label : '空等'}
      </text>

      <FlowPath
        d="M 132 82 L 166 82"
        tone={mteBusy ? 'active' : 'error'}
        flow={Boolean(mteBusy)}
        dashed={!mteBusy}
        strokeWidth={2}
      />

      {/* 2. L1 / 192KB UB */}
      {ascendMode === 'serial' ? (
        <g>
          {(mteBusy || cubeBusy) && (
            <rect
              x={165.5}
              y={37.5}
              width={161}
              height={89}
              rx={5}
              fill="none"
              stroke={toneStrokeVar(mteBusy ? 'active' : 'done')}
              strokeWidth={1.7}
              className="wisp-svg-pulse"
              pointerEvents="none"
            />
          )}
          <rect
            x={168}
            y={40}
            width={156}
            height={84}
            rx={4}
            fill={
              mteBusy ? toneFillVar('active') : cubeBusy ? toneFillVar('done') : 'var(--wisp-bg)'
            }
            stroke={toneStrokeVar(mteBusy ? 'active' : cubeBusy ? 'done' : 'neutral')}
            strokeWidth={1.4}
          />
          <text x={246} y={66} textAnchor="middle" className="wisp-svg-title">
            L1 / UB (单缓冲)
          </text>
          <text x={246} y={90} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-fg)">
            {mteBusy ? 'Buf A 写入中' : cubeBusy ? 'Buf A 消费中' : '空闲'}
          </text>
        </g>
      ) : (
        <g>
          {bufAActive && (
            <rect
              x={165.5}
              y={37.5}
              width={79}
              height={89}
              rx={5}
              fill="none"
              stroke={toneStrokeVar(cubeBusy && cubeBlk?.buf === 'A' ? 'done' : 'active')}
              strokeWidth={1.7}
              className="wisp-svg-pulse"
              pointerEvents="none"
            />
          )}
          <rect
            x={168}
            y={40}
            width={74}
            height={84}
            rx={4}
            fill={
              mteBusy && mteBlk?.buf === 'A'
                ? toneFillVar('active')
                : cubeBusy && cubeBlk?.buf === 'A'
                  ? toneFillVar('done')
                  : 'var(--wisp-bg)'
            }
            stroke={toneStrokeVar(
              bufAActive ? (cubeBlk?.buf === 'A' ? 'done' : 'active') : 'neutral',
            )}
            strokeWidth={bufAActive ? 1.6 : 1}
          />
          <text x={205} y={68} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-fg)">
            Buf A
          </text>
          <text x={205} y={90} textAnchor="middle" className="wisp-svg-note">
            {mteBusy && mteBlk?.buf === 'A'
              ? 'MTE2 写'
              : cubeBusy && cubeBlk?.buf === 'A'
                ? 'Cube 算'
                : '就绪'}
          </text>

          {bufBActive && (
            <rect
              x={247.5}
              y={37.5}
              width={79}
              height={89}
              rx={5}
              fill="none"
              stroke={toneStrokeVar(cubeBusy && cubeBlk?.buf === 'B' ? 'done' : 'active')}
              strokeWidth={1.7}
              className="wisp-svg-pulse"
              pointerEvents="none"
            />
          )}
          <rect
            x={250}
            y={40}
            width={74}
            height={84}
            rx={4}
            fill={
              mteBusy && mteBlk?.buf === 'B'
                ? toneFillVar('active')
                : cubeBusy && cubeBlk?.buf === 'B'
                  ? toneFillVar('done')
                  : 'var(--wisp-bg)'
            }
            stroke={toneStrokeVar(
              bufBActive ? (cubeBlk?.buf === 'B' ? 'done' : 'active') : 'neutral',
            )}
            strokeWidth={bufBActive ? 1.6 : 1}
          />
          <text x={287} y={68} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-fg)">
            Buf B
          </text>
          <text x={287} y={90} textAnchor="middle" className="wisp-svg-note">
            {mteBusy && mteBlk?.buf === 'B'
              ? 'MTE2 写'
              : cubeBusy && cubeBlk?.buf === 'B'
                ? 'Cube 算'
                : '就绪'}
          </text>
        </g>
      )}

      <FlowPath
        d="M 324 82 L 358 82"
        tone={cubeBusy ? 'done' : 'error'}
        flow={Boolean(cubeBusy)}
        dashed={!cubeBusy}
        strokeWidth={2}
      />

      {/* 3. Cube */}
      {cubeBusy && (
        <rect
          x={357.5}
          y={37.5}
          width={131}
          height={89}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('done')}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={360}
        y={40}
        width={126}
        height={84}
        rx={4}
        fill={cubeBusy ? toneFillVar('done') : hatch('error')}
        stroke={toneStrokeVar(cubeBusy ? 'done' : 'error')}
        strokeWidth={1.6}
      />
      <text
        x={423}
        y={68}
        textAnchor="middle"
        className="wisp-svg-title"
        fill={toneStrokeVar(cubeBusy ? 'done' : 'error')}
      >
        Cube 矩阵核
      </text>
      <text x={423} y={90} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-fg)">
        {cubeBusy ? cubeBlk?.label : '空泡等待'}
      </text>

      <FlowPath
        d="M 486 82 L 534 82"
        tone={fixBusy ? 'done' : 'active'}
        flow={Boolean(fixBusy)}
        dashed={!fixBusy}
        strokeWidth={1.8}
      />
      <text x={510} y={70} textAnchor="middle" className="wisp-svg-note">
        FixPipe
      </text>

      {/* 4. 2 x Vector (1C2V) */}
      {(vecBusy || fixBusy) && (
        <rect
          x={533.5}
          y={37.5}
          width={153}
          height={89}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('done')}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={536}
        y={40}
        width={148}
        height={84}
        rx={4}
        fill={vecBusy || fixBusy ? toneFillVar('done') : hatch('error')}
        stroke={toneStrokeVar(vecBusy || fixBusy ? 'done' : 'error')}
        strokeWidth={1.5}
      />
      <text
        x={610}
        y={68}
        textAnchor="middle"
        className="wisp-svg-title"
        fill={toneStrokeVar(vecBusy || fixBusy ? 'done' : 'error')}
      >
        2×Vector (1C2V)
      </text>
      <text x={610} y={90} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-fg)">
        {vecBusy ? `${vecBlk?.label} 归约` : fixBusy ? `FixPipe ${fixBlk?.label}` : '空等前序'}
      </text>

      {/* Legend */}
      <SvgLegend
        x={16}
        y={146}
        itemGap={128}
        items={[
          { label: 'MTE2 搬入', tone: 'active' },
          { label: 'Cube / 2V 算力', tone: 'done' },
          { label: '空泡停等', tone: 'error', hatched: true },
        ]}
      />

      {/* Scrubber */}
      <SvgScrubber
        x={16}
        y={184}
        width={668}
        duration={28}
        t={t}
        onSeek={onSeek}
        tracks={tracks}
        labelWidth={124}
        rowHeight={24}
        rowGap={8}
        ticks={[0, 7, 14, 21, 28]}
        unit="拍"
        formatCursor={(val) => `${Math.min(27, Math.floor(val))}拍`}
      />
    </SvgStage>
  );
}
