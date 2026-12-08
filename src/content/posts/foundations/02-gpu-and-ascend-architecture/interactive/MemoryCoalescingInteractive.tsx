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

export type CoalescingMode = 'stride1' | 'misaligned' | 'stride2' | 'stride4' | 'ascend_biu';

const COALESCING_MODES: readonly CoalescingMode[] = [
  'stride1',
  'misaligned',
  'stride2',
  'stride4',
  'ascend_biu',
];

const SWEEP_TIDS = [0, 4, 8, 12, 16, 20, 24, 31] as const;

export interface MemoryCoalescingState {
  mode: CoalescingMode;
  formulaTex: string;
  sectorsUsed: number;
  fetchedBytes: number;
  usefulBytes: number;
  efficiencyPct: number;
  metricPattern: string;
  metricTx: string;
  metricPayload: string;
  metricEfficiency: string;
}

const NUM_THREADS = 32;
const NUM_SECTORS = 16;

function addressForThread(tid: number, mode: CoalescingMode): number {
  switch (mode) {
    case 'misaligned':
      return (tid + 1) * 4;
    case 'stride2':
      return tid * 8;
    case 'stride4':
      return tid * 16;
    case 'stride1':
    case 'ascend_biu':
    default:
      return tid * 4;
  }
}

function patternTexForMode(mode: CoalescingMode): string {
  switch (mode) {
    case 'misaligned':
      return 'a[\\text{tid}+1]';
    case 'stride2':
      return 'a[\\text{tid}\\times 2]';
    case 'stride4':
      return 'a[\\text{tid}\\times 4]';
    case 'stride1':
    case 'ascend_biu':
    default:
      return 'a[\\text{tid}]';
  }
}

function buildStateFor(mode: CoalescingMode): MemoryCoalescingState {
  switch (mode) {
    case 'misaligned':
      return {
        mode,
        formulaTex:
          '$a[\\text{tid}+1] \\;\\Longrightarrow\\; 5 \\times 32\\,\\text{B},\\; \\eta = 128/160 = 80\\%$',
        sectorsUsed: 5,
        fetchedBytes: 160,
        usefulBytes: 128,
        efficiencyPct: 80,
        metricPattern: '未对齐 $a[\\text{tid}+1]$',
        metricTx: '$5$ 个 $32\\;\\text{B}$ Sector',
        metricPayload: '$160\\;\\text{B} / 128\\;\\text{B}$',
        metricEfficiency: '$80.0\\%$ ($+25\\%$ 冗余)',
      };
    case 'stride2':
      return {
        mode,
        formulaTex:
          '$a[\\text{tid}\\times 2] \\;\\Longrightarrow\\; 8 \\times 32\\,\\text{B},\\; \\eta = 50\\%$',
        sectorsUsed: 8,
        fetchedBytes: 256,
        usefulBytes: 128,
        efficiencyPct: 50,
        metricPattern: '跨步 $a[\\text{tid}\\times 2]$',
        metricTx: '$8$ 个 $32\\;\\text{B}$ Sector',
        metricPayload: '$256\\;\\text{B} / 128\\;\\text{B}$',
        metricEfficiency: '$50.0\\%$ ($2\\times$ 带宽损耗)',
      };
    case 'stride4':
      return {
        mode,
        formulaTex:
          '$a[\\text{tid}\\times 4] \\;\\Longrightarrow\\; 16 \\times 32\\,\\text{B},\\; \\eta = 25\\%$',
        sectorsUsed: 16,
        fetchedBytes: 512,
        usefulBytes: 128,
        efficiencyPct: 25,
        metricPattern: '离散 $a[\\text{tid}\\times 4]$',
        metricTx: '$16$ 个 $32\\;\\text{B}$ Sector',
        metricPayload: '$512\\;\\text{B} / 128\\;\\text{B}$',
        metricEfficiency: '$25.0\\%$ ($4\\times$ 带宽浪涌)',
      };
    case 'ascend_biu':
      return {
        mode,
        formulaTex:
          '$\\text{BIU 合并} \\iff \\text{双端连续} \\Rightarrow \\text{HBM}\\to\\text{UB}\\xrightarrow{\\text{NZ}}\\text{L1}$',
        sectorsUsed: 4,
        fetchedBytes: 128,
        usefulBytes: 128,
        efficiencyPct: 100,
        metricPattern: '昇腾 BIU 块搬',
        metricTx: '先 UB 后 L1 规避直写',
        metricPayload: '双端连续满突发',
        metricEfficiency: '解锁 $5\\;\\text{TB/s}$ L2',
      };
    case 'stride1':
    default:
      return {
        mode: 'stride1',
        formulaTex:
          '$a[\\text{tid}] \\;\\Longrightarrow\\; 4 \\times 32\\,\\text{B Sector},\\; \\eta = 100\\%$',
        sectorsUsed: 4,
        fetchedBytes: 128,
        usefulBytes: 128,
        efficiencyPct: 100,
        metricPattern: '连续 $a[\\text{tid}]$',
        metricTx: '$4$ 个 $32\\;\\text{B}$ Sector',
        metricPayload: '$128\\;\\text{B} / 128\\;\\text{B}$',
        metricEfficiency: '$100\\%$ 有效带宽',
      };
  }
}

