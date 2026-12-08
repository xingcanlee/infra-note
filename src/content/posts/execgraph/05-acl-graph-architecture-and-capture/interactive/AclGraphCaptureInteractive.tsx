import { useRef, useState } from 'react';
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
  usePhaseSequence,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type AclStage = 'capture' | 'first_replay' | 'steady_replay';
const ACL_STAGES: readonly AclStage[] = ['capture', 'first_replay', 'steady_replay'];
export type AclLayerFilter = 'all' | 'vllm_ascend' | 'torch_npu' | 'cann';
export type AclCompId =
  'manager' | 'npugraph' | 'modelri' | 'session' | 'capmodel' | 'logicsq' | 'sqcqpool';

interface CompSpec {
  id: AclCompId;
  name: string;
  layer: Exclude<AclLayerFilter, 'all'>;
  layerTag: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const COMPONENTS: readonly CompSpec[] = [
  {
    id: 'manager',
    name: 'ModelAclGraphManager',
    layer: 'vllm_ascend',
    layerTag: 'vllm',
    x: 16,
    y: 46,
    w: 222,
    h: 56,
  },
  {
    id: 'npugraph',
    name: 'NPUGraph',
    layer: 'torch_npu',
    layerTag: 'torch_npu',
    x: 256,
    y: 46,
    w: 200,
    h: 56,
  },
  {
    id: 'modelri',
    name: 'ModelRiApi',
    layer: 'cann',
    layerTag: 'cann C API',
    x: 474,
    y: 46,
    w: 210,
    h: 56,
  },
  {
    id: 'session',
    name: 'CaptureSession',
    layer: 'cann',
    layerTag: 'cann-runtime 会话',
    x: 16,
    y: 130,
    w: 280,
    h: 56,
  },
  {
    id: 'capmodel',
    name: 'CaptureModel (aclmdlRI)',
    layer: 'cann',
    layerTag: 'cann-runtime 模型实例',
    x: 352,
    y: 130,
    w: 332,
    h: 56,
  },
  {
    id: 'logicsq',
    name: 'LogicSq',
    layer: 'cann',
    layerTag: 'Software SQ 队列',
    x: 16,
    y: 216,
    w: 320,
    h: 56,
  },
  {
    id: 'sqcqpool',
    name: 'DeviceSqCqPool (上限 1024)',
    layer: 'cann',
    layerTag: '物理 SQ/CQ 池',
    x: 364,
    y: 216,
    w: 320,
    h: 56,
  },
];

function getCompState(
  id: AclCompId,
  stage: AclStage,
): {
  sub: string;
  tone: AnyTone;
  active: boolean;
  hatched?: boolean;
  note: string;
  tex: string;
} {
  if (stage === 'capture') {
    switch (id) {
      case 'manager':
        return {
          sub: 'global_pool 降序 + weak_ref',
          tone: 'active',
          active: true,
          note: 'ModelAclGraphManager 按分桶降序捕获，退出后立即对工作区与输出执行弱引用释放。',
          tex: '\\text{weak\\_ref\\_tensors}(\\text{out})',
        };
      case 'npugraph':
        return {
          sub: '私有池接管 · capture_begin',
          tone: 'active',
          active: true,
          note: 'NPUGraph 同时将设备与 Pinned Memory 分配器路由至私有 mempool_id_，并 markCaptureBegin。',
          tex: '\\text{beginAllocateToPool}(\\text{id})',
        };
      case 'modelri':
        return {
          sub: 'RICaptureBegin / End',
          tone: 'active',
          active: true,
          note: 'C 接口入口把 Python 捕获上下文转发到 CANN CaptureSession。',
          tex: '\\text{aclmdlRICaptureBegin/End}',
        };
      case 'session':
        return {
          sub: '建影子流 · CheckCaptureValidity',
          tone: 'active',
          active: true,
          note: 'CaptureSession 创建带软件 SQ 的影子模型流并重定向用户流，EndCapture 时核验 Fork-Join 闭合。',
          tex: '\\text{SetSoftwareSqEnable}()',
        };
      case 'capmodel':
        return {
          sub: 'D2D 备份 comm.args · BuildLogicSqs',
          tone: 'highlight',
          active: true,
          note: 'CaptureModel 通过 CopyTaskArgsDeviceBuffer 做同步 D2D 持久备份，防止图外算子覆写暂存区。',
          tex: '\\text{argsDeviceBufferBackups\\_}',
        };
      case 'logicsq':
        return {
          sub: 'hostSqeAddr_ 驻留 Host · rtsqId_=MAX',
          tone: 'done',
          active: true,
          note: 'BuildLogicSqs 将 64 B SQE 归档至 Host 内存并建立双向索引表，随后释放原流 sqeBuffer_。',
          tex: '\\text{rtsqId\\_}=\\text{UINT16\\_MAX}',
        };
      case 'sqcqpool':
        return {
          sub: '0 / 1024 组 · 捕获不占物理通道',
          tone: 'neutral',
          active: false,
          hatched: true,
          note: 'Capture 阶段完全不向 DeviceSqCqPool 申请物理 SQ/CQ，避免数十个分桶耗尽 1024 硬件通道。',
          tex: '\\text{SQ/CQ} = 0 / 1024',
        };
    }
  }

  if (stage === 'first_replay') {
    switch (id) {
      case 'manager':
        return {
          sub: '路由 B=8 桶 · 校验 input_addresses',
          tone: 'active',
          active: true,
          note: 'ModelAclGraphManager 命中对应分桶条目，在调试态校验输入虚地址与捕获期完全一致。',
          tex: '\\text{entry.aclgraph.replay}()',
        };
      case 'npugraph':
        return {
          sub: 'replay_prologue() 推进种子',
          tone: 'active',
          active: true,
          note: 'NPUGraph 在图外递增设备侧 Philox 种子偏移，然后调用 aclmdlRIExecuteAsync。',
          tex: '\\text{generator\\_state.replay\\_prologue}()',
        };
      case 'modelri':
        return {
          sub: 'RIExecuteAsync(ri, stm)',
          tone: 'active',
          active: true,
          note: '首次通过 C 接口触发异步执行，进入 CaptureModel::PreModelExecute()。',
          tex: '\\text{aclmdlRIExecuteAsync}',
        };
      case 'session':
        return {
          sub: '捕获会话已闭合 (Replay 不经过)',
          tone: 'neutral',
          active: false,
          note: 'CaptureSession 的录制职责已在 CaptureEnd 时结束，重放期由 CaptureModel 直接接管。',
          tex: '\\text{Capture 阶段已闭合}',
        };
      case 'capmodel':
        return {
          sub: 'PreModelExecute -> BuildSqCq',
          tone: 'highlight',
          active: true,
          note: 'BuildSqCq 检测到 sqCqArray_ == nullptr，校验总数 <= 1024 后发起延迟硬件资源绑定。',
          tex: '\\text{sqCqArray\\_}==\\text{nullptr}',
        };
      case 'logicsq':
        return {
          sub: 'AllocDeviceSqe + StreamTaskFill',
          tone: 'active',
          active: true,
          note: '为 LogicSq 分配设备侧 SQ 显存，将 Host SQE 填入设备内存并经 SqSwitchStreamBatch 绑定 rtsqId_。',
          tex: '\\text{hostSqeAddr\\_} \\to \\text{deviceSqeAddr\\_}',
        };
      case 'sqcqpool':
        return {
          sub: 'AllocSqCq(2) 借出 2 · 2 / 1024',
          tone: 'highlight',
          active: true,
          note: '首次重放从 DeviceSqCqPool 懒借出主计算流与旁路流共 2 组物理 SQ/CQ 并分配 Notify ID。',
          tex: '\\text{AllocSqCq}(2) \\Rightarrow 2/1024',
        };
    }
  }

  switch (id) {
    case 'manager':
      return {
        sub: 'O(1) 命中分桶 · 原地覆写重放',
        tone: 'active',
        active: true,
        note: 'ModelAclGraphManager 将新步输入原地写入静态地址，随后直接触发已绑定的可执行图。',
        tex: '\\text{O(1) 分桶} \\to \\text{replay}()',
      };
    case 'npugraph':
      return {
        sub: '推进种子 -> RIExecuteAsync',
        tone: 'active',
        active: true,
        note: 'NPUGraph 维持捕获期私有 mempool_id_ 映射，直到 reset() 才随引用计数释放。',
        tex: '\\text{aclmdlRIExecuteAsync}',
      };
    case 'modelri':
      return {
        sub: 'RIExecuteAsync(ri, stm)',
        tone: 'active',
        active: true,
        note: 'C 接口直接投递执行请求，不重新分配显存或拷贝 SQE。',
        tex: '\\text{aclmdlRIExecuteAsync}',
      };
    case 'session':
      return {
        sub: '捕获会话已闭合 (Replay 不再经过)',
        tone: 'neutral',
        active: false,
        note: '稳态重放完全绕过 CaptureSession，零主机建图开销。',
        tex: '\\text{Capture 阶段已闭合}',
      };
    case 'capmodel':
      return {
        sub: '快路径 refCount_++ · 发 model exe + wait',
        tone: 'done',
        active: true,
        note: 'BuildSqCq 命中 sqCqArray_ != nullptr 快路径，仅递增 refCount_ 并在用户流下发两条控制指令。',
        tex: '\\text{refCount\\_++ (快路径)}',
      };
    case 'logicsq':
      return {
        sub: '设备 SQ 已就绪 · TS 片上并行调度',
        tone: 'done',
        active: true,
        note: 'TS 固件直接从已绑定的设备侧 SQ 拉取 1120 余个算子描述符，尾部通过 Notify 唤醒用户流。',
        tex: '\\text{TS 调度} + \\text{Notify}',
      };
    case 'sqcqpool':
      return {
        sub: '跳过 Alloc · 复用已持 2 / 1024 组',
        tone: 'done',
        active: false,
        note: '物理 SQ/CQ 已就位，稳态重放不再调用 AllocSqCq；若全卡超 1024 组则触发 LAZY 回收或报 207008。',
        tex: '\\text{复用 } 2 / 1024 \\text{ 组}',
      };
  }
}

const STAGE_DEFAULT_COMP: Record<AclStage, AclCompId> = {
  capture: 'logicsq',
  first_replay: 'sqcqpool',
  steady_replay: 'capmodel',
};

export default function AclGraphCaptureInteractive({
  title = '图 9：ACL Graph 跨三层所有权与 SQ/CQ 延迟绑定交互架构',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const figureRef = useRef<HTMLElement>(null);
  const [stage, setStage] = useState<AclStage>('first_replay');
  const [layerFilter, setLayerFilter] = useState<AclLayerFilter>('all');
  const [selComp, setSelComp] = useState<AclCompId>('sqcqpool');
  const [hoverComp, setHoverComp] = useState<AclCompId | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${stage}-${layerFilter}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const curIdx = Math.max(0, ACL_STAGES.indexOf(stage));
          const nextStage = ACL_STAGES[(curIdx + 1) % ACL_STAGES.length] ?? 'capture';
          setStage(nextStage);
          setLayerFilter('all');
          setSelComp(STAGE_DEFAULT_COMP[nextStage]);
          setHoverComp(null);
        }
      : undefined,
  });

  const activeId = hoverComp ?? selComp;
  const effBeat = hoverComp !== null ? seq.totalBeats - 1 : seq.beat;
  const activeComp = COMPONENTS.find((c) => c.id === activeId) ?? COMPONENTS[6];
  const activeState = getCompState(activeId, stage);

  const stageLabel =
    stage === 'capture'
      ? 'Capture 捕获归档'
      : stage === 'first_replay'
        ? 'First Replay 首次延迟绑定'
        : 'Subsequent Replay 稳态快路径';

  const caption = `${stageLabel}（当前组件 ${activeComp.name}）：${activeState.note}`;

  const handleLayerChange = (nextLayer: AclLayerFilter) => {
    setTourPlaying(false);
    setHoverComp(null);
    if (nextLayer === layerFilter) {
      seq.restart();
      return;
    }
    setLayerFilter(nextLayer);
    if (nextLayer !== 'all') {
      const firstMatch = COMPONENTS.find((c) => c.layer === nextLayer);
      if (firstMatch) setSelComp(firstMatch.id);
    } else {
      setSelComp(STAGE_DEFAULT_COMP[stage]);
    }
  };

  return (
    <InteractiveFigure
      title={title}
      label="ACL Graph 三层组件架构与 Capture 到 Replay 延迟绑定路径"
      figureRef={figureRef}
      demo={{
        playing: tourPlaying,
        onToggle: () => {
          setTourPlaying((prev) => {
            const next = !prev;
            if (next) seq.restart();
            return next;
          });
        },
        label: tourPlaying ? '停止跨阶段连播' : '跨阶段全程连播',
      }}
      caption={caption}
      onReset={() => {
        setTourPlaying(false);
        setStage('first_replay');
        setLayerFilter('all');
        setSelComp('sqcqpool');
        setHoverComp(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 ACL Graph 生命周期阶段"
          value={stage}
          onChange={(s) => {
            setTourPlaying(false);
            setHoverComp(null);
            setLayerFilter('all');
            setSelComp(STAGE_DEFAULT_COMP[s]);
            if (s === stage) seq.restart();
            else setStage(s);
          }}
          options={[
            { id: 'capture', label: 'Capture 捕获' },
            { id: 'first_replay', label: 'First Replay 绑定' },
            { id: 'steady_replay', label: 'Subsequent 稳态' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="按软件栈层级筛选高亮"
              value={layerFilter}
              onChange={(l) => {
                handleLayerChange(l);
              }}
              options={[
                { id: 'all', label: '全三层链路' },
                { id: 'vllm_ascend', label: 'vllm-ascend' },
                { id: 'torch_npu', label: 'torch_npu' },
                { id: 'cann', label: 'cann-runtime' },
              ]}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-play-status">
              {stage === 'capture'
                ? '物理 SQ/CQ = 0 / 1024 · Host 归档'
                : stage === 'first_replay'
                  ? '首次 AllocSqCq(2) -> 2 / 1024'
                  : '命中 refCount_++ 快路径 · 2 / 1024'}
            </span>
          </div>
        </div>
      }
    >
      <AclArchSvg
        stage={stage}
        beat={effBeat}
        layerFilter={layerFilter}
        activeId={activeId}
        activeState={activeState}
        onSelectComp={(id) => {
          setTourPlaying(false);
          setSelComp(id);
        }}
        onHoverComp={setHoverComp}
      />
    </InteractiveFigure>
  );
}

function AclArchSvg({
  stage,
  beat,
  layerFilter,
  activeId,
  activeState,
  onSelectComp,
  onHoverComp,
}: {
  stage: AclStage;
  beat: number;
  layerFilter: AclLayerFilter;
  activeId: AclCompId;
  activeState: ReturnType<typeof getCompState>;
  onSelectComp: (id: AclCompId) => void;
  onHoverComp: (id: AclCompId | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const isCapture = stage === 'capture';
  const isFirst = stage === 'first_replay';

  const compTier = (id: AclCompId) =>
    id === 'manager' || id === 'npugraph' || id === 'modelri'
      ? 0
      : id === 'session' || id === 'capmodel'
        ? 1
        : 2;

  const isCompPulsing = (id: AclCompId) => {
    if (beat === 0) return id === 'manager';
    if (beat === 1) return isCapture ? id === 'session' : id === 'capmodel';
    if (beat === 2) return isFirst ? id === 'sqcqpool' : id === 'logicsq';
    return false;
  };

  return (
    <SvgStage
      width={700}
      height={332}
      ariaLabel="ModelAclGraphManager 到 DeviceSqCqPool 跨三层架构与延迟绑定路径画布"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={122}
        items={[
          { label: '活跃调用路径', tone: 'active' },
          { label: '就绪 / Host 归档', tone: 'done' },
          { label: '延迟分配 / 备份', tone: 'highlight', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={255}
        anchor="end"
        size={11.5}
        tone={isCapture ? 'done' : isFirst ? 'highlight' : 'active'}
        tex={
          isCapture
            ? '\\text{SQ/CQ}=0/1024,\\; \\text{rtsqId}=\\text{MAX}'
            : isFirst
              ? '\\text{BuildSqCq} \\to \\text{AllocSqCq}(2)'
              : '\\text{sqCqArray}\\neq\\text{null} \\Rightarrow \\text{refCount++}'
        }
      />

      {/* Top Layer FlowPaths: Manager -> NPUGraph -> ModelRiApi */}
      <FlowPath d="M 238 74 L 256 74" tone="active" flow strokeWidth={1.8} />
      <FlowPath d="M 456 74 L 474 74" tone="active" flow strokeWidth={1.8} />

      {/* ModelRiApi down to CaptureSession (capture) or directly to CaptureModel (replay) */}
      <FlowPath
        d="M 579 102 C 579 118, 156 112, 156 130"
        tone={isCapture && beat >= 1 ? 'active' : 'neutral'}
        active={isCapture && beat >= 1}
        dimmed={!isCapture || beat < 1}
        dashed={!isCapture || beat < 1}
        flow={isCapture && beat >= 1}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 296 158 L 352 158"
        tone={isCapture && beat >= 1 ? 'active' : 'neutral'}
        active={isCapture && beat >= 1}
        dimmed={!isCapture || beat < 1}
        dashed={!isCapture || beat < 1}
        flow={isCapture && beat >= 1}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 579 102 L 579 130"
        tone={!isCapture && beat >= 1 ? 'active' : 'neutral'}
        active={!isCapture && beat >= 1}
        dimmed={isCapture || beat < 1}
        dashed={isCapture || beat < 1}
        flow={!isCapture && beat >= 1}
        strokeWidth={1.8}
      />

      {/* CaptureModel down to LogicSq and DeviceSqCqPool */}
      <FlowPath
        d="M 436 186 C 436 202, 176 200, 176 216"
        tone={beat < 2 ? 'neutral' : stage === 'steady_replay' ? 'done' : 'active'}
        active={beat >= 2}
        dimmed={beat < 2}
        dashed={beat < 2}
        flow={beat >= 2}
        strokeWidth={1.8}
      />
      <FlowPath
        d="M 548 186 L 548 216"
        tone={isFirst && beat >= 2 ? 'highlight' : 'neutral'}
        active={isFirst && beat >= 2}
        dimmed={!isFirst || beat < 2}
        dashed={!isFirst || beat < 2}
        flow={isFirst && beat >= 2}
        strokeWidth={1.8}
      />

      {/* LogicSq <-> DeviceSqCqPool binding edge */}
      <FlowPath
        d="M 336 244 L 364 244"
        tone={
          beat < 2
            ? 'neutral'
            : isFirst
              ? 'highlight'
              : stage === 'steady_replay'
                ? 'done'
                : 'neutral'
        }
        active={!isCapture && beat >= 2}
        dimmed={isCapture || beat < 2}
        dashed={isCapture || beat < 2}
        flow={isFirst && beat >= 2}
        arrowStart={isFirst && beat >= 2}
        strokeWidth={1.7}
      />

      {/* All 7 Interactive Architecture Components */}
      {COMPONENTS.map((comp) => {
        const st = getCompState(comp.id, stage);
        const isSel = comp.id === activeId;
        const layerDimmed = layerFilter !== 'all' && comp.layer !== layerFilter;
        const tierReady = beat >= compTier(comp.id);
        const boxOpacity = layerDimmed ? 0.35 : !tierReady ? 0.42 : st.active || isSel ? 1 : 0.62;
        const pulse = isCompPulsing(comp.id);

        return (
          <g key={comp.id} opacity={boxOpacity} className="wisp-svg-fade">
            <InteractiveCell
              label={`组件 ${comp.name}`}
              active={isSel}
              onActivate={() => onSelectComp(comp.id)}
              onHover={(h) => onHoverComp(h ? comp.id : null)}
            >
              {pulse && (
                <rect
                  x={comp.x - 3}
                  y={comp.y - 3}
                  width={comp.w + 6}
                  height={comp.h + 6}
                  rx={6}
                  fill="none"
                  stroke={toneStrokeVar(st.tone)}
                  strokeWidth={2}
                  className="wisp-svg-pulse"
                  pointerEvents="none"
                />
              )}
              <rect
                x={comp.x}
                y={comp.y}
                width={comp.w}
                height={comp.h}
                rx={4}
                fill={st.hatched ? hatch(st.tone) : toneFillVar(st.tone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(st.tone)}
                strokeWidth={isSel ? 2.3 : 1.25}
                strokeDasharray={!st.active ? '4 2' : undefined}
              />
              <text x={comp.x + 10} y={comp.y + 20} className="wisp-svg-mono" fill="var(--wisp-fg)">
                {comp.name}
              </text>
              <text
                x={comp.x + comp.w - 10}
                y={comp.y + 19}
                textAnchor="end"
                className="wisp-svg-note"
              >
                {comp.layerTag}
              </text>
              <text
                x={comp.x + 10}
                y={comp.y + 41}
                className="wisp-svg-lbl"
                fill={toneStrokeVar(st.tone)}
              >
                {st.sub}
              </text>
            </InteractiveCell>
          </g>
        );
      })}

      {/* Bottom Resource Occupancy & Selected Component Detail */}
      <line x1={16} y1={286} x2={684} y2={286} stroke="var(--wisp-border)" strokeWidth={1} />
      <g className="wisp-svg-fade" opacity={beat === 0 ? 0.45 : 1}>
        <VisualBar
          x={16}
          y={298}
          labelWidth={118}
          maxWidth={210}
          height={14}
          ratio={isCapture ? 0 : 0.14}
          label="物理 SQ/CQ 占用"
          valueText={isCapture ? '0 / 1024 组' : '2 / 1024 组 (主+副流)'}
          tone={isCapture ? 'done' : isFirst ? 'highlight' : 'done'}
        />
        <SvgTex
          x={684}
          y={305}
          width={235}
          anchor="end"
          size={11.5}
          tone={activeState.tone}
          tex={activeState.tex}
        />
      </g>
    </SvgStage>
  );
}
