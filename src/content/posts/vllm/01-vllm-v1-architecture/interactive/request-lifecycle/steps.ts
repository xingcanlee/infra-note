import type { Step, Tone } from '@/interactive/kit';
import type { AnyTone } from '@/interactive/kit';

export type LifecyclePhase = 'tokenize_pack' | 'ipc' | 'schedule' | 'execute' | 'stream';
export type ModeKey = 'v1' | 'single';
export type ProcessId = 'api' | 'core' | 'worker';

export interface LifecycleStepState {
  phase: LifecyclePhase;
  stepNum: number;
  activeCol: ProcessId;
  direction: 'forward' | 'return';
  formulaTex: string;
  packetTex?: string;
  packetBridge?: 'ipc_fwd' | 'shm_fwd' | 'shm_ret' | 'ipc_ret';
  tone: Tone;
  singleCaption: string;
}

export interface ProcessSnapshot {
  id: ProcessId;
  active: boolean;
  bubble: boolean;
  tone: AnyTone;
  reqTag: string;
  action: string;
  progress: number;
  tex: string;
}

export interface PacketFlight {
  id: string;
  bridge: 'ipc' | 'shm';
  direction: 'fwd' | 'ret';
  progress: number;
  tex: string;
  req: string;
  tone: AnyTone;
}

export interface LifecycleSnapshot {
  t: number;
  mode: ModeKey;
  api: ProcessSnapshot;
  core: ProcessSnapshot;
  worker: ProcessSnapshot;
  packets: readonly PacketFlight[];
  activeProcessCount: number;
  workerBubble: boolean;
  gpuBusyMs: number;
  gpuBubbleMs: number;
  completedSteps: number;
  formulaTex: string;
  caption: string;
}

export const LIFECYCLE_DURATION = 28;

export const LIFECYCLE_MILESTONES = [
  { id: 'tok', label: '分词', t: 1.5 },
  { id: 'sched', label: '调度', t: 3.5 },
  { id: 'pipe', label: '三层重叠', t: 11.5 },
  { id: 'sse', label: '异步对照', t: 13.0 },
  { id: 'steady', label: '稳态满载', t: 21.0 },
] as const;

export const PROMPT_TOKENS = [
  { idx: 0, text: 'Hello', id: 15496 },
  { idx: 1, text: ' v', id: 2159 },
  { idx: 2, text: 'LLM', id: 44 },
  { idx: 3, text: '<eos>', id: 151645 },
] as const;

export const MODE_SPECS: Record<
  ModeKey,
  { id: ModeKey; label: string; summary: string; formula: string; totalMs: number }
> = {
  v1: {
    id: 'v1',
    label: 'V1 三层解耦',
    summary:
      '分词与增量解码在 Frontend 异步重叠，EngineCore 步间隔贴近 $T_{\\text{gpu}} = 8\\text{ ms}$，GPU 停顿为 $0\\text{ ms}$。',
    formula: '$T_{\\text{step}} = \\max(T_{\\text{sched}},\\; T_{\\text{gpu}}) = 8\\text{ ms}$',
    totalMs: 8,
  },
  single: {
    id: 'single',
    label: '单进程串行',
    summary:
      '分词 3 ms、调度 1 ms、GPU 8 ms 与解码 2 ms 挤在同一循环内顺序阻塞，单步总耗时拉长至 $14\\text{ ms}$。',
    formula: '$T_{\\text{naive}} = 3 + 1 + 8 + 2 = 14\\text{ ms}$',
    totalMs: 14,
  },
};

interface IntervalSpec {
  start: number;
  end: number;
  req: string;
  action: string;
  tex: string;
  tone: Tone;
}

const V1_API_WINDOWS: readonly IntervalSpec[] = [
  {
    start: 0,
    end: 3,
    req: 'Req A',
    action: 'BPE 分词 (3 ms)',
    tex: 'T_{\\text{tok}}=3\\text{ ms}',
    tone: 'active',
  },
  {
    start: 8,
    end: 11,
    req: 'Req B',
    action: '异步分词 (重叠 GPU A)',
    tex: 'T_{\\text{tok}}=3\\text{ ms}',
    tone: 'active',
  },
  {
    start: 12,
    end: 14,
    req: 'Req A',
    action: '增量 SSE (重叠 GPU B)',
    tex: 'T_{\\text{detok}}=2\\text{ ms}',
    tone: 'active',
  },
  {
    start: 16,
    end: 19,
    req: 'Req C',
    action: '异步分词 (重叠 GPU B)',
    tex: 'T_{\\text{tok}}=3\\text{ ms}',
    tone: 'active',
  },
  {
    start: 20,
    end: 22,
    req: 'Req B',
    action: '增量 SSE (重叠 GPU C)',
    tex: 'T_{\\text{detok}}=2\\text{ ms}',
    tone: 'active',
  },
];

