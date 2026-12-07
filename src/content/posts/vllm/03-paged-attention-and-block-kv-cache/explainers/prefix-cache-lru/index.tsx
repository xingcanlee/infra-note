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
import { buildPrefixCacheLruSteps } from './steps';

export { buildPrefixCacheLruSteps };

export interface PrefixCacheLruExplainerProps {
  title?: string;
}

export function PrefixCacheLruExplainer({ title }: PrefixCacheLruExplainerProps) {
  const steps = useMemo(() => buildPrefixCacheLruSteps(), []);

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label="六块物理 KV 池的链式前缀命中、逆序释放 LRU 队列与队头驱逐推演"
      getFormula={(s) => s.state.formulaTex}
    >
      {(step) => {
        const st = step.state;
        const queueTone = st.evictedCount > 0 ? 'highlight' : st.hitCount > 0 ? 'done' : 'active';

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <StatStrip
              items={[
                {
                  label: '空闲队列长度',
                  value: st.freeCount,
                  suffix: ' / 6 块',
                  tone: st.freeCount <= 1 ? 'highlight' : 'neutral',
                },
                {
                  label: '活跃占用块',
                  value: st.activeCount,
                  suffix: ' 块',
                  tone: st.activeCount > 0 ? 'active' : 'neutral',
                },
                {
                  label: '前缀命中块',
                  value: st.hitCount,
                  suffix: ' 块',
                  tone: st.hitCount > 0 ? 'done' : 'neutral',
                },
                {
                  label: '累计驱逐作废',
                  value: st.evictedCount,
                  suffix: ' 块',
                  tone: st.evictedCount > 0 ? 'highlight' : 'neutral',
                },
              ]}
            />

            <StageBlock
              title="1. 六块物理 KV 池状态（B1–B6，B0 保留为 null_block）"
              badge={`活跃 ${st.activeCount} / 6`}
              tone={st.evictedCount > 0 ? 'highlight' : st.hitCount > 0 ? 'done' : 'active'}
            >
              <SlotStrip items={st.poolBlocks} columns={3} compact />
            </StageBlock>

            <StageBlock
              title="2. 空闲双向链表队列（free_block_queue：队头弹出驱逐 -> 队尾缓存留存）"
              badge={st.queueSummary}
              tone={queueTone}
            >
              <SlotStrip items={st.freeQueue} columns={st.freeQueue.length === 4 ? 4 : 3} compact />
            </StageBlock>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.75rem',
                padding: '0.45rem 0.65rem',
                borderRadius: '4px',
                background: toneFillVar(queueTone),
                border: `1px solid ${toneStrokeVar(queueTone)}`,
                fontSize: '0.75rem',
              }}
            >
              <span>
                <RichText text={`哈希索引表：${st.hashTableSummary}`} />
              </span>
              <span>
                <RichText text={`队列顺序：${st.queueSummary}`} />
              </span>
            </div>
          </div>
        );
      }}
    </StepExplainer>
  );
}

export default PrefixCacheLruExplainer;
