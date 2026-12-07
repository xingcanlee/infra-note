import { useCallback, useMemo, useState } from 'react';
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
  useSvgDefs,
  type MiniCodeLine,
} from '@/explainers/kit';
import {
  buildAclTaskUpdateSteps,
  type AclLogicSqSlot,
  type AclSlotId,
  type AclTaskUpdateState,
} from './steps';

export { buildAclTaskUpdateSteps };

export interface AclTaskUpdateExplainerProps {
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
  selectedSlot,
  hoveredSlot,
  onSelectSlot,
  onHoverSlot,
}: {
  state: AclTaskUpdateState;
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

    return (
      <InteractiveCell
        key={slot.id}
        label={`${slot.sqeLabel} ${slot.label} ${slot.sublabel}`}
        active={isFocused}
        onActivate={() => onSelectSlot(slot.id)}
        onHover={(h) => onHoverSlot(h ? slot.id : null)}
      >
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
        active={state.eventRecordActive}
        dimmed={!state.eventRecordActive}
        flow={state.eventRecordActive}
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
        active={!state.eventHatched}
        dashed={Boolean(state.eventHatched)}
        flow={state.replayActive}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 301 148 L 301 166"
        tone={state.replayActive ? 'done' : 'active'}
        active={state.replayActive || state.stepIndex >= 2}
        flow={state.replayActive}
        strokeWidth={1.6}
      />
      <FlowPath
        d="M 220 190 L 180 190"
        tone={state.replayActive ? 'done' : 'active'}
        active={state.replayActive || state.stepIndex >= 3}
        flow={state.replayActive}
        strokeWidth={1.6}
      />

      {/* ExternalEvent 门 -> SQE[0..1] 屏障连线 */}
      <FlowPath
        d="M 250 78 L 198 122"
        tone={state.eventTone}
        active={state.eventHatched || state.eventRecordActive}
        dimmed={!state.eventHatched && !state.eventRecordActive}
        dashed={Boolean(state.eventHatched)}
        flow={state.eventRecordActive}
        strokeWidth={1.4}
      />

      {/* TaskUpdate 原地覆写连线：update_stream -> SQE[1] / SQE[2] */}
      <FlowPath
        d="M 109 78 C 109 92, 301 88, 301 102"
        tone="active"
        active={state.patchActive || patchTargetL0}
        dimmed={!state.patchActive && !hoveredSlot && !selectedSlot}
        flow={state.patchActive}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 109 78 C 109 88, 394 84, 394 190 L 384 190"
        tone="active"
        active={state.patchActive || patchTargetL1}
        dimmed={!state.patchActive && !hoveredSlot && !selectedSlot}
        flow={state.patchActive}
        strokeWidth={1.6}
      />

      {state.graphSlots.map(renderSlot)}

      {/* 左下：CondHandle 分支门 + Workspace 契约 */}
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

      {/* SQE[3] -> CondHandle 连线 */}
      <FlowPath
        d="M 97 212 L 97 234"
        tone={state.condValue === 0 ? 'done' : 'active'}
        active={state.stepIndex >= 3}
        flow={state.stepIndex >= 3}
        strokeWidth={1.6}
      />

      {/* Workspace 契约尺 */}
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

      {/* 右栏：5 行 MiniCodePanel 同步高亮 + 纯净 KaTeX 契约式 */}
      <MiniCodePanel
        x={414}
        y={42}
        width={270}
        title="TaskUpdate 与条件图原语"
        lines={codeLines}
        lineHeight={24}
      />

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
    </SvgStage>
  );
}

export function AclTaskUpdateExplainer({ title }: AclTaskUpdateExplainerProps) {
  assertMaxHues(['active', 'done', 'error']);
  const steps = useMemo(() => buildAclTaskUpdateSteps(), []);
  const [stepIdx, setStepIdx] = useState(1);
  const [selectedSlot, setSelectedSlot] = useState<AclSlotId | null>(null);
  const [hoveredSlot, setHoveredSlot] = useState<AclSlotId | null>(null);

  const activeStep = steps[stepIdx] ?? steps[0];
  const activeSlotId = hoveredSlot ?? selectedSlot;
  const activeSlot = activeSlotId
    ? activeStep.state.graphSlots.find((s) => s.id === activeSlotId)
    : undefined;

  const liveCaption = activeSlot
    ? `${activeStep.caption} 当前聚焦 ${activeSlot.sqeLabel}（${activeSlot.label}）：${activeSlot.traceAction}${activeSlot.traceContract}`
    : activeStep.caption;

  const handleReset = useCallback(() => {
    setStepIdx(1);
    setSelectedSlot(null);
    setHoveredSlot(null);
  }, []);

  return (
    <InteractiveFigure
      title={title}
      label="ACL Graph LogicSQ 槽位环、TaskUpdate 原地覆写与 CondHandle 分支门"
      wide
      caption={liveCaption}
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
                setStepIdx(Number(val));
                setSelectedSlot(null);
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
        selectedSlot={selectedSlot}
        hoveredSlot={hoveredSlot}
        onSelectSlot={(id) => setSelectedSlot((prev) => (prev === id ? null : id))}
        onHoverSlot={setHoveredSlot}
      />
    </InteractiveFigure>
  );
}

export default AclTaskUpdateExplainer;
