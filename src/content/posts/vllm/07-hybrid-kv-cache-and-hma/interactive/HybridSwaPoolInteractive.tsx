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
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type ScheduleMode = 'sync' | 'async';

export interface HybridPoolStepState {
  stepIndex: number;
  totalComputed: number;
  formulaTex: string;
}

export function buildHybridSwaPoolSteps(): Step<HybridPoolStepState>[] {
  assertMaxHues(['active', 'done', 'error']);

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
        'Prefill 9 个 token：两组各领 3 个物理块（Full 持 1..3，SWA 持 4..6）；进入单步 Decode 后 SWA 再收紧至稳态上限 2。',
    },
    {
      label: '滑出首块',
      state: {
        stepIndex: 1,
        totalComputed: 9,
        formulaTex:
          '$\\text{unprotected: } 9-3=6 \\ge 4 \\Rightarrow \\text{释块 4};\\quad \\text{protected: } (9-3)-3=3<4$',
      },
      caption:
        '已计算 9 个 token：无保护模式下跳过 6 个 token 立即归还块 4；开启在途保护扣除 3 个在途 token 后，块 4 暂缓释放。',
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
        '已计算 11 个 token：无保护模式下 SWA 逆序扫描释放块 5 并归还队头，遇到第 1 步留下的块 0 立即跳出循环。',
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
        '累计 13 个 token 申请第 4 块：无保护模式下 Full 从队头领走刚释放的块 5，若在途 Kernel 仍在读取旧窗边沿则引发覆盖风险。',
    },
  ];
}

interface PhaseSnapshot {
  t: number;
  label: string;
  computedTokens: number;
  fullBt: readonly number[];
  swaBt: readonly number[];
  freeHead: readonly number[];
  hazardBlocks: readonly number[];
  protectedHoldBlocks: readonly number[];
  recycledBlocks: readonly number[];
}

const STEP_T_VALUES = [0, 1, 2, 3, 4, 5, 6] as const;
const STEP_DEFAULT_BLOCK: Record<number, number> = {
  0: 4,
  1: 4,
  2: 5,
  3: 5,
  4: 5,
  5: 6,
  6: 6,
};