const V1_CORE_WINDOWS: readonly IntervalSpec[] = [
  {
    start: 3,
    end: 4,
    req: 'Req A',
    action: '调度配额 · 块 B1',
    tex: 'T_{\\text{sched}}=1\\text{ ms}',
    tone: 'done',
  },
  {
    start: 11,
    end: 12,
    req: 'Req B',
    action: '预调度 Req B (藏于 GPU A)',
    tex: 'T_{\\text{sched}}=1\\text{ ms}',
    tone: 'done',
  },
  {
    start: 19,
    end: 20,
    req: 'Req C',
    action: '预调度 Req C (藏于 GPU B)',
    tex: 'T_{\\text{sched}}=1\\text{ ms}',
    tone: 'done',
  },
];

const V1_WORKER_WINDOWS: readonly IntervalSpec[] = [
  {
    start: 4,
    end: 12,
    req: 'Req A',
    action: 'GPU 前向 + 采样',
    tex: 'T_{\\text{gpu}}=8\\text{ ms}',
    tone: 'done',
  },
  {
    start: 12,
    end: 20,
    req: 'Req B',
    action: 'GPU 前向 (零气泡衔接)',
    tex: 'T_{\\text{gpu}}=8\\text{ ms}',
    tone: 'done',
  },
  {
    start: 20,
    end: 28,
    req: 'Req C',
    action: 'GPU 前向 (零气泡衔接)',
    tex: 'T_{\\text{gpu}}=8\\text{ ms}',
    tone: 'done',
  },
];

interface PacketSpec {
  start: number;
  end: number;
  id: string;
  bridge: 'ipc' | 'shm';
  direction: 'fwd' | 'ret';
  tex: string;
  req: string;
  tone: Tone;
}

const V1_PACKETS: readonly PacketSpec[] = [
  {
    start: 2.2,
    end: 3.2,
    id: 'ipc-fwd-a',
    bridge: 'ipc',
    direction: 'fwd',
    tex: '16\\text{ B}',
    req: 'Req A',
    tone: 'active',
  },
  {
    start: 3.3,
    end: 4.1,
    id: 'shm-fwd-a',
    bridge: 'shm',
    direction: 'fwd',
    tex: '\\text{Sched}',
    req: 'Req A',
    tone: 'done',
  },
  {
    start: 10.2,
    end: 11.2,
    id: 'ipc-fwd-b',
    bridge: 'ipc',
    direction: 'fwd',
    tex: '16\\text{ B}',
    req: 'Req B',
    tone: 'active',
  },
  {
    start: 11.4,
    end: 12.1,
    id: 'shm-fwd-b',
    bridge: 'shm',
    direction: 'fwd',
    tex: '\\text{Sched}',
    req: 'Req B',
    tone: 'done',
  },
  {
    start: 11.5,
    end: 12.2,
    id: 'shm-ret-a',
    bridge: 'shm',
    direction: 'ret',
    tex: '9906',
    req: 'Req A',
    tone: 'done',
  },
  {
    start: 12.0,
    end: 12.9,
    id: 'ipc-ret-a',
    bridge: 'ipc',
    direction: 'ret',
    tex: '9906',
    req: 'Req A',
    tone: 'active',
  },
  {
    start: 18.2,
    end: 19.2,
    id: 'ipc-fwd-c',
    bridge: 'ipc',
    direction: 'fwd',
    tex: '16\\text{ B}',
    req: 'Req C',
    tone: 'active',
  },
  {
    start: 19.4,
    end: 20.1,
    id: 'shm-fwd-c',
    bridge: 'shm',
    direction: 'fwd',
    tex: '\\text{Sched}',
    req: 'Req C',
    tone: 'done',
  },
  {
    start: 19.5,
    end: 20.2,
    id: 'shm-ret-b',
    bridge: 'shm',
    direction: 'ret',
    tex: '9906',
    req: 'Req B',
    tone: 'done',
  },
  {
    start: 20.0,
    end: 20.9,
    id: 'ipc-ret-b',
    bridge: 'ipc',
    direction: 'ret',
    tex: '9906',
    req: 'Req B',
    tone: 'active',
  },
];

