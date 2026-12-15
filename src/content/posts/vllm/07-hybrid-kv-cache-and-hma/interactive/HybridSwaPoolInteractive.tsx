import { useMemo, useState } from 'react';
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
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type ScheduleMode = 'sync' | 'async';

interface PhaseSnapshot {
  scheduled: number;
  boundary: number;
  safeBoundary: number;
  fullBt: readonly number[];
  swaBt: readonly number[];
  freeHead: readonly number[];
  hazardBlocks: readonly number[];
  protectedHoldBlocks: readonly number[];
  recycledBlocks: readonly number[];
}

const progress = [9, 9, 11, 13, 14, 15, 17];
const STEP_DEFAULT_BLOCK = [4, 4, 5, 5, 5, 6, 6];
const BLOCK_SIZE = 4;
const IN_FLIGHT = 3;
const HISTORY = 3;

// Both strategies see the same in-flight reads. Only the reclamation rule changes.
export function buildHybridSwaPoolSteps(protect = false): Step<PhaseSnapshot>[] {
  const full = [1, 2, 3];
  const windowPages = [4, 5, 6];
  const free = Array.from({ length: 9 }, (_, i) => i + 7);
  const released = new Map<number, number>();
  return progress.map((scheduled, t) => {
    const safeBoundary = Math.max(0, scheduled - IN_FLIGHT - HISTORY);
    const optimistic = Math.max(0, scheduled - HISTORY);
    const boundary = protect ? safeBoundary : optimistic;
    const held: number[] = [];
    const recycled: number[] = [];
    if (t > 0) {
      // Store the exclusive end of the old page even after Full reuses its ID.
      for (let i = Math.floor(optimistic / BLOCK_SIZE) - 1; i >= 0; i--) {
        const id = windowPages[i];
        const end = (i + 1) * BLOCK_SIZE;
        if (!id) break;
        if (end > boundary) {
          held.push(id);
          continue;
        }
        windowPages[i] = 0;
        released.set(id, end);
        recycled.push(id);
      }
      free.unshift(...recycled);
      while (full.length < Math.ceil(scheduled / BLOCK_SIZE)) {
        full.push(free.shift()!);
        windowPages.push(free.shift()!);
      }
    }
    const hazards = [...released].filter(([, end]) => end > safeBoundary).map(([id]) => id);
    const label = t === 0 ? 'Prefill 分配完成' : t === 1 ? '首次检查回收' : '更新窗口和页表';
    const caption =
      t === 0
        ? '两组各取三块，还没有检查回收。'
        : `还有 ${IN_FLIGHT} 个 token 未执行完，安全边界为 ${safeBoundary}。本策略按 ${boundary} 检查整块。`;
    return {
      label,
      caption,
      state: {
        scheduled,
        boundary,
        safeBoundary,
        fullBt: [...full],
        swaBt: [...windowPages],
        freeHead: free.slice(0, 3),
        hazardBlocks: hazards,
        protectedHoldBlocks: held,
        recycledBlocks: recycled,
      },
    };
  });
}

