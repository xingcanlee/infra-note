import type { Step, Tone } from 'astro-wisp/explainers';

export type LifecyclePhase = 'tokenize_pack' | 'ipc' | 'schedule' | 'execute' | 'stream';
export type ModeKey = 'v1' | 'single';

export interface LifecycleStepState {
  phase: LifecyclePhase;
  stepNum: number;
  activeCol: 'api' | 'core' | 'worker';
  direction: 'forward' | 'return';
  formulaTex: string;
  packetTex?: string;
  packetBridge?: 'ipc_fwd' | 'shm_fwd' | 'shm_ret' | 'ipc_ret';
  tone: Tone;
  singleCaption: string;
}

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
