import { useState, type CSSProperties } from 'react';
import { RichText } from 'astro-wisp/explainers';
import { motion } from 'motion/react';
import {
  AnimatedNumber,
  LabExplainer,
  SPRING,
  Segmented,
  Slider,
  SlotStrip,
  StageBlock,
  StatStrip,
  toneFillVar,
  toneStrokeVar,
  type AnyTone,
  type SlotItem,
} from '@/explainers/kit';
import {
  MODE_OPTIONS,
  buildSinkNsaRouteSteps,
  computeSinkNsaSnapshot,
  type SinkNsaMode,
} from './steps';

export { buildSinkNsaRouteSteps };

export interface SinkNsaRouteExplainerProps {
  title?: string;
}

const TOKEN_ROLES = [
  '起始词',
  '普通词',
  '关键信息',
  '普通词',
  '普通词',
  '近邻词',
  '近邻词',
  '当前词',
] as const;

const NSA_BRANCHES: ReadonlyArray<{
  id: string;
  label: string;
  gate: number;
  scope: string;
  tone: AnyTone;
}> = [
  {
    id: 'cmp',
    label: '1. 压缩 $\\text{cmp}$',
    gate: 0.25,
    scope: '块 0 $[0,1]$（含 $t_0$）+ 块 1..3 全局覆盖',
    tone: 'active',
  },
  {
    id: 'slc',
    label: '2. 选择 $\\text{slc}$',
    gate: 0.5,
    scope: '动态召回中段块 $[t_2, t_3]$',
    tone: 'done',
  },
  {
    id: 'win',
    label: '3. 滑窗 $\\text{win}$',
    gate: 0.25,
    scope: '独立局部滑窗 $W=3$ $[t_5..t_7]$',
    tone: 'active',
  },
];

const TRACK_ROW: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '7.5rem minmax(0, 1fr) auto',
  alignItems: 'center',
  gap: '0.625rem',
  fontSize: '0.75rem',
};

const BAR_RAIL: CSSProperties = {
  position: 'relative',
  height: '1.375rem',
  border: '1px solid var(--wisp-border)',
  borderRadius: '3px',
  background: 'var(--wisp-bg)',
  overflow: 'hidden',
};

const MONO_VAL: CSSProperties = {
  fontFamily: 'var(--wisp-font-mono)',
  fontSize: '0.6875rem',
  fontWeight: 600,
};

