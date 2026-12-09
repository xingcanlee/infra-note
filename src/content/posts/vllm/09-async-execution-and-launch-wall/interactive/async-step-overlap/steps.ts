import type { Step } from '@/interactive/kit';
import { assertMaxHues, type AnyTone } from '@/interactive/kit';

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

export interface PipelineScheduleState {
  badge: string;
  tone: AnyTone;
  markerAt: number;
  lanes: readonly GanttLane[];
}

export interface AsyncStepOverlapStepState {
  stepIndex: number;
  formulaTex: string;
  syncPath: PipelineScheduleState;
  asyncPath: PipelineScheduleState;
  queueDepth: string;
  placeholderCount: string;
  d2hSyncState: string;
  gateStatus: string;
}

const STEP_SPECS: readonly {
  label: string;
  caption: string;
  state: AsyncStepOverlapStepState;
}[] = [
  {
    label: '首步发射与占位',
    caption:
      '同步步进调用 step() 后直接阻塞在 future.result() 等待设备算完 Step $n$。异步流水启用 step_with_batch_queue 且队列深度设为 $2$，发出 Step $n$ 后立刻给占位计数 num_output_placeholders 加 $1$ 并将 Draft 槽位预填为 $-1$，紧接着规划 Step $n+1$。',
    state: {
      stepIndex: 0,
      formulaTex:
        '$\\text{batch\\_queue\\_size} = \\text{pp} + \\text{depth} - 1 = 2,\\quad \\text{placeholder}_{n+1} \\leftarrow -1$',
      syncPath: {
        badge: 'EngineCore.step · 阻塞等待回读',
        tone: 'highlight',
        markerAt: 22,
        lanes: [
          {
            id: 'sync-cpu',
            title: 'CPU 调度',
            subtitle: 'step() 主线程',
            blocks: [
              { start: 0, dur: 14, label: '调度+发射 n', tone: 'active', active: true },
              {
                start: 14,
                dur: 34,
                label: 'future.result() 阻塞',
                tone: 'neutral',
                kind: 'bubble',
              },
              { start: 48, dur: 52, label: '后续轮次推迟', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'sync-gpu',
            title: 'GPU 执行',
            subtitle: 'main_stream',
            blocks: [
              { start: 0, dur: 14, label: '空闲', tone: 'neutral', kind: 'bubble' },
              { start: 14, dur: 28, label: 'Step n 前向与采样', tone: 'done', active: true },
              { start: 42, dur: 58, label: '等待下一轮调度', tone: 'neutral', kind: 'bubble' },
            ],
          },
        ],
      },
      asyncPath: {
        badge: 'step_with_batch_queue · 预填占位入队',
        tone: 'done',
        markerAt: 24,
        lanes: [
          {
            id: 'async-cpu',
            title: 'CPU 调度',
            subtitle: 'batch_queue 深度 2',
            blocks: [
              { start: 0, dur: 14, label: '调度+发射 n', tone: 'active', active: true },
              { start: 14, dur: 14, label: '占位 -1 · 调度 n+1', tone: 'highlight', active: true },
              { start: 28, dur: 72, label: '待收队首结果', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'async-gpu',
            title: 'GPU 主流',
            subtitle: 'main_stream',
            blocks: [
              { start: 0, dur: 14, label: '空闲', tone: 'neutral', kind: 'bubble' },
              { start: 14, dur: 28, label: 'Step n 前向与采样', tone: 'done', active: true },
              { start: 42, dur: 58, label: '队列续接区', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'async-copy',
            title: 'D2H 拷贝流',
            subtitle: 'copy_stream',
            blocks: [
              { start: 0, dur: 42, label: '待 wait_stream(main)', tone: 'neutral', kind: 'bubble' },
              { start: 42, dur: 58, label: '异步拷贝窗', tone: 'neutral', kind: 'bubble' },
            ],
          },
        ],
      },
      queueDepth: '1 / 2 在途',
      placeholderCount: '占位 +1（含 -1 槽）',
      d2hSyncState: '尚未阻塞同步',
      gateStatus: '正常异步入队',
    },
  },
  {
    label: '跨步重叠与异步拷贝',
    caption:
      '同步路径在 Step $n$ 结束时等待异步拷贝事件同步完成并更新统计状态，才开始规划 Step $n+1$，导致计算流出现明显气泡。异步路径由 CPU 在 Step $n$ 计算窗口内完成 Step $n+1$ 入队，并在采样后立刻切到 copy_stream 异步拷贝结果并记录 copy_event。',
    state: {
      stepIndex: 1,
      formulaTex:
        '$T_{\\text{sched}}(n+1) \\subseteq T_{\\text{gpu}}(n),\\quad \\text{copy\\_stream.wait\\_stream}(\\text{main\\_stream})$',
      syncPath: {
        badge: '步间气泡 · 更新状态后再规划',
        tone: 'highlight',
        markerAt: 48,
        lanes: [
          {
            id: 'sync-cpu',
            title: 'CPU 调度',
            subtitle: '串行停顿',
            blocks: [
              { start: 0, dur: 14, label: '发射 n', tone: 'active', dimmed: true },
              { start: 14, dur: 28, label: '阻塞等待 n', tone: 'neutral', kind: 'bubble' },
              { start: 42, dur: 10, label: '同步 D2H+更新', tone: 'highlight', active: true },
              { start: 52, dur: 14, label: '调度+发射 n+1', tone: 'active', active: true },
            ],
          },
          {
            id: 'sync-gpu',
            title: 'GPU 执行',
            subtitle: '步间出现空窗',
            blocks: [
              { start: 14, dur: 28, label: 'Step n', tone: 'done', dimmed: true },
              { start: 42, dur: 24, label: '气泡空等 24%', tone: 'neutral', kind: 'bubble' },
              { start: 66, dur: 28, label: 'Step n+1 待跑', tone: 'done', active: true },
            ],
          },
        ],
      },
      asyncPath: {
        badge: 'CPU 掩盖入队 · copy_stream 启动 D2H',
        tone: 'done',
        markerAt: 42,
        lanes: [
          {
            id: 'async-cpu',
            title: 'CPU 调度',
            subtitle: '双流并发',
            blocks: [
              { start: 0, dur: 14, label: '发射 n', tone: 'active', dimmed: true },
              { start: 14, dur: 14, label: '调度+发射 n+1', tone: 'active', active: true },
              { start: 28, dur: 14, label: '等待队满或空闲', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'async-gpu',
            title: 'GPU 主流',
            subtitle: '无缝衔接准备就绪',
            blocks: [
              { start: 14, dur: 28, label: 'Step n（含 postprocess）', tone: 'done', active: true },
              { start: 42, dur: 28, label: 'Step n+1 队列待发', tone: 'done', active: true },
            ],
          },
          {
            id: 'async-copy',
            title: 'D2H 拷贝流',
            subtitle: 'copy_event.record',
            blocks: [
              { start: 36, dur: 12, label: 'Step n D2H 拷贝', tone: 'highlight', active: true },
              { start: 48, dur: 52, label: '不阻塞主流继续', tone: 'neutral', kind: 'bubble' },
            ],
          },
        ],
      },
      queueDepth: '2 / 2 满队列',
      placeholderCount: 'Step n+1 携带占位',
      d2hSyncState: 'copy_stream 后台搬运',
      gateStatus: 'CPU 调度完全掩盖',
    },
  },
  {
    label: '显存原地衔接',
    caption:
      'Step $n$ 结束前在主计算流运行 postprocess_sampled，将真实采样结果原地写入显存缓冲 last_sampled_tokens。紧接着 Step $n+1$ 在同一主计算流上运行 combine_sampled_and_draft_tokens 直接从显存读回该结果填平占位，主计算流与 D2H 拷贝零同步互不打断。',
    state: {
      stepIndex: 2,
      formulaTex:
        '$\\text{last\\_sampled\\_tokens}[r] \\xrightarrow{\\text{HBM 同流直读}} \\text{input\\_ids}_{n+1}$',
      syncPath: {
        badge: '串行推进 · Step n+1 滞后启动',
        tone: 'highlight',
        markerAt: 70,
        lanes: [
          {
            id: 'sync-cpu',
            title: 'CPU 调度',
            subtitle: '已耗 24% 等回读',
            blocks: [
              { start: 0, dur: 42, label: '发射与等 n', tone: 'active', dimmed: true },
              { start: 42, dur: 24, label: '更新并发射 n+1', tone: 'active', dimmed: true },
              { start: 66, dur: 30, label: '再次阻塞等 n+1', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'sync-gpu',
            title: 'GPU 执行',
            subtitle: '总耗时拉长',
            blocks: [
              { start: 14, dur: 28, label: 'Step n', tone: 'done', dimmed: true },
              { start: 42, dur: 24, label: '气泡', tone: 'neutral', kind: 'bubble' },
              { start: 66, dur: 28, label: 'Step n+1 前向', tone: 'done', active: true },
            ],
          },
        ],
      },
      asyncPath: {
        badge: 'HBM 原地交接 · 主流零气泡',
        tone: 'done',
        markerAt: 58,
        lanes: [
          {
            id: 'async-cpu',
            title: 'CPU 调度',
            subtitle: '后台收队首输出',
            blocks: [
              { start: 0, dur: 28, label: '发射 n 与 n+1', tone: 'active', dimmed: true },
              { start: 48, dur: 12, label: 'get_output(n)', tone: 'highlight', active: true },
              { start: 60, dur: 14, label: '调度+发射 n+2', tone: 'active', active: true },
            ],
          },
          {
            id: 'async-gpu',
            title: 'GPU 主流',
            subtitle: '同流 FIFO 保可见性',
            blocks: [
              { start: 14, dur: 28, label: 'Step n 写入 HBM', tone: 'done', dimmed: true },
              { start: 42, dur: 28, label: 'Step n+1 HBM 直读', tone: 'done', active: true },
              { start: 70, dur: 28, label: 'Step n+2 待接', tone: 'done', active: true },
            ],
          },
          {
            id: 'async-copy',
            title: 'D2H 拷贝流',
            subtitle: 'copy_event 分步记录',
            blocks: [
              { start: 36, dur: 12, label: 'n D2H 完成', tone: 'highlight', dimmed: true },
              { start: 64, dur: 12, label: 'n+1 D2H 拷贝', tone: 'highlight', active: true },
            ],
          },
        ],
      },
      queueDepth: '弹 1 补 1 · 稳态',
      placeholderCount: 'HBM 实值替换 -1',
      d2hSyncState: 'Step n 的 copy_event 已就绪',
      gateStatus: '主流零同步直连',
    },
  },
  {
    label: '队列满载与后置兑现',
    caption:
      '当 batch_queue 达到深度上限 $2$ 时，step_with_batch_queue 弹出最早的 Step $n$，调用 get_output() 完成 copy_event.synchronize() 并裁剪返回给客户端。此时 Step $n+1$ 的 D2H 拷贝已提前与 Step $n+2$ 规划重叠，真正实现每步仅隐藏一轮主机与拷贝延迟。',
    state: {
      stepIndex: 3,
      formulaTex:
        '$\\text{pop}(n) \\Rightarrow \\text{copy\\_event}_n.\\text{synchronize}() \\Rightarrow \\text{placeholder} - 1$',
      syncPath: {
        badge: '两步累计气泡 · CPU 与 GPU 轮流空等',
        tone: 'highlight',
        markerAt: 94,
        lanes: [
          {
            id: 'sync-cpu',
            title: 'CPU 调度',
            subtitle: '每步重复停顿',
            blocks: [
              { start: 0, dur: 66, label: '两轮串行调度与阻塞', tone: 'active', dimmed: true },
              { start: 66, dur: 28, label: '阻塞等 n+1', tone: 'neutral', kind: 'bubble' },
              { start: 94, dur: 6, label: '同步 n+1', tone: 'highlight', active: true },
            ],
          },
          {
            id: 'sync-gpu',
            title: 'GPU 执行',
            subtitle: '仅完成 2 步',
            blocks: [
              { start: 14, dur: 28, label: 'Step n', tone: 'done', dimmed: true },
              { start: 42, dur: 24, label: '气泡', tone: 'neutral', kind: 'bubble' },
              { start: 66, dur: 28, label: 'Step n+1', tone: 'done', dimmed: true },
            ],
          },
        ],
      },
      asyncPath: {
        badge: '三步稳态满载 · 气泡完全消除',
        tone: 'done',
        markerAt: 86,
        lanes: [
          {
            id: 'async-cpu',
            title: 'CPU 调度',
            subtitle: '弹旧填新',
            blocks: [
              { start: 0, dur: 28, label: '发射 n 与 n+1', tone: 'active', dimmed: true },
              { start: 48, dur: 26, label: '兑现 n · 发射 n+2', tone: 'active', dimmed: true },
              { start: 74, dur: 12, label: 'get_output(n+1)', tone: 'highlight', active: true },
              { start: 86, dur: 14, label: '更新+发射 n+3', tone: 'active', active: true },
            ],
          },
          {
            id: 'async-gpu',
            title: 'GPU 主流',
            subtitle: '连续满载执行',
            blocks: [
              { start: 14, dur: 28, label: 'Step n', tone: 'done', dimmed: true },
              { start: 42, dur: 28, label: 'Step n+1', tone: 'done', dimmed: true },
              { start: 70, dur: 28, label: 'Step n+2 全速运行', tone: 'done', active: true },
            ],
          },
          {
            id: 'async-copy',
            title: 'D2H 拷贝流',
            subtitle: '提前就绪免等',
            blocks: [
              { start: 36, dur: 12, label: 'n D2H', tone: 'highlight', dimmed: true },
              { start: 64, dur: 12, label: 'n+1 D2H 完成', tone: 'highlight', active: true },
              { start: 92, dur: 8, label: 'n+2 D2H', tone: 'highlight', active: true },
            ],
          },
        ],
      },
      queueDepth: '2 / 2 稳态流水',
      placeholderCount: '回收 1 归零或续接',
      d2hSyncState: '命中已就绪事件',
      gateStatus: '吞吐打满无气泡',
    },
  },
  {
    label: '结构化输出门控退化',
    caption:
      '当批次包含结构化输出请求且存在未兑现占位（pending_structured_output_tokens 为 True）时，状态机无法在不知真实 token 的情况下计算语法位掩码。step_with_batch_queue 只提交前向执行，将采样推迟到 deferred_step，直到共享请求的在途批全部清空后才取回 Draft 算掩码并采样。',
    state: {
      stepIndex: 4,
      formulaTex:
        '$\\text{pending\\_so} \\land \\text{shares\\_reqs} \\implies \\text{defer } \\text{sample\\_tokens}(n+2)$',
      syncPath: {
        badge: '天然同步 · 无需额外推迟',
        tone: 'active',
        markerAt: 66,
        lanes: [
          {
            id: 'sync-cpu',
            title: 'CPU 调度',
            subtitle: '步步确权',
            blocks: [
              { start: 0, dur: 42, label: 'Step n+1 同步完', tone: 'active', dimmed: true },
              { start: 42, dur: 14, label: '更新语法 FSM + 掩码', tone: 'active', active: true },
              { start: 56, dur: 44, label: '发射 Step n+2', tone: 'done', active: true },
            ],
          },
          {
            id: 'sync-gpu',
            title: 'GPU 执行',
            subtitle: '常规串行节拍',
            blocks: [
              { start: 14, dur: 28, label: 'Step n+1', tone: 'done', dimmed: true },
              { start: 42, dur: 14, label: '等 CPU 算掩码', tone: 'neutral', kind: 'bubble' },
              { start: 56, dur: 28, label: 'Step n+2（含掩码）', tone: 'done', active: true },
            ],
          },
        ],
      },
      asyncPath: {
        badge: 'deferred_step 门控 · 退化等待上轮真实 token',
        tone: 'highlight',
        markerAt: 64,
        lanes: [
          {
            id: 'async-cpu',
            title: 'CPU 调度',
            subtitle: '清空共享请求',
            blocks: [
              { start: 0, dur: 14, label: '发射前向 n+2', tone: 'active', active: true },
              { start: 14, dur: 26, label: '挂起 deferred_step', tone: 'highlight', active: true },
              {
                start: 40,
                dur: 18,
                label: 'pop n+1 · 算 FSM 掩码',
                tone: 'highlight',
                active: true,
              },
              { start: 58, dur: 14, label: '补发 sample_tokens', tone: 'active', active: true },
            ],
          },
          {
            id: 'async-gpu',
            title: 'GPU 主流',
            subtitle: '前向先跑 · 采样等待',
            blocks: [
              { start: 14, dur: 28, label: 'Step n+1', tone: 'done', dimmed: true },
              { start: 42, dur: 18, label: 'Step n+2 前向', tone: 'done', active: true },
              { start: 60, dur: 12, label: '等掩码气泡', tone: 'neutral', kind: 'bubble' },
              { start: 72, dur: 16, label: '采样 n+2', tone: 'done', active: true },
            ],
          },
          {
            id: 'async-copy',
            title: 'D2H 拷贝流',
            subtitle: '回传供语法校验',
            blocks: [
              { start: 34, dur: 10, label: 'n+1 真实 token', tone: 'highlight', active: true },
              { start: 44, dur: 14, label: 'take_draft_ids', tone: 'highlight', active: true },
            ],
          },
        ],
      },
      queueDepth: '1 在途 + 1 deferred',
      placeholderCount: '等待实值推进语法',
      d2hSyncState: '强制兑现前置 D2H',
      gateStatus: '语法/投机门控退化',
    },
  },
];

assertMaxHues(
  STEP_SPECS.flatMap((s) => [
    s.state.syncPath.tone,
    s.state.asyncPath.tone,
    ...s.state.syncPath.lanes.flatMap((l) => l.blocks.map((b) => b.tone)),
    ...s.state.asyncPath.lanes.flatMap((l) => l.blocks.map((b) => b.tone)),
  ]),
);

export function buildAsyncStepOverlapSteps(): Step<AsyncStepOverlapStepState>[] {
  return STEP_SPECS.map((spec) => ({
    label: spec.label,
    caption: spec.caption,
    state: spec.state,
  }));
}
