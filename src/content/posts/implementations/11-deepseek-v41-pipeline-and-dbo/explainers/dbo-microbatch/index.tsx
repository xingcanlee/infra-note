import { useMemo } from 'react';
import {
  StageBlock,
  StatStrip,
  StepExplainer,
  TimelineGantt,
  assertMaxHues,
} from '@/explainers/kit';
import { buildDboMicrobatchSteps } from './steps';

export { buildDboMicrobatchSteps };

export interface DboMicrobatchExplainerProps {
  title?: string;
}

export function DboMicrobatchExplainer({ title }: DboMicrobatchExplainerProps) {
  assertMaxHues(['active', 'highlight', 'done']);
  const steps = useMemo(() => buildDboMicrobatchSteps(), []);

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label={title ?? '路线 A（GPU DBO 双微批让渡）与路线 B（单批异步 Prefetch）调度对比推演'}
      getFormula={(step) => step.state.formulaTex}
    >
      {(step) => {
        const st = step.state;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <StageBlock
              title="路线 A：非 Engram 开启 --enable-dbo（Microbatch 0 / 1 交替让渡）"
              badge={st.routeA.badge}
              tone={st.routeA.tone}
            >
              <TimelineGantt
                lanes={st.routeA.lanes}
                totalTime={100}
                unit="%"
                ticks={[0, 25, 50, 75, 100]}
                markerAt={st.routeA.markerAt}
                markerLabel={`${st.routeA.markerAt}%`}
              />
            </StageBlock>

            <StageBlock
              title="路线 B：开启 Engram 或昇腾端强关 DBO（单批主线 + 异步 Prefetch）"
              badge={st.routeB.badge}
              tone={st.routeB.tone}
            >
              <TimelineGantt
                lanes={st.routeB.lanes}
                totalTime={100}
                unit="%"
                ticks={[0, 25, 50, 75, 100]}
                markerAt={st.routeB.markerAt}
                markerLabel={`${st.routeB.markerAt}%`}
              />
            </StageBlock>

            <StatStrip
              items={[
                { label: '路线门禁结论', value: st.gateResult, tone: 'active' },
                { label: '当前掩盖对象', value: st.hideTarget, tone: 'highlight' },
                { label: 'mHC 副流状态', value: st.mhcStatus, tone: 'done' },
                { label: '静态图模式契约', value: st.graphContract, tone: 'active' },
              ]}
            />
          </div>
        );
      }}
    </StepExplainer>
  );
}

export default DboMicrobatchExplainer;
