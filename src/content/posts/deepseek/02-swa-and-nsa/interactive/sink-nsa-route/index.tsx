import { useMemo, useRef, useState } from 'react';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  Slider,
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
import { buildSinkNsaRouteSteps, softmaxMasked } from './steps';

export { buildSinkNsaRouteSteps };

export interface SinkNsaRouteInteractiveProps {
  title?: string;
}

type RouteViewMode = 'full_causal' | 'swa' | 'nsa_3branch';

const VIEW_MODE_OPTIONS = [
  { id: 'full_causal' as const, label: '全量因果' },
  { id: 'swa' as const, label: '滑窗 SWA' },
  { id: 'nsa_3branch' as const, label: 'NSA 三分支' },
] as const;

type SinkToggleId = 'on' | 'off';

const SINK_OPTIONS = [
  { id: 'on' as const, label: 'Sink: 开启' },
  { id: 'off' as const, label: 'Sink: 关闭' },
] as const;

const TOUR_SCENES: readonly { mode: RouteViewMode; sinkEnabled: boolean; tok: number }[] = [
  { mode: 'full_causal', sinkEnabled: true, tok: 5 },
  { mode: 'swa', sinkEnabled: false, tok: 5 },
  { mode: 'swa', sinkEnabled: true, tok: 0 },
  { mode: 'nsa_3branch', sinkEnabled: true, tok: 5 },
];

// 16-token logits: t0 is Sink, t4..t5 are distant key facts, t12..t15 are local tail
const BASE_LOGITS_16: readonly number[] = [
  5.8, // t0: Attention Sink
  0.2,
  0.1,
  0.2,
  1.4, // t4: mid-context entity
  2.7, // t5: key distant fact
  0.2,
  0.1,
  0.3,
  0.2,
  0.5,
  0.8,
  1.1,
  1.4,
  1.7,
  2.1,
];

const TOKEN_ROLES_16: readonly string[] = [
  '起始 Sink',
  '前段词',
  '前段词',
  '前段词',
  '事实上下文',
  '关键远距事实',
  '中段词',
  '中段词',
  '中段词',
  '中段词',
  '过渡词',
  '过渡词',
  '近邻词',
  '近邻词',
  '近邻词',
  '当前词',
];

interface Route16Snapshot {
  weights: number[];
  cmpActive: boolean;
  slcMask: boolean[];
  winMask: boolean[];
  sinkVisible: boolean;
  readSlots: number;
  windowMass: number;
  windowAmp: number;
  midFactMass: number;
  sinkMass: number;
}

