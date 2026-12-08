import { useRef, useState } from 'react';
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

export type CsaCedMode = 'hsi' | 'ced';
export type CsaCedStage = 'compress' | 'pool' | 'retrieve';

export interface CedDraftVerifyStepState {
  mode: CsaCedMode;
  stage: CsaCedStage;
  formulaTex: string;
}

const SLOT_SCORES = [1, 3, 2, 0, 4, 8, 2, 1, 0, 1, 2, 1, 5, 6, 3, 2] as const;
const CHUNK_MAX = [3, 8, 2, 6] as const;
const KEPT_CHUNKS = new Set([1, 3]);
const TOP3_SLOTS = new Set([5, 13, 12]);

const MODE_OPTIONS = [
  { id: 'hsi' as const, label: 'HSI 两级稀疏检索' },
  { id: 'ced' as const, label: 'CED 有界重放' },
] as const;

const STAGE_OPTIONS = [
  { id: 'compress' as const, label: '1. 压缩建槽' },
  { id: 'pool' as const, label: '2. 分块淘汰' },
  { id: 'retrieve' as const, label: '3. 稀疏提取' },
] as const;

const STAGE_KEYS: readonly CsaCedStage[] = ['compress', 'pool', 'retrieve'];
const SWEEP_SLOTS = [1, 5, 9, 13] as const;

export function buildCedDraftVerifySteps(): Step<CedDraftVerifyStepState>[] {
  assertMaxHues(['active', 'done', 'highlight']);
  return [
    {
      label: '压缩建槽',
      state: {
        mode: 'hsi',
        stage: 'compress',
        formulaTex: '$2.5 \\times (288 + 68) = 890\\;\\text{B/token}$',
      },
      caption:
        '编码器按非重叠步长压缩写入 1.5 份全局槽，解码器 L20 直投写入 1.0 份，全网合计 2.5 份共 890 B/token。',
    },
    {
      label: '分块筛选',
      state: {
        mode: 'hsi',
        stage: 'pool',
        formulaTex: '$M_{t,b} = \\max_r I_{t,4b+r} \\Rightarrow \\text{保留 } \\{1, 3\\}$',
      },
      caption:
        'L20 对 16 个槽位按每 4 槽做分块 Max Pooling 得到 [3, 8, 2, 6]，仅保留 Top-2 块展开为 8 槽候选池，其余 2 块跳过。',
    },
    {
      label: '稀疏提取',
      state: {
        mode: 'hsi',
        stage: 'retrieve',
        formulaTex: '$|\\mathcal{P}_t| / L = 8/16 = 50\\%,\\; \\text{Top-}3 = 18.8\\%$',
      },
      caption:
        'Reindex 层只在 8 槽候选池内重打分挑出 Top-3 活跃槽 [5, 13, 12]，将扫描开销压为常数级。',
    },
    {
      label: '有界重放',
      state: {
        mode: 'ced',
        stage: 'retrieve',
        formulaTex: '$\\text{SWA}: 20\\times 128 \\to 128\\;\\text{token},\\; \\text{SSD} = 1/8$',
      },
      caption:
        'CED 切分编码与解码两半程，持久化池剔除历史 SWA，恢复时仅对末尾 128 token 窗口重放局部状态。',
    },
  ];
}

function getSlotStatus(
  slot: number,
  mode: CsaCedMode,
  stage: CsaCedStage,
): { tone: AnyTone; tag: string; evicted: boolean; active: boolean } {
  const chunk = Math.floor(slot / 4);
  if (mode === 'hsi') {
    if (stage === 'compress') {
      return { tone: 'active', tag: `P${Math.floor(slot / 2)}`, evicted: false, active: true };
    }
    const inPool = KEPT_CHUNKS.has(chunk);
    if (stage === 'pool') {
      return inPool
        ? { tone: 'active', tag: '候选池', evicted: false, active: true }
        : { tone: 'highlight', tag: '已跳过', evicted: true, active: false };
    }
    if (TOP3_SLOTS.has(slot)) {
      return { tone: 'done', tag: 'Top-3', evicted: false, active: true };
    }
    if (inPool) {
      return { tone: 'active', tag: '候选池', evicted: false, active: false };
    }
    return { tone: 'highlight', tag: '已跳过', evicted: true, active: false };
  }

  // CED bounded replay mode
  const inTail = chunk === 3;
  if (stage === 'compress') {
    return { tone: 'active', tag: '890B', evicted: false, active: true };
  }
  if (inTail) {
    return { tone: 'done', tag: '尾窗SWA', evicted: false, active: true };
  }
  return {
    tone: stage === 'retrieve' ? 'highlight' : 'active',
    tag: stage === 'retrieve' ? 'SWA略过' : '全局KV',
    evicted: stage === 'retrieve',
    active: false,
  };
}

