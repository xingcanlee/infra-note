import type { Step } from '@/interactive/kit';
import { assertMaxHues, type AnyTone, type ScrubberTrackBlock } from '@/interactive/kit';

export interface GanttLane {
  id: string;
  title: string;
  subtitle?: string;
  blocks: readonly {
    start: number;
    dur: number;
    label: string;
    tone?: AnyTone;
    active?: boolean;
    dimmed?: boolean;
    kind?: 'op' | 'bubble';
  }[];
}

export type StreamPipelineMode = 'single_fifo' | 'dual_event' | 'launch_bubble' | 'host_sync_trap';

export interface StreamArrowSpec {
  id: string;
  fromLane: 0 | 1 | 2;
  at: number;
  toLane: 0 | 1 | 2;
  toAt: number;
  label?: string;
  tone: AnyTone;
  active: boolean;
  dashed?: boolean;
}

export interface StreamModeSpec {
  id: StreamPipelineMode;
  label: string;
  sublabel: string;
  phaseLabel: string;
  headerTex: string;
  formulaTex: string;
  caption: string;
  lanes: readonly GanttLane[];
  scrubberBlocks: readonly ScrubberTrackBlock[];
  arrows: readonly StreamArrowSpec[];
  playhead: number;
  hostCostText: string;
  deviceSpanText: string;
  syncMechanism: string;
  badgeTone: AnyTone;
}

export const STREAM_TOTAL_TIME = 110;
export const STREAM_TICKS = [0, 25, 50, 75, 100] as const;