function computeRoute16(
  mode: RouteViewMode,
  sinkEnabled: boolean,
  winWidth: number,
): Route16Snapshot {
  const logits = [...BASE_LOGITS_16];
  if (!sinkEnabled && mode !== 'full_causal') {
    logits[0] = 0.2;
  }

  const fullMask = Array.from({ length: 16 }, () => true);
  const pFull = softmaxMasked(logits, fullMask);
  const winStart = 16 - winWidth;
  const fullWinMass = pFull.slice(winStart).reduce((a, b) => a + b, 0);

  if (mode === 'full_causal') {
    return {
      weights: pFull,
      cmpActive: false,
      slcMask: fullMask,
      winMask: Array.from({ length: 16 }, (_, i) => i >= winStart),
      sinkVisible: true,
      readSlots: 16,
      windowMass: fullWinMass,
      windowAmp: 1.0,
      midFactMass: pFull[5],
      sinkMass: pFull[0],
    };
  }

  if (mode === 'swa') {
    const winMask = Array.from({ length: 16 }, (_, i) => i >= winStart);
    const mask = winMask.map((w, i) => w || (sinkEnabled && i === 0));
    const weights = softmaxMasked(logits, mask);
    const windowMass = weights.slice(winStart).reduce((a, b) => a + b, 0);
    const windowAmp = fullWinMass > 1e-6 ? windowMass / fullWinMass : 1.0;
    return {
      weights,
      cmpActive: false,
      slcMask: Array.from({ length: 16 }, () => false),
      winMask,
      sinkVisible: sinkEnabled,
      readSlots: winWidth + (sinkEnabled ? 1 : 0),
      windowMass,
      windowAmp,
      midFactMass: weights[5],
      sinkMass: weights[0],
    };
  }

  const blockMaxScores = [0, 1, 2, 3].map((b) => Math.max(...logits.slice(b * 4, b * 4 + 4)));
  const pBlocks = softmaxMasked(blockMaxScores, [true, true, true, true]);
  const pCmp = Array.from({ length: 16 }, (_, i) => pBlocks[Math.floor(i / 4)] / 4);

  const slcMask = Array.from({ length: 16 }, (_, i) => i >= 4 && i <= 7);
  const pSlc = softmaxMasked(logits, slcMask);

  const winMask = Array.from({ length: 16 }, (_, i) => i >= winStart);
  const pWin = softmaxMasked(logits, winMask);

  const gCmp = 0.25;
  const gSlc = 0.45;
  const gWin = 0.3;
  const weights = Array.from(
    { length: 16 },
    (_, i) => gCmp * pCmp[i] + gSlc * pSlc[i] + gWin * pWin[i],
  );
  const windowMass = weights.slice(winStart).reduce((a, b) => a + b, 0);

  return {
    weights,
    cmpActive: true,
    slcMask,
    winMask,
    sinkVisible: true,
    readSlots: 4 + 4 + winWidth,
    windowMass,
    windowAmp: 1.0,
    midFactMass: weights[5],
    sinkMass: weights[0],
  };
}

