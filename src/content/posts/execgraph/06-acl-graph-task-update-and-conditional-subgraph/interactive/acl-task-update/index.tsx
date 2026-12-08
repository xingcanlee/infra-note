import { useCallback, useMemo, useRef, useState } from 'react';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  MiniCodePanel,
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
  type MiniCodeLine,
} from '@/interactive/kit';
import {
  buildAclTaskUpdateSteps,
  type AclLogicSqSlot,
  type AclSlotId,
  type AclTaskUpdateState,
} from './steps';

export { buildAclTaskUpdateSteps };

export interface AclTaskUpdateInteractiveProps {
  title?: string;
}

const LEGEND_ITEMS = [
  { label: 'TaskGrp 原地覆写', tone: 'active' as const },
  { label: 'Event 放行 / 退出', tone: 'done' as const },
  { label: 'Wait 屏障阻断', tone: 'error' as const, hatched: true },
];

const SLOT_COORDS: Record<AclSlotId, { x: number; y: number; w: number; h: number }> = {
  'slot-pre': { x: 16, y: 104, w: 162, h: 44 },
  'slot-l0': { x: 220, y: 104, w: 162, h: 44 },
  'slot-l1': { x: 220, y: 168, w: 162, h: 44 },
  'slot-cond': { x: 16, y: 168, w: 162, h: 44 },
};

