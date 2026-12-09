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

export interface RouteScheduleState {
  badge: string;
  tone: AnyTone;
  markerAt: number;
  lanes: readonly GanttLane[];
}

export interface DboMicrobatchStepState {
  stepIndex: number;
  formulaTex: string;
  routeA: RouteScheduleState;
  routeB: RouteScheduleState;
  gateResult: string;
  hideTarget: string;
  mhcStatus: string;
  graphContract: string;
}

const STEP_SPECS: readonly {
  label: string;
  caption: string;
  state: DboMicrobatchStepState;
}[] = [
  {
    label: '门禁校验与切片',
    caption:
      '非 Engram 模型启用 --enable-dbo 后，$T = 64$ 批量按中点切分为 Microbatch 0 与 Microbatch 1 并在 ready_barrier 会合。含 Engram 模型则被配置校验拦截，昇腾端在 check_and_update_config 将 enable_dbo 复位为 False。',
    state: {
      stepIndex: 0,
      formulaTex:
        '$T = 64 \\xrightarrow{\\text{use\\_ubatching}} uB_0[0{:}32] \\parallel uB_1[32{:}64]$',
      routeA: {
        badge: 'use_ubatching=True · 双线程就绪',
        tone: 'active',
        markerAt: 16,
        lanes: [
          {
            id: 'a-comp',
            title: 'compute_stream',
            subtitle: '线程 0 / 1 绑定',
            blocks: [
              { start: 0, dur: 16, label: '切片 + barrier', tone: 'active', active: true },
              { start: 16, dur: 84, label: '待唤醒执行', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'a-comm',
            title: 'comm_stream',
            subtitle: '预留 20 SM',
            blocks: [
              { start: 0, dur: 16, label: 'SM 切分就绪', tone: 'highlight', active: true },
              { start: 16, dur: 84, label: '等待 Dispatch', tone: 'neutral', kind: 'bubble' },
            ],
          },
        ],
      },
      routeB: {
        badge: '单批主线 · 禁用 DBO',
        tone: 'done',
        markerAt: 16,
        lanes: [
          {
            id: 'b-main',
            title: 'Main 主计算流',
            subtitle: '完整单批',
            blocks: [
              { start: 0, dur: 16, label: 'Embed + NgramHash', tone: 'done', active: true },
              { start: 16, dur: 84, label: '等待进入 Layer 0', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'b-pf',
            title: 'Prefetch 异步流',
            subtitle: 'ExternalEvent 预热',
            blocks: [
              { start: 0, dur: 16, label: 'prime 事件就绪', tone: 'active', active: true },
              { start: 16, dur: 84, label: '待发射 L1 查表', tone: 'neutral', kind: 'bubble' },
            ],
          },
        ],
      },
      gateResult: '非 Engram 开 DBO；Engram 禁切片',
      hideTarget: '准备阶段（按中点切分与哈希）',
      mhcStatus: '路线 A 已禁 mhc_stream',
      graphContract: 'FULL 图按静态桶预热',
    },
  },
  {
    label: '首微批发射与让渡',
    caption:
      '路线 A 由线程 0 在 compute_stream 算完 uB0 注意力与路由，记录事件后调 dbo_yield 切往 comm_stream 发射 uB0 Dispatch 并唤醒线程 1。路线 B 在第 0 层计算窗口向后台流发射 L1 主机表查表。',
    state: {
      stepIndex: 1,
      formulaTex:
        '$uB_0.\\text{Attn} \\;\\xrightarrow{\\text{dbo\\_yield}}\\; uB_0.\\text{Dispatch} \\parallel uB_1.\\text{Attn}$',
      routeA: {
        badge: '线程 0 → dbo_yield → 线程 1',
        tone: 'active',
        markerAt: 36,
        lanes: [
          {
            id: 'a-comp',
            title: 'compute_stream',
            subtitle: '线程 0 先行',
            blocks: [
              { start: 0, dur: 12, label: '切片', tone: 'active', dimmed: true },
              { start: 12, dur: 24, label: 'uB0 Attn', tone: 'active', active: true },
              { start: 36, dur: 64, label: 'uB1 待接管', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'a-comm',
            title: 'comm_stream',
            subtitle: 'Dispatch 启动',
            blocks: [
              { start: 0, dur: 36, label: '空闲', tone: 'neutral', kind: 'bubble' },
              { start: 36, dur: 22, label: 'uB0 Dispatch', tone: 'highlight', active: true },
              { start: 58, dur: 42, label: '后续通信', tone: 'neutral', kind: 'bubble' },
            ],
          },
        ],
      },
      routeB: {
        badge: 'Layer 0 掩盖 L1 H2D 查表',
        tone: 'done',
        markerAt: 40,
        lanes: [
          {
            id: 'b-main',
            title: 'Main 主计算流',
            subtitle: 'Layer 0 全批',
            blocks: [
              { start: 0, dur: 14, label: 'Hash', tone: 'done', dimmed: true },
              { start: 14, dur: 26, label: 'Layer 0 全层', tone: 'done', active: true },
              { start: 40, dur: 60, label: '后续层计算', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'b-pf',
            title: 'Prefetch 异步流',
            subtitle: 'Host UVA / HIXL',
            blocks: [
              { start: 0, dur: 14, label: '触发', tone: 'active', dimmed: true },
              { start: 14, dur: 22, label: 'L1 Host 查表', tone: 'highlight', active: true },
              { start: 36, dur: 6, label: 'E1', tone: 'active', active: true },
              { start: 42, dur: 58, label: 'L14 待排队', tone: 'neutral', kind: 'bubble' },
            ],
          },
        ],
      },
      gateResult: '路线 A 线程让渡；路线 B 跨流异步',
      hideTarget: 'uB0 Dispatch vs L1 H2D 查表',
      mhcStatus: '路线 A 禁并发防票据冲突',
      graphContract: '禁用 PIECEWISE 分段图',
    },
  },
  {
    label: '双微批交错掩盖',
    caption:
      '路线 A 线程 1 在 compute_stream 算 uB1 注意力掩盖 uB0 Dispatch，再次让渡后线程 0 执行 uB0 MoE GEMM 掩盖 uB1 Dispatch。路线 B 在 L1 等待 E1 就绪，拆开 mhc_post_tilelang 注入记忆并排队 L14 查表。',
    state: {
      stepIndex: 2,
      formulaTex:
        '$T_{\\text{overlap}} = \\max(T_{\\text{MoE}}(uB_0),\\; T_{\\text{Dispatch}}(uB_1))$',
      routeA: {
        badge: '计算与 EP Dispatch 双向掩盖',
        tone: 'active',
        markerAt: 64,
        lanes: [
          {
            id: 'a-comp',
            title: 'compute_stream',
            subtitle: 'total_sms - 20',
            blocks: [
              { start: 0, dur: 10, label: '切', tone: 'active', dimmed: true },
              { start: 10, dur: 18, label: 'uB0 Attn', tone: 'active', dimmed: true },
              { start: 28, dur: 18, label: 'uB1 Attn', tone: 'active', active: true },
              { start: 46, dur: 20, label: 'uB0 MoE GEMM', tone: 'done', active: true },
              { start: 66, dur: 34, label: 'uB1 MoE 待运行', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'a-comm',
            title: 'comm_stream',
            subtitle: 'VLLM_DBO_COMM_SMS=20',
            blocks: [
              { start: 0, dur: 28, label: '等待', tone: 'neutral', kind: 'bubble' },
              { start: 28, dur: 18, label: 'uB0 Dispatch', tone: 'highlight', active: true },
              { start: 46, dur: 20, label: 'uB1 Dispatch', tone: 'highlight', active: true },
              { start: 66, dur: 34, label: 'Combine 待发', tone: 'neutral', kind: 'bubble' },
            ],
          },
        ],
      },
      routeB: {
        badge: 'L1 wait_lookup 注入与 L14 排队',
        tone: 'done',
        markerAt: 62,
        lanes: [
          {
            id: 'b-main',
            title: 'Main 主计算流',
            subtitle: 'L1 门控注入',
            blocks: [
              { start: 0, dur: 12, label: 'Hash', tone: 'done', dimmed: true },
              { start: 12, dur: 24, label: 'Layer 0', tone: 'done', dimmed: true },
              { start: 36, dur: 14, label: 'wait+L1 注入', tone: 'active', active: true },
              { start: 50, dur: 28, label: 'L1–L13 推进', tone: 'done', active: true },
              { start: 78, dur: 22, label: 'L14 待汇合', tone: 'neutral', kind: 'bubble' },
            ],
          },
          {
            id: 'b-pf',
            title: 'Prefetch 异步流',
            subtitle: '同流串行排队',
            blocks: [
              { start: 12, dur: 20, label: 'L1 查表', tone: 'highlight', dimmed: true },
              { start: 32, dur: 4, label: 'E1', tone: 'active', dimmed: true },
              { start: 50, dur: 24, label: 'L14 Host 查表', tone: 'highlight', active: true },
              { start: 74, dur: 4, label: 'E14', tone: 'active', active: true },
            ],
          },
        ],
      },
      gateResult: '双流并发中（零 CPU 阻塞）',
      hideTarget: 'uB1 Dispatch vs L14 H2D 查表',
      mhcStatus: '路线 B 单批允许副流重叠',
      graphContract: 'SM 配额硬切防争抢',
    },
  },
  {
    label: '尾段回传与后层注入',
    caption:
      '路线 A 切到 Combine 阶段：线程 0 发起 uB0 Combine 时由线程 1 运行 uB1 MoE GEMM 掩盖，随后 uB1 Combine 与下一层 uB0 注意力交叠。路线 B 在 L1–L13 窗口掩盖 L14 查表并在 E14 汇合注入。',
    state: {
      stepIndex: 3,
      formulaTex:
        '$uB_0.\\text{Combine} \\parallel uB_1.\\text{MoE} \\;\\longrightarrow\\; uB_1.\\text{Combine} \\parallel uB_0.\\text{Next}$',
      routeA: {
        badge: 'Combine 通信与 uB1 MoE 重叠',
        tone: 'active',
        markerAt: 88,
        lanes: [
          {
            id: 'a-comp',
            title: 'compute_stream',
            subtitle: '线程 1 → 线程 0',
            blocks: [
              { start: 0, dur: 46, label: '前序 Attn + uB0 MoE', tone: 'active', dimmed: true },
              { start: 46, dur: 18, label: 'uB0 MoE', tone: 'done', dimmed: true },
              { start: 64, dur: 20, label: 'uB1 MoE GEMM', tone: 'done', active: true },
              { start: 84, dur: 16, label: '下层 uB0 Attn', tone: 'active', active: true },
            ],
          },
          {
            id: 'a-comm',
            title: 'comm_stream',
            subtitle: 'Combine 回传',
            blocks: [
              { start: 28, dur: 36, label: 'Dispatch', tone: 'highlight', dimmed: true },
              { start: 64, dur: 20, label: 'uB0 Combine', tone: 'highlight', active: true },
              { start: 84, dur: 16, label: 'uB1 Combine', tone: 'highlight', active: true },
            ],
          },
        ],
      },
      routeB: {
        badge: 'E14 汇合与 L14 门控注入',
        tone: 'done',
        markerAt: 90,
        lanes: [
          {
            id: 'b-main',
            title: 'Main 主计算流',
            subtitle: 'L14 注入 + CED',
            blocks: [
              { start: 0, dur: 50, label: 'Hash + L0 + L1', tone: 'done', dimmed: true },
              { start: 50, dur: 26, label: 'L1–L13 窗口', tone: 'done', dimmed: true },
              { start: 76, dur: 14, label: 'wait+L14 注入', tone: 'active', active: true },
              { start: 90, dur: 10, label: '尾部重放', tone: 'done', active: true },
            ],
          },
          {
            id: 'b-pf',
            title: 'Prefetch 异步流',
            subtitle: '事件复位防死锁',
            blocks: [
              { start: 50, dur: 22, label: 'L14 Host 查表', tone: 'highlight', dimmed: true },
              { start: 72, dur: 4, label: 'E14', tone: 'active', active: true },
              { start: 76, dur: 24, label: 'retire_engram_lookups', tone: 'done', active: true },
            ],
          },
        ],
      },
      gateResult: '全层重叠掩盖完成',
      hideTarget: 'Combine 回传 vs L14 门控汇合',
      mhcStatus: '路线 B 末尾恢复 hc_collapse',
      graphContract: 'ExternalEvent wait 后立即 reset',
    },
  },
  {
    label: '输出汇合与图契约',
    caption:
      '路线 A 通过 merge_ubatch_outputs 沿 token 维拼回双微批结果，并限制仅在 FULL 图或 Eager 下运行，严禁 PIECEWISE 分段图。路线 B 按 padded_tokens 复位事件桶，并通过 engram_valid_token_count 屏蔽无效填充位。',
    state: {
      stepIndex: 4,
      formulaTex:
        '$Y = \\text{concat}(Y_{uB_0}, Y_{uB_1}) \\;\\text{vs}\\; Y_{\\text{single}}[0{:}T_{\\text{valid}}]$',
      routeA: {
        badge: 'merge_ubatch_outputs · 仅 FULL / NONE',
        tone: 'active',
        markerAt: 100,
        lanes: [
          {
            id: 'a-comp',
            title: 'compute_stream',
            subtitle: '图重放免多线程',
            blocks: [
              { start: 0, dur: 82, label: 'uB0 / uB1 全层重放', tone: 'active' },
              { start: 82, dur: 18, label: 'merge 拼回 [T,d]', tone: 'done', active: true },
            ],
          },
          {
            id: 'a-comm',
            title: 'comm_stream',
            subtitle: 'Pure TP 切 AllReduce',
            blocks: [
              { start: 22, dur: 60, label: 'EP Combine / TP AllReduce', tone: 'highlight' },
              { start: 82, dur: 18, label: '恢复 total_sms', tone: 'done', active: true },
            ],
          },
        ],
      },
      routeB: {
        badge: '有效槽位隔离 · 尾段 CED 重放',
        tone: 'done',
        markerAt: 100,
        lanes: [
          {
            id: 'b-main',
            title: 'Main 主计算流',
            subtitle: '固定地址缓冲',
            blocks: [
              { start: 0, dur: 80, label: '全批 L0..CED 尾段', tone: 'done' },
              { start: 80, dur: 20, label: 'hc_collapse + MTP', tone: 'done', active: true },
            ],
          },
          {
            id: 'b-pf',
            title: 'Prefetch 异步流',
            subtitle: 'engram_valid_token_count',
            blocks: [
              { start: 12, dur: 62, label: 'L1 / L14 固定地址写入', tone: 'highlight' },
              { start: 74, dur: 26, label: '屏蔽填充位与空闲 DP', tone: 'active', active: true },
            ],
          },
        ],
      },
      gateResult: '两路线各自封闭收敛',
      hideTarget: '静态图重放无 CPU 同步开销',
      mhcStatus: '路线 A 禁 mhc_stream 保持不变',
      graphContract: 'A: FULL；B: FULL / 昇腾专用算子',
    },
  },
];

export function buildDboMicrobatchSteps(): Step<DboMicrobatchStepState>[] {
  assertMaxHues(['active', 'highlight', 'done']);
  return STEP_SPECS.map((spec) => ({
    label: spec.label,
    caption: spec.caption,
    state: spec.state,
  }));
}
