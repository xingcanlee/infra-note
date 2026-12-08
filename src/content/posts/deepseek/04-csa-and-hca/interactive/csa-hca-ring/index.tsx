import { useRef, useState } from 'react';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  SvgLegend,
  SvgStage,
  SvgTex,
  VisualBar,
  toneFillVar,
  toneStrokeVar,
  usePhaseSequence,
  type AnyTone,
} from '@/interactive/kit';
import { CLINICAL_TOKENS, buildCsaHcaRingSteps } from './steps';

export { buildCsaHcaRingSteps };

export interface CsaHcaRingInteractiveProps {
  title?: string;
}

const TOTAL_TOKENS = CLINICAL_TOKENS.length; // 12

type TokenStepKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | '11';

function polarToXY(cx: number, cy: number, r: number, angleDeg: number): [number, number] {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function ringSectorPath(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  a0Deg: number,
  a1Deg: number,
): string {
  const [x0o, y0o] = polarToXY(cx, cy, rOut, a0Deg);
  const [x1o, y1o] = polarToXY(cx, cy, rOut, a1Deg);
  const [x1i, y1i] = polarToXY(cx, cy, rIn, a1Deg);
  const [x0i, y0i] = polarToXY(cx, cy, rIn, a0Deg);
  const large = a1Deg - a0Deg > 180 ? 1 : 0;
  return [
    `M ${x0o.toFixed(1)} ${y0o.toFixed(1)}`,
    `A ${rOut} ${rOut} 0 ${large} 1 ${x1o.toFixed(1)} ${y1o.toFixed(1)}`,
    `L ${x1i.toFixed(1)} ${y1i.toFixed(1)}`,
    `A ${rIn} ${rIn} 0 ${large} 0 ${x0i.toFixed(1)} ${y0i.toFixed(1)}`,
    'Z',
  ].join(' ');
}

export default function CsaHcaRingInteractive({ title }: CsaHcaRingInteractiveProps) {
  const figureRef = useRef<HTMLElement>(null);
  const [p, setP] = useState<number>(7);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 3,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: p,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying ? () => setP((prev) => (prev + 1) % TOTAL_TOKENS) : undefined,
  });

  const mod4 = p % 4;
  const boundaryFired = (p + 1) % 4 === 0;
  const chunkIdx = Math.floor(p / 4);
  const anchorPos = chunkIdx * 4;
  const csaCount = Math.floor((p + 1) / 4);
  const hcaBuffered = p + 1;

  const caption = boundaryFired
    ? `解码步 $p=${p}$（${CLINICAL_TOKENS[p]}）抵达 $(p+1)\\bmod 4 = 0$ 边界，触发前驱 4 槽加当前 4 槽重叠压缩并写入第 ${csaCount} 条 CSA 分页缓存（锚点 $p_${chunkIdx}=${anchorPos}$），HCA 蓄水推进至 ${hcaBuffered}/128 步。`
    : `解码步 $p=${p}$（${CLINICAL_TOKENS[p]}）写入环形 FP32 缓冲物理槽 #${p % 8}（段内偏移 $p\\bmod 4=${mod4}$）；未凑满 4 词边界前不触发量化写回，SWA 滑窗同步覆盖 $[${Math.max(0, p - 3)}..${p}]$。`;

  return (
    <InteractiveFigure
      title={title}
      label="12 词流式解码写入 8 槽环形 FP32 缓冲与边界压缩协同"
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
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <div className="wisp-play-bar" role="group" aria-label="解码步进控制">
              <Segmented<TokenStepKey>
                ariaLabel="选择解码时刻 p"
                value={String(p) as TokenStepKey}
                onChange={(v) => {
                  setTourPlaying(false);
                  const nextP = Number(v);
                  if (nextP === p) seq.restart();
                  else setP(nextP);
                }}
                options={CLINICAL_TOKENS.map((_, idx) => ({
                  id: String(idx) as TokenStepKey,
                  label: `t${idx}`,
                }))}
              />
            </div>
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-play-status">{`p = ${p} (${CLINICAL_TOKENS[p]})`}</span>
            <span className="wisp-tl-bar__hint">点击下方词带或环形槽跳转时刻</span>
          </div>
        </div>
      }
      onReset={() => {
        setTourPlaying(false);
        setP(7);
        seq.restart();
      }}
      caption={caption}
    >
      <CsaHcaRingSvgStage
        p={p}
        beat={seq.beat}
        onSelectPos={(nextP) => {
          setTourPlaying(false);
          if (nextP === p) seq.restart();
          else setP(nextP);
        }}
      />
    </InteractiveFigure>
  );
}

