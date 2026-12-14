import { useMemo, useRef, useState } from 'react';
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
import { buildEplbMigrationSteps } from './steps';

export { buildEplbMigrationSteps };

export interface EplbMigrationInteractiveProps {
  title?: string;
}

type EplbStageKey = 'hotspot' | 'plan' | 'copy' | 'swap';
const STAGE_KEYS: readonly EplbStageKey[] = ['hotspot', 'plan', 'copy', 'swap'];

const INITIAL_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3] as const;
const TARGET_SLOTS = [0, 1, 6, 0, 1, 7, 2, 4, 0, 0, 5, 3] as const;

// For each physical slot 0..11, record source slot index if migrated, or null if kept in place
const MIGRATION_SRC: readonly (number | null)[] = [
  null, // S0: E0 kept
  null, // S1: E1 kept
  6, // S2: E2 <- E6 (from R2·S6)
  0, // S3: E3 <- E0 (from R0·S0)
  1, // S4: E4 <- E1 (from R0·S1)
  7, // S5: E5 <- E7 (from R2·S7)
  2, // S6: E6 <- E2 (from R0·S2)
  4, // S7: E7 <- E4 (from R1·S4)
  null, // S8: E0 kept
  8, // S9: E1 <- E0 (from R2·S8)
  5, // S10: E2 <- E5 (from R1·S5)
  null, // S11: E3 kept
];

const RANK_BUF_LABELS = ['Buf: E6', 'Buf: E0,E1,E7', 'Buf: E2,E4', 'Buf: E0,E5'] as const;

interface EplbStageSpec {
  key: EplbStageKey;
  activeMap: 'Map v0' | 'Map v1';
  loads: readonly [number, number, number, number];
  maxMeanRatio: number;
  slots: readonly number[];
  e0Replicas: number;
}

function getEplbStage(key: EplbStageKey): EplbStageSpec {
  if (key === 'hotspot') {
    return {
      key,
      activeMap: 'Map v0',
      loads: [45.0, 15.0, 42.0, 18.0],
      maxMeanRatio: 1.5,
      slots: INITIAL_SLOTS,
      e0Replicas: 2,
    };
  }
  if (key === 'plan') {
    return {
      key,
      activeMap: 'Map v0',
      loads: [45.0, 15.0, 42.0, 18.0],
      maxMeanRatio: 1.5,
      slots: INITIAL_SLOTS,
      e0Replicas: 4,
    };
  }
  if (key === 'copy') {
    return {
      key,
      activeMap: 'Map v0',
      loads: [45.0, 15.0, 42.0, 18.0],
      maxMeanRatio: 1.5,
      slots: INITIAL_SLOTS,
      e0Replicas: 4,
    };
  }
  return {
    key: 'swap',
    activeMap: 'Map v1',
    loads: [33.0, 33.0, 27.0, 27.0],
    maxMeanRatio: 1.1,
    slots: TARGET_SLOTS,
    e0Replicas: 4,
  };
}

const SWEEP_BY_STAGE: Record<EplbStageKey, readonly number[]> = {
  hotspot: [0, 1, 6, 7],
  plan: [2, 3, 6, 9],
  copy: [2, 3, 6, 9],
  swap: [2, 3, 6, 9],
};