function AclRingStage({
  state,
  beat,
  selectedSlot,
  hoveredSlot,
  onSelectSlot,
  onHoverSlot,
}: {
  state: AclTaskUpdateState;
  beat: number;
  selectedSlot: AclSlotId | null;
  hoveredSlot: AclSlotId | null;
  onSelectSlot: (id: AclSlotId) => void;
  onHoverSlot: (id: AclSlotId | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const focusSlotId = hoveredSlot ?? selectedSlot ?? state.defaultFocusSlot;

  // 5 行精简原语，随 5 个阶段与交互槽位同步高亮
  const codeLines: MiniCodeLine[] = useMemo(() => {
    const s = state.stepIndex;
    const isLSlot = focusSlotId === 'slot-l0' || focusSlotId === 'slot-l1';
    const isSlotFocused = Boolean(hoveredSlot || selectedSlot);
    return [
      {
        text: 'task_group_begin(h0, h1);',
        active: s === 0,
        tone: 'active',
      },
      {
        text: 'isUpdateSinkSqe = 1U; // TaskUpdate',
        active: s === 1 || (isSlotFocused && isLSlot),
        tone: 'active',
      },
      {
        text: 'ext_event.record(); // Wait->Reset',
        active: s === 2,
        tone: 'done',
      },
      {
        text: 'replay(SQE[0..2]); // 0 CPU 往返',
        active: s === 3 || (isSlotFocused && focusSlotId === 'slot-pre'),
        tone: 'done',
      },
      {
        text: 'if (*devAddr_ == 0) exit_while();',
        active: s === 4 || (isSlotFocused && focusSlotId === 'slot-cond'),
        tone: state.condValue === 0 ? 'done' : 'active',
      },
    ];
  }, [state.stepIndex, state.condValue, focusSlotId, hoveredSlot, selectedSlot]);

  const renderSlot = (slot: AclLogicSqSlot) => {
    const pos = SLOT_COORDS[slot.id];
    const isFocused = focusSlotId === slot.id;
    const fill = slot.hatched ? hatch(slot.tone) : toneFillVar(slot.tone);
    const stroke = isFocused ? 'var(--wisp-accent)' : toneStrokeVar(slot.tone);
    const slotPulse =
      (beat === 0 && slot.id === 'slot-pre' && !state.patchActive && !state.eventRecordActive) ||
      (beat === 1 &&
        (slot.id === 'slot-l0' || slot.id === 'slot-l1') &&
        (state.patchActive || state.stepIndex === 0 || state.stepIndex === 2)) ||
      (beat === 2 && slot.id === 'slot-cond' && state.stepIndex >= 3);
    const slotDimmed =
      beat === 0 &&
      slot.id !== 'slot-pre' &&
      (state.patchActive || state.eventRecordActive || state.stepIndex >= 3);

    return (
      <InteractiveCell
        key={slot.id}
        label={`${slot.sqeLabel} ${slot.label} ${slot.sublabel}`}
        active={isFocused}
        onActivate={() => onSelectSlot(slot.id)}
        onHover={(h) => onHoverSlot(h ? slot.id : null)}
      >
        <g className="wisp-svg-fade" opacity={slotDimmed ? 0.52 : 1}>
          {slotPulse && (
            <rect
              x={pos.x - 2.5}
              y={pos.y - 2.5}
              width={pos.w + 5}
              height={pos.h + 5}
              rx={5}
              fill="none"
              stroke={toneStrokeVar(slot.tone)}
              strokeWidth={1.9}
              className="wisp-svg-pulse"
              pointerEvents="none"
            />
          )}
          <rect
            x={pos.x}
            y={pos.y}
            width={pos.w}
            height={pos.h}
            rx={4}
            fill={fill}
            stroke={stroke}
            strokeWidth={isFocused ? 2 : 1.1}
            strokeDasharray={slot.dashed ? '3 2' : undefined}
          />
          <text
            x={pos.x + 10}
            y={pos.y + 17}
            className="wisp-svg-mono"
            fill={toneStrokeVar(slot.tone)}
          >
            {`${slot.sqeLabel} · ${slot.label}`}
          </text>
          {slot.tex && (
            <SvgTex
              x={pos.x + pos.w - 8}
              y={pos.y + 13.5}
              width={52}
              height={18}
              anchor="end"
              tex={slot.tex}
              tone={slot.tone}
              size={11.5}
            />
          )}
          <text x={pos.x + 10} y={pos.y + 34} className="wisp-svg-note">
            {slot.sublabel}
          </text>
        </g>
      </InteractiveCell>
    );
  };

  const patchTargetL0 = state.patchActive || focusSlotId === 'slot-l0';
  const patchTargetL1 = state.patchActive || focusSlotId === 'slot-l1';

  return (
    <SvgStage
      height={320}
      ariaLabel="ACL Graph LogicSQ 4 槽环、TaskUpdate 原地覆写与 CondHandle 分支门"
    >
      {/* 顶部图例与阶段代数约束 */}
      <SvgLegend x={16} y={10} items={LEGEND_ITEMS} itemGap={122} />
      <SvgTex x={684} y={15} width={290} height={22} anchor="end" tex={state.headerTex} size={12} />

      {/* 左上：update_stream 与 ExternalEvent 门 */}
      {beat === 0 && (state.patchActive || state.eventRecordActive) && (
        <rect
          x={13.5}
          y={39.5}
          width={191}
          height={41}
          rx={5}
          fill="none"
          stroke={toneStrokeVar(state.updateStreamTone)}
          strokeWidth={1.9}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={16}
        y={42}
        width={186}
        height={36}
        rx={4}
        fill={toneFillVar(state.updateStreamTone)}
        stroke={toneStrokeVar(state.updateStreamTone)}
        strokeWidth={state.patchActive ? 1.5 : 1.1}
      />
      <text x={24} y={56} className="wisp-svg-title">
        update_stream
      </text>
      <text x={24} y={71} className="wisp-svg-note">
        {state.updateStreamShort}
      </text>

      {beat === 1 && (state.eventRecordActive || state.eventHatched) && (
        <rect
          x={219.5}
          y={39.5}
          width={165}
          height={41}
          rx={5}
          fill="none"
          stroke={toneStrokeVar(state.eventTone)}
          strokeWidth={1.9}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={222}
        y={42}
        width={160}
        height={36}
        rx={4}
        fill={state.eventHatched ? hatch(state.eventTone) : toneFillVar(state.eventTone)}
        stroke={toneStrokeVar(state.eventTone)}
        strokeWidth={1.25}
      />
      <text x={230} y={56} className="wisp-svg-title">
        ExternalEvent
      </text>
      <text x={230} y={71} className="wisp-svg-note">
        {state.eventShort}
      </text>

      <FlowPath
        d="M 202 60 L 220 60"
        tone="done"
        active={state.eventRecordActive && beat >= 1}
        dimmed={!state.eventRecordActive || beat < 1}
        flow={state.eventRecordActive && beat >= 1}
        strokeWidth={1.6}
      />

      {/* 左中：LogicSQ 4 槽环（去装饰灰底外框，纯纸面留白） */}
      <text x={16} y={96} className="wisp-svg-title">
        LogicSQ 4 槽环
      </text>

      {/* 顺时针环流连线：SQE[0] -> [1] -> [2] -> [3] */}
      <FlowPath
        d="M 178 126 L 218 126"
        tone={state.eventHatched ? 'error' : state.replayActive ? 'done' : 'active'}
        active={!state.eventHatched && beat >= 1}
        dimmed={beat < 1}
        dashed={Boolean(state.eventHatched) || beat < 1}
        flow={state.replayActive && beat >= 1}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 301 148 L 301 166"
        tone={state.replayActive ? 'done' : 'active'}
        active={(state.replayActive || state.stepIndex >= 2) && beat >= 2}
        dimmed={beat < 2}
        dashed={beat < 2}
        flow={state.replayActive && beat >= 2}
        strokeWidth={1.6}
      />
      <FlowPath
        d="M 220 190 L 180 190"
        tone={state.replayActive ? 'done' : 'active'}
        active={(state.replayActive || state.stepIndex >= 3) && beat >= 2}
        dimmed={beat < 2}
        dashed={beat < 2}
        flow={state.replayActive && beat >= 2}
        strokeWidth={1.6}
      />

      {/* ExternalEvent 门 -> SQE[0..1] 屏障连线 */}
      <FlowPath
        d="M 250 78 L 198 122"
        tone={state.eventTone}
        active={(state.eventHatched || state.eventRecordActive) && beat >= 1}
        dimmed={(!state.eventHatched && !state.eventRecordActive) || beat < 1}
        dashed={Boolean(state.eventHatched) || beat < 1}
        flow={state.eventRecordActive && beat >= 1}
        strokeWidth={1.4}
      />

      {/* TaskUpdate 原地覆写连线：update_stream -> SQE[1] / SQE[2] */}
      <FlowPath
        d="M 109 78 C 109 92, 301 88, 301 102"
        tone="active"
        active={(state.patchActive || patchTargetL0) && beat >= 1}
        dimmed={(!state.patchActive && !hoveredSlot && !selectedSlot) || beat < 1}
        dashed={beat < 1}
        flow={state.patchActive && beat >= 1}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 109 78 C 109 88, 394 84, 394 190 L 384 190"
        tone="active"
        active={(state.patchActive || patchTargetL1) && beat >= 1}
        dimmed={(!state.patchActive && !hoveredSlot && !selectedSlot) || beat < 1}
        dashed={beat < 1}
        flow={state.patchActive && beat >= 1}
        strokeWidth={1.6}
      />

      {state.graphSlots.map(renderSlot)}

      {/* 左下：CondHandle 分支门 + Workspace 契约 */}
      <g className="wisp-svg-fade" opacity={beat < 2 && state.stepIndex >= 3 ? 0.45 : 1}>
        {beat === 2 && state.stepIndex >= 3 && (
          <rect
            x={13.5}
            y={233.5}
            width={191}
            height={63}
            rx={5}
            fill="none"
            stroke={toneStrokeVar(state.condValue === 0 ? 'done' : 'active')}
            strokeWidth={1.9}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={16}
          y={236}
          width={186}
          height={58}
          rx={4}
          fill={toneFillVar(
            state.condValue === 0 ? 'done' : state.condJumpActive ? 'active' : 'neutral',
          )}
          stroke={toneStrokeVar(
            state.condValue === 0 ? 'done' : state.condJumpActive ? 'active' : 'neutral',
          )}
          strokeWidth={state.stepIndex >= 3 ? 1.4 : 1.1}
        />
        <text x={24} y={253} className="wisp-svg-title">
          CondHandle 分支门
        </text>
        <SvgTex
          x={24}
          y={271}
          width={168}
          height={20}
          anchor="start"
          tex={state.condTex}
          tone={state.condValue === 0 ? 'done' : 'active'}
          size={12}
        />
        <text x={24} y={288} className="wisp-svg-note">
          {state.condValue === 0
            ? '跳过 JumpBack · Notify 唤醒'
            : state.condJumpActive
              ? 'TS 拉起子图 · 共享 Notify'
              : '8 B 常驻设备显存'}
        </text>
      </g>

      {/* SQE[3] -> CondHandle 连线 */}
      <FlowPath
        d="M 97 212 L 97 234"
        tone={state.condValue === 0 ? 'done' : 'active'}
        active={state.stepIndex >= 3 && beat >= 2}
        dimmed={state.stepIndex < 3 || beat < 2}
        dashed={beat < 2}
        flow={state.stepIndex >= 3 && beat >= 2}
        strokeWidth={1.6}
      />

      {/* Workspace 契约尺 */}
      <g className="wisp-svg-fade" opacity={beat === 0 ? 0.55 : 1}>
        <rect
          x={222}
          y={236}
          width={160}
          height={58}
          rx={4}
          fill="var(--wisp-bg)"
          stroke="var(--wisp-border)"
          strokeWidth={1.1}
        />
        <text x={230} y={253} className="wisp-svg-title">
          Workspace 契约
        </text>
        <VisualBar
          x={228}
          y={260}
          labelWidth={22}
          maxWidth={72}
          height={12}
          ratio={state.workspaceNeedKiB / state.workspaceCapKiB}
          label="WS"
          valueText={`${state.workspaceNeedKiB}/${state.workspaceCapKiB}K`}
          tone="done"
        />
        <SvgTex
          x={230}
          y={285}
          width={144}
          height={18}
          anchor="start"
          tex={`\\text{ws}=${state.workspaceNeedKiB} \\le ${state.workspaceCapKiB}\\text{ KiB}`}
          muted
          size={11.5}
        />
      </g>

      {/* 右栏：5 行 MiniCodePanel 同步高亮 + 纯净 KaTeX 契约式 */}
      <MiniCodePanel
        x={414}
        y={42}
        width={270}
        title="TaskUpdate 与条件图原语"
        lines={codeLines}
        lineHeight={24}
      />

      <g className="wisp-svg-fade" opacity={beat === 0 ? 0.35 : 1}>
        <SvgTex
          x={416}
          y={246}
          width={266}
          height={24}
          anchor="start"
          tex={state.panelTex}
          tone={state.condValue === 0 ? 'done' : 'active'}
          size={12.5}
        />
        <text x={416} y={276} className="wisp-svg-note">
          {state.contractShort}
        </text>
      </g>
    </SvgStage>
  );
}

export function AclTaskUpdateInteractive({ title }: AclTaskUpdateInteractiveProps) {
  assertMaxHues(['active', 'done', 'error']);
  const figureRef = useRef<HTMLElement>(null);
  const steps = useMemo(() => buildAclTaskUpdateSteps(), []);
  const [stepIdx, setStepIdx] = useState(1);
  const [tourPlaying, setTourPlaying] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<AclSlotId | null>(null);
  const [hoveredSlot, setHoveredSlot] = useState<AclSlotId | null>(null);

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: stepIdx,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          setStepIdx((prev) => (prev + 1) % steps.length);
          setSelectedSlot(null);
          setHoveredSlot(null);
        }
      : undefined,
  });

  const activeStep = steps[stepIdx] ?? steps[0];
  const activeSlotId = hoveredSlot ?? selectedSlot;
  const effBeat = hoveredSlot !== null ? seq.totalBeats - 1 : seq.beat;
  const activeSlot = activeSlotId
    ? activeStep.state.graphSlots.find((s) => s.id === activeSlotId)
    : undefined;

  const liveCaption = activeSlot
    ? `${activeStep.caption} 当前聚焦 ${activeSlot.sqeLabel}（${activeSlot.label}）：${activeSlot.traceAction}${activeSlot.traceContract}`
    : activeStep.caption;

  const restartSeq = seq.restart;
  const handleReset = useCallback(() => {
    setTourPlaying(false);
    setStepIdx(1);
    setSelectedSlot(null);
    setHoveredSlot(null);
    restartSeq();
  }, [restartSeq]);

  return (
    <InteractiveFigure
      title={title}
      label="ACL Graph LogicSQ 槽位环、TaskUpdate 原地覆写与 CondHandle 分支门"
      wide
      caption={liveCaption}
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
      onReset={handleReset}
      headerExtra={
        <span
          className="wisp-pill"
          data-tone={stepIdx === 1 ? 'active' : stepIdx >= 2 ? 'done' : 'active'}
        >
          {`${activeStep.label} · ${activeStep.state.paramVersion}`}
        </span>
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="切换 ACL Graph 推演阶段"
              value={String(stepIdx)}
              onChange={(val) => {
                const nextIdx = Number(val);
                setTourPlaying(false);
                setSelectedSlot(null);
                setHoveredSlot(null);
                if (nextIdx === stepIdx) seq.restart();
                else setStepIdx(nextIdx);
              }}
              options={steps.map((s, idx) => ({
                id: String(idx),
                label: s.label ?? `阶段 ${idx + 1}`,
              }))}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-tl-bar__hint">点击或悬停 LogicSQ 槽位同步高亮原语</span>
          </div>
        </div>
      }
    >
      <AclRingStage
        state={activeStep.state}
        beat={effBeat}
        selectedSlot={selectedSlot}
        hoveredSlot={hoveredSlot}
        onSelectSlot={(id) => {
          setTourPlaying(false);
          setSelectedSlot((prev) => (prev === id ? null : id));
        }}
        onHoverSlot={setHoveredSlot}
      />
    </InteractiveFigure>
  );
}

export default AclTaskUpdateInteractive;
