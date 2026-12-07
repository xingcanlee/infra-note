import { useMemo } from 'react';
import {
  StageBlock,
  StatStrip,
  StepExplainer,
  TimelineGantt,
  assertMaxHues,
} from '@/explainers/kit';
import { buildMoeOverlapGanttSteps } from './steps';

export { buildMoeOverlapGanttSteps };

export interface MoeOverlapGanttExplainerProps {
  title?: string;
}

export function MoeOverlapGanttExplainer({ title }: MoeOverlapGanttExplainerProps) {
  assertMaxHues(['active', 'highlight', 'done']);
  const steps = useMemo(() => buildMoeOverlapGanttSteps(), []);

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label={title ?? 'MoE 四种通算编排调度模型与瓶颈阈值甘特图推演'}
      getFormula={(step) => step.state.formulaTex}
    >
      {(step) => {
        const st = step.state;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <StageBlock title={st.phaseTitle} badge={st.badge} tone={st.tone}>
              <TimelineGantt
                lanes={st.lanes}
                totalTime={st.totalTime}
                unit="ms"
                ticks={[0, 2, 4, 6, 8, 10]}
                markerAt={st.markerAt}
                markerLabel={`${st.markerAt} ms`}
              />
              <div className="wisp-slot__sub">{st.note}</div>
            </StageBlock>

            <StatStrip
              items={[
                { label: '单层耗时', value: st.stepTime, tone: 'active' },
                { label: '算力活跃度', value: st.computeUtil, tone: 'done' },
                { label: '暴露通信气泡', value: st.exposedComm, tone: 'highlight' },
                { label: '关键路径状态', value: st.boundStatus, tone: st.tone },
              ]}
            />
          </div>
        );
      }}
    </StepExplainer>
  );
}

export default MoeOverlapGanttExplainer;
