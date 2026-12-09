import { useRef, useState } from 'react';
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
  usePhaseSequence,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type DeepEpMode = 'normal' | 'll';

export interface DeepEpDispatchInteractiveProps {
  title?: string;
}

interface TokenRouteSpec {
  id: string;
  rank: 0 | 1;
  tokIdx: number;
  kind: 'text' | 'image' | 'pad';
  experts: readonly number[];
}

const TOKEN_ROUTES: readonly TokenRouteSpec[] = [
  { id: 'r0t0', rank: 0, tokIdx: 0, kind: 'text', experts: [1, 5] },
  { id: 'r0t1', rank: 0, tokIdx: 1, kind: 'text', experts: [0, 4] },
  { id: 'r0t2', rank: 0, tokIdx: 2, kind: 'image', experts: [5, 7] },
  { id: 'r0t3', rank: 0, tokIdx: 3, kind: 'pad', experts: [] },
  { id: 'r1t0', rank: 1, tokIdx: 0, kind: 'text', experts: [1, 6] },
  { id: 'r1t1', rank: 1, tokIdx: 1, kind: 'text', experts: [2, 5] },
  { id: 'r1t2', rank: 1, tokIdx: 2, kind: 'image', experts: [3, 4] },
  { id: 'r1t3', rank: 1, tokIdx: 3, kind: 'pad', experts: [] },
];

const LEGEND_ITEMS = [
  { label: 'Dispatch / 本地路由', tone: 'active' as const },
  { label: '跨卡转发 / 选中专家', tone: 'highlight' as const },
  { label: 'Grouped GEMM / Combine', tone: 'done' as const },
  { label: 'PAD=-1 / 闲置槽', tone: 'neutral' as const, hatched: true },
];

const MAX_M_LL = 4;

export function DeepEpDispatchInteractive({
  title = '图 5：DeepEP Normal 变长路由与 Low-Latency 无锁双向纯缓冲生命周期',
}: DeepEpDispatchInteractiveProps) {
  assertMaxHues(['active', 'highlight', 'done']);

  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<DeepEpMode>('normal');
  const [manualExpert, setManualExpert] = useState<number | null>(null);
  const [hoverExpert, setHoverExpert] = useState<number | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const isPinned = hoverExpert !== null || manualExpert !== null;

  const seq = usePhaseSequence({
    beats: 8,
    beatMs: 800,
    holdMs: 2200,
    resetKey: mode,
    autoPlay: true,
    paused: isPinned,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          setHoverExpert(null);
          setManualExpert(null);
          setMode((prev) => (prev === 'normal' ? 'll' : 'normal'));
        }
      : undefined,
  });

  const activeExpert = hoverExpert ?? manualExpert ?? seq.beat;
  const ownerRank: 0 | 1 = activeExpert < 4 ? 0 : 1;
  const localExpertIdx = activeExpert % 4;

  const incomingTokens = TOKEN_ROUTES.filter((tk) => tk.experts.includes(activeExpert));
  const localCount = incomingTokens.filter((tk) => tk.rank === ownerRank).length;
  const remoteCount = incomingTokens.filter((tk) => tk.rank !== ownerRank).length;

  const caption =
    mode === 'normal'
      ? `Normal 机间 NVLink/RDMA 路由（选中 Rank ${ownerRank} · $E_${activeExpert}$）：共接收 ${incomingTokens.length} 个有效 token（本地 ${localCount} + 跨卡 ${remoteCount}，跳过 $t_3$ 补齐行）。TokenLayout 打包 FP8 激活与 4B int32 缩放经 AllToAllV 落入变长接收缓冲，再由 Grouped GEMM 与全双工 Combine 回传 BF16。`
      : `Low-Latency 无锁双向纯缓冲（选中 Rank ${ownerRank} · $E_${activeExpert}$）：IBGDA 设备端直写对称缓冲 $[E_{\\text{local}}=4,\\, M_{\\max}=${MAX_M_LL},\\, 7168]$，有效占 ${incomingTokens.length} 槽、余 ${MAX_M_LL - incomingTokens.length} 槽保持隔离。零主机同步且支持 CUDA Graph，Grouped GEMM 后经同一对称池无锁 Combine 回传。`;

  return (
    <InteractiveFigure
      title={title}
      label="DeepEP Normal 变长分发与 Low-Latency 无锁对称缓冲交互图解"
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
        label: tourPlaying ? '停止通信模式连播' : '通信模式与专家连播',
      }}
      caption={caption}
      onReset={() => {
        setTourPlaying(false);
        setMode('normal');
        setManualExpert(null);
        setHoverExpert(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 DeepEP 通信缓冲模式"
          value={mode}
          onChange={(nextMode) => {
            setTourPlaying(false);
            setHoverExpert(null);
            setManualExpert(null);
            if (nextMode === mode) seq.restart();
            else setMode(nextMode);
          }}
          options={[
            { id: 'normal', label: 'Normal 机间 NVLink/RDMA 路由' },
            { id: 'll', label: 'Low-Latency 无锁双向纯缓冲' },
          ]}
        />
      }
      controls={
        <div className="wisp-step-meta" style={{ width: '100%' }}>
          <div className="wisp-step-meta__controls">
            <span className="wisp-stage-hint">
              点击或悬停任意 Rank / 专家单元（E0..E7），追踪 AllToAllV 到 Combine 完整生命周期
            </span>
          </div>
          <span className="wisp-play-status">
            {`R${ownerRank}·E${activeExpert} (local ${localExpertIdx}) · M=${incomingTokens.length}`}
          </span>
        </div>
      }
    >
      <DeepEpStageSvg
        mode={mode}
        beat={3}
        activeExpert={activeExpert}
        ownerRank={ownerRank}
        localExpertIdx={localExpertIdx}
        incomingTokens={incomingTokens}
        onSelectExpert={(expertId) => {
          setTourPlaying(false);
          setManualExpert((prev) => (prev === expertId ? null : expertId));
        }}
        onHoverExpert={setHoverExpert}
      />
    </InteractiveFigure>
  );
}