export default function CedDraftVerifyInteractive({
  title = '图 9：CSA2 分块稀疏提取与 CED 有界重放交互演示',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<CsaCedMode>('hsi');
  const [stage, setStage] = useState<CsaCedStage>('retrieve');
  const [manualSlot, setManualSlot] = useState<number | null>(null);
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const isPinned = hoveredSlot !== null || manualSlot !== null;

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 950,
    holdMs: 2200,
    resetKey: `${mode}-${stage}`,
    autoPlay: true,
    paused: isPinned,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          setManualSlot(null);
          setHoveredSlot(null);
          setStage((prev) => {
            const idx = STAGE_KEYS.indexOf(prev);
            return STAGE_KEYS[(idx + 1) % STAGE_KEYS.length] ?? 'compress';
          });
        }
      : undefined,
  });

  const inspectSlot = hoveredSlot ?? manualSlot ?? SWEEP_SLOTS[seq.beat] ?? SWEEP_SLOTS[0];
  const inspectChunk = Math.floor(inspectSlot / 4);
  const inspectScore = SLOT_SCORES[inspectSlot];
  const inspectStatus = getSlotStatus(inspectSlot, mode, stage);

  const statusText =
    mode === 'hsi'
      ? stage === 'compress'
        ? '16 槽压缩 · 890 B/tok · 压缩比 437×'
        : stage === 'pool'
          ? '保留块 {1, 3} · 候选池 8/16 (50%)'
          : 'Reindex 终选 Top-3 · 活跃 3/16 (18.8%)'
      : stage === 'compress'
        ? 'L0–19 编码 (1.5 份) + L20 直投 (1.0 份)'
        : stage === 'pool'
          ? 'SSD 仅存全局 KV (890 B) · 体积 1/8'
          : 'SWA 截断 128 token · 重放范围 5%';

  const caption =
    mode === 'hsi'
      ? `HSI 模式（${stage === 'compress' ? '压缩建槽' : stage === 'pool' ? '分块淘汰' : '稀疏提取'}）：当前聚焦槽位 $s_{${inspectSlot}}$（归属块 $B_${inspectChunk}$，得分 $I=${inspectScore}$，块极大值 $M_${inspectChunk}=${CHUNK_MAX[inspectChunk]}$，状态：${inspectStatus.tag}）。L20 先按 4 槽块淘汰 $B_0, B_2$，Reindex 仅在候选池 $\\mathcal{P}_t=\\{4..7, 12..15\\}$ 中提取 Top-3 槽位 $[5, 13, 12]$；生产 1M 上下文下候选池占比仅 1.64%。`
      : `CED 模式（当前聚焦槽位 $s_{${inspectSlot}}$，段 $B_${inspectChunk}$）：编码器 $\\mathbf{H}_{19}$ 承接长程语义，全局 KV 均摊 890 B/tok（较 V1 压缩 $437\\times$）；冷端段 $B_0$–$B_2$ 的 SWA 状态无需存入 SSD，恢复时只重放末尾窗口段 $B_3$（$n_{\\text{win}}=128$），将跨层依赖由 $20\\times 128=2{,}560$ 压至 128 token。`;

  return (
    <InteractiveFigure
      title={title}
      label="CSA2 分块稀疏提取与 CED 有界重放交互演示"
      wide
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
      }}
      caption={caption}
      onReset={() => {
        setTourPlaying(false);
        setMode('hsi');
        setStage('retrieve');
        setManualSlot(null);
        setHoveredSlot(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 HSI 稀疏检索与 CED 有界重放模式"
          value={mode}
          onChange={(nextMode) => {
            setTourPlaying(false);
            setHoveredSlot(null);
            setManualSlot(null);
            if (nextMode === mode) seq.restart();
            else setMode(nextMode);
          }}
          options={MODE_OPTIONS}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="切换执行阶段"
              value={stage}
              onChange={(s) => {
                setTourPlaying(false);
                setHoveredSlot(null);
                setManualSlot(null);
                if (s === stage) seq.restart();
                else setStage(s);
              }}
              options={STAGE_OPTIONS}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-play-status">{statusText}</span>
          </div>
        </div>
      }
    >
      <CedSvgStage
        mode={mode}
        stage={stage}
        beat={2}
        inspectSlot={inspectSlot}
        inspectChunk={inspectChunk}
        inspectScore={inspectScore}
        inspectStatus={inspectStatus}
        onSelectSlot={(slot) => {
          setTourPlaying(false);
          setManualSlot((prev) => (prev === slot ? null : slot));
        }}
        onHoverSlot={setHoveredSlot}
      />
    </InteractiveFigure>
  );
}