export default function SinkNsaRouteExplainer({ title }: SinkNsaRouteExplainerProps) {
  const [mode, setMode] = useState<SinkNsaMode>('full_causal');
  const [z0, setZ0] = useState<number>(6.0);

  const snap = computeSinkNsaSnapshot(mode, z0);
  const isFull = mode === 'full_causal';
  const isPureSwa = mode === 'pure_swa';
  const isSinkSwa = mode === 'sink_swa';
  const isNsa = mode === 'nsa_3branch';

  const bannerTone: AnyTone = isPureSwa ? 'highlight' : isNsa ? 'done' : 'active';
  const bannerText = isFull
    ? '全量扫描：查询 $q_7$ 读取全部 8 个历史位置（开销随长度线性增长）'
    : isPureSwa
      ? `纯滑窗丢弃 $t_0$：局部 $[t_5..t_7]$ 权重放大 ${snap.windowAmp.toFixed(1)}× 至 100%`
      : isSinkSwa
        ? `保留 $t_0$ 稳住 Softmax（滑窗回落至 ${(snap.windowMass * 100).toFixed(1)}%），但中段 $t_2$ 仍被遮蔽`
        : 'NSA 三分支并行：全局压缩 + 精准选回中段 $[t_2, t_3]$ + 局部滑窗';

  const tokenItems: SlotItem[] = snap.weights.map((prob, idx) => {
    const isMasked = !snap.mask[idx];
    const isSink = idx === 0;
    const isMidFact = idx === 2;
    const isWin = idx >= 5;
    const tone: AnyTone = isMasked
      ? 'mask'
      : isNsa && isMidFact
        ? 'done'
        : isPureSwa && isWin
          ? 'highlight'
          : isSink || isWin
            ? 'active'
            : 'neutral';

    return {
      id: `tok-${idx}`,
      label: `$t_${idx}$`,
      value: isMasked ? '0%' : `${(prob * 100).toFixed(prob >= 0.1 ? 0 : 1)}%`,
      sublabel: isMasked ? (isPureSwa && isSink ? '已丢弃' : '已遮蔽') : TOKEN_ROLES[idx],
      tone,
      active: !isMasked && (isSink || (isNsa && isMidFact) || isWin),
      dimmed: isMasked,
      dashed: isMasked,
    };
  });

  return (
    <LabExplainer
      title={title}
      label="全量注意力、SWA、Attention Sink 与 NSA 三分支对比"
      formula={snap.formulaTex}
      caption={snap.caption}
      onReset={() => {
        setMode('full_causal');
        setZ0(6.0);
      }}
      controls={
        <>
          <Segmented
            options={MODE_OPTIONS}
            value={mode}
            onChange={setMode}
            ariaLabel="选择注意力可见范围与稀疏分支模式"
          />
          <Slider
            label="Sink 打分 z0"
            min={0}
            max={6}
            step={0.5}
            value={z0}
            valueText={isPureSwa ? `${z0.toFixed(1)} (已丢弃)` : z0.toFixed(1)}
            onChange={setZ0}
          />
        </>
      }
    >
      <StageBlock
        title={bannerText}
        badge={isNsa ? '三分支门控 · 查询 $q_7$' : '当前查询 $q_7$'}
        tone={bannerTone}
      >
        {isNsa ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {NSA_BRANCHES.map((br) => (
              <div key={br.id} style={TRACK_ROW}>
                <span style={{ fontWeight: 600, color: 'var(--wisp-fg)' }}>
                  <RichText text={br.label} />
                </span>
                <div style={BAR_RAIL}>
                  <motion.div
                    initial={false}
                    animate={{ width: `${br.gate * 100}%` }}
                    transition={SPRING}
                    style={{
                      height: '100%',
                      background: toneFillVar(br.tone),
                      borderRight: `2px solid ${toneStrokeVar(br.tone)}`,
                    }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      inset: '0 0.5rem',
                      display: 'flex',
                      alignItems: 'center',
                      fontSize: '0.6875rem',
                      color: 'var(--wisp-fg)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    <RichText text={br.scope} />
                  </span>
                </div>
                <span className="wisp-pill" data-tone={br.tone}>
                  <AnimatedNumber
                    value={br.gate}
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  />
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '0.5rem',
              fontSize: '0.75rem',
            }}
          >
            <span className="wisp-pill" data-tone={isPureSwa ? 'highlight' : 'active'}>
              <RichText
                text={
                  isFull
                    ? '可见通路：全部 8 个历史位置'
                    : isPureSwa
                      ? '可见通路：仅滑窗 $[t_5..t_7]$（$t_0$ 已移出 KV 缓存）'
                      : '可见通路：L 型掩码 $t_0 + [t_5..t_7]$'
                }
              />
            </span>
            {isSinkSwa && (
              <span className="wisp-pill" data-tone="neutral">
                <RichText text={'中段位置被静态掩码遮蔽（读不到 $t_2$）'} />
              </span>
            )}
          </div>
        )}
      </StageBlock>

      <SlotStrip title="历史序列可见性（8 个 token · $t_0..t_7$）" items={tokenItems} columns={8} />

      <StageBlock
        title="Softmax 注意力权重分布"
        badge={
          isPureSwa
            ? `局部滑窗合计 100%（${snap.windowAmp.toFixed(1)}×）`
            : '局部滑窗 W = 3 ($[t_5..t_7]$)'
        }
        tone={isPureSwa ? 'highlight' : 'neutral'}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
            gap: '0.375rem',
            alignItems: 'end',
          }}
        >
          {snap.weights.map((prob, idx) => {
            const isMasked = !snap.mask[idx];
            const isWin = idx >= 5;
            const barTone: AnyTone = isMasked
              ? 'mask'
              : idx === 0
                ? 'active'
                : idx === 2 && (isNsa || prob > 0.05)
                  ? 'done'
                  : isWin
                    ? isPureSwa
                      ? 'highlight'
                      : 'active'
                    : 'neutral';
            const frac = isMasked || prob >= 0.1 ? 0 : 1;

            return (
              <div
                key={`bar-${idx}`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '0.25rem',
                  opacity: isMasked ? 0.45 : 1,
                }}
              >
                <span
                  style={{ ...MONO_VAL, color: isMasked ? 'var(--wisp-muted)' : 'var(--wisp-fg)' }}
                >
                  <AnimatedNumber
                    value={isMasked ? 0 : Number((prob * 100).toFixed(frac))}
                    suffix="%"
                    format={{ minimumFractionDigits: frac, maximumFractionDigits: frac }}
                  />
                </span>
                <div
                  style={{
                    width: '100%',
                    height: '5.5rem',
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'center',
                    padding: '2px',
                    borderRadius: '3px',
                    background: 'var(--wisp-bg)',
                    border: isWin
                      ? `1px dashed ${isPureSwa ? toneStrokeVar('highlight') : 'var(--wisp-border)'}`
                      : '1px solid var(--wisp-border)',
                  }}
                >
                  <motion.div
                    initial={false}
                    animate={{ height: `${isMasked ? 4 : Math.max(6, Math.round(prob * 100))}%` }}
                    transition={SPRING}
                    style={{
                      width: '76%',
                      borderRadius: '3px',
                      background:
                        barTone === 'neutral' ? 'var(--wisp-surface)' : toneFillVar(barTone),
                      border: `1.5px ${isMasked ? 'dashed' : 'solid'} ${barTone === 'neutral' ? 'var(--wisp-border)' : toneStrokeVar(barTone)}`,
                    }}
                  />
                </div>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--wisp-fg)' }}>
                  <RichText text={`$t_${idx}$`} />
                </span>
              </div>
            );
          })}
        </div>
      </StageBlock>

      <StatStrip
        items={[
          {
            label: '起始位 $t_0$',
            value: isPureSwa ? '0.00% (丢弃)' : Number((snap.sinkMass * 100).toFixed(2)),
            suffix: isPureSwa ? undefined : '%',
            decimals: 2,
            tone: isPureSwa ? 'highlight' : 'active',
          },
          {
            label: '中段关键位 $t_2$',
            value: Number((snap.midMass * 100).toFixed(2)),
            suffix: '%',
            decimals: 2,
            tone: isNsa ? 'done' : 'neutral',
          },
          {
            label: '局部滑窗 $[t_5..t_7]$',
            value: Number((snap.windowMass * 100).toFixed(2)),
            suffix: '%',
            decimals: 2,
            tone: isPureSwa ? 'highlight' : 'active',
          },
          {
            label: '滑窗放大倍数',
            value: isNsa ? '三分支门控' : Number(snap.windowAmp.toFixed(1)),
            suffix: isNsa ? undefined : '×',
            decimals: 1,
            tone: isPureSwa && snap.windowAmp > 5 ? 'highlight' : 'done',
          },
        ]}
      />
    </LabExplainer>
  );
}
