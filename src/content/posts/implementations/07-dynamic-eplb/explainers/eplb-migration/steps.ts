import type { Step } from 'astro-wisp/explainers';
import { assertMaxHues } from '@/explainers/kit';

export interface RankSlotView {
  id: string;
  label: string;
  sublabel: string;
  tone: 'active' | 'highlight' | 'done' | 'neutral';
  active?: boolean;
  dimmed?: boolean;
  dashed?: boolean;
}

export interface BufferSlotView {
  id: string;
  label: string;
  sublabel: string;
  tone: 'active' | 'highlight' | 'done' | 'neutral';
  active?: boolean;
  dimmed?: boolean;
  dashed?: boolean;
}

export interface EplbMigrationState {
  stepIndex: number;
  formulaTex: string;
  rankLoads: readonly [number, number, number, number];
  maxMeanRatio: number;
  activeMapName: string;
  bufferStagedCount: number;
  graphStatus: string;
  physicalSlots: readonly RankSlotView[];
  bufferSlots: readonly BufferSlotView[];
  replicaCounts: readonly [number, number, number, number, number, number, number, number];
}

const INITIAL_SLOTS: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3];
const TARGET_SLOTS: readonly number[] = [0, 1, 6, 0, 1, 7, 2, 4, 0, 0, 5, 3];

function buildPhysicalSlots(
  placement: readonly number[],
  changedIndices: ReadonlySet<number>,
  highlightIndices: ReadonlySet<number>,
  toneForChanged: 'highlight' | 'done',
): RankSlotView[] {
  return placement.map((expertId, slotIdx) => {
    const rank = Math.floor(slotIdx / 3);
    const localSlot = slotIdx % 3;
    const isHot = expertId === 0 || expertId === 1;
    const isChanged = changedIndices.has(slotIdx);
    const isActive = highlightIndices.has(slotIdx);
    return {
      id: `phy-${slotIdx}`,
      label: `R${rank}·S${localSlot}: E${expertId}`,
      sublabel: isChanged
        ? toneForChanged === 'done'
          ? '已切入新权重'
          : '待替换槽位'
        : isHot
          ? '热点原位保留'
          : '常规槽位',
      tone: isChanged ? toneForChanged : isHot ? 'active' : 'neutral',
      active: isActive,
    };
  });
}

function buildIdleBuffers(): BufferSlotView[] {
  return [
    {
      id: 'buf-0',
      label: 'R0 Buf[2]',
      sublabel: '空闲中转槽',
      tone: 'neutral',
      dimmed: true,
      dashed: true,
    },
    {
      id: 'buf-1',
      label: 'R1 Buf[0..2]',
      sublabel: '空闲中转槽',
      tone: 'neutral',
      dimmed: true,
      dashed: true,
    },
    {
      id: 'buf-2',
      label: 'R2 Buf[0..1]',
      sublabel: '空闲中转槽',
      tone: 'neutral',
      dimmed: true,
      dashed: true,
    },
    {
      id: 'buf-3',
      label: 'R3 Buf[0..1]',
      sublabel: '空闲中转槽',
      tone: 'neutral',
      dimmed: true,
      dashed: true,
    },
  ];
}

