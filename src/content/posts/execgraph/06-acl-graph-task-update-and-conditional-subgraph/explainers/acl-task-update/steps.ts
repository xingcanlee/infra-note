import type { Step } from 'astro-wisp/explainers';
import { assertMaxHues, type AnyTone } from '@/explainers/kit';

export type AclSlotId = 'slot-pre' | 'slot-l0' | 'slot-l1' | 'slot-cond';

export interface AclLogicSqSlot {
  id: AclSlotId;
  sqeLabel: string;
  label: string;
  tex?: string;
  sublabel: string;
  tone: AnyTone;
  hatched?: boolean;
  dashed?: boolean;
  active?: boolean;
  traceAction: string;
  traceContract: string;
}

export interface AclTaskUpdateState {
  stepIndex: number;
  headerTex: string;
  panelTex: string;
  formulaTex: string;
  slotStatusLabel: string;
  paramVersion: string;
  workspaceSummary: string;
  workspaceNeedKiB: number;
  workspaceCapKiB: number;
  condValue: number;
  condTex: string;
  condStatusLabel: string;
  eventPhaseLabel: string;
  eventShort: string;
  eventTone: AnyTone;
  eventHatched?: boolean;
  updateStreamLabel: string;
  updateStreamShort: string;
  updateStreamTone: AnyTone;
  patchActive: boolean;
  eventRecordActive: boolean;
  replayActive: boolean;
  condJumpActive: boolean;
  defaultFocusSlot: AclSlotId;
  contractNote: string;
  contractShort: string;
  graphSlots: readonly AclLogicSqSlot[];
}