export const STREAM_PIPELINE_MODES: Record<StreamPipelineMode, StreamModeSpec> = {
  single_fifo: {
    id: 'single_fifo',
    label: '单流排队',
    sublabel: 'Host 48μs · 设备 72μs',
    phaseLabel: '单条 Stream 硬件 FIFO 严格保序与异步入队',
    headerTex: 'K_1 \\prec K_2 \\prec K_3 \\prec K_4',
    formulaTex: '$K_1 \\prec K_2 \\prec K_3 \\prec K_4 \\;(\\text{同队列硬件保序})$',
    caption:
      '同一条 Stream 对应唯一的硬件 FIFO 队列。Host 在 $48\\,\\mu\\text{s}$ 写完 K1 到 K4 描述符即可返回，Stream 0 按投入顺序隐式保序执行，但旁路通信无法重叠。',
    lanes: [
      {
        id: 'host',
        title: 'Host 发射',
        subtitle: '写描述符后即返回',
        blocks: [
          { start: 0, dur: 12, label: 'K1', tone: 'active', active: true },
          { start: 12, dur: 12, label: 'K2', tone: 'active', active: true },
          { start: 24, dur: 12, label: 'K3', tone: 'active', active: true },
          { start: 36, dur: 12, label: 'K4', tone: 'active', active: true },
          { start: 48, dur: 36, label: '准备下批输入', tone: 'done' },
        ],
      },
      {
        id: 'sq0',
        title: 'Stream 0',
        subtitle: 'FIFO 串行保序',
        blocks: [
          { start: 12, dur: 16, label: 'K1', tone: 'done', active: true },
          { start: 28, dur: 18, label: 'K2', tone: 'done', active: true },
          { start: 46, dur: 20, label: 'K3', tone: 'done', active: true },
          { start: 66, dur: 18, label: 'K4', tone: 'done', active: true },
        ],
      },
      {
        id: 'sq1',
        title: 'Stream 1',
        subtitle: '旁路未启用',
        blocks: [{ start: 0, dur: 110, label: '空闲', tone: 'neutral', kind: 'bubble' }],
      },
    ],
    scrubberBlocks: [
      { start: 0, dur: 12, label: '发射', tone: 'active' },
      { start: 12, dur: 16, label: 'K1', tone: 'done' },
      { start: 28, dur: 18, label: 'K2', tone: 'done' },
      { start: 46, dur: 20, label: 'K3', tone: 'done' },
      { start: 66, dur: 18, label: 'K4', tone: 'done' },
    ],
    arrows: [
      {
        id: 'doorbell',
        fromLane: 0,
        at: 10,
        toLane: 1,
        toAt: 12,
        label: 'Doorbell',
        tone: 'active',
        active: true,
      },
    ],
    playhead: 36,
    hostCostText: '48 μs',
    deviceSpanText: '72 μs',
    syncMechanism: '同队列 FIFO',
    badgeTone: 'done',
  },
  dual_event: {
    id: 'dual_event',
    label: '多流 Event 同步',
    sublabel: 'E_fork 26μs · E_join 70μs',
    phaseLabel: '双流 Fork-Join 并发与 Event 跨队列屏障',
    headerTex: 't_{\\text{start}}(K_4) = 70\\,\\mu\\text{s}',
    formulaTex:
      '$t_{\\text{start}}(K_4) = \\max(44,\\, t_{\\text{end}}(S_1)) = 70\\,\\mu\\text{s}$',
    caption:
      '计算与通信落入两条独立 SQ 后并发推进。$26\\,\\mu\\text{s}$ 处 $E_{\\text{fork}}$ 放行 Comm Stream 执行 S1，再由 $E_{\\text{join}}$ 在设备侧将 K4 推迟至 $70\\,\\mu\\text{s}$ 安全启动，CPU 全程零阻塞。',
    lanes: [
      {
        id: 'host',
        title: 'Host 发射',
        subtitle: '插入 Record/Wait 描述符',
        blocks: [
          { start: 0, dur: 12, label: 'K1', tone: 'active' },
          { start: 12, dur: 12, label: 'K2', tone: 'active' },
          { start: 24, dur: 12, label: 'S1', tone: 'active' },
          { start: 36, dur: 12, label: 'K4', tone: 'active' },
        ],
      },
      {
        id: 'sq0',
        title: 'Stream 0',
        subtitle: 'Wait(E_join) 后汇合',
        blocks: [
          { start: 12, dur: 14, label: 'K1', tone: 'done' },
          { start: 26, dur: 18, label: 'K2', tone: 'done' },
          { start: 44, dur: 26, label: '等 E_join', tone: 'neutral', kind: 'bubble' },
          { start: 70, dur: 16, label: 'K4', tone: 'done', active: true },
        ],
      },
      {
        id: 'sq1',
        title: 'Stream 1',
        subtitle: 'Wait / Rec Event',
        blocks: [{ start: 26, dur: 44, label: 'S1 AllReduce', tone: 'done', active: true }],
      },
    ],
    scrubberBlocks: [
      { start: 0, dur: 12, label: '发射', tone: 'active' },
      { start: 12, dur: 14, label: 'K1', tone: 'done' },
      { start: 26, dur: 18, label: 'K2 // S1', tone: 'done' },
      { start: 44, dur: 26, label: 'S1 + Wait(E_join)', tone: 'active', dashed: true },
      { start: 70, dur: 16, label: 'K4', tone: 'done' },
    ],
    arrows: [
      {
        id: 'efork',
        fromLane: 1,
        at: 26,
        toLane: 2,
        toAt: 26,
        label: 'E_fork',
        tone: 'active',
        active: true,
      },
      {
        id: 'ejoin',
        fromLane: 2,
        at: 70,
        toLane: 1,
        toAt: 70,
        label: 'E_join',
        tone: 'done',
        active: true,
      },
    ],
    playhead: 36,
    hostCostText: '48 μs',
    deviceSpanText: '74 μs',
    syncMechanism: 'Event Fork-Join',
    badgeTone: 'done',
  },
  launch_bubble: {
    id: 'launch_bubble',
    label: '发射气泡',
    sublabel: '占空比仅 40.0%',
    phaseLabel: '小批量解码 Host-bound 空泡开销',
    headerTex: 'T_{\\text{launch}} = 12\\,\\mu\\text{s} > T_{\\text{kernel}}',
    formulaTex:
      '$T_{\\text{launch}} = 12\\,\\mu\\text{s} > T_{\\text{kernel}} = 4\\text{–}8\\,\\mu\\text{s}$',
    caption:
      '小批量解码单算子缩水至 $4\\text{–}8\\,\\mu\\text{s}$，而 Host 每次发射仍耗时 $12\\,\\mu\\text{s}$。Stream 0 算完即停下等待下一条描述符，有效占空比跌至 $40.0\\%$。',
    lanes: [
      {
        id: 'host',
        title: 'Host 发射',
        subtitle: '每 12 μs 发射 1 次',
        blocks: [
          { start: 0, dur: 12, label: 'K1', tone: 'active', active: true },
          { start: 12, dur: 12, label: 'K2', tone: 'active', active: true },
          { start: 24, dur: 12, label: 'K3', tone: 'active', active: true },
          { start: 36, dur: 12, label: 'K4', tone: 'active', active: true },
          { start: 48, dur: 12, label: 'K5', tone: 'active', active: true },
        ],
      },
      {
        id: 'sq0',
        title: 'Stream 0',
        subtitle: '暴露密集等待气泡',
        blocks: [
          { start: 12, dur: 4, label: 'K1', tone: 'done' },
          { start: 16, dur: 8, label: '空泡', tone: 'error', kind: 'bubble', active: true },
          { start: 24, dur: 6, label: 'K2', tone: 'done' },
          { start: 30, dur: 6, label: '空泡', tone: 'error', kind: 'bubble', active: true },
          { start: 36, dur: 8, label: 'K3', tone: 'done' },
          { start: 44, dur: 4, label: '空泡', tone: 'error', kind: 'bubble', active: true },
          { start: 48, dur: 5, label: 'K4', tone: 'done' },
          { start: 53, dur: 7, label: '空泡', tone: 'error', kind: 'bubble', active: true },
          { start: 60, dur: 5, label: 'K5', tone: 'done' },
        ],
      },
      {
        id: 'sq1',
        title: 'Stream 1',
        subtitle: '旁路未启用',
        blocks: [{ start: 0, dur: 110, label: '空闲', tone: 'neutral', kind: 'bubble' }],
      },
    ],
    scrubberBlocks: [
      { start: 0, dur: 12, label: '发射', tone: 'active' },
      { start: 12, dur: 4, label: 'K1', tone: 'done' },
      { start: 16, dur: 8, label: '空', tone: 'error', hatched: true },
      { start: 24, dur: 6, label: 'K2', tone: 'done' },
      { start: 30, dur: 6, label: '空', tone: 'error', hatched: true },
      { start: 36, dur: 8, label: 'K3', tone: 'done' },
      { start: 44, dur: 4, label: '空', tone: 'error', hatched: true },
      { start: 48, dur: 5, label: 'K4', tone: 'done' },
      { start: 53, dur: 7, label: '空', tone: 'error', hatched: true },
      { start: 60, dur: 5, label: 'K5', tone: 'done' },
    ],
    arrows: [
      { id: 'l1', fromLane: 0, at: 12, toLane: 1, toAt: 12, tone: 'active', active: true },
      { id: 'l2', fromLane: 0, at: 24, toLane: 1, toAt: 24, tone: 'active', active: true },
      { id: 'l3', fromLane: 0, at: 36, toLane: 1, toAt: 36, tone: 'active', active: true },
    ],
    playhead: 32,
    hostCostText: '60 μs',
    deviceSpanText: '65 μs',
    syncMechanism: 'Eager 逐条发射',
    badgeTone: 'error',
  },
  host_sync_trap: {
    id: 'host_sync_trap',
    label: 'Host Sync 陷阱',
    sublabel: '阻塞 24–62μs · 禁捕',
    phaseLabel: 'Host 阻塞同步与图捕获退化陷阱',
    headerTex: 'N_{\\text{sync}} \\ge 1 \\Rightarrow \\text{全线阻塞}',
    formulaTex: '$N_{\\text{sync}} \\ge 1 \\;\\Longrightarrow\\; \\text{流水线全线停顿}$',
    caption:
      '热路径插入 aclrtSynchronizeStream 或标量读取后，Host 从 $24\\,\\mu\\text{s}$ 停下等待设备 CQ 回执直到 $62\\,\\mu\\text{s}$，Compute Stream 排空并破坏静态图捕获前提。',
    lanes: [
      {
        id: 'host',
        title: 'Host 发射',
        subtitle: '被 Synchronize 阻塞',
        blocks: [
          { start: 0, dur: 12, label: 'K1', tone: 'active' },
          { start: 12, dur: 12, label: 'K2', tone: 'active' },
          {
            start: 24,
            dur: 38,
            label: 'CPU 阻塞等 CQ',
            tone: 'error',
            kind: 'bubble',
            active: true,
          },
          { start: 62, dur: 12, label: 'K3', tone: 'active' },
        ],
      },
      {
        id: 'sq0',
        title: 'Stream 0',
        subtitle: '队列排空产生大空档',
        blocks: [
          { start: 12, dur: 20, label: 'K1', tone: 'done' },
          { start: 32, dur: 30, label: 'K2', tone: 'done' },
          {
            start: 62,
            dur: 12,
            label: '等 Host 恢复',
            tone: 'error',
            kind: 'bubble',
            active: true,
          },
          { start: 74, dur: 18, label: 'K3', tone: 'done' },
        ],
      },
      {
        id: 'sq1',
        title: 'Stream 1',
        subtitle: '静态图捕获域禁 Sync',
        blocks: [{ start: 24, dur: 50, label: '禁止在捕获域内调用 Host Sync', tone: 'error' }],
      },
    ],
    scrubberBlocks: [
      { start: 0, dur: 12, label: '发射', tone: 'active' },
      { start: 12, dur: 12, label: 'K1', tone: 'done' },
      { start: 24, dur: 38, label: 'Host 阻塞等 CQ (SQ0 跑 K1/K2)', tone: 'error', hatched: true },
      { start: 62, dur: 12, label: '排空', tone: 'error', hatched: true },
      { start: 74, dur: 18, label: 'K3', tone: 'done' },
    ],
    arrows: [
      {
        id: 'cq',
        fromLane: 1,
        at: 62,
        toLane: 0,
        toAt: 62,
        label: 'CQ 回执',
        tone: 'error',
        active: true,
        dashed: true,
      },
    ],
    playhead: 42,
    hostCostText: '全线阻塞',
    deviceSpanText: '92 μs',
    syncMechanism: 'aclrtSynchronizeStream',
    badgeTone: 'error',
  },
};

