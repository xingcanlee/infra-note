import { useMemo } from 'react';
import { RichText } from 'astro-wisp/explainers';
import { motion } from 'motion/react';
import {
  SPRING,
  SlotStrip,
  StageBlock,
  StatStrip,
  StepExplainer,
  toneFillVar,
  toneStrokeVar,
  useExplainerReplay,
  type SlotItem,
} from '@/explainers/kit';
import { buildCsaHcaRingSteps } from './steps';

export { buildCsaHcaRingSteps };

export interface CsaHcaRingExplainerProps {
  title?: string;
}

function buildBankItems(
  tokens: readonly (string | null)[],
  role: 'prev' | 'curr',
  boundaryFired: boolean,
): SlotItem[] {
  return tokens.map((tok, idx) => {
    if (tok === null) {
      return {
        id: `${role}-${idx}`,
        label: role === 'prev' ? 'PAD (0)' : `槽 ${idx}`,
        sublabel: role === 'prev' ? '首块补零' : '待写入 FP32',
        tone: 'neutral',
        dimmed: true,
        dashed: true,
      };
    }
    const isBoundaryToken = boundaryFired && idx === 3 && role === 'curr';
    return {
      id: `${role}-${idx}`,
      label: tok,
      sublabel:
        role === 'prev' ? '前驱 b (FP32)' : isBoundaryToken ? '触发边界压缩' : '当前 a (FP32)',
      tone: isBoundaryToken ? 'done' : role === 'prev' ? 'highlight' : 'active',
      active: isBoundaryToken,
    };
  });
}

function buildSwaItems(tokens: readonly (string | null)[]): SlotItem[] {
  return tokens.map((tok, idx) => {
    if (tok === null) {
      return {
        id: `swa-${idx}`,
        label: '空槽',
        sublabel: '未填充',
        tone: 'neutral',
        dimmed: true,
        dashed: true,
      };
    }
    return {
      id: `swa-${idx}`,
      label: tok,
      sublabel: '未压缩原词',
      tone: 'done',
    };
  });
}

function HcaLcmMeter({ hcaBuffered, csaInLcmPage }: { hcaBuffered: number; csaInLcmPage: number }) {
  const { reducedMotion } = useExplainerReplay();
  const pct = Math.max(4, Math.min(100, (hcaBuffered / 128) * 100));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '0.75rem',
          color: 'var(--wisp-muted)',
        }}
      >
        <span>
          <RichText text={`CSA 页内进度：已写 ${csaInLcmPage} / 32 条（$4\\times$）`} />
        </span>
        <span>
          <RichText text={`HCA 蓄水：${hcaBuffered} / 128 步（满 128 写 1 条）`} />
        </span>
      </div>
      <div
        style={{
          width: '100%',
          height: '0.625rem',
          borderRadius: '4px',
          background: 'var(--wisp-bg)',
          border: '1px solid var(--wisp-border)',
          overflow: 'hidden',
        }}
      >
        <motion.div
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={reducedMotion ? { duration: 0 } : SPRING}
          style={{
            height: '100%',
            background: toneFillVar('highlight'),
            borderRight: `2px solid ${toneStrokeVar('highlight')}`,
          }}
        />
      </div>
    </div>
  );
}

export default function CsaHcaRingExplainer({ title }: CsaHcaRingExplainerProps) {
  const steps = useMemo(() => buildCsaHcaRingSteps(), []);

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label="12 词流式解码写入环形 FP32 缓冲与分页写回演示"
      getFormula={(s) => s.state.formulaTex}
    >
      {(step) => {
        const st = step.state;
        const pagedItems: SlotItem[] = st.pagedSlots.map((slot) => ({
          id: slot.id,
          label: slot.label,
          sublabel: slot.sublabel,
          tone: slot.active ? 'done' : slot.filled ? 'active' : 'neutral',
          active: slot.active,
          dimmed: !slot.filled,
          dashed: !slot.filled,
        }));

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <StatStrip
              items={[
                { label: '当前解码位置 $p$', value: st.currentPos, tone: 'active' },
                {
                  label: '尾部余数 $(p+1)\\bmod 4$',
                  value: (st.currentPos + 1) % 4,
                  suffix: st.boundaryFired ? '（触发压缩）' : '（继续蓄水）',
                  tone: st.boundaryFired ? 'done' : 'highlight',
                },
                {
                  label: 'CSA 已写页槽',
                  value: st.csaInLcmPage,
                  suffix: ' / 3 槽',
                  tone: st.boundaryFired ? 'done' : 'active',
                },
                {
                  label: 'HCA 尾部缓冲',
                  value: st.hcaBuffered,
                  suffix: ' / 128',
                  tone: 'highlight',
                },
              ]}
            />

            <StageBlock
              title="1. 环形 FP32 State Cache（双段 2m=8 重叠缓冲）"
              badge={
                st.boundaryFired
                  ? `p=${st.currentPos} 触发写回`
                  : `蓄水 p mod 4 = ${st.currentPos % 4}`
              }
              tone={st.boundaryFired ? 'done' : 'highlight'}
            >
              <div className="wisp-grid-2">
                <SlotStrip
                  title="前驱角色 $b$（Prev 4）"
                  items={buildBankItems(st.prevBank, 'prev', st.boundaryFired)}
                  columns={4}
                  compact
                />
                <SlotStrip
                  title="当前角色 $a$（Curr 4）"
                  items={buildBankItems(st.currBank, 'curr', st.boundaryFired)}
                  columns={4}
                  compact
                  focusLayoutId="csa-ring-curr"
                />
              </div>
            </StageBlock>

            <div className="wisp-grid-2">
              <StageBlock
                title="2. CSA Paged KV 压缩页槽"
                badge={st.boundaryAnchor !== null ? `本步锚点 p=${st.boundaryAnchor}` : '等待边界'}
                tone={st.boundaryFired ? 'done' : 'active'}
              >
                <SlotStrip items={pagedItems} columns={3} focusLayoutId="csa-paged-slot" />
              </StageBlock>

              <StageBlock
                title="3. 近期 SWA 滑窗（玩具 $W=4$）"
                badge={`覆盖 ${st.swaRange}`}
                tone="done"
              >
                <SlotStrip items={buildSwaItems(st.swaWindow)} columns={4} compact />
              </StageBlock>
            </div>

            <StageBlock
              title="4. HCA 非重叠缓冲与 lcm(4, 128)=128 分页对齐进度"
              badge="每 128 步写 1 条 HCA + 32 条 CSA"
              tone="highlight"
            >
              <HcaLcmMeter hcaBuffered={st.hcaBuffered} csaInLcmPage={st.csaInLcmPage} />
            </StageBlock>
          </div>
        );
      }}
    </StepExplainer>
  );
}