export default function SinkNsaRouteInteractive({ title }: SinkNsaRouteInteractiveProps) {
  assertMaxHues(['active', 'done', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<RouteViewMode>('nsa_3branch');
  const [sinkEnabled, setSinkEnabled] = useState<boolean>(true);
  const [winWidth, setWinWidth] = useState<number>(4);
  const [selectedTok, setSelectedTok] = useState<number>(5);
  const [hoveredTok, setHoveredTok] = useState<number | null>(null);
  const [tourIdx, setTourIdx] = useState<number>(3);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${mode}-${sinkEnabled ? '1' : '0'}-${winWidth}-${selectedTok}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const nextIdx = (tourIdx + 1) % TOUR_SCENES.length;
          const scene = TOUR_SCENES[nextIdx] ?? TOUR_SCENES[0];
          setTourIdx(nextIdx);
          setMode(scene.mode);
          setSinkEnabled(scene.sinkEnabled);
          setSelectedTok(scene.tok);
          setHoveredTok(null);
        }
      : undefined,
  });

  const effBeat = hoveredTok !== null ? seq.totalBeats - 1 : seq.beat;
  const activeTok = hoveredTok ?? selectedTok;
  const snap = useMemo(
    () => computeRoute16(mode, sinkEnabled, winWidth),
    [mode, sinkEnabled, winWidth],
  );

  const activeWeight = snap.weights[activeTok];
  const activeInSlc = snap.slcMask[activeTok];
  const activeInWin = snap.winMask[activeTok];
  const activeIsVisible =
    mode === 'full_causal' ||
    mode === 'nsa_3branch' ||
    activeInWin ||
    (mode === 'swa' && sinkEnabled && activeTok === 0);
  const activePath =
    mode === 'full_causal'
      ? '全量可见'
      : mode === 'nsa_3branch'
        ? ['cmp', activeInSlc && 'slc', activeInWin && 'win'].filter(Boolean).join('+')
        : activeTok === 0
          ? 'Sink'
          : '滑窗';

  const focusNote = activeIsVisible
    ? `当前聚焦 $t_{${activeTok}}$（${TOKEN_ROLES_16[activeTok]}，通路 ${activePath}，权重 ${(activeWeight * 100).toFixed(1)}%）。`
    : `当前聚焦 $t_{${activeTok}}$（${TOKEN_ROLES_16[activeTok]}，已被遮蔽 0.0%）。`;

  const caption =
    mode === 'full_causal'
      ? `全量因果扫描全部 16 项历史位置：$t_0$ 吸收 ${(snap.sinkMass * 100).toFixed(1)}% 权重，远距事实 $t_5$ 占 ${(snap.midFactMass * 100).toFixed(1)}%。${focusNote}`
      : mode === 'swa'
        ? sinkEnabled
          ? `L 型掩码（Sink + SWA）保留 $t_0$（${(snap.sinkMass * 100).toFixed(1)}%）稳住滑窗 $W=${winWidth}$（${(snap.windowMass * 100).toFixed(1)}%），但中段事实 $t_5$ 仍被静态遮蔽。${focusNote}`
          : `关闭 Attention Sink 丢弃 $t_0$ 后，Softmax 分母塌缩使滑窗 $[t_{${16 - winWidth}}..t_{15}]$ 权重放大 ${snap.windowAmp.toFixed(1)} 倍至 100%。${focusNote}`
        : `NSA 三分支并行（$W=${winWidth}$）：粗压缩 cmp 保底 $t_0$（${(snap.sinkMass * 100).toFixed(1)}%），精选 slc 召回 $t_5$（${(snap.midFactMass * 100).toFixed(1)}%），滑窗 win 覆盖 $[t_{${16 - winWidth}}..t_{15}]$（${(snap.windowMass * 100).toFixed(1)}%）。${focusNote}`;

  return (
    <InteractiveFigure
      title={title}
      label="16-token 序列：SWA、Attention Sink 与 NSA 三分支并行路由对比"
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
        label: tourPlaying ? '停止跨模式连播' : '跨模式全程连播',
      }}
      headerExtra={
        <Segmented
          options={VIEW_MODE_OPTIONS}
          value={mode}
          onChange={(nextMode) => {
            setTourPlaying(false);
            setHoveredTok(null);
            if (nextMode === mode) {
              seq.restart();
            } else {
              setMode(nextMode);
              setSelectedTok(nextMode === 'swa' && sinkEnabled ? 0 : 5);
            }
          }}
          ariaLabel="选择注意力路由模式"
        />
      }
      controls={
        <>
          <div className="wisp-play-bar">
            <Segmented
              ariaLabel="切换 Attention Sink 开关"
              value={sinkEnabled ? 'on' : 'off'}
              onChange={(next: SinkToggleId) => {
                setTourPlaying(false);
                setHoveredTok(null);
                const nextEnabled = next === 'on';
                if (nextEnabled === sinkEnabled) {
                  seq.restart();
                } else {
                  setSinkEnabled(nextEnabled);
                }
              }}
              options={SINK_OPTIONS}
            />
            <span className="wisp-stage-hint">悬停或点击序列位置查看路由连线</span>
          </div>
          <div className="wisp-play-bar">
            <Slider
              label="滑窗宽度 $W$"
              min={2}
              max={6}
              step={1}
              value={winWidth}
              valueText={`${winWidth} tok`}
              onChange={(v) => {
                setTourPlaying(false);
                setWinWidth(v);
              }}
            />
          </div>
        </>
      }
      onReset={() => {
        setTourPlaying(false);
        setMode('nsa_3branch');
        setSinkEnabled(true);
        setWinWidth(4);
        setSelectedTok(5);
        setHoveredTok(null);
        setTourIdx(3);
        seq.restart();
      }}
      caption={caption}
    >
      <SinkNsaSvgStage
        mode={mode}
        sinkEnabled={sinkEnabled}
        winWidth={winWidth}
        snap={snap}
        beat={effBeat}
        activeTok={activeTok}
        onSelectTok={(idx) => {
          setTourPlaying(false);
          if (idx === selectedTok) seq.restart();
          else setSelectedTok(idx);
        }}
        onHoverTok={setHoveredTok}
      />
    </InteractiveFigure>
  );
}

