import { useId, useMemo } from 'react';
import { RichText, type Step } from 'astro-wisp/explainers';
import { motion } from 'motion/react';
import {
  SPRING,
  StageBlock,
  StatStrip,
  StepExplainer,
  assertMaxHues,
  type AnyTone,
} from '@/explainers/kit';

export type ReqStatus = 'waiting' | 'running' | 'preempted' | 'pad';

export interface SchedulerReq {
  id: string;
  label: string;
  phase: string;
  status: ReqStatus;
  scheduledTokens: number;
  blockIds: number[];
  cacheTag?: string;
}

export interface PoolBlockItem {
  id: string;
  label: string;
  sub?: string;
  topTag?: string;
  tone?: AnyTone;
  status?: 'empty' | 'active' | 'selected' | 'masked' | 'error' | 'normal';
}

export interface PagedSchedulerState {
  stepTag: string;
  formulaTex: string;
  tokenBudget: number;
  usedBudget: number;
  freeBlocks: number;
  sharedPrefixHits: number;
  blocks: PoolBlockItem[];
  reqs: SchedulerReq[];
  focusArea: 'prefix' | 'hit' | 'preempt' | 'null';
  focusLabel: string;
  focusBadge: string;
}

const BLK_COUNT = 16;

function makePool(overrides: Record<number, Partial<PoolBlockItem>>): PoolBlockItem[] {
  const base: PoolBlockItem[] = Array.from({ length: BLK_COUNT }, (_, idx) => ({
    id: `blk-${idx}`,
    label: `$B_{${idx}}$`,
    sub: idx === 0 ? 'null' : 'free',
    topTag: idx === 0 ? 'RSV' : undefined,
    tone: idx === 0 ? 'mask' : 'neutral',
    status: idx === 0 ? 'masked' : 'empty',
  }));
  for (const [k, patch] of Object.entries(overrides)) {
    const idx = Number(k);
    base[idx] = { ...base[idx], ...patch };
  }
  return base;
}