export function buildMemoryCoalescingSteps(): Step<MemoryCoalescingState>[] {
  assertMaxHues(['active', 'done', 'error']);
  return [
    {
      label: '步长 1 连续',
      state: buildStateFor('stride1'),
      caption: 'Warp 内 32 个相邻线程读取连续元素，合并为 4 个 32 B Sector，有效带宽达 100%。',
    },
    {
      label: '错位 +1',
      state: buildStateFor('misaligned'),
      caption: '起始偏移 4 B 导致第 31 号线程跨入第 5 个 Sector，有效带宽降至 80%。',
    },
    {
      label: '步长 2',
      state: buildStateFor('stride2'),
      caption: '步长为 2 时每 Sector 仅命中半数槽位，需搬运 256 B，有效带宽腰斩至 50%。',
    },
    {
      label: '步长 4 离散',
      state: buildStateFor('stride4'),
      caption: '步长为 4 时跨满 4 条 128 B 缓存行（16 个 Sector），有效带宽跌至 25%。',
    },
    {
      label: '昇腾 BIU 块搬',
      state: buildStateFor('ascend_biu'),
      caption: '昇腾 BIU 要求源与目的双端连续，需经 MTE2 连续搬入 192 KB UB 完成 ND2NZ 再送 L1。',
    },
  ];
}

// 16 sectors across 4 x 128 B cache lines inside viewBox="0 0 700 310" (x in [16, 684])
function sectorBox(secIdx: number): { x: number; y: number; w: number; h: number } {
  const lineIdx = Math.floor(secIdx / 4);
  const inLine = secIdx % 4;
  const lineX = 16 + lineIdx * 169;
  return {
    x: lineX + 4 + inLine * 39,
    y: 168,
    w: 36,
    h: 34,
  };
}

function slotCenterX(secIdx: number, slotIdx: number): number {
  const box = sectorBox(secIdx);
  return box.x + 2 + slotIdx * 4 + 1.6;
}