function matchWindow(
  t: number,
  windows: readonly IntervalSpec[],
): (IntervalSpec & { progress: number }) | null {
  for (const w of windows) {
    if (t >= w.start && t < w.end) {
      const span = Math.max(0.01, w.end - w.start);
      return { ...w, progress: Math.max(0, Math.min(1, (t - w.start) / span)) };
    }
  }
  return null;
}

function overlapSpan(tStart: number, tEnd: number, curT: number): number {
  return Math.max(0, Math.min(curT, tEnd) - tStart);
}

export function sampleLifecycleAt(rawT: number, mode: ModeKey): LifecycleSnapshot {
  const t = Math.max(0, Math.min(LIFECYCLE_DURATION, rawT));

  if (mode === 'v1') {
    const apiW = matchWindow(t, V1_API_WINDOWS);
    const coreW = matchWindow(t, V1_CORE_WINDOWS);
    const workerW = matchWindow(t, V1_WORKER_WINDOWS);

    const api: ProcessSnapshot = apiW
      ? {
          id: 'api',
          active: true,
          bubble: false,
          tone: 'active',
          reqTag: apiW.req,
          action: apiW.action,
          progress: apiW.progress,
          tex: apiW.tex,
        }
      : {
          id: 'api',
          active: false,
          bubble: false,
          tone: 'neutral',
          reqTag: '事件循环空闲',
          action: '异步监听其他 HTTP',
          progress: 0,
          tex: '\\text{AsyncLLM 非阻塞}',
        };

    const core: ProcessSnapshot = coreW
      ? {
          id: 'core',
          active: true,
          bubble: false,
          tone: 'done',
          reqTag: coreW.req,
          action: coreW.action,
          progress: coreW.progress,
          tex: coreW.tex,
        }
      : {
          id: 'core',
          active: false,
          bubble: false,
          tone: 'neutral',
          reqTag: t < 3 ? '等待首帧' : '队列背压就绪',
          action: 'run_busy_loop 监听输入',
          progress: 0,
          tex: 'T_{\\text{sched}}=1\\text{ ms}',
        };

    const worker: ProcessSnapshot = workerW
      ? {
          id: 'worker',
          active: true,
          bubble: false,
          tone: 'done',
          reqTag: workerW.req,
          action: workerW.action,
          progress: workerW.progress,
          tex: workerW.tex,
        }
      : {
          id: 'worker',
          active: false,
          bubble: false,
          tone: 'neutral',
          reqTag: t >= LIFECYCLE_DURATION ? 'Req C 已完成' : '冷启首步预热',
          action: t >= LIFECYCLE_DURATION ? '等待下一轮批处理' : '等待 Req A 首个调度块',
          progress: t < 4 ? Math.min(1, t / 4) : 0,
          tex: '\\text{M}_{\\text{shard}}=50.625\\text{ GiB}',
        };

    const packets: PacketFlight[] = V1_PACKETS.filter((p) => t >= p.start && t <= p.end).map(
      (p) => ({
        id: p.id,
        bridge: p.bridge,
        direction: p.direction,
        progress: Math.max(0, Math.min(1, (t - p.start) / (p.end - p.start))),
        tex: p.tex,
        req: p.req,
        tone: p.tone,
      }),
    );

    const activeProcessCount =
      (api.active ? 1 : 0) + (core.active ? 1 : 0) + (worker.active ? 1 : 0);
    const gpuBusyMs = overlapSpan(4, 28, t);
    const gpuBubbleMs = 0;
    const completedSteps = t >= 28 ? 3 : t >= 20 ? 2 : t >= 12 ? 1 : 0;

    let formulaTex =
      'T_{\\text{step}} = \\max(T_{\\text{sched}},\\; T_{\\text{gpu}}) = 8\\text{ ms}';
    let caption =
      'V1 三层进程各自在独立事件循环推进：APIServer 与 EngineCore 的分词、调度、SSE 耗时完全被 8 ms GPU 前向掩盖，稳态步间零气泡。';

    if (t < 4) {
      formulaTex =
        't < 4\\text{ ms}:\\; T_{\\text{tok}}(3)+T_{\\text{sched}}(1) \\to \\text{启动首步 Req A}';
      caption = `冷启前导窗口（$t = ${t.toFixed(1)}\\text{ ms}$）：Req A 正在 APIServer 分词并经 ZMQ IPC / shm_mq 进入 Worker，这是唯一一次前端等待。`;
    } else if (t >= 8 && t < 12) {
      formulaTex =
        '\\text{Worker}(\\text{Req A}) \\parallel (\\text{API}_{\\text{tok}} + \\text{Core}_{\\text{sched}})_{\\text{Req B}}';
      caption = `并发掩盖窗口（$t = ${t.toFixed(1)}\\text{ ms}$）：GPU 仍在计算 Req A 时，APIServer 分词与 EngineCore 调度已同步推进 Req B。`;
    } else if (t >= 12 && t < 14) {
      formulaTex =
        '\\text{Worker}(\\text{Req B}) \\parallel \\text{API}_{\\text{SSE}}(\\text{Req A}) \\implies \\text{GPU 零停顿}';
      caption = `关键异步对照（$t = ${t.toFixed(1)}\\text{ ms}$）：Req A 刚产出的 token 交由 Frontend 异步做 $2\\text{ ms}$ SSE 解码，同瞬间 Worker 已零停顿算上 Req B。`;
    } else if (t >= 16 && t < 22) {
      formulaTex =
        '\\text{稳态步进 } T_{\\text{step}} = 8\\text{ ms},\\quad \\text{单步跨进程同步等待} = 0\\text{ ms}';
      caption = `稳态满载流水（$t = ${t.toFixed(1)}\\text{ ms}$）：Worker 连续无缝切换 Req B 与 Req C，分词与 SSE 均在 GPU 阴影下完成，算力利用率达 100%。`;
    }

    return {
      t,
      mode,
      api,
      core,
      worker,
      packets,
      activeProcessCount,
      workerBubble: false,
      gpuBusyMs,
      gpuBubbleMs,
      completedSteps,
      formulaTex,
      caption,
    };
  }

  // Single-process synchronous blocking model (14 ms/step: 3 + 1 + 8 + 2)
  const stepIdx = t < 14 ? 0 : 1;
  const reqLabel = stepIdx === 0 ? 'Req A' : 'Req B';
  const localT = t - stepIdx * 14;

  let api: ProcessSnapshot;
  let core: ProcessSnapshot;
  let worker: ProcessSnapshot;
  let workerBubble = true;
  let packets: PacketFlight[] = [];

  if (localT < 3) {
    const progress = localT / 3;
    api = {
      id: 'api',
      active: true,
      bubble: false,
      tone: 'active',
      reqTag: reqLabel,
      action: '主线程阻塞 BPE 分词',
      progress,
      tex: 'T_{\\text{tok}}=3\\text{ ms}',
    };
    core = {
      id: 'core',
      active: false,
      bubble: false,
      tone: 'neutral',
      reqTag: '同步挂起',
      action: '等待分词函数返回',
      progress: 0,
      tex: '\\text{阻塞中}',
    };
    worker = {
      id: 'worker',
      active: false,
      bubble: true,
      tone: 'error',
      reqTag: 'GPU 空泡',
      action: '空等 CPU 分词 (3 ms)',
      progress: 0,
      tex: '\\text{GPU 停顿}',
    };
  } else if (localT < 4) {
    const progress = localT - 3;
    api = {
      id: 'api',
      active: false,
      bubble: false,
      tone: 'neutral',
      reqTag: '线程占用',
      action: '主循环切入调度分支',
      progress: 0,
      tex: '\\text{阻塞中}',
    };
    core = {
      id: 'core',
      active: true,
      bubble: false,
      tone: 'done',
      reqTag: reqLabel,
      action: '主线程同步调度 (1 ms)',
      progress,
      tex: 'T_{\\text{sched}}=1\\text{ ms}',
    };
    worker = {
      id: 'worker',
      active: false,
      bubble: true,
      tone: 'error',
      reqTag: 'GPU 空泡',
      action: '空等 CPU 调度 (1 ms)',
      progress: 0,
      tex: '\\text{GPU 停顿}',
    };
    if (localT >= 3.35) {
      packets = [
        {
          id: `single-fwd-${stepIdx}`,
          bridge: 'shm',
          direction: 'fwd',
          progress: Math.min(1, (localT - 3.35) / 0.65),
          tex: '\\text{Launch}',
          req: reqLabel,
          tone: 'done',
        },
      ];
    }
  } else if (localT < 12) {
    const progress = (localT - 4) / 8;
    workerBubble = false;
    api = {
      id: 'api',
      active: false,
      bubble: false,
      tone: 'neutral',
      reqTag: 'HTTP 卡死',
      action: '主循环同步等 GPU 完成',
      progress: 0,
      tex: '\\text{无法接新请求}',
    };
    core = {
      id: 'core',
      active: false,
      bubble: false,
      tone: 'neutral',
      reqTag: '阻塞回读',
      action: '等待 CUDA / NPU 同步',
      progress: 0,
      tex: '\\text{Blocked}',
    };
    worker = {
      id: 'worker',
      active: true,
      bubble: false,
      tone: 'done',
      reqTag: reqLabel,
      action: 'GPU 前向计算 (8 ms)',
      progress,
      tex: 'T_{\\text{gpu}}=8\\text{ ms}',
    };
    if (localT >= 11.45) {
      packets = [
        {
          id: `single-ret-${stepIdx}`,
          bridge: 'shm',
          direction: 'ret',
          progress: Math.min(1, (localT - 11.45) / 0.55),
          tex: '9906',
          req: reqLabel,
          tone: 'done',
        },
      ];
    }
  } else {
    const progress = Math.min(1, (localT - 12) / 2);
    api = {
      id: 'api',
      active: true,
      bubble: false,
      tone: 'active',
      reqTag: reqLabel,
      action: '主线程阻塞 SSE 解码',
      progress,
      tex: 'T_{\\text{detok}}=2\\text{ ms}',
    };
    core = {
      id: 'core',
      active: false,
      bubble: false,
      tone: 'neutral',
      reqTag: '暂停调度',
      action: '须等 SSE 推完再拿 Req B',
      progress: 0,
      tex: '\\text{串行等待}',
    };
    worker = {
      id: 'worker',
      active: false,
      bubble: true,
      tone: 'error',
      reqTag: 'GPU 空泡',
      action: '空等 SSE 推流 (2 ms)',
      progress: 0,
      tex: '\\text{GPU 空转}',
    };
  }

  const gpuBusyMs = overlapSpan(4, 12, t) + overlapSpan(18, 26, t);
  const gpuBubbleMs = overlapSpan(12, 18, t) + overlapSpan(26, 28, t);
  const completedSteps = t >= 26 ? 2 : t >= 12 ? 1 : 0;

  let formulaTex =
    'T_{\\text{naive}} = 3 + 1 + 8 + 2 = 14\\text{ ms}\\;(\\text{每步 } 6\\text{ ms 空泡})';
  let caption = `单进程串行主循环（$t = ${t.toFixed(1)}\\text{ ms}$）：任一时刻仅有 1 个环节推进，其余全部挂起等待；$28\\text{ ms}$ 内仅完成 2 步。`;

  if (localT < 4 && stepIdx === 1) {
    formulaTex =
      't \\in [12, 18):\\; \\text{SSE}(2) + \\text{Tok}(3) + \\text{Sched}(1) = 6\\text{ ms 连续 GPU 空泡}';
    caption = `步间连续空泡（$t = ${t.toFixed(1)}\\text{ ms}$）：Worker 早已算完 Req A，却必须空转等待主线程同步做完 SSE、Req B 分词与调度后才能继续计算。`;
  } else if (localT >= 12) {
    formulaTex = 'T_{\\text{detok}} = 2\\text{ ms} \\implies \\text{GPU 进入步间空闲等待}';
    caption = `同步回压时刻（$t = ${t.toFixed(1)}\\text{ ms}$）：主线程正在解码推送 ${reqLabel} 的 SSE 流，GPU 被迫闲置；同等时刻 V1 的 GPU 早已开始下一条请求。`;
  } else if (localT >= 4 && localT < 12) {
    formulaTex = 'T_{\\text{gpu}} = 8\\text{ ms} \\implies \\text{Frontend 阻塞，无法提前分词}';
    caption = `前端阻塞时刻（$t = ${t.toFixed(1)}\\text{ ms}$）：Worker 虽在执行 ${reqLabel} 前向计算，但主线程完全挂起等待，无法提前分词下一条请求。`;
  }

  return {
    t,
    mode,
    api,
    core,
    worker,
    packets,
    activeProcessCount: 1,
    workerBubble,
    gpuBusyMs,
    gpuBubbleMs,
    completedSteps,
    formulaTex,
    caption,
  };
}