export function buildAclTaskUpdateSteps(): Step<AclTaskUpdateState>[] {
  assertMaxHues(['active', 'done', 'error']);

  return [
    {
      label: '捕获态锁定基图',
      state: {
        stepIndex: 0,
        headerTex: 'h_0, h_1 \\in \\text{TaskGrp},\\; \\text{ws}_{\\max}=128\\text{ KiB}',
        panelTex: '\\text{seq}_{\\text{kv}}=[128,256],\\; \\text{ws}=64\\le 128\\text{ KiB}',
        formulaTex:
          '$\\text{Capture}: \\; \\text{TaskGrp}(h_0, h_1) \\;\\&\\; \\text{ws}_{\\max} = 128\\text{ KiB},\\; \\text{seq}_{\\text{kv}} = [128, 256, 0, 0]$',
        slotStatusLabel: '基图已锁定 (2 个可更新槽位)',
        paramVersion: 'v0 (128, 256)',
        workspaceSummary: '64 / 128 KiB',
        workspaceNeedKiB: 64,
        workspaceCapKiB: 128,
        condValue: 1,
        condTex: '*\\text{devAddr\\_} = 1',
        condStatusLabel: 'devAddr_ = 1 (默认)',
        eventPhaseLabel: 'Wait + Reset 已埋点',
        eventShort: 'Wait + Reset 埋点',
        eventTone: 'active',
        updateStreamLabel: 'taskIds 已登记 2 项 · 空闲',
        updateStreamShort: '已登记 h0, h1 · 空闲',
        updateStreamTone: 'neutral',
        patchActive: false,
        eventRecordActive: false,
        replayActive: false,
        condJumpActive: false,
        defaultFocusSlot: 'slot-l0',
        contractNote: '捕获期固定图骨架与最大工作区指针，图内只登记可覆写任务索引。',
        contractShort: '限 Cube/Vector 任务，越界报 EE1006',
        graphSlots: [
          {
            id: 'slot-pre',
            sqeLabel: 'SQE[0]',
            label: 'Norm+QKV',
            sublabel: '固定基址 · 非 TaskGrp',
            tone: 'neutral',
            traceAction: '捕获期固定输出张量基址，重放不修改。',
            traceContract: '非 TaskGrp 节点，沿原地址顺序执行。',
          },
          {
            id: 'slot-l0',
            sqeLabel: 'SQE[1]',
            label: 'L0 FIA',
            tex: 'h_0',
            sublabel: 'v0: [128, 256]',
            tone: 'active',
            active: true,
            traceAction: 'TaskGrpBegin/End 登记坐标 (streamId, taskId)。',
            traceContract: '限 Cube/Vector 任务，越界报 EE1006。',
          },
          {
            id: 'slot-l1',
            sqeLabel: 'SQE[2]',
            label: 'L1 FIA',
            tex: 'h_1',
            sublabel: 'v0: [128, 256]',
            tone: 'active',
            active: true,
            traceAction: '顺序追加进 TaskGroup::taskIds[1]。',
            traceContract: 'use_max_workspace=True 预留 128 KiB。',
          },
          {
            id: 'slot-cond',
            sqeLabel: 'SQE[3]',
            label: 'CondTask',
            tex: '\\text{WHILE}',
            sublabel: '绑定 8 B devAddr_=1',
            tone: 'neutral',
            dashed: true,
            traceAction: '捕获 3 槽 SQE 并分配共享 subModelNotify_。',
            traceContract: 'ASSIGN_DEFAULT=1，待运行期 D2D 改写。',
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
        headerTex: '\\text{seq}_{\\text{kv}}=[132,260],\\; \\text{idx}=2/2',
        panelTex: '\\text{isUpdateSinkSqe}=1 \\implies \\text{原地换参}',
        formulaTex:
          '$\\text{update\\_stream}: \\; \\text{TaskUpdateBegin}(h_i) \\;\\longrightarrow\\; \\text{isUpdateSinkSqe}=1,\\; \\text{seq}_{\\text{kv}}=[132, 260, 0, 0]$',
        slotStatusLabel: '原地覆写 SQE (2 / 2 匹配)',
        paramVersion: 'v1 (132, 260)',
        workspaceSummary: '96 / 128 KiB',
        workspaceNeedKiB: 96,
        workspaceCapKiB: 128,
        condValue: 1,
        condTex: '*\\text{devAddr\\_} \\leftarrow 1',
        condStatusLabel: 'devAddr_ = 1 (H2D 复位)',
        eventPhaseLabel: '主图 Wait 阻断旧参读取',
        eventShort: 'Wait 阻断旧参读取',
        eventTone: 'error',
        eventHatched: true,
        updateStreamLabel: 'isUpdateSinkSqe=1U · 覆写 2/2',
        updateStreamShort: '原地覆写 2/2 槽',
        updateStreamTone: 'active',
        patchActive: true,
        eventRecordActive: false,
        replayActive: false,
        condJumpActive: false,
        defaultFocusSlot: 'slot-l0',
        contractNote: '非捕获 update_stream 重算 Host Tiling，并按 taskIndex 顺序原地覆写旧参数。',
        contractShort: '数量不匹配立即报 EE1003 / EE1017',
        graphSlots: [
          {
            id: 'slot-pre',
            sqeLabel: 'SQE[0]',
            label: 'Norm+QKV',
            sublabel: '沿固定描述符执行',
            tone: 'neutral',
            traceAction: '先于 Wait 屏障执行前驱投影。',
            traceContract: 'Wait 屏障阻断主图提前跨越到 SQE[1]。',
          },
          {
            id: 'slot-l0',
            sqeLabel: 'SQE[1]',
            label: 'L0 FIA',
            tex: 'h_0',
            sublabel: '覆写 v1: [132, 260]',
            tone: 'active',
            active: true,
            traceAction: 'UpdateStreamTask 置 isUpdateSinkSqe=1U 原地换参。',
            traceContract: '不新分配硬件槽位，回收 oldArgHandle。',
          },
          {
            id: 'slot-l1',
            sqeLabel: 'SQE[2]',
            label: 'L1 FIA',
            tex: 'h_1',
            sublabel: '覆写 v1: [132, 260]',
            tone: 'active',
            active: true,
            traceAction: 'TaskUpdateEnd 断言 updateTaskIndex == 2。',
            traceContract: '数量不匹配立即报 EE1003 / EE1017。',
          },
          {
            id: 'slot-cond',
            sqeLabel: 'SQE[3]',
            label: 'CondTask',
            tex: '\\text{WHILE}',
            sublabel: 'PreExecute H2D 刷 1',
            tone: 'neutral',
            traceAction: '异步 H2D 将 *devAddr_ 复位为默认值 1。',
            traceContract: '防止上轮写入的 0 串入本步循环。',
          },
        ],
      },
      caption:
        '下一轮 Decode 请求将长度推进到 $\\text{seq}_{\\text{kv}}=[132, 260]$；update_stream 进入 TaskUpdateBegin 后置位 isUpdateSinkSqe=1 原地更新 SQE，同时主图在 ExternalEvent Wait 处挂起以防止读到旧参数。',
    },
    {
      label: '影子流事件同步',
      state: {
        stepIndex: 2,
        headerTex: '\\text{Wait} \\to \\text{Reset} \\;(32\\text{ B})',
        panelTex: '\\text{event.record}() \\to \\text{Wait} \\to \\text{Reset}',
        formulaTex:
          '$\\text{update\\_stream} \\xrightarrow{\\text{event.record}} \\text{CaptureStream}: \\; \\text{Wait 放行} \\;\\rightarrow\\; \\text{Reset 清零}$',
        slotStatusLabel: '事件放行并自动复位',
        paramVersion: 'v1 (已对齐)',
        workspaceSummary: '96 / 128 KiB',
        workspaceNeedKiB: 96,
        workspaceCapKiB: 128,
        condValue: 1,
        condTex: '*\\text{devAddr\\_} = 1',
        condStatusLabel: 'devAddr_ = 1 (就绪)',
        eventPhaseLabel: 'Record 放行 -> Reset 清零',
        eventShort: 'Record -> Reset',
        eventTone: 'done',
        updateStreamLabel: 'TaskUpdateEnd 已封闭',
        updateStreamShort: 'TaskUpdateEnd 已封闭',
        updateStreamTone: 'done',
        patchActive: false,
        eventRecordActive: true,
        replayActive: false,
        condJumpActive: false,
        defaultFocusSlot: 'slot-l1',
        contractNote: '影子流跨过 Wait 后立即执行硬件 Reset，确保下一轮更新前不会误放行。',
        contractShort: '跨过 Wait 后清零 32 B 标志防越界',
        graphSlots: [
          {
            id: 'slot-pre',
            sqeLabel: 'SQE[0]',
            label: 'Norm+QKV',
            sublabel: '隐状态已就绪',
            tone: 'done',
            traceAction: '前驱输出已落入固定中间张量。',
            traceContract: '等待 ExternalEvent 放行后接续注意力层。',
          },
          {
            id: 'slot-l0',
            sqeLabel: 'SQE[1]',
            label: 'L0 FIA',
            tex: 'h_0',
            sublabel: 'v1 参数可见',
            tone: 'done',
            traceAction: '新 Host Tiling 对 Shadow Stream 可见。',
            traceContract: 'Wait 消费后紧跟 Reset 清零 32 B 标志。',
          },
          {
            id: 'slot-l1',
            sqeLabel: 'SQE[2]',
            label: 'L1 FIA',
            tex: 'h_1',
            sublabel: 'v1 参数可见',
            tone: 'done',
            traceAction: 'update_stream 释放并进入下轮空闲。',
            traceContract: '避免第 t+2 步未更新完即提前越界。',
          },
          {
            id: 'slot-cond',
            sqeLabel: 'SQE[3]',
            label: 'CondTask',
            tex: '\\text{WHILE}',
            sublabel: '等待产出条件判定',
            tone: 'neutral',
            traceAction: '等待子图前置投影写入条件字。',
            traceContract: '设备地址常驻 HBM，零主机往返。',
          },
        ],
      },
      caption:
        '更新区间关闭后，update_stream 立即记录 ExternalEvent 信号放行主图；影子流跨过 Wait 屏障随即触发硬件 Reset 将标志清零，既保证新 Tiling 可见，也避免下步提前越界执行。',
    },
    {
      label: '图内直接重放',
      state: {
        stepIndex: 3,
        headerTex: '\\text{CPU 往返}=0,\\; *\\text{devAddr\\_}=1',
        panelTex: '\\text{Replay}(L_{0,v1}, L_{1,v1}) \\to \\text{CondFirst}',
        formulaTex:
          '$\\text{Shadow Stream}: \\; \\text{Replay}(\\text{L0}_{v1},\\, \\text{L1}_{v1}) \\;\\&\\; \\text{CPU 往返} = 0$',
        slotStatusLabel: '图内直接重放 v1 参数',
        paramVersion: 'v1 (运行生效)',
        workspaceSummary: '96 / 128 KiB',
        workspaceNeedKiB: 96,
        workspaceCapKiB: 128,
        condValue: 1,
        condTex: '*\\text{devAddr\\_} = 1',
        condStatusLabel: 'devAddr_ = 1 (拉起子图)',
        eventPhaseLabel: 'Reset 完毕 · 隔离中',
        eventShort: 'Reset 完毕 · 隔离中',
        eventTone: 'active',
        updateStreamLabel: 'update_stream 待命下步',
        updateStreamShort: '待命下一轮更新',
        updateStreamTone: 'neutral',
        patchActive: false,
        eventRecordActive: false,
        replayActive: true,
        condJumpActive: true,
        defaultFocusSlot: 'slot-cond',
        contractNote: '整张静态图沿原设备地址重放更新后的算子参数，无需重新捕获计算图。',
        contractShort: 'TS 固件读 8 B 条件字拉起子图',
        graphSlots: [
          {
            id: 'slot-pre',
            sqeLabel: 'SQE[0]',
            label: 'Norm+QKV',
            sublabel: '完成隐状态投影',
            tone: 'done',
            traceAction: '重放执行固定投影算子。',
            traceContract: '零主机重新下发开销。',
          },
          {
            id: 'slot-l0',
            sqeLabel: 'SQE[1]',
            label: 'L0 FIA',
            tex: 'h_0',
            sublabel: '重放 v1: [132, 260]',
            tone: 'done',
            active: true,
            traceAction: 'Shadow Stream 按新描述符执行 L0 FIA。',
            traceContract: '工作区 96 KiB <= 捕获上限 128 KiB。',
          },
          {
            id: 'slot-l1',
            sqeLabel: 'SQE[2]',
            label: 'L1 FIA',
            tex: 'h_1',
            sublabel: '重放 v1: [132, 260]',
            tone: 'done',
            active: true,
            traceAction: 'Shadow Stream 按新描述符执行 L1 FIA。',
            traceContract: 'weak_ref_tensors 托管于私有内存池。',
          },
          {
            id: 'slot-cond',
            sqeLabel: 'SQE[3]',
            label: 'CondTask',
            tex: '\\text{WHILE}',
            sublabel: 'TS 读 1 拉起子图',
            tone: 'active',
            active: true,
            traceAction: 'CondFirst 读取 8 B *devAddr_=1 拉起子图流。',
            traceContract: '父流在 NotifyWait 挂起等待 subModelNotify_。',
          },
        ],
      },
      caption:
        '硬件按更新后的描述符直接在影子流重放 L0 与 L1 注意力算子，随后 TS 固件读取 8 字节条件字激活投机验证子图，父流在硬件 NotifyWait 处挂起等待，全程无 CPU 往返。',
    },
    {
      label: '契约校验与退出',
      state: {
        stepIndex: 4,
        headerTex: '\\text{ws}=96\\le 128\\text{ KiB},\\; *\\text{devAddr\\_}: 1\\to 0',
        panelTex: '*\\text{devAddr\\_}=0 \\implies \\text{WHILE 退出}',
        formulaTex:
          '$\\text{ws}_{\\text{need}}=96\\text{ KiB} \\le 128\\text{ KiB},\\; *\\text{devAddr\\_} = 1 \\to 0 \\;(\\text{WHILE 退出})$',
        slotStatusLabel: '契约通过 · 循环安全退出',
        paramVersion: 'v1 (本步提交)',
        workspaceSummary: '96 <= 128 KiB',
        workspaceNeedKiB: 96,
        workspaceCapKiB: 128,
        condValue: 0,
        condTex: '*\\text{devAddr\\_}: 1 \\to 0',
        condStatusLabel: 'devAddr_ = 0 (WHILE 退出)',
        eventPhaseLabel: 'EndGraph Notify 唤醒父流',
        eventShort: 'Notify 唤醒父流',
        eventTone: 'done',
        updateStreamLabel: '下轮更新窗口开启',
        updateStreamShort: '下轮更新窗口开启',
        updateStreamTone: 'done',
        patchActive: false,
        eventRecordActive: false,
        replayActive: true,
        condJumpActive: false,
        defaultFocusSlot: 'slot-cond',
        contractNote: '工作区容量裕量充足且条件字在设备侧置 0，安全退出循环并交还控制权。',
        contractShort: '跳过 JumpBack · 零 507011 越界',
        graphSlots: [
          {
            id: 'slot-pre',
            sqeLabel: 'SQE[0]',
            label: 'Norm+QKV',
            sublabel: '待下一批量输入',
            tone: 'neutral',
            traceAction: '本轮执行完备，准备接收下批输入。',
            traceContract: '父图通道随图生命周期复用。',
          },
          {
            id: 'slot-l0',
            sqeLabel: 'SQE[1]',
            label: 'L0 FIA',
            tex: 'h_0',
            sublabel: '保留待下步覆写',
            tone: 'done',
            traceAction: '保持槽位坐标等待下次 TaskUpdate。',
            traceContract: '实际读写 96 KiB <= 128 KiB，无 507011。',
          },
          {
            id: 'slot-l1',
            sqeLabel: 'SQE[2]',
            label: 'L1 FIA',
            tex: 'h_1',
            sublabel: '保留待下步覆写',
            tone: 'done',
            traceAction: '保持槽位坐标等待下次 TaskUpdate。',
            traceContract: '旧 args 句柄已在提交时安全回收。',
          },
          {
            id: 'slot-cond',
            sqeLabel: 'SQE[3]',
            label: 'CondTask',
            tex: '\\text{WHILE}',
            sublabel: 'JumpBack 判 0 退出',
            tone: 'done',
            active: true,
            traceAction: '子图末尾 D2D 写入 *devAddr_=0，跳过 JumpBack。',
            traceContract: 'EndGraph Notify 唤醒父流继续执行。',
          },
        ],
      },
      caption:
        '运行期工作区需求 96 KiB 严格落在捕获上限 128 KiB 之内，避免混合层形状触发 507011 越界异常；同时子图末尾算子将设备条件字改写为 0，TS 固件跳过 JumpBack 直接唤醒父流结束本轮迭代。',
    },
  ];
}
