import type { Step } from '@/interactive/kit';
import { assertMaxHues, type AnyTone, type ScrubberTrackBlock } from '@/interactive/kit';

export interface GanttLane {
  id: string;
  title: string;
  subtitle?: string;
  blocks: readonly {
    id?: string;
    start: number;
    dur: number;
    label: string;
    tone?: AnyTone;
    active?: boolean;
    dimmed?: boolean;
    kind?: 'op' | 'bubble';
  }[];
}

export interface MoeOverlapStepState {
  stepIndex: number;
  phaseTitle: string;
  badge: string;
  tone: AnyTone;
  formulaTex: string;
  lanes: readonly GanttLane[];
  markerAt: number;
  totalTime: number;
  stepTime: string;
  computeUtil: string;
  exposedComm: string;
  boundStatus: string;
  note: string;
}

const STEP_SPECS: readonly {
  label: string;
  caption: string;
  state: MoeOverlapStepState;
}[] = [
  {
    label: '串行基线',
    caption:
      '单一计算流按顺序执行注意力、Dispatch 分发、路由专家计算、共享专家前馈与 Combine 归并。通信期间计算单元全程空转，单层总耗时为 $9.6\\,\\text{ms}$，有效计算占比仅 $62.5\\%$。',
    state: {
      stepIndex: 0,
      phaseTitle: '单流串行执行：全部通信时延直接暴露在关键路径上',
      badge: '无通算重叠 · 暴露 3.6 ms 通信',
      tone: 'error',
      formulaTex:
        '$T_{\\text{serial}} = T_{\\text{comp}} + T_{\\text{disp}} + T_{\\text{comb}} = 6.0 + 2.0 + 1.6 = 9.6\\,\\text{ms}$',
      totalTime: 10,
      markerAt: 9.6,
      lanes: [
        {
          id: 'compute',
          title: '主计算流',
          subtitle: '有效 6.0 ms',
          blocks: [
            { id: 's-attn', start: 0, dur: 2.0, label: 'Attn 2.0', tone: 'active', active: true },
            {
              id: 's-idle1',
              start: 2.0,
              dur: 2.0,
              label: '等待 Dispatch',
              tone: 'error',
              kind: 'bubble',
            },
            {
              id: 's-routed',
              start: 4.0,
              dur: 2.4,
              label: 'Routed GEMM 2.4',
              tone: 'active',
              active: true,
            },
            {
              id: 's-shared',
              start: 6.4,
              dur: 1.6,
              label: 'Shared 1.6',
              tone: 'active',
              active: true,
            },
            {
              id: 's-idle2',
              start: 8.0,
              dur: 1.6,
              label: '等 Combine',
              tone: 'error',
              kind: 'bubble',
            },
          ],
        },
        {
          id: 'comm',
          title: '通信链路',
          subtitle: '串行 3.6 ms',
          blocks: [
            {
              id: 's-disp',
              start: 2.0,
              dur: 2.0,
              label: 'Dispatch 2.0',
              tone: 'done',
              active: true,
            },
            {
              id: 's-comb',
              start: 8.0,
              dur: 1.6,
              label: 'Combine 1.6',
              tone: 'done',
              active: true,
            },
          ],
        },
      ],
      stepTime: '$9.6\\,\\text{ms}$',
      computeUtil: '$62.5\\%$',
      exposedComm: '$3.6\\,\\text{ms}$',
      boundStatus: '串行暴露通信气泡',
      note: '有效算力 $T_{\\text{comp}}=6.0\\,\\text{ms}$ 在串行路径上被 $3.6\\,\\text{ms}$ 跨卡通信直接拉长。',
    },
  },
  {
    label: '共享专家双流',
    caption:
      '将无门控依赖的共享专家拆分到辅助计算流，在路由器完成后立即发射 Gate-Up 掩盖 Dispatch，并在末尾用 Down 掩盖 Combine。总耗时由 $9.6\\,\\text{ms}$ 降至 $8.0\\,\\text{ms}$。',
    state: {
      stepIndex: 1,
      phaseTitle: '共享专家分离双流：Shared MLP 并行掩盖部分 Dispatch 与 Combine',
      badge: '辅助流重叠 · 节省 1.6 ms',
      tone: 'active',
      formulaTex:
        '$T_{\\text{shared-stream}} = T_{\\text{serial}} - T_{\\text{shared}} = 9.6 - 1.6 = 8.0\\,\\text{ms}$',
      totalTime: 10,
      markerAt: 8.0,
      lanes: [
        {
          id: 'compute',
          title: '路由主流',
          subtitle: 'Attn + Routed',
          blocks: [
            { id: 'sh-attn', start: 0, dur: 2.0, label: 'Attn 2.0', tone: 'active' },
            {
              id: 'sh-wait1',
              start: 2.0,
              dur: 2.0,
              label: '等 Disp',
              tone: 'error',
              kind: 'bubble',
            },
            {
              id: 'sh-routed',
              start: 4.0,
              dur: 2.4,
              label: 'Routed GEMM 2.4',
              tone: 'active',
              active: true,
            },
            {
              id: 'sh-wait2',
              start: 6.4,
              dur: 1.6,
              label: '等 Comb',
              tone: 'error',
              kind: 'bubble',
            },
          ],
        },
        {
          id: 'comm',
          title: '通信链路',
          subtitle: '剩余气泡 2.0 ms',
          blocks: [
            {
              id: 'sh-disp',
              start: 2.0,
              dur: 2.0,
              label: 'Dispatch 2.0',
              tone: 'done',
              active: true,
            },
            {
              id: 'sh-comb',
              start: 6.4,
              dur: 1.6,
              label: 'Combine 1.6',
              tone: 'done',
              active: true,
            },
          ],
        },
      ],
      stepTime: '$8.0\\,\\text{ms}$',
      computeUtil: '$75.0\\%$',
      exposedComm: '$2.0\\,\\text{ms}$',
      boundStatus: '共享分支完全隐藏',
      note: '辅助流完全消除了共享专家自身耗时，但 $T_{\\text{shared}} < T_{\\text{comm}}$ 时仍留有 $2.0\\,\\text{ms}$ 通信空窗。',
    },
  },
  {
    label: 'Dual-Batch 交错',
    caption:
      'DBO 将批量拆分为两个对等微批，通过 SM 分区让计算流上的 uB1 注意力与 uB0 通信交替并发。单层跨度降至 $6.8\\,\\text{ms}$，跨层稳态周期达到理论下界 $6.0\\,\\text{ms}$。',
    state: {
      stepIndex: 2,
      phaseTitle: 'GPU DBO 双微批交错：SM 静态切分与跨批计算通信互相掩盖',
      badge: '稳态逼近理论下界 6.0 ms',
      tone: 'done',
      formulaTex:
        '$T_{\\text{DBO}} = \\max(T_{\\text{comp}},\\; T_{\\text{comm}}) + T_{\\text{tail}} = 6.0 + 0.8 = 6.8\\,\\text{ms}$',
      totalTime: 10,
      markerAt: 6.8,
      lanes: [
        {
          id: 'compute',
          title: 'Compute 流',
          subtitle: 'total_sms - 20',
          blocks: [
            { id: 'd-a0', start: 0, dur: 1.0, label: 'uB0 Attn', tone: 'active' },
            { id: 'd-a1', start: 1.0, dur: 1.0, label: 'uB1 Attn', tone: 'active', active: true },
            { id: 'd-m0', start: 2.0, dur: 2.0, label: 'uB0 MoE', tone: 'active', active: true },
            { id: 'd-m1', start: 4.0, dur: 2.0, label: 'uB1 MoE', tone: 'active', active: true },
          ],
        },
        {
          id: 'comm',
          title: 'Comm 流',
          subtitle: 'VLLM_DBO_COMM_SMS',
          blocks: [
            { id: 'd-d0', start: 1.0, dur: 1.0, label: 'uB0 Disp', tone: 'done', active: true },
            { id: 'd-d1', start: 2.0, dur: 1.0, label: 'uB1 Disp', tone: 'done', active: true },
            { id: 'd-c0', start: 4.0, dur: 0.8, label: 'uB0 Comb', tone: 'done', active: true },
            { id: 'd-c1', start: 6.0, dur: 0.8, label: 'uB1 Comb', tone: 'done', active: true },
          ],
        },
      ],
      stepTime: '$6.8\\,\\text{ms}$（稳态 $6.0$）',
      computeUtil: '$88.2\\%$（稳态 $100\\%$）',
      exposedComm: '$0.8\\,\\text{ms}$（尾段）',
      boundStatus: '跨层稳态受限于计算',
      note: '单层仅在末尾露出 $0.8\\,\\text{ms}$ 的 uB1 Combine 尾段；多层连续执行时由下一层 uB0 注意力吞掉。',
    },
  },
  {
    label: '昇腾 MC2 流式融合',
    caption:
      '昇腾 MC2 在单算子内部按 Slice 粒度流水推进，保住完整单批的 Cube 高效矩阵分块，同时配合共享专家辅助流填充首尾微槽，单层耗时贴合理论极值 $6.0\\,\\text{ms}$。',
    state: {
      stepIndex: 3,
      phaseTitle: '昇腾 MC2 核内 Slice 流式重叠：单批零气泡贴合理论极值',
      badge: 'Slice 流水 + Shared · 零通信气泡',
      tone: 'done',
      formulaTex:
        '$T_{\\text{MC2}} = \\max\\bigl(T_{\\text{comp}},\\; T_{\\text{slice}} + T_{\\text{comm}}\\bigr) = 6.0\\,\\text{ms}$',
      totalTime: 10,
      markerAt: 6.0,
      lanes: [
        {
          id: 'compute',
          title: 'AICore 主流',
          subtitle: '完整单批 Cube',
          blocks: [
            { id: 'm-attn', start: 0, dur: 2.0, label: 'Attn 2.0', tone: 'active' },
            { id: 'm-gu', start: 2.0, dur: 0.9, label: 'Shared GU', tone: 'active', active: true },
            { id: 'm-s', start: 2.9, dur: 2.4, label: '4×Slice MoE', tone: 'active', active: true },
            {
              id: 'm-dn',
              start: 5.3,
              dur: 0.7,
              label: 'Shared Down',
              tone: 'active',
              active: true,
            },
          ],
        },
        {
          id: 'comm',
          title: 'HCCS / UB 通道',
          subtitle: '4 Slice 流式接力',
          blocks: [
            { id: 'm-d0', start: 2.0, dur: 2.0, label: 'Disp S0–S3', tone: 'done', active: true },
            { id: 'm-c0', start: 3.5, dur: 2.2, label: 'Comb S0–S3', tone: 'done', active: true },
          ],
        },
      ],
      stepTime: '$6.0\\,\\text{ms}$',
      computeUtil: '$100.0\\%$',
      exposedComm: '$0.0\\,\\text{ms}$',
      boundStatus: '计算受限（零气泡）',
      note: '每个 Slice 收满立即进入 Cube 矩阵乘；共享专家填平首末短窗，无需切半微批。',
    },
  },
  {
    label: '通信失衡边界',
    caption:
      '当总通信膨胀至 $7.6\\,\\text{ms}$，超过单卡计算窗口 $6.0\\,\\text{ms}$ 时，任何重叠编排都会触及 $T_{\\text{comm}} > T_{\\text{comp}}$ 物理下界，算力被迫让出 $3.0\\,\\text{ms}$ 等待通信。',
    state: {
      stepIndex: 4,
      phaseTitle: '失衡瓶颈边界：通信超出计算窗口后的不可掩盖暴露区间',
      badge: 'T_comm (7.6) > T_comp (6.0) · 通信受限',
      tone: 'error',
      formulaTex:
        '$T_{\\text{step}} \\ge \\max(T_{\\text{comp}},\\; T_{\\text{comm}}) = \\max(6.0,\\; 7.6) = 7.6\\,\\text{ms}$',
      totalTime: 10,
      markerAt: 9.0,
      lanes: [
        {
          id: 'compute',
          title: 'Compute 算力池',
          subtitle: '算力 6.0 ms',
          blocks: [
            { id: 'b-a0', start: 0, dur: 1.0, label: 'uB0 Attn', tone: 'active' },
            { id: 'b-a1', start: 1.0, dur: 1.0, label: 'uB1 Attn', tone: 'active' },
            {
              id: 'b-w1',
              start: 2.0,
              dur: 1.2,
              label: '通信阻塞',
              tone: 'error',
              kind: 'bubble',
              active: true,
            },
            { id: 'b-m0', start: 3.2, dur: 2.0, label: 'uB0 MoE', tone: 'active' },
            { id: 'b-m1', start: 5.4, dur: 2.0, label: 'uB1 MoE', tone: 'active' },
            {
              id: 'b-w2',
              start: 7.4,
              dur: 1.6,
              label: '尾段阻塞',
              tone: 'error',
              kind: 'bubble',
              active: true,
            },
          ],
        },
        {
          id: 'comm',
          title: 'Comm 跨机偏斜链',
          subtitle: '通信 7.6 ms',
          blocks: [
            { id: 'b-d0', start: 1.0, dur: 2.2, label: 'uB0 Disp', tone: 'done', active: true },
            { id: 'b-d1', start: 3.2, dur: 2.2, label: 'uB1 Disp', tone: 'done', active: true },
            { id: 'b-c0', start: 5.4, dur: 1.6, label: 'uB0 Comb', tone: 'done', active: true },
            { id: 'b-c1', start: 7.4, dur: 1.6, label: 'uB1 Comb', tone: 'done', active: true },
          ],
        },
      ],
      stepTime: '$9.0\\,\\text{ms}$（下界 $7.6$）',
      computeUtil: '$66.7\\%$',
      exposedComm: '$3.0\\,\\text{ms}$',
      boundStatus: '跨过 T_comp=T_comm 拐点',
      note: '当通信耗时超越计算预算，单纯靠流水重叠已触顶，必须从字节量和热点均衡源头削减 $T_{\\text{comm}}$。',
    },
  },
];