export function buildRequestLifecycleSteps(): Step<LifecycleStepState>[] {
  return [
    {
      label: 'BPE 分词',
      caption:
        'APIServer 在 renderer 线程池切出 $[15496, 2159, 44, 151645]$ 与 $16\\text{ B}$ 连续 int32 ndarray，事件循环继续服务其他连接，后端 GPU 仍在推进上一轮请求。',
      state: {
        phase: 'tokenize_pack',
        stepNum: 1,
        activeCol: 'api',
        direction: 'forward',
        formulaTex:
          '\\text{"Hello vLLM"} \\;\\xrightarrow{\\text{BPE}}\\;[15496, 2159, 44, 151645]\\;(16\\text{ B})',
        tone: 'active',
        singleCaption:
          '单进程串行模式下，主线程阻塞执行 $3\\text{ ms}$ BPE 分词并锁住事件循环，Worker 处于等待气泡。',
      },
    },
    {
      label: 'ZMQ 投递',
      caption:
        'AsyncMPClient 通过 zmq.ROUTER 发出 3 帧消息（ADD、msgspec 主体与 16 B 带外视图），EngineCoreProc 后台 input_thread 以 copy=False 零拷贝写入 input_queue。',
      state: {
        phase: 'ipc',
        stepNum: 2,
        activeCol: 'core',
        direction: 'forward',
        formulaTex:
          '\\text{ROUTER} \\;\\xrightarrow{\\text{copy=False}}\\; \\text{DEALER} \\;\\longrightarrow\\; \\text{input\\_queue}',
        packetTex: '16\\text{ B}',
        packetBridge: 'ipc_fwd',
        tone: 'active',
        singleCaption:
          '单进程模式虽免去跨进程 ZMQ 传输，但分词后仍须在主循环同步整理输入再进入调度。',
      },
    },
    {
      label: '调度配额',
      caption:
        'Scheduler 扣除 $4$ 点 token_budget 并由 KVCacheManager 分配物理块 $B_1$，随即通过 shm_broadcast 无锁写入共享内存环广播至 Worker 组。',
      state: {
        phase: 'schedule',
        stepNum: 3,
        activeCol: 'core',
        direction: 'forward',
        formulaTex:
          'T_{\\text{sched}}=1\\text{ ms},\\quad \\text{budget}: -4,\\quad \\text{block} \\leftarrow B_1',
        packetTex: '\\text{Sched}',
        packetBridge: 'shm_fwd',
        tone: 'done',
        singleCaption:
          '主线程串行执行 $1\\text{ ms}$ 调度决策并准备输入张量，累计已阻塞 GPU 计算流 $4\\text{ ms}$。',
      },
    },
    {
      label: 'GPU 前向',
      caption:
        'Worker 驱动 GPUModelRunner 执行 $50.625\\text{ GiB}$（$1/16$ 分片）前向计算与采样产出 token $9906$，经 response_mq 写回 output_queue；Frontend 与 Core 已并行处理下一批。',
      state: {
        phase: 'execute',
        stepNum: 4,
        activeCol: 'worker',
        direction: 'return',
        formulaTex:
          'M_{\\text{shard}} = \\frac{810\\text{ GiB}}{16} = 50.625\\text{ GiB},\\quad T_{\\text{gpu}} = 8\\text{ ms} \\Rightarrow [9906]',
        packetTex: '9906',
        packetBridge: 'shm_ret',
        tone: 'done',
        singleCaption:
          'Worker 同步执行 $8\\text{ ms}$ 前向计算并采样 token $9906$，期间 Frontend 事件循环完全挂起等待。',
      },
    },
    {
      label: 'SSE 输出',
      caption:
        'output_thread 经 zmq.PUSH 回传 $4\\text{ B}$ 标量 $9906$，DecodeStream 增量还原出 " world" 并经 SSE 推出；GPU 已无缝进入下一轮，稳态周期保持 $T_{\\text{step}} = 8\\text{ ms}$。',
      state: {
        phase: 'stream',
        stepNum: 5,
        activeCol: 'api',
        direction: 'return',
        formulaTex:
          '9906 \\;\\xrightarrow{\\text{PUSH 4 B}}\\; \\text{DecodeStream} \\;\\xrightarrow{\\text{SSE}}\\; \\text{" world"}',
        packetTex: '9906',
        packetBridge: 'ipc_ret',
        tone: 'active',
        singleCaption:
          '主线程再阻塞 $2\\text{ ms}$ 执行增量解码并输出 SSE，单步总周期拉长至 $14\\text{ ms}$，累计产生 $6\\text{ ms}$ GPU 停顿。',
      },
    },
  ];
}
