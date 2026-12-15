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
          '$\\text{Req}_A(10\\text{ tokens}) \\Rightarrow P_1(h_0) \\to P_2(h_1) \\to P_3(\\text{未满}),\\; Q_{\\text{free}} = [P_4, P_5, P_6]$',
        freeCount: 3,
        activeCount: 3,
        hitCount: 0,
        evictedCount: 0,
        hashTableSummary: 'h0 -> P1 · h1 -> P2',
        queueSummary: '队头 P4 -> P5 -> P6 队尾',
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'P1 · A[0..3]',
            value: 'ref=1',
            sublabel: '满块已缓存 h0',
            tone: 'done',
            active: true,
          },
          {
            id: 'blk-2',
            label: 'P2 · A[4..7]',
            value: 'ref=1',
            sublabel: '满块已缓存 h1',
            tone: 'done',
            active: true,
          },
          {
            id: 'blk-3',
            label: 'P3 · A[8..9]',
            value: 'ref=1',
            sublabel: '未满尾块 无哈希',
            tone: 'active',
            active: true,
          },
          {
            id: 'blk-4',
            label: 'P4 · 空闲',
            value: 'ref=0',
            sublabel: '队列待分配',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-5',
            label: 'P5 · 空闲',
            value: 'ref=0',
            sublabel: '队列待分配',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-6',
            label: 'P6 · 空闲',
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
            label: '队头 P4',
            value: 'hash=None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-5',
            label: 'P5',
            value: 'hash=None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-6',
            label: '队尾 P6',
            value: 'hash=None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
        ],
      },
      caption: 'A 用了三块。前两块已经写满，第三块只写入了两个 token 的 KV。',
    },
    {
      label: '逆序释放归入队列',
      state: {
        stepIndex: 1,
        formulaTex:
          '$\\text{free}(\\text{reversed}([P_1, P_2, P_3])) \\Rightarrow Q_{\\text{free}} = [P_3, P_4, P_5, P_6, P_2, P_1]$',
        freeCount: 6,
        activeCount: 0,
        hitCount: 0,
        evictedCount: 0,
        hashTableSummary: 'h0 -> P1 · h1 -> P2（留存可复用）',
        queueSummary: '队头 P3(无哈希) -> P4 -> P5 -> P6 -> P2(h1) -> P1(h0) 队尾',
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'P1 · 留存 h0',
            value: 'ref=0',
            sublabel: '挂入队列尾部',
            tone: 'done',
          },
          {
            id: 'blk-2',
            label: 'P2 · 留存 h1',
            value: 'ref=0',
            sublabel: '位于 P1 之前',
            tone: 'done',
          },
          {
            id: 'blk-3',
            label: 'P3 · 无哈希',
            value: 'ref=0',
            sublabel: '前置到队头',
            tone: 'highlight',
            active: true,
          },
          {
            id: 'blk-4',
            label: 'P4 · 空闲',
            value: 'ref=0',
            sublabel: '队列中段',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-5',
            label: 'P5 · 空闲',
            value: 'ref=0',
            sublabel: '队列中段',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-6',
            label: 'P6 · 空闲',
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
            label: '队头 P3',
            value: 'prepend',
            sublabel: '无哈希先复用',
            tone: 'highlight',
            active: true,
          },
          {
            id: 'q-4',
            label: 'P4',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-5',
            label: 'P5',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-6',
            label: 'P6',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
          { id: 'q-2', label: 'P2', value: 'h1', sublabel: '深层块先淘汰', tone: 'done' },
          { id: 'q-1', label: '队尾 P1', value: 'h0', sublabel: '浅前缀最后驱逐', tone: 'done' },
        ],
      },
      caption: 'A 归还了三块。没写满的 $P_3$ 排在队头，$P_2$ 和 $P_1$ 带着原来的索引排在队尾。',
    },
    {
      label: '命中后移出队列',
      state: {
        stepIndex: 2,
        formulaTex:
          '$\\text{hit} = [P_1, P_2],\\; \\text{touch}([P_1, P_2]) \\Rightarrow \\text{ref\\_cnt}: 0 \\to 1,\\; Q_{\\text{free}} = [P_3, P_4, P_5, P_6]$',
        freeCount: 4,
        activeCount: 2,
        hitCount: 2,
        evictedCount: 0,
        hashTableSummary: 'h0 -> P1(命中) · h1 -> P2(命中)',
        queueSummary: '队头 P3 -> P4 -> P5 -> P6 队尾（P1/P2 已移出）',
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'P1 · 命中 h0',
            value: 'ref=1',
            sublabel: 'O(1) 摘出队列',
            tone: 'done',
            active: true,
          },
          {
            id: 'blk-2',
            label: 'P2 · 命中 h1',
            value: 'ref=1',
            sublabel: 'O(1) 摘出队列',
            tone: 'done',
            active: true,
          },
          {
            id: 'blk-3',
            label: 'P3 · 无哈希',
            value: 'ref=0',
            sublabel: '位于队头待命',
            tone: 'highlight',
          },
          {
            id: 'blk-4',
            label: 'P4 · 空闲',
            value: 'ref=0',
            sublabel: '队列中',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-5',
            label: 'P5 · 空闲',
            value: 'ref=0',
            sublabel: '队列中',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-6',
            label: 'P6 · 空闲',
            value: 'ref=0',
            sublabel: '队列中',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
        ],
        freeQueue: [
          { id: 'q-3', label: '队头 P3', value: 'None', sublabel: '下一步弹出', tone: 'highlight' },
          {
            id: 'q-4',
            label: 'P4',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-5',
            label: 'P5',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-6',
            label: '队尾 P6',
            value: 'None',
            sublabel: '空闲',
            tone: 'neutral',
            dashed: true,
          },
        ],
      },
      caption: 'B 能复用前 8 个 token。块池把 $P_1$ 和 $P_2$ 从空闲队列里取出，引用计数各加 1。',
    },
    {
      label: '未命中分配与追加写',
      state: {
        stepIndex: 3,
        formulaTex:
          "$\\text{get\\_new\\_blocks}(1) \\to P_3,\\; \\text{block\\_table}_B = [P_1, P_2, P_3],\\; h_2' = \\text{hash}(h_1, t_{8..11})$",
        freeCount: 3,
        activeCount: 3,
        hitCount: 2,
        evictedCount: 0,
        hashTableSummary: "h0 -> P1 · h1 -> P2 · h2' -> P3",
        queueSummary: '队头 P4 -> P5 -> P6 队尾',
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'P1 · 共享 h0',
            value: 'ref=1',
            sublabel: '只读复用前缀',
            tone: 'done',
          },
          {
            id: 'blk-2',
            label: 'P2 · 共享 h1',
            value: 'ref=1',
            sublabel: '只读复用前缀',
            tone: 'done',
          },
          {
            id: 'blk-3',
            label: "P3 · 新写 h2'",
            value: 'ref=1',
            sublabel: 'B 追加写并写满',
            tone: 'active',
            active: true,
          },
          {
            id: 'blk-4',
            label: 'P4 · 空闲',
            value: 'ref=0',
            sublabel: '队列待分配',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-5',
            label: 'P5 · 空闲',
            value: 'ref=0',
            sublabel: '队列待分配',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-6',
            label: 'P6 · 空闲',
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
            label: '队头 P4',
            value: 'None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-5',
            label: 'P5',
            value: 'None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-6',
            label: '队尾 P6',
            value: 'None',
            sublabel: '未缓存',
            tone: 'neutral',
            dashed: true,
          },
        ],
      },
      caption:
        'B 需要再算 4 个 token。它从队头取出 $P_3$，写入位置 8 到 11。这一块也可以登记到索引里了。',
    },
    {
      label: '全满块逆序挂入队尾',
      state: {
        stepIndex: 4,
        formulaTex:
          '$\\text{free}(\\text{reversed}([P_1, P_2, P_3])) \\Rightarrow Q_{\\text{free}} = [P_4, P_5, P_6, P_3, P_2, P_1]$',
        freeCount: 6,
        activeCount: 0,
        hitCount: 0,
        evictedCount: 0,
        hashTableSummary: "h0 -> P1 · h1 -> P2 · h2' -> P3",
        queueSummary: "队头 P4 -> P5 -> P6 -> P3(h2') -> P2(h1) -> P1(h0) 队尾",
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'P1 · 留存 h0',
            value: 'ref=0',
            sublabel: '队尾最后淘汰',
            tone: 'done',
          },
          {
            id: 'blk-2',
            label: 'P2 · 留存 h1',
            value: 'ref=0',
            sublabel: '中段缓存块',
            tone: 'done',
          },
          {
            id: 'blk-3',
            label: "P3 · 留存 h2'",
            value: 'ref=0',
            sublabel: '深层后缀先淘汰',
            tone: 'done',
            active: true,
          },
          {
            id: 'blk-4',
            label: 'P4 · 空闲',
            value: 'ref=0',
            sublabel: '位于队头',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-5',
            label: 'P5 · 空闲',
            value: 'ref=0',
            sublabel: '未缓存',
            tone: 'neutral',
            dimmed: true,
            dashed: true,
          },
          {
            id: 'blk-6',
            label: 'P6 · 空闲',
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
            label: '队头 P4',
            value: 'None',
            sublabel: '无哈希优先用',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-5',
            label: 'P5',
            value: 'None',
            sublabel: '无哈希',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-6',
            label: 'P6',
            value: 'None',
            sublabel: '无哈希',
            tone: 'neutral',
            dashed: true,
          },
          {
            id: 'q-3',
            label: 'P3',
            value: "h2'",
            sublabel: '最深缓存先驱逐',
            tone: 'done',
            active: true,
          },
          { id: 'q-2', label: 'P2', value: 'h1', sublabel: '中层前缀', tone: 'done' },
          { id: 'q-1', label: '队尾 P1', value: 'h0', sublabel: '最浅前缀最耐久', tone: 'done' },
        ],
      },
      caption: 'B 结束了。三块都能复用，按 $P_3$、$P_2$、$P_1$ 的顺序回到队尾。',
    },
    {
      label: '池耗尽驱逐并作废索引',
      state: {
        stepIndex: 5,
        formulaTex:
          "$\\text{get\\_new\\_blocks}(5) \\to [P_4, P_5, P_6, P_3, P_2],\\; \\text{evict}(h_2', h_1),\\; Q_{\\text{free}} = [P_1]$",
        freeCount: 1,
        activeCount: 5,
        hitCount: 0,
        evictedCount: 2,
        hashTableSummary: "h0 -> P1（h1 与 h2' 已从字典作废）",
        queueSummary: '队头 P1(h0) 队尾',
        poolBlocks: [
          {
            id: 'blk-1',
            label: 'P1 · 留存 h0',
            value: 'ref=0',
            sublabel: '池内唯一幸存前缀',
            tone: 'done',
          },
          {
            id: 'blk-2',
            label: 'P2 · 驱逐重配',
            value: 'ref=1',
            sublabel: '作废 h1 -> 归 C',
            tone: 'highlight',
            active: true,
          },
          {
            id: 'blk-3',
            label: 'P3 · 驱逐重配',
            value: 'ref=1',
            sublabel: "作废 h2' -> 归 C",
            tone: 'highlight',
            active: true,
          },
          {
            id: 'blk-4',
            label: 'P4 · C[0..3]',
            value: 'ref=1',
            sublabel: '无哈希弹出分配',
            tone: 'active',
          },
          {
            id: 'blk-5',
            label: 'P5 · C[4..7]',
            value: 'ref=1',
            sublabel: '无哈希弹出分配',
            tone: 'active',
          },
          {
            id: 'blk-6',
            label: 'P6 · C[8..11]',
            value: 'ref=1',
            sublabel: '无哈希弹出分配',
            tone: 'active',
          },
        ],
        freeQueue: [
          { id: 'q-1', label: '仅余 P1', value: 'h0', sublabel: '浅前缀留存待命', tone: 'done' },
        ],
      },
      caption:
        'C 要 5 块。先取走三个没有缓存的块，再用掉 $P_3$ 和 $P_2$。只有 $P_1$ 还保留原来的索引。',
    },
  ];
}