export function buildMoeOverlapGanttSteps(): Step<MoeOverlapStepState>[] {
  assertMaxHues(['active', 'done', 'error']);
  return STEP_SPECS.map((spec) => ({
    label: spec.label,
    caption: spec.caption,
    state: spec.state,
  }));
}

export type MoeSchemeId = 'serial' | 'shared' | 'dbo' | 'mc2';

export interface EngineWindow {
  start: number;
  dur: number;
  label: string;
  kind: 'compute' | 'comm' | 'bubble';
}

export interface DynamicMoeSchedule {
  id: MoeSchemeId;
  label: string;
  sublabel: string;
  stepTime: number;
  exposedBubble: number;
  computeUtilPct: number;
  computeWindows: EngineWindow[];
  commWindows: EngineWindow[];
  scrubberBlocks: ScrubberTrackBlock[];
}

export function buildDynamicMoeSchedules(commRatio: number): DynamicMoeSchedule[] {
  const tComp = 6.0;
  const tComm = Number((commRatio * tComp).toFixed(2));
  const tDisp = Number(((tComm * 2.0) / 3.6).toFixed(2));
  const tComb = Number((tComm - tDisp).toFixed(2));

  // 1. Serial Baseline
  const serialComp: EngineWindow[] = [
    { start: 0, dur: 2.0, label: 'Attn', kind: 'compute' },
    { start: 2.0, dur: tDisp, label: '空等 Disp', kind: 'bubble' },
    { start: 2.0 + tDisp, dur: 2.4, label: 'Routed MoE', kind: 'compute' },
    { start: 4.4 + tDisp, dur: 1.6, label: 'Shared MLP', kind: 'compute' },
    { start: 6.0 + tDisp, dur: tComb, label: '空等 Comb', kind: 'bubble' },
  ];
  const serialComm: EngineWindow[] = [
    { start: 2.0, dur: tDisp, label: 'Dispatch', kind: 'comm' },
    { start: 6.0 + tDisp, dur: tComb, label: 'Combine', kind: 'comm' },
  ];
  const serialTime = Number((tComp + tComm).toFixed(2));

  // 2. Shared Expert Dual-Stream
  const guDur = 0.9;
  const dnDur = 0.7;
  const dispGap = Math.max(0, tDisp - guDur);
  const combGap = Math.max(0, tComb - dnDur);
  const routedStart = 2.0 + Math.max(tDisp, guDur);
  const combStart = routedStart + 2.4;
  const sharedEnd = combStart + Math.max(tComb, dnDur);
  const sharedComp: EngineWindow[] = [
    { start: 0, dur: 2.0, label: 'Attn', kind: 'compute' },
    { start: 2.0, dur: guDur, label: 'Shared GU', kind: 'compute' },
    ...(dispGap > 0.05
      ? [{ start: 2.0 + guDur, dur: dispGap, label: '等 Disp', kind: 'bubble' as const }]
      : []),
    { start: routedStart, dur: 2.4, label: 'Routed MoE', kind: 'compute' },
    { start: combStart, dur: dnDur, label: 'Shared Down', kind: 'compute' },
    ...(combGap > 0.05
      ? [{ start: combStart + dnDur, dur: combGap, label: '等 Comb', kind: 'bubble' as const }]
      : []),
  ];
  const sharedComm: EngineWindow[] = [
    { start: 2.0, dur: tDisp, label: 'Dispatch', kind: 'comm' },
    { start: combStart, dur: tComb, label: 'Combine', kind: 'comm' },
  ];
  const sharedBubble = Number((sharedEnd - tComp).toFixed(2));

  // 3. GPU DBO Dual-Batch Interleave
  const dHalf = tDisp / 2;
  const cHalf = tComb / 2;
  const disp0End = 1.0 + dHalf;
  const moe0Start = Math.max(2.0, disp0End);
  const moe0End = moe0Start + 2.0;
  const disp1End = disp0End + dHalf;
  const moe1Start = Math.max(moe0End, disp1End);
  const moe1End = moe1Start + 2.0;
  const comb0Start = Math.max(moe0End, disp1End);
  const comb0End = comb0Start + cHalf;
  const comb1Start = Math.max(moe1End, comb0End);
  const dboEnd = comb1Start + cHalf;

  const dboComp: EngineWindow[] = [
    { start: 0, dur: 1.0, label: 'uB0 Attn', kind: 'compute' },
    { start: 1.0, dur: 1.0, label: 'uB1 Attn', kind: 'compute' },
    ...(moe0Start > 2.02
      ? [{ start: 2.0, dur: moe0Start - 2.0, label: '通信阻塞', kind: 'bubble' as const }]
      : []),
    { start: moe0Start, dur: 2.0, label: 'uB0 MoE', kind: 'compute' },
    ...(moe1Start > moe0End + 0.02
      ? [{ start: moe0End, dur: moe1Start - moe0End, label: '通信阻塞', kind: 'bubble' as const }]
      : []),
    { start: moe1Start, dur: 2.0, label: 'uB1 MoE', kind: 'compute' },
    ...(dboEnd > moe1End + 0.02
      ? [{ start: moe1End, dur: dboEnd - moe1End, label: '尾段 Comb', kind: 'bubble' as const }]
      : []),
  ];
  const dboComm: EngineWindow[] = [
    { start: 1.0, dur: dHalf, label: 'uB0 Disp', kind: 'comm' },
    { start: disp0End, dur: dHalf, label: 'uB1 Disp', kind: 'comm' },
    { start: comb0Start, dur: cHalf, label: 'uB0 Comb', kind: 'comm' },
    { start: comb1Start, dur: cHalf, label: 'uB1 Comb', kind: 'comm' },
  ];
  const dboBubble = Number(Math.max(0, dboEnd - tComp).toFixed(2));

  // 4. Ascend MC2 In-Kernel Slice Streaming
  const sliceDisp0End = 2.0 + tDisp / 4;
  const mc2SliceStart = Math.max(2.9, sliceDisp0End);
  const mc2Wait1 = Math.max(0, mc2SliceStart - 2.9);
  const sliceDispAllEnd = 2.0 + tDisp;
  const sliceMoEEnd = Math.max(mc2SliceStart + 2.4, sliceDispAllEnd + 0.6);
  const mc2MidBubble = Math.max(0, sliceMoEEnd - (mc2SliceStart + 2.4));
  const mc2DownStart = sliceMoEEnd;
  const mc2DownEnd = mc2DownStart + 0.7;
  const mc2CombEnd = Math.max(mc2DownEnd, sliceMoEEnd + tComb / 4);
  const mc2End = Number(Math.max(mc2DownEnd, mc2CombEnd).toFixed(2));

  const mc2Comp: EngineWindow[] = [
    { start: 0, dur: 2.0, label: 'Attn', kind: 'compute' },
    { start: 2.0, dur: 0.9, label: 'Shared GU', kind: 'compute' },
    ...(mc2Wait1 > 0.04
      ? [{ start: 2.9, dur: mc2Wait1, label: '等首Slice', kind: 'bubble' as const }]
      : []),
    { start: mc2SliceStart, dur: 2.4, label: '4×Slice MoE', kind: 'compute' },
    ...(mc2MidBubble > 0.04
      ? [
          {
            start: mc2SliceStart + 2.4,
            dur: mc2MidBubble,
            label: 'Slice阻塞',
            kind: 'bubble' as const,
          },
        ]
      : []),
    { start: mc2DownStart, dur: 0.7, label: 'Shared Down', kind: 'compute' },
    ...(mc2End > mc2DownEnd + 0.04
      ? [
          {
            start: mc2DownEnd,
            dur: mc2End - mc2DownEnd,
            label: 'Comb 尾窗',
            kind: 'bubble' as const,
          },
        ]
      : []),
  ];
  const mc2Comm: EngineWindow[] = [
    { start: 2.0, dur: tDisp, label: 'Slice Disp', kind: 'comm' },
    {
      start: mc2SliceStart + 0.6,
      dur: Math.max(0.4, mc2End - (mc2SliceStart + 0.6)),
      label: 'Slice Comb',
      kind: 'comm',
    },
  ];
  const mc2Bubble = Number(Math.max(0, mc2End - tComp).toFixed(2));

  const toScrubber = (wins: EngineWindow[]): ScrubberTrackBlock[] =>
    wins.map((w) => ({
      start: w.start,
      dur: w.dur,
      label: w.label,
      tone: w.kind === 'bubble' ? 'error' : 'active',
      hatched: w.kind === 'bubble',
    }));

  return [
    {
      id: 'serial',
      label: '串行基线',
      sublabel: `${serialTime.toFixed(1)} ms`,
      stepTime: serialTime,
      exposedBubble: tComm,
      computeUtilPct: Math.round((tComp / serialTime) * 100),
      computeWindows: serialComp,
      commWindows: serialComm,
      scrubberBlocks: toScrubber(serialComp),
    },
    {
      id: 'shared',
      label: '共享专家双流',
      sublabel: `${sharedEnd.toFixed(1)} ms`,
      stepTime: Number(sharedEnd.toFixed(2)),
      exposedBubble: sharedBubble,
      computeUtilPct: Math.round((tComp / sharedEnd) * 100),
      computeWindows: sharedComp,
      commWindows: sharedComm,
      scrubberBlocks: toScrubber(sharedComp),
    },
    {
      id: 'dbo',
      label: 'Dual-Batch 交错',
      sublabel: `${dboEnd.toFixed(1)} ms`,
      stepTime: Number(dboEnd.toFixed(2)),
      exposedBubble: dboBubble,
      computeUtilPct: Math.round((tComp / dboEnd) * 100),
      computeWindows: dboComp,
      commWindows: dboComm,
      scrubberBlocks: toScrubber(dboComp),
    },
    {
      id: 'mc2',
      label: '昇腾 MC2 流式',
      sublabel: `${mc2End.toFixed(1)} ms`,
      stepTime: mc2End,
      exposedBubble: mc2Bubble,
      computeUtilPct: Math.round((tComp / mc2End) * 100),
      computeWindows: mc2Comp,
      commWindows: mc2Comm,
      scrubberBlocks: toScrubber(mc2Comp),
    },
  ];
}