function getDiscreteSnapshot(t: number, isProtected: boolean): PhaseSnapshot {
  switch (t) {
    case 0:
      return {
        t: 0,
        label: 'Prefill 9 token',
        computedTokens: 9,
        fullBt: [1, 2, 3],
        swaBt: [4, 5, 6],
        freeHead: [7, 8, 9],
        hazardBlocks: [],
        protectedHoldBlocks: [],
        recycledBlocks: [],
      };
    case 1:
      return isProtected
        ? {
            t: 1,
            label: 'Decode 步 1（扣在途 3）',
            computedTokens: 9,
            fullBt: [1, 2, 3],
            swaBt: [4, 5, 6],
            freeHead: [7, 8, 9],
            hazardBlocks: [],
            protectedHoldBlocks: [4],
            recycledBlocks: [],
          }
        : {
            t: 1,
            label: 'Decode 步 1（立即释块 4）',
            computedTokens: 9,
            fullBt: [1, 2, 3],
            swaBt: [0, 5, 6],
            freeHead: [4, 7, 8],
            hazardBlocks: [4],
            protectedHoldBlocks: [],
            recycledBlocks: [4],
          };
    case 2:
      return isProtected
        ? {
            t: 2,
            label: 'Decode 步 2（安全释块 4）',
            computedTokens: 11,
            fullBt: [1, 2, 3],
            swaBt: [0, 5, 6],
            freeHead: [4, 7, 8],
            hazardBlocks: [],
            protectedHoldBlocks: [5],
            recycledBlocks: [4],
          }
        : {
            t: 2,
            label: 'Decode 步 2（续释块 5）',
            computedTokens: 11,
            fullBt: [1, 2, 3],
            swaBt: [0, 0, 6],
            freeHead: [5, 4, 7],
            hazardBlocks: [5],
            protectedHoldBlocks: [],
            recycledBlocks: [4, 5],
          };
    case 3:
      return isProtected
        ? {
            t: 3,
            label: 'Decode 步 3（安全复用块 4）',
            computedTokens: 13,
            fullBt: [1, 2, 3, 4],
            swaBt: [0, 5, 6, 7],
            freeHead: [8, 9, 10],
            hazardBlocks: [],
            protectedHoldBlocks: [5],
            recycledBlocks: [],
          }
        : {
            t: 3,
            label: 'Decode 步 3（跨组覆写风险）',
            computedTokens: 13,
            fullBt: [1, 2, 3, 5],
            swaBt: [0, 0, 6, 4],
            freeHead: [7, 8, 9],
            hazardBlocks: [5],
            protectedHoldBlocks: [],
            recycledBlocks: [],
          };
    case 4:
      return isProtected
        ? {
            t: 4,
            label: 'Decode 步 4（安全释块 5）',
            computedTokens: 14,
            fullBt: [1, 2, 3, 4],
            swaBt: [0, 0, 6, 7],
            freeHead: [5, 8, 9],
            hazardBlocks: [],
            protectedHoldBlocks: [],
            recycledBlocks: [5],
          }
        : {
            t: 4,
            label: 'Decode 步 4（已算 14 token）',
            computedTokens: 14,
            fullBt: [1, 2, 3, 5],
            swaBt: [0, 0, 6, 4],
            freeHead: [7, 8, 9],
            hazardBlocks: [5],
            protectedHoldBlocks: [],
            recycledBlocks: [],
          };
    case 5:
      return isProtected
        ? {
            t: 5,
            label: 'Decode 步 5（暂留块 6）',
            computedTokens: 15,
            fullBt: [1, 2, 3, 4],
            swaBt: [0, 0, 6, 7],
            freeHead: [5, 8, 9],
            hazardBlocks: [],
            protectedHoldBlocks: [6],
            recycledBlocks: [5],
          }
        : {
            t: 5,
            label: 'Decode 步 5（释块 6 遇 0 停）',
            computedTokens: 15,
            fullBt: [1, 2, 3, 5],
            swaBt: [0, 0, 0, 4],
            freeHead: [6, 7, 8],
            hazardBlocks: [6],
            protectedHoldBlocks: [],
            recycledBlocks: [6],
          };
    default:
      return isProtected
        ? {
            t: 6,
            label: 'Decode 步 6（安全扩第 5 块）',
            computedTokens: 17,
            fullBt: [1, 2, 3, 4, 5],
            swaBt: [0, 0, 6, 7, 8],
            freeHead: [9, 10, 11],
            hazardBlocks: [],
            protectedHoldBlocks: [6],
            recycledBlocks: [],
          }
        : {
            t: 6,
            label: 'Decode 步 6（Full 复用块 6）',
            computedTokens: 17,
            fullBt: [1, 2, 3, 5, 6],
            swaBt: [0, 0, 0, 4, 7],
            freeHead: [8, 9, 10],
            hazardBlocks: [6],
            protectedHoldBlocks: [],
            recycledBlocks: [],
          };
  }
}

