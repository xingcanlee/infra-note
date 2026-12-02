import { RichText } from 'astro-wisp/explainers';
import { useMemo, useState } from 'react';
import {
  LabExplainer,
  Segmented,
  Slider,
  SlotStrip,
  StageBlock,
  StatStrip,
  type AnyTone,
  type SlotItem,
} from '@/explainers/kit';
import {
  CONV_TOKENS,
  KERNEL_SIZE,
  buildShortConvSteps,
  computeDilatedConvAt,
  type ConvTap,
  type DilationRate,
} from './steps';

export { buildShortConvSteps };

export interface ShortConvExplainerProps {
  title?: string;
}

const DILATION_OPTIONS = [
  { id: '1' as const, label: '标准 δ=1' },
  { id: '3' as const, label: '空洞 δ=3' },
] as const;

function formatDotTex(taps: readonly ConvTap[]): string {
  return taps
    .map((t, idx) => {
      const absW = Math.abs(t.weight);
      const term = `${absW}\\times ${t.xVal}`;
      if (idx === 0) return t.weight < 0 ? `-${term}` : term;
      return t.weight < 0 ? ` - ${term}` : ` + ${term}`;
    })
    .join('');
}

export default function ShortConvExplainer({ title }: ShortConvExplainerProps) {
  const [pos, setPos] = useState<number>(9);
  const [dilation, setDilation] = useState<DilationRate>(3);

  const res = useMemo(() => computeDilatedConvAt(pos, dilation), [pos, dilation]);
  const allResults = useMemo(
    () => CONV_TOKENS.map((tok) => computeDilatedConvAt(tok.pos, dilation)),
    [dilation],
  );

  const activePadCount = (KERNEL_SIZE - 1) * dilation;
  const tapMap = new Map(res.taps.map((t) => [t.srcPos, t]));
  const padHitCount = res.taps.filter((t) => t.isPad).length;
  const spanWidth = (KERNEL_SIZE - 1) * dilation + 1;
  const rfTone: AnyTone = dilation === 3 ? 'done' : 'active';

  const formulaTex = `$y_{${pos}} = \\sum_{i=0}^{3} w_i\\,u_{${pos}-${dilation}i} = ${res.y.toFixed(2)}$`;
  const captionText =
    `当前位置 $t=${pos}$（“${res.tokenText}”，$u_${pos}=${res.xAtPos}$），空洞率 $\\delta=${dilation}$ 对应左侧 Padding ${activePadCount} 格、感受野跨度 ${spanWidth} 格；` +
    `本次 4 个采样位置中有 ${padHitCount} 个落入 Padding 区，算得 $y_${pos} = ${res.y.toFixed(2)}$，经 SiLU 加回残差得 ${res.out.toFixed(2)}。`;

  const tokenItems: SlotItem[] = CONV_TOKENS.map((tok) => {
    const hitTap = tapMap.get(tok.pos);
    const isCurrent = tok.pos === pos;
    const tone: AnyTone = isCurrent ? 'active' : hitTap ? 'done' : 'neutral';
    return {
      id: `in-${tok.pos}`,
      label: `${tok.pos} · ${tok.text}`,
      value: tok.xVal,
      sublabel: hitTap ? `$w_${hitTap.tapIdx}$` : undefined,
      tone,
      active: isCurrent,
    };
  });

  const outputItems: SlotItem[] = CONV_TOKENS.map((tok) => {
    const item = allResults[tok.pos];
    const isCurrent = tok.pos === pos;
    const isDone = tok.pos < pos;
    return {
      id: `out-${tok.pos}`,
      label: `$y_${tok.pos}$`,
      value: item.y.toFixed(2),
      sublabel: tok.text,
      tone: isCurrent ? 'active' : isDone ? 'done' : 'neutral',
      active: isCurrent,
      dimmed: tok.pos > pos,
    };
  });

  return (
    <LabExplainer
      title={title}
      label="ShortConv 一维因果空洞卷积微实验"
      stageMinHeight={280}
      formula={formulaTex}
      caption={captionText}
      onReset={() => {
        setPos(9);
        setDilation(3);
      }}
      controls={
        <>
          <Slider
            label="位置 t"
            min={0}
            max={9}
            step={1}
            value={pos}
            valueText={`t=${pos} (${res.tokenText})`}
            onChange={setPos}
          />
          <Segmented
            ariaLabel="切换空洞率"
            options={DILATION_OPTIONS}
            value={String(dilation) as '1' | '3'}
            onChange={(next) => setDilation(Number(next) as DilationRate)}
          />
        </>
      }
    >
      <StageBlock
        title={`输入序列与 1D 因果卷积（$k=4$，感受野跨度 ${spanWidth} 格，左侧 Padding 上限 ${activePadCount} 格）`}
        badge={padHitCount > 0 ? `Padding 区命中 ${padHitCount} 个` : '4 个采样位置均在序列内'}
        tone={padHitCount > 0 ? 'highlight' : rfTone}
      >
        <SlotStrip
          title={'10 词序列 $t = 0 \\dots 9$'}
          items={tokenItems}
          focusLayoutId="sc-token-focus"
          columns={10}
          compact
        />
        <div className="wisp-grid-4">
          {res.taps
            .slice()
            .reverse()
            .map((tap) => {
              const tapTone: AnyTone = tap.isPad
                ? 'highlight'
                : tap.tapIdx === 0
                  ? 'active'
                  : 'done';
              return (
                <div
                  key={`tap-${tap.tapIdx}`}
                  className="wisp-slot"
                  data-tone={tapTone}
                  data-active={tap.tapIdx === 0 ? 'true' : undefined}
                  data-dashed={tap.isPad ? 'true' : undefined}
                >
                  <div className="wisp-slot__label">
                    <RichText text={`$w_${tap.tapIdx} = ${tap.weight}$`} />
                  </div>
                  <div className="wisp-slot__val">
                    <RichText text={`$u_{${tap.srcPos}} = ${tap.xVal}$`} />
                  </div>
                  <div className="wisp-slot__sub">
                    {tap.isPad
                      ? 'Padding 区（t < 0）· 贡献 0.00'
                      : `${tap.tokenText} · 乘积 ${tap.term.toFixed(2)}`}
                  </div>
                </div>
              );
            })}
        </div>
      </StageBlock>

      <SlotStrip
        title={'输出序列 $y_0 \\dots y_9$'}
        items={outputItems}
        focusLayoutId="sc-output-focus"
        columns={10}
        compact
      />

      <StageBlock
        title={`实时点积手算：$t=${pos}$（“${res.tokenText}”，$u_${pos}=${res.xAtPos}$）`}
        badge={`空洞 δ=${dilation}`}
        tone="active"
      >
        <div className="wisp-formula-line" style={{ textAlign: 'start' }}>
          <RichText
            text={`采样位置 $[${res.taps
              .slice()
              .reverse()
              .map((t) => t.srcPos)
              .join(
                ',\\;',
              )}]$（Padding ${padHitCount} 个）：$y_${pos} = ${formatDotTex(res.taps)}$`}
          />
        </div>
        <StatStrip
          items={[
            { label: `卷积结果 $y_${pos}$`, value: res.y, decimals: 2, tone: 'active' },
            {
              label: `残差输出 $u_${pos}+\\operatorname{SiLU}(y_${pos})$`,
              value: res.out,
              decimals: 2,
              tone: 'done',
            },
            { label: '感受野跨度', value: spanWidth, suffix: ' 格', decimals: 0, tone: rfTone },
            {
              label: 'Padding 位置数',
              value: padHitCount,
              suffix: ' 个',
              decimals: 0,
              tone: padHitCount > 0 ? 'highlight' : 'neutral',
            },
          ]}
        />
      </StageBlock>
    </LabExplainer>
  );
}
