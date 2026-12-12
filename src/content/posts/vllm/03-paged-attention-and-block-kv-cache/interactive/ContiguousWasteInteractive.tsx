import { useMemo, useRef, useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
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
  usePlaybackSequence,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type WasteStage = 'prefill' | 'decode' | 'eos';
export type WasteKind = 'reserved' | 'internal' | 'external';

export interface ContiguousWasteStepState {
  stage: WasteStage;
  reqALen: number;
}

export function buildContiguousWasteSteps(): Step<ContiguousWasteStepState>[] {
  assertMaxHues(['active', 'highlight', 'error']);
  return [
    {
      label: 'Prefill 入队',
      state: { stage: 'prefill', reqALen: 5 },
      caption:
        'Prefill 刚完成时，Req A 仅占 2 槽、Req B 仅占 3 槽，但整段 14+8 槽已被按最大长度提前锁死。',
    },
    {
      label: 'Decode 推进',
      state: { stage: 'decode', reqALen: 5 },
      caption:
        '自回归生成一步步推进时，后续未用槽位虽暂时闲置却必须持续保留，吞吐受制于预留槽位浪费。',
    },
    {
      label: 'EOS 与新请求受阻',
      state: { stage: 'eos', reqALen: 5 },
      caption:
        '两条请求提前结束产生大片内部碎片，夹在中间的 4 槽外部空洞也无法拼接，Req C 因找不到连续 8 槽而被阻塞。',
    },
  ];
}

const TOTAL_HBM_SLOTS = 28;
const STAGE_ORDER: readonly WasteStage[] = ['prefill', 'decode', 'eos'];

interface LinearSlotSpec {
  id: number;
  kind: 'used' | WasteKind | 'free';
  owner: 'A' | 'B' | 'gap' | 'tail';
  shortLabel: string;
}

function buildLinearSlots(stage: WasteStage, reqALen: number): LinearSlotSpec[] {
  const aUsed = stage === 'prefill' ? 2 : reqALen;
  const bUsed = stage === 'prefill' ? 3 : 5;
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
      slots.push({ id: i, kind: 'free', owner: 'tail', shortLabel: '闲' });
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
  stage,
  reqALen,
  focusKind,
  selectedSlot,
  onSelectKind,
  onSelectSlot,
}: {
  stage: WasteStage;
  reqALen: number;
  focusKind: WasteKind | null;
  selectedSlot: number | null;
  onSelectKind: (kind: WasteKind) => void;
  onSelectSlot: (slotId: number) => void;
}) {
  const { hatch } = useSvgDefs();
  const slots = buildLinearSlots(stage, reqALen);

  const usedCount = slots.filter((s) => s.kind === 'used').length;
  const reservedCount = slots.filter((s) => s.kind === 'reserved').length;
  const internalCount = slots.filter((s) => s.kind === 'internal').length;
  const externalCount = slots.filter((s) => s.kind === 'external').length;
  const wasteCount = reservedCount + internalCount + externalCount;
  const utilRatio = usedCount / TOTAL_HBM_SLOTS;
  const wasteRatio = wasteCount / TOTAL_HBM_SLOTS;

  const slotX = (idx: number) => 16 + idx * 24;
  const showBlockedReqC = stage === 'eos' || focusKind === 'external';

  const cards: Array<{
    kind: WasteKind;
    title: string;
    count: number;
    tone: AnyTone;
    desc: string;
  }> = [
    {
      kind: 'reserved',
      title: '1. 预留槽位浪费',
      count: reservedCount,
      tone: 'highlight',
      desc: '未生成 token 前全程占位',
    },
    {
      kind: 'internal',
      title: '2. 内部碎片',
      count: internalCount,
      tone: 'error',
      desc: 'EOS 提前退出后的尾部冗余',
    },
    {
      kind: 'external',
      title: '3. 外部碎片（请求间空洞）',
      count: externalCount,
      tone: 'error',
      desc: '夹缝离散零碎，无法拼回大块',
    },
  ];

  const spans = [
    { x: slotX(0), w: 13 * 24 + 21.5, label: 'Req A（max_len = 14）', tone: 'active' as AnyTone },
    { x: slotX(14), w: 3 * 24 + 21.5, label: '外碎片 4 槽', tone: 'error' as AnyTone },
    { x: slotX(18), w: 7 * 24 + 21.5, label: 'Req B（max_len = 8）', tone: 'active' as AnyTone },
    { x: slotX(26), w: 1 * 24 + 21.5, label: '余2', tone: 'neutral' as AnyTone },
  ];

  return (
    <SvgStage
      width={700}
      height={310}
      ariaLabel="连续预分配策略下的三类显存浪费（预留槽位、内部碎片与外部碎片）线性布局交互画布"
    >
      <SvgLegend
        x={16}
        y={8}
        itemGap={165}
        items={[
          { label: '有效 KV 槽位', tone: 'active' },
          { label: '预留槽位浪费', tone: 'highlight', hatched: true },
          { label: '内部/外部碎片', tone: 'error', hatched: true },
        ]}
      />
      <text x={684} y={20} textAnchor="end" className="wisp-svg-mono" fill="var(--wisp-muted)">
        连续 HBM 线性缓冲（共 28 槽）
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
        const isHatched = slot.kind !== 'used' && slot.kind !== 'free';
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
                strokeWidth={isSel ? 2.1 : 1.1}
                strokeDasharray={slot.kind === 'free' ? '3 3' : undefined}
              />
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

      {/* FlowPath highlighting why 4-slot gap blocks Req C */}
      <FlowPath
        d="M 398 98 C 398 110, 560 108, 560 120"
        tone={showBlockedReqC ? 'error' : 'neutral'}
        flow={showBlockedReqC}
        dashed={!showBlockedReqC}
        strokeWidth={showBlockedReqC ? 2.0 : 1.2}
      />

      {/* Incoming Req C Admission Banner */}
      <g className="wisp-svg-fade" opacity={showBlockedReqC ? 1 : 0.72}>
        <rect
          x={16}
          y={122}
          width={668}
          height={44}
          rx={4}
          fill={showBlockedReqC ? toneFillVar('error') : 'var(--wisp-surface)'}
          stroke={showBlockedReqC ? toneStrokeVar('error') : 'var(--wisp-border)'}
          strokeWidth={showBlockedReqC ? 1.6 : 1.1}
          strokeDasharray="4 3"
        />
        <text
          x={32}
          y={148}
          className="wisp-svg-mono"
          fill={showBlockedReqC ? toneStrokeVar('error') : 'var(--wisp-fg)'}
        >
          {showBlockedReqC
            ? '新请求 Req C 抵达（需连续 8 槽）：空洞仅 4 槽 + 末尾 2 槽无法拼并 → 准入失败'
            : '持续状态巡检：中间空洞（4 槽）与末尾余量（2 槽）物理隔离，无法拼合成连续大块'}
        </text>
      </g>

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
        ratio={wasteRatio}
        label="浪费碎片占比"
        valueText={`${wasteCount}/28 (${Math.round(wasteRatio * 100)}%)`}
        tone={wasteCount > usedCount ? 'error' : 'highlight'}
        hatched
      />
    </SvgStage>
  );
}