export const STREAM_MODE_ORDER: readonly StreamPipelineMode[] = [
  'single_fifo',
  'dual_event',
  'launch_bubble',
  'host_sync_trap',
];

assertMaxHues(
  STREAM_MODE_ORDER.flatMap((id) => STREAM_PIPELINE_MODES[id].scrubberBlocks.map((b) => b.tone)),
  3,
);

export interface StreamTopologySnapshot {
  hostLabel: string;
  hostShort: string;
  hostTone: AnyTone;
  hostHatched?: boolean;
  hostSending: boolean;
  hostSendingToSq1: boolean;
  sq0Label: string;
  sq0Short: string;
  sq0Tone: AnyTone;
  sq0Hatched?: boolean;
  sq0Dashed?: boolean;
  sq1Label: string;
  sq1Short: string;
  sq1Tone: AnyTone;
  sq1Hatched?: boolean;
  sq1Dashed?: boolean;
  forkGateText: string;
  forkShort: string;
  forkGateTone: AnyTone;
  forkGateActive: boolean;
  joinGateTitle: string;
  joinGateTex: string;
  joinGateText: string;
  joinShort: string;
  joinGateTone: AnyTone;
  joinGateHatched?: boolean;
  joinGateActive: boolean;
  cqReturnActive: boolean;
  phaseNote: string;
}

