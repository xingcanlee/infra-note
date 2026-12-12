import { useMemo, useState } from 'react';
import './contiguous-waste.css';
import { KvStepper, useKvPlayback } from '../../interactive/KvPlayback';
import { type Step } from '@/interactive/kit';
import {
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  Slider,
  SvgLegend,
  SvgStage,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type WasteStage = 'prefill' | 'decode' | 'eos';
export type WasteKind = 'reserved' | 'internal' | 'external';

export interface ContiguousWasteStepState {
  stage: WasteStage;
  reqALen: number;
  reqBLen: number;
  writes: number[];
  probe?: number;
}

const TOTAL_HBM_SLOTS = 28;
const decodeRounds = (target: number) => Math.max(target - 2, 2);
const B_START = 18;
const C_LENGTH = 6;

export function buildContiguousWasteSteps(target = 5): Step<ContiguousWasteStepState>[] {
  const steps: Step<ContiguousWasteStepState>[] = [
    {
      label: 'A 写入 2 格，B 写入 3 格',
      state: { stage: 'prefill', reqALen: 2, reqBLen: 3, writes: [0, 1, 18, 19, 20] },
      caption: '读完提示词后，A 和 B 只写入了 5 个位置。按最大长度分配后，两条请求共占用 22 格。',
    },
  ];
  for (let round = 1; round <= decodeRounds(target); round++) {
    const reqALen = Math.min(2 + round, target);
    const reqBLen = Math.min(3 + round, 5);
    const writes = [];
    if (round <= target - 2) writes.push(reqALen - 1);
    if (round <= 2) writes.push(B_START + reqBLen - 1);
    steps.push({
      label: '第 ' + round + ' 轮写入槽号 ' + writes.join('、'),
      state: { stage: 'decode', reqALen, reqBLen, writes },
      caption:
        'A 已写入 ' +
        reqALen +
        ' 格，B 已写入 ' +
        reqBLen +
        ' 格。两段预留区还剩 ' +
        (22 - reqALen - reqBLen) +
        ' 格，其他请求暂时无法使用。',
    });
  }
  const end = { stage: 'eos' as const, reqALen: target, reqBLen: 5, writes: [] };
  steps.push(
    {
      label: 'A、B 结束，预留区尚未归还',
      state: end,
      caption: '两个请求不再写入 KV。预留区中未使用的 ' + (17 - target) + ' 格是内部碎片。',
    },
    {
      label: '检查中间的 4 格',
      state: { ...end, probe: 14 },
      caption: '从槽号 14 开始连续放 6 格，会占用请求 B 的槽位 18 和 19。',
    },
    {
      label: '检查末尾的 2 格',
      state: { ...end, probe: 22 },
      caption: '末尾只有 2 格空闲。两段空闲区共 6 格，最大连续空间只有 4 格，请求 C 需要等待。',
    },
  );
  return steps;
}

interface LinearSlotSpec {
  id: number;
  kind: 'used' | WasteKind;
  owner: 'A' | 'B' | 'gap' | 'tail';
  shortLabel: string;
}

export function buildLinearSlots({
  stage,
  reqALen: aUsed,
  reqBLen: bUsed,
}: ContiguousWasteStepState): LinearSlotSpec[] {
  const slots: LinearSlotSpec[] = [];

  for (let i = 0; i < TOTAL_HBM_SLOTS; i++) {
    if (i < 14) {
      if (i < aUsed) {
        slots.push({ id: i, kind: 'used', owner: 'A', shortLabel: `${i}` });
      } else if (stage === 'eos') {
        slots.push({ id: i, kind: 'internal', owner: 'A', shortLabel: '内' });
      } else {
        slots.push({ id: i, kind: 'reserved', owner: 'A', shortLabel: '预' });
      }
    } else if (i < 18) {
      slots.push({ id: i, kind: 'external', owner: 'gap', shortLabel: '空' });
    } else if (i < 26) {
      const bLocal = i - 18;
      if (bLocal < bUsed) {
        slots.push({ id: i, kind: 'used', owner: 'B', shortLabel: `${bLocal}` });
      } else if (stage === 'eos') {
        slots.push({ id: i, kind: 'internal', owner: 'B', shortLabel: '内' });
      } else {
        slots.push({ id: i, kind: 'reserved', owner: 'B', shortLabel: '预' });
      }
    } else {
      slots.push({ id: i, kind: 'external', owner: 'tail', shortLabel: '空' });
    }
  }
  return slots;
}

function slotTone(kind: LinearSlotSpec['kind']): AnyTone {
  switch (kind) {
    case 'used':
      return 'active';
    case 'reserved':
      return 'highlight';
    case 'internal':
    case 'external':
      return 'error';
    default:
      return 'neutral';
  }
}

function StageContent({
  state,
  slots,
  focusKind,
  selectedSlot,
  onSelectKind,
  onSelectSlot,
}: {
  state: ContiguousWasteStepState;
  slots: LinearSlotSpec[];
  focusKind: WasteKind | null;
  selectedSlot: number | null;
  onSelectKind: (kind: WasteKind) => void;
  onSelectSlot: (slotId: number) => void;
}) {
  const { hatch } = useSvgDefs();
  const { stage, writes, probe, reqALen, reqBLen } = state;

  const usedCount = slots.filter((s) => s.kind === 'used').length;
  const reservedCount = slots.filter((s) => s.kind === 'reserved').length;
  const internalCount = slots.filter((s) => s.kind === 'internal').length;
  const externalCount = slots.filter((s) => s.kind === 'external').length;
  const allocatedCount = usedCount + reservedCount + internalCount;
  const utilRatio = usedCount / TOTAL_HBM_SLOTS;
  const allocatedRatio = allocatedCount / TOTAL_HBM_SLOTS;

  const slotX = (idx: number) => 16 + idx * 24;

  const cards: Array<{
    kind: WasteKind;
    title: string;
    count: number;
    tone: AnyTone;
    desc: string;
  }> = [
    {
      kind: 'reserved',
      title: '1. 尚未使用的预留区',
      count: reservedCount,
      tone: 'highlight',
      desc: '仅供 A 和 B 后续写入',
    },
    {
      kind: 'internal',
      title: '2. 内部碎片',
      count: internalCount,
      tone: 'error',
      desc: '结束时用不完的预留空间',
    },
    {
      kind: 'external',
      title: '3. 分散的空闲槽位',
      count: externalCount,
      tone: 'error',
      desc: '中间空 4 格，末尾另有 2 格',
    },
  ];

  const spans = [
    {
      x: slotX(0),
      w: 13 * 24 + 21.5,
      label: '请求 A（分配 14 格）',
      tone: 'active' as AnyTone,
    },
    { x: slotX(14), w: 3 * 24 + 21.5, label: '空 4 槽', tone: 'error' as AnyTone },
    {
      x: slotX(18),
      w: 7 * 24 + 21.5,
      label: '请求 B（分配 8 格）',
      tone: 'active' as AnyTone,
    },
    { x: slotX(26), w: 1 * 24 + 21.5, label: '空 2', tone: 'error' as AnyTone },
  ];

  return (
    <SvgStage
      width={700}
      height={310}
      ariaLabel="28 个连续槽位中请求 A 和 B 的写入位置与请求 C 的空间需求"
    >
      <SvgLegend
        x={16}
        y={8}
        itemGap={165}
        items={[
          { label: '有效 KV 槽位', tone: 'active' },
          { label: '尚未使用的预留区', tone: 'highlight', hatched: true },
          { label: '内部碎片与空闲区', tone: 'error', hatched: true },
        ]}
      />
      <text x={684} y={20} textAnchor="end" className="wisp-svg-mono" fill="var(--wisp-muted)">
        连续显存（共 28 格）
      </text>

      {/* Span Brackets above slots */}
      {spans.map((sp) => (
        <g key={sp.label}>
          <path
            d={`M ${sp.x} 48 L ${sp.x} 43 L ${sp.x + sp.w} 43 L ${sp.x + sp.w} 48`}
            fill="none"
            stroke={toneStrokeVar(sp.tone)}
            strokeWidth={1.1}
          />
          <text
            x={sp.x + sp.w / 2}
            y={38}
            textAnchor="middle"
            className="wisp-svg-mono"
            fill={toneStrokeVar(sp.tone)}
          >
            {sp.label}
          </text>
        </g>
      ))}

      {/* 28 Linear Contiguous HBM Slots */}
      {slots.map((slot) => {
        const sx = slotX(slot.id);
        const tone = slotTone(slot.kind);
        const isHatched = slot.kind === 'reserved' || slot.kind === 'internal';
        const writing = writes.includes(slot.id);
        const isSel = selectedSlot === slot.id;
        const isDim = focusKind !== null && slot.kind !== focusKind;

        return (
          <InteractiveCell
            key={slot.id}
            label={`${slot.shortLabel} ${slot.id}，物理连续槽 ${slot.id}（${slot.owner}）`}
            active={isSel}
            onActivate={() => onSelectSlot(slot.id)}
          >
            <g className="wisp-svg-fade" opacity={isDim ? 0.25 : 1}>
              <rect
                x={sx}
                y={54}
                width={21.5}
                height={42}
                rx={3}
                fill={isHatched ? hatch(tone) : toneFillVar(tone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
                strokeWidth={isSel || writing ? 2.1 : 1.1}
                strokeDasharray={slot.kind === 'external' ? '3 3' : undefined}
              />
              {writing && (
                <rect
                  className="kv-slot-write"
                  x={sx}
                  y={54}
                  width={21.5}
                  height={42}
                  rx={3}
                  fill={toneStrokeVar('active')}
                  pointerEvents="none"
                />
              )}
              <text
                x={sx + 10.75}
                y={72}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill={toneStrokeVar(tone)}
              >
                {slot.shortLabel}
              </text>{' '}
              <text
                x={sx + 10.75}
                y={88}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill="var(--wisp-muted)"
              >
                {slot.id}
              </text>
            </g>
          </InteractiveCell>
        );
      })}

      {stage !== 'eos' ? (
        <>
          {([0, B_START] as const).map((start, i) => {
            const used = i ? reqBLen : reqALen;
            const x = slotX(start);
            const width = (i ? 8 : 14) * 24 - 2.5;
            return (
              <g key={start}>
                <rect
                  x={x}
                  y={110}
                  width={width}
                  height={7}
                  rx={3}
                  fill={toneFillVar('highlight')}
                />
                <rect
                  className="kv-written-length"
                  x={x}
                  y={110}
                  width={used * 24 - 2.5}
                  height={7}
                  rx={3}
                  fill={toneStrokeVar('active')}
                />
                <text x={x} y={141} className="wisp-svg-mono" fill={toneStrokeVar('active')}>
                  {i ? 'B' : 'A'} 已写 {used} 格，剩余 {(i ? 8 : 14) - used} 格
                </text>
              </g>
            );
          })}
        </>
      ) : (
        <>
          <text x={16} y={126} className="wisp-svg-title">
            请求 C 需要 6 个连续槽位
          </text>
          <text x={16} y={149} className="wisp-svg-note">
            {probe === undefined
              ? '对照两段空闲区和 C 的长度'
              : probe === 14
                ? '中间只有 4 格，右侧 2 格与 B 冲突'
                : '末尾只有 2 格，左侧 4 格与 B 冲突'}
          </text>
          <g
            className="kv-slot-probe"
            style={{ transform: 'translateX(' + slotX(probe ?? 10) + 'px)' }}
          >
            {Array.from({ length: C_LENGTH }, (_, i) => {
              const conflict = probe !== undefined && slots[probe + i].kind !== 'external';
              const tone = conflict ? 'error' : 'active';
              return (
                <g key={i}>
                  <rect
                    x={i * 24}
                    y={116}
                    width={21.5}
                    height={32}
                    rx={3}
                    fill={conflict ? hatch(tone) : toneFillVar(tone)}
                    stroke={toneStrokeVar(tone)}
                  />
                  <text
                    x={i * 24 + 10.75}
                    y={136}
                    textAnchor="middle"
                    className="wisp-svg-mono"
                    fill={toneStrokeVar(tone)}
                  >
                    C{i}
                  </text>
                </g>
              );
            })}
          </g>
        </>
      )}

      {/* 3 Diagnosis Category Cards */}
      {cards.map((card, idx) => {
        const cx = 16 + idx * 228;
        const isActiveCard = focusKind === card.kind;
        return (
          <InteractiveCell
            key={card.kind}
            label={`${card.title} ${card.count} 槽 ${card.desc}`}
            active={isActiveCard}
            onActivate={() => onSelectKind(card.kind)}
          >
            <g className="wisp-svg-fade">
              <rect
                x={cx}
                y={180}
                width={212}
                height={70}
                rx={4}
                fill={isActiveCard ? toneFillVar(card.tone) : 'var(--wisp-surface)'}
                stroke={isActiveCard ? toneStrokeVar(card.tone) : 'var(--wisp-border)'}
                strokeWidth={isActiveCard ? 2 : 1.1}
              />
              <text x={cx + 12} y={202} className="wisp-svg-mono" fill={toneStrokeVar(card.tone)}>
                {card.title}
              </text>
              <text
                x={cx + 200}
                y={202}
                textAnchor="end"
                className="wisp-svg-mono"
                fill="var(--wisp-fg)"
              >
                {card.count} 槽
              </text>
              <text x={cx + 12} y={230} className="wisp-svg-mono" fill="var(--wisp-muted)">
                {card.desc}
              </text>
            </g>
          </InteractiveCell>
        );
      })}

      {/* Bottom Utilization vs Waste Bars */}
      <VisualBar
        x={16}
        y={272}
        labelWidth={92}
        maxWidth={146}
        ratio={utilRatio}
        label="有效 KV 占比"
        valueText={`${usedCount}/28 (${Math.round(utilRatio * 100)}%)`}
        tone="active"
      />
      <VisualBar
        x={364}
        y={272}
        labelWidth={92}
        maxWidth={146}
        ratio={allocatedRatio}
        label="已分配占比"
        valueText={`${allocatedCount}/28 (${Math.round(allocatedRatio * 100)}%)`}
        tone="highlight"
        hatched
      />
    </SvgStage>
  );
}

export function ContiguousWasteInteractive({
  title = '图 1：连续分配与槽位写入',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'highlight', 'error']);

  const [reqALen, setReqALen] = useState(5);
  const [focusKind, setFocusKind] = useState<WasteKind | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const steps = useMemo(() => buildContiguousWasteSteps(reqALen), [reqALen]);
  const firstEnd = decodeRounds(reqALen) + 1;
  const player = useKvPlayback(steps.length, 0, 1100, () => {
    setFocusKind(null);
    setSelectedSlot(null);
  });
  const { state, label, caption: stepCaption } = steps[player.frame];
  const { stage, probe } = state;
  const slots = useMemo(() => buildLinearSlots(state), [state]);
  const caption = useMemo(() => {
    if (selectedSlot !== null) {
      const current = slots[selectedSlot];
      if (current.kind === 'used')
        return `槽号 ${current.id} 存放请求 ${current.owner} 在位置 ${current.shortLabel} 的 KV。`;
      if (current.kind === 'reserved' || current.kind === 'internal')
        return `槽号 ${current.id} 属于请求 ${current.owner} 的预留区，尚未写入 KV。`;
      if (selectedSlot >= 14 && selectedSlot <= 17) {
        return '这里只剩 4 个连续槽位，请求 C 需要 6 个。';
      }
      if (selectedSlot >= 26) {
        return '请求 B 隔开了两段空闲区。末尾的 2 个槽位只能单独分配。';
      }
    }
    if (focusKind === 'reserved') {
      return 'A 和 B 后续生成时可能用到这些槽位，其他请求暂时无法使用。';
    }
    if (focusKind === 'internal') {
      return 'A 和 B 已经结束，预留的空间却没用完。整段归还前，剩下的空格都算内部碎片。';
    }
    if (focusKind === 'external') {
      return '中间空了 4 格，末尾还有 2 格。B 把两段隔开了，C 要连续 6 格，还是放不下。这就是外部碎片。';
    }
    return stepCaption;
  }, [focusKind, selectedSlot, stepCaption, slots]);

  const handleSelectKind = (kind: WasteKind) => {
    player.pause();
    setSelectedSlot(null);
    if (focusKind === kind) {
      setFocusKind(null);
      return;
    }
    setFocusKind(kind);
    if (kind === 'reserved' && stage === 'eos') player.pause(firstEnd - 1);
    if (kind === 'internal') player.pause(firstEnd);
    if (kind === 'external') player.pause(player.last);
  };

  return (
    <InteractiveFigure
      title={title}
      label="连续分配、逐轮写入与空闲区检查"
      figureRef={player.figureRef}
      demo={player.demo}
      onReset={() => {
        setReqALen(5);
        player.reset();
      }}
      headerExtra={
        <Slider
          label="A 最终长度"
          min={2}
          max={12}
          value={reqALen}
          valueText={`${reqALen}/14 槽`}
          onChange={(val) => {
            setReqALen(val);
            const end = decodeRounds(val);
            player.preview(Math.min(end, Math.max(1, state.reqALen - 1)), end);
          }}
        />
      }
      controls={
        <>
          <div className="wisp-tl-bar">
            <div className="wisp-tl-bar__left">
              <Segmented
                ariaLabel="切换连续分配阶段"
                value={stage}
                onChange={(next) => {
                  if (next === 'prefill') player.seek(0);
                  else if (next === 'decode') player.preview(1, firstEnd - 1);
                  else player.preview(firstEnd, player.last);
                }}
                options={[
                  { id: 'prefill', label: '读完提示词' },
                  { id: 'decode', label: '继续生成' },
                  { id: 'eos', label: '生成结束' },
                ]}
              />
            </div>
          </div>
          <KvStepper player={player}>{label}</KvStepper>
        </>
      }
      caption={caption}
    >
      <div className="kv-compact">
        <div className="kv-compact__heading">
          <b>请求 A · 前 14 格</b>
          <span>已用 {state.reqALen} 格</span>
        </div>
        {[0, 14].map((start) => (
          <div key={start}>
            {start === 14 && (
              <div className="kv-compact__heading">
                <b>请求 B · 已写 {state.reqBLen} / 8 格</b>
                <span>B 前空 4 格，末尾空 2 格</span>
              </div>
            )}
            <div className="kv-compact__grid" data-cols="14">
              {slots.slice(start, start + 14).map((slot) => {
                const free = slot.kind === 'external';
                return (
                  <span
                    key={slot.id}
                    className="kv-compact__cell"
                    data-current={state.writes.includes(slot.id) || undefined}
                    data-selected={
                      (focusKind === 'external' ? free : focusKind === slot.kind) || undefined
                    }
                    data-kind={
                      free
                        ? 'empty'
                        : slot.kind === 'used'
                          ? 'active'
                          : slot.kind === 'internal'
                            ? 'error'
                            : undefined
                    }
                  >
                    {state.writes.includes(slot.id) && (
                      <span className="kv-slot-write" aria-hidden="true" />
                    )}
                    {slot.kind === 'used' ? slot.owner : null}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
        {stage === 'eos' && (
          <div className="kv-compact__grid" data-cols="14">
            {Array.from({ length: C_LENGTH }, (_, i) => (
              <span
                className="kv-compact__cell"
                key={i}
                style={{ gridColumn: (probe ?? 14) - 14 + i + 1 }}
                data-kind={
                  probe === undefined || slots[probe + i].kind === 'external' ? 'active' : 'error'
                }
              >
                C
              </span>
            ))}
          </div>
        )}
        <button
          type="button"
          className="kv-compact__cell"
          aria-pressed={focusKind === 'internal' || focusKind === 'reserved'}
          onClick={() => handleSelectKind(stage === 'eos' ? 'internal' : 'reserved')}
        >
          {stage === 'eos' ? '查看内部碎片' : '查看剩余预留区'}
        </button>
        <button
          type="button"
          className="kv-compact__cell"
          aria-pressed={focusKind === 'external'}
          onClick={() => handleSelectKind('external')}
        >
          查看两段空闲区
        </button>
      </div>
      <StageContent
        state={state}
        slots={slots}
        focusKind={focusKind}
        selectedSlot={selectedSlot}
        onSelectKind={handleSelectKind}
        onSelectSlot={(id) => {
          player.pause();
          setSelectedSlot((prev) => (prev === id ? null : id));
        }}
      />
    </InteractiveFigure>
  );
}

export default ContiguousWasteInteractive;
