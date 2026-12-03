import type { Step } from 'astro-wisp/explainers';
import { assertMaxHues } from '@/explainers/kit';

export type ScenarioId = 'contextA' | 'contextB';

export interface LookupToken {
  pos: number;
  text: string;
  cid: number;
}

export interface HeadSpec {
  id: number;
  order: 2 | 3;
  prime: number;
  offset: number;
}

export interface HeadSlotResult {
  headId: number;
  order: 2 | 3;
  prime: number;
  offset: number;
  hashVal: number;
  slot: number;
  localIdx: number;
  collidesWithOther: boolean;
}

export interface LookupEvalResult {
  scenarioId: ScenarioId;
  scenarioLabel: string;
  pos: number;
  tokenText: string;
  cid: number;
  cPrev1: number;
  cPrev2: number;
  g1: number;
  g2: number;
  g3: number;
  heads: readonly HeadSlotResult[];
  slots: readonly [number, number, number, number];
  otherSlots: readonly [number, number, number, number];
  head3Collides: boolean;
  demoGateA: number;
  demoGateB: number;
}

export type EngramLookupPhase = 'sweep' | 'xor' | 'bucket' | 'gate';

export interface EngramLookupStepState {
  phase: EngramLookupPhase;
  formulaTex: string;
  focusPos: number;
}

export const MULTS: readonly [number, number, number] = [3, 7, 9];
export const PAD_ID = 0;

export const HEADS: readonly HeadSpec[] = [
  { id: 0, order: 2, prime: 5, offset: 0 },
  { id: 1, order: 2, prime: 7, offset: 5 },
  { id: 2, order: 3, prime: 11, offset: 12 },
  { id: 3, order: 3, prime: 13, offset: 23 },
];

export const LOOKUP_SCENARIOS: Record<
  ScenarioId,
  {
    id: ScenarioId;
    label: string;
    shortLabel: string;
    tokens: readonly LookupToken[];
    demoGates: readonly [number, number, number, number, number];
  }
> = {
  contextA: {
    id: 'contextA',
    label: '语境 A：北京 是 中国 的 首',
    shortLabel: '语境 A：中国的首',
    tokens: [
      { pos: 0, text: '北京', cid: 14 },
      { pos: 1, text: '是', cid: 9 },
      { pos: 2, text: '中国', cid: 308 },
      { pos: 3, text: '的', cid: 12 },
      { pos: 4, text: '首', cid: 88 },
    ],
    // 教学示意门控值：位置 t=4 命中固定常识短语结尾高响应，其余位置保持低响应
    demoGates: [0.12, 0.08, 0.18, 0.14, 0.95],
  },
  contextB: {
    id: 'contextB',
    label: '语境 B：大会 推举 新任 的 首',
    shortLabel: '语境 B：新任的首',
    tokens: [
      { pos: 0, text: '大会', cid: 14 },
      { pos: 1, text: '推举', cid: 9 },
      { pos: 2, text: '新任', cid: 729 },
      { pos: 3, text: '的', cid: 12 },
      { pos: 4, text: '首', cid: 88 },
    ],
    demoGates: [0.12, 0.08, 0.11, 0.14, 0.05],
  },
};

function computeRawHashes(tokens: readonly LookupToken[], pos: number) {
  const cid = tokens[pos].cid;
  const cPrev1 = pos >= 1 ? tokens[pos - 1].cid : PAD_ID;
  const cPrev2 = pos >= 2 ? tokens[pos - 2].cid : PAD_ID;
  const g1 = cid * MULTS[0];
  const g2 = g1 ^ (cPrev1 * MULTS[1]);
  const g3 = g2 ^ (cPrev2 * MULTS[2]);
  const slots = HEADS.map((h) => {
    const hashVal = h.order === 2 ? g2 : g3;
    const localIdx = hashVal % h.prime;
    return localIdx + h.offset;
  }) as [number, number, number, number];
  return { cid, cPrev1, cPrev2, g1, g2, g3, slots };
}

export function computeLookupAt(scenarioId: ScenarioId, pos: number): LookupEvalResult {
  const scenario = LOOKUP_SCENARIOS[scenarioId];
  const otherId: ScenarioId = scenarioId === 'contextA' ? 'contextB' : 'contextA';
  const otherScenario = LOOKUP_SCENARIOS[otherId];

  const cur = computeRawHashes(scenario.tokens, pos);
  const other = computeRawHashes(otherScenario.tokens, pos);

  const heads: HeadSlotResult[] = HEADS.map((h, idx) => {
    const hashVal = h.order === 2 ? cur.g2 : cur.g3;
    const localIdx = hashVal % h.prime;
    const slot = localIdx + h.offset;
    return {
      headId: h.id,
      order: h.order,
      prime: h.prime,
      offset: h.offset,
      hashVal,
      slot,
      localIdx,
      collidesWithOther: pos === 4 && h.order === 3 && slot === other.slots[idx],
    };
  });

  return {
    scenarioId,
    scenarioLabel: scenario.shortLabel,
    pos,
    tokenText: scenario.tokens[pos].text,
    cid: cur.cid,
    cPrev1: cur.cPrev1,
    cPrev2: cur.cPrev2,
    g1: cur.g1,
    g2: cur.g2,
    g3: cur.g3,
    heads,
    slots: cur.slots,
    otherSlots: other.slots,
    head3Collides: pos === 4 && cur.slots[3] === other.slots[3],
    demoGateA: LOOKUP_SCENARIOS.contextA.demoGates[pos],
    demoGateB: LOOKUP_SCENARIOS.contextB.demoGates[pos],
  };
}

export function buildEngramLookupSteps(): Step<EngramLookupStepState>[] {
  assertMaxHues(['active', 'highlight', 'done']);

  return [
    {
      label: '后缀滑窗取词',
      caption:
        '以当前位置 $t$ 为结尾向左截取 2-gram 与 3-gram 后缀；边界不足处自动做 0 Padding（如 $t=0$ 时左侧全补 0）。',
      state: {
        phase: 'sweep',
        formulaTex: '$t=4:\\; \\text{2-gram}=(12,88),\\; \\text{3-gram}=(308,12,88)$',
        focusPos: 4,
      },
    },
    {
      label: '滚动异或混合',
      caption:
        '奇乘子 $m=(3,7,9)$ 先打破词序对称，再经一次乘法与一次异或从 $g_2=348$ 增量复用算出 $g_3=2952$。',
      state: {
        phase: 'xor',
        formulaTex:
          '$g_2 = (88\\times 3)\\oplus(12\\times 7)=348,\\; g_3 = g_2\\oplus(308\\times 9)=2952$',
        focusPos: 4,
      },
    },
    {
      label: '互异素数取模',
      caption:
        '对 4 个互异素数桶 $[5,7,11,13]$ 分别取模并加前缀偏移 $[0,5,12,23]$，一次 Gather 读出槽位 $[3,10,16,24]$。',
      state: {
        phase: 'bucket',
        formulaTex: '$\\text{slots} = [3,\\; 10,\\; 16,\\; 24]$',
        focusPos: 4,
      },
    },
    {
      label: '碰撞隔离与门控',
      caption:
        '语境 B 在头 3 触发局部哈希冲突，落入同一槽 $24$，但头 2 错开到槽 $18$；随后语境门控在语境 A 放行（$0.95$）并在语境 B 抑制噪声（$0.05$）。',
      state: {
        phase: 'gate',
        formulaTex: '$\\alpha_4^A \\approx 0.95,\\; \\alpha_4^B \\approx 0.05$',
        focusPos: 4,
      },
    },
  ];
}
