import type { Step } from 'astro-wisp/explainers';
import { assertMaxHues, type SlotItem } from '@/explainers/kit';

export interface AclTaskUpdateState {
  stepIndex: number;
  formulaTex: string;
  slotStatusLabel: string;
  paramVersion: string;
  workspaceSummary: string;
  workspaceNeedKiB: number;
  workspaceCapKiB: number;
  condValue: number;
  condStatusLabel: string;
  eventPhaseLabel: string;
  contractNote: string;
  graphSlots: readonly SlotItem[];
  syncSlots: readonly SlotItem[];
  contractSlots: readonly SlotItem[];
}

export function buildAclTaskUpdateSteps(): Step<AclTaskUpdateState>[] {
  assertMaxHues(['active', 'highlight', 'done']);

  return [
    {
      label: '捕获态锁定基图',
      state: {
        stepIndex: 0,
        formulaTex:
          '$\\text{Capture}: \\; \\text{TaskGrp}(h_0, h_1) \\;\\&\\; \\text{ws}_{\\max} = 128\\text{ KiB},\\; \\text{seq}_{\\text{kv}} = [128, 256, 0, 0]$',
        slotStatusLabel: '基图已锁定 (2 个可更新槽位)',
        paramVersion: 'v0 (128, 256)',
        workspaceSummary: '64 / 128 KiB',
        workspaceNeedKiB: 64,
        workspaceCapKiB: 128,
        condValue: 1,
        condStatusLabel: 'devAddr_ = 1 (默认)',
        eventPhaseLabel: 'Wait + Reset 已埋点',
        contractNote: '捕获期固定图骨架与最大工作区指针，图内只登记可覆写任务索引。',
        graphSlots: [
          {
            id: 'slot-pre',
            label: '前驱算子：Norm + QKV',
            sublabel: '固定 SQE · 非 TaskGrp 静态节点',
            tone: 'neutral',
          },
          {
            id: 'slot-l0',
            label: 'L0 FIA 槽位 (handle h0)',
            sublabel: 'v0: seq_kv=[128, 256, 0, 0]',
            tone: 'active',
            active: true,
          },
          {
            id: 'slot-l1',
            label: 'L1 FIA 槽位 (handle h1)',
            sublabel: 'v0: seq_kv=[128, 256, 0, 0]',
            tone: 'active',
            active: true,
          },
          {
            id: 'slot-cond',
            label: 'CondTask：WHILE 分支节点',
            sublabel: 'SQE[0..2] · 绑定 8 B devAddr_',
            tone: 'neutral',
            dashed: true,
          },
        ],
        syncSlots: [
          {
            id: 'sync-upd',
            label: 'TaskUpdate 段',
            sublabel: '空闲 · taskIds 已登记 2 项',
            tone: 'neutral',
            dimmed: true,
          },
          {
            id: 'sync-evt',
            label: 'ExternalEvent 屏障',
            sublabel: '主图前方已插入 Wait + Reset',
            tone: 'active',
          },
        ],
        contractSlots: [
          {
            id: 'ctr-ws',
            label: 'Workspace 上限 128 KiB',
            sublabel: 'use_max_workspace=True 预留',
            tone: 'active',
          },
          {
            id: 'ctr-cond',
            label: 'CondHandle 8 B 条件字',
            sublabel: 'ASSIGN_DEFAULT = 1 已就绪',
            tone: 'neutral',
          },
        ],
      },
      caption:
        '捕获期在主图流依次埋入 ExternalEvent 等待与复位节点，再由 TaskGrpBegin/End 框住 L0 与 L1 的 FIA 算子生成句柄 $h_0, h_1$，同时按混合层最大需求锁定 128 KiB 工作区与默认条件字 1。',
    },
    {
      label: '并发更新流写入',
      state: {
        stepIndex: 1,
        formulaTex:
          '$\\text{update\\_stream}: \\; \\text{TaskUpdateBegin}(h_i) \\;\\longrightarrow\\; \\text{isUpdateSinkSqe}=1,\\; \\text{seq}_{\\text{kv}}=[132, 260, 0, 0]$',
        slotStatusLabel: '原地覆写 SQE (2 / 2 匹配)',
        paramVersion: 'v1 (132, 260)',
        workspaceSummary: '96 / 128 KiB',
        workspaceNeedKiB: 96,
        workspaceCapKiB: 128,
        condValue: 1,
        condStatusLabel: 'devAddr_ = 1 (H2D 复位)',
        eventPhaseLabel: '主图 Wait 挂起等待',
        contractNote: '非捕获 update_stream 重算 Host Tiling，并按 taskIndex 顺序原地覆写旧参数。',
        graphSlots: [
          {
            id: 'slot-pre',
            label: '前驱算子：Norm + QKV',
            sublabel: '继续沿固定描述符执行',
            tone: 'neutral',
          },
          {
            id: 'slot-l0',
            label: 'L0 FIA 槽位 (handle h0)',
            sublabel: '原地覆写 v1: [132, 260, 0, 0]',
            tone: 'highlight',
            active: true,
          },
          {
            id: 'slot-l1',
            label: 'L1 FIA 槽位 (handle h1)',
            sublabel: '原地覆写 v1: [132, 260, 0, 0]',
            tone: 'highlight',
            active: true,
          },
          {
            id: 'slot-cond',
            label: 'CondTask：WHILE 分支节点',
            sublabel: 'PreModelExecute 刷回默认值 1',
            tone: 'neutral',
          },
        ],
        syncSlots: [
          {
            id: 'sync-upd',
            label: 'TaskUpdateBegin/End',
            sublabel: 'updateTaskIndex = 2/2 · 覆写完成',
            tone: 'highlight',
            active: true,
          },
          {
            id: 'sync-evt',
            label: 'ExternalEvent 屏障',
            sublabel: '主图停在 Wait 处 · 防读到旧参数',
            tone: 'highlight',
          },
        ],
        contractSlots: [
          {
            id: 'ctr-ws',
            label: '新步需求 96 KiB',
            sublabel: '复用 128 KiB 固定地址，零重分配',
            tone: 'active',
          },
          {
            id: 'ctr-cond',
            label: 'CondHandle 复位=1',
            sublabel: '异步 H2D 防上轮 0 值串入本步',
            tone: 'neutral',
          },
        ],
      },
      caption:
        '下一轮 Decode 请求将长度推进到 $\\text{seq}_{\\text{kv}}=[132, 260]$；非捕获流进入 TaskUpdateBegin 后置位 isUpdateSinkSqe=1，逐项重算 Tiling 并原地更新 SQE，再由 TaskUpdateEnd 校验任务数完全匹配。',
    },
    {
      label: '影子流事件同步',
      state: {
        stepIndex: 2,
        formulaTex:
          '$\\text{update\\_stream} \\xrightarrow{\\text{event.record}} \\text{CaptureStream}: \\; \\text{Wait 放行} \\;\\rightarrow\\; \\text{Reset 清零}$',
        slotStatusLabel: '事件放行并自动复位',
        paramVersion: 'v1 (已对齐)',
        workspaceSummary: '96 / 128 KiB',
        workspaceNeedKiB: 96,
        workspaceCapKiB: 128,
        condValue: 1,
        condStatusLabel: 'devAddr_ = 1 (就绪)',
        eventPhaseLabel: 'Record 完成并 Reset',
        contractNote: '影子流跨过 Wait 后立即执行硬件 Reset，确保下一轮更新前不会误放行。',
        graphSlots: [
          {
            id: 'slot-pre',
            label: '前驱算子：Norm + QKV',
            sublabel: '输出写至固定中间张量',
            tone: 'neutral',
          },
          {
            id: 'slot-l0',
            label: 'L0 FIA 槽位 (handle h0)',
            sublabel: 'v1 参数可见 · 准备读取执行',
            tone: 'done',
          },
          {
            id: 'slot-l1',
            label: 'L1 FIA 槽位 (handle h1)',
            sublabel: 'v1 参数可见 · 准备读取执行',
            tone: 'done',
          },
          {
            id: 'slot-cond',
            label: 'CondTask：WHILE 分支节点',
            sublabel: '等待注意力层产出的判定字',
            tone: 'neutral',
          },
        ],
        syncSlots: [
          {
            id: 'sync-upd',
            label: 'TaskUpdateEnd 已封闭',
            sublabel: '释放 update_stream 进入下轮空闲',
            tone: 'done',
          },
          {
            id: 'sync-evt',
            label: 'Record -> Wait -> Reset',
            sublabel: '触发放行后立即清标志，无死锁',
            tone: 'done',
            active: true,
          },
        ],
        contractSlots: [
          {
            id: 'ctr-ws',
            label: 'Workspace 指针锁定',
            sublabel: 'weak_ref_tensors 托管于图内存池',
            tone: 'done',
          },
          {
            id: 'ctr-cond',
            label: 'CondHandle 可读写',
            sublabel: '设备地址常驻 HBM，零主机同步',
            tone: 'active',
          },
        ],
      },
      caption:
        '更新区间关闭后，update_stream 立即记录 ExternalEvent 信号放行主图；影子流跨过 Wait 屏障随即触发硬件 Reset 将标志位清零，既保证新 Tiling 对当前步可见，也避免第 $t+2$ 步提前越界执行。',
    },
    {
      label: '图内直接重放',
      state: {
        stepIndex: 3,
        formulaTex:
          '$\\text{Shadow Stream}: \\; \\text{Replay}(\\text{L0}_{v1},\\, \\text{L1}_{v1}) \\;\\&\\; \\text{CPU 往返} = 0$',
        slotStatusLabel: '图内直接重放 v1 分支参数',
        paramVersion: 'v1 (运行生效)',
        workspaceSummary: '96 / 128 KiB',
        workspaceNeedKiB: 96,
        workspaceCapKiB: 128,
        condValue: 1,
        condStatusLabel: 'devAddr_ = 1 (循环体执行)',
        eventPhaseLabel: 'Reset 完毕 · 隔离中',
        contractNote: '整张静态图沿原设备地址重放更新后的算子参数，无需重新捕获计算图。',
        graphSlots: [
          {
            id: 'slot-pre',
            label: '前驱算子：Norm + QKV',
            sublabel: '完成隐状态投影',
            tone: 'neutral',
          },
          {
            id: 'slot-l0',
            label: 'L0 FIA 槽位 (handle h0)',
            sublabel: '正在重放 v1: seq_kv=[132, 260]',
            tone: 'done',
            active: true,
          },
          {
            id: 'slot-l1',
            label: 'L1 FIA 槽位 (handle h1)',
            sublabel: '正在重放 v1: seq_kv=[132, 260]',
            tone: 'done',
            active: true,
          },
          {
            id: 'slot-cond',
            label: 'CondTask：WHILE 分支节点',
            sublabel: 'TS 固件读取 *devAddr_=1 激活子图',
            tone: 'active',
          },
        ],
        syncSlots: [
          {
            id: 'sync-upd',
            label: 'update_stream 待命',
            sublabel: '允许流水准备下步，受 Wait 约束',
            tone: 'neutral',
          },
          {
            id: 'sync-evt',
            label: 'ExternalEvent 已复位',
            sublabel: '屏障重新进入 armed 状态',
            tone: 'active',
          },
        ],
        contractSlots: [
          {
            id: 'ctr-ws',
            label: '实际读写 96 KiB',
            sublabel: '严格小于捕获上限 128 KiB',
            tone: 'done',
          },
          {
            id: 'ctr-cond',
            label: '共享 subModelNotify_',
            sublabel: '父流挂起等待子图结束通知',
            tone: 'active',
          },
        ],
      },
      caption:
        '硬件按更新后的描述符直接在影子流重放 L0 与 L1 注意力算子，随后由 TS 固件直接读取 8 字节条件字激活投机验证子图，父流在硬件 notify wait 处挂起等待，全程无 CPU 往返。',
    },
    {
      label: '契约校验与退出',
      state: {
        stepIndex: 4,
        formulaTex:
          '$\\text{ws}_{\\text{need}}=96\\text{ KiB} \\le 128\\text{ KiB},\\; *\\text{devAddr\\_} = 1 \\to 0 \\;(\\text{WHILE 退出})$',
        slotStatusLabel: '契约通过 · 循环安全退出',
        paramVersion: 'v1 (本步提交)',
        workspaceSummary: '96 <= 128 KiB',
        workspaceNeedKiB: 96,
        workspaceCapKiB: 128,
        condValue: 0,
        condStatusLabel: 'devAddr_ = 0 (WHILE 退出)',
        eventPhaseLabel: '准备下一轮 Update',
        contractNote: '工作区容量裕量充足且条件字在设备侧置 0，安全退出循环并交还控制权。',
        graphSlots: [
          {
            id: 'slot-pre',
            label: '前驱算子：Norm + QKV',
            sublabel: '等待下一批量输入',
            tone: 'neutral',
          },
          {
            id: 'slot-l0',
            label: 'L0 FIA 槽位 (handle h0)',
            sublabel: '计算完成 · 保留至下步覆写',
            tone: 'done',
          },
          {
            id: 'slot-l1',
            label: 'L1 FIA 槽位 (handle h1)',
            sublabel: '计算完成 · 保留至下步覆写',
            tone: 'done',
          },
          {
            id: 'slot-cond',
            label: 'CondTask：WHILE 分支节点',
            sublabel: 'SQE[2] JumpBack 判定 0 · 退出循环',
            tone: 'done',
            active: true,
          },
        ],
        syncSlots: [
          {
            id: 'sync-upd',
            label: '下一轮更新窗口开启',
            sublabel: '旧 args 句柄已在提交时回收',
            tone: 'done',
          },
          {
            id: 'sync-evt',
            label: 'EndGraph Notify 触发',
            sublabel: '唤醒父流继续执行后续算子',
            tone: 'done',
          },
        ],
        contractSlots: [
          {
            id: 'ctr-ws',
            label: '防溢出校验通过',
            sublabel: '96 <= 128 KiB · 杜绝 507011 越界',
            tone: 'done',
            active: true,
          },
          {
            id: 'ctr-cond',
            label: '条件字设备侧置 0',
            sublabel: 'D2D 写入 pred=False 终止迭代',
            tone: 'done',
          },
        ],
      },
      caption:
        '运行期工作区需求 96 KiB 严格落在捕获上限 128 KiB 之内，避免混合层形状触发 507011 越界异常；同时子图末尾算子将设备条件字改写为 0，TS 固件跳过 JumpBack 直接唤醒父流结束本轮迭代。',
    },
  ];
}
