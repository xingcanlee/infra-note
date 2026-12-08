import { useMemo, useRef, useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  SvgLegend,
  SvgStage,
  SvgTex,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  usePhaseSequence,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type ReqStatus = 'waiting' | 'running' | 'preempted' | 'pad';
export type ScenarioKey = 'normal' | 'prefix' | 'preempt';

export interface SchedulerReq {
  id: string;
  label: string;
  phase: string;
  status: ReqStatus;
  sched: number;
  blocks: number[];
  note?: string;
}

interface SimBlock {
  id: number;
  tag: string;
  sub: string;
  tone: AnyTone;
  hatched?: boolean;
  dashed?: boolean;
}

interface BatchSlot {
  owner: string;
  tag: string;
  tone: AnyTone;
  hatched?: boolean;
}

interface SimStep {
  label: string;
  used: number;
  free: number;
  formulaTex: string;
  caption: string;
  reqs: SchedulerReq[];
  blocks: SimBlock[];
  slots: BatchSlot[];
}

export interface PagedSchedulerState {
  stepTag: string;
  formulaTex: string;
  usedBudget: number;
  freeBlocks: number;
}

type BlockPatch = [tag: string, sub: string, tone: AnyTone, hatched?: boolean];
type SlotRun = [owner: string, prefix: string, count: number, tone: AnyTone, hatched?: boolean];

function makeBlocks(patches: Record<number, BlockPatch>): SimBlock[] {
  return Array.from({ length: 16 }, (_, id) => {
    const p = patches[id];
    if (p) return { id, tag: p[0], sub: p[1], tone: p[2], hatched: p[3] };
    if (id === 0) return { id: 0, tag: 'null', sub: 'r=0', tone: 'neutral', hatched: true };
    return { id, tag: 'free', sub: '-', tone: 'neutral', dashed: true };
  });
}

function makeBatch(runs: SlotRun[]): BatchSlot[] {
  const out: BatchSlot[] = [];
  for (const [owner, prefix, count, tone, hatched] of runs) {
    for (let i = 0; i < count && out.length < 16; i++) {
      out.push({
        owner,
        tag: prefix === 'Dec' || prefix === '-1' ? prefix : `${prefix}${i}`,
        tone,
        hatched,
      });
    }
  }
  while (out.length < 16) out.push({ owner: '-', tag: 'idle', tone: 'neutral' });
  return out;
}

const BG_POOL: Record<number, BlockPatch> = {
  1: ['0x9a', 'r=2', 'done'],
  2: ['A[4..7]', 'r=1', 'active'],
  3: ['A[8..11]', 'r=1', 'active'],
  4: ['B[4..7]', 'r=1', 'active'],
  9: ['D[0..3]', 'r=1', 'neutral'],
  10: ['D[4..7]', 'r=1', 'neutral'],
  11: ['D[8..11]', 'r=1', 'neutral'],
  12: ['D12-15', 'r=1', 'neutral'],
  13: ['E[0..3]', 'r=1', 'neutral'],
  14: ['E[4..7]', 'r=1', 'neutral'],
  15: ['E[8..11]', 'r=1', 'neutral'],
};

function getScenarioSteps(scenario: ScenarioKey): SimStep[] {
  if (scenario === 'normal') {
    return [
      {
        label: 'S0',
        used: 0,
        free: 15,
        formulaTex: '\\text{waiting}=[A(9)],\\quad |\\text{free}|=15',
        caption:
          'S0：Req A（9 token）进入 WAITING 队列，15 个可用物理块 $B_1\\text{–}B_{15}$ 待分配。',
        reqs: [
          { id: 'A', label: 'Req A', phase: 'Prefill 9', status: 'waiting', sched: 0, blocks: [] },
        ],
        blocks: makeBlocks({}),
        slots: makeBatch([]),
      },
      {
        label: 'S1',
        used: 9,
        free: 12,
        formulaTex: '\\text{sched}(A)=9,\\quad B_1\\text{–}B_3 \\leftarrow A',
        caption: 'S1：Req A 准入 RUNNING，扣减 $9/16$ token 预算并分配 $B_1\\text{–}B_3$。',
        reqs: [
          {
            id: 'A',
            label: 'Req A',
            phase: 'Prefill 9',
            status: 'running',
            sched: 9,
            blocks: [1, 2, 3],
          },
        ],
        blocks: makeBlocks({
          1: ['A[0..3]', 'r=1', 'active'],
          2: ['A[4..7]', 'r=1', 'active'],
          3: ['A[8]', 'r=1', 'active'],
        }),
        slots: makeBatch([['A', 'P', 9, 'active']]),
      },
      {
        label: 'S2',
        used: 7,
        free: 10,
        formulaTex: '\\text{sched}=1_A + 6_B = 7,\\quad B_4\\text{–}B_5 \\leftarrow B',
        caption:
          'S2：Req A 转入 Decode（+1），新请求 Req B（6 token）直接混入同一步批处理，占用 $B_4\\text{–}B_5$。',
        reqs: [
          {
            id: 'A',
            label: 'Req A',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [1, 2, 3],
          },
          {
            id: 'B',
            label: 'Req B',
            phase: 'Prefill 6',
            status: 'running',
            sched: 6,
            blocks: [4, 5],
          },
        ],
        blocks: makeBlocks({
          1: ['A[0..3]', 'r=1', 'done'],
          2: ['A[4..7]', 'r=1', 'done'],
          3: ['A[8..9]', 'r=1', 'done'],
          4: ['B[0..3]', 'r=1', 'active'],
          5: ['B[4..5]', 'r=1', 'active'],
        }),
        slots: makeBatch([
          ['A', 'Dec', 1, 'done'],
          ['B', 'P', 6, 'active'],
        ]),
      },
      {
        label: 'S3',
        used: 16,
        free: 6,
        formulaTex: '\\sum \\text{sched} = 1_A + 1_B + 14_C = 16\\;(\\text{满额})',
        caption:
          'S3：Req C（20 tok）抵达，统一配额先保 Req A/B 各 $1$ 槽 Decode，再切出剩余 $14$ 槽给 Req C 做分块计算。',
        reqs: [
          {
            id: 'A',
            label: 'Req A',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [1, 2, 3],
          },
          {
            id: 'B',
            label: 'Req B',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [4, 5],
          },
          {
            id: 'C',
            label: 'Req C',
            phase: 'Chunk 14/20',
            status: 'running',
            sched: 14,
            blocks: [6, 7, 8, 9],
          },
        ],
        blocks: makeBlocks({
          1: ['A[0..3]', 'r=1', 'done'],
          2: ['A[4..7]', 'r=1', 'done'],
          3: ['A[8..10]', 'r=1', 'done'],
          4: ['B[0..3]', 'r=1', 'done'],
          5: ['B[4..6]', 'r=1', 'done'],
          6: ['C[0..3]', 'r=1', 'active'],
          7: ['C[4..7]', 'r=1', 'active'],
          8: ['C[8..11]', 'r=1', 'active'],
          9: ['C[12..13]', 'r=1', 'active'],
        }),
        slots: makeBatch([
          ['A', 'Dec', 1, 'done'],
          ['B', 'Dec', 1, 'done'],
          ['C', 'P', 14, 'active'],
        ]),
      },
      {
        label: 'S4',
        used: 8,
        free: 5,
        formulaTex: '\\text{sched} = 1_A + 1_B + 6_C = 8,\\quad B_{10} \\leftarrow C',
        caption:
          'S4：Req C 完成末尾 $6$ 个提示词分块并追加 $B_{10}$，Req A 与 B 全程未受长提示阻塞。',
        reqs: [
          {
            id: 'A',
            label: 'Req A',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [1, 2, 3],
          },
          {
            id: 'B',
            label: 'Req B',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [4, 5],
          },
          {
            id: 'C',
            label: 'Req C',
            phase: 'Chunk 6/20',
            status: 'running',
            sched: 6,
            blocks: [6, 7, 8, 9, 10],
          },
        ],
        blocks: makeBlocks({
          1: ['A[0..3]', 'r=1', 'done'],
          2: ['A[4..7]', 'r=1', 'done'],
          3: ['A[8..11]', 'r=1', 'done'],
          4: ['B[0..3]', 'r=1', 'done'],
          5: ['B[4..7]', 'r=1', 'done'],
          6: ['C[0..3]', 'r=1', 'active'],
          7: ['C[4..7]', 'r=1', 'active'],
          8: ['C[8..11]', 'r=1', 'active'],
          9: ['C[12..15]', 'r=1', 'active'],
          10: ['C[16..19]', 'r=1', 'active'],
        }),
        slots: makeBatch([
          ['A', 'Dec', 1, 'done'],
          ['B', 'Dec', 1, 'done'],
          ['C', 'P', 6, 'active'],
        ]),
      },
      {
        label: 'S5',
        used: 2,
        free: 8,
        formulaTex: '\\text{free}(A) \\Rightarrow +3\\text{ blocks},\\quad |\\text{free}| = 8',
        caption:
          'S5：Req A 完结并立即释放 $B_1, B_2, B_3$（空闲回升至 $8$ 块），Req B 与 Req C 无缝续跑解码。',
        reqs: [
          {
            id: 'B',
            label: 'Req B',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [4, 5],
          },
          {
            id: 'C',
            label: 'Req C',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [6, 7, 8, 9, 10],
          },
        ],
        blocks: makeBlocks({
          4: ['B[0..3]', 'r=1', 'done'],
          5: ['B[4..7]', 'r=1', 'done'],
          6: ['C[0..3]', 'r=1', 'done'],
          7: ['C[4..7]', 'r=1', 'done'],
          8: ['C[8..11]', 'r=1', 'done'],
          9: ['C[12..15]', 'r=1', 'done'],
          10: ['C[16..19]', 'r=1', 'done'],
        }),
        slots: makeBatch([
          ['B', 'Dec', 1, 'done'],
          ['C', 'Dec', 1, 'done'],
        ]),
      },
    ];
  }

  if (scenario === 'prefix') {
    return [
      {
        label: 'S0',
        used: 0,
        free: 15,
        formulaTex: '\\text{hash}(A_{0..3})=\\text{0x9a},\\quad |\\text{free}|=15',
        caption: 'S0：携带公共系统前缀（hash 0x9a）的 Req A 等待准入，物理池全空。',
        reqs: [
          {
            id: 'A',
            label: 'Req A',
            phase: 'Prefill 9',
            status: 'waiting',
            sched: 0,
            blocks: [],
            note: '0x9a',
          },
        ],
        blocks: makeBlocks({}),
        slots: makeBatch([]),
      },
      {
        label: 'S1',
        used: 9,
        free: 12,
        formulaTex: 'B_1 \\leftarrow \\text{0x9a}\\;(\\text{ref}=1)',
        caption:
          'S1：Req A 执行 $9$ token Prefill，将写满的 $B_1$ 按哈希 0x9a 登记进 Prefix Cache（ref=1）。',
        reqs: [
          {
            id: 'A',
            label: 'Req A',
            phase: 'Prefill 9',
            status: 'running',
            sched: 9,
            blocks: [1, 2, 3],
          },
        ],
        blocks: makeBlocks({
          1: ['0x9a', 'r=1', 'done'],
          2: ['A[4..7]', 'r=1', 'active'],
          3: ['A[8]', 'r=1', 'active'],
        }),
        slots: makeBatch([['A', 'P', 9, 'active']]),
      },
      {
        label: 'S2',
        used: 3,
        free: 11,
        formulaTex: '\\text{hit}_B(B_1) \\Rightarrow \\text{ref}(B_1): 1\\to 2',
        caption:
          'S2：Req B（6 tok）前 $4$ 个 token 命中 $B_1$（ref 升至 $2$），仅需算 $2$ 个后缀 token 并分配 $B_4$。',
        reqs: [
          {
            id: 'A',
            label: 'Req A',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [1, 2, 3],
          },
          {
            id: 'B',
            label: 'Req B',
            phase: '4 hit+2',
            status: 'running',
            sched: 2,
            blocks: [1, 4],
            note: 'hit B1',
          },
        ],
        blocks: makeBlocks({
          1: ['0x9a', 'r=2', 'done'],
          2: ['A[4..7]', 'r=1', 'active'],
          3: ['A[8..9]', 'r=1', 'active'],
          4: ['B[4..5]', 'r=1', 'active'],
        }),
        slots: makeBatch([
          ['A', 'Dec', 1, 'done'],
          ['B', 'P', 2, 'active'],
        ]),
      },
      {
        label: 'S3',
        used: 16,
        free: 7,
        formulaTex: '\\text{hit}_C(B_1) \\Rightarrow \\text{ref}(B_1): 2\\to 3',
        caption:
          'S3：Req C（20 tok）同样命中 $B_1$（ref 升至 $3$），跳过前 $4$ tok 后以 $14$ 槽分块打满预算。',
        reqs: [
          {
            id: 'A',
            label: 'Req A',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [1, 2, 3],
          },
          {
            id: 'B',
            label: 'Req B',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [1, 4],
          },
          {
            id: 'C',
            label: 'Req C',
            phase: '4 hit+14',
            status: 'running',
            sched: 14,
            blocks: [1, 5, 6, 7, 8],
            note: 'hit B1',
          },
        ],
        blocks: makeBlocks({
          1: ['0x9a', 'r=3', 'done'],
          2: ['A[4..7]', 'r=1', 'active'],
          3: ['A[8..10]', 'r=1', 'active'],
          4: ['B[4..6]', 'r=1', 'active'],
          5: ['C[4..7]', 'r=1', 'active'],
          6: ['C[8..11]', 'r=1', 'active'],
          7: ['C[12..15]', 'r=1', 'active'],
          8: ['C[16..17]', 'r=1', 'active'],
        }),
        slots: makeBatch([
          ['A', 'Dec', 1, 'done'],
          ['B', 'Dec', 1, 'done'],
          ['C', 'P', 14, 'active'],
        ]),
      },
      {
        label: 'S4',
        used: 4,
        free: 6,
        formulaTex: '\\text{sched} = 1_A + 1_B + 2_C = 4,\\quad B_9 \\leftarrow C',
        caption:
          'S4：受前缀命中减负，Req C 尾步仅剩 $2$ 个提示词要算，总调度只耗 $4/16$ 预算并追加 $B_9$。',
        reqs: [
          {
            id: 'A',
            label: 'Req A',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [1, 2, 3],
          },
          {
            id: 'B',
            label: 'Req B',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [1, 4],
          },
          {
            id: 'C',
            label: 'Req C',
            phase: 'Chunk 2/16',
            status: 'running',
            sched: 2,
            blocks: [1, 5, 6, 7, 8, 9],
          },
        ],
        blocks: makeBlocks({
          1: ['0x9a', 'r=3', 'done'],
          2: ['A[4..7]', 'r=1', 'active'],
          3: ['A[8..11]', 'r=1', 'active'],
          4: ['B[4..7]', 'r=1', 'active'],
          5: ['C[4..7]', 'r=1', 'active'],
          6: ['C[8..11]', 'r=1', 'active'],
          7: ['C[12..15]', 'r=1', 'active'],
          8: ['C[16..19]', 'r=1', 'active'],
          9: ['C[20]', 'r=1', 'active'],
        }),
        slots: makeBatch([
          ['A', 'Dec', 1, 'done'],
          ['B', 'Dec', 1, 'done'],
          ['C', 'P', 2, 'active'],
        ]),
      },
      {
        label: 'S5',
        used: 2,
        free: 8,
        formulaTex: '\\text{free}(A) \\Rightarrow \\text{ref}(B_1): 3\\to 2',
        caption:
          'S5：Req A 完结仅释放私有块 $B_2, B_3$，共享前缀块 $B_1$ 引用计数由 $3$ 降至 $2$，继续安全供 B/C 只读复用。',
        reqs: [
          {
            id: 'B',
            label: 'Req B',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [1, 4],
          },
          {
            id: 'C',
            label: 'Req C',
            phase: 'Decode +1',
            status: 'running',
            sched: 1,
            blocks: [1, 5, 6, 7, 8, 9],
          },
        ],
        blocks: makeBlocks({
          1: ['0x9a', 'r=2', 'done'],
          4: ['B[4..7]', 'r=1', 'done'],
          5: ['C[4..7]', 'r=1', 'done'],
          6: ['C[8..11]', 'r=1', 'done'],
          7: ['C[12..15]', 'r=1', 'done'],
          8: ['C[16..19]', 'r=1', 'done'],
          9: ['C[20..22]', 'r=1', 'done'],
        }),
        slots: makeBatch([
          ['B', 'Dec', 1, 'done'],
          ['C', 'Dec', 1, 'done'],
        ]),
      },
    ];
  }

  return [
    {
      label: 'S0',
      used: 2,
      free: 4,
      formulaTex: '|\\text{free}|=4\\;(B_5\\text{–}B_8),\\quad C \\in \\text{waiting}',
      caption:
        'S0：后台请求 D、E 已占满 $B_9\\text{–}B_{15}$，池内仅余 $B_5\\text{–}B_8$ 共 $4$ 块可用，Req C 在队头待准入（按非整段预留路径演示抢占）。',
      reqs: [
        {
          id: 'A',
          label: 'Req A',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 2, 3],
        },
        {
          id: 'B',
          label: 'Req B',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 4],
        },
        { id: 'C', label: 'Req C', phase: 'Prefill 20', status: 'waiting', sched: 0, blocks: [] },
      ],
      blocks: makeBlocks(BG_POOL),
      slots: makeBatch([
        ['A', 'Dec', 1, 'done'],
        ['B', 'Dec', 1, 'done'],
      ]),
    },
    {
      label: 'S1',
      used: 16,
      free: 0,
      formulaTex: '\\sum \\text{sched}=16,\\quad |\\text{free}| = 0',
      caption:
        'S1：不预留整段输入时，Req C 先分块准入 $14$ 槽并吃光最后 $4$ 块 $B_5\\text{–}B_8$（若开启默认整段预留则会在准入前拦下）。',
      reqs: [
        {
          id: 'A',
          label: 'Req A',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 2, 3],
        },
        {
          id: 'B',
          label: 'Req B',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 4],
        },
        {
          id: 'C',
          label: 'Req C',
          phase: 'Chunk 14/20',
          status: 'running',
          sched: 14,
          blocks: [5, 6, 7, 8],
        },
      ],
      blocks: makeBlocks({
        ...BG_POOL,
        5: ['C[0..3]', 'r=1', 'active'],
        6: ['C[4..7]', 'r=1', 'active'],
        7: ['C[8..11]', 'r=1', 'active'],
        8: ['C[12..13]', 'r=1', 'active'],
      }),
      slots: makeBatch([
        ['A', 'Dec', 1, 'done'],
        ['B', 'Dec', 1, 'done'],
        ['C', 'P', 14, 'active'],
      ]),
    },
    {
      label: 'S2',
      used: 2,
      free: 4,
      formulaTex:
        '\\text{alloc} = \\text{None} \\;\\xrightarrow{\\text{LIFO}}\\text{Evict}(C) \\Rightarrow +4\\text{ free}',
      caption:
        'S2：Req C 申请新块失败触发 LIFO 抢占，回收 $B_5\\text{–}B_8$ 并将 C 置零插回 WAITING 队头。',
      reqs: [
        {
          id: 'A',
          label: 'Req A',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 2, 3],
        },
        {
          id: 'B',
          label: 'Req B',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 4],
        },
        {
          id: 'C',
          label: 'Req C',
          phase: 'PREEMPTED',
          status: 'preempted',
          sched: 0,
          blocks: [],
          note: 'freed B5..8',
        },
      ],
      blocks: makeBlocks({
        ...BG_POOL,
        5: ['EVICT', 'free', 'error', true],
        6: ['EVICT', 'free', 'error', true],
        7: ['EVICT', 'free', 'error', true],
        8: ['EVICT', 'free', 'error', true],
      }),
      slots: makeBatch([
        ['A', 'Dec', 1, 'done'],
        ['B', 'Dec', 1, 'done'],
      ]),
    },
    {
      label: 'S3',
      used: 2,
      free: 8,
      formulaTex: 'B_5 \\leftarrow A,\\quad \\text{free}(D) \\Rightarrow |\\text{free}| = 8',
      caption:
        'S3：Req A 申请回收块 $B_5$ 延续解码，后台 Req D 完结释放 $B_9\\text{–}B_{12}$，空闲块回暖至 $8$ 块。',
      reqs: [
        {
          id: 'A',
          label: 'Req A',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 2, 3, 5],
        },
        {
          id: 'B',
          label: 'Req B',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 4],
        },
        { id: 'C', label: 'Req C', phase: 'Waiting 恢复', status: 'waiting', sched: 0, blocks: [] },
      ],
      blocks: makeBlocks({
        1: BG_POOL[1],
        2: BG_POOL[2],
        3: BG_POOL[3],
        4: BG_POOL[4],
        5: ['A[12]', 'r=1', 'active'],
        13: BG_POOL[13],
        14: BG_POOL[14],
        15: BG_POOL[15],
      }),
      slots: makeBatch([
        ['A', 'Dec', 1, 'done'],
        ['B', 'Dec', 1, 'done'],
      ]),
    },
    {
      label: 'S4',
      used: 16,
      free: 4,
      formulaTex: '\\text{Recompute}(C) \\Rightarrow 1_A+1_B+14_C=16',
      caption:
        'S4：池余量充足，队列前端的 Req C 重新准入并以 Recomputation 恢复分块 Prefill（$1+1+14=16$）。',
      reqs: [
        {
          id: 'A',
          label: 'Req A',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 2, 3, 5],
        },
        {
          id: 'B',
          label: 'Req B',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 4],
        },
        {
          id: 'C',
          label: 'Req C',
          phase: 'Recomp 14/20',
          status: 'running',
          sched: 14,
          blocks: [6, 7, 8, 9],
        },
      ],
      blocks: makeBlocks({
        1: BG_POOL[1],
        2: BG_POOL[2],
        3: BG_POOL[3],
        4: BG_POOL[4],
        5: ['A[12]', 'r=1', 'done'],
        6: ['C[0..3]', 'r=1', 'active'],
        7: ['C[4..7]', 'r=1', 'active'],
        8: ['C[8..11]', 'r=1', 'active'],
        9: ['C[12..13]', 'r=1', 'active'],
        13: BG_POOL[13],
        14: BG_POOL[14],
        15: BG_POOL[15],
      }),
      slots: makeBatch([
        ['A', 'Dec', 1, 'done'],
        ['B', 'Dec', 1, 'done'],
        ['C', 'P', 14, 'active'],
      ]),
    },
    {
      label: 'S5',
      used: 8,
      free: 2,
      formulaTex: '\\text{Dummy/PAD} \\to B_0\\;(\\text{slot\\_mapping}=-1)',
      caption:
        'S5：Req C 补齐尾块，静态图对齐的 Dummy 槽位全部定向至 $B_0$（null_block）并置为 $-1$ 跳过写回。',
      reqs: [
        {
          id: 'A',
          label: 'Req A',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 2, 3, 5],
        },
        {
          id: 'B',
          label: 'Req B',
          phase: 'Decode +1',
          status: 'running',
          sched: 1,
          blocks: [1, 4],
        },
        {
          id: 'C',
          label: 'Req C',
          phase: 'Chunk 6/20',
          status: 'running',
          sched: 6,
          blocks: [6, 7, 8, 9, 10, 11],
        },
      ],
      blocks: makeBlocks({
        0: ['SAFE', 'slot=-1', 'error', true],
        1: BG_POOL[1],
        2: BG_POOL[2],
        3: BG_POOL[3],
        4: BG_POOL[4],
        5: ['A[12]', 'r=1', 'done'],
        6: ['C[0..3]', 'r=1', 'active'],
        7: ['C[4..7]', 'r=1', 'active'],
        8: ['C[8..11]', 'r=1', 'active'],
        9: ['C[12..15]', 'r=1', 'active'],
        10: ['C[16..19]', 'r=1', 'active'],
        11: ['C[20]', 'r=1', 'active'],
        13: BG_POOL[13],
        14: BG_POOL[14],
        15: BG_POOL[15],
      }),
      slots: makeBatch([
        ['A', 'Dec', 1, 'done'],
        ['B', 'Dec', 1, 'done'],
        ['C', 'P', 6, 'active'],
        ['PAD', '-1', 8, 'error', true],
      ]),
    },
  ];
}

