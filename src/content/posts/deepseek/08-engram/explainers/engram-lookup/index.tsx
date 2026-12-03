import { RichText } from 'astro-wisp/explainers';
import { useMemo, useState } from 'react';
import {
  LabExplainer,
  Segmented,
  Slider,
  SlotStrip,
  StageBlock,
  StatStrip,
  TimelineGantt,
  type AnyTone,
  type GanttLane,
  type SlotItem,
} from '@/explainers/kit';
import {
  HEADS,
  LOOKUP_SCENARIOS,
  MULTS,
  buildEngramLookupSteps,
  computeLookupAt,
  type ScenarioId,
} from './steps';

export { buildEngramLookupSteps };

export interface EngramLookupExplainerProps {
  title?: string;
}

const SCENARIO_OPTIONS = [
  { id: 'contextA' as const, label: '语境 A：中国的首' },
  { id: 'contextB' as const, label: '语境 B：新任的首' },
] as const;

export default function EngramLookupExplainer({ title }: EngramLookupExplainerProps) {
  const [pos, setPos] = useState<number>(4);
  const [scenarioId, setScenarioId] = useState<ScenarioId>('contextA');

  const scenario = LOOKUP_SCENARIOS[scenarioId];
  const res = useMemo(() => computeLookupAt(scenarioId, pos), [scenarioId, pos]);

  const formulaTex = `$t=${pos}:\\; g_2=${res.g2},\\; g_3=${res.g3} \\;\\to\\; [${res.slots.join(',\\;')}]$`;
  const captionText =
    res.head3Collides && pos === 4
      ? `位置 $t=${pos}$（“${res.tokenText}”，$c_${pos}=${res.cid}$）在头 3 均落入槽 $24$ 触发同槽碰撞，但头 2 分别落入槽 $16$ 与槽 $18$ 完成隔离；右图门控标量为教学示意值。`
      : `位置 $t=${pos}$（“${res.tokenText}”，$c_${pos}=${res.cid}$），2-gram 混合值 $g_2=${res.g2}$、3-gram 混合值 $g_3=${res.g3}$，4 个素数头分别落入槽 $[${res.slots.join(',\\;')}]$。`;

  const tokenItems: SlotItem[] = scenario.tokens.map((tok) => {
    const dist = pos - tok.pos;
    const isCurrent = dist === 0;
    const in2g = dist === 0 || dist === 1;
    const in3g = dist === 2;
    const tone: AnyTone = isCurrent ? 'active' : in2g ? 'active' : in3g ? 'highlight' : 'neutral';
    const sublabel = isCurrent
      ? `当前 · ×${MULTS[0]}`
      : dist === 1
        ? `2g · ×${MULTS[1]}`
        : dist === 2
          ? `3g · ×${MULTS[2]}`
          : undefined;
    return {
      id: `tok-${tok.pos}`,
      label: `${tok.pos} · ${tok.text}`,
      value: tok.cid,
      sublabel,
      tone,
      active: isCurrent,
      dimmed: dist < 0 || dist > 2,
      dashed: in3g,
    };
  });

  const head2Spec = HEADS[2];
  const head2Slot = res.slots[2];
  const otherHead2Slot = res.otherSlots[2];
  const head2Items: SlotItem[] = Array.from({ length: head2Spec.prime }, (_, idx) => {
    const row = head2Spec.offset + idx;
    const isHit = row === head2Slot;
    const isOther = pos === 4 && row === otherHead2Slot;
    const tone: AnyTone = isHit
      ? scenarioId === 'contextA'
        ? 'active'
        : 'highlight'
      : isOther
        ? scenarioId === 'contextA'
          ? 'highlight'
          : 'active'
        : 'neutral';
    return {
      id: `h2-${row}`,
      label: String(row),
      sublabel: isHit ? '当前命中' : isOther ? '对照语境' : undefined,
      tone,
      active: isHit,
      dimmed: !isHit && !isOther,
      dashed: isOther,
    };
  });

  const head3Spec = HEADS[3];
  const head3Slot = res.slots[3];
  const head3Items: SlotItem[] = Array.from({ length: head3Spec.prime }, (_, idx) => {
    const row = head3Spec.offset + idx;
    const isHit = row === head3Slot;
    const isColliding = isHit && res.head3Collides;
    const tone: AnyTone = isColliding
      ? 'highlight'
      : isHit
        ? scenarioId === 'contextA'
          ? 'active'
          : 'highlight'
        : 'neutral';
    return {
      id: `h3-${row}`,
      label: String(row),
      sublabel: isColliding ? '同槽碰撞' : isHit ? '当前命中' : undefined,
      tone,
      active: isHit,
      dimmed: !isHit,
      dashed: isColliding,
    };
  });

  const gateLanes: GanttLane[] = [
    {
      id: 'gate-a',
      title: '语境 A',
      subtitle: `中国的首 · α = ${res.demoGateA.toFixed(2)}`,
      blocks: [
        {
          id: 'bar-a',
          start: 0,
          dur: res.demoGateA,
          label: res.demoGateA >= 0.15 ? `α = ${res.demoGateA.toFixed(2)}` : '',
          tone: res.demoGateA >= 0.5 ? 'done' : 'active',
          active: scenarioId === 'contextA',
          dimmed: scenarioId !== 'contextA',
        },
      ],
    },
    {
      id: 'gate-b',
      title: '语境 B',
      subtitle: `新任的首 · α = ${res.demoGateB.toFixed(2)}`,
      blocks: [
        {
          id: 'bar-b',
          start: 0,
          dur: res.demoGateB,
          label: res.demoGateB >= 0.15 ? `α = ${res.demoGateB.toFixed(2)}` : '',
          tone: 'highlight',
          kind: res.demoGateB < 0.1 && pos === 4 ? 'bubble' : 'op',
          active: scenarioId === 'contextB',
          dimmed: scenarioId !== 'contextB',
        },
      ],
    },
  ];

  return (
    <LabExplainer
      title={title}
      label="后缀滑窗、滚动异或与多头寻址微实验"
      stageMinHeight={320}
      formula={formulaTex}
      caption={captionText}
      onReset={() => {
        setPos(4);
        setScenarioId('contextA');
      }}
      controls={
        <>
          <Slider
            label="位置 t"
            min={0}
            max={4}
            step={1}
            value={pos}
            valueText={`t=${pos} (${res.tokenText})`}
            onChange={setPos}
          />
          <Segmented
            ariaLabel="切换对照语境"
            options={SCENARIO_OPTIONS}
            value={scenarioId}
            onChange={(next) => setScenarioId(next)}
          />
        </>
      }
    >
      <StageBlock
        title={`${scenario.label}（后缀滑窗锁定位置 $t=${pos}$）`}
        badge={`2g: (${res.cPrev1}, ${res.cid}) · 3g: (${res.cPrev2}, ${res.cPrev1}, ${res.cid})`}
        tone={scenarioId === 'contextA' ? 'active' : 'highlight'}
      >
        <SlotStrip items={tokenItems} focusLayoutId="eng-tok-focus" columns={5} compact />
        <div className="wisp-formula-line" style={{ textAlign: 'start' }}>
          <RichText
            text={`滚动混合：$g_2 = (${res.cid}\\times 3) \\oplus (${res.cPrev1}\\times 7) = ${res.g2}$，复用算出 $g_3 = ${res.g2} \\oplus (${res.cPrev2}\\times 9) = ${res.g3}$`}
          />
        </div>
      </StageBlock>

      <StageBlock
        title="4 路素数取模寻址与 3-gram 物理槽区（对应大表第 12..35 行）"
        badge={res.head3Collides ? '头 3 槽 24 发生同槽碰撞' : '各头无交叉碰撞'}
        tone={res.head3Collides ? 'highlight' : 'done'}
      >
        <div className="wisp-grid-4">
          {res.heads.map((h) => {
            const headTone: AnyTone = h.collidesWithOther
              ? 'highlight'
              : h.order === 2
                ? 'active'
                : scenarioId === 'contextA'
                  ? 'active'
                  : 'highlight';
            return (
              <div
                key={`head-${h.headId}`}
                className="wisp-slot"
                data-tone={headTone}
                data-active="true"
                data-dashed={h.collidesWithOther ? 'true' : undefined}
              >
                <div className="wisp-slot__label">
                  {`头 ${h.headId} (${h.order}g · p=${h.prime})`}
                </div>
                <div className="wisp-slot__val">
                  <RichText text={`槽 ${h.slot}`} />
                </div>
                <div className="wisp-slot__sub">
                  <RichText text={`$(${h.hashVal} \\bmod ${h.prime}) + ${h.offset}$`} />
                </div>
              </div>
            );
          })}
        </div>

        <SlotStrip
          title={'头 2 物理槽区（行 12..22 · 语境 A 与 B 错开）'}
          items={head2Items}
          focusLayoutId="eng-head2-focus"
          compact
        />
        <SlotStrip
          title={'头 3 物理槽区（行 23..35 · 位置 t=4 在槽 24 碰撞）'}
          items={head3Items}
          focusLayoutId="eng-head3-focus"
          compact
        />
      </StageBlock>

      <StageBlock
        title="门控开关量示意对照（非实测，演示语境放行与滤噪差异）"
        badge={pos === 4 ? 'A 放行 0.95 / B 抑制 0.05' : '非命名实体低响应'}
        tone={pos === 4 && scenarioId === 'contextA' ? 'done' : 'neutral'}
      >
        <TimelineGantt lanes={gateLanes} totalTime={1} unit="" ticks={[0, 0.25, 0.5, 0.75, 1]} />
        <StatStrip
          items={[
            { label: '2-gram 混合值 $g_2$', value: res.g2, tone: 'active' },
            { label: '3-gram 混合值 $g_3$', value: res.g3, tone: 'highlight' },
            {
              label: '头 2 / 头 3 槽位',
              value: `${res.slots[2]} / ${res.slots[3]}`,
              tone: 'neutral',
            },
            {
              label: '当前语境门控示意',
              value: scenarioId === 'contextA' ? res.demoGateA : res.demoGateB,
              decimals: 2,
              tone: scenarioId === 'contextA' && pos === 4 ? 'done' : 'highlight',
            },
          ]}
        />
      </StageBlock>
    </LabExplainer>
  );
}