export default function MemoryCoalescingInteractive({
  title = '图 3：GPU 32 字节 Sector 访存合并、昇腾 BIU 双端连续约束与双硬件存储金字塔',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);
  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<CoalescingMode>('misaligned');
  const [manualTid, setManualTid] = useState<number | null>(null);
  const [hoveredTid, setHoveredTid] = useState<number | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const isAscend = mode === 'ascend_biu';
  const isPinned = hoveredTid !== null || manualTid !== null;

  const seq = usePhaseSequence({
    beats: isAscend ? 3 : SWEEP_TIDS.length,
    beatMs: isAscend ? 1200 : 650,
    holdMs: 2200,
    resetKey: mode,
    autoPlay: true,
    paused: isPinned,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const nextMode =
            COALESCING_MODES[(COALESCING_MODES.indexOf(mode) + 1) % COALESCING_MODES.length];
          setMode(nextMode);
          setManualTid(null);
          setHoveredTid(null);
        }
      : undefined,
  });

  const s = useMemo(() => buildStateFor(mode), [mode]);
  const cutoffTid = isPinned ? 31 : (SWEEP_TIDS[seq.beat] ?? 31);
  const focusTid = isPinned ? (hoveredTid ?? manualTid!) : cutoffTid;
  const wasteBytes = Math.max(0, s.fetchedBytes - s.usefulBytes);

  const caption = useMemo(() => {
    const focusAddr = addressForThread(focusTid, mode);
    const focusSec = Math.floor(focusAddr / 32);
    const focusLine = Math.floor(focusSec / 4);
    const traceNote = !isAscend
      ? ` 当前追踪 $T_{${focusTid}} \\to \\text{addr}=${focusAddr}\\;\\text{B}$（$L_${focusLine} \\cdot S_{${focusSec}}$）。`
      : '';
    switch (mode) {
      case 'misaligned':
        return `起始偏移 $4\\;\\text{B}$ 时，$T_0\\dots T_{30}$ 落在 $L_0$（$S_0\\dots S_3$），仅 $T_{31}$ 跨入 $S_4$；硬件被迫拉回 $5\\times 32\\;\\text{B}=160\\;\\text{B}$（冗余 $32\\;\\text{B}$），有效载荷 $\\eta=80.0\\%$。${traceNote}`;
      case 'stride2':
        return `步长为 $2$ 时，$32$ 条请求散入 $8$ 个 Sector（$S_0\\dots S_7$，横跨 $L_0, L_1$），每 Sector 仅用半数槽位，实搬 $256\\;\\text{B}$ 中仅 $128\\;\\text{B}$ 有效（$\\eta=50.0\\%$）。${traceNote}`;
      case 'stride4':
        return `步长为 $4$ 时，访存跨满全部 $4$ 条 $128\\;\\text{B}$ 缓存行（$S_0\\dots S_{15}$），每 Sector 仅取走 $2$ 个 $4\\;\\text{B}$ 槽位，实搬 $512\\;\\text{B}$ 有效带宽跌至 $25.0\\%$。${traceNote}`;
      case 'ascend_biu':
        return '昇腾 BIU 仅在源与目的双端连续时合并突发：工程上先由 MTE2 将连续切片搬入 $192\\;\\text{KB}$ UB，经 Vector SIMD 原地完成 $\\text{ND} \\to \\text{FRACTAL\\_NZ}$ 后再由 MTE3 连续送往 L1，避免跨步直写掉档。';
      case 'stride1':
      default:
        return `Warp 内 $32$ 个相邻线程连续读取 $a[\\text{tid}]$（$0\\dots 127\\;\\text{B}$），全部请求合并进首条缓存行 $L_0$ 的 $S_0\\dots S_3$，零冗余字节、有效带宽达 $100\\%$。${traceNote}`;
    }
  }, [focusTid, isAscend, mode]);

  return (
    <InteractiveFigure
      title={title}
      label="访存合并事务扇出与昇腾 BIU 双端连续突发交互"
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
        label: tourPlaying ? '停止模式轮播' : '五种访存模式连播',
      }}
      onReset={() => {
        setTourPlaying(false);
        setMode('misaligned');
        setManualTid(null);
        setHoveredTid(null);
        seq.restart();
      }}
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="访存地址模式"
              value={mode}
              onChange={(nextMode) => {
                setTourPlaying(false);
                setHoveredTid(null);
                setManualTid(null);
                if (nextMode === mode) seq.restart();
                else setMode(nextMode);
              }}
              options={[
                { id: 'stride1', label: '步长 1' },
                { id: 'misaligned', label: '错位 +1' },
                { id: 'stride2', label: '步长 2' },
                { id: 'stride4', label: '步长 4' },
                { id: 'ascend_biu', label: '昇腾 BIU 块搬' },
              ]}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-tl-bar__hint">
              {isAscend ? '双路径对比：跨步直写 vs UB 中转' : '悬停或点击线程格追踪映射 Sector'}
            </span>
          </div>
        </div>
      }
      caption={caption}
    >
      {!isAscend ? (
        <GpuCoalescingSvg
          mode={mode}
          state={s}
          cutoffTid={cutoffTid}
          focusTid={focusTid}
          isPinned={isPinned}
          wasteBytes={wasteBytes}
          onSelectTid={(tid) => {
            setTourPlaying(false);
            setManualTid((prev) => (prev === tid ? null : tid));
          }}
          onHoverTid={setHoveredTid}
        />
      ) : (
        <AscendBiuSvg beat={seq.beat} />
      )}
    </InteractiveFigure>
  );
}