export function EplbMigrationInteractive({
  title = '图 5：四卡 12 槽实例上的动态 EPLB 重排与原子切换推演',
}: EplbMigrationInteractiveProps) {
  assertMaxHues(['active', 'highlight', 'done']);

  const figureRef = useRef<HTMLElement>(null);
  const [stageKey, setStageKey] = useState<EplbStageKey>('copy');
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);
  const [manualSlot, setManualSlot] = useState<number | null>(null);
  const [hoverSlot, setHoverSlot] = useState<number | null>(null);

  const isPinned = hoverSlot !== null || manualSlot !== null;
  const stageIndex = Math.max(0, STAGE_KEYS.indexOf(stageKey));
  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1100,
    holdMs: 2200,
    resetKey: stageKey,
    autoPlay: true,
    paused: isPinned,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const nextKey = STAGE_KEYS[(stageIndex + 1) % STAGE_KEYS.length] ?? 'hotspot';
          setStageKey(nextKey);
          setManualSlot(null);
          setHoverSlot(null);
        }
      : undefined,
  });

  const stage = useMemo(() => getEplbStage(stageKey), [stageKey]);
  const inspectSlot = hoverSlot ?? manualSlot ?? SWEEP_BY_STAGE[stageKey][seq.beat] ?? 3;

  const inspectText = useMemo(() => {
    const rank = Math.floor(inspectSlot / 3);
    const src = MIGRATION_SRC[inspectSlot];
    const curExpert = stage.slots[inspectSlot] ?? 0;
    const nextExpert = TARGET_SLOTS[inspectSlot] ?? 0;
    if (src === null) {
      return `当前追踪 R${rank}·S${inspectSlot}（$E_{${curExpert}}$ 原位保留，免跨卡搬运）。`;
    }
    const srcRank = Math.floor(src / 3);
    return stage.key === 'swap'
      ? `当前追踪 R${rank}·S${inspectSlot}：已从 Buffer 切入 $E_{${nextExpert}}$（源自 R${srcRank}·S${src}），静态指针原地生效。`
      : `当前追踪 R${rank}·S${inspectSlot}（原 $E_{${INITIAL_SLOTS[inspectSlot]}}$）：规划接收 $E_{${nextExpert}}$（P2P 源自 R${srcRank}·S${src}）。`;
  }, [inspectSlot, stage.key, stage.slots]);

  const caption =
    stage.key === 'hotspot'
      ? `热点发现（Map v0）：逻辑载荷 $E_0=60$、$E_1=24$ 集中落在 Rank 0（45.0）与 Rank 2（42.0），最大均值比升至 $1.500$。${inspectText}`
      : stage.key === 'plan'
        ? `计算副本（规划 $E_0 \\to 4$ 副本）：贪心扩展高频副本并固定 $\\{S_0, S_1, S_8, S_{11}\\}$ 同卡原位保留，仅标出 8 个槽位待远程拉取。${inspectText}`
        : stage.key === 'copy'
          ? `异步拷贝（后台 P2P 入 Buffer）：8 个迁移槽位按无冲突批次写入各卡中转区，主前向仍沿 Map v0 重放零停顿。${inspectText}`
          : `原子切表（Map v1 生效）：原地拷入目标槽位并刷新路由表，四卡载荷收敛为 $[33, 33, 27, 27]$，最大均值比降至 $1.100$。${inspectText}`;

  return (
    <InteractiveFigure
      title={title}
      label="四卡 12 槽动态 EPLB 热负载重排、异步迁移与静态图原地切表推演"
      caption={caption}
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
        setStageKey('copy');
        setManualSlot(null);
        setHoverSlot(null);
        seq.restart();
      }}
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="切换 EPLB 重排阶段"
              value={stageKey}
              onChange={(next) => {
                setTourPlaying(false);
                setHoverSlot(null);
                setManualSlot(null);
                if (next === stageKey) seq.restart();
                else setStageKey(next);
              }}
              options={[
                { id: 'hotspot', label: '热点发现' },
                { id: 'plan', label: '计算副本' },
                { id: 'copy', label: '异步拷贝' },
                { id: 'swap', label: '原子切表' },
              ]}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-tl-bar__hint">悬停或点击 4×3 专家槽追踪来源</span>
          </div>
        </div>
      }
    >
      <EplbRackSvg
        stage={stage}
        beat={2}
        inspectSlot={inspectSlot}
        onSelectSlot={(slotIdx) => {
          setTourPlaying(false);
          setManualSlot((prev) => (prev === slotIdx ? null : slotIdx));
        }}
        onHoverSlot={setHoverSlot}
      />
    </InteractiveFigure>
  );
}