export default function HybridSwaPoolInteractive({
  title = '图 2：16 块共享 BlockPool 中 Full 与 SWA 双组的分配、回收与在途保护',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const [mode, setMode] = useState<ScheduleMode>('sync');
  const [selBlock, setSelBlock] = useState<number | null>(null);
  const [hoverBlock, setHoverBlock] = useState<number | null>(null);
  const player = useKvPlayback(STEP_T_VALUES.length * 3, 8, 1350, () => {
    setSelBlock(null);
    setHoverBlock(null);
  });
  const stepT = Math.floor(player.frame / 3);
  const isProtected = mode === 'async';
  const snap = useMemo(() => getDiscreteSnapshot(stepT, isProtected), [stepT, isProtected]);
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
      return '$B_0$ 表示这里的块已经归还。检查哪些块可以归还时，从后往前查，遇到它就停。';
    }
    if (hazardSet.has(inspectId)) {
      return `旧的滑窗计算可能还在读 $B_{${inspectId}}$。如果把它交给别的层，新数据可能覆盖旧数据。`;
    }
    if (holdSet.has(inspectId)) {
      return `暂时保留 $B_{${inspectId}}$，等前面的计算结束再释放。`;
    }
    if (fullSet.has(inspectId)) {
      const slotIdx = snap.fullBt.indexOf(inspectId);
      return `全注意力层的第 ${slotIdx + 1} 个块是 $B_{${inspectId}}$。后面每一步都要读它。`;
    }
    if (swaSet.has(inspectId)) {
      const slotIdx = snap.swaBt.indexOf(inspectId);
      return `滑动窗口层的第 ${slotIdx + 1} 个块是 $B_{${inspectId}}$。它还在这组的页表里。`;
    }
    if (recycledSet.has(inspectId)) {
      return `滑动窗口层已经归还了 $B_{${inspectId}}$。两组都可以再申请它。`;
    }
    return `$B_{${inspectId}}$ 还在空闲队列里。`;
  }, [inspectId, hazardSet, holdSet, fullSet, swaSet, recycledSet, snap.fullBt, snap.swaBt]);

  const safeSkip = Math.max(0, snap.computedTokens - 3 - (isProtected ? 3 : 0));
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
                已归还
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
              <b>B{id}</b>
              {hazard ? <span>有风险</span> : held ? <span>暂留</span> : null}
            </button>
          );
        })}
      </div>
    );
  }
  const caption = `第 ${stepT} 步，已安排 ${snap.computedTokens} 个位置。${isProtected ? '留出 3 个还在计算的位置，' : '不等前面的计算结束，'}窗口前可跳过 ${safeSkip} 个位置。${inspectDetail}`;

  return (
    <InteractiveFigure
      title={title}
      label="16 块共享 BlockPool 中 Full 与 SWA 双组的分配、回收与在途保护"
      caption={caption}
      figureRef={player.figureRef}
      demo={player.demo}
      onReset={() => {
        setMode('sync');
        player.reset();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换在途保护模式"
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
                options={STEP_T_VALUES.map((tVal) => ({
                  id: String(tVal),
                  label: `t=${tVal}`,
                }))}
              />
            </div>
            <div className="wisp-tl-bar__right">
              <span className="wisp-tl-bar__hint">选择物理块查看所属分组</span>
            </div>
          </div>
          <KvStepper player={player}>
            B{inspectId} · {operation}
          </KvStepper>
        </>
      }
    >
      <div className="kv-compact">
        <div className="kv-compact__heading">
          <b>全注意力层</b>
          <span>保留全部历史</span>
        </div>
        {compactBlocks(snap.fullBt, 1)}
        <div className="kv-compact__heading">
          <b>滑动窗口层</b>
          <span>前 {safeSkip} 个位置可跳过</span>
        </div>
        {compactBlocks(snap.swaBt, 2)}
        <b>空闲队列最前面的 3 块</b>
        {compactBlocks(snap.freeHead, 0)}
      </div>
      <HybridPoolSvg
        snap={snap}
        beat={effBeat}
        isProtected={isProtected}
        safeSkip={safeSkip}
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
  safeSkip,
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
  safeSkip: number;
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
        tex={`B_s=4,\\; \\text{reach}=3,\\; T=${snap.computedTokens}`}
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
        tone={isProtected ? 'done' : 'error'}
        text={`安全边界 $\\text{skip} = ${snap.computedTokens} - 3${isProtected ? ' - 3' : ''} = ${safeSkip}$`}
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
            label={`物理块 B${b} (${roleTag})`}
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
            <text
              x={bx + 19}
              y={73}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={isNull ? 'var(--wisp-muted)' : toneStrokeVar(tone)}
            >
              {`B${b}`}
            </text>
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
              <text
                x={sx + 23}
                y={212}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill={toneStrokeVar(tone)}
              >
                {hasVal ? `B${bid}` : '—'}
              </text>
              <text x={sx + 23} y={226} textAnchor="middle" className="wisp-svg-note">
                {`#${idx}`}
              </text>
            </g>
          );
        })}

        {/* SWA Sliding Window Page Table (Right) */}
        <text x={362} y={182} className="wisp-svg-title">
          SWA 滑窗页表
        </text>
        <SvgTex
          x={684}
          y={178}
          width={180}
          anchor="end"
          muted
          size={11.5}
          text={isProtected ? '$\\text{in\\_flight} = 3$' : '$\\text{in\\_flight} = 0$'}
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
              <text
                x={sx + 23}
                y={212}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill={isNull ? 'var(--wisp-muted)' : toneStrokeVar(tone)}
              >
                {!hasVal ? '—' : isNull ? '0' : `B${bid}`}
              </text>
              <text x={sx + 23} y={226} textAnchor="middle" className="wisp-svg-note">
                {isHold ? '暂留' : isNull ? 'null' : `#${idx}`}
              </text>
            </g>
          );
        })}
      </g>

      {/* FreeQueue head & steady-state bound */}
      <line x1={16} y1={258} x2={684} y2={258} stroke="var(--wisp-border)" strokeWidth={1} />
      <g className="wisp-svg-fade" opacity={beat === 0 ? 0.35 : 1}>
        <text x={16} y={284} className="wisp-svg-mono" fill="var(--wisp-fg)">
          {`FreeQueue 队头: [${snap.freeHead.map((b) => `B${b}`).join(', ')}, ...]`}
        </text>
        <SvgTex
          x={684}
          y={281}
          width={260}
          anchor="end"
          muted
          size={12}
          text={'滑窗还占用 ' + swaSet.size + ' 块'}
        />
      </g>
    </SvgStage>
  );
}