function GpuCoalescingSvg({
  mode,
  state,
  cutoffTid,
  focusTid,
  isPinned,
  wasteBytes,
  onSelectTid,
  onHoverTid,
}: {
  mode: CoalescingMode;
  state: MemoryCoalescingState;
  cutoffTid: number;
  focusTid: number;
  isPinned: boolean;
  wasteBytes: number;
  onSelectTid: (tid: number) => void;
  onHoverTid: (tid: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const visibleHits = useMemo(() => {
    const map = new Map<number, Set<number>>();
    const limit = Math.min(NUM_THREADS - 1, cutoffTid);
    for (let tid = 0; tid <= limit; tid++) {
      const addr = addressForThread(tid, mode);
      const secIdx = Math.floor(addr / 32);
      const slotIdx = Math.floor((addr % 32) / 4);
      if (!map.has(secIdx)) map.set(secIdx, new Set());
      map.get(secIdx)!.add(slotIdx);
    }
    return map;
  }, [cutoffTid, mode]);

  const focusAddr = addressForThread(focusTid, mode);
  const focusSec = Math.floor(focusAddr / 32);
  const focusLine = Math.floor(focusSec / 4);
  const focusSlot = Math.floor((focusAddr % 32) / 4);

  return (
    <SvgStage
      width={700}
      height={310}
      ariaLabel="Warp 32 线程到 4 条 128 B 缓存行与 16 个 32 B Sector 访存映射画布"
    >
      {/* Header & SvgTex math readout */}
      <text x={16} y={20} className="wisp-svg-title">
        Warp 32 线程
      </text>
      <SvgTex
        x={106}
        y={16}
        width={140}
        height={22}
        anchor="start"
        tex={patternTexForMode(mode)}
        tone="active"
        size={12.5}
      />
      <SvgTex
        x={684}
        y={16}
        width={250}
        height={22}
        anchor="end"
        tex={`T_{${focusTid}} \\to ${focusAddr}\\,\\text{B}\\;(L_${focusLine} \\cdot S_{${focusSec}})`}
        tone="done"
        size={12}
      />

      {/* 4 x 8-thread group labels */}
      {[0, 1, 2, 3].map((grp) => {
        const gx = 16 + grp * 169;
        return (
          <text
            key={`grp-${grp}`}
            x={gx + 79}
            y={39}
            textAnchor="middle"
            className="wisp-svg-mono"
            fill="var(--wisp-muted)"
          >
            {`T${grp * 8}–T${grp * 8 + 7}`}
          </text>
        );
      })}

      {/* 32 Interactive Thread cells (clean geometric boxes, no noisy inner text) */}
      {Array.from({ length: NUM_THREADS }, (_, tid) => {
        const grp = Math.floor(tid / 8);
        const inGrp = tid % 8;
        const tx = 16 + grp * 169 + inGrp * 20;
        const isFocus = tid === focusTid;
        const isIlluminated = tid <= cutoffTid;
        const addr = addressForThread(tid, mode);
        const sec = Math.floor(addr / 32);
        const isOverflow = mode === 'misaligned' && sec === 4;
        const tone: AnyTone = isFocus ? 'done' : isOverflow ? 'error' : 'active';

        return (
          <InteractiveCell
            key={`t-${tid}`}
            label={`线程 T${tid}，地址 ${addr} 字节，Sector S${sec}`}
            active={isFocus}
            onActivate={() => onSelectTid(tid)}
            onHover={(h) => onHoverTid(h ? tid : null)}
          >
            <g className="wisp-svg-fade" opacity={isIlluminated ? 1 : 0.32}>
              <rect
                x={tx}
                y={46}
                width={18}
                height={24}
                rx={3}
                fill={toneFillVar(tone)}
                stroke={isFocus ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                strokeWidth={isFocus ? 2 : 1}
              />
              {isFocus && <circle cx={tx + 9} cy={58} r={2.8} fill={toneStrokeVar('done')} />}
            </g>
          </InteractiveCell>
        );
      })}

      {/* Gliding focus ring around active thread cell */}
      <g
        className="wisp-svg-glide"
        style={{
          transform: `translateX(${16 + Math.floor(focusTid / 8) * 169 + (focusTid % 8) * 20}px)`,
        }}
        pointerEvents="none"
      >
        <rect
          x={-2.5}
          y={43.5}
          width={23}
          height={29}
          rx={4}
          fill="none"
          stroke={toneStrokeVar(mode === 'misaligned' && focusSec === 4 ? 'error' : 'done')}
          strokeWidth={1.8}
          className={isPinned ? undefined : 'wisp-svg-pulse'}
        />
      </g>

      {/* Mapping FlowPaths */}
      <g>
        {Array.from({ length: NUM_THREADS }, (_, tid) => {
          if (tid === focusTid || tid > cutoffTid) return null;
          const grp = Math.floor(tid / 8);
          const inGrp = tid % 8;
          const tx = 16 + grp * 169 + inGrp * 20 + 9;
          const addr = addressForThread(tid, mode);
          const sec = Math.floor(addr / 32);
          const slot = Math.floor((addr % 32) / 4);
          const sx = slotCenterX(sec, slot);
          const isOverflow = mode === 'misaligned' && sec === 4;
          return (
            <FlowPath
              key={`fp-${tid}`}
              d={`M ${tx} 70 C ${tx} 108, ${sx} 108, ${sx} 146`}
              tone={isOverflow ? 'error' : 'active'}
              active={false}
              dimmed
              arrowEnd={false}
              strokeWidth={0.95}
            />
          );
        })}

        {/* Focused thread spotlight FlowPath */}
        {(() => {
          const grp = Math.floor(focusTid / 8);
          const inGrp = focusTid % 8;
          const tx = 16 + grp * 169 + inGrp * 20 + 9;
          const sx = slotCenterX(focusSec, focusSlot);
          const isOverflow = mode === 'misaligned' && focusSec === 4;
          return (
            <FlowPath
              d={`M ${tx} 70 C ${tx} 108, ${sx} 108, ${sx} 146`}
              tone={isOverflow ? 'error' : 'done'}
              flow
              speed="fast"
              arrowEnd
              strokeWidth={2.2}
            />
          );
        })()}
      </g>

      {/* 4 x 128 B Cache Lines */}
      {[0, 1, 2, 3].map((lineIdx) => {
        const lx = 16 + lineIdx * 169;
        const isHitLine = Array.from({ length: 4 }, (_, k) =>
          visibleHits.has(lineIdx * 4 + k),
        ).some(Boolean);
        const sStart = lineIdx * 4;
        const sEnd = sStart + 3;
        return (
          <g key={`line-${lineIdx}`} className="wisp-svg-fade" opacity={isHitLine ? 1 : 0.48}>
            <rect
              x={lx}
              y={146}
              width={161}
              height={66}
              rx={4}
              fill="var(--wisp-bg)"
              stroke="var(--wisp-border)"
              strokeWidth={1}
            />
            <text
              x={lx + 80.5}
              y={160}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {`L${lineIdx} (${lineIdx * 128}–${lineIdx * 128 + 127}B)`}
            </text>
            <SvgTex
              x={lx + 80.5}
              y={224}
              width={150}
              height={20}
              tex={`S_{${sStart}}\\dots S_{${sEnd}}`}
              muted={!isHitLine}
              size={11.5}
            />
          </g>
        );
      })}

      {/* 16 x 32 B Sectors */}
      {Array.from({ length: NUM_SECTORS }, (_, si) => {
        const box = sectorBox(si);
        const hitSet = visibleHits.get(si);
        const hitCount = hitSet?.size ?? 0;
        const isHit = hitCount > 0;
        const isFocusSec = si === focusSec;
        const isOverflow = mode === 'misaligned' && si === 4;
        const secTone: AnyTone = !isHit ? 'neutral' : isOverflow ? 'error' : 'active';

        return (
          <g key={`sec-${si}`} className="wisp-svg-fade" opacity={isHit ? 1 : 0.42}>
            {isFocusSec && (
              <rect
                x={box.x - 2.5}
                y={box.y - 2.5}
                width={box.w + 5}
                height={box.h + 5}
                rx={4}
                fill="none"
                stroke={toneStrokeVar(isOverflow ? 'error' : 'done')}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={box.x}
              y={box.y}
              width={box.w}
              height={box.h}
              rx={3}
              fill={isHit ? toneFillVar(secTone) : 'var(--wisp-bg)'}
              stroke={isFocusSec ? 'var(--wisp-accent)' : toneStrokeVar(secTone)}
              strokeWidth={isFocusSec ? 2 : 1}
              strokeDasharray={!isHit ? '3 2' : undefined}
            />
            {Array.from({ length: 8 }, (_, slot) => {
              const slotHit = hitSet?.has(slot) ?? false;
              const isFocusSlot = isFocusSec && slot === focusSlot;
              const sx = box.x + 2 + slot * 4;
              const sy = box.y + 4;
              const slotTone: AnyTone = slotHit ? 'done' : isHit ? 'error' : 'neutral';
              return (
                <rect
                  key={`sl-${si}-${slot}`}
                  x={sx}
                  y={sy}
                  width={3.2}
                  height={26}
                  rx={1}
                  fill={
                    slotHit ? toneFillVar('done') : isHit ? hatch('error') : 'var(--wisp-surface)'
                  }
                  stroke={isFocusSlot ? 'var(--wisp-fg)' : toneStrokeVar(slotTone)}
                  strokeWidth={isFocusSlot ? 1.3 : 0.6}
                />
              );
            })}
          </g>
        );
      })}

      {/* Legend & single bottom VisualBar */}
      <SvgLegend
        x={16}
        y={246}
        itemGap={130}
        items={[
          { label: '有效槽 (4 B)', tone: 'done' },
          { label: '冗余拉回', tone: 'error', hatched: true },
          { label: '未触发 Sector', tone: 'neutral', dashed: true },
        ]}
      />
      <g>
        <SvgTex
          x={684}
          y={251}
          width={200}
          height={22}
          anchor="end"
          tex={`${state.sectorsUsed}/16\\;\\text{Sector} \\cdot ${state.fetchedBytes}\\,\\text{B}`}
          tone={wasteBytes > 0 ? 'error' : 'done'}
          size={12}
        />

        <VisualBar
          x={16}
          y={278}
          labelWidth={84}
          maxWidth={430}
          ratio={state.efficiencyPct / 100}
          label="有效载荷"
          valueText={`${state.usefulBytes} B / ${state.fetchedBytes} B (${state.efficiencyPct}%)`}
          tone={wasteBytes > 0 ? 'active' : 'done'}
        />
      </g>
    </SvgStage>
  );
}

function AscendBiuSvg({ beat }: { beat: number }) {
  const { hatch } = useSvgDefs();
  return (
    <SvgStage
      width={700}
      height={310}
      ariaLabel="华为昇腾 BIU 双端连续突发约束：跨步直写 L1 反例与 UB ND2NZ 中转正解对比"
    >
      {/* Top Path: Anti-pattern */}
      <text x={16} y={22} className="wisp-svg-title" fill={toneStrokeVar('error')}>
        反例：MTE2 跨步直写 L1（目的断开）
      </text>
      <SvgTex
        x={684}
        y={18}
        width={220}
        height={22}
        anchor="end"
        text="目的步长 $B_{\text{topk}} \times 32\,\text{B}$"
        tone="error"
        size={12}
      />

      {beat === 0 && (
        <rect
          x={13}
          y={33}
          width={148}
          height={64}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('active')}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={16}
        y={36}
        width={142}
        height={58}
        rx={4}
        fill={toneFillVar('active')}
        stroke={toneStrokeVar('active')}
        strokeWidth={1.3}
      />
      <text
        x={87}
        y={61}
        textAnchor="middle"
        className="wisp-svg-title"
        fill={toneStrokeVar('active')}
      >
        HBM 稀疏切片
      </text>
      <text x={87} y={79} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-fg)">
        源端 512 B 连续
      </text>

      <g className="wisp-svg-fade" opacity={beat >= 1 ? 1 : 0.25}>
        <FlowPath d="M 158 53 C 206 53, 212 42, 256 42" tone="error" dashed strokeWidth={1.5} />
        <FlowPath d="M 158 65 L 256 65" tone="error" dashed strokeWidth={1.5} />
        <FlowPath d="M 158 77 C 206 77, 212 88, 256 88" tone="error" dashed strokeWidth={1.5} />

        <rect
          x={258}
          y={36}
          width={172}
          height={58}
          rx={4}
          fill={hatch('error')}
          stroke={toneStrokeVar('error')}
          strokeWidth={1.4}
        />
        <text
          x={344}
          y={61}
          textAnchor="middle"
          className="wisp-svg-title"
          fill={toneStrokeVar('error')}
        >
          BIU 拆散突发
        </text>
        <text x={344} y={79} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-fg)">
          降档为单条小事务
        </text>
      </g>

      <g className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.28}>
        <FlowPath d="M 430 65 L 498 65" tone="error" dashed strokeWidth={1.6} />

        <rect
          x={500}
          y={36}
          width={184}
          height={58}
          rx={4}
          fill="var(--wisp-bg)"
          stroke={toneStrokeVar('error')}
          strokeWidth={1.3}
          strokeDasharray="4 3"
        />
        <text
          x={592}
          y={61}
          textAnchor="middle"
          className="wisp-svg-title"
          fill={toneStrokeVar('error')}
        >
          L1 (512 KB) 零散写
        </text>
        <text
          x={592}
          y={79}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={toneStrokeVar('error')}
        >
          L2 吞吐大幅跌档
        </text>
      </g>

      {/* Bottom Path: Correct pattern */}
      <text x={16} y={134} className="wisp-svg-title" fill={toneStrokeVar('done')}>
        正解：UB 中转实现源与目的双端连续
      </text>
      <SvgTex
        x={684}
        y={130}
        width={250}
        height={22}
        anchor="end"
        tex="\text{HBM} \xrightarrow{\text{MTE2}} \text{UB} \xrightarrow{\text{NZ}} \text{L1}"
        tone="done"
        size={12}
      />

      {beat === 0 && (
        <rect
          x={13}
          y={147}
          width={124}
          height={84}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('active')}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={16}
        y={150}
        width={118}
        height={78}
        rx={4}
        fill={toneFillVar('active')}
        stroke={toneStrokeVar('active')}
        strokeWidth={1.4}
      />
      <text
        x={75}
        y={184}
        textAnchor="middle"
        className="wisp-svg-title"
        fill={toneStrokeVar('active')}
      >
        HBM
      </text>
      <text x={75} y={204} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-fg)">
        ND 连续读
      </text>

      <g className="wisp-svg-fade" opacity={beat >= 1 ? 1 : 0.25}>
        <FlowPath d="M 134 189 L 204 189" tone="active" flow={beat >= 1} strokeWidth={2.2} />
        <text
          x={169}
          y={176}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={toneStrokeVar('active')}
        >
          MTE2
        </text>

        {beat === 1 && (
          <rect
            x={203}
            y={147}
            width={220}
            height={84}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('done')}
            strokeWidth={1.8}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={206}
          y={150}
          width={214}
          height={78}
          rx={4}
          fill={toneFillVar('done')}
          stroke={toneStrokeVar('done')}
          strokeWidth={1.6}
        />
        <text
          x={313}
          y={176}
          textAnchor="middle"
          className="wisp-svg-title"
          fill={toneStrokeVar('done')}
        >
          192 KB UB (片上中转)
        </text>
        <SvgTex
          x={313}
          y={204}
          width={190}
          height={24}
          tex="\text{ND} \xrightarrow{\text{Vector SIMD}} \text{FRACTAL\_NZ}"
          tone="done"
          size={11.5}
        />
      </g>

      <g className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.28}>
        <FlowPath d="M 420 189 L 490 189" tone="done" flow={beat >= 2} strokeWidth={2.2} />
        <text
          x={455}
          y={176}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={toneStrokeVar('done')}
        >
          MTE3
        </text>

        {beat >= 2 && (
          <rect
            x={489}
            y={147}
            width={198}
            height={84}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('done')}
            strokeWidth={1.8}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={492}
          y={150}
          width={192}
          height={78}
          rx={4}
          fill={toneFillVar('done')}
          stroke={toneStrokeVar('done')}
          strokeWidth={1.6}
        />
        <text
          x={588}
          y={184}
          textAnchor="middle"
          className="wisp-svg-title"
          fill={toneStrokeVar('done')}
        >
          512 KB L1 → Cube
        </text>
        <text x={588} y={204} textAnchor="middle" className="wisp-svg-mono" fill="var(--wisp-fg)">
          解锁 ~5 TB/s 满突发
        </text>
      </g>

      {/* Single bottom VisualBar */}
      <g className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.36}>
        <VisualBar
          x={16}
          y={274}
          labelWidth={96}
          maxWidth={410}
          ratio={1}
          label="UB 中转突发"
          valueText="100% 双端连续 (对比直写 ~25%)"
          tone="done"
        />
      </g>
    </SvgStage>
  );
}