function SinkNsaSvgStage({
  mode,
  sinkEnabled,
  winWidth,
  snap,
  beat,
  activeTok,
  onSelectTok,
  onHoverTok,
}: {
  mode: RouteViewMode;
  sinkEnabled: boolean;
  winWidth: number;
  snap: Route16Snapshot;
  beat: number;
  activeTok: number;
  onSelectTok: (idx: number) => void;
  onHoverTok: (idx: number | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const winStart = 16 - winWidth;
  // Left lane label column x=16..92; 16 tokens in x=96..684 (step=36.75, w=33)
  const tokStep = 36.75;
  const tokW = 33;
  const tokX = (i: number) => 96 + i * tokStep;
  const tokCenter = (i: number) => tokX(i) + tokW / 2;

  const isNsa = mode === 'nsa_3branch';
  const isSwa = mode === 'swa';
  const isFull = mode === 'full_causal';

  const qHubX = 390;
  const qHubY = 282;

  const activeInSlc = snap.slcMask[activeTok];
  const activeInWin = snap.winMask[activeTok];
  const activeIsVisible =
    isFull || isNsa || activeInWin || (isSwa && sinkEnabled && activeTok === 0);

  return (
    <SvgStage width={700} height={310} ariaLabel="16-token 序列轨道与三条并行 NSA 路由连线通道舞台">
      {/* Top Legend + Single KV Read Ratio VisualBar */}
      <SvgLegend
        x={16}
        y={12}
        itemGap={98}
        items={[
          { label: '压缩/滑窗', tone: 'active' },
          { label: '精选召回', tone: 'done' },
          { label: '遮蔽/丢弃', tone: 'error', hatched: true },
        ]}
      />
      <g className="wisp-svg-fade" opacity={beat >= 3 ? 1 : 0.45}>
        <VisualBar
          x={386}
          y={10}
          labelWidth={68}
          maxWidth={154}
          ratio={snap.readSlots / 16}
          label="KV 读取"
          valueText={`${snap.readSlots}/16 (${Math.round((snap.readSlots / 16) * 100)}%)`}
          tone={isFull ? 'error' : isNsa ? 'done' : 'active'}
          hatched={isFull}
        />
      </g>

      {/* Left track header */}
      <SvgTex
        x={16}
        y={66}
        width={72}
        height={24}
        anchor="start"
        tex="t_0 \dots t_{15}"
        size={12.5}
      />

      {/* 16-token sequence track */}
      {Array.from({ length: 16 }, (_, idx) => {
        const x = tokX(idx);
        const w = snap.weights[idx];
        const inWin = snap.winMask[idx];
        const inSlc = snap.slcMask[idx];
        const isSink = idx === 0;
        const isVisible = isFull || isNsa || inWin || (isSwa && sinkEnabled && isSink);
        const isSel = idx === activeTok;

        const tone: AnyTone = !isVisible
          ? 'error'
          : isNsa && inSlc
            ? 'done'
            : inWin || (isSink && sinkEnabled)
              ? 'active'
              : isFull
                ? idx === 5
                  ? 'done'
                  : 'active'
                : 'neutral';

        const barH = isVisible ? Math.max(3, Math.min(22, Math.round(w * 38))) : 0;
        const tokLocked = beat >= 2;

        return (
          <InteractiveCell
            key={`t16-${idx}`}
            label={`token t${idx}，${TOKEN_ROLES_16[idx]}，权重 ${(w * 100).toFixed(1)}%`}
            active={isSel}
            onActivate={() => onSelectTok(idx)}
            onHover={(h) => onHoverTok(h ? idx : null)}
          >
            {isSel && (beat === 0 || beat >= 2) && (
              <rect
                x={x - 2.5}
                y={35.5}
                width={tokW + 5}
                height={59}
                rx={4}
                fill="none"
                stroke={isVisible ? toneStrokeVar(tone) : toneStrokeVar('error')}
                strokeWidth={1.9}
                className={beat === 0 ? 'wisp-svg-pulse' : 'wisp-svg-glide'}
                pointerEvents="none"
              />
            )}
            <rect
              x={x}
              y={38}
              width={tokW}
              height={54}
              rx={3}
              fill={!isVisible ? hatch('error') : toneFillVar(tone)}
              stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
              strokeWidth={isSel ? 2.1 : 1.1}
              strokeDasharray={!isVisible ? '3 2' : undefined}
              opacity={!isVisible ? 0.6 : 1}
            />
            {isVisible && (
              <rect
                x={x + 4}
                y={66 - (tokLocked ? barH : 2)}
                width={tokW - 8}
                height={tokLocked ? barH : 2}
                rx={2}
                className="wisp-svg-glide"
                fill={toneStrokeVar(tone)}
                fillOpacity={tokLocked ? 0.26 : 0.1}
              />
            )}
            <SvgTex
              x={x + tokW / 2}
              y={50}
              width={tokW}
              height={16}
              tex={`t_{${idx}}`}
              tone={tone}
              size={11.5}
            />
            <SvgTex
              x={x + tokW / 2}
              y={80}
              width={tokW}
              height={16}
              tex={!isVisible ? '0\\%' : `${(w * 100).toFixed(w >= 0.1 ? 0 : 1)}\\%`}
              tone={!isVisible ? 'error' : undefined}
              size={10.5}
            />
          </InteractiveCell>
        );
      })}

      {/* Channel 1: cmp coarse compression */}
      <g className="wisp-svg-fade" opacity={isNsa ? (beat >= 1 ? 1 : 0.42) : 0.22}>
        <text x={16} y={131} className="wisp-svg-lbl">
          cmp 粗压缩
        </text>
        {[0, 1, 2, 3].map((b) => {
          const bx = tokX(b * 4);
          const bw = 4 * tokStep - 4;
          const isFocus = Math.floor(activeTok / 4) === b && isNsa;
          return (
            <g key={`cmp-b-${b}`}>
              <rect
                x={bx}
                y={112}
                width={bw}
                height={28}
                rx={3}
                fill={toneFillVar('active')}
                stroke={isFocus && beat >= 1 ? 'var(--wisp-accent)' : toneStrokeVar('active')}
                strokeWidth={isFocus && beat >= 1 ? 2 : 1.15}
              />
              <SvgTex
                x={bx + bw / 2}
                y={126}
                width={bw - 8}
                height={20}
                tex={`\\mathrm{cmp}_${b}\\;[t_{${b * 4}}..t_{${b * 4 + 3}}]`}
                tone="active"
                size={11.5}
              />
              {isNsa && beat >= 1 && (
                <FlowPath
                  d={`M ${bx + bw / 2} 140 C ${bx + bw / 2} 212, ${qHubX} 232, ${qHubX} ${qHubY - 14}`}
                  tone="active"
                  flow={isFocus}
                  dimmed={!isFocus}
                  strokeWidth={isFocus ? 1.9 : 1}
                />
              )}
            </g>
          );
        })}
      </g>

      {/* Channel 2: slc Top-K block */}
      <g className="wisp-svg-fade" opacity={isNsa ? (beat >= 1 ? 1 : 0.42) : 0.22}>
        <text x={16} y={177} className="wisp-svg-lbl">
          slc 精选块
        </text>
        <rect
          x={tokX(4)}
          y={158}
          width={4 * tokStep - 4}
          height={28}
          rx={3}
          fill={toneFillVar('done')}
          stroke={activeInSlc && isNsa && beat >= 1 ? 'var(--wisp-accent)' : toneStrokeVar('done')}
          strokeWidth={activeInSlc && isNsa && beat >= 1 ? 2 : 1.3}
        />
        <SvgTex
          x={tokX(4) + (4 * tokStep - 4) / 2}
          y={172}
          width={140}
          height={20}
          tex="\text{Top-1 } [t_4..t_7]"
          tone="done"
          size={11.5}
        />
        {isNsa && beat >= 1 && (
          <>
            <FlowPath
              d={`M ${tokCenter(5)} 92 L ${tokCenter(5)} 158`}
              tone="done"
              flow
              strokeWidth={1.8}
            />
            <FlowPath
              d={`M ${tokX(4) + (4 * tokStep - 4) / 2} 186 C ${tokX(4) + 70} 234, ${qHubX} 244, ${qHubX} ${qHubY - 14}`}
              tone="done"
              flow
              strokeWidth={1.9}
            />
          </>
        )}
      </g>

      {/* Channel 3: win Local Sliding Window */}
      <g className="wisp-svg-fade" opacity={beat >= 1 ? 1 : 0.42}>
        <SvgTex
          x={16}
          y={218}
          width={76}
          height={22}
          anchor="start"
          tex={isFull ? '\\text{全量}' : `\\text{win } W=${winWidth}`}
          size={11.5}
        />
        {!isNsa && (
          <g>
            <rect
              x={tokX(0)}
              y={204}
              width={tokW}
              height={28}
              rx={3}
              fill={sinkEnabled || isFull ? toneFillVar('active') : hatch('error')}
              stroke={toneStrokeVar(sinkEnabled || isFull ? 'active' : 'error')}
              strokeWidth={1.2}
              strokeDasharray={!sinkEnabled && isSwa ? '3 2' : undefined}
            />
            <SvgTex
              x={tokCenter(0)}
              y={218}
              width={tokW}
              height={20}
              tex={sinkEnabled || isFull ? 't_0' : '\\times'}
              tone={sinkEnabled || isFull ? 'active' : 'error'}
              size={11.5}
            />
          </g>
        )}
        <rect
          x={isFull ? tokX(0) : tokX(winStart)}
          y={204}
          width={(isFull ? 16 : winWidth) * tokStep - 4}
          height={28}
          rx={3}
          className="wisp-svg-glide"
          fill={toneFillVar(isSwa && !sinkEnabled ? 'error' : 'active')}
          stroke={toneStrokeVar(isSwa && !sinkEnabled ? 'error' : 'active')}
          strokeWidth={1.4}
        />
        <SvgTex
          x={(isFull ? tokX(0) : tokX(winStart)) + ((isFull ? 16 : winWidth) * tokStep - 4) / 2}
          y={218}
          width={Math.max(68, (isFull ? 16 : winWidth) * tokStep - 8)}
          height={20}
          tex={isFull ? '[t_0..t_{15}]' : `W=${winWidth}\\;([t_{${winStart}}..t_{15}])`}
          tone={isSwa && !sinkEnabled ? 'error' : 'active'}
          size={11.5}
        />
      </g>

      {/* Active token arc -> q15 */}
      {activeIsVisible && beat >= 1 && (
        <FlowPath
          d={`M ${tokCenter(activeTok)} 92 C ${tokCenter(activeTok)} 188, ${qHubX} 224, ${qHubX} ${qHubY - 14}`}
          tone={activeInSlc && isNsa ? 'done' : isSwa && !sinkEnabled ? 'error' : 'active'}
          flow
          speed="fast"
          strokeWidth={2.2}
        />
      )}

      {/* Clean Query q15 Hub (no detail box) */}
      {beat === 0 && (
        <rect
          x={qHubX - 51}
          y={qHubY - 17}
          width={102}
          height={34}
          rx={17}
          fill="none"
          stroke={toneStrokeVar('active')}
          strokeWidth={2}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={qHubX - 48}
        y={qHubY - 14}
        width={96}
        height={28}
        rx={14}
        fill={toneFillVar('active')}
        stroke={toneStrokeVar('active')}
        strokeWidth={beat >= 3 ? 2 : 1.5}
      />
      <SvgTex
        x={qHubX}
        y={qHubY}
        width={86}
        height={22}
        tex="\text{查询 } q_{15}"
        tone="active"
        size={12}
      />
    </SvgStage>
  );
}
