import { useRef, useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
  InteractiveFigure,
  Segmented,
  SvgLegend,
  SvgStage,
  SvgTex,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  usePhaseSequence,
  type AnyTone,
} from '@/interactive/kit';

export type KvTransferMode = 'pull' | 'push';

export interface DpKvPhaseSpec {
  id: number;
  label: string;
}

const PHASES: readonly DpKvPhaseSpec[] = [
  { id: 0, label: 'P 计算完成' },
  { id: 1, label: 'PUSH_REG / 握手' },
  { id: 2, label: 'RDMA 传输' },
  { id: 3, label: '计数器归零释放' },
];

export interface DpKvStepState {
  mode: KvTransferMode;
  phase: number;
  formulaTex: string;
}

export function buildDpKvTransferSteps(): Step<DpKvStepState>[] {
  assertMaxHues(['active', 'done', 'highlight']);
  return [
    {
      label: 'P 计算完成',
      state: {
        mode: 'pull',
        phase: 0,
        formulaTex:
          '$\\text{delay\\_free}=\\text{True},\\;\\text{P\\_ref}=1,\\;\\text{Agg\\_cnt}=2$',
      },
      caption: 'P 端算完退出 running 队列却锁定物理块，Agg 计数器初始化为 2。',
    },
    {
      label: '握手换址',
      state: {
        mode: 'push',
        phase: 1,
        formulaTex: '$\\text{PUSH\\_REG}:\\;D[d_0,d_1] \\to P,\\;\\text{Agg\\_cnt}=2$',
      },
      caption: 'D 端分配目标块并挂入等待队列，Push 模式下行预发 PUSH_REG 注册地址。',
    },
    {
      label: '异步传输中',
      state: {
        mode: 'pull',
        phase: 2,
        formulaTex: '$\\text{Rank}_0\\text{ 完成} \\Rightarrow \\text{Agg\\_cnt}: 2 \\to 1 > 0$',
      },
      caption: 'Rank 0 先完成传输使计数降至 1，因 Rank 1 仍在途，屏障阻止提前释放 P 块。',
    },
    {
      label: '归零释放',
      state: {
        mode: 'pull',
        phase: 3,
        formulaTex:
          '$\\text{Rank}_1\\text{ 完成} \\Rightarrow \\text{Agg\\_cnt}=0 \\Rightarrow \\text{P\\_ref}=0$',
      },
      caption: '全卡到齐使计数器归零，P 端正式调用 _free_blocks 回收块，D 端晋升解码。',
    },
  ];
}