export default function HybridSwaPoolInteractive({
  title = '图 2：SWA 旧块的回收时机与覆盖风险',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const [mode, setMode] = useState<ScheduleMode>('sync');
  const [selBlock, setSelBlock] = useState<number | null>(null);
  const [hoverBlock, setHoverBlock] = useState<number | null>(null);
  const steps = useMemo(() => buildHybridSwaPoolSteps(mode === 'async'), [mode]);
  const player = useKvPlayback(steps.length * 3, 0, 1350, () => {
    setSelBlock(null);
    setHoverBlock(null);
  });
  const stepT = Math.floor(player.frame / 3);
  const isProtected = mode === 'async';
  const { state: snap, label, caption: summary } = steps[stepT];
  const inspectId = hoverBlock ?? selBlock ?? STEP_DEFAULT_BLOCK[stepT];
  const effBeat =
    hoverBlock !== null || (selBlock !== null && !player.playing) ? 2 : player.frame % 3;
  const operation = ['检查物理块', '查找页表映射', '对照两组的保留范围'][effBeat];
  const fullSet = useMemo(() => new Set(snap.fullBt), [snap.fullBt]);
  const swaSet = useMemo(() => new Set(snap.swaBt.filter((b) => b > 0)), [snap.swaBt]);
  const hazardSet = useMemo(() => new Set(snap.hazardBlocks), [snap.hazardBlocks]);
  const holdSet = useMemo(() => new Set(snap.protectedHoldBlocks), [snap.protectedHoldBlocks]);
  const recycledSet = useMemo(() => new Set(snap.recycledBlocks), [snap.recycledBlocks]);

  const inspectDetail = useMemo(() => {
    if (inspectId === 0) {
      return '$P_0$ 表示这里的块已经归还。检查哪些块可以归还时，从后往前查，遇到它就停。';
    }
    if (hazardSet.has(inspectId)) {
      return fullSet.has(inspectId)
        ? `Full 组已取得 $P_{${inspectId}}$，旧窗口仍可能读取它，存在覆盖风险。`
        : `$P_{${inspectId}}$ 已入队，旧窗口仍可能读取它。`;
    }
    if (holdSet.has(inspectId)) {
      return `暂时保留 $P_{${inspectId}}$，等前面的计算结束再释放。`;
    }
    if (fullSet.has(inspectId)) {
      const slotIdx = snap.fullBt.indexOf(inspectId);
      return `Full 组的第 ${slotIdx + 1} 个块是 $P_{${inspectId}}$。后面每一步都要读它。`;
    }
    if (swaSet.has(inspectId)) {
      const slotIdx = snap.swaBt.indexOf(inspectId);
      return `SWA 组的第 ${slotIdx + 1} 个块是 $P_{${inspectId}}$。它还在这组的页表里。`;
    }
    if (recycledSet.has(inspectId)) {
      return `SWA 组已经归还了 $P_{${inspectId}}$。两组都可以再申请它。`;
    }
    return `$P_{${inspectId}}$ 还在空闲队列里。`;
  }, [inspectId, hazardSet, holdSet, fullSet, swaSet, recycledSet, snap.fullBt, snap.swaBt]);

  function selectBlock(id: number) {
    player.pause();
    setSelBlock(id);
  }

  function compactBlocks(ids: readonly number[], zone: number) {
    return (
      <div className="kv-compact__grid" data-cols="5" data-zone={effBeat === zone || undefined}>
        {ids.map((id, i) => {
          if (!id)
            return (
              <span key={i} className="kv-compact__cell" data-kind="empty">
                <b>
                  <Tex tex="P_0" />
                </b>
                <span>已归还</span>
              </span>
            );
          const hazard = hazardSet.has(id);
          const held = holdSet.has(id);
          return (
            <button
              key={i}
              type="button"
              className="kv-compact__cell"
              data-kind={
                hazard
                  ? 'error'
                  : held
                    ? 'done'
                    : fullSet.has(id) || swaSet.has(id)
                      ? 'active'
                      : 'empty'
              }
              data-current={(effBeat === zone && id === inspectId) || undefined}
              aria-pressed={id === inspectId}
              onClick={() => selectBlock(id)}
            >
              <b>
                <Tex tex={`P_{${id}}`} />
              </b>
              {hazard ? <span>有风险</span> : held ? <span>暂留</span> : null}
            </button>
          );
        })}
      </div>
    );
  }
  const caption = `t=${stepT} · ${label}，已安排 ${snap.scheduled} 个 token。${summary}${inspectDetail}`;

  return (
    <InteractiveFigure
      title={title}
      label="Full 组与 SWA 组共享 16 块的 BlockPool，演示分配、回收与异步保护"
      caption={caption}
      figureRef={player.figureRef}
      demo={player.demo}
      onReset={() => {
        setMode('sync');
        player.reset();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换异步保护模式"
          value={mode}
          onChange={(next) => {
            const current = selBlock;
            setMode(next);
            player.preview(stepT * 3, stepT * 3 + 2);
            setSelBlock(current);
          }}
          options={[
            { id: 'sync', label: '立即归还' },
            { id: 'async', label: '等计算完成' },
          ]}
        />
      }
      controls={
        <>
          <div className="wisp-tl-bar">
            <div className="wisp-tl-bar__left">
              <Segmented
                ariaLabel="选择离散推进步 t=0..6"
                value={String(stepT)}
                onChange={(val) => {
                  const i = Number(val);
                  player.preview(i * 3, i * 3 + 2);
                }}
                options={steps.map((_, i) => ({ id: String(i), label: `t=${i}` }))}
              />
            </div>
            <div className="wisp-tl-bar__right">
              <span className="wisp-tl-bar__hint">选择物理块查看所属分组</span>
            </div>
          </div>
          <KvStepper player={player}>
            P{inspectId} · {operation}
          </KvStepper>
        </>
      }
    >
      <div className="kv-compact">
        <div className="kv-compact__heading">
          <b>Full 组</b>
          <span>保留全部历史</span>
        </div>
        {compactBlocks(snap.fullBt, 1)}
        <div className="kv-compact__heading">
          <b>SWA 组</b>
          <span>可安全跳过 {snap.safeBoundary} 个 token</span>
        </div>
        {compactBlocks(snap.swaBt, 2)}
        <b>空闲队列最前面的 3 块</b>
        {compactBlocks(snap.freeHead, 0)}
      </div>
      <HybridPoolSvg
        snap={snap}
        beat={effBeat}
        isProtected={isProtected}
        inspectId={inspectId}
        fullSet={fullSet}
        swaSet={swaSet}
        hazardSet={hazardSet}
        holdSet={holdSet}
        recycledSet={recycledSet}
        onSelectBlock={selectBlock}
        onHoverBlock={setHoverBlock}
      />
    </InteractiveFigure>
  );
}

function HybridPoolSvg({
  snap,
  beat,
  isProtected,
  inspectId,
  fullSet,
  swaSet,
  hazardSet,
  holdSet,
  recycledSet,
  onSelectBlock,
  onHoverBlock,
}: {
  snap: PhaseSnapshot;
  beat: number;
  isProtected: boolean;
  inspectId: number;
  fullSet: ReadonlySet<number>;
  swaSet: ReadonlySet<number>;
  hazardSet: ReadonlySet<number>;
  holdSet: ReadonlySet<number>;
  recycledSet: ReadonlySet<number>;
  onSelectBlock: (id: number) => void;
  onHoverBlock: (id: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const poolX = (b: number) => 16 + b * 42;
  const fullSlotX = (idx: number) => 76 + idx * 52;
  const swaSlotX = (idx: number) => 424 + idx * 52;

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="16 块共享物理 BlockPool 与 Full/SWA 双逻辑页表步进演化画布"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={114}
        items={[
          { label: 'Full 占用', tone: 'active' },
          { label: 'SWA 活跃', tone: 'done' },
          { label: '已回收 / null', tone: 'neutral', dashed: true },
          { label: '覆盖风险', tone: 'error', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={210}
        anchor="end"
        muted
        size={12}
        tex={`B_s=4,\\; \\text{reach}=3,\\; T=${snap.scheduled}`}
      />

      {/* 16 Physical Blocks in shared BlockPool */}
      <text x={16} y={44} className="wisp-svg-title">
        共享物理池 BlockPool
      </text>
      <SvgTex
        x={684}
        y={42}
        width={280}
        anchor="end"
        size={12}
        tone={isProtected ? 'done' : hazardSet.size ? 'error' : 'neutral'}
        text={`回收边界 $\\text{skip} = ${snap.scheduled} - 3${isProtected ? ' - 3' : ''} = ${snap.boundary}$`}
      />

      {Array.from({ length: 16 }, (_, b) => {
        const bx = poolX(b);
        const isNull = b === 0;
        const isHazard = hazardSet.has(b);
        const isHold = holdSet.has(b);
        const isFull = fullSet.has(b);
        const isSwa = swaSet.has(b);
        const isRecycled = recycledSet.has(b);
        const isInspected = inspectId === b;

        const tone: AnyTone = isHazard
          ? 'error'
          : isFull
            ? 'active'
            : isSwa || isHold
              ? 'done'
              : 'neutral';

        const roleTag = isNull
          ? 'null'
          : isHazard
            ? isFull
              ? '覆写'
              : '风险'
            : isHold
              ? '暂留'
              : isFull
                ? 'Full'
                : isSwa
                  ? 'SWA'
                  : isRecycled
                    ? '队头'
                    : 'Free';

        const isBeatPulse = beat === 0 && (isInspected || isHazard || isHold || isRecycled);

        return (
          <InteractiveCell
            key={`pool-${b}`}
            label={`物理块 P${b} (${roleTag})`}
            active={isInspected}
            onActivate={() => onSelectBlock(b)}
            onHover={(h) => onHoverBlock(h ? b : null)}
          >
            {isBeatPulse && (
              <rect
                x={bx - 2.5}
                y={51.5}
                width={43}
                height={51}
                rx={4}
                fill="none"
                stroke={toneStrokeVar(tone)}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={bx}
              y={54}
              width={38}
              height={46}
              rx={3}
              fill={isHazard ? hatch('error') : isNull ? hatch('neutral') : toneFillVar(tone)}
              stroke={isInspected ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
              strokeWidth={isInspected ? 2.2 : 1.15}
              strokeDasharray={isNull || (!isFull && !isSwa && !isHazard) ? '3 2' : undefined}
            />
            <SvgTex
              x={bx + 19}
              y={69}
              width={38}
              height={18}
              size={12}
              tex={`P_{${b}}`}
              tone={tone}
            />
            <text x={bx + 19} y={90} textAnchor="middle" className="wisp-svg-note">
              {roleTag}
            </text>
          </InteractiveCell>
        );
      })}

      {/* Clean whitespace corridor: pointer FlowPaths from page tables up to BlockPool */}
      {snap.fullBt.map((bid, idx) => {
        const sx = fullSlotX(idx) + 23;
        const px = poolX(bid) + 19;
        const active = beat >= 1 && (inspectId === bid || (beat === 1 && hazardSet.has(bid)));
        return (
          <FlowPath
            key={`fp-full-${idx}-${bid}`}
            d={`M ${sx} 194 C ${sx} 152, ${px} 148, ${px} 102`}
            tone={hazardSet.has(bid) ? 'error' : 'active'}
            active={active}
            dimmed={beat === 0 || !active}
            dashed={beat === 0}
            flow={active && (inspectId === bid || hazardSet.has(bid))}
            strokeWidth={active ? 1.9 : 1.2}
          />
        );
      })}

      {snap.swaBt.map((bid, idx) => {
        if (bid === 0) return null;
        const sx = swaSlotX(idx) + 23;
        const px = poolX(bid) + 19;
        const active = beat >= 1 && (inspectId === bid || (beat === 1 && holdSet.has(bid)));
        return (
          <FlowPath
            key={`fp-swa-${idx}-${bid}`}
            d={`M ${sx} 194 C ${sx} 152, ${px} 148, ${px} 102`}
            tone={holdSet.has(bid) || !hazardSet.has(bid) ? 'done' : 'error'}
            active={active}
            dimmed={beat === 0 || !active}
            dashed={beat === 0}
            flow={active && (inspectId === bid || holdSet.has(bid))}
            strokeWidth={active ? 1.9 : 1.2}
          />
        );
      })}

      {/* Full Attention Page Table (Left) */}
      <g className="wisp-svg-fade" opacity={beat === 0 ? 0.42 : 1}>
        <text x={16} y={182} className="wisp-svg-title">
          Full 页表
        </text>
        <text x={16} y={218} className="wisp-svg-mono" fill="var(--wisp-muted)">
          Full BT
        </text>
        {[0, 1, 2, 3, 4].map((idx) => {
          const bid = snap.fullBt[idx];
          const sx = fullSlotX(idx);
          const hasVal = bid !== undefined;
          const isHazard = hasVal && hazardSet.has(bid);
          const isInspected = hasVal && inspectId === bid;
          const tone: AnyTone = !hasVal ? 'neutral' : isHazard ? 'error' : 'active';
          const isSlotPulse = beat === 2 && hasVal && (isInspected || isHazard);
          return (
            <g key={`fbt-${idx}`} opacity={hasVal ? 1 : 0.32}>
              {isSlotPulse && (
                <rect
                  x={sx - 2.5}
                  y={191.5}
                  width={51}
                  height={45}
                  rx={4}
                  fill="none"
                  stroke={toneStrokeVar(tone)}
                  strokeWidth={1.8}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={sx}
                y={194}
                width={46}
                height={40}
                rx={3}
                fill={isHazard ? hatch('error') : toneFillVar(tone)}
                stroke={isInspected ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                strokeWidth={isInspected ? 2.1 : 1.15}
                strokeDasharray={hasVal ? undefined : '3 2'}
              />
              <SvgTex
                x={sx + 23}
                y={208}
                width={44}
                height={17}
                size={12}
                tone={tone}
                text={hasVal ? `$P_{${bid}}$` : '—'}
              />
              <SvgTex x={sx + 23} y={224} width={44} height={16} size={11} muted tex={`L_${idx}`} />
            </g>
          );
        })}

        {/* SWA Sliding Window Page Table (Right) */}
        <text x={362} y={182} className="wisp-svg-title">
          SWA 页表
        </text>
        <SvgTex
          x={684}
          y={178}
          width={180}
          anchor="end"
          muted
          size={11.5}
          text={`未完成 $${IN_FLIGHT}$ 个 token`}
        />
        <text x={362} y={218} className="wisp-svg-mono" fill="var(--wisp-muted)">
          SWA BT
        </text>
        {[0, 1, 2, 3, 4].map((idx) => {
          const bid = snap.swaBt[idx];
          const sx = swaSlotX(idx);
          const hasVal = bid !== undefined;
          const isNull = bid === 0;
          const isHold = hasVal && holdSet.has(bid);
          const isInspected = hasVal && inspectId === bid;
          const tone: AnyTone = !hasVal || isNull ? 'neutral' : 'done';
          const isSlotPulse = beat === 2 && hasVal && (isInspected || isHold || isNull);
          return (
            <g key={`sbt-${idx}`} opacity={hasVal ? 1 : 0.32}>
              {isSlotPulse && (
                <rect
                  x={sx - 2.5}
                  y={191.5}
                  width={51}
                  height={45}
                  rx={4}
                  fill="none"
                  stroke={toneStrokeVar(tone)}
                  strokeWidth={1.8}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={sx}
                y={194}
                width={46}
                height={40}
                rx={3}
                fill={isNull ? hatch('neutral') : toneFillVar(tone)}
                stroke={isInspected ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                strokeWidth={isInspected ? 2.1 : 1.15}
                strokeDasharray={!hasVal || isNull ? '3 2' : undefined}
              />
              <SvgTex
                x={sx + 23}
                y={208}
                width={44}
                height={17}
                size={12}
                tone={tone}
                text={hasVal ? `$P_{${bid}}$` : '—'}
              />
              <SvgTex
                x={sx + 23}
                y={224}
                width={44}
                height={16}
                size={11}
                muted
                text={isHold ? '暂留' : isNull ? 'null' : `$L_${idx}$`}
              />
            </g>
          );
        })}
      </g>

      {/* FreeQueue head & steady-state bound */}
      <line x1={16} y1={258} x2={684} y2={258} stroke="var(--wisp-border)" strokeWidth={1} />
      <g className="wisp-svg-fade" opacity={beat === 0 ? 0.35 : 1}>
        <SvgTex
          x={16}
          y={281}
          anchor="start"
          width={350}
          height={20}
          size={12}
          text={`FreeQueue 队头 $[${snap.freeHead.map((b) => `P_{${b}}`).join(', ')}, \\ldots]$`}
        />
        <SvgTex
          x={684}
          y={281}
          width={260}
          anchor="end"
          muted
          size={12}
          text={'SWA 还占用 ' + swaSet.size + ' 块'}
        />
      </g>
    </SvgStage>
  );
}
