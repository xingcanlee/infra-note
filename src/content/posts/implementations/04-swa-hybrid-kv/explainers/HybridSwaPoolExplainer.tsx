import { useMemo, useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
import {
  Segmented,
  SlotStrip,
  StageBlock,
  StatStrip,
  StepExplainer,
  assertMaxHues,
  type AnyTone,
  type SlotItem,
} from '@/explainers/kit';

export type ScheduleMode = 'sync' | 'async';

export interface HybridPoolStepState {
  stepIndex: number;
  totalComputed: number;
  formulaTex: string;
}

function buildGroupSlots(ids: readonly number[], tone: AnyTone, newIdx: number): SlotItem[] {
  return ids.map((bid, idx) => {
    if (bid === 0) {
      return {
        id: `slot-${idx}`,
        label: '块 0',
        sublabel: 'null_block',
        tone: 'neutral',
        dimmed: true,
        dashed: true,
      };
    }
    const isNew = idx === newIdx;
    return {
      id: `slot-${idx}`,
      label: `块 ${bid}`,
      sublabel: isNew ? '本步分配' : '活跃缓存',
      tone,
      active: isNew,
    };
  });
}

function buildFreeHeadSlots(ids: readonly number[], recycledSet: ReadonlySet<number>): SlotItem[] {
  return ids.map((bid, idx) => {
    const recycled = recycledSet.has(bid);
    return {
      id: `free-${idx}`,
      label: `块 ${bid}`,
      sublabel: recycled ? 'SWA 刚归还' : '空闲队块',
      tone: recycled ? 'v' : 'neutral',
      active: recycled,
    };
  });
}

export function buildHybridSwaPoolSteps(): Step<HybridPoolStepState>[] {
  const tones: AnyTone[] = ['q', 'v', 'error'];
  assertMaxHues(tones);

  return [
    {
      label: '预分配',
      state: {
        stepIndex: 0,
        totalComputed: 0,
        formulaTex:
          '$B_s=4,\\; W=4 \\Rightarrow \\text{reach}=3,\\; \\text{need}=\\lceil 9/4\\rceil=3$',
      },
      caption:
        '第 0 步（Prefill 9 个 token）：两组各领 3 个物理块（Full 持 1..3，SWA 持 4..6）；Prefill 一次性填满 3 块，进入单步 Decode 后再收紧至稳态上限 2。',
    },
    {
      label: '滑出首块',
      state: {
        stepIndex: 1,
        totalComputed: 9,
        formulaTex:
          '$\\text{sync: } 9-3=6 \\ge 4 \\Rightarrow \\text{释块 4};\\quad \\text{async: } (9-3)-3=3<4$',
      },
      caption:
        '第 1 步（已计算 9 个 token）：同步调度下，跳过长度 6 整除块大小 4 得 1 块，SWA 立即归还块 4 至队头并置 0；切换到异步在途模式后，扣除 3 个在途 token，块 4 暂缓释放。',
    },
    {
      label: '逆序续释',
      state: {
        stepIndex: 2,
        totalComputed: 11,
        formulaTex:
          '$11-3=8 \\Rightarrow \\lfloor 8/4\\rfloor=2\\text{ 块},\\; \\text{遇到块 0 提前停止}$',
      },
      caption:
        '第 2 步（已计算 11 个 token）：同步调度下，SWA 逆序扫描区间只释放新滑出的块 5 并归还队头，遇到第 1 步留下的块 0 立即跳出循环。',
    },
    {
      label: '跨组复用',
      state: {
        stepIndex: 3,
        totalComputed: 12,
        formulaTex:
          '$\\text{Full 复用块 5},\\; \\text{SWA 领回块 4} \\Rightarrow \\text{活跃 SWA 块} = 2$',
      },
      caption:
        '第 3 步（累计 13 个 token，需第 4 块）：Full 从队头领走刚释放的块 5，SWA 领回块 4 变为 [0, 0, 6, 4]；进入稳态单步 Decode 后活跃 SWA 块始终不超过上限 2。',
    },
  ];
}

export default function HybridSwaPoolExplainer({
  title = '图 3：16 块共享 BlockPool 中 Full 与 SWA 双组的分配、回收与在途保护',
}: {
  title?: string;
}) {
  const steps = useMemo(() => buildHybridSwaPoolSteps(), []);
  const [mode, setMode] = useState<ScheduleMode>('sync');
  const isAsync = mode === 'async';

  return (
    <StepExplainer
      title={title}
      label="SWA 与 Full 共享物理池动态分配推演"
      steps={steps}
      controls={
        <Segmented
          ariaLabel="调度模式切换"
          value={mode}
          onChange={setMode}
          options={[
            { id: 'sync', label: '同步调度 (in_flight=0)' },
            { id: 'async', label: '异步在途 (in_flight=3)' },
          ]}
        />
      }
      getFormula={(step) => step.state.formulaTex}
    >
      {(step) => {
        const s = step.state;
        const idx = s.stepIndex;

        const fullBt = idx < 3 ? [1, 2, 3] : isAsync ? [1, 2, 3, 4] : [1, 2, 3, 5];
        const swaBt =
          idx === 0
            ? [4, 5, 6]
            : idx === 1
              ? isAsync
                ? [4, 5, 6]
                : [0, 5, 6]
              : idx === 2
                ? isAsync
                  ? [0, 5, 6]
                  : [0, 0, 6]
                : isAsync
                  ? [0, 5, 6, 7]
                  : [0, 0, 6, 4];

        const freeHead =
          idx === 0
            ? [7, 8, 9, 10]
            : idx === 1
              ? isAsync
                ? [7, 8, 9, 10]
                : [4, 7, 8, 9]
              : idx === 2
                ? isAsync
                  ? [4, 7, 8, 9]
                  : [5, 4, 7, 8]
                : isAsync
                  ? [8, 9, 10, 11]
                  : [7, 8, 9, 10];

        const recycledSet = new Set<number>(
          idx === 1 && !isAsync ? [4] : idx === 2 ? (isAsync ? [4] : [4, 5]) : [],
        );

        const swaLive = swaBt.filter((b) => b !== 0).length;
        const fullNew = idx === 0 ? 2 : idx === 3 ? 3 : -1;
        const swaNew = idx === 0 ? 2 : idx === 3 ? 3 : -1;

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <StatStrip
              items={[
                { label: 'Full 占用块数', value: fullBt.length, tone: 'q' },
                {
                  label: 'SWA 活跃块数',
                  value: swaLive,
                  suffix:
                    idx === 0 ? ' (Prefill 峰值)' : isAsync ? ' (含在途保护)' : ' (Decode 上限 2)',
                  tone: isAsync && swaLive > 2 ? 'error' : 'v',
                },
                {
                  label: '已跳过 token 数',
                  value: Math.max(0, s.totalComputed - (isAsync ? 3 : 0) - 3),
                  tone: 'neutral',
                },
              ]}
            />

            <StageBlock title="Full Attention 逻辑页表" badge="全程保留" tone="q">
              <SlotStrip items={buildGroupSlots(fullBt, 'q', fullNew)} focusLayoutId="full-bt" />
            </StageBlock>

            <StageBlock
              title="SWA 逻辑页表 (sliding_window=4, block_size=4)"
              badge={isAsync ? '扣除在途 3 token 后释放' : '立即归还过期块'}
              tone={isAsync && idx >= 1 ? 'error' : 'v'}
            >
              <SlotStrip items={buildGroupSlots(swaBt, 'v', swaNew)} focusLayoutId="swa-bt" />
            </StageBlock>

            <StageBlock title="共享 BlockPool 空闲队列头部（前 4 槽）" tone="neutral">
              <SlotStrip items={buildFreeHeadSlots(freeHead, recycledSet)} />
            </StageBlock>
          </div>
        );
      }}
    </StepExplainer>
  );
}
