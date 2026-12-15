import { useMemo, useState } from 'react';
import './scheduler-step.css';
import { KvStepper, useKvPlayback } from '../../interactive/KvPlayback';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  SvgLegend,
  SvgStage,
  SvgTex,
  Tex,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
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
  position: number | null;
  tone: AnyTone;
  hatched?: boolean;
}

interface SimStep {
  label: string;
  title: string;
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
type SlotRun = [owner: string, start: number, count: number, tone: AnyTone, hatched?: boolean];

function makeBlocks(patches: Record<number, BlockPatch>): SimBlock[] {
  return Array.from({ length: 16 }, (_, id) => {
    const p = patches[id];
    if (p) return { id, tag: p[0], sub: p[1], tone: p[2], hatched: p[3] };
    if (id === 0) return { id: 0, tag: 'null', sub: '保留', tone: 'neutral', hatched: true };
    return { id, tag: 'free', sub: '-', tone: 'neutral', dashed: true };
  });
}

function makeBatch(runs: SlotRun[]): BatchSlot[] {
  const out: BatchSlot[] = [];
  for (const [owner, start, count, tone, hatched] of runs) {
    for (let i = 0; i < count && out.length < 16; i++) {
      out.push({
        owner,
        position: owner === 'PAD' ? -1 : start + i,
        tone,
        hatched,
      });
    }
  }
  while (out.length < 16) out.push({ owner: '-', position: null, tone: 'neutral' });
  return out;
}

const PAGE_SIZE = 4;
const BUDGET = 16;

interface Allocation {
  length: number;
  pages: number[];
}

function rangeLabel(owner: string, start: number, end: number) {
  return `${owner}[${start === end ? start : start + '..' + end}]`;
}

// Script just the arrivals and work per round. Derive page ownership, token
// ranges, shared references and the batch grid from the same allocation state.
export function getScenarioSteps(scenario: ScenarioKey): SimStep[] {
  const preempt = scenario === 'preempt';
  const pool = Array.from({ length: preempt ? 8 : 15 }, (_, i) => i + 1);
  const active = new Map<string, Allocation>();
  const steps: SimStep[] = [];
  const background = new Map<string, number[]>();
  if (preempt) {
    background.set('D', [9, 10, 11, 12]);
    background.set('E', [13, 14, 15]);
  }
  function append(id: string, count: number, shared: number[] = []) {
    const request = active.get(id) ?? { length: shared.length * PAGE_SIZE, pages: [...shared] };
    request.length += count;
    const needed = Math.ceil(request.length / PAGE_SIZE) - request.pages.length;
    if (needed > pool.length) throw new Error('Not enough free KV blocks for ' + id);
    request.pages.push(...pool.splice(0, needed));
    active.set(id, request);
    return [...request.pages];
  }
  function release(id: string) {
    const pages = active.get(id)?.pages ?? background.get(id) ?? [];
    active.delete(id);
    background.delete(id);
    const retained = new Set([...active.values()].flatMap((a) => a.pages));
    pool.push(...pages.filter((p) => !retained.has(p)).reverse());
    return pages;
  }
  function run(id: string, count = 1, hit = false): SchedulerReq {
    const shared = hit ? active.get('A')!.pages.slice(0, 1) : [];
    const phase = count === 1 ? 'Decode +1' : hit ? '复用 4，算 ' + count : 'Prefill ' + count;
    return {
      id,
      label: 'Req ' + id,
      phase,
      status: 'running',
      sched: count,
      blocks: append(id, count, shared),
    };
  }
  function wait(id: string, paused = false): SchedulerReq {
    return {
      id,
      label: 'Req ' + id,
      phase: paused ? '已暂停' : '等待',
      status: paused ? 'preempted' : 'waiting',
      sched: 0,
      blocks: [],
    };
  }
  function record(
    reqs: SchedulerReq[],
    title: string,
    text: string,
    evicted: number[] = [],
    pad = false,
  ) {
    const patches: Record<number, BlockPatch> = {};
    const runs: SlotRun[] = [];
    const refs = new Map<number, number>();
    for (const { pages } of active.values())
      for (const p of pages) refs.set(p, (refs.get(p) ?? 0) + 1);
    for (const [owner, pages] of background) {
      pages.forEach((p, i) => {
        patches[p] = [rangeLabel(owner, i * PAGE_SIZE, (i + 1) * PAGE_SIZE - 1), 'r=1', 'neutral'];
      });
    }
    for (const p of evicted) patches[p] = ['EVICT', 'free', 'error', true];
    let used = 0;
    for (const req of reqs) {
      if (req.status !== 'running') continue;
      used += req.sched;
      const decoding = req.phase.startsWith('Decode');
      const { length, pages } = active.get(req.id)!;
      runs.push([req.id, length - req.sched, req.sched, decoding ? 'done' : 'active']);
      pages.forEach((p, i) => {
        const start = i * PAGE_SIZE;
        const shared = scenario !== 'normal' && p === 1;
        const tag = shared
          ? '0x9a'
          : rangeLabel(req.id, start, Math.min(start + PAGE_SIZE, length) - 1);
        patches[p] = [tag, 'r=' + refs.get(p), shared ? 'done' : 'active'];
      });
    }
    if (pad) {
      runs.push(['PAD', -1, BUDGET - used, 'error', true]);
    }
    const label = 'S' + steps.length;
    const terms = reqs
      .filter((req) => req.sched)
      .map((req) => req.sched + '_' + req.id)
      .join('+');
    const formulaTex =
      (terms ? terms + '=' + used + ',\\quad ' : '') + '|\\text{free}|=' + pool.length;
    steps.push({
      label,
      title,
      reqs,
      used,
      free: pool.length,
      caption: label + '：' + text,
      formulaTex,
      blocks: makeBlocks(patches),
      slots: makeBatch(runs),
    });
  }

  if (!preempt) {
    const hit = scenario === 'prefix';
    record([wait('A')], 'A 等待调度', '请求 A 包含 9 个输入。除保留块外，15 个物理块都空着。');
    record(
      [run('A', 9)],
      'A 写入 KV',
      hit
        ? 'A 写入 9 个 token，前两块已满。后面的请求只和 A 共享第一块，图中用 0x9a 标出它的哈希。'
        : 'A 写入 9 个 token。前两块写满，第三块只用了一格。',
    );
    record(
      [run('A'), run('B', hit ? 2 : 6, hit)],
      hit ? 'B 命中前缀' : 'B 加入批次',
      hit
        ? 'B 的前 4 个输入和 A 相同，只算后 2 个。共享块现在有两条请求在用。'
        : 'A 算 1 个，B 算 6 个。B 的 6 个 token 需要两块。',
    );
    record(
      [run('A'), run('B'), run('C', 14, hit)],
      hit ? 'C 命中前缀' : 'C 加入批次',
      hit
        ? 'C 的 20 个输入里有 4 个可以复用。A、B 各算 1 个，C 本轮算 14 个，还剩 2 个。'
        : 'A、B 各算 1 个，剩下的 14 个 token 都给 C。C 还有 6 个输入要算。',
    );
    record(
      [run('A'), run('B'), run('C', hit ? 2 : 6)],
      hit ? '填满尾块' : 'C 申请新块',
      hit
        ? 'C 把位置 18、19 写进 $P_8$ 剩下的两格。A、B 也各填一格。这轮算了 4 个 token，没有申请新块。'
        : 'C 先填满原来那块的两格，再把剩下 4 个 token 写进新块。',
    );
    release('A');
    record(
      [run('B'), run('C')],
      'A 归还块',
      hit
        ? 'A 归还了两个私有块。B 和 C 各申请一块，分别写位置 8 和 20。共享块 $P_1$ 还有两条请求在用。'
        : 'A 归还 3 块。B 和 C 各拿一块，分别写位置 8 和 20。空闲块从 5 个变成 6 个。',
    );
  } else {
    // A and B are already decoding and share their first page. C does not
    // read the prefix cache in this example, including on re-admission.
    append('A', 9);
    append('B', 1, [1]);
    record(
      [run('A'), run('B'), wait('C')],
      'C 等待调度',
      'A、B 正在生成。D、E 在后台占了 7 块，池里只剩 4 块。新请求 C 包含 20 个输入。',
    );
    record(
      [run('A'), run('B'), run('C', 14)],
      'C 用完空闲块',
      '请求 C 先处理 14 个输入，分配剩下的 4 块。若要求一次预留全部输入所需的空间，C 就需要排队。',
    );
    const evicted = release('C');
    record(
      [run('A'), run('B'), wait('C', true)],
      'C 被抢占',
      'C 还要算 6 个 token，尾块却只剩两格。没有空闲块，调度器暂停 C，归还它的 4 块。',
      evicted,
    );
    const continuing = [run('A'), run('B'), wait('C')];
    release('D');
    record(
      continuing,
      'D 归还块',
      '请求 A、B 各分配 1 块。本轮结束时，D 释放 4 块，空闲块数增至 6。',
    );
    record(
      [run('A'), run('B'), run('C', 14)],
      'C 重新计算',
      'C 重新开始。这里假设 C 不读前缀缓存，所以从位置 0 重新算 14 个输入。',
    );
    record(
      [run('A'), run('B'), run('C', 6)],
      'C 完成 Prefill',
      'C 写完最后 6 个 token。多出的 8 个格子只用来对齐批次，槽号为 −1，不写 KV。',
      [],
      true,
    );
  }
  return steps;
}

export function buildPagedSchedulerSteps(): Step<PagedSchedulerState>[] {
  const normal = getScenarioSteps('normal');
  const prefix = getScenarioSteps('prefix');
  const preempt = getScenarioSteps('preempt');
  return [
    {
      label: '写入第一条请求',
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
      label: '混批用完预算',
      caption: normal[3].caption,
      state: {
        stepTag: 'Mix',
        formulaTex: `$${normal[3].formulaTex}$`,
        usedBudget: normal[3].used,
        freeBlocks: normal[3].free,
      },
    },
    {
      label: '暂停并归还块',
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
  title = '图 3：Token 计算预算与物理块分配',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const [scenario, setScenario] = useState<ScenarioKey>('prefix');
  const [selectedBlock, setSelectedBlock] = useState<number | null>(null);
  const [hoveredReqId, setHoveredReqId] = useState<string | null>(null);
  const [hoveredBlock, setHoveredBlock] = useState<number | null>(null);
  const steps = useMemo(() => getScenarioSteps(scenario), [scenario]);
  const frames = steps.flatMap((step, stepIdx) =>
    step.reqs.map((req, index) => ({ stepIdx, req, index })),
  );
  function clearSelection() {
    setSelectedBlock(null);
    setHoveredBlock(null);
    setHoveredReqId(null);
  }
  const player = useKvPlayback(frames.length, 1, 1900, clearSelection);
  const { stepIdx, req, index } = frames[player.frame];
  const sim = steps[stepIdx];
  const hoveredBlkId = hoveredBlock ?? selectedBlock;
  const owners = sim.reqs.filter((r) => hoveredBlkId !== null && r.blocks.includes(hoveredBlkId));
  const inspectReqId = hoveredReqId ?? (hoveredBlkId !== null ? (owners[0]?.id ?? null) : req.id);
  const activeReq = sim.reqs.find((r) => r.id === inspectReqId);
  function selectRequest(id: string) {
    player.seek(frames.findIndex((f) => f.stepIdx === stepIdx && f.req.id === id));
  }
  function selectBlock(id: number) {
    player.pause();
    setSelectedBlock((prev) => (prev === id ? null : id));
  }
  const operation =
    hoveredBlkId !== null
      ? 'P' +
        hoveredBlkId +
        ' · ' +
        (owners.length
          ? '请求 ' + owners.map((r) => r.id).join('、') + ' 使用'
          : hoveredBlkId === 0
            ? '保留块'
            : sim.blocks[hoveredBlkId].dashed || sim.blocks[hoveredBlkId].tag === 'EVICT'
              ? '空闲块'
              : '后台请求占用')
      : '请求 ' +
        (activeReq ?? req).id +
        ' · ' +
        ((activeReq ?? req).sched
          ? '计算 ' + (activeReq ?? req).sched + ' 个 token'
          : (activeReq ?? req).phase);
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
      figureRef={player.figureRef}
      demo={player.demo}
      onReset={() => {
        setScenario('prefix');
        player.reset();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换调度情景"
          value={scenario}
          onChange={(next) => {
            setScenario(next);
            player.seek(next === 'prefix' ? 1 : 0);
          }}
          options={[
            { id: 'normal', label: '正常混批' },
            { id: 'prefix', label: '前缀命中' },
            { id: 'preempt', label: 'KV 不足抢占' },
          ]}
        />
      }
      controls={
        <>
          <div className="wisp-tl-bar">
            <div className="wisp-tl-bar__left kv-schedule-step">
              <Segmented
                ariaLabel="调度步骤"
                value={String(stepIdx)}
                onChange={(val) => {
                  const i = Number(val);
                  const first = frames.findIndex((f) => f.stepIdx === i);
                  player.preview(first, first + steps[i].reqs.length - 1);
                }}
                options={steps.map((st, idx) => ({
                  id: String(idx),
                  label: `${st.label}\u2003${st.title}`,
                }))}
              />
            </div>
            <span className="wisp-tl-bar__hint">选择请求或物理块查看映射</span>
          </div>
          <KvStepper player={player}>{operation}</KvStepper>
        </>
      }
      caption={sim.caption}
    >
      <div className="kv-compact">
        <div className="kv-compact__heading">
          <b>本轮计算</b>
          <span>
            用掉 {sim.used} / {BUDGET} 个 token
          </span>
        </div>
        <div className="kv-compact__grid" data-cols="8">
          {sim.slots.map((slot, i) => (
            <span
              key={i}
              className="kv-compact__cell"
              data-kind={slot.owner === '-' ? 'empty' : slot.tone}
              data-selected={slot.owner === inspectReqId || undefined}
            >
              {slot.owner === '-' ? '空' : slot.owner === 'PAD' ? '补' : slot.owner}
            </span>
          ))}
        </div>
        {sim.reqs.map((req) => (
          <button
            key={req.id}
            type="button"
            className="kv-compact__row"
            aria-pressed={inspectReqId === req.id}
            onClick={() => selectRequest(req.id)}
          >
            <b>{req.id}</b>
            <span className="kv-compact__blocks">
              {req.blocks.length ? (
                <Tex tex={req.blocks.map((p) => `P_{${p}}`).join('\\;')} />
              ) : (
                '还没分配'
              )}
            </span>
            <span>{req.sched ? '算 ' + req.sched + ' 个' : req.phase}</span>
          </button>
        ))}
        <div className="kv-compact__heading">
          <b>物理块</b>
          <span>空闲 {sim.free} / 15 块</span>
        </div>
        <div className="kv-compact__grid">
          {sim.blocks.map((block) => {
            const shared = block.tag === '0x9a';
            const name =
              block.id === 0
                ? '保留'
                : block.tag === 'free'
                  ? '空闲'
                  : block.tag === 'EVICT'
                    ? '刚归还'
                    : shared
                      ? '引用 ' + block.sub.slice(2)
                      : block.tag;
            return (
              <button
                type="button"
                aria-pressed={selectedBlock === block.id}
                onClick={() => selectBlock(block.id)}
                className="kv-compact__cell"
                key={block.id}
                data-kind={block.dashed ? 'empty' : block.tone}
                data-selected={highlightBlocks.has(block.id) || undefined}
              >
                <b>
                  <Tex tex={`P_{${block.id}}`} />
                </b>
                <span>{name}</span>
              </button>
            );
          })}
        </div>
      </div>
      <SchedulerSvg
        sim={sim}
        beat={index}
        inspectReqId={inspectReqId}
        hoveredBlkId={hoveredBlkId}
        highlightBlocks={highlightBlocks}
        onSelectReq={selectRequest}
        onHoverReq={setHoveredReqId}
        onHoverBlk={setHoveredBlock}
        onSelectBlock={selectBlock}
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
  onSelectBlock,
}: {
  sim: SimStep;
  beat: number;
  inspectReqId: string | null;
  hoveredBlkId: number | null;
  highlightBlocks: Set<number>;
  onSelectReq: (id: string) => void;
  onHoverReq: (id: string | null) => void;
  onSelectBlock: (bid: number) => void;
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
        itemGap={144}
        items={[
          { label: '处理输入 / 新分配', tone: 'active' },
          { label: '生成 / 前缀命中', tone: 'done' },
          { label: '抢占驱逐 / 填充槽位', tone: 'error', hatched: true },
          { label: 'P0 保留', tone: 'neutral', hatched: true },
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
                rx={4}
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
        <SvgTex
          x={224}
          y={38}
          width={128}
          height={20}
          anchor="start"
          size={12}
          text={'$4 \\times 4$ 物理 KV 池'}
        />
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
          const isBeatPulse = isHi || (blk.tone === 'error' && blk.tag === 'EVICT');

          return (
            <InteractiveCell
              key={blk.id}
              label={`物理块 P${blk.id} ${blk.tag}`}
              active={isHi}
              onActivate={() => onSelectBlock(blk.id)}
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
                  tex={`P_{${blk.id}}`}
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
              <SvgTex
                x={sx + 22}
                y={sy + 34}
                width={42}
                height={18}
                size={11.5}
                tone={slot.tone}
                text={
                  slot.position === null
                    ? '空闲'
                    : slot.position < 0
                      ? '$-1$'
                      : `$t_{${slot.position}}$`
                }
              />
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
