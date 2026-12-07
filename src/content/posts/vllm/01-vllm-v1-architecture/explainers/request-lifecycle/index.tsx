import { useMemo, useState } from 'react';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  SvgLegend,
  SvgStage,
  SvgTex,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  type AnyTone,
} from '@/explainers/kit';
import {
  MODE_SPECS,
  buildRequestLifecycleSteps,
  type LifecycleStepState,
  type ModeKey,
} from './steps';

export { buildRequestLifecycleSteps };

type ModuleId = 'api' | 'core' | 'worker';

const MODE_OPTIONS = [
  { id: 'v1' as const, label: MODE_SPECS.v1.label },
  { id: 'single' as const, label: MODE_SPECS.single.label },
] as const;

export default function RequestLifecycleExplainer({
  title = '图 5：vLLM V1 请求全生命周期演示',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const steps = useMemo(() => buildRequestLifecycleSteps(), []);
  const [mode, setMode] = useState<ModeKey>('v1');
  const [stepIdx, setStepIdx] = useState<number>(2);

  const step = steps[stepIdx] ?? steps[0];
  const caption = mode === 'v1' ? step.caption : step.state.singleCaption;

  const handleModuleActivate = (mod: ModuleId) => {
    if (mod === 'api') {
      setStepIdx((prev) => (prev === 0 ? 4 : 0));
    } else if (mod === 'core') {
      setStepIdx((prev) => (prev === 2 ? 1 : 2));
    } else {
      setStepIdx(3);
    }
  };

  return (
    <InteractiveFigure
      title={title}
      label="vLLM V1 三层进程解耦与请求全生命周期交互演示"
      onReset={() => {
        setMode('v1');
        setStepIdx(2);
      }}
      headerExtra={
        <Segmented
          options={MODE_OPTIONS}
          value={mode}
          onChange={setMode}
          ariaLabel="切换架构执行模式"
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <div className="wisp-play-bar" role="group" aria-label="选择请求生命周期阶段">
              {steps.map((s, idx) => (
                <button
                  key={s.state.phase}
                  type="button"
                  className="wisp-play-btn"
                  data-active={stepIdx === idx ? 'true' : undefined}
                  onClick={() => setStepIdx(idx)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <span className="wisp-tl-bar__hint">点击模块或底部阶段按钮切换生命线阶段</span>
        </div>
      }
      caption={caption}
    >
      <LifecycleSvg mode={mode} stepState={step.state} onActivateModule={handleModuleActivate} />
    </InteractiveFigure>
  );
}

function LifecycleSvg({
  mode,
  stepState,
  onActivateModule,
}: {
  mode: ModeKey;
  stepState: LifecycleStepState;
  onActivateModule: (mod: ModuleId) => void;
}) {
  const { hatch } = useSvgDefs();
  const isV1 = mode === 'v1';
  const activeMod = stepState.activeCol;
  const workerBubble = !isV1 && activeMod !== 'worker';

  const moduleTone = (mod: ModuleId): AnyTone => {
    if (mod === 'worker' && workerBubble) return 'error';
    if (activeMod === mod) return mod === 'api' ? 'active' : 'done';
    return 'neutral';
  };

  const packetPos = (() => {
    switch (stepState.packetBridge) {
      case 'ipc_fwd':
        return { x: 226, y: 98, tone: 'active' as AnyTone, labelY: 74 };
      case 'shm_fwd':
        return { x: 474, y: 98, tone: 'done' as AnyTone, labelY: 74 };
      case 'shm_ret':
        return { x: 474, y: 146, tone: 'done' as AnyTone, labelY: 170 };
      case 'ipc_ret':
        return { x: 226, y: 146, tone: 'active' as AnyTone, labelY: 170 };
      default:
        return null;
    }
  })();

  const modBox = (
    mod: ModuleId,
    x: number,
    titleText: string,
    topTex: string,
    subTex: string,
    ariaLabel: string,
  ) => {
    const tone = moduleTone(mod);
    const isSelected = activeMod === mod;
    const isHatched = mod === 'worker' && workerBubble;

    return (
      <InteractiveCell
        label={ariaLabel}
        active={isSelected}
        onActivate={() => onActivateModule(mod)}
      >
        <rect
          x={x}
          y={54}
          width={172}
          height={126}
          rx={4}
          fill={isHatched ? hatch('error') : isSelected ? toneFillVar(tone) : 'var(--wisp-surface)'}
          stroke={isSelected ? 'var(--wisp-accent)' : toneStrokeVar(tone)}
          strokeWidth={isSelected ? 2 : 1.2}
        />
        <text
          x={x + 86}
          y={84}
          textAnchor="middle"
          className="wisp-svg-title"
          fill={toneStrokeVar(tone)}
        >
          {titleText}
        </text>
        <SvgTex
          x={x + 86}
          y={116}
          width={156}
          height={24}
          tex={topTex}
          tone={isSelected || isHatched ? tone : undefined}
        />
        <SvgTex
          x={x + 86}
          y={148}
          width={156}
          height={24}
          text={subTex}
          muted={!isSelected && !isHatched}
        />
      </InteractiveCell>
    );
  };

  return (
    <SvgStage width={700} height={300} ariaLabel="vLLM V1 三层进程架构与请求包跨进程流动交互画布">
      <SvgLegend
        x={16}
        y={10}
        itemGap={176}
        items={[
          { label: '前端分词与 ZMQ IPC', tone: 'active' },
          { label: '调度与 GPU 执行', tone: 'done' },
          { label: '串行等待 GPU 空泡', tone: 'error', hatched: true },
        ]}
      />

      {modBox(
        'api',
        16,
        'APIServer',
        stepState.phase === 'stream'
          ? 'T_{\\text{detok}} = 2\\text{ ms}'
          : 'T_{\\text{tok}} = 3\\text{ ms}',
        isV1 ? 'AsyncLLM · 非阻塞' : '单进程阻塞主循环',
        'APIServer 前端进程模块',
      )}

      {/* Bridge 1: APIServer <-> EngineCore */}
      <FlowPath
        d="M 192 98 L 260 98"
        tone="active"
        active={stepState.packetBridge === 'ipc_fwd' || isV1}
        flow={stepState.packetBridge === 'ipc_fwd'}
        dashed={!isV1}
        strokeWidth={1.8}
      />
      <FlowPath
        d="M 260 146 L 192 146"
        tone="active"
        active={stepState.packetBridge === 'ipc_ret' || isV1}
        flow={stepState.packetBridge === 'ipc_ret'}
        dashed={!isV1}
        strokeWidth={1.8}
      />
      <text
        x={226}
        y={126}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill={toneStrokeVar('active')}
      >
        {isV1 ? 'ZMQ IPC' : '同进程'}
      </text>

      {modBox(
        'core',
        264,
        'EngineCore',
        'T_{\\text{sched}} = 1\\text{ ms}',
        isV1 ? '分配块 $B_1$ · 预算 $-4$' : '串行调度等待回读',
        'EngineCore 调度与块管理模块',
      )}

      {/* Bridge 2: EngineCore <-> Worker */}
      <FlowPath
        d="M 440 98 L 508 98"
        tone="done"
        active={stepState.packetBridge === 'shm_fwd' || activeMod === 'worker'}
        flow={stepState.packetBridge === 'shm_fwd'}
        strokeWidth={1.8}
      />
      <FlowPath
        d="M 508 146 L 440 146"
        tone="done"
        active={stepState.packetBridge === 'shm_ret' || stepState.phase === 'stream'}
        flow={stepState.packetBridge === 'shm_ret'}
        strokeWidth={1.8}
      />
      <text
        x={474}
        y={126}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill={toneStrokeVar('done')}
      >
        shm_mq
      </text>

      {modBox(
        'worker',
        512,
        'Worker',
        workerBubble ? '\\text{GPU 空转}\\;6\\text{ ms}' : 'T_{\\text{gpu}} = 8\\text{ ms}',
        workerBubble ? '等待串行 CPU 阻塞' : '分片 $50.625\\text{ GiB}$',
        'Worker GPU 执行模块',
      )}

      {/* Moving packet along active FlowPath */}
      {packetPos && stepState.packetTex && (
        <g pointerEvents="none">
          <circle
            cx={packetPos.x}
            cy={packetPos.y}
            r={7}
            fill={toneFillVar(packetPos.tone)}
            stroke={toneStrokeVar(packetPos.tone)}
            strokeWidth={1.8}
          />
          <SvgTex
            x={packetPos.x}
            y={packetPos.labelY}
            width={72}
            height={22}
            tex={stepState.packetTex}
            tone={packetPos.tone}
            size={12}
          />
        </g>
      )}

      {/* Stage equation rendered via real KaTeX */}
      <SvgTex
        x={350}
        y={214}
        width={650}
        height={28}
        tex={stepState.formulaTex}
        tone={stepState.tone}
        size={13}
      />

      {/* Compact VisualBar comparison */}
      <VisualBar
        x={16}
        y={254}
        labelWidth={84}
        maxWidth={150}
        ratio={isV1 ? 8 / 14 : 1}
        label="单步周期"
        valueText={isV1 ? '8 ms (重叠)' : '14 ms (串行)'}
        tone={isV1 ? 'done' : 'error'}
      />
      <VisualBar
        x={368}
        y={254}
        labelWidth={84}
        maxWidth={150}
        ratio={isV1 ? 0 : 6 / 14}
        label="GPU 停顿"
        valueText={isV1 ? '0 ms (零气泡)' : '6 ms (42.9%)'}
        tone={isV1 ? 'done' : 'error'}
        hatched={!isV1}
      />
    </SvgStage>
  );
}
