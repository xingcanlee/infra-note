import { useMemo } from 'react';
import { RichText } from 'astro-wisp/explainers';
import {
  SlotStrip,
  StageBlock,
  StatStrip,
  StepExplainer,
  toneFillVar,
  toneStrokeVar,
} from '@/explainers/kit';
import { buildAclTaskUpdateSteps } from './steps';

export { buildAclTaskUpdateSteps };

export interface AclTaskUpdateExplainerProps {
  title?: string;
}

export function AclTaskUpdateExplainer({ title }: AclTaskUpdateExplainerProps) {
  const steps = useMemo(() => buildAclTaskUpdateSteps(), []);

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label="ACL Graph 捕获槽位锁定、并发更新流写入、ExternalEvent 同步与条件子图退出五步推演"
      getFormula={(s) => s.state.formulaTex}
    >
      {(step) => {
        const st = step.state;
        const primaryTone =
          st.stepIndex === 1 ? 'highlight' : st.stepIndex >= 2 ? 'done' : 'active';

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <StatStrip
              items={[
                {
                  label: '槽位与重放状态',
                  value: st.slotStatusLabel,
                  tone: primaryTone,
                },
                {
                  label: '注意力长度版本',
                  value: st.paramVersion,
                  tone: st.stepIndex >= 1 ? 'done' : 'active',
                },
                {
                  label: 'Workspace 契约',
                  value: st.workspaceSummary,
                  tone: st.workspaceNeedKiB <= st.workspaceCapKiB ? 'done' : 'highlight',
                },
                {
                  label: 'CondHandle 条件字',
                  value: st.condStatusLabel,
                  tone: st.condValue === 0 ? 'done' : 'active',
                },
              ]}
            />

            <StageBlock
              title="1. 基图 LogicSQ 槽位与可更新句柄（num_tokens = 4 分桶）"
              badge={st.paramVersion}
              tone={primaryTone}
            >
              <SlotStrip
                items={st.graphSlots}
                columns={2}
                compact
                focusLayoutId="acl-task-slot-focus"
              />
            </StageBlock>

            <div className="wisp-grid-2">
              <StageBlock
                title="2. update_stream 覆写与事件栏"
                badge={st.eventPhaseLabel}
                tone={st.stepIndex === 1 ? 'highlight' : st.stepIndex >= 2 ? 'done' : 'active'}
              >
                <SlotStrip items={st.syncSlots} columns={2} compact />
              </StageBlock>

              <StageBlock
                title="3. Workspace 上限与条件字契约"
                badge={`上限 ${st.workspaceCapKiB} KiB`}
                tone={st.stepIndex === 4 ? 'done' : 'active'}
              >
                <SlotStrip items={st.contractSlots} columns={2} compact />
              </StageBlock>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                padding: '0.45rem 0.65rem',
                borderRadius: '4px',
                background: toneFillVar(primaryTone),
                border: `1px solid ${toneStrokeVar(primaryTone)}`,
                fontSize: '0.75rem',
              }}
            >
              <span>
                <RichText text={st.contractNote} />
              </span>
              <span>
                <RichText text={`事件栏状态：${st.eventPhaseLabel}`} />
              </span>
            </div>
          </div>
        );
      }}
    </StepExplainer>
  );
}

export default AclTaskUpdateExplainer;