export function ContiguousWasteInteractive({
  title = '图 1：连续预分配下的三类显存浪费交互推演',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'highlight', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const [reqALen, setReqALen] = useState<number>(5);
  const [manualStage, setManualStage] = useState<WasteStage | null>(null);
  const [focusKind, setFocusKind] = useState<WasteKind | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);

  const isPinned = manualStage !== null || focusKind !== null;

  const seq = usePlaybackSequence({
    beats: STAGE_ORDER.length,
    beatMs: 2200,
    holdMs: 2400,
    resetKey: reqALen,
    paused: isPinned,
    observeRef: figureRef,
  });
  const { playing } = seq;

  const stage: WasteStage = manualStage ?? STAGE_ORDER[seq.beat] ?? 'prefill';

  const caption = useMemo(() => {
    if (selectedSlot !== null) {
      if (selectedSlot >= 14 && selectedSlot <= 17) {
        return '中间 4 槽空闲但太碎，无法拼给 Req C。';
      }
      if (selectedSlot >= 26) {
        return '尾部空闲槽相互隔离，同样无法利用。';
      }
    }
    if (focusKind === 'reserved') {
      return '预留槽位浪费：未来未产出的 token 位置提前锁死显存。';
    }
    if (focusKind === 'internal') {
      return '内部碎片：提前终止后多出的尾部空间无法释放。';
    }
    if (focusKind === 'external') {
      return '外部碎片：请求间零散空洞放不下新的连续请求。';
    }
    if (stage === 'prefill') {
      return '按最大长度静态锁死缓冲，大量预留位置处于闲置。';
    }
    if (stage === 'decode') {
      return '随生成推进，未被填满的预留槽仍挤占并发配额。';
    }
    return '请求提前结束后形成大块尾部冗余，中间夹缝也无法被复用。';
  }, [focusKind, selectedSlot, stage]);

  const handleSelectKind = (kind: WasteKind) => {
    setSelectedSlot(null);
    if (focusKind === kind) {
      setFocusKind(null);
      return;
    }
    setFocusKind(kind);
    if (kind === 'reserved' && stage === 'eos') {
      setManualStage('decode');
    } else if (kind === 'internal' && stage !== 'eos') {
      setManualStage('eos');
    } else if (kind === 'external' && stage === 'prefill') {
      setManualStage('eos');
    }
  };

  return (
    <InteractiveFigure
      title={title}
      label="连续预分配策略下的三类显存浪费交互图"
      figureRef={figureRef}
      demo={{
        playing: playing && !isPinned,
        onToggle: () => {
          setManualStage(null);
          setFocusKind(null);
          setSelectedSlot(null);
          seq.setPlaying(isPinned || !playing);
        },
        label: playing && !isPinned ? '暂停推演' : '继续推演',
      }}
      onReset={() => {
        setReqALen(5);
        setManualStage(null);
        setFocusKind(null);
        setSelectedSlot(null);
        seq.setPlaying(true);
        seq.restart();
      }}
      headerExtra={
        <Slider
          label="Req A 实际生成长度"
          min={2}
          max={12}
          value={reqALen}
          valueText={`${reqALen}/14 槽`}
          onChange={(val) => {
            setReqALen(val);
            setSelectedSlot(null);
          }}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="切换连续分配阶段"
              value={stage}
              onChange={(next) => {
                setManualStage(next);
                setFocusKind(null);
                setSelectedSlot(null);
              }}
              options={[
                { id: 'prefill', label: 'Prefill 入队' },
                { id: 'decode', label: 'Decode 推进' },
                { id: 'eos', label: 'EOS 与新请求受阻' },
              ]}
            />
          </div>
        </div>
      }
      caption={caption}
    >
      <StageContent
        stage={stage}
        reqALen={reqALen}
        focusKind={focusKind}
        selectedSlot={selectedSlot}
        onSelectKind={handleSelectKind}
        onSelectSlot={(id) => setSelectedSlot((prev) => (prev === id ? null : id))}
      />
    </InteractiveFigure>
  );
}

export default ContiguousWasteInteractive;