function CsaHcaRingSvgStage({
  p,
  beat,
  onSelectPos,
}: {
  p: number;
  beat: number;
  onSelectPos: (nextP: number) => void;
}) {
  const mod4 = p % 4;
  const boundaryFired = (p + 1) % 4 === 0;
  const chunkIdx = Math.floor(p / 4);
  const currBankStartSlot = (chunkIdx * 4) % 8;
  const writeSlot = p % 8;

  const slotTokenIdx = Array.from({ length: 8 }, (_, s) => {
    let latest = -1;
    for (let k = 0; k <= p; k++) {
      if (k % 8 === s) latest = k;
    }
    return latest;
  });

  const cx = 134;
  const cy = 136;
  const ptrAngle = writeSlot * 45 + 22.5;
  const [ptrX, ptrY] = polarToXY(cx, cy, 46, ptrAngle);

  const pagedSpecs = [
    { id: 0, tex: 'c_0 (0\\to 3)', anchor: 'p_0=0', readyAt: 3 },
    { id: 1, tex: 'c_1 (0\\to 7)', anchor: 'p_1=4', readyAt: 7 },
    { id: 2, tex: 'c_2 (4\\to 11)', anchor: 'p_2=8', readyAt: 11 },
  ] as const;

  const swaStart = Math.max(0, p - 3);
  const swaTokens = Array.from({ length: 4 }, (_, i) => {
    const idx = swaStart + i;
    return idx <= p ? idx : -1;
  });

  const csaCount = Math.floor((p + 1) / 4);
  const hcaBuffered = p + 1;

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="8 槽环形 FP32 State Cache 写指针与 t0..t11 流式解码舞台"
    >
      {/* Top-Left Legend */}
      <SvgLegend
        x={16}
        y={10}
        itemGap={82}
        items={[
          { label: '当前段', tone: 'active' },
          { label: '前驱段', tone: 'highlight' },
          { label: '边界压缩', tone: 'done' },
        ]}
      />

      {/* Left: 8-Slot Circular FP32 State Buffer */}
      {Array.from({ length: 8 }, (_, s) => {
        const tokIdx = slotTokenIdx[s];
        const isCurrBank = s >= currBankStartSlot && s < currBankStartSlot + 4;
        const isWriteSlot = s === writeSlot;
        const a0 = s * 45 + 2;
        const a1 = (s + 1) * 45 - 2;
        const midA = s * 45 + 22.5;
        const [lx, ly] = polarToXY(cx, cy, 78, midA);

        const tone: AnyTone =
          tokIdx < 0
            ? 'neutral'
            : isWriteSlot && boundaryFired
              ? 'done'
              : isCurrBank
                ? 'active'
                : 'highlight';

        const tokLabel = tokIdx >= 0 ? CLINICAL_TOKENS[tokIdx].split(':')[1] : 'PAD';

        return (
          <InteractiveCell
            key={`ring-slot-${s}`}
            label={`物理槽 #${s}，${tokIdx >= 0 ? `token ${CLINICAL_TOKENS[tokIdx]}` : '空槽'}`}
            active={isWriteSlot}
            onActivate={() => {
              if (tokIdx >= 0) onSelectPos(tokIdx);
            }}
          >
            <path
              d={ringSectorPath(cx, cy, 50, 104, a0, a1)}
              fill={tokIdx < 0 ? 'var(--wisp-surface)' : toneFillVar(tone)}
              stroke={isWriteSlot ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
              strokeWidth={isWriteSlot ? (beat === 0 ? 2.8 : 2.2) : 1.15}
              strokeDasharray={tokIdx < 0 ? '3 2' : undefined}
              className={isWriteSlot && beat === 0 ? 'wisp-svg-pulse' : undefined}
              opacity={tokIdx < 0 ? 0.52 : 1}
            />
            <SvgTex
              x={lx}
              y={ly - 6}
              width={48}
              height={16}
              text={tokLabel}
              tone={tokIdx < 0 ? undefined : tone}
              muted={tokIdx < 0}
              size={11}
            />
            <SvgTex
              x={lx}
              y={ly + 8}
              width={48}
              height={14}
              tex={tokIdx >= 0 ? `\\#${s}\\cdot t_{${tokIdx}}` : `\\#${s}`}
              muted
              size={10.5}
            />
          </InteractiveCell>
        );
      })}

      {/* Center Hub & Write Pointer */}
      <circle
        cx={cx}
        cy={cy}
        r={42}
        fill="var(--wisp-bg)"
        stroke={toneStrokeVar(boundaryFired ? 'done' : 'active')}
        strokeWidth={1.5}
      />
      <line
        x1={cx}
        y1={cy}
        x2={ptrX}
        y2={ptrY}
        stroke="var(--wisp-accent)"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <circle cx={ptrX} cy={ptrY} r={3.2} fill="var(--wisp-accent)" />
      <circle cx={cx} cy={cy} r={2.5} fill="var(--wisp-accent)" />
      <rect
        x={cx - 34}
        y={cy - 18}
        width={68}
        height={36}
        rx={4}
        fill="var(--wisp-bg)"
        fillOpacity={0.92}
      />
      <SvgTex
        x={cx}
        y={cy - 8}
        width={68}
        height={18}
        tex={`p\\bmod 4 = ${mod4}`}
        tone={boundaryFired ? 'done' : 'active'}
        size={11.5}
      />
      <SvgTex
        x={cx}
        y={cy + 9}
        width={68}
        height={16}
        text={boundaryFired ? '触发压缩' : `蓄水 ${mod4 + 1}/4`}
        tone={boundaryFired ? 'done' : 'highlight'}
        size={11}
      />

      {/* Boundary Compression FlowPath -> CSA Pool */}
      <FlowPath
        d="M 240 100 C 266 100, 272 58, 294 58"
        tone={boundaryFired ? 'done' : 'active'}
        flow={boundaryFired && beat >= 1}
        dashed={!boundaryFired}
        dimmed={!boundaryFired || beat < 1}
        strokeWidth={boundaryFired ? 2.1 : 1.2}
      />

      {/* Right Top: CSA Paged KV (no outer gray card) */}
      <SvgTex
        x={296}
        y={20}
        width={388}
        height={22}
        anchor="start"
        tex="\text{CSA 分页池：} (p+1)\bmod 4 = 0 \text{ 触发 } 584\,\text{B}"
        size={12}
      />
      {pagedSpecs.map((pg, idx) => {
        const px = 296 + idx * 132;
        const filled = p >= pg.readyAt && (p > pg.readyAt || beat >= 2);
        const justFired = boundaryFired && p === pg.readyAt && beat >= 2;
        const tone: AnyTone = justFired ? 'done' : filled ? 'active' : 'neutral';
        return (
          <g key={`pg-${pg.id}`} className="wisp-svg-fade" opacity={filled ? 1 : 0.45}>
            {justFired && (
              <rect
                x={px - 2.5}
                y={33.5}
                width={129}
                height={51}
                rx={5.5}
                fill="none"
                stroke={toneStrokeVar('done')}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={px}
              y={36}
              width={124}
              height={46}
              rx={4}
              fill={filled ? toneFillVar(tone) : 'var(--wisp-bg)'}
              stroke={toneStrokeVar(tone)}
              strokeWidth={justFired ? 2 : 1.15}
              strokeDasharray={!filled ? '3 2' : undefined}
            />
            <SvgTex
              x={px + 62}
              y={50}
              width={116}
              height={18}
              tex={pg.tex}
              tone={tone}
              size={11.5}
            />
            <SvgTex
              x={px + 62}
              y={69}
              width={116}
              height={16}
              tex={filled ? pg.anchor : `p=${pg.readyAt}`}
              muted={!filled}
              size={11}
            />
          </g>
        );
      })}

      {/* Right Middle: Local SWA Window W=4 */}
      <SvgTex
        x={296}
        y={104}
        width={300}
        height={22}
        anchor="start"
        tex={`\\text{SWA 滑窗 } W=4\\;([t_{${swaStart}}..t_{${p}}])`}
        size={12}
      />
      {swaTokens.map((tokIdx, idx) => {
        const sx = 296 + idx * 99;
        const valid = tokIdx >= 0;
        const isNewest = tokIdx === p;
        const tone: AnyTone = !valid ? 'neutral' : isNewest ? 'done' : 'active';
        const word = valid ? CLINICAL_TOKENS[tokIdx].split(':')[1] : '—';
        return (
          <g
            key={`swa-${idx}`}
            className="wisp-svg-glide"
            opacity={valid ? (isNewest && beat === 0 ? 0.55 : 1) : 0.45}
          >
            <rect
              x={sx}
              y={119}
              width={91}
              height={36}
              rx={4}
              fill={valid ? toneFillVar(tone) : 'var(--wisp-bg)'}
              stroke={toneStrokeVar(tone)}
              strokeWidth={isNewest ? 1.8 : 1.1}
              strokeDasharray={!valid ? '3 2' : undefined}
            />
            <SvgTex
              x={sx + 45.5}
              y={137}
              width={86}
              height={22}
              tex={valid ? `t_{${tokIdx}}\\text{: }${word}` : '\\text{空}'}
              tone={valid ? tone : undefined}
              muted={!valid}
              size={11.5}
            />
          </g>
        );
      })}

      {/* Right Lower: HCA lcm(4,128) Alignment */}
      <SvgTex
        x={296}
        y={178}
        width={300}
        height={22}
        anchor="start"
        tex="\text{异构对齐：} \mathrm{lcm}(4, 128) = 128"
        size={12}
      />
      <VisualBar
        x={296}
        y={196}
        labelWidth={64}
        maxWidth={250}
        ratio={csaCount / 32}
        label="CSA 页槽"
        valueText={`${csaCount} / 32 条`}
        tone="active"
      />
      <VisualBar
        x={296}
        y={220}
        labelWidth={64}
        maxWidth={250}
        ratio={hcaBuffered / 128}
        label="HCA 蓄水"
        valueText={`${hcaBuffered} / 128 步`}
        tone="highlight"
      />

      {/* Bottom Compact Clickable t0..t11 Token Strip (replacing SvgScrubber) */}
      {CLINICAL_TOKENS.map((tokStr, idx) => {
        const bx = 16 + idx * 56;
        const word = tokStr.split(':')[1];
        const isCurrent = idx === p;
        const isPast = idx < p;
        const isBoundary = (idx + 1) % 4 === 0;
        const tone: AnyTone = isBoundary && idx <= p ? 'done' : idx <= p ? 'active' : 'neutral';

        return (
          <InteractiveCell
            key={`tok-strip-${idx}`}
            label={`跳转至解码步 t${idx} (${word})`}
            active={isCurrent}
            onActivate={() => onSelectPos(idx)}
          >
            {isCurrent && beat === 0 && (
              <rect
                x={bx - 2.5}
                y={263.5}
                width={56}
                height={47}
                rx={5.5}
                fill="none"
                stroke={toneStrokeVar(tone)}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={bx}
              y={266}
              width={51}
              height={42}
              rx={4}
              fill={isPast || isCurrent ? toneFillVar(tone) : 'var(--wisp-bg)'}
              stroke={isCurrent ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
              strokeWidth={isCurrent ? 2.2 : isBoundary ? 1.4 : 1}
              strokeDasharray={idx > p ? '3 2' : undefined}
              opacity={idx > p ? 0.6 : 1}
            />
            <SvgTex
              x={bx + 25.5}
              y={279}
              width={46}
              height={16}
              tex={`t_{${idx}}`}
              tone={isCurrent ? 'active' : tone}
              muted={idx > p}
              size={11.5}
            />
            <SvgTex
              x={bx + 25.5}
              y={296}
              width={48}
              height={14}
              text={word}
              muted={idx > p}
              size={10.5}
            />
          </InteractiveCell>
        );
      })}
    </SvgStage>
  );
}