export function buildEplbMigrationSteps(): Step<EplbMigrationState>[] {
  assertMaxHues(['active', 'highlight', 'done']);

  const changedSlots = new Set<number>([2, 3, 4, 5, 6, 7, 9, 10]);

  return [
    {
      label: '热负载触发重排',
      state: {
        stepIndex: 0,
        formulaTex:
          '$\\mathbf{w} = [60, 24, 6, 6, 6, 6, 6, 6],\\; \\bar{L} = 30.0,\\; \\text{Ratio}_0 = 45.0 / 30.0 = 1.500$',
        rankLoads: [45.0, 15.0, 42.0, 18.0],
        maxMeanRatio: 1.5,
        activeMapName: 'Map v0',
        bufferStagedCount: 0,
        graphStatus: '静态图按 Map v0 重放',
        physicalSlots: buildPhysicalSlots(
          INITIAL_SLOTS,
          new Set(),
          new Set([0, 1, 8]),
          'highlight',
        ),
        bufferSlots: buildIdleBuffers(),
        replicaCounts: [2, 2, 2, 2, 1, 1, 1, 1],
      },
      caption:
        '采样窗口末尾聚集热点载荷 $E_0=60$ 与 $E_1=24$；当前初始映射下 Rank 0 与 Rank 2 各承担 45.0 与 42.0 单位负载，最大均值比升至 1.500，触发后台重排事件。',
    },
    {
      label: '贪心复制与装箱',
      state: {
        stepIndex: 1,
        formulaTex:
          '$c_{\\text{new}} = [4, 2, 1, 1, 1, 1, 1, 1],\\; \\text{保留 } \\{S_0, S_1, S_8, S_{11}\\},\\; \\text{需远程拉取 } 8 \\text{ 槽}$',
        rankLoads: [45.0, 15.0, 42.0, 18.0],
        maxMeanRatio: 1.5,
        activeMapName: 'Map v0',
        bufferStagedCount: 0,
        graphStatus: '前向继续沿 Map v0 运行',
        physicalSlots: buildPhysicalSlots(INITIAL_SLOTS, changedSlots, changedSlots, 'highlight'),
        bufferSlots: [
          {
            id: 'buf-0',
            label: 'R0 待收 E6',
            sublabel: '来源 Rank 2 S6',
            tone: 'highlight',
            dashed: true,
          },
          {
            id: 'buf-1',
            label: 'R1 待收 E0,E1,E7',
            sublabel: '来源 R0 / R3 / R2',
            tone: 'highlight',
            dashed: true,
          },
          {
            id: 'buf-2',
            label: 'R2 待收 E2,E4',
            sublabel: '来源 R0 / R1',
            tone: 'highlight',
            dashed: true,
          },
          {
            id: 'buf-3',
            label: 'R3 待收 E0,E5',
            sublabel: '来源 R2 / R1',
            tone: 'highlight',
            dashed: true,
          },
        ],
        replicaCounts: [2, 2, 2, 2, 1, 1, 1, 1],
      },
      caption:
        '后台规划器按均值风险比将 $E_0$ 扩至 4 份副本、$E_1$ 扩至 2 份副本，并按同卡保留策略固定 4 个原槽位，仅标出其余 8 个槽位等待跨卡拷贝，前向推理不被阻塞。',
    },
    {
      label: '异步 Buffer 迁移',
      state: {
        stepIndex: 2,
        formulaTex:
          '$\\text{P2P 边着色分批} \\;\\longrightarrow\\; \\text{expert\\_buffer}[\\text{dst\\_row}] \\;(\\text{8/8 就绪})$',
        rankLoads: [45.0, 15.0, 42.0, 18.0],
        maxMeanRatio: 1.5,
        activeMapName: 'Map v0',
        bufferStagedCount: 8,
        graphStatus: '后台搬运重叠，前向零停顿',
        physicalSlots: buildPhysicalSlots(INITIAL_SLOTS, changedSlots, new Set(), 'highlight'),
        bufferSlots: [
          {
            id: 'buf-0',
            label: 'R0 Buf[2] = E6',
            sublabel: 'HIXL/NIXL 已落位',
            tone: 'done',
            active: true,
          },
          {
            id: 'buf-1',
            label: 'R1 Buf = E0,E1,E7',
            sublabel: '3 槽就绪待消费',
            tone: 'done',
            active: true,
          },
          {
            id: 'buf-2',
            label: 'R2 Buf = E2,E4',
            sublabel: '2 槽就绪待消费',
            tone: 'done',
            active: true,
          },
          {
            id: 'buf-3',
            label: 'R3 Buf = E0,E5',
            sublabel: '2 槽就绪待消费',
            tone: 'done',
            active: true,
          },
        ],
        replicaCounts: [2, 2, 2, 2, 1, 1, 1, 1],
      },
      caption:
        '后台线程按无端口冲突批次发起跨卡 P2P 读取（GPU 走 NIXL/SymmMem，昇腾走 HIXL 或分形重建 Gloo），将 8 个专家权重写入各卡中转区，主线程参数保持只读不变。',
    },
    {
      label: '双槽指针原子切换',
      state: {
        stepIndex: 3,
        formulaTex:
          '$\\text{copy\\_rows}(\\text{expert\\_weights},\\; \\text{buffer}) \\;\\&\\; \\text{copy\\_}(\\text{Map v1}) \\;\\longrightarrow\\; \\text{consumed\\_event}$',
        rankLoads: [33.0, 33.0, 27.0, 27.0],
        maxMeanRatio: 1.1,
        activeMapName: 'Map v1',
        bufferStagedCount: 8,
        graphStatus: '单层步间原地切表提交',
        physicalSlots: buildPhysicalSlots(TARGET_SLOTS, changedSlots, changedSlots, 'done'),
        bufferSlots: [
          { id: 'buf-0', label: 'R0 Buf[2] → S2', sublabel: 'consumed_event 确认', tone: 'done' },
          { id: 'buf-1', label: 'R1 Buf → S3..S5', sublabel: 'consumed_event 确认', tone: 'done' },
          { id: 'buf-2', label: 'R2 Buf → S6..S7', sublabel: 'consumed_event 确认', tone: 'done' },
          { id: 'buf-3', label: 'R3 Buf → S9..S10', sublabel: 'consumed_event 确认', tone: 'done' },
        ],
        replicaCounts: [4, 2, 1, 1, 1, 1, 1, 1],
      },
      caption:
        '全组通过异步归约确认当前层就绪后，主线程将中转区权重原地拷入目标槽位，覆写固定地址的逻辑映射与昇腾 1024 行路由表，随后发出消费完成事件释放缓冲区。',
    },
    {
      label: '静态图热更新恢复',
      state: {
        stepIndex: 4,
        formulaTex:
          '$\\mathbf{L}_{\\text{new}} = [33.0, 33.0, 27.0, 27.0],\\; \\text{Ratio}_{\\text{new}} = 33.0 / 30.0 = 1.100$',
        rankLoads: [33.0, 33.0, 27.0, 27.0],
        maxMeanRatio: 1.1,
        activeMapName: 'Map v1',
        bufferStagedCount: 0,
        graphStatus: 'CUDA/ACL Graph 原址直放',
        physicalSlots: buildPhysicalSlots(TARGET_SLOTS, new Set(), new Set([0, 3, 8, 9]), 'done'),
        bufferSlots: buildIdleBuffers(),
        replicaCounts: [4, 2, 1, 1, 1, 1, 1, 1],
      },
      caption:
        '静态图沿原设备指针直接重放，无需重新捕获计算图；新映射将四卡载荷收敛为 33.0、33.0、27.0、27.0，最大均值比降至 1.100，中转缓冲归零进入下一采样周期。',
    },
  ];
}
