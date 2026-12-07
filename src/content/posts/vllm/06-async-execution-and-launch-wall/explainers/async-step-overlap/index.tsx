import { useMemo } from 'react';
import {
  StageBlock,
  StatStrip,
  StepExplainer,
  TimelineGantt,
  assertMaxHues,
} from '@/explainers/kit';
import { buildAsyncStepOverlapSteps } from './steps';

export { buildAsyncStepOverlapSteps };

export interface AsyncStepOverlapExplainerProps {
  title?: string;
}

export function AsyncStepOverlapExplainer({ title }: AsyncStepOverlapExplainerProps) {
  assertMaxHues(['active', 'highlight', 'done']);
  const steps = useMemo(() => buildAsyncStepOverlapSteps(), []);

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label={title ?? '同步 step 与异步 step_with_batch_queue 跨步流水推演'}
      getFormula={(step) => step.state.formulaTex}
    >
      {(step) => {
        const st = step.state;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <StageBlock
              title="基线路径：同步 step()（每步等待 future.result 再调度）"
              badge={st.syncPath.badge}
              tone={st.syncPath.tone}
            >
              <TimelineGantt
                lanes={st.syncPath.lanes}
                totalTime={100}
                unit="%"
                ticks={[0, 25, 50, 75, 100]}
                markerAt={st.syncPath.markerAt}
                markerLabel={`${st.syncPath.markerAt}%`}
              />
            </StageBlock>

            <StageBlock
              title="异步流水：step_with_batch_queue（占位 -1 与 AsyncOutput 延迟兑现）"
              badge={st.asyncPath.badge}
              tone={st.asyncPath.tone}
            >
              <TimelineGantt
                lanes={st.asyncPath.lanes}
                totalTime={100}
                unit="%"
                ticks={[0, 25, 50, 75, 100]}
                markerAt={st.asyncPath.markerAt}
                markerLabel={`${st.asyncPath.markerAt}%`}
              />
            </StageBlock>

            <StatStrip
              items={[
                { label: '在途批队列', value: st.queueDepth, tone: 'active' },
                { label: '占位符状态', value: st.placeholderCount, tone: 'highlight' },
                { label: 'D2H 同步时机', value: st.d2hSyncState, tone: 'done' },
                { label: '调度门控模式', value: st.gateStatus, tone: 'active' },
              ]}
            />
          </div>
        );
      }}
    </StepExplainer>
  );
}

export default AsyncStepOverlapExplainer;
