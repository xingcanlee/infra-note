import { useMemo, useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
import {
  LabExplainer,
  Segmented,
  Slider,
  StageBlock,
  StatStrip,
  TimelineGantt,
  assertMaxHues,
  type GanttBlock,
  type GanttLane,
} from '@/explainers/kit';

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

function compressWarpCells(cells: CycleRowCell[]): GanttBlock[] {
  const blocks: GanttBlock[] = [];
  let i = 0;
  while (i < cells.length) {
    const st = cells[i].state;
    let j = i + 1;
    while (j < cells.length && cells[j].state === st) j++;
    const dur = j - i;
    if (st === 'issue') {
      blocks.push({ start: i, dur, label: 'Issue', tone: 'active', active: true });
    } else if (st === 'ready') {
      blocks.push({ start: i, dur, label: dur >= 2 ? 'Ready 排队' : 'Ready', tone: 'highlight' });
    } else {
      blocks.push({ start: i, dur, label: dur >= 2 ? 'HBM Stall' : 'Stall', kind: 'bubble' });
    }
    i = j;
  }
  return blocks;
}

function buildGpuGanttLanes(
  schedulerRow: (number | null)[],
  warpRows: { label: string; cells: CycleRowCell[] }[],
): GanttLane[] {
  const issueBlocks: GanttBlock[] = schedulerRow.map((picked, c) =>
    picked !== null
      ? { start: c, dur: 1, label: `W${picked}`, tone: 'active', active: true }
      : { start: c, dur: 1, label: '空泡', kind: 'bubble' },
  );

  const perWarpLanes: GanttLane[] = warpRows.map((row, wi) => ({
    id: `warp-${wi}`,
    title: row.label,
    subtitle: wi === 0 ? '1拍发+5拍等' : undefined,
    blocks: compressWarpCells(row.cells),
  }));

  return [
    {
      id: 'sm-issue',
      title: 'SM 发射流',
      subtitle: '每拍至多 1 Warp',
      blocks: issueBlocks,
    },
    ...perWarpLanes,
  ];
}

function buildAscendLanes(ascendMode: AscendBufferMode): GanttLane[] {
  if (ascendMode === 'serial') {
    return [
      {
        id: 'mte2',
        title: 'MTE2 搬入',
        subtitle: 'HBM -> L1 / UB',
        blocks: [
          { start: 0, dur: 4, label: 'T0', tone: 'activation', active: true },
          { start: 4, dur: 10, label: '空泡', kind: 'bubble' },
          { start: 14, dur: 4, label: 'T1', tone: 'activation', active: true },
          { start: 18, dur: 10, label: '空泡', kind: 'bubble' },
        ],
      },
      {
        id: 'cube',
        title: 'Cube 矩阵乘',
        subtitle: '16×16×16 MMAD',
        blocks: [
          { start: 0, dur: 4, label: '等数', kind: 'bubble' },
          { start: 4, dur: 6, label: 'T0 GEMM', tone: 'active', active: true },
          { start: 10, dur: 8, label: '空泡', kind: 'bubble' },
          { start: 18, dur: 6, label: 'T1 GEMM', tone: 'active', active: true },
          { start: 24, dur: 4, label: '空泡', kind: 'bubble' },
        ],
      },
      {
        id: 'fixpipe',
        title: 'FixPipe 迁出',
        subtitle: 'L0C -> UB',
        blocks: [
          { start: 0, dur: 10, label: '等待', kind: 'bubble' },
          { start: 10, dur: 2, label: 'T0', tone: 'highlight', active: true },
          { start: 12, dur: 12, label: '等待', kind: 'bubble' },
          { start: 24, dur: 2, label: 'T1', tone: 'highlight', active: true },
        ],
      },
      {
        id: 'vector',
        title: 'Vector 归约',
        subtitle: '192 KB UB (1C2V)',
        blocks: [
          { start: 0, dur: 12, label: '空等前序', kind: 'bubble' },
          { start: 12, dur: 2, label: 'V0', tone: 'highlight', active: true },
          { start: 14, dur: 12, label: '空等前序', kind: 'bubble' },
          { start: 26, dur: 2, label: 'V1', tone: 'highlight', active: true },
        ],
      },
    ];
  }

  return [
    {
      id: 'mte2',
      title: 'MTE2 搬入',
      subtitle: 'Ping-Pong 双缓冲',
      blocks: [
        { start: 0, dur: 4, label: 'T0 (BufA)', tone: 'activation', active: true },
        { start: 4, dur: 4, label: 'T1 (BufB)', tone: 'activation', active: true },
        { start: 10, dur: 4, label: 'T2 (BufA)', tone: 'activation', active: true },
        { start: 16, dur: 4, label: 'T3 (BufB)', tone: 'activation', active: true },
      ],
    },
    {
      id: 'cube',
      title: 'Cube 矩阵乘',
      subtitle: '稳态零空泡连跑',
      blocks: [
        { start: 0, dur: 4, label: '等数', kind: 'bubble' },
        { start: 4, dur: 6, label: 'T0 GEMM', tone: 'active', active: true },
        { start: 10, dur: 6, label: 'T1 GEMM', tone: 'active', active: true },
        { start: 16, dur: 6, label: 'T2 GEMM', tone: 'active', active: true },
        { start: 22, dur: 6, label: 'T3 GEMM', tone: 'active', active: true },
      ],
    },
    {
      id: 'fixpipe',
      title: 'FixPipe 迁出',
      subtitle: '与下一块计算并行',
      blocks: [
        { start: 0, dur: 10, label: '等首块', kind: 'bubble' },
        { start: 10, dur: 2, label: 'T0', tone: 'highlight', active: true },
        { start: 16, dur: 2, label: 'T1', tone: 'highlight', active: true },
        { start: 22, dur: 2, label: 'T2', tone: 'highlight', active: true },
      ],
    },
    {
      id: 'vector',
      title: 'Vector 归约',
      subtitle: '双 AIV 掩盖于 Cube 后',
      blocks: [
        { start: 0, dur: 12, label: '预留期', kind: 'bubble' },
        { start: 12, dur: 4, label: 'V0', tone: 'highlight', active: true },
        { start: 18, dur: 4, label: 'V1', tone: 'highlight', active: true },
        { start: 24, dur: 4, label: 'V2', tone: 'highlight', active: true },
      ],
    },
  ];
}

export function buildMicroarchLatencySteps(): Step<MicroarchLatencyState>[] {
  assertMaxHues(['active', 'highlight', 'activation']);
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

export default function MicroarchLatencyExplainer({
  title = '图 3：延迟隐藏机制对比——NVIDIA SM Warp 调度与 Occupancy vs 昇腾双缓冲与 CV 流水',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'highlight', 'activation']);
  const [archMode, setArchMode] = useState<LatencyArchMode>('gpu');
  const [warpCount, setWarpCount] = useState(2);
  const [ascendMode, setAscendMode] = useState<AscendBufferMode>('serial');

  const gpuSim = useMemo(() => simulateWarpSchedule(warpCount), [warpCount]);
  const gpuLanes = useMemo(
    () => buildGpuGanttLanes(gpuSim.schedulerRow, gpuSim.warpRows),
    [gpuSim],
  );
  const ascendLanes = useMemo(() => buildAscendLanes(ascendMode), [ascendMode]);

  const utilPct = Math.round((gpuSim.busyCount / TOTAL_CYCLES) * 100);
  const bubbleCount = TOTAL_CYCLES - gpuSim.busyCount;

  const formulaTex =
    archMode === 'gpu'
      ? `$W=${warpCount}\\; (${warpCount < 6 ? '< 1+5' : warpCount === 6 ? '= 1+5' : '> 6'}) \\;\\Longrightarrow\\; \\text{发射率 } ${gpuSim.busyCount}/12\\;(${utilPct}\\%)$`
      : ascendMode === 'serial'
        ? '$\\text{串行等待}:\\; T = T_{\\text{MTE2}} + T_{\\text{Cube}} + T_{\\text{FixPipe}} + T_{\\text{Vec}}\\;(43\\%)$'
        : '$\\text{乒乓双缓冲 }(A/B) + 1\\text{C}2\\text{V} \\;\\Longrightarrow\\; \\text{Cube 稳态 } 100\\%$';

  const caption =
    archMode === 'gpu'
      ? warpCount < 6
        ? `当前驻留 $${warpCount}$ 个 Warp：每 Warp 发射 1 拍后需等 HBM 5 拍，就绪池不足 6 个，12 拍内仍有 ${bubbleCount} 拍处于空闲空泡，SM 发射率仅为 $${utilPct}\\%$。向右拖动滑块扩充 Warp 池可逐步填满流水线。`
        : warpCount === 6
          ? '恰等于 $1$ 拍发射配 $5$ 拍访存延迟（$W=6$）：当 W1–W5 依次填充空档时，W0 恰好完成访存回到就绪态，Swimlane 中的空泡彻底归零，SM 达到 $100\\%$ 满拍发射。'
          : `继续堆高到 $${warpCount}$ 个 Warp，SM 发射率依然封顶 $100\\%$（单拍至多发 1 个 Warp），多余 Warp 只能在橙色 Ready 队列排队，同时平白摊薄每线程寄存器与 SMEM 分块预算。`
      : ascendMode === 'serial'
        ? '昇腾 DaVinci 核没有几十个常驻 Warp 互相顶班；单缓冲串行执行时，MTE2 搬数、Cube 矩阵乘、FixPipe 迁出与 Vector 归约依次停等，Cube 计算单元有 $57\\%$ 周期在空等前序。'
        : '切换到乒乓双缓冲（Buf A/B）：Scalar 核向多条硬件异步队列派发接力，算块 $T_0$ 时 Prefetch $T_1$ 并把前序 Vector 归约掩盖在 Cube 后方，不用硬件 Warp 池同样实现 Cube 稳态零空泡。';

  return (
    <LabExplainer
      title={title}
      label="GPU Warp 调度与昇腾显式流水延迟隐藏交互"
      formula={formulaTex}
      caption={caption}
      onReset={() => {
        setArchMode('gpu');
        setWarpCount(2);
        setAscendMode('serial');
      }}
      controls={
        <>
          <Segmented
            ariaLabel="硬件微架构对比模式"
            value={archMode}
            onChange={setArchMode}
            options={[
              { id: 'gpu', label: 'GPU Warp 切换' },
              { id: 'ascend', label: '昇腾 Cube-Vector' },
            ]}
          />
          {archMode === 'gpu' ? (
            <Slider
              label="驻留 Warp 数"
              min={2}
              max={MAX_WARPS}
              step={1}
              value={warpCount}
              valueText={`${warpCount} Warps`}
              onChange={setWarpCount}
            />
          ) : (
            <Segmented
              ariaLabel="昇腾双缓冲开关"
              value={ascendMode}
              onChange={setAscendMode}
              options={[
                { id: 'serial', label: '串行等待' },
                { id: 'pingpong', label: '乒乓双缓冲' },
              ]}
            />
          )}
        </>
      }
    >
      {archMode === 'gpu' ? (
        <StageBlock
          title={`NVIDIA SM · ${warpCount} 个驻留 Warp（1 拍发射 + 5 拍 HBM 延迟，零切换开销）`}
          badge={`发射 ${gpuSim.busyCount}/12 拍 · 空泡 ${bubbleCount} 拍`}
          tone="active"
        >
          <TimelineGantt
            lanes={gpuLanes}
            totalTime={TOTAL_CYCLES}
            unit="拍"
            ticks={[0, 3, 6, 9, 12]}
          />
        </StageBlock>
      ) : (
        <StageBlock
          title="昇腾 DaVinci AI Core · 显式硬件异步队列时序（无硬件 SIMT 线程束池）"
          badge={ascendMode === 'serial' ? '57% 空泡' : 'Cube 稳态零空泡'}
          tone="activation"
        >
          <TimelineGantt
            title={
              ascendMode === 'serial'
                ? '单缓冲基线：MTE2 / Cube / FixPipe / Vector 依次串行停等'
                : '双缓冲乒乓：Buf A/B Prefetch 与 CV 并行接力，稳态连续喂饱 Cube'
            }
            lanes={ascendLanes}
            totalTime={28}
            unit="拍"
            ticks={[0, 7, 14, 21, 28]}
          />
          <div className="wisp-slot__sub">
            说明：昇腾靠 Scalar 控制核显式排布搬算重叠（受 MTE2 单核 16 个挂起队列项与 UB 192 KB
            容量约束）。
          </div>
        </StageBlock>
      )}

      <StatStrip
        items={[
          {
            label: '延迟隐藏机制',
            value:
              archMode === 'gpu'
                ? 'SIMT Warp 切换'
                : ascendMode === 'serial'
                  ? '单缓冲串行'
                  : '乒乓双缓冲 + CV',
            tone: 'highlight',
          },
          {
            label: '驻留 / 缓冲拓扑',
            value:
              archMode === 'gpu'
                ? warpCount
                : ascendMode === 'serial'
                  ? '单槽 (1 Tile/轮)'
                  : '$A/B$ 双槽 + $1\\text{C}2\\text{V}$',
            suffix: archMode === 'gpu' ? ' 个活跃 Warp' : undefined,
            decimals: 0,
            tone: 'neutral',
          },
          {
            label: '发射 / 算力利用率',
            value: archMode === 'gpu' ? utilPct : ascendMode === 'serial' ? 43 : 100,
            suffix: archMode === 'gpu' ? '% SM 发射率' : '% Cube 利用率',
            decimals: 0,
            tone: archMode === 'gpu' ? 'active' : 'activation',
          },
          {
            label: '关键微架构权衡',
            value:
              archMode === 'gpu'
                ? warpCount < 6
                  ? `尚余 ${bubbleCount} 拍空泡`
                  : warpCount === 6
                    ? '零成本藏住延迟'
                    : '挤占 Reg/SMEM'
                : ascendMode === 'serial'
                  ? '57% 周期空等搬运'
                  : '异步队列等效满载',
            tone: 'neutral',
          },
        ]}
      />
    </LabExplainer>
  );
}