function CedSvgStage({
  mode,
  stage,
  beat,
  inspectSlot,
  inspectChunk,
  inspectScore,
  inspectStatus,
  onSelectSlot,
  onHoverSlot,
}: {
  mode: CsaCedMode;
  stage: CsaCedStage;
  beat: number;
  inspectSlot: number;
  inspectChunk: number;
  inspectScore: number;
  inspectStatus: { tone: AnyTone; tag: string; evicted: boolean; active: boolean };
  onSelectSlot: (slot: number) => void;
  onHoverSlot: (slot: number | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const headerTex =
    mode === 'hsi'
      ? stage === 'compress'
        ? '\\rho_{\\text{KV}} = \\frac{389{,}120}{890} \\approx 437\\times'
        : stage === 'pool'
          ? 'M_b = \\max_r I_{t,4b+r},\\; \\frac{|\\mathcal{P}_t|}{16} = 50\\%'
          : '\\text{Top-}3 / 16 = 18.8\\%\\;(\\text{1M}: 1.64\\%)'
      : stage === 'compress'
        ? '2.5\\times(288+68) = 890\\;\\text{B/tok}'
        : stage === 'pool'
          ? '\\text{SSD} = 890\\;\\text{B/tok}\\;(\\tfrac{1}{8}\\text{ V4})'
          : '\\text{Replay}: \\frac{128}{20\\times 128} = 5.0\\%';

  const scanRatio =
    mode === 'hsi'
      ? stage === 'compress'
        ? 1.0
        : stage === 'pool'
          ? 0.5
          : 3 / 16
      : stage === 'compress'
        ? 1.0
        : stage === 'pool'
          ? 0.25
          : 128 / 2560;

  const scanValueText =
    mode === 'hsi'
      ? stage === 'compress'
        ? '16/16 (100%)'
        : stage === 'pool'
          ? '8/16 (50%)'
          : '3/16 (18.8%)'
      : stage === 'compress'
        ? '2560 tok (100%)'
        : stage === 'pool'
          ? '末段 25% 热窗'
          : '128/2560 (5.0%)';

  const kvRatio = 890 / 3514;

  const slotX = (idx: number) => 16 + Math.floor(idx / 4) * 170 + (idx % 4) * 40;
  const selX = slotX(inspectSlot) + 18.5;

  return (
    <SvgStage
      width={700}
      height={355}
      ariaLabel="CSA2 分块 Max Pooling 候选池淘汰与 CED 128 步有界重放交互图"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={114}
        items={[
          { label: mode === 'hsi' ? '终选 Top-3' : '活跃 SWA 尾窗', tone: 'done' },
          { label: mode === 'hsi' ? '候选池槽位' : '890B 全局槽', tone: 'active' },
          {
            label: mode === 'hsi' ? '淘汰块/跳过' : '免存 SWA 段',
            tone: 'highlight',
            hatched: true,
          },
        ]}
      />
      <SvgTex x={684} y={16} width={250} anchor="end" size={12} tone="active" tex={headerTex} />

      {/* Tier 1: 4 Chunk / Segment Cards */}
      <text x={16} y={48} className="wisp-svg-title">
        {mode === 'hsi'
          ? '第一级：4 块分块 Max Pooling（保留 Top-2 块 {1, 3}）'
          : 'CED 分段视角：全局 KV 跨段复用 + 仅末尾段保留 SWA'}
      </text>
      {[0, 1, 2, 3].map((b) => {
        const cx = 16 + b * 170;
        const kept =
          mode === 'hsi'
            ? stage === 'compress' || KEPT_CHUNKS.has(b)
            : b === 3 || stage === 'compress';
        const isEvicted =
          mode === 'hsi'
            ? stage !== 'compress' && !KEPT_CHUNKS.has(b)
            : stage === 'retrieve' && b < 3;
        const cTone: AnyTone =
          mode === 'ced' && b === 3 ? 'done' : isEvicted ? 'highlight' : 'active';
        const isFocusChunk = inspectChunk === b;

        return (
          <InteractiveCell
            key={`chunk-${b}`}
            label={`分块 B${b}`}
            active={isFocusChunk}
            onActivate={() => onSelectSlot(SWEEP_SLOTS[b] ?? b * 4 + 1)}
          >
            {isFocusChunk && (
              <rect
                x={cx - 2.5}
                y={55.5}
                width={163}
                height={51}
                rx={4.5}
                fill="none"
                stroke={toneStrokeVar(cTone)}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={cx}
              y={58}
              width={158}
              height={46}
              rx={3}
              fill={isEvicted ? hatch(cTone) : toneFillVar(cTone)}
              stroke={isFocusChunk ? 'var(--wisp-accent)' : toneStrokeVar(cTone)}
              strokeWidth={isFocusChunk ? 2 : 1.15}
              strokeDasharray={isEvicted ? '3 2' : undefined}
              opacity={isEvicted ? 0.72 : 1}
            />
            <text x={cx + 10} y={76} className="wisp-svg-title">
              {mode === 'hsi' ? `Chunk B${b}` : b < 3 ? `冷端段 B${b}` : `尾窗段 B${b}`}
            </text>
            <text
              x={cx + 148}
              y={76}
              textAnchor="end"
              className="wisp-svg-mono"
              fill={toneStrokeVar(cTone)}
            >
              {mode === 'hsi' ? `max=${CHUNK_MAX[b]}` : b < 3 ? '890B' : '128w'}
            </text>
            <text x={cx + 10} y={94} className="wisp-svg-note">
              {mode === 'hsi'
                ? stage === 'compress'
                  ? `槽 ${b * 4}..${b * 4 + 3}`
                  : kept
                    ? '进入候选池'
                    : '整块淘汰跳过'
                : b < 3
                  ? stage === 'retrieve'
                    ? 'SWA 免重放'
                    : '仅持久化 KV'
                  : '保留热窗重放'}
            </text>
          </InteractiveCell>
        );
      })}

      {/* Tier 2: 16-Slot Sparse Token Strip */}
      <text x={16} y={126} className="wisp-svg-title">
        可点击稀疏 KV 槽位带（s0–s15）
      </text>
      {SLOT_SCORES.map((sc, idx) => {
        const sx = slotX(idx);
        const st = getSlotStatus(idx, mode, stage);
        const isSel = idx === inspectSlot;

        return (
          <InteractiveCell
            key={`slot-${idx}`}
            label={`槽位 s${idx} 得分 ${sc}`}
            active={isSel}
            onActivate={() => onSelectSlot(idx)}
            onHover={(h) => onHoverSlot(h ? idx : null)}
          >
            {isSel && (
              <rect
                x={sx - 2.5}
                y={133.5}
                width={42}
                height={73}
                rx={4.5}
                fill="none"
                stroke={toneStrokeVar(st.tone)}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={sx}
              y={136}
              width={37}
              height={68}
              rx={3}
              fill={st.evicted ? hatch(st.tone) : toneFillVar(st.tone)}
              stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(st.tone)}
              strokeWidth={isSel ? 2.2 : 1.1}
              strokeDasharray={st.evicted ? '2 2' : undefined}
              opacity={st.evicted ? 0.56 : beat >= 1 || isSel ? 1 : 0.7}
            />
            <text
              x={sx + 18.5}
              y={153}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill="var(--wisp-fg)"
            >
              {`s${idx}`}
            </text>
            <text
              x={sx + 18.5}
              y={172}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={toneStrokeVar(st.tone)}
            >
              {mode === 'hsi' ? `${sc}` : idx >= 12 ? 'W' : 'K'}
            </text>
            <text x={sx + 18.5} y={194} textAnchor="middle" className="wisp-svg-note">
              {st.tag === '候选池'
                ? '候选'
                : st.tag === '已跳过'
                  ? '跳过'
                  : st.tag === 'SWA略过'
                    ? '略过'
                    : st.tag === '尾窗SWA'
                      ? '热窗'
                      : st.tag}
            </text>
          </InteractiveCell>
        );
      })}

      {/* Connector from active slot to inspector card */}
      <FlowPath
        d={`M ${selX} 206 C ${selX} 226, 525 220, 525 236`}
        tone={inspectStatus.tone}
        flow={beat >= 1}
        dimmed={beat < 1}
        speed="fast"
        strokeWidth={1.8}
      />

      {/* Tier 3 Left: Aligned Visual Bars for Compression & Scan Ratio */}
      <rect
        x={16}
        y={236}
        width={334}
        height={102}
        rx={4}
        fill="var(--wisp-surface)"
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      <text x={28} y={256} className="wisp-svg-title">
        压缩与稀疏比例尺
      </text>
      <VisualBar
        x={24}
        y={268}
        labelWidth={84}
        maxWidth={136}
        height={16}
        ratio={scanRatio}
        label={mode === 'hsi' ? '活跃扫描槽' : '重放窗口比'}
        valueText={scanValueText}
        tone={mode === 'hsi' && stage === 'retrieve' ? 'done' : 'active'}
      />
      <VisualBar
        x={24}
        y={298}
        labelWidth={84}
        maxWidth={136}
        height={16}
        ratio={kvRatio}
        label="全局 KV/V4"
        valueText="890 / 3514 B"
        tone="done"
      />

      {/* Tier 3 Right: Selected Slot Inspector */}
      <g className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.65}>
        {beat === 2 && (
          <rect
            x={363.5}
            y={233.5}
            width={323}
            height={107}
            rx={5.5}
            fill="none"
            stroke={toneStrokeVar(inspectStatus.tone)}
            strokeWidth={1.7}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={366}
          y={236}
          width={318}
          height={102}
          rx={4}
          fill={inspectStatus.evicted ? hatch(inspectStatus.tone) : toneFillVar(inspectStatus.tone)}
          stroke={toneStrokeVar(inspectStatus.tone)}
          strokeWidth={1.25}
        />
        <text x={380} y={256} className="wisp-svg-title">
          {`聚焦槽位 s${inspectSlot}（Chunk B${inspectChunk}）· ${inspectStatus.tag}`}
        </text>
        <SvgTex
          x={380}
          y={284}
          width={290}
          anchor="start"
          size={12}
          tone={inspectStatus.tone}
          tex={
            mode === 'hsi'
              ? `I_{t,${inspectSlot}}^{(20)} = ${inspectScore},\\; M_{${inspectChunk}} = ${CHUNK_MAX[inspectChunk]} \\implies ${inspectStatus.evicted ? '\\text{淘汰跳过}' : TOP3_SLOTS.has(inspectSlot) && stage === 'retrieve' ? '\\text{Top-}3\\text{ 激活}' : '\\text{保留入池}'}`
              : `s_{${inspectSlot}} \\in B_${inspectChunk} \\implies ${inspectChunk === 3 ? '\\text{保留 SWA } n_{\\text{win}}=128' : '\\text{仅存 } 890\\text{ B 全局 KV}'}`
          }
        />
        <text x={380} y={322} className="wisp-svg-note">
          {mode === 'hsi'
            ? '单槽 288 B NVFP4 + 68 B MXFP4；1M 序列下候选池占比 1.64%'
            : 'L0–19 编码器承接长程，L20–39 仅重放末尾 128 token'}
        </text>
      </g>
    </SvgStage>
  );
}