function EplbRackSvg({
  stage,
  beat,
  inspectSlot,
  onSelectSlot,
  onHoverSlot,
}: {
  stage: EplbStageSpec;
  beat: number;
  inspectSlot: number;
  onSelectSlot: (slotIdx: number) => void;
  onHoverSlot: (slotIdx: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const slotRect = (slotIdx: number) => {
    const r = Math.floor(slotIdx / 3);
    const c = slotIdx % 3;
    return {
      x: 54 + c * 98,
      y: 62 + r * 54,
      w: 90,
      h: 38,
    };
  };

  const inspectSrc = MIGRATION_SRC[inspectSlot];
  const srcPos = inspectSrc !== null ? slotRect(inspectSrc) : null;
  const dstPos = slotRect(inspectSlot);

  return (
    <SvgStage
      width={700}
      height={310}
      ariaLabel="4 卡 12 槽物理专家机架、Buffer 异步搬运与各卡负载均衡度交互画布"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={122}
        items={[
          { label: '热点倾斜', tone: 'highlight' },
          { label: 'P2P 迁移', tone: 'active' },
          { label: '切表均衡', tone: 'done' },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={250}
        anchor="end"
        size={12}
        tone={stage.key === 'swap' ? 'done' : 'highlight'}
        text={`${stage.activeMap} · $E_0 \\times ${stage.e0Replicas}$ · 均衡比 $${stage.maxMeanRatio.toFixed(3)}$`}
      />

      {/* Left: 4 Ranks x 3 Physical Slots + Buffer */}
      <text x={16} y={46} className="wisp-svg-title">
        4×3 物理专家槽位
      </text>
      <text x={352} y={46} className="wisp-svg-mono" fill="var(--wisp-muted)">
        expert_buffer
      </text>

      {[0, 1, 2, 3].map((r) => {
        const ry = 62 + r * 54;
        const bufActive = stage.key === 'copy';
        const bufPlan = stage.key === 'plan';
        const bufDone = stage.key === 'swap';
        const bufTone: AnyTone = bufDone
          ? 'done'
          : bufActive
            ? 'active'
            : bufPlan
              ? 'highlight'
              : 'neutral';

        return (
          <g key={`rank-row-${r}`}>
            <text x={16} y={ry + 23} className="wisp-svg-mono" fill="var(--wisp-fg)">
              {`R${r}`}
            </text>

            {[0, 1, 2].map((c) => {
              const slotIdx = r * 3 + c;
              const rect = slotRect(slotIdx);
              const expertId = stage.slots[slotIdx] ?? 0;
              const targetId = TARGET_SLOTS[slotIdx] ?? 0;
              const isKept = MIGRATION_SRC[slotIdx] === null;
              const isHot = expertId === 0 || expertId === 1;
              const isInspect = inspectSlot === slotIdx;
              const isSrc = inspectSrc === slotIdx;

              const tone: AnyTone =
                stage.key === 'swap'
                  ? isKept
                    ? isHot
                      ? 'active'
                      : 'neutral'
                    : 'done'
                  : isHot
                    ? 'highlight'
                    : isKept
                      ? 'neutral'
                      : 'active';

              const showPending = (stage.key === 'copy' || stage.key === 'plan') && !isKept;
              const isSourcePulse =
                beat === 0 &&
                (inspectSrc !== null ? isSrc : stage.key === 'hotspot' ? isHot : isInspect);
              const isTargetPulse = beat === 2 && isInspect;

              return (
                <InteractiveCell
                  key={`slot-${slotIdx}`}
                  label={`Rank ${r} 槽位 S${slotIdx} 专家 E${expertId}`}
                  active={isInspect}
                  onActivate={() => onSelectSlot(slotIdx)}
                  onHover={(h) => onHoverSlot(h ? slotIdx : null)}
                >
                  {(isSourcePulse || isTargetPulse) && (
                    <rect
                      x={rect.x - 2.5}
                      y={rect.y - 2.5}
                      width={rect.w + 5}
                      height={rect.h + 5}
                      rx={4}
                      fill="none"
                      stroke={toneStrokeVar(tone)}
                      strokeWidth={1.8}
                      className="wisp-svg-pulse"
                      pointerEvents="none"
                    />
                  )}
                  <rect
                    x={rect.x}
                    y={rect.y}
                    width={rect.w}
                    height={rect.h}
                    rx={3}
                    pointerEvents="all"
                    fill={showPending ? hatch('active') : toneFillVar(tone)}
                    stroke={isInspect || isSrc ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                    strokeWidth={isInspect || isSrc ? 2.2 : 1.15}
                    strokeDasharray={showPending ? '3 2' : undefined}
                  />
                  <text
                    x={rect.x + rect.w / 2}
                    y={rect.y + 16}
                    textAnchor="middle"
                    className="wisp-svg-mono"
                    fill={toneStrokeVar(tone)}
                  >
                    {showPending
                      ? `S${slotIdx}: E${expertId}→E${targetId}`
                      : `S${slotIdx}: E${expertId}`}
                  </text>
                  <text
                    x={rect.x + rect.w / 2}
                    y={rect.y + 31}
                    textAnchor="middle"
                    className="wisp-svg-note"
                  >
                    {isKept
                      ? '原位保留'
                      : stage.key === 'swap'
                        ? '已切入'
                        : stage.key === 'copy'
                          ? 'Buf 就绪'
                          : stage.key === 'plan'
                            ? '待迁入'
                            : '待重排'}
                  </text>
                </InteractiveCell>
              );
            })}

            {/* Per-rank buffer status pill */}
            <g className="wisp-svg-fade" opacity={beat === 0 ? 0.45 : 1}>
              {beat === 1 && (bufActive || bufPlan) && (
                <rect
                  x={349.5}
                  y={ry + 0.5}
                  width={97}
                  height={37}
                  rx={4}
                  fill="none"
                  stroke={toneStrokeVar(bufTone)}
                  strokeWidth={1.7}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={352}
                y={ry + 3}
                width={92}
                height={32}
                rx={3}
                fill={toneFillVar(bufTone)}
                stroke={toneStrokeVar(bufTone)}
                strokeWidth={1.1}
                strokeDasharray={
                  stage.key === 'hotspot' || stage.key === 'plan' ? '3 2' : undefined
                }
              />
              <text
                x={398}
                y={ry + 23}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill={toneStrokeVar(bufTone)}
              >
                {stage.key === 'hotspot' ? 'Buf: 空闲' : RANK_BUF_LABELS[r]}
              </text>
            </g>
          </g>
        );
      })}

      {/* The line crosses the slot centers. Keep pointer events on the slots below. */}
      {srcPos && (
        <g pointerEvents="none">
          <FlowPath
            d={`M ${srcPos.x + srcPos.w / 2} ${srcPos.y + srcPos.h / 2} C ${srcPos.x + srcPos.w + 30} ${srcPos.y + 19}, ${dstPos.x - 26} ${dstPos.y + 19}, ${dstPos.x + dstPos.w / 2} ${dstPos.y + dstPos.h / 2}`}
            tone={stage.key === 'swap' ? 'done' : 'active'}
            active={beat >= 1}
            dimmed={beat === 0}
            dashed={beat === 0}
            flow={
              beat >= 1 && (stage.key === 'copy' || stage.key === 'plan' || stage.key === 'swap')
            }
            strokeWidth={beat >= 1 ? 2 : 1.2}
          />
        </g>
      )}

      {/* Vertical divider */}
      <line x1={460} y1={34} x2={460} y2={292} stroke="var(--wisp-border)" strokeWidth={1} />

      {/* Right: Per-rank load temperature VisualBars + SvgTex balance metrics */}
      <g
        className="wisp-svg-fade"
        opacity={beat < 2 && stage.key === 'swap' ? 0.45 : beat === 0 ? 0.55 : 1}
      >
        <text x={476} y={46} className="wisp-svg-title">
          每卡载荷
        </text>
        <SvgTex x={684} y={44} width={110} anchor="end" muted size={12} tex={'\\bar{L} = 30.0'} />

        {[0, 1, 2, 3].map((r) => {
          const load = stage.loads[r] ?? 0;
          const barTone: AnyTone =
            stage.key === 'swap' ? 'done' : load > 35 ? 'highlight' : 'active';
          return (
            <VisualBar
              key={`load-${r}`}
              x={476}
              y={71 + r * 54}
              labelWidth={32}
              maxWidth={136}
              height={18}
              ratio={load / 50}
              label={`R${r}`}
              valueText={`${load.toFixed(0)}`}
              tone={barTone}
            />
          );
        })}
      </g>

      {/* Clean bottom summary via SvgTex (no box clutter) */}
      <g className="wisp-svg-fade" opacity={beat === 0 ? 0.35 : 1}>
        <SvgTex
          x={16}
          y={286}
          width={260}
          anchor="start"
          muted
          size={12}
          text={
            stage.key === 'hotspot'
              ? '倾斜热点：$E_0=60,\\; E_1=24$'
              : stage.key === 'swap'
                ? '原地切表：保持固定设备指针'
                : '同卡保留 $4$ 槽，远程拉取 $8$ 槽'
          }
        />
        <SvgTex
          x={684}
          y={286}
          width={210}
          anchor="end"
          size={12.5}
          tone={stage.key === 'swap' ? 'done' : 'highlight'}
          tex={
            stage.key === 'swap'
              ? '\\text{Ratio}: 1.500 \\to 1.100'
              : '\\text{Ratio} = \\frac{45.0}{30.0} = 1.500'
          }
        />
      </g>
    </SvgStage>
  );
}

export default EplbMigrationInteractive;