export function buildPagedSchedulerSteps(): Step<PagedSchedulerState>[] {
  const normal = getScenarioSteps('normal');
  const prefix = getScenarioSteps('prefix');
  const preempt = getScenarioSteps('preempt');
  return [
    {
      label: '前缀入池映射',
      caption: prefix[1].caption,
      state: {
        stepTag: 'Prefix',
        formulaTex: `$${prefix[1].formulaTex}$`,
        usedBudget: prefix[1].used,
        freeBlocks: prefix[1].free,
      },
    },
    {
      label: '共享前缀命中',
      caption: prefix[2].caption,
      state: {
        stepTag: 'Hit',
        formulaTex: `$${prefix[2].formulaTex}$`,
        usedBudget: prefix[2].used,
        freeBlocks: prefix[2].free,
      },
    },
    {
      label: '混批打满配额',
      caption: normal[3].caption,
      state: {
        stepTag: 'Mix',
        formulaTex: `$${normal[3].formulaTex}$`,
        usedBudget: normal[3].used,
        freeBlocks: normal[3].free,
      },
    },
    {
      label: '抢占与零块防护',
      caption: preempt[2].caption,
      state: {
        stepTag: 'Preempt',
        formulaTex: `$${preempt[2].formulaTex}$`,
        usedBudget: preempt[2].used,
        freeBlocks: preempt[2].free,
      },
    },
  ];
}

