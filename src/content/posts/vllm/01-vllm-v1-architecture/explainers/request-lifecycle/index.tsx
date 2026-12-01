import { useMemo, useState } from 'react';
import { RichText } from 'astro-wisp/explainers';
import {
  Segmented,
  SlotStrip,
  StatStrip,
  StepExplainer,
  TimelineGantt,
  type GanttLane,
  type SlotItem,
} from '@/explainers/kit';
import { MODE_SPECS, buildRequestLifecycleSteps, type ModeKey } from './steps';

export { buildRequestLifecycleSteps };

const MODE_OPTIONS = [
  { id: 'v1' as const, label: MODE_SPECS.v1.label },
  { id: 'single' as const, label: MODE_SPECS.single.label },
] as const;

export default function RequestLifecycleExplainer({ title }: { title?: string }) {
  const steps = useMemo(() => buildRequestLifecycleSteps(), []);
  const [mode, setMode] = useState<ModeKey>('v1');
  const modeInfo = MODE_SPECS[mode];
  const isV1 = mode === 'v1';

  const ganttLanes: GanttLane[] = isV1
    ? [
        {
          id: 'frontend',
          title: 'APIServer',
          subtitle: '异步重叠',
          blocks: [
            { start: 0, dur: 3, label: '分词 3ms', tone: 'active', active: true },
            { start: 11, dur: 2, label: 'SSE 解码 2ms', tone: 'highlight', active: true },
          ],
        },
        {
          id: 'engine',
          title: 'EngineCore + GPU',
          subtitle: '步进 8ms',
          blocks: [
            { start: 3, dur: 1, label: '调度 1ms', tone: 'done' },
            { start: 3, dur: 8, label: 'GPU 8ms (零气泡)', tone: 'done', active: true },
          ],
        },
      ]
    : [
        {
          id: 'serial',
          title: '单进程主循环',
          subtitle: '顺序阻塞 14ms',
          blocks: [
            { start: 0, dur: 3, label: '分词 3ms', tone: 'highlight' },
            { start: 3, dur: 1, label: '调度', tone: 'done' },
            { start: 4, dur: 8, label: 'GPU 8ms', tone: 'done', active: true },
            { start: 12, dur: 2, label: '解码 2ms', tone: 'highlight' },
          ],
        },
      ];

  return (
    <StepExplainer
      steps={steps}
      title={title}
      label={title ?? 'vLLM V1 请求全生命周期演示'}
      getFormula={(step) => step.state.formulaTex}
    >
      {(step) => {
        const s = step.state;
        const p = s.phase;

        const tierItems: SlotItem[] = [
          {
            id: 'api',
            label: isV1 ? 'Tier 1 · APIServer' : 'APIServer 串行前端',
            value:
              p === 'tokenize_pack'
                ? '16 B ndarray'
                : p === 'stream'
                  ? 'SSE " world"'
                  : 'AsyncLLM 就绪',
            sublabel: p === 'stream' ? 'DecodeStream 增量输出' : 'FastAPI + EngineCoreRequest',
            tone: p === 'stream' ? 'highlight' : 'active',
            active: s.activeCol === 'api',
            dimmed: !isV1 && s.activeCol !== 'api',
          },
          {
            id: 'core',
            label: isV1 ? 'Tier 2 · EngineCore' : 'EngineCore 阻塞调度',
            value:
              p === 'ipc' ? 'ZMQ 零拷贝' : s.rpcReturnActive ? 'PUSH 4 B' : 'Scheduler + KVPool',
            sublabel: p === 'ipc' ? 'DEALER copy=False -> input_queue' : '扣除 4 预算 · 分配块 B1',
            tone: 'done',
            active: s.activeCol === 'core',
            dimmed: p === 'tokenize_pack',
          },
          {
            id: 'worker',
            label: isV1 ? 'Tier 3 · Worker' : 'Worker 同步执行',
            value: p === 'schedule_worker' ? '8 ms -> [9906]' : '50.625 GiB 分片',
            sublabel: 'GPUModelRunner 前向与采样',
            tone: 'highlight',
            active: s.activeCol === 'worker',
            dimmed: p === 'tokenize_pack' || p === 'ipc',
          },
        ];

        return (
          <>
            <SlotStrip
              title={
                isV1 ? '三层进程边界状态（ZMQ OOB / RPC 派发）' : '单进程串行主循环（无异步重叠）'
              }
              focusLayoutId="vllm-req-tier"
              items={tierItems}
            />

            <div className="wisp-step-meta">
              <Segmented
                options={MODE_OPTIONS}
                value={mode}
                onChange={setMode}
                ariaLabel="架构执行模式对照"
              />
              <span className="wisp-formula-line">
                <RichText text={modeInfo.formula} />
              </span>
            </div>

            <TimelineGantt
              lanes={ganttLanes}
              totalTime={14}
              unit="ms"
              ticks={[0, 4, 8, 12, 14]}
              markerAt={modeInfo.totalMs}
            />

            <StatStrip
              items={[
                { label: '当前载荷', value: s.payloadSummary, tone: s.tone },
                {
                  label: '单步周期',
                  value: modeInfo.totalMs,
                  suffix: ' ms',
                  decimals: 0,
                  tone: isV1 ? 'done' : 'highlight',
                },
                {
                  label: 'GPU 停顿',
                  value: isV1 ? 0 : 6,
                  suffix: ' ms',
                  decimals: 0,
                  tone: isV1 ? 'done' : 'highlight',
                },
              ]}
            />
          </>
        );
      }}
    </StepExplainer>
  );
}
