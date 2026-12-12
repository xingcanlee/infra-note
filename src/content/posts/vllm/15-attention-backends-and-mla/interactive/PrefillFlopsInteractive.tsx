import { useMemo, useState } from 'react';
import { KvStepper, useKvPlayback } from '../../interactive/KvPlayback';
import { type Step } from '@/interactive/kit';
import {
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
  useSvgDefs,
} from '@/interactive/kit';

const SEQ_OPTIONS = [
  { id: '1024', label: '1K' },
  { id: '4096', label: '4K' },
  { id: '8192', label: '8K' },
  { id: '16384', label: '16K' },
] as const;

const HIT_STEP = 5;
const MAX_HIT = 90;

const D_MODEL = 7168;
const N_HEADS = 128;
const Q_RANK = 1536;
const KV_RANK = 512;
const D_NOPE = 128;
const D_ROPE = 64;
const D_V = 128;
const MOE_INTER = 2048;
const N_ACT = 8;
const N_SHARED = 1;
const N_ROUTED = 256;

export interface PrefillFlopsState {
  seqLen: number;
  hitPct: number;
  baseGflops: number;
  cachedGflops: number;
  savedGflops: number;
  formulaTex: string;
}

interface FlopsBreakdown {
  proj: number;
  attn: number;
  moe: number;
  total: number;
}

export function computeDsv3LayerBreakdown(totalLen: number, cacheLen: number): FlopsBreakdown {
  const qLen = totalLen - cacheLen;
  const qDown = 2 * qLen * D_MODEL * Q_RANK;
  const qUp = 2 * qLen * Q_RANK * N_HEADS * (D_NOPE + D_ROPE);
  const kvDown = 2 * qLen * D_MODEL * (KV_RANK + D_ROPE);
  const kvUp = 2 * totalLen * KV_RANK * N_HEADS * (D_NOPE + D_V);
  const effPairs = qLen * cacheLen + 0.5 * qLen * qLen;
  const attnCore = 2 * N_HEADS * effPairs * (D_NOPE + D_ROPE + D_V);
  const oProj = 2 * qLen * (N_HEADS * D_V) * D_MODEL;
  const moe = qLen * (6 * D_MODEL * MOE_INTER * (N_ACT + N_SHARED) + 2 * D_MODEL * N_ROUTED);

  const proj = (qDown + qUp + kvDown + kvUp) / 1e9;
  const attn = (attnCore + oProj) / 1e9;
  const moeG = moe / 1e9;
  return {
    proj,
    attn,
    moe: moeG,
    total: proj + attn + moeG,
  };
}

function buildState(seqLen: number, hitPct: number): PrefillFlopsState {
  const cacheLen = Math.floor((seqLen * hitPct) / 100);
  const baseGflops = computeDsv3LayerBreakdown(seqLen, 0).total;
  const cachedGflops = computeDsv3LayerBreakdown(seqLen, cacheLen).total;
  const savedGflops = baseGflops - cachedGflops;
  const savePct = ((savedGflops / baseGflops) * 100).toFixed(1);
  return {
    seqLen,
    hitPct,
    baseGflops,
    cachedGflops,
    savedGflops,
    formulaTex: `$S=${seqLen},\\; p=${hitPct}\\% \\Rightarrow ${baseGflops.toFixed(1)} \\to ${cachedGflops.toFixed(1)}\\;\\text{GFLOPs}\\;(\\text{节省 }${savePct}\\%)$`,
  };
}

export function buildPrefillFlopsSteps(): Step<PrefillFlopsState>[] {
  assertMaxHues(['active', 'activation', 'highlight']);
  return [
    {
      label: '短序列基线',
      state: buildState(1024, 75),
      caption:
        '1K 上下文命中 75% 前缀时，单层计算量从 1241.6 降至 344.2 GFLOPs，省去 897.4 GFLOPs。',
    },
    {
      label: '长序列放大',
      state: buildState(16384, 75),
      caption:
        '16K 上下文命中 75% 前缀时，单层计算量从 30174.3 降至 10017.5 GFLOPs，绝对节省放大至 22.5 倍。',
    },
  ];
}