function RankCard({
  x,
  y,
  title,
  blocksText,
  refCnt,
  statusText,
  tone,
  dimmed = false,
  pulse = false,
}: {
  x: number;
  y: number;
  title: string;
  blocksText: string;
  refCnt: number;
  statusText: string;
  tone: AnyTone;
  dimmed?: boolean;
  pulse?: boolean;
}) {
  return (
    <g className="wisp-svg-fade" opacity={dimmed ? 0.42 : 1}>
      {pulse && (
        <rect
          x={x - 3}
          y={y - 3}
          width={196}
          height={72}
          rx={5}
          fill="none"
          stroke={toneStrokeVar(tone)}
          strokeWidth={1.9}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={x}
        y={y}
        width={190}
        height={66}
        rx={4}
        fill={toneFillVar(tone)}
        stroke={toneStrokeVar(tone)}
        strokeWidth={1.35}
      />
      <text x={x + 10} y={y + 18} className="wisp-svg-mono" fill={toneStrokeVar(tone)}>
        {title}
      </text>
      <SvgTex
        x={x + 180}
        y={y + 16}
        width={82}
        height={18}
        anchor="end"
        size={11}
        tone={tone}
        tex={`\\text{ref}=${refCnt}`}
      />
      <text x={x + 10} y={y + 38} className="wisp-svg-mono" fill="var(--wisp-fg)">
        {blocksText}
      </text>
      <text x={x + 10} y={y + 55} className="wisp-svg-note" fill={toneStrokeVar(tone)}>
        {statusText}
      </text>
    </g>
  );
}

function DpKvStage({ mode, phase, beat }: { mode: KvTransferMode; phase: number; beat: number }) {
  const isPull = mode === 'pull';
  const pRef = phase < 3 ? 1 : 0;
  const dRef = phase >= 1 ? 1 : 0;
  const aggPending = phase < 2 ? 2 : phase === 2 ? 1 : 0;

  const pTone: AnyTone = phase < 3 ? 'active' : 'neutral';
  const dTone0: AnyTone = phase >= 2 ? 'done' : phase === 1 ? 'highlight' : 'neutral';
  const dTone1: AnyTone = phase === 3 ? 'done' : phase >= 1 ? 'highlight' : 'neutral';
  const aggTone: AnyTone = aggPending === 0 ? 'done' : 'highlight';

  const pStatus0 =
    phase < 2
      ? 'Prefill 锁定 [b4,b5]'
      : phase === 2
        ? 'Rank 0 读完，因屏障仍锁定'
        : '已回收 [b4,b5] 回空闲池';
  const pStatus1 =
    phase < 2
      ? 'Prefill 锁定 [b4,b5]'
      : phase === 2
        ? isPull
          ? '被 D Rank 1 NIXL READ 中'
          : 'nixl-push-writer 写入中'
        : '已回收 [b4,b5] 回空闲池';

  const dStatus0 =
    phase === 0
      ? '尚未分配目标槽'
      : phase === 1
        ? '已配块，WAITING_FOR_REMOTE_KVS'
        : phase === 2
          ? 'KV 已到位，等 Rank 1 对齐'
          : '晋升 Decode RUNNING';
  const dStatus1 =
    phase === 0
      ? '尚未分配目标槽'
      : phase === 1
        ? '已配块，WAITING_FOR_REMOTE_KVS'
        : phase === 2
          ? isPull
            ? '发起 NIXL READ 拉取中'
            : '接收 NIXL WRITE 写入中'
          : '晋升 Decode RUNNING';

  const aggTex =
    phase < 2
      ? '\\text{pending} = 2'
      : phase === 2
        ? '\\text{pending}:\\; 2 \\to 1'
        : '\\text{pending}:\\; 1 \\to 0';

  const bottomTex = isPull
    ? phase === 0
      ? '\\text{Pull}:\\; P \\text{ 设 } \\text{delay\\_free}=\\text{True},\\;\\text{维持 } \\text{has\\_requests}=\\text{True}'
      : phase === 1
        ? '\\text{Pull}:\\; D \\xrightarrow{\\text{zmq.REQ}} P \\text{ 获取基址与 } 30\\text{s 租约}'
        : phase === 2
          ? '\\text{Pull}:\\; \\text{Rank}_0\\text{ 完 }(\\text{cnt}=1) \\land \\text{Rank}_1\\text{ 在途} \\Rightarrow \\text{P 块续锁}'
          : '\\text{Pull}:\\; \\text{Agg\\_cnt}=0 \\Rightarrow P\\;\\text{\\_free\\_blocks}(r_1),\\; D\\text{ 晋升解码}'
    : phase === 0
      ? '\\text{Push}:\\; P \\text{ 完成计算并锁定 } [b_4,b_5],\\;\\text{等待 } \\text{PUSH\\_REG}'
      : phase === 1
        ? '\\text{Push}:\\; D \\xrightarrow{\\text{PUSH\\_REG}} P \\text{ 预注册 } [d_0,d_1] \\text{ 接收地址}'
        : phase === 2
          ? '\\text{Push}:\\; \\text{nixl-push-writer} \\text{ 直写 } \\text{Rank}_0\\text{ 完 }(\\text{cnt}=1),\\;\\text{Rank}_1\\text{ 在途}'
          : '\\text{Push}:\\; \\text{Agg\\_cnt}=0 \\Rightarrow P \\text{ 早释物理块},\\; D \\text{ 晋升解码}';

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="Pull 与 Push 模式 PD 分离 KV 传输及 KVOutputAggregator 计数器释放交互舞台"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={114}
        items={[
          { label: 'P 端锁块与传出', tone: 'active' },
          { label: 'D 端就绪与晋升', tone: 'done' },
          { label: '握手 / 聚合屏障', tone: 'highlight' },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={210}
        anchor="end"
        size={11.5}
        tone={aggTone}
        tex={`\\text{Agg\\_cnt}=${aggPending}/2,\\;\\text{P\\_ref}=${pRef}`}
      />

      {/* Column Headers */}
      <text
        x={111}
        y={44}
        textAnchor="middle"
        className="wisp-svg-title"
        fill={toneStrokeVar('active')}
      >
        P 实例 (Producer · TP=2)
      </text>
      <text
        x={589}
        y={44}
        textAnchor="middle"
        className="wisp-svg-title"
        fill={toneStrokeVar('done')}
      >
        D 实例 (Consumer · TP=2)
      </text>

      {/* P Ranks */}
      <RankCard
        x={16}
        y={56}
        title="P Rank 0"
        blocksText="KV: [b4, b5]"
        refCnt={pRef}
        statusText={pStatus0}
        tone={pTone}
        dimmed={phase === 3 && beat < 1}
        pulse={beat === 0 && (phase === 0 || phase === 2)}
      />
      <RankCard
        x={16}
        y={140}
        title="P Rank 1"
        blocksText="KV: [b4, b5]"
        refCnt={pRef}
        statusText={pStatus1}
        tone={pTone}
        dimmed={phase === 3 && beat < 1}
        pulse={beat === 0 && (phase === 0 || phase === 2)}
      />

      {/* P Scheduler State Pill */}
      <g className="wisp-svg-fade" opacity={phase === 3 && beat < 3 ? 0.55 : 1}>
        {phase === 3 && beat === 3 && (
          <rect
            x={13}
            y={221}
            width={196}
            height={38}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('done')}
            strokeWidth={1.8}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={16}
          y={224}
          width={190}
          height={32}
          rx={4}
          fill={phase < 3 ? toneFillVar('highlight') : toneFillVar('neutral')}
          stroke={phase < 3 ? toneStrokeVar('highlight') : toneStrokeVar('neutral')}
          strokeWidth={1.2}
        />
        <text
          x={111}
          y={244}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={phase < 3 ? toneStrokeVar('highlight') : 'var(--wisp-muted)'}
        >
          {phase < 3
            ? isPull
              ? 'P Sched: delay_free=True'
              : 'P Sched: pending_push'
            : 'P Sched: _free_blocks()'}
        </text>
      </g>

      {/* D Ranks */}
      <RankCard
        x={494}
        y={56}
        title="D Rank 0"
        blocksText="KV: [d0, d1]"
        refCnt={dRef}
        statusText={dStatus0}
        tone={dTone0}
        dimmed={phase === 0 || (phase === 1 && beat < 2)}
        pulse={(beat === 0 && phase === 1) || (beat === 2 && (phase === 1 || phase === 2))}
      />
      <RankCard
        x={494}
        y={140}
        title="D Rank 1"
        blocksText="KV: [d0, d1]"
        refCnt={dRef}
        statusText={dStatus1}
        tone={dTone1}
        dimmed={phase === 0 || (phase === 1 && beat < 2)}
        pulse={(beat === 0 && (phase === 1 || phase === 3)) || (beat === 2 && phase === 1)}
      />

      {/* D Scheduler State Pill */}
      <g
        className="wisp-svg-fade"
        opacity={phase === 0 ? 0.55 : phase === 3 && beat < 3 ? 0.65 : 1}
      >
        {phase === 3 && beat === 3 && (
          <rect
            x={491}
            y={221}
            width={196}
            height={38}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('done')}
            strokeWidth={1.8}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={494}
          y={224}
          width={190}
          height={32}
          rx={4}
          fill={
            phase === 3
              ? toneFillVar('done')
              : phase >= 1
                ? toneFillVar('highlight')
                : 'var(--wisp-surface)'
          }
          stroke={
            phase === 3
              ? toneStrokeVar('done')
              : phase >= 1
                ? toneStrokeVar('highlight')
                : 'var(--wisp-border)'
          }
          strokeWidth={1.2}
        />
        <text
          x={589}
          y={244}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={
            phase === 3
              ? toneStrokeVar('done')
              : phase >= 1
                ? toneStrokeVar('highlight')
                : 'var(--wisp-muted)'
          }
        >
          {phase === 0
            ? 'D Sched: 待入队'
            : phase < 3
              ? 'WAITING_FOR_REMOTE_KVS'
              : 'D Sched: 晋升 Decode'}
        </text>
      </g>

      {/* Center Control Handshake Path (D -> P) */}
      <text
        x={350}
        y={56}
        textAnchor="middle"
        className="wisp-svg-note"
        fill={phase === 1 && beat >= 1 ? toneStrokeVar('highlight') : 'var(--wisp-muted)'}
      >
        {isPull ? 'zmq.REQ/ROUTER 握手 + 30s 租约' : 'PUSH_REG 预注册目标 [d0,d1]'}
      </text>
      <FlowPath
        d="M 492 67 L 208 67"
        tone="highlight"
        active={phase > 1 || (phase === 1 && beat >= 1)}
        dimmed={phase === 0 || (phase === 1 && beat === 0)}
        flow={phase === 1 && beat >= 1}
        dashed={phase !== 1 || beat === 0}
        strokeWidth={phase === 1 && beat >= 1 ? 2.1 : 1.3}
      />

      {/* Center RDMA Data Path 0 (P Rank 0 -> D Rank 0) */}
      <text
        x={350}
        y={96}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill={phase > 2 || (phase === 2 && beat >= 1) ? toneStrokeVar('done') : 'var(--wisp-muted)'}
      >
        {phase < 2
          ? isPull
            ? 'Rank 0: 待 NIXL READ'
            : 'Rank 0: 待 NIXL WRITE'
          : 'Rank 0 传输完成 (cnt -1)'}
      </text>
      <FlowPath
        d="M 208 106 L 492 106"
        tone={phase > 2 || (phase === 2 && beat >= 1) ? 'done' : 'neutral'}
        active={phase > 2 || (phase === 2 && beat >= 1)}
        dimmed={phase < 2 || (phase === 2 && beat === 0)}
        flow={phase === 2 && beat === 1}
        dashed={phase < 2 || (phase === 2 && beat === 0)}
        strokeWidth={phase > 2 || (phase === 2 && beat >= 1) ? 2.0 : 1.2}
      />

      {/* Center RDMA Data Path 1 (P Rank 1 -> D Rank 1) */}
      <text
        x={350}
        y={166}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill={
          phase === 2 && beat >= 1
            ? toneStrokeVar('active')
            : phase === 3 && beat >= 1
              ? toneStrokeVar('done')
              : 'var(--wisp-muted)'
        }
      >
        {phase < 2
          ? isPull
            ? 'Rank 1: 待 NIXL READ'
            : 'Rank 1: 待 NIXL WRITE'
          : phase === 2
            ? isPull
              ? 'Rank 1: NIXL READ 传输中'
              : 'Rank 1: NIXL WRITE 传输中'
            : 'Rank 1 传输完成 (cnt -1)'}
      </text>
      <FlowPath
        d="M 208 176 L 492 176"
        tone={phase === 3 && beat >= 1 ? 'done' : phase === 2 && beat >= 1 ? 'active' : 'neutral'}
        active={(phase === 2 || phase === 3) && beat >= 1}
        dimmed={phase < 2 || beat === 0}
        flow={(phase === 2 || phase === 3) && beat >= 1}
        dashed={phase < 2 || beat === 0}
        speed="fast"
        strokeWidth={phase >= 2 && beat >= 1 ? 2.1 : 1.2}
      />

      {/* Signals from Ranks down into KVOutputAggregator */}
      <line
        x1={322}
        y1={106}
        x2={322}
        y2={212}
        stroke={
          phase > 2 || (phase === 2 && beat >= 2) ? toneStrokeVar('done') : 'var(--wisp-border)'
        }
        strokeWidth={phase > 2 || (phase === 2 && beat >= 2) ? 1.4 : 1}
        strokeDasharray={phase > 2 || (phase === 2 && beat >= 2) ? undefined : '3 3'}
      />
      <line
        x1={378}
        y1={176}
        x2={378}
        y2={212}
        stroke={phase === 3 && beat >= 1 ? toneStrokeVar('done') : 'var(--wisp-border)'}
        strokeWidth={phase === 3 && beat >= 1 ? 1.4 : 1}
        strokeDasharray={phase === 3 && beat >= 1 ? undefined : '3 3'}
      />

      {/* KVOutputAggregator Barrier Card */}
      <g className="wisp-svg-fade" opacity={phase === 0 && beat === 0 ? 0.45 : 1}>
        {((phase === 0 && beat >= 1) ||
          (phase === 2 && beat === 2) ||
          (phase === 3 && beat === 1)) && (
          <rect
            x={247}
            y={209}
            width={206}
            height={66}
            rx={5}
            fill="none"
            stroke={toneStrokeVar(aggTone)}
            strokeWidth={1.9}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={250}
          y={212}
          width={200}
          height={60}
          rx={4}
          fill={toneFillVar(aggTone)}
          stroke={toneStrokeVar(aggTone)}
          strokeWidth={aggPending === 0 ? 2.0 : 1.4}
        />
        <text
          x={350}
          y={229}
          textAnchor="middle"
          className="wisp-svg-mono"
          fill={toneStrokeVar(aggTone)}
        >
          KVOutputAggregator
        </text>
        <SvgTex x={350} y={247} width={180} size={11.5} tone={aggTone} tex={aggTex} />
        <text
          x={350}
          y={264}
          textAnchor="middle"
          className="wisp-svg-note"
          fill={toneStrokeVar(aggTone)}
        >
          {aggPending > 0 ? 'cnt > 0: 阻止提前释放 P 块' : 'cnt = 0: 通知两侧放行'}
        </text>
      </g>

      {/* Release / Promotion Arrows from Aggregator to P & D Schedulers */}
      <FlowPath
        d="M 250 240 L 208 240"
        tone={phase === 3 && beat >= 2 ? 'done' : 'highlight'}
        active={phase === 3 && beat >= 2}
        dimmed={phase < 3 || beat < 2}
        flow={phase === 3 && beat >= 2}
        dashed={phase < 3 || beat < 2}
        strokeWidth={phase === 3 && beat >= 2 ? 2.0 : 1.1}
      />
      <FlowPath
        d="M 450 240 L 492 240"
        tone={phase === 3 && beat >= 2 ? 'done' : 'highlight'}
        active={phase === 3 && beat >= 2}
        dimmed={phase < 3 || beat < 2}
        flow={phase === 3 && beat >= 2}
        dashed={phase < 3 || beat < 2}
        strokeWidth={phase === 3 && beat >= 2 ? 2.0 : 1.1}
      />

      {/* Bottom Formula Summary */}
      <line x1={16} y1={288} x2={684} y2={288} stroke="var(--wisp-border)" strokeWidth={0.8} />
      <g className="wisp-svg-fade" opacity={beat === 0 ? 0.35 : 1}>
        <SvgTex x={350} y={304} width={660} size={11.5} tex={bottomTex} />
      </g>
    </SvgStage>
  );
}

export function DpKvTransferInteractive({
  title = '图 10：Pull 与 Push 模式 KV 传输及 KVOutputAggregator 释放交互图解',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<KvTransferMode>('pull');
  const [phase, setPhase] = useState<number>(2);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${mode}-${phase}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          setPhase((prev) => (prev + 1) % PHASES.length);
        }
      : undefined,
  });

  const isPull = mode === 'pull';
  const captionByPhase = [
    `P 端完成 Prefill 后将请求移出计算队列，但保留在 requests 字典中锁定物理块（$\\text{ref\\_cnt}=1$），并将 $\\text{KVOutputAggregator}$ 预期完成数设为 $2$。`,
    isPull
      ? 'Pull 模式下 D 端先分配目标块并挂起请求，随后通过握手通道向 P 端换取远端内存基址与 30 秒初始租约。'
      : 'Push 模式下 D 端分配目标块后立即主动发送 PUSH_REG，把接收地址描述符预注册给 P 端后台写线程。',
    isPull
      ? 'D 端发起 NIXL READ 拉取 KV 块；Rank 0 先完成使聚合计数器从 2 降至 1，因 Rank 1 仍在读取，屏障阻止 P 端释放共享块。'
      : 'P 端 nixl-push-writer 线程发起 NIXL WRITE 直写 D 端显存；Rank 0 先完成使计数降至 1，P 端仍维持在途写保护。',
    isPull
      ? 'Rank 1 完成读取后，KVOutputAggregator 计数器归零并上报调度器，P 端调用 _free_blocks 归还物理块，D 端晋升进入解码。'
      : 'Rank 1 完成写入后聚合计数器归零，P 端无须等待 D 端回执排队即可尽早释放物理块，D 端同步晋升进入解码。',
  ];

  return (
    <InteractiveFigure
      title={title}
      label="Pull 与 Push 模式 PD 分离 KV 传输及 KVOutputAggregator 释放交互图"
      caption={captionByPhase[phase]}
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
      onReset={() => {
        setTourPlaying(false);
        setMode('pull');
        setPhase(2);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 PD 分离 KV 传输模式"
          value={mode}
          onChange={(next) => {
            setTourPlaying(false);
            if (next === mode) seq.restart();
            else setMode(next);
          }}
          options={[
            { id: 'pull', label: 'Pull (D 拉 P)' },
            { id: 'push', label: 'Push (P 推 D)' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="选择传输生命周期阶段"
              value={String(phase)}
              onChange={(v) => {
                const nextPhase = Number(v);
                setTourPlaying(false);
                if (nextPhase === phase) seq.restart();
                else setPhase(nextPhase);
              }}
              options={PHASES.map((p) => ({ id: String(p.id), label: p.label }))}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <button
              type="button"
              className="wisp-play-btn"
              disabled={phase <= 0}
              onClick={() => {
                setTourPlaying(false);
                setPhase((p) => Math.max(0, p - 1));
              }}
            >
              上一步
            </button>
            <button
              type="button"
              className="wisp-play-btn"
              disabled={phase >= PHASES.length - 1}
              onClick={() => {
                setTourPlaying(false);
                setPhase((p) => Math.min(PHASES.length - 1, p + 1));
              }}
            >
              下一步
            </button>
          </div>
        </div>
      }
    >
      <DpKvStage mode={mode} phase={phase} beat={seq.beat} />
    </InteractiveFigure>
  );
}

export default DpKvTransferInteractive;