export function buildPagedSchedulerSteps(): Step<PagedSchedulerState>[] {
  const steps: Step<PagedSchedulerState>[] = [
    {
      label: '前缀入池映射',
      state: {
        stepTag: 'Prefill + Cache',
        formulaTex:
          '$B_0 = \\text{null\\_block},\\; \\text{Prefill}_A = 9\\text{ tok} \\Rightarrow B_1(\\text{0x9a}) + B_2 + B_3$',
        tokenBudget: 16,
        usedBudget: 9,
        freeBlocks: 12,
        sharedPrefixHits: 0,
        blocks: makePool({
          1: { sub: '0x9a·r1', topTag: 'SYS', tone: 'highlight', status: 'selected' },
          2: { sub: 'A[4..7]', tone: 'active', status: 'active' },
          3: { sub: 'A[8]', tone: 'active', status: 'active' },
        }),
        reqs: [
          {
            id: 'req-a',
            label: 'Req A',
            phase: 'Prefill 9',
            status: 'running',
            scheduledTokens: 9,
            blockIds: [1, 2, 3],
            cacheTag: 'hash 0x9a',
          },
          {
            id: 'req-b',
            label: 'Req B',
            phase: 'Queued',
            status: 'waiting',
            scheduledTokens: 0,
            blockIds: [],
          },
          {
            id: 'req-c',
            label: 'Req C',
            phase: 'Queued',
            status: 'waiting',
            scheduledTokens: 0,
            blockIds: [],
          },
        ],
        focusArea: 'prefix',
        focusLabel: '$B_0$ 保留为 null_block；Req A 写入系统前缀 $B_1$ (hash=0x9a, ref=1)',
        focusBadge: 'Prefix 登记 B1',
      },
      caption:
        '第 1 步（前缀入池映射）：16 块物理池保留 $B_0$ 为安全哨兵 null_block；Req A 完成 9 token Prefill，占用 $B_1\\text{–}B_3$ 并将满块 $B_1$ 按前缀哈希 0x9a 登记进 Prefix Cache（ref=1）。',
      focus: ['blk-1', 'blk-2', 'blk-3'],
    },
    {
      label: 'Prefix 共享命中',
      state: {
        stepTag: 'Prefix Hit',
        formulaTex:
          '$\\text{hash}_B(0\\text{–}3)=\\text{0x9a} \\Rightarrow \\text{ref}(B_1): 1\\to 2$',
        tokenBudget: 16,
        usedBudget: 3,
        freeBlocks: 11,
        sharedPrefixHits: 1,
        blocks: makePool({
          1: { sub: '0x9a·r2', topTag: 'HIT', tone: 'highlight', status: 'selected' },
          2: { sub: 'A[4..7]', tone: 'active', status: 'active' },
          3: { sub: 'A[8..9]', tone: 'active', status: 'active' },
          4: { sub: 'B[4..5]', tone: 'active', status: 'active' },
        }),
        reqs: [
          {
            id: 'req-a',
            label: 'Req A',
            phase: 'Decode +1',
            status: 'running',
            scheduledTokens: 1,
            blockIds: [1, 2, 3],
          },
          {
            id: 'req-b',
            label: 'Req B',
            phase: '4 hit+2 new',
            status: 'running',
            scheduledTokens: 2,
            blockIds: [1, 4],
            cacheTag: 'hit B1',
          },
          {
            id: 'req-c',
            label: 'Req C',
            phase: 'Queued',
            status: 'waiting',
            scheduledTokens: 0,
            blockIds: [],
          },
        ],
        focusArea: 'hit',
        focusLabel: 'Req B 命中共享前缀 $B_1$ (ref=2)，零重复计算并仅新配 $B_4$',
        focusBadge: '共享复用 ref=2',
      },
      caption:
        '第 2 步（Prefix 共享命中）：Req B 共享相同系统提示，KVCacheManager 直接将页表指向 $B_1$（ref=2）跳过 Prefill，仅从空闲队列分配 $B_4$ 写入后 2 个新 token。',
      focus: ['blk-1', 'blk-4'],
    },
    {
      label: '混批打满与抢占',
      state: {
        stepTag: 'Mix + Preempt',
        formulaTex:
          '$\\sum \\text{sched} = 1_A + 1_B + 14_C = 16 \\;\\xrightarrow{|\\text{free}|=0}\\; \\text{Evict(Req C)} \\Rightarrow +4\\text{ free}$',
        tokenBudget: 16,
        usedBudget: 16,
        freeBlocks: 4,
        sharedPrefixHits: 1,
        blocks: makePool({
          1: { sub: '0x9a·r2', topTag: 'HIT', tone: 'highlight', status: 'selected' },
          2: { sub: 'A[4..7]', tone: 'active', status: 'active' },
          3: { sub: 'A[8..11]', tone: 'active', status: 'active' },
          4: { sub: 'B[4..7]', tone: 'active', status: 'active' },
          5: { sub: 'evict', topTag: 'FREE', tone: 'error', status: 'error' },
          6: { sub: 'evict', topTag: 'FREE', tone: 'error', status: 'error' },
          7: { sub: 'evict', topTag: 'FREE', tone: 'error', status: 'error' },
          8: { sub: 'evict', topTag: 'FREE', tone: 'error', status: 'error' },
          9: { sub: 'D[0..3]', tone: 'neutral', status: 'normal' },
          10: { sub: 'D[4..7]', tone: 'neutral', status: 'normal' },
          11: { sub: 'D[8..11]', tone: 'neutral', status: 'normal' },
          12: { sub: 'D12-15', tone: 'neutral', status: 'normal' },
          13: { sub: 'E[0..3]', tone: 'neutral', status: 'normal' },
          14: { sub: 'E[4..7]', tone: 'neutral', status: 'normal' },
          15: { sub: 'E[8..11]', tone: 'neutral', status: 'normal' },
        }),
        reqs: [
          {
            id: 'req-a',
            label: 'Req A',
            phase: 'Decode +1',
            status: 'running',
            scheduledTokens: 1,
            blockIds: [1, 2, 3],
          },
          {
            id: 'req-b',
            label: 'Req B',
            phase: 'Decode +1',
            status: 'running',
            scheduledTokens: 1,
            blockIds: [1, 4],
          },
          {
            id: 'req-c',
            label: 'Req C',
            phase: 'PREEMPTED',
            status: 'preempted',
            scheduledTokens: 0,
            blockIds: [],
            cacheTag: 'freed B5..8',
          },
        ],
        focusArea: 'preempt',
        focusLabel: '统一配额打满 $16$ tok 后池枯竭，LIFO 抢占 Req C 回收 $B_5\\text{–}B_8$',
        focusBadge: 'LIFO 驱逐 B5..B8',
      },
      caption:
        '第 3 步（混批打满与抢占）：V1 用 num_scheduled_tokens 将 Decode（A/B 各 +1）与 Chunked Prefill（C +14）混排打满 16 预算；当 $B_9\\text{–}B_{15}$ 耗尽空闲池时，LIFO 抢占驱逐 Req C 并回收 $B_5\\text{–}B_8$。',
      focus: ['blk-5', 'blk-6', 'blk-7', 'blk-8'],
    },
    {
      label: '零号空块防护',
      state: {
        stepTag: 'Null Guard',
        formulaTex: '$\\text{Dummy / PAD} \\to B_0\\;(\\text{slot\\_mapping} = -1)$',
        tokenBudget: 16,
        usedBudget: 3,
        freeBlocks: 3,
        sharedPrefixHits: 1,
        blocks: makePool({
          0: { sub: 'null_blk', topTag: 'SAFE', tone: 'mask', status: 'masked' },
          1: { sub: '0x9a·r2', topTag: 'HIT', tone: 'highlight', status: 'selected' },
          2: { sub: 'A[4..7]', tone: 'active', status: 'active' },
          3: { sub: 'A[8..11]', tone: 'active', status: 'active' },
          4: { sub: 'B[4..7]', tone: 'active', status: 'active' },
          5: { sub: 'A[12]', tone: 'active', status: 'active' },
          9: { sub: 'D[0..3]', tone: 'neutral', status: 'normal' },
          10: { sub: 'D[4..7]', tone: 'neutral', status: 'normal' },
          11: { sub: 'D[8..11]', tone: 'neutral', status: 'normal' },
          12: { sub: 'D12-15', tone: 'neutral', status: 'normal' },
          13: { sub: 'E[0..3]', tone: 'neutral', status: 'normal' },
          14: { sub: 'E[4..7]', tone: 'neutral', status: 'normal' },
          15: { sub: 'E[8..11]', tone: 'neutral', status: 'normal' },
        }),
        reqs: [
          {
            id: 'req-a',
            label: 'Req A',
            phase: 'Decode +1',
            status: 'running',
            scheduledTokens: 1,
            blockIds: [1, 2, 3, 5],
          },
          {
            id: 'req-b',
            label: 'Req B',
            phase: 'Hold KV',
            status: 'running',
            scheduledTokens: 0,
            blockIds: [1, 4],
          },
          {
            id: 'req-c',
            label: 'Pad / Dummy',
            phase: 'slot = -1',
            status: 'pad',
            scheduledTokens: 2,
            blockIds: [0],
            cacheTag: 'PAD_SLOT_ID',
          },
        ],
        focusArea: 'null',
        focusLabel: '占位/被驱逐请求全部指向 $B_0$ (null_block) 并写入 PAD=-1',
        focusBadge: 'PAD_SLOT_ID 安全哨兵',
      },
      caption:
        '第 4 步（零号空块防护）：Req A 申请被释放的 $B_5$ 写入第 13 个 token，同时静态图补齐的 Dummy request 全部指向 $B_0$（null_block）并将 slot_mapping 置为 $-1$，KV 写入算子遇到负槽直接跳过。',
      focus: ['blk-0'],
    },
  ];

  const allTones = steps.flatMap((s) => s.state.blocks.map((b) => b.tone ?? 'neutral'));
  assertMaxHues(allTones, 3);
  return steps;
}