export function evalStreamTopologyAt(mode: StreamPipelineMode, t: number): StreamTopologySnapshot {
  if (mode === 'single_fifo') {
    const hostSending = t < 48;
    const sq0Blk =
      t < 12
        ? '等待 K1 Doorbell'
        : t < 28
          ? '执行 K1 (12–28 μs)'
          : t < 46
            ? '执行 K2 (28–46 μs)'
            : t < 66
              ? '执行 K3 (46–66 μs)'
              : t < 84
                ? '执行 K4 (66–84 μs)'
                : '全部算子执行完毕';
    const sq0Running = t >= 12 && t < 84;
    return {
      hostLabel: hostSending
        ? `写 SQE 入队 (${Math.min(4, Math.floor(t / 12) + 1)}/4)`
        : '48 μs 发射完 · CPU 自由',
      hostShort: hostSending ? `入队 ${Math.min(4, Math.floor(t / 12) + 1)}/4` : 'CPU 已释放',
      hostTone: hostSending ? 'active' : 'done',
      hostSending,
      hostSendingToSq1: false,
      sq0Label: sq0Blk,
      sq0Short: sq0Blk,
      sq0Tone: sq0Running || t >= 84 ? 'done' : 'neutral',
      sq0Dashed: !sq0Running && t < 12,
      sq1Label: '旁路未启用（无法重叠 S1）',
      sq1Short: '旁路未启用',
      sq1Tone: 'neutral',
      sq1Dashed: true,
      forkGateText: '未使用（仅单条 FIFO）',
      forkShort: '未使用',
      forkGateTone: 'neutral',
      forkGateActive: false,
      joinGateTitle: 'FIFO 隐式保序',
      joinGateTex: '\\text{FIFO 隐式保序}',
      joinGateText: 'K1 -> K2 -> K3 -> K4 严格顺序',
      joinShort: '严格串行',
      joinGateTone: 'active',
      joinGateActive: true,
      cqReturnActive: false,
      phaseNote: hostSending
        ? 'Host CPU 顺序写入 SQE 后立即推进，无需等待设备算完。'
        : 'Host 在 48 μs 已释放去准备下一批数据，SQ0 沿硬件 FIFO 顺序执行到 84 μs。',
    };
  }

  if (mode === 'dual_event') {
    const hostSending = t < 48;
    const hostSendingToSq1 = t >= 24 && t < 36;
    const sq0WaitingJoin = t >= 44 && t < 70;
    const sq0Label =
      t < 12
        ? '等待 K1 入队'
        : t < 26
          ? '执行 K1 (12–26 μs)'
          : t < 44
            ? '执行 K2 (与 S1 并行重叠)'
            : t < 70
              ? '设备侧 Wait(E_join) 挂起'
              : t < 86
                ? 'E_join 放行 · 执行 K4'
                : '双流全部算完 (86 μs)';
    const sq0Short =
      t < 12
        ? '等 K1 入队'
        : t < 26
          ? '执行 K1'
          : t < 44
            ? '执行 K2 // S1'
            : t < 70
              ? 'Wait 挂起中'
              : t < 86
                ? '放行执行 K4'
                : '执行完毕 (86 μs)';
    const sq1Label =
      t < 26
        ? '等待 E_fork 触发 (26 μs)'
        : t < 70
          ? 'S1 AllReduce 并行中 (26–70 μs)'
          : 'S1 完成 · 已触发 E_join';
    const sq1Short = t < 26 ? '等 Fork (26 μs)' : t < 70 ? 'S1 并行 (26–70 μs)' : 'S1 完成';
    const forkFired = t >= 26;
    const joinFired = t >= 70;
    return {
      hostLabel: hostSending
        ? t < 24
          ? '写 K1/K2 到 SQ0'
          : t < 36
            ? '写 E_fork + S1 到 SQ1'
            : '写 Wait(E_join) + K4'
        : '48 μs 发射完 · CPU 全程零阻塞',
      hostShort: hostSending ? '无阻塞发射中' : 'CPU 自由',
      hostTone: hostSending ? 'active' : 'done',
      hostSending,
      hostSendingToSq1,
      sq0Label,
      sq0Short,
      sq0Tone: sq0WaitingJoin ? 'active' : t >= 12 ? 'done' : 'neutral',
      sq0Dashed: sq0WaitingJoin || t < 12,
      sq1Label,
      sq1Short,
      sq1Tone: forkFired ? 'done' : 'neutral',
      sq1Dashed: !forkFired,
      forkGateText: forkFired ? '26 μs 已 Record -> 放行 SQ1' : '等待 K1 写完后 Record',
      forkShort: forkFired ? '26 μs 放行 SQ1' : '等待 Record',
      forkGateTone: forkFired ? 'done' : 'neutral',
      forkGateActive: forkFired,
      joinGateTitle: 'E_join 汇合门 (70 μs)',
      joinGateTex: 'E_{\\text{join}}',
      joinGateText: joinFired
        ? '70 μs 已放行 K4 · 零 CPU 参与'
        : t >= 44
          ? '设备硬件挂起 SQ0 · CPU 自由'
          : '等待 S1 与 K2 并行推进',
      joinShort: joinFired ? '70 μs 放行 K4' : t >= 44 ? '挂起 SQ0' : '等待汇合',
      joinGateTone: joinFired ? 'done' : t >= 44 ? 'active' : 'neutral',
      joinGateActive: joinFired || t >= 44,
      cqReturnActive: false,
      phaseNote:
        t < 26
          ? 'Host 连续向双流提交描述符，E_fork 将在 26 μs 触发旁路流。'
          : t < 44
            ? 'E_fork 已在设备侧放行 Comm Stream，K2 与 S1 AllReduce 同时并发推进。'
            : t < 70
              ? 'SQ0 抵达 Wait(E_join) 在芯片内部挂起，Host CPU 早在 48 μs 已释放且全程未被阻塞。'
              : 'S1 在 70 μs 记录 E_join 唤醒 SQ0 执行 K4，既保序又免除了 aclrtSynchronizeStream。',
    };
  }

  if (mode === 'launch_bubble') {
    const hostSending = t < 60;
    const activeWins = [
      { s: 12, e: 16, k: 'K1' },
      { s: 24, e: 30, k: 'K2' },
      { s: 36, e: 44, k: 'K3' },
      { s: 48, e: 53, k: 'K4' },
      { s: 60, e: 65, k: 'K5' },
    ];
    const bubbleWins = [
      { s: 16, e: 24 },
      { s: 30, e: 36 },
      { s: 44, e: 48 },
      { s: 53, e: 60 },
    ];
    const hitKernel = activeWins.find((w) => t >= w.s && t < w.e);
    const hitBubble = bubbleWins.find((w) => t >= w.s && t < w.e);

    return {
      hostLabel: hostSending ? `Eager 逐条发射 (12 μs/次)` : '60 μs 发射完 5 个小算子',
      hostShort: hostSending ? '12 μs/次逐发' : '发射完 (60 μs)',
      hostTone: hostSending ? 'active' : 'done',
      hostSending,
      hostSendingToSq1: false,
      sq0Label: hitKernel
        ? `执行 ${hitKernel.k} (${hitKernel.e - hitKernel.s} μs)`
        : hitBubble
          ? `发射空泡 · 等下一条 SQE`
          : t < 12
            ? '等待首个 Doorbell'
            : '总跨度 65 μs (占空比 40.0%)',
      sq0Short: hitKernel
        ? `执行 ${hitKernel.k} (${hitKernel.e - hitKernel.s} μs)`
        : hitBubble
          ? '发射空泡等待'
          : t < 12
            ? '等待 Doorbell'
            : '占空比 40.0%',
      sq0Tone: hitKernel ? 'done' : hitBubble ? 'error' : t >= 65 ? 'done' : 'neutral',
      sq0Hatched: Boolean(hitBubble),
      sq0Dashed: !hitKernel && !hitBubble && t < 12,
      sq1Label: '单算子 4–8 μs < 发射 12 μs',
      sq1Short: '旁路未启用',
      sq1Tone: 'error',
      sq1Dashed: true,
      forkGateText: '未使用（受制于 Host 发射）',
      forkShort: '未使用',
      forkGateTone: 'neutral',
      forkGateActive: false,
      joinGateTitle: 'Host-bound 空泡瓶颈',
      joinGateTex: '\\text{Host-bound}',
      joinGateText: '有效计算 26 μs / 总跨度 65 μs',
      joinShort: '占空比 40.0%',
      joinGateTone: 'error',
      joinGateHatched: true,
      joinGateActive: true,
      cqReturnActive: false,
      phaseNote:
        '小批量解码单算子仅 4–8 μs，短于 Host 12 μs 发射间隔；设备每算完一步就露出空泡等待指令，占空比跌至 40.0%。',
    };
  }

  // host_sync_trap
  const hostBlocked = t >= 24 && t < 62;
  const hostSending = t < 24 || (t >= 62 && t < 74);
  const sq0Gap = t >= 62 && t < 74;
  return {
    hostLabel:
      t < 24
        ? '发射 K1/K2 描述符'
        : hostBlocked
          ? 'aclrtSynchronizeStream 阻塞死等 CQ'
          : t < 74
            ? 'CQ 回执唤醒 · 补发 K3'
            : 'K3 发射完成 (静态图捕获已中断)',
    hostShort:
      t < 24 ? '发射 K1/K2' : hostBlocked ? '阻塞等 CQ' : t < 74 ? '唤醒补发 K3' : '捕获已中断',
    hostTone: hostBlocked ? 'error' : t < 74 ? 'active' : 'done',
    hostHatched: hostBlocked,
    hostSending,
    hostSendingToSq1: false,
    sq0Label:
      t < 12
        ? '等待 K1'
        : t < 32
          ? '执行 K1 (12–32 μs)'
          : t < 62
            ? '执行 K2 并写 CQ 完成位'
            : sq0Gap
              ? '队列排空 · 空等 Host 发射 K3'
              : t < 92
                ? '执行 K3 (74–92 μs)'
                : '跨度拉长至 92 μs',
    sq0Short:
      t < 12
        ? '等待 K1'
        : t < 32
          ? '执行 K1'
          : t < 62
            ? '执行 K2 + CQ'
            : sq0Gap
              ? '排空断流 (12 μs)'
              : t < 92
                ? '执行 K3'
                : '耗时 92 μs',
    sq0Tone: sq0Gap ? 'error' : t >= 12 ? 'done' : 'neutral',
    sq0Hatched: sq0Gap,
    sq0Dashed: t < 12,
    sq1Label: t >= 24 ? '捕获域内禁 Host Sync · 录制中止' : '静态图捕获预备区',
    sq1Short: t >= 24 ? '禁 Sync · 录制中止' : '图捕获预备',
    sq1Tone: t >= 24 ? 'error' : 'neutral',
    sq1Hatched: t >= 24,
    sq1Dashed: t < 24,
    forkGateText: '未走设备 Event · 退回主机同步',
    forkShort: '已退回主机同步',
    forkGateTone: 'neutral',
    forkGateActive: false,
    joinGateTitle: 'Host CQ 阻塞点 (24–62 μs)',
    joinGateTex: '\\text{CQ Sync}',
    joinGateText: hostBlocked
      ? 'CPU 停等 38 μs 等 CQ 回执'
      : t >= 62
        ? '62 μs 回执返回 · SQ0 已排空'
        : '即将触发 SynchronizeStream',
    joinShort: hostBlocked ? 'CPU 阻塞 38 μs' : t >= 62 ? '62 μs CQ 返回' : '待触发 Sync',
    joinGateTone: 'error',
    joinGateHatched: hostBlocked,
    joinGateActive: t >= 24,
    cqReturnActive: t >= 24 && t <= 64,
    phaseNote:
      t < 24
        ? '前两步正常入队，紧接着热路径触发了 aclrtSynchronizeStream 或标量回读。'
        : hostBlocked
          ? 'CPU 在 24–62 μs 期间被阻塞在驱动等待中无法继续发射，且直接破坏图捕获前提。'
          : '62 μs 收到 CQ 回执时 SQ0 已排空露出 12 μs 空档，改用 Event 跨流放行即可免除该停顿。',
  };
}

export function buildStreamEventPipelineSteps(): Step<StreamModeSpec>[] {
  assertMaxHues(['active', 'done', 'error']);
  return STREAM_MODE_ORDER.map((id) => {
    const mode = STREAM_PIPELINE_MODES[id];
    return {
      label: mode.label,
      state: mode,
      caption: mode.caption,
    };
  });
}