function DeepEpStageSvg({
  mode,
  beat,
  activeExpert,
  ownerRank,
  localExpertIdx,
  incomingTokens,
  onSelectExpert,
  onHoverExpert,
}: {
  mode: DeepEpMode;
  beat: number;
  activeExpert: number;
  ownerRank: 0 | 1;
  localExpertIdx: number;
  incomingTokens: readonly TokenRouteSpec[];
  onSelectExpert: (expertId: number) => void;
  onHoverExpert: (expertId: number | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const isNormal = mode === 'normal';

  const tokenY = (rank: 0 | 1, idx: number) => (rank === 0 ? 52 : 168) + idx * 24;

  const expertBoxPos = (eid: number) => {
    const r = eid < 4 ? 0 : 1;
    const local = eid % 4;
    return {
      x: 222,
      y: (r === 0 ? 52 : 168) + local * 24,
      w: 108,
      h: 21,
    };
  };

  const targetExpertPos = expertBoxPos(activeExpert);

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="Token 路由到 Rank/Expert 经 AllToAllV 或 IBGDA 进入 Grouped GEMM 与 Combine 生命周期画布"
    >
      <SvgLegend x={16} y={10} items={LEGEND_ITEMS} itemGap={142} />
      <SvgTex
        x={684}
        y={15}
        width={190}
        height={22}
        anchor="end"
        size={11.5}
        tone={isNormal ? 'active' : 'highlight'}
        tex={
          isNormal
            ? '\\text{recv\\_x} \\in [\\sum M_e, 7168]'
            : '[E_{\\text{local}}, M_{\\max}, 7168]\\;(\\text{对称})'
        }
      />

      {/* 第 1 列：Rank 0 / Rank 1 源 Token 矩阵 (t3 为 PAD=-1) */}
      {([0, 1] as const).map((rk) => (
        <g key={`src-rank-${rk}`}>
          <text x={16} y={rk === 0 ? 44 : 160} className="wisp-svg-title">
            {`Rank ${rk} 输入 (T=4)`}
          </text>
          {[0, 1, 2, 3].map((ti) => {
            const tk = TOKEN_ROUTES.find((item) => item.rank === rk && item.tokIdx === ti)!;
            const y = tokenY(rk, ti);
            const isPad = tk.kind === 'pad';
            const hitsSelected = tk.experts.includes(activeExpert);
            const isRemoteHop = hitsSelected && rk !== ownerRank;
            const tone: AnyTone = isPad
              ? 'neutral'
              : hitsSelected
                ? isRemoteHop
                  ? 'highlight'
                  : 'active'
                : 'neutral';

            return (
              <g key={tk.id} opacity={isPad || hitsSelected ? 1 : 0.48} className="wisp-svg-fade">
                {hitsSelected && (
                  <rect
                    x={14}
                    y={y - 2}
                    width={136}
                    height={25}
                    rx={4}
                    fill="none"
                    stroke={toneStrokeVar(tone)}
                    strokeWidth={1.8}
                    className="wisp-svg-pulse"
                    pointerEvents="none"
                  />
                )}
                <rect
                  x={16}
                  y={y}
                  width={132}
                  height={21}
                  rx={3}
                  fill={isPad ? hatch('neutral') : toneFillVar(tone)}
                  stroke={toneStrokeVar(tone)}
                  strokeWidth={hitsSelected ? 1.6 : 1}
                  strokeDasharray={isPad ? '3 2' : undefined}
                />
                <SvgTex
                  x={22}
                  y={y + 10.5}
                  width={48}
                  height={16}
                  anchor="start"
                  size={11}
                  tone={hitsSelected ? tone : undefined}
                  muted={isPad}
                  tex={`t_${ti}${tk.kind === 'image' ? '^{\\text{img}}' : ''}`}
                />
                <text
                  x={142}
                  y={y + 14}
                  textAnchor="end"
                  className="wisp-svg-mono"
                  fill={isPad ? 'var(--wisp-muted)' : 'var(--wisp-fg)'}
                >
                  {isPad ? 'PAD=-1' : `-> E${tk.experts[0]},E${tk.experts[1]}`}
                </text>
              </g>
            );
          })}
        </g>
      ))}

      {/* 连线：命中的 Token -> 目标 Expert (展示本地 vs 跨卡 AllToAllV / IBGDA) */}
      {TOKEN_ROUTES.map((tk) => {
        if (!tk.experts.includes(activeExpert)) return null;
        const sy = tokenY(tk.rank, tk.tokIdx) + 10.5;
        const ty = targetExpertPos.y + targetExpertPos.h / 2;
        const isRemote = tk.rank !== ownerRank;
        return (
          <FlowPath
            key={`hop-${tk.id}`}
            d={`M 148 ${sy} C 184 ${sy}, 186 ${ty}, 220 ${ty}`}
            tone={isRemote ? 'highlight' : 'active'}
            active={beat >= 1}
            dimmed={beat < 1}
            flow={beat >= 1}
            dashed={isRemote && isNormal}
            speed={isNormal ? 'normal' : 'fast'}
            strokeWidth={1.7}
          />
        );
      })}

      {/* 第 2 列：可点击 Rank / Expert 路由目标单元格 */}
      {([0, 1] as const).map((rk) => (
        <g key={`exp-group-${rk}`}>
          <text x={222} y={rk === 0 ? 44 : 160} className="wisp-svg-title">
            {`Rank ${rk} 专家 (点击选中)`}
          </text>
          {[0, 1, 2, 3].map((localIdx) => {
            const eid = rk * 4 + localIdx;
            const box = expertBoxPos(eid);
            const cnt = TOKEN_ROUTES.filter((tk) => tk.experts.includes(eid)).length;
            const isSel = eid === activeExpert;
            const tone: AnyTone = isSel ? 'highlight' : rk === 0 ? 'active' : 'done';

            return (
              <InteractiveCell
                key={`exp-${eid}`}
                label={`Rank ${rk} 专家 E${eid}，接收 ${cnt} 个 token`}
                active={isSel}
                onActivate={() => onSelectExpert(eid)}
                onHover={(h) => onHoverExpert(h ? eid : null)}
              >
                {isSel && (
                  <rect
                    x={box.x - 2.5}
                    y={box.y - 2.5}
                    width={box.w + 5}
                    height={box.h + 5}
                    rx={4}
                    fill="none"
                    stroke={toneStrokeVar('highlight')}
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
                  fill={toneFillVar(tone)}
                  stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                  strokeWidth={isSel ? 2.1 : 1.05}
                />
                <SvgTex
                  x={box.x + 8}
                  y={box.y + 10.5}
                  width={36}
                  height={16}
                  anchor="start"
                  size={11}
                  tone={tone}
                  tex={`E_${eid}`}
                />
                <text
                  x={box.x + box.w - 8}
                  y={box.y + 14}
                  textAnchor="end"
                  className="wisp-svg-mono"
                  fill={isSel ? toneStrokeVar('highlight') : 'var(--wisp-fg)'}
                >
                  {`M=${cnt}`}
                </text>
              </InteractiveCell>
            );
          })}
        </g>
      ))}

      {/* 第 3 列：缓冲生命周期 -> Grouped GEMM -> Combine */}
      {/* 3A: Dispatch 缓冲与载荷打包 */}
      <rect
        x={364}
        y={46}
        width={154}
        height={216}
        rx={4}
        fill="var(--wisp-surface)"
        stroke={isNormal ? toneStrokeVar('active') : toneStrokeVar('highlight')}
        strokeWidth={1.2}
      />
      <text
        x={374}
        y={64}
        className="wisp-svg-title"
        fill={isNormal ? toneStrokeVar('active') : toneStrokeVar('highlight')}
      >
        {isNormal ? 'AllToAllV 变长接收池' : 'IBGDA 无锁对称缓冲'}
      </text>
      <text x={374} y={80} className="wisp-svg-mono" fill="var(--wisp-fg)">
        {isNormal ? 'TokenLayout + psum[-1]' : `BatchedExperts [4, ${MAX_M_LL}, H]`}
      </text>

      {/* 展示选中 Expert 的接收缓冲槽位 */}
      <text x={374} y={102} className="wisp-svg-lbl">
        {`E${activeExpert} (slot ${localExpertIdx}) 缓冲视图:`}
      </text>
      {Array.from({ length: isNormal ? Math.max(1, incomingTokens.length) : MAX_M_LL }, (_, i) => {
        const tk = incomingTokens[i];
        const sy = 110 + i * 24;
        const filled = Boolean(tk);
        const isRemote = filled && tk.rank !== ownerRank;
        const slotTone: AnyTone = !filled ? 'neutral' : isRemote ? 'highlight' : 'active';
        return (
          <g
            key={`buf-slot-${i}`}
            className="wisp-svg-glide"
            opacity={beat >= 1 ? 1 : 0.28}
            style={{ transform: beat >= 1 ? 'translateX(0px)' : 'translateX(-6px)' }}
          >
            <rect
              x={374}
              y={sy}
              width={134}
              height={20}
              rx={3}
              fill={filled ? toneFillVar(slotTone) : hatch('neutral')}
              stroke={toneStrokeVar(slotTone)}
              strokeWidth={1.05}
              strokeDasharray={filled ? undefined : '3 2'}
            />
            <text
              x={441}
              y={sy + 13.5}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={filled ? 'var(--wisp-fg)' : 'var(--wisp-muted)'}
            >
              {filled
                ? isNormal
                  ? `R${tk.rank}·t${tk.tokIdx} | sf_int32`
                  : `R${tk.rank}·t${tk.tokIdx} | 原子写`
                : '空槽 (mask 跳过)'}
            </text>
          </g>
        );
      })}

      {/* 缓冲生命周期说明框 */}
      <rect
        x={374}
        y={212}
        width={134}
        height={40}
        rx={3}
        fill="var(--wisp-bg)"
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      <text x={382} y={228} className="wisp-svg-mono" fill="var(--wisp-fg)">
        {isNormal ? 'PaddedStandard 桶' : 'return_recv_hook'}
      </text>
      <text x={382} y={244} className="wisp-svg-note">
        {isNormal ? '设备 psum 置 -1 零同步' : '无锁双缓冲 · 兼容静态图'}
      </text>

      {/* 第 4 列：Grouped GEMM 与 Combine 回传 */}
      <g className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.38}>
        {beat === 2 && (
          <rect
            x={545}
            y={43}
            width={142}
            height={104}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('done')}
            strokeWidth={2}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={548}
          y={46}
          width={136}
          height={98}
          rx={4}
          fill={toneFillVar('done')}
          stroke={toneStrokeVar('done')}
          strokeWidth={1.3}
        />
        <text x={558} y={64} className="wisp-svg-title" fill={toneStrokeVar('done')}>
          Grouped GEMM
        </text>
        <text x={558} y={80} className="wisp-svg-mono" fill="var(--wisp-fg)">
          {isNormal ? `Swizzle F8_128x4` : `Batched GEMM (M=${incomingTokens.length})`}
        </text>
        <SvgTex
          x={616}
          y={104}
          width={122}
          height={22}
          size={11}
          tone="done"
          tex={`Y_${activeExpert} = \\sigma(X W_1) W_2`}
        />
        <text x={558} y={134} className="wisp-svg-note">
          {`Rank ${ownerRank} 本地消费 ${incomingTokens.length} 行`}
        </text>
      </g>

      <g className="wisp-svg-fade" opacity={beat >= 3 ? 1 : 0.38}>
        {beat === 3 && (
          <rect
            x={545}
            y={161}
            width={142}
            height={104}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('done')}
            strokeWidth={2}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={548}
          y={164}
          width={136}
          height={98}
          rx={4}
          fill={toneFillVar('done')}
          stroke={toneStrokeVar('done')}
          strokeWidth={1.3}
        />
        <text x={558} y={182} className="wisp-svg-title" fill={toneStrokeVar('done')}>
          {isNormal ? 'launch_combine' : '无锁对称 Combine'}
        </text>
        <text x={558} y={198} className="wisp-svg-mono" fill="var(--wisp-fg)">
          BF16 [4, 7168] 加权回传
        </text>
        <SvgTex
          x={616}
          y={222}
          width={122}
          height={22}
          size={11}
          tone="done"
          tex={`\\sum_{k=1}^2 w_k Y_{e_k} + \\text{Shared}`}
        />
        <text x={558} y={252} className="wisp-svg-note">
          {isNormal ? 'finalize_async 重叠共享流' : '同对称池直写源 Rank'}
        </text>
      </g>

      {/* 数据流连线：Expert -> Dispatch 池 -> Grouped GEMM -> Combine */}
      <FlowPath
        d={`M ${targetExpertPos.x + targetExpertPos.w} ${targetExpertPos.y + 10.5} C 346 ${targetExpertPos.y + 10.5}, 346 132, 362 132`}
        tone="highlight"
        active={beat >= 1}
        dimmed={beat < 1}
        flow={beat >= 1}
        strokeWidth={1.8}
      />
      <FlowPath
        d="M 518 106 L 546 106"
        tone="done"
        active={beat >= 2}
        dimmed={beat < 2}
        flow={beat >= 2}
        strokeWidth={1.8}
      />
      <FlowPath
        d="M 616 144 L 616 162"
        tone="done"
        active={beat >= 3}
        dimmed={beat < 3}
        flow={beat >= 3}
        strokeWidth={1.8}
      />

      {/* 底部生命周期对比小结 */}
      <line x1={16} y1={276} x2={684} y2={276} stroke="var(--wisp-border)" strokeWidth={1} />
      <text x={16} y={295} className="wisp-svg-lbl">
        {isNormal
          ? 'Normal 生命周期：Router TopK -> TokenLayout 打包 (a1q + int32 scale) -> AllToAllV 写 EPBuffer -> Grouped GEMM -> launch_combine'
          : 'Low-Latency 生命周期：Router TopK -> IBGDA 单边直写 [E_local, max_M, H] -> 掩码跳空槽 Batched GEMM -> 对称缓冲无锁 Combine'}
      </text>
      <text x={16} y={312} className="wisp-svg-note">
        {isNormal
          ? '注：DeepEPHT 支持跨机 RDMA 中继但禁 CUDA Graph；DeepEPV2 以 PaddedStandard 桶与 psum_ptr[-1] 恢复静态图兼容'
          : '注：以固定最大槽位空间换取亚微秒级确定性延迟，全程 zero host sync，完美契合低批量 Decode 静态图'}
      </text>
    </SvgStage>
  );
}

export default DeepEpDispatchInteractive;