function reqTone(req: SchedulerReq, idx: number): AnyTone {
  if (req.status === 'preempted') return 'error';
  if (req.status === 'pad') return 'mask';
  if (req.status === 'running') return idx === 1 && req.cacheTag ? 'highlight' : 'active';
  return 'neutral';
}

function focusToneOf(area: PagedSchedulerState['focusArea']): AnyTone {
  if (area === 'null') return 'mask';
  if (area === 'preempt') return 'error';
  return 'highlight';
}

export default function PagedSchedulerExplainer({
  title = '图 2：V1 调度器、Prefix Caching 与抢占交互推演',
}: {
  title?: string;
}) {
  const steps = useMemo(() => buildPagedSchedulerSteps(), []);
  const uid = useId();

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label="vLLM V1 PagedAttention 调度器交互图"
      wide
      getFormula={(step) => step.state.formulaTex}
    >
      {(step) => {
        const s = step.state;
        const focusSet = new Set(step.focus ?? []);
        const runningReqs = s.reqs.filter((r) => r.status === 'running');
        const standbyReqs = s.reqs.filter((r) => r.status !== 'running');
        const focusTone = focusToneOf(s.focusArea);
        const budgetPct = Math.round((s.usedBudget / s.tokenBudget) * 100);
        const budgetTone: AnyTone =
          s.usedBudget === s.tokenBudget
            ? 'highlight'
            : s.focusArea === 'preempt'
              ? 'error'
              : 'active';

        const renderReqCard = (req: SchedulerReq, idx: number) => {
          const tone = reqTone(req, idx);
          return (
            <motion.div
              key={req.id}
              layout
              layoutId={`${uid}-req-${req.id}`}
              transition={SPRING}
              className="wisp-slot"
              data-tone={tone}
              data-active={req.status === 'running' ? 'true' : undefined}
              data-dashed={req.status === 'waiting' || req.status === 'pad' ? 'true' : undefined}
              style={{ alignItems: 'stretch', textAlign: 'start', padding: '0.5rem 0.625rem' }}
            >
              <div className="wisp-block__head">
                <span className="wisp-slot__label">
                  {req.label} · {req.phase}
                </span>
                <span className="wisp-pill" data-tone={tone}>
                  {req.cacheTag ?? `sched=${req.scheduledTokens} tok`}
                </span>
              </div>
              <div className="wisp-slot__sub" style={{ fontFamily: 'var(--wisp-font-mono)' }}>
                {req.blockIds.length > 0
                  ? `页表映射：${req.blockIds.map((b) => `B${b}`).join(' -> ')}`
                  : req.status === 'preempted'
                    ? '页表已清空（等待重入队列）'
                    : '尚未分配物理块'}
              </div>
            </motion.div>
          );
        };

        return (
          <>
            {/* 上半区：Running vs Waiting / Preempted 双队列 */}
            <div className="wisp-grid-2">
              <StageBlock
                title="Running 队列（活跃批与页表）"
                badge={`${runningReqs.length} req`}
                tone="active"
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {runningReqs.map((r, i) => renderReqCard(r, i))}
                </div>
              </StageBlock>

              <StageBlock
                title="Waiting / Preempted / Pad 队列"
                badge={`${standbyReqs.length} req`}
                tone={
                  s.focusArea === 'preempt' ? 'error' : s.focusArea === 'null' ? 'mask' : 'neutral'
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {standbyReqs.map((r, i) => renderReqCard(r, i))}
                </div>
              </StageBlock>
            </div>

            {/* 中间区：16 块物理 KV Pool (CSS Grid) */}
            <StageBlock
              title={
                'Physical KV Block Pool · 16 块物理池 (4 tok/块，$B_0 = \\text{null\\_block}$)'
              }
              badge={s.focusBadge}
              tone={focusTone}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
                  gap: '0.3125rem',
                }}
              >
                {s.blocks.map((blk) => {
                  const isFocus = focusSet.has(blk.id);
                  const tone = blk.tone ?? 'neutral';
                  return (
                    <motion.div
                      key={blk.id}
                      layout
                      transition={SPRING}
                      className="wisp-slot"
                      data-tone={tone}
                      data-active={isFocus ? 'true' : undefined}
                      data-dimmed={blk.status === 'empty' ? 'true' : undefined}
                      data-dashed={
                        blk.status === 'masked' || blk.status === 'empty' ? 'true' : undefined
                      }
                    >
                      {blk.topTag && (
                        <motion.span
                          layoutId={`${uid}-tag-${blk.id}`}
                          transition={SPRING}
                          className="wisp-pill"
                          data-tone={tone}
                          style={{ fontSize: '0.625rem', padding: '0 0.3rem' }}
                        >
                          {blk.topTag}
                        </motion.span>
                      )}
                      <div className="wisp-slot__label">
                        <RichText text={blk.label} />
                      </div>
                      {blk.sub && <div className="wisp-slot__sub">{blk.sub}</div>}
                    </motion.div>
                  );
                })}
              </div>

              {/* token_budget 进度条 */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                  marginTop: '0.25rem',
                }}
              >
                <div className="wisp-block__head">
                  <span className="wisp-slot__sub">
                    <RichText text={s.focusLabel} />
                  </span>
                  <span className="wisp-pill" data-tone={budgetTone}>
                    {`token_budget: ${s.usedBudget} / ${s.tokenBudget} tok`}
                  </span>
                </div>
                <div
                  style={{
                    height: '0.625rem',
                    borderRadius: '3px',
                    border: '1px solid var(--wisp-border)',
                    background: 'var(--wisp-bg)',
                    overflow: 'hidden',
                  }}
                >
                  <motion.div
                    initial={false}
                    animate={{ width: `${budgetPct}%` }}
                    transition={SPRING}
                    data-tone={budgetTone}
                    style={{
                      height: '100%',
                      background: 'var(--wisp-t-stroke, var(--wisp-accent))',
                    }}
                  />
                </div>
              </div>
            </StageBlock>

            {/* 底栏细线指标条 */}
            <StatStrip
              items={[
                {
                  label: 'token 预算占用',
                  value: `${s.usedBudget} / ${s.tokenBudget}`,
                  tone: s.usedBudget === s.tokenBudget ? 'highlight' : 'active',
                },
                {
                  label: '空闲物理块 (15 可用)',
                  value: s.freeBlocks,
                  suffix: ' blocks',
                  decimals: 0,
                  tone: s.freeBlocks <= 4 ? 'error' : 'neutral',
                },
                {
                  label: 'Prefix Cache 命中',
                  value: s.sharedPrefixHits,
                  suffix: ' block',
                  decimals: 0,
                  tone: s.sharedPrefixHits > 0 ? 'highlight' : 'neutral',
                },
                {
                  label: '当前阶段',
                  value: s.stepTag,
                  tone: s.focusArea === 'preempt' ? 'error' : 'active',
                },
              ]}
            />
          </>
        );
      }}
    </StepExplainer>
  );
}