export default function PagedSchedulerInteractive({
  title = '图 5：V1 调度器、Prefix Caching 与抢占交互演示',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const [scenario, setScenario] = useState<ScenarioKey>('normal');
  const [stepIdx, setStepIdx] = useState<number>(3);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);
  const [manualReqId, setManualReqId] = useState<string | null>(null);
  const [hoveredReqId, setHoveredReqId] = useState<string | null>(null);
  const [hoveredBlkId, setHoveredBlkId] = useState<number | null>(null);

  const steps = useMemo(() => getScenarioSteps(scenario), [scenario]);
  const sim = steps[stepIdx] ?? steps[0];
  const inspectReqId = hoveredReqId ?? manualReqId;
  const isPinned = inspectReqId !== null || hoveredBlkId !== null;

  const seq = usePhaseSequence({
    beats: Math.max(1, sim.reqs.length),
    beatMs: 1100,
    holdMs: 2200,
    resetKey: `${scenario}-${stepIdx}`,
    autoPlay: true,
    paused: isPinned,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          setStepIdx((prev) => (prev + 1) % steps.length);
          setManualReqId(null);
          setHoveredReqId(null);
          setHoveredBlkId(null);
        }
      : undefined,
  });

  const activeReq = sim.reqs.find((r) => r.id === inspectReqId);

  const highlightBlocks = useMemo(() => {
    const set = new Set<number>();
    if (hoveredBlkId !== null) set.add(hoveredBlkId);
    if (activeReq) for (const bid of activeReq.blocks) set.add(bid);
    return set;
  }, [hoveredBlkId, activeReq]);

  return (
    <InteractiveFigure
      title={title}
      label="vLLM V1 统一预算调度、4x4 物理块池与混批槽位网格交互图"
      figureRef={figureRef}
      demo={{
        playing: tourPlaying,
        onToggle: () => {
          setTourPlaying((prev) => {
            const next = !prev;
            if (next) seq.restart();
            return next;
          });
        },
        label: tourPlaying ? '停止跨阶段连播' : '跨阶段全程连播',
      }}
      onReset={() => {
        setTourPlaying(false);
        setScenario('normal');
        setStepIdx(3);
        setManualReqId(null);
        setHoveredReqId(null);
        setHoveredBlkId(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换调度情景"
          value={scenario}
          onChange={(next) => {
            setTourPlaying(false);
            setManualReqId(null);
            setHoveredReqId(null);
            setHoveredBlkId(null);
            if (next === scenario) seq.restart();
            else setScenario(next);
          }}
          options={[
            { id: 'normal', label: '正常混批' },
            { id: 'prefix', label: 'Prefix 命中' },
            { id: 'preempt', label: 'KV 不足抢占' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="选择调度步进"
              value={String(stepIdx)}
              onChange={(val) => {
                const nextIdx = Number(val);
                setTourPlaying(false);
                setManualReqId(null);
                setHoveredReqId(null);
                setHoveredBlkId(null);
                if (nextIdx === stepIdx) seq.restart();
                else setStepIdx(nextIdx);
              }}
              options={steps.map((st, idx) => ({ id: String(idx), label: st.label }))}
            />
          </div>
          <span className="wisp-tl-bar__hint">
            自动巡检当前步请求队列 · 悬停或点击请求卡定格追踪（再点恢复）
          </span>
        </div>
      }
      caption={sim.caption}
    >
      <SchedulerSvg
        sim={sim}
        beat={seq.beat}
        inspectReqId={inspectReqId}
        hoveredBlkId={hoveredBlkId}
        highlightBlocks={highlightBlocks}
        onSelectReq={(id) => {
          setTourPlaying(false);
          setManualReqId((p) => (p === id ? null : id));
        }}
        onHoverReq={setHoveredReqId}
        onHoverBlk={setHoveredBlkId}
      />
    </InteractiveFigure>
  );
}

function SchedulerSvg({
  sim,
  beat,
  inspectReqId,
  hoveredBlkId,
  highlightBlocks,
  onSelectReq,
  onHoverReq,
  onHoverBlk,
}: {
  sim: SimStep;
  beat: number;
  inspectReqId: string | null;
  hoveredBlkId: number | null;
  highlightBlocks: Set<number>;
  onSelectReq: (id: string) => void;
  onHoverReq: (id: string | null) => void;
  onHoverBlk: (bid: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const reqTone = (r: SchedulerReq): AnyTone => {
    if (r.status === 'preempted') return 'error';
    if (r.status === 'waiting') return 'neutral';
    return r.phase.startsWith('Decode') ? 'done' : 'active';
  };

  const reqLen = Math.max(1, sim.reqs.length);
  const inspectedIdx =
    inspectReqId !== null ? sim.reqs.findIndex((r) => r.id === inspectReqId) : -1;
  const blkOwnerIdx =
    inspectReqId === null && hoveredBlkId !== null
      ? sim.reqs.findIndex((r) => r.blocks.includes(hoveredBlkId))
      : -1;
  const focusReqIdx =
    inspectedIdx >= 0 ? inspectedIdx : blkOwnerIdx >= 0 ? blkOwnerIdx : beat % reqLen;
  const focusReq = sim.reqs[focusReqIdx];
  const focusReqY = 54 + Math.max(0, focusReqIdx) * 50 + 21;
  const focusBlocks = new Set<number>(focusReq?.blocks ?? []);
  const reqToPoolTone: AnyTone =
    focusReq?.status === 'preempted'
      ? 'error'
      : focusReq?.phase.startsWith('Decode')
        ? 'done'
        : 'active';

  return (
    <SvgStage
      width={700}
      height={340}
      ariaLabel="左侧请求队列与预算尺、中间 4x4 物理块池、右侧 BATCH 混批槽位网格"
    >
      <SvgLegend
        x={16}
        y={8}
        itemGap={176}
        items={[
          { label: 'Chunked Prefill / 新分配', tone: 'active' },
          { label: 'Decode / Prefix 命中', tone: 'done' },
          { label: '抢占驱逐 / B0 哨兵', tone: 'error', hatched: true },
        ]}
      />
      <text x={684} y={18} textAnchor="end" className="wisp-svg-mono" fill="var(--wisp-muted)">
        {inspectReqId ? `检视 ${inspectReqId}` : `请求 ${focusReqIdx + 1}/${sim.reqs.length}`}
      </text>

      {/* Left Column: Compact Request Queue + Budget Bar (no outer gray frame) */}
      <text x={16} y={42} className="wisp-svg-title">
        请求队列
      </text>

      {sim.reqs.map((req, i) => {
        const ry = 54 + i * 50;
        const tone = reqTone(req);
        const isSel = focusReq?.id === req.id;
        const btTex =
          req.blocks.length > 0 ? `\\text{bt}=[${req.blocks.join(',')}]` : (req.note ?? 'waiting');

        return (
          <InteractiveCell
            key={req.id}
            label={`请求 ${req.label} ${req.phase}`}
            active={isSel}
            onActivate={() => onSelectReq(req.id)}
            onHover={(h) => onHoverReq(h ? req.id : null)}
          >
            {isSel && (
              <rect
                x={13}
                y={ry - 3}
                width={192}
                height={48}
                rx={5}
                fill="none"
                stroke={toneStrokeVar(tone)}
                strokeWidth={1.9}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={16}
              y={ry}
              width={186}
              height={42}
              rx={3}
              fill={req.status === 'preempted' ? hatch('error') : toneFillVar(tone)}
              stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
              strokeWidth={isSel ? 2.1 : 1.15}
              strokeDasharray={req.status === 'waiting' ? '3 3' : undefined}
            />
            <text x={24} y={ry + 16} className="wisp-svg-mono" fill={toneStrokeVar(tone)}>
              {`${req.label} · ${req.phase}`}
            </text>
            <text
              x={194}
              y={ry + 16}
              textAnchor="end"
              className="wisp-svg-mono"
              fill={toneStrokeVar(tone)}
            >
              {req.sched > 0 ? `+${req.sched}` : req.status === 'preempted' ? 'EVICT' : 'WAIT'}
            </text>
            <SvgTex
              x={24}
              y={ry + 31}
              width={170}
              height={16}
              anchor="start"
              text={req.blocks.length > 0 ? `$${btTex}$` : btTex}
              muted
              size={11}
            />
          </InteractiveCell>
        );
      })}

      <VisualBar
        x={16}
        y={292}
        labelWidth={54}
        maxWidth={92}
        ratio={sim.used / 16}
        label="预算"
        valueText={`${sim.used}/16`}
        tone={sim.used === 16 ? 'active' : 'done'}
      />

      <FlowPath
        d={`M 203 ${focusReqY} L 222 ${focusReqY}`}
        tone={reqToPoolTone}
        active
        flow
        speed="fast"
        strokeWidth={1.9}
      />

      {/* Center Column: 4x4 Physical KV Pool */}
      <g className="wisp-svg-fade" opacity={1}>
        <text x={224} y={42} className="wisp-svg-title">
          4×4 物理 KV 池
        </text>
        <SvgTex
          x={466}
          y={39}
          width={90}
          height={18}
          anchor="end"
          tex={`\\text{free}=${sim.free}/15`}
          tone={sim.free === 0 ? 'error' : 'done'}
          size={11.5}
        />

        {sim.blocks.map((blk) => {
          const col = blk.id % 4;
          const row = Math.floor(blk.id / 4);
          const bx = 224 + col * 62;
          const by = 54 + row * 56;
          const isHi =
            highlightBlocks.has(blk.id) || (hoveredBlkId === null && focusBlocks.has(blk.id));
          const isBeatPulse =
            isHi ||
            (blk.tone === 'error' && blk.tag === 'EVICT') ||
            (blk.id === 0 && blk.tag === 'SAFE');

          return (
            <InteractiveCell
              key={blk.id}
              label={`物理块 B${blk.id} ${blk.tag}`}
              active={isHi}
              onActivate={() => onHoverBlk(blk.id)}
              onHover={(h) => onHoverBlk(h ? blk.id : null)}
            >
              <g className="wisp-svg-fade" opacity={blk.dashed && !isHi ? 0.52 : 1}>
                {isBeatPulse && (
                  <rect
                    x={bx - 2.5}
                    y={by - 2.5}
                    width={61}
                    height={53}
                    rx={4}
                    fill="none"
                    stroke={toneStrokeVar(blk.tone)}
                    strokeWidth={1.8}
                    className="wisp-svg-pulse"
                    pointerEvents="none"
                  />
                )}
                <rect
                  x={bx}
                  y={by}
                  width={56}
                  height={48}
                  rx={3}
                  fill={blk.hatched ? hatch(blk.tone) : toneFillVar(blk.tone)}
                  stroke={isHi ? 'var(--wisp-accent)' : toneStrokeVar(blk.tone)}
                  strokeWidth={isHi ? 2.1 : 1.1}
                  strokeDasharray={blk.dashed ? '3 3' : undefined}
                />
                <SvgTex
                  x={bx + 15}
                  y={by + 13}
                  width={26}
                  height={16}
                  tex={`B_{${blk.id}}`}
                  tone={blk.tone}
                  size={11}
                />
                <text x={bx + 51} y={by + 15} textAnchor="end" className="wisp-svg-note">
                  {blk.sub}
                </text>
                <text
                  x={bx + 28}
                  y={by + 36}
                  textAnchor="middle"
                  className="wisp-svg-mono"
                  fill="var(--wisp-fg)"
                >
                  {blk.tag}
                </text>
              </g>
            </InteractiveCell>
          );
        })}
      </g>

      <FlowPath
        d="M 468 158 L 488 158"
        tone={sim.used > 0 ? 'done' : 'neutral'}
        active={sim.used > 0}
        dimmed={sim.used === 0}
        dashed={sim.used === 0}
        flow={sim.used > 0}
        speed="fast"
        strokeWidth={1.9}
      />

      {/* Right Column: BATCH 16-Slot Grid */}
      <g className="wisp-svg-fade" opacity={1}>
        <text x={490} y={42} className="wisp-svg-title">
          BATCH (16 槽)
        </text>

        {sim.slots.map((slot, idx) => {
          const col = idx % 4;
          const row = Math.floor(idx / 4);
          const sx = 490 + col * 50;
          const sy = 54 + row * 56;
          const isEmpty = slot.owner === '-';
          const matchesReq =
            !isEmpty &&
            ((inspectReqId !== null && slot.owner === inspectReqId) ||
              (hoveredBlkId === null && focusReq !== undefined && slot.owner === focusReq.id));
          const isSlotPulse = !isEmpty && (matchesReq || slot.owner === 'PAD');

          return (
            <g key={idx} className="wisp-svg-fade" opacity={isEmpty ? 0.3 : 1}>
              {isSlotPulse && (
                <rect
                  x={sx - 2}
                  y={sy - 2}
                  width={48}
                  height={52}
                  rx={4}
                  fill="none"
                  stroke={toneStrokeVar(slot.tone)}
                  strokeWidth={1.6}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={sx}
                y={sy}
                width={44}
                height={48}
                rx={3}
                fill={slot.hatched ? hatch(slot.tone) : toneFillVar(slot.tone)}
                stroke={matchesReq ? 'var(--wisp-accent)' : toneStrokeVar(slot.tone)}
                strokeWidth={matchesReq ? 2.0 : 1.05}
                strokeDasharray={isEmpty ? '3 3' : undefined}
              />
              <text
                x={sx + 22}
                y={sy + 20}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill={toneStrokeVar(slot.tone)}
              >
                {slot.owner}
              </text>
              <text x={sx + 22} y={sy + 37} textAnchor="middle" className="wisp-svg-note">
                {slot.tag}
              </text>
            </g>
          );
        })}
      </g>

      {/* Bottom Formula Readout */}
      <g className="wisp-svg-fade" opacity={1}>
        <SvgTex
          x={454}
          y={308}
          width={450}
          height={24}
          tex={sim.formulaTex}
          tone={sim.used === 16 ? 'active' : 'done'}
          size={12.5}
        />
      </g>
    </SvgStage>
  );
}
