import type { Step } from '@/interactive/kit';
import { assertMaxHues, type AnyTone } from '@/interactive/kit';

export interface PoolBlockSlot {
  id: string;
  label: string;
  value: string;
  sublabel: string;
  tone: AnyTone;
  active?: boolean;
  dimmed?: boolean;
  dashed?: boolean;
}

export interface QueueNodeSlot {
  id: string;
  label: string;
  value: string;
  sublabel: string;
  tone: AnyTone;
  active?: boolean;
  dimmed?: boolean;
  dashed?: boolean;
}

export interface PrefixCacheLruState {
  stepIndex: number;
  formulaTex: string;
  freeCount: number;
  activeCount: number;
  hitCount: number;
  evictedCount: number;
  hashTableSummary: string;
  queueSummary: string;
  poolBlocks: readonly PoolBlockSlot[];
  freeQueue: readonly QueueNodeSlot[];
}

export function buildPrefixCacheLruSteps(): Step<PrefixCacheLruState>[] {
  assertMaxHues(['active', 'highlight', 'done']);

  return [
    {
      label: '前缀分配与哈希入表',
      state: {
        stepIndex: 0,
        formulaTex:
          '$\\text{Req}_A(10\\text{ tokens}) \\Rightarrow B_1(H_0) \\to B_2(H_1) \\to B_3(\\text{未满}),\\; Q_{\\text{free}} = [B_4, B_5, B_6]$',
        freeCount: 3,
        activeCount: 3,
        hitCount: 0,
        evictedCount: 0,
        hashTableSummary: 'H0 -> B1 · H1 -> B2',
        queueSummary: '队头 B4 -> B5 -> B6 队尾',
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'B1 · A[0..3]',
            value: 'ref=1',
            sublabel: '满块已缓存 H0',
            tone: 'done',
            active: true,
          },
          {
            id: 'blk-2',
            label: 'B2 · A[4..7]',
            value: 'ref=1',
            sublabel: '满块已缓存 H1',
            tone: 'done',
            active: true,
          },
          {
            id: 'blk-3',
            label: 'B3 · A[8..9]',
            value: 'ref=1',
            sublabel: '未满尾块 无哈希',
            tone: 'active',
            active: true,
          },
          {
            id: 'blk-4',
            label: 'B4 · 空闲',
            value: 'ref=0',
            sublabel: '队列待分配',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-5',
            label: 'B5 · 空闲',
            value: 'ref=0',
            sublabel: '队列待分配',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-6',
            label: 'B6 · 空闲',
            value: 'ref=0',
            sublabel: '队列待分配',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
        ],
        freeQueue: [
          {
            id: 'q-4',
            label: '队头 B4',
            value: 'hash=None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-5',
            label: 'B5',
            value: 'hash=None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-6',
            label: '队尾 B6',
            value: 'hash=None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
        ],
      },
      caption: 'A 用了三块。前两块已经写满，第三块只有两个位置写了 KV。',
    },
    {
      label: '逆序释放归入队列',
      state: {
        stepIndex: 1,
        formulaTex:
          '$\\text{free}(\\text{reversed}([B_1, B_2, B_3])) \\Rightarrow Q_{\\text{free}} = [B_3, B_4, B_5, B_6, B_2, B_1]$',
        freeCount: 6,
        activeCount: 0,
        hitCount: 0,
        evictedCount: 0,
        hashTableSummary: 'H0 -> B1 · H1 -> B2（留存可复用）',
        queueSummary: '队头 B3(无哈希) -> B4 -> B5 -> B6 -> B2(H1) -> B1(H0) 队尾',
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'B1 · 留存 H0',
            value: 'ref=0',
            sublabel: '挂入队列尾部',
            tone: 'done',
          },
          {
            id: 'blk-2',
            label: 'B2 · 留存 H1',
            value: 'ref=0',
            sublabel: '位于 B1 之前',
            tone: 'done',
          },
          {
            id: 'blk-3',
            label: 'B3 · 无哈希',
            value: 'ref=0',
            sublabel: '前置到队头',
            tone: 'highlight',
            active: true,
          },
          {
            id: 'blk-4',
            label: 'B4 · 空闲',
            value: 'ref=0',
            sublabel: '队列中段',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-5',
            label: 'B5 · 空闲',
            value: 'ref=0',
            sublabel: '队列中段',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-6',
            label: 'B6 · 空闲',
            value: 'ref=0',
            sublabel: '队列中段',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
        ],
        freeQueue: [
          {
            id: 'q-3',
            label: '队头 B3',
            value: 'prepend',
            sublabel: '无哈希先复用',
            tone: 'highlight',
            active: true,
          },
          {
            id: 'q-4',
            label: 'B4',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-5',
            label: 'B5',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-6',
            label: 'B6',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
          { id: 'q-2', label: 'B2', value: 'H1', sublabel: '深层块先淘汰', tone: 'done' },
          { id: 'q-1', label: '队尾 B1', value: 'H0', sublabel: '浅前缀最后驱逐', tone: 'done' },
        ],
      },
      caption: 'A 归还了三块。没写满的 $B_3$ 排在队头，$B_2$ 和 $B_1$ 带着原来的索引排在队尾。',
    },
    {
      label: '链式命中与摘除',
      state: {
        stepIndex: 2,
        formulaTex:
          '$\\text{hit} = [B_1, B_2],\\; \\text{touch}([B_1, B_2]) \\Rightarrow \\text{ref\\_cnt}: 0 \\to 1,\\; Q_{\\text{free}} = [B_3, B_4, B_5, B_6]$',
        freeCount: 4,
        activeCount: 2,
        hitCount: 2,
        evictedCount: 0,
        hashTableSummary: 'H0 -> B1(命中) · H1 -> B2(命中)',
        queueSummary: '队头 B3 -> B4 -> B5 -> B6 队尾（B1/B2 已摘除）',
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'B1 · 命中 H0',
            value: 'ref=1',
            sublabel: 'O(1) 摘出队列',
            tone: 'done',
            active: true,
          },
          {
            id: 'blk-2',
            label: 'B2 · 命中 H1',
            value: 'ref=1',
            sublabel: 'O(1) 摘出队列',
            tone: 'done',
            active: true,
          },
          {
            id: 'blk-3',
            label: 'B3 · 无哈希',
            value: 'ref=0',
            sublabel: '位于队头待命',
            tone: 'highlight',
          },
          {
            id: 'blk-4',
            label: 'B4 · 空闲',
            value: 'ref=0',
            sublabel: '队列中',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-5',
            label: 'B5 · 空闲',
            value: 'ref=0',
            sublabel: '队列中',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-6',
            label: 'B6 · 空闲',
            value: 'ref=0',
            sublabel: '队列中',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
        ],
        freeQueue: [
          { id: 'q-3', label: '队头 B3', value: 'None', sublabel: '下一步弹出', tone: 'highlight' },
          {
            id: 'q-4',
            label: 'B4',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-5',
            label: 'B5',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-6',
            label: '队尾 B6',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
        ],
      },
      caption: 'B 能复用前 8 个位置。块池把 $B_1$ 和 $B_2$ 从空闲队列里取出，引用计数各加 1。',
    },
    {
      label: '未命中分配与追加写',
      state: {
        stepIndex: 3,
        formulaTex:
          "$\\text{get\\_new\\_blocks}(1) \\to B_3,\\; \\text{block\\_table}_B = [B_1, B_2, B_3],\\; H_2' = \\text{hash}(H_1, t_{8..11})$",
        freeCount: 3,
        activeCount: 3,
        hitCount: 2,
        evictedCount: 0,
        hashTableSummary: "H0 -> B1 · H1 -> B2 · H2' -> B3",
        queueSummary: '队头 B4 -> B5 -> B6 队尾',
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'B1 · 共享 H0',
            value: 'ref=1',
            sublabel: '只读复用前缀',
            tone: 'done',
          },
          {
            id: 'blk-2',
            label: 'B2 · 共享 H1',
            value: 'ref=1',
            sublabel: '只读复用前缀',
            tone: 'done',
          },
          {
            id: 'blk-3',
            label: "B3 · 新写 H2'",
            value: 'ref=1',
            sublabel: 'B 追加写并写满',
            tone: 'active',
            active: true,
          },
          {
            id: 'blk-4',
            label: 'B4 · 空闲',
            value: 'ref=0',
            sublabel: '队列待分配',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-5',
            label: 'B5 · 空闲',
            value: 'ref=0',
            sublabel: '队列待分配',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-6',
            label: 'B6 · 空闲',
            value: 'ref=0',
            sublabel: '队列待分配',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
        ],
        freeQueue: [
          {
            id: 'q-4',
            label: '队头 B4',
            value: 'None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-5',
            label: 'B5',
            value: 'None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-6',
            label: '队尾 B6',
            value: 'None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
        ],
      },
      caption:
        'B 需要再算 4 个位置。它从队头取出 $B_3$，写入位置 8 到 11。这一块也可以登记到索引里了。',
    },
    {
      label: '全满块逆序挂入队尾',
      state: {
        stepIndex: 4,
        formulaTex:
          '$\\text{free}(\\text{reversed}([B_1, B_2, B_3])) \\Rightarrow Q_{\\text{free}} = [B_4, B_5, B_6, B_3, B_2, B_1]$',
        freeCount: 6,
        activeCount: 0,
        hitCount: 0,
        evictedCount: 0,
        hashTableSummary: "H0 -> B1 · H1 -> B2 · H2' -> B3",
        queueSummary: "队头 B4 -> B5 -> B6 -> B3(H2') -> B2(H1) -> B1(H0) 队尾",
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'B1 · 留存 H0',
            value: 'ref=0',
            sublabel: '队尾最后淘汰',
            tone: 'done',
          },
          {
            id: 'blk-2',
            label: 'B2 · 留存 H1',
            value: 'ref=0',
            sublabel: '中段缓存块',
            tone: 'done',
          },
          {
            id: 'blk-3',
            label: "B3 · 留存 H2'",
            value: 'ref=0',
            sublabel: '深层后缀先淘汰',
            tone: 'done',
            active: true,
          },
          {
            id: 'blk-4',
            label: 'B4 · 空闲',
            value: 'ref=0',
            sublabel: '位于队头',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-5',
            label: 'B5 · 空闲',
            value: 'ref=0',
            sublabel: '未缓存',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-6',
            label: 'B6 · 空闲',
            value: 'ref=0',
            sublabel: '未缓存',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
        ],
        freeQueue: [
          {
            id: 'q-4',
            label: '队头 B4',
            value: 'None',
            sublabel: '无哈希优先用',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-5',
            label: 'B5',
            value: 'None',
            sublabel: '无哈希',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-6',
            label: 'B6',
            value: 'None',
            sublabel: '无哈希',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-3',
            label: 'B3',
            value: "H2'",
            sublabel: '最深缓存先驱逐',
            tone: 'done',
            active: true,
          },
          { id: 'q-2', label: 'B2', value: 'H1', sublabel: '中层前缀', tone: 'done' },
          { id: 'q-1', label: '队尾 B1', value: 'H0', sublabel: '最浅前缀最耐久', tone: 'done' },
        ],
      },
      caption: 'B 结束了。三块都能复用，按 $B_3$、$B_2$、$B_1$ 的顺序回到队尾。',
    },
    {
      label: '池耗尽驱逐并作废索引',
      state: {
        stepIndex: 5,
        formulaTex:
          "$\\text{get\\_new\\_blocks}(5) \\to [B_4, B_5, B_6, B_3, B_2],\\; \\text{evict}(H_2', H_1),\\; Q_{\\text{free}} = [B_1]$",
        freeCount: 1,
        activeCount: 5,
        hitCount: 0,
        evictedCount: 2,
        hashTableSummary: "H0 -> B1（H1 与 H2' 已从字典作废）",
        queueSummary: '队头 B1(H0) 队尾',
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'B1 · 留存 H0',
            value: 'ref=0',
            sublabel: '池内唯一幸存前缀',
            tone: 'done',
          },
          {
            id: 'blk-2',
            label: 'B2 · 驱逐重配',
            value: 'ref=1',
            sublabel: '作废 H1 -> 归 C',
            tone: 'highlight',
            active: true,
          },
          {
            id: 'blk-3',
            label: 'B3 · 驱逐重配',
            value: 'ref=1',
            sublabel: "作废 H2' -> 归 C",
            tone: 'highlight',
            active: true,
          },
          {
            id: 'blk-4',
            label: 'B4 · C[0..3]',
            value: 'ref=1',
            sublabel: '无哈希弹出分配',
            tone: 'active',
          },
          {
            id: 'blk-5',
            label: 'B5 · C[4..7]',
            value: 'ref=1',
            sublabel: '无哈希弹出分配',
            tone: 'active',
          },
          {
            id: 'blk-6',
            label: 'B6 · C[8..11]',
            value: 'ref=1',
            sublabel: '无哈希弹出分配',
            tone: 'active',
          },
        ],
        freeQueue: [
          { id: 'q-1', label: '仅余 B1', value: 'H0', sublabel: '浅前缀留存待命', tone: 'done' },
        ],
      },
      caption:
        'C 要 5 块。先取走三个没有缓存的块，再用掉 $B_3$ 和 $B_2$。只有 $B_1$ 还保留原来的索引。',
    },
  ];
}