export default function PrefillFlopsInteractive({
  title = '图 4：前缀命中率对 DeepSeek-V3 单层 Prefill 计算量的影响',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'activation', 'highlight']);
  const [seqId, setSeqId] = useState('4096');
  const player = useKvPlayback(MAX_HIT / HIT_STEP + 1, 75 / HIT_STEP, 950);

  const seqLen = Number(seqId);
  const hitPct = player.frame * HIT_STEP;
  const cacheLen = Math.floor((seqLen * hitPct) / 100);
  const base = useMemo(() => computeDsv3LayerBreakdown(seqLen, 0), [seqLen]);
  const cached = useMemo(() => computeDsv3LayerBreakdown(seqLen, cacheLen), [seqLen, cacheLen]);
  const savedGflops = base.total - cached.total;
  const savePct = (savedGflops / base.total) * 100;

  const curvePoints = useMemo(() => {
    const pts: Array<{ hit: number; gflops: number }> = [];
    for (let p = 0; p <= MAX_HIT; p += HIT_STEP) {
      pts.push({
        hit: p,
        gflops: computeDsv3LayerBreakdown(seqLen, Math.floor((seqLen * p) / 100)).total,
      });
    }
    return pts;
  }, [seqLen]);

  const caption =
    hitPct === 0
      ? `未命中缓存，全部 ${seqLen} 个位置都需要计算。单层计算量约为 ${base.total.toFixed(1)} GFLOPs。`
      : `模型计算 ${seqLen - cacheLen} 个新查询，仍需展开 ${seqLen} 个位置的 KV。单层计算量从 ${base.total.toFixed(1)} 降至 ${cached.total.toFixed(1)} GFLOPs。`;

  return (
    <InteractiveFigure
      title={title}
      label="Prefix Cache 对 DeepSeek-V3 单层 Prefill 计算量的影响"
      caption={caption}
      figureRef={player.figureRef}
      demo={player.demo}
      onReset={() => {
        setSeqId('4096');
        player.reset();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换总序列长度"
          value={seqId}
          onChange={(next) => {
            player.pause();
            setSeqId(next);
          }}
          options={SEQ_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
        />
      }
      controls={
        <>
          <div className="wisp-step-meta" style={{ width: '100%' }}>
            <div className="wisp-step-meta__controls">
              <Slider
                label="命中率 $p$"
                min={0}
                max={MAX_HIT}
                step={HIT_STEP}
                value={hitPct}
                valueText={`${hitPct}%`}
                onChange={(p) => player.seek(p / HIT_STEP)}
              />
            </div>
            <span className="wisp-stage-hint">
              {`命中 ${cacheLen} / ${seqLen} token · 省 ${savedGflops.toFixed(1)} GFLOPs`}
            </span>
          </div>
          <KvStepper player={player}>
            {hitPct ? '计算量减少 ' + savePct.toFixed(1) + '%' : '未命中缓存'}
          </KvStepper>
        </>
      }
    >
      <div className="kv-compact">
        <div className="kv-compact__heading">
          <b>各项剩余计算量</b>
          <span>无缓存时为 100%</span>
        </div>
        {(['proj', 'attn', 'moe'] as const).map((key) => (
          <div key={key}>
            <div className="kv-compact__heading">
              <b>{{ proj: 'Q/KV 投影', attn: '注意力', moe: 'MoE 前馈' }[key]}</b>
              <span>
                {((cached[key] / base[key]) * 100).toFixed(1)}% · {cached[key].toFixed(1)} GFLOPs
              </span>
            </div>
            <div className="kv-flops-bar">
              <span style={{ transform: 'scaleX(' + cached[key] / base[key] + ')' }} />
            </div>
          </div>
        ))}
      </div>
      <PrefillFlopsSvg
        seqLen={seqLen}
        hitPct={hitPct}
        base={base}
        cached={cached}
        savedGflops={savedGflops}
        savePct={savePct}
        curvePoints={curvePoints}
      />
    </InteractiveFigure>
  );
}

function PrefillFlopsSvg({
  seqLen,
  hitPct,
  base,
  cached,
  savedGflops,
  savePct,
  curvePoints,
}: {
  seqLen: number;
  hitPct: number;
  base: FlopsBreakdown;
  cached: FlopsBreakdown;
  savedGflops: number;
  savePct: number;
  curvePoints: readonly { hit: number; gflops: number }[];
}) {
  const { hatch } = useSvgDefs();

  const px0 = 58;
  const px1 = 336;
  const py0 = 46;
  const py1 = 246;
  const maxY = base.total * 1.1;

  const toX = (p: number) => px0 + (p / MAX_HIT) * (px1 - px0);
  const toY = (g: number) => py1 - (g / maxY) * (py1 - py0);

  const curvePath = curvePoints
    .map(
      (pt, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${toX(pt.hit).toFixed(1)} ${toY(pt.gflops).toFixed(1)}`,
    )
    .join(' ');

  const baseLineY = toY(base.total);
  const activeX = toX(hitPct);
  const activeY = toY(cached.total);

  const bx0 = 374;
  const barW = 310;
  const barH = 24;

  const baseProjW = (base.proj / base.total) * barW;
  const baseAttnW = (base.attn / base.total) * barW;
  const baseMoeW = (base.moe / base.total) * barW;

  const cachedProjW = (cached.proj / base.total) * barW;
  const cachedAttnW = (cached.attn / base.total) * barW;
  const cachedMoeW = (cached.moe / base.total) * barW;
  const savedW = Math.max(0, barW - (cachedProjW + cachedAttnW + cachedMoeW));

  const yTicks = [0, 0.5, 1].map((f) => base.total * f);

  return (
    <SvgStage
      width={700}
      height={295}
      ariaLabel="DeepSeek-V3 单层 Prefill 计算量曲线与 Q/KV 投影、Attention、MoE 分项堆叠对比"
    >
      {/* Left: Inline SVG FLOPs Curve */}
      <SvgTex
        x={16}
        y={19}
        width={210}
        anchor="start"
        size={12.5}
        text={`单层计算量 ($S=${seqLen}$)`}
      />

      {yTicks.map((val, i) => {
        const yy = toY(val);
        return (
          <g key={`yt-${i}`}>
            <line
              x1={px0}
              y1={yy}
              x2={px1}
              y2={yy}
              stroke="var(--wisp-border)"
              strokeWidth={0.8}
              strokeDasharray={i > 0 ? '2 3' : undefined}
            />
            <text
              x={px0 - 6}
              y={yy + 4}
              textAnchor="end"
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {val >= 1000 ? `${(val / 1000).toFixed(1)}T` : `${val.toFixed(0)}G`}
            </text>
          </g>
        );
      })}

      {[0, 25, 50, 75, 90].map((p) => {
        const xx = toX(p);
        return (
          <g key={`xt-${p}`}>
            <line
              x1={xx}
              y1={py1}
              x2={xx}
              y2={py1 + 4}
              stroke="var(--wisp-border)"
              strokeWidth={1}
            />
            <text
              x={xx}
              y={py1 + 16}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {`${p}%`}
            </text>
          </g>
        );
      })}
      <line x1={px0} y1={py0} x2={px0} y2={py1} stroke="var(--wisp-border)" strokeWidth={1} />
      <SvgTex
        x={(px0 + px1) / 2}
        y={279}
        width={200}
        muted
        size={12}
        text="Prefix Cache 命中率 $p$"
      />

      {/* Baseline horizontal reference line */}
      <line
        x1={px0}
        y1={baseLineY}
        x2={px1}
        y2={baseLineY}
        stroke={toneStrokeVar('activation')}
        strokeWidth={1.6}
        strokeDasharray="5 3"
      />
      <SvgTex
        x={px0 + 6}
        y={baseLineY - 12}
        width={140}
        anchor="start"
        tone="activation"
        size={11.5}
        text={`基线 $${base.total.toFixed(1)}\\,\\text{G}$`}
      />

      {/* Active hit rate vertical rule & savings span */}
      <g className="wisp-svg-glide" style={{ transform: `translateX(${activeX}px)` }}>
        <line
          x1={0}
          y1={py0}
          x2={0}
          y2={py1}
          stroke={toneStrokeVar('highlight')}
          strokeWidth={1.25}
          strokeDasharray="3 2"
        />
        {hitPct > 0 && (
          <line
            x1={0}
            y1={baseLineY + 2}
            x2={0}
            y2={activeY - 5}
            stroke={toneStrokeVar('highlight')}
            strokeWidth={2}
          />
        )}
      </g>

      {/* Main FLOPs curve */}
      <path
        d={curvePath}
        fill="none"
        stroke={toneStrokeVar('active')}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Active point */}
      <g className="wisp-svg-glide" style={{ transform: `translate(${activeX}px, ${activeY}px)` }}>
        <circle
          cx={0}
          cy={0}
          r={9}
          fill="none"
          stroke={toneStrokeVar('active')}
          strokeWidth={1.5}
          opacity={0.42}
          pointerEvents="none"
        />
        <circle
          cx={0}
          cy={0}
          r={5}
          fill="var(--wisp-bg)"
          stroke={toneStrokeVar('active')}
          strokeWidth={2.4}
        />
      </g>

      {/* Vertical divider */}
      <line x1={356} y1={12} x2={356} y2={282} stroke="var(--wisp-border)" strokeWidth={1} />

      {/* Right: Stacked Component Comparison */}
      <SvgLegend
        x={bx0}
        y={12}
        itemGap={102}
        items={[
          { label: 'Q/KV 投影', tone: 'active' },
          { label: 'Attention', tone: 'activation' },
          { label: 'MoE 前馈', tone: 'highlight' },
        ]}
      />

      {/* Bar 1: Baseline (p = 0%) */}
      <SvgTex x={bx0} y={44} width={150} anchor="start" size={12} text={'无缓存 ($p = 0\\%$)'} />
      <text x={bx0 + barW} y={48} textAnchor="end" className="wisp-svg-mono" fill="var(--wisp-fg)">
        {`${base.total.toFixed(1)} GFLOPs`}
      </text>
      <g>
        <rect
          x={bx0}
          y={55}
          width={baseProjW}
          height={barH}
          rx={3}
          fill={toneFillVar('active')}
          stroke={toneStrokeVar('active')}
          strokeWidth={1.15}
        />
        <rect
          x={bx0 + baseProjW}
          y={55}
          width={baseAttnW}
          height={barH}
          fill={toneFillVar('activation')}
          stroke={toneStrokeVar('activation')}
          strokeWidth={1.15}
        />
        <rect
          x={bx0 + baseProjW + baseAttnW}
          y={55}
          width={baseMoeW}
          height={barH}
          rx={3}
          fill={toneFillVar('highlight')}
          stroke={toneStrokeVar('highlight')}
          strokeWidth={1.15}
        />
      </g>

      {/* Bar 2: Prefix Cache Enabled */}
      <SvgTex
        x={bx0}
        y={98}
        width={170}
        anchor="start"
        size={12}
        text={`命中 ($p = ${hitPct}\\%$)`}
      />
      <text
        x={bx0 + barW}
        y={102}
        textAnchor="end"
        className="wisp-svg-mono"
        fill={toneStrokeVar('active')}
      >
        {hitPct
          ? `${cached.total.toFixed(1)}G (-${savePct.toFixed(1)}%)`
          : `${base.total.toFixed(1)} GFLOPs`}
      </text>
      <g>
        {cachedProjW > 0 && (
          <rect
            x={bx0}
            y={109}
            width={cachedProjW}
            height={barH}
            rx={3}
            fill={toneFillVar('active')}
            stroke={toneStrokeVar('active')}
            strokeWidth={1.15}
          />
        )}
        {cachedAttnW > 0 && (
          <g className="wisp-svg-glide" style={{ transform: `translateX(${bx0 + cachedProjW}px)` }}>
            <rect
              x={0}
              y={109}
              width={cachedAttnW}
              height={barH}
              fill={toneFillVar('activation')}
              stroke={toneStrokeVar('activation')}
              strokeWidth={1.15}
            />
          </g>
        )}
        {cachedMoeW > 0 && (
          <g
            className="wisp-svg-glide"
            style={{ transform: `translateX(${bx0 + cachedProjW + cachedAttnW}px)` }}
          >
            <rect
              x={0}
              y={109}
              width={cachedMoeW}
              height={barH}
              rx={3}
              fill={toneFillVar('highlight')}
              stroke={toneStrokeVar('highlight')}
              strokeWidth={1.15}
            />
          </g>
        )}
        {savedW > 2 && (
          <g
            className="wisp-svg-glide"
            style={{ transform: `translateX(${bx0 + cachedProjW + cachedAttnW + cachedMoeW}px)` }}
          >
            <rect
              x={0}
              y={109}
              width={savedW}
              height={barH}
              rx={3}
              fill={hatch('neutral')}
              stroke="var(--wisp-border)"
              strokeWidth={1}
              strokeDasharray="3 2"
            />
            {savedW > 64 && (
              <text
                x={savedW / 2}
                y={125}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill="var(--wisp-muted)"
              >
                {`-${savedGflops.toFixed(1)}G`}
              </text>
            )}
          </g>
        )}
      </g>

      {/* Component Retention VisualBars */}
      <SvgTex
        x={bx0}
        y={156}
        width={250}
        anchor="start"
        size={12}
        text="剩余计算量（新查询 $q = (1-p)S$）"
      />
      <VisualBar
        x={bx0}
        y={172}
        labelWidth={70}
        maxWidth={126}
        height={15}
        ratio={cached.proj / base.proj}
        label="Q/KV 投影"
        valueText={`${((cached.proj / base.proj) * 100).toFixed(1)}% · ${cached.proj.toFixed(1)}G`}
        tone="active"
      />
      <VisualBar
        x={bx0}
        y={201}
        labelWidth={70}
        maxWidth={126}
        height={15}
        ratio={cached.attn / base.attn}
        label="Attention"
        valueText={`${((cached.attn / base.attn) * 100).toFixed(1)}% · ${cached.attn.toFixed(1)}G`}
        tone="activation"
      />
      <VisualBar
        x={bx0}
        y={230}
        labelWidth={70}
        maxWidth={126}
        height={15}
        ratio={cached.moe / base.moe}
        label="MoE 前馈"
        valueText={`${((cached.moe / base.moe) * 100).toFixed(1)}% · ${cached.moe.toFixed(1)}G`}
        tone="highlight"
      />
      <SvgTex
        x={bx0}
        y={275}
        width={310}
        anchor="start"
        muted
        size={11.5}
        text={'点积 $\\propto (1-p^2)S^2$，KV 展开仍覆盖 $S$ 个位置'}
      />
    </SvgStage>
  );
}
