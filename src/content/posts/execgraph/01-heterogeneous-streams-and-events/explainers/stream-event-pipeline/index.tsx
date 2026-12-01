import { useCallback, useMemo, useState } from 'react';
import {
  LabExplainer,
  Segmented,
  StageBlock,
  StatStrip,
  TimelineGantt,
  assertMaxHues,
} from '@/explainers/kit';
import {
  STREAM_MODE_ORDER,
  STREAM_PIPELINE_MODES,
  buildStreamEventPipelineSteps,
  type StreamPipelineMode,
} from './steps';

export { buildStreamEventPipelineSteps };

const TOTAL_TIME = 110;
const LANE_NAMES = ['Host', 'Stream 0', 'Stream 1'] as const;

export default function StreamEventPipelineExplainer({ title }: { title?: string }) {
  assertMaxHues(['active', 'highlight', 'done']);
  const [mode, setMode] = useState<StreamPipelineMode>('single_fifo');

  const spec = STREAM_PIPELINE_MODES[mode];
  const resolvedTitle = title ?? '单流排队、多流 Event 同步、发射气泡与主机同步陷阱交互推演';

  const modeOptions = useMemo(
    () => STREAM_MODE_ORDER.map((id) => ({ id, label: STREAM_PIPELINE_MODES[id].label })),
    [],
  );

  const handleReset = useCallback(() => {
    setMode('single_fifo');
  }, []);

  return (
    <LabExplainer
      title={resolvedTitle}
      label={resolvedTitle}
      formula={spec.formulaTex}
      caption={spec.caption}
      onReset={handleReset}
      controls={
        <Segmented
          options={modeOptions}
          value={mode}
          onChange={setMode}
          ariaLabel="切换异构流调度模式"
        />
      }
    >
      <StageBlock title={spec.phaseLabel} badge={spec.focusLabel} tone={spec.badgeTone}>
        <TimelineGantt
          lanes={spec.lanes}
          totalTime={TOTAL_TIME}
          unit="μs"
          ticks={[0, 25, 50, 75, 100]}
          markerAt={spec.playhead}
          markerLabel={`${spec.playhead} μs`}
        />

        {spec.arrows.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem', alignItems: 'center' }}>
            <span className="wisp-slot__sub">跨流事件与门铃信号：</span>
            {spec.arrows.map((arrow) => (
              <span key={arrow.id} className="wisp-pill" data-tone={arrow.tone}>
                {`${arrow.label ? `${arrow.label} · ` : ''}${LANE_NAMES[arrow.fromLane]} (${arrow.at}μs) -> ${LANE_NAMES[arrow.toLane]} (${arrow.toAt}μs)`}
              </span>
            ))}
          </div>
        )}

        <div className="wisp-slot__sub">{spec.note}</div>
      </StageBlock>

      <StatStrip
        items={[
          { label: 'CPU 发射耗时', value: spec.hostCost, tone: 'active' },
          { label: 'Device 跨度', value: spec.deviceSpan, tone: 'done' },
          { label: '同步机制', value: spec.syncMechanism, tone: spec.badgeTone },
          { label: '流水线状态', value: spec.orderSafety, tone: spec.badgeTone },
        ]}
      />
    </LabExplainer>
  );
}
