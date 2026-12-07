import { useMemo } from 'react';
import { RichText } from 'astro-wisp/explainers';
import {
  SlotStrip,
  StageBlock,
  StatStrip,
  StepExplainer,
  toneFillVar,
  toneStrokeVar,
  type SlotItem,
} from '@/explainers/kit';
import { buildEplbMigrationSteps } from './steps';

export { buildEplbMigrationSteps };

export interface EplbMigrationExplainerProps {
  title?: string;
}

export function EplbMigrationExplainer({ title }: EplbMigrationExplainerProps) {
  const steps = useMemo(() => buildEplbMigrationSteps(), []);

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label="四卡 12 槽动态 EPLB 热负载重排、异步迁移与静态图原地切表推演"
      getFormula={(s) => s.state.formulaTex}
    >
      {(step) => {
        const st = step.state;
        const replicaItems: SlotItem[] = st.replicaCounts.map((count, eid) => ({
          id: `rep-${eid}`,
          label: `E${eid}`,
          value: count,
          sublabel: count > 1 ? `${count} 份副本` : '1 份',
          tone: count >= 4 ? 'done' : count === 2 ? 'active' : 'neutral',
          active: count > 1 && st.stepIndex >= 3,
        }));

        const rankLoadSummary = st.rankLoads.map((v, r) => `R${r}: ${v.toFixed(0)}`).join(' · ');

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <StatStrip
              items={[
                {
                  label: '最大均值负载比',
                  value: st.maxMeanRatio,
                  decimals: 3,
                  tone: st.maxMeanRatio <= 1.15 ? 'done' : 'highlight',
                },
                {
                  label: '激活路由映射',
                  value: st.activeMapName,
                  tone: st.activeMapName === 'Map v1' ? 'done' : 'active',
                },
                {
                  label: 'Buffer 就绪槽数',
                  value: st.bufferStagedCount,
                  suffix: ' / 8 槽',
                  tone: st.bufferStagedCount === 8 ? 'done' : 'neutral',
                },
                {
                  label: '静态图执行状态',
                  value: st.graphStatus,
                  tone: st.stepIndex >= 3 ? 'done' : 'active',
                },
              ]}
            />

            <StageBlock
              title="1. 四卡 12 槽物理专家分布（Rank 0–3，每卡 3 槽）"
              badge={`各卡负载：${rankLoadSummary}`}
              tone={st.stepIndex >= 3 ? 'done' : 'active'}
            >
              <SlotStrip
                items={st.physicalSlots}
                columns={3}
                compact
                focusLayoutId="eplb-phy-focus"
              />
            </StageBlock>

            <div className="wisp-grid-2">
              <StageBlock
                title="2. 异步接收中转区（expert_buffer）"
                badge={st.bufferStagedCount > 0 ? '跨卡 P2P 已就绪' : '无在途搬运'}
                tone={st.bufferStagedCount > 0 ? 'done' : 'highlight'}
              >
                <SlotStrip items={st.bufferSlots} columns={2} compact />
              </StageBlock>

              <StageBlock
                title="3. 逻辑专家副本计数（logical_replica_count）"
                badge={st.replicaCounts[0] === 4 ? 'E0 扩展至 4 副本' : '初始副本分布'}
                tone={st.replicaCounts[0] === 4 ? 'done' : 'active'}
              >
                <SlotStrip items={replicaItems} columns={4} compact />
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
                background: toneFillVar(st.stepIndex >= 3 ? 'done' : 'active'),
                border: `1px solid ${toneStrokeVar(st.stepIndex >= 3 ? 'done' : 'active')}`,
                fontSize: '0.75rem',
              }}
            >
              <span>
                <RichText text={`固定地址契约：${st.graphStatus}`} />
              </span>
              <span>
                <RichText text={`当前可见映射：${st.activeMapName}`} />
              </span>
            </div>
          </div>
        );
      }}
    </StepExplainer>
  );
}

export default EplbMigrationExplainer;
