import type { Step } from 'astro-wisp/explainers';
import { assertMaxHues } from '@/explainers/kit';

export const CLINICAL_TOKENS: readonly string[] = [
  '0:The',
  '1:patient',
  '2:was',
  '3:born',
  '4:in',
  '5:New',
  '6:York',
  '7:in',
  '8:1974',
  '9:with',
  '10:severe',
  '11:asthma',
];

export interface PagedSlotDesc {
  id: string;
  label: string;
  sublabel: string;
  filled: boolean;
  active: boolean;
}

export interface CsaHcaRingState {
  stepIndex: number;
  currentPos: number;
  formulaTex: string;
  prevBank: readonly (string | null)[];
  currBank: readonly (string | null)[];
  boundaryFired: boolean;
  boundaryAnchor: number | null;
  pagedSlots: readonly PagedSlotDesc[];
  swaWindow: readonly (string | null)[];
  swaRange: string;
  hcaBuffered: number;
  csaInLcmPage: number;
}

export function buildCsaHcaRingSteps(): Step<CsaHcaRingState>[] {
  assertMaxHues(['active', 'highlight', 'done']);

  return [
    {
      label: '流式写入尾部',
      state: {
        stepIndex: 0,
        currentPos: 2,
        formulaTex:
          '$p \\in \\{0,1,2\\},\\; (p+1)\\bmod 4 \\neq 0 \\;\\Longrightarrow\\; \\text{FP32 State}[p\\bmod 4] \\leftarrow (\\mathbf{c}_p, \\mathbf{z}_p)$',
        prevBank: [null, null, null, null],
        currBank: ['0:The', '1:patient', '2:was', null],
        boundaryFired: false,
        boundaryAnchor: null,
        pagedSlots: [
          { id: 'pg-0', label: 'CSA 槽 0', sublabel: '待闭合触发', filled: false, active: false },
          { id: 'pg-1', label: 'CSA 槽 1', sublabel: '空闲', filled: false, active: false },
          { id: 'pg-2', label: 'CSA 槽 2', sublabel: '空闲', filled: false, active: false },
        ],
        swaWindow: ['0:The', '1:patient', '2:was', null],
        swaRange: '[0..2]',
        hcaBuffered: 3,
        csaInLcmPage: 0,
      },
      caption:
        '解码步 $p=0,1,2$ 依次写入环形 FP32 缓冲与近期 SWA 滑窗；此时未凑满 $m=4$ 边界，主压缩 KV 池保持未写入状态，避免中间态提前量化累积误差。',
    },
    {
      label: '凑满首窗边界',
      state: {
        stepIndex: 1,
        currentPos: 3,
        formulaTex:
          '$p=3:\\; (3+1)\\bmod 4 = 0 \\;\\Longrightarrow\\; \\mathbf{c}_0^{\\text{Comp}} = \\operatorname{Compress}(\\mathbf{0},\\; \\mathbf{H}_{0:3}),\\; p_0=0$',
        prevBank: [null, null, null, null],
        currBank: ['0:The', '1:patient', '2:was', '3:born'],
        boundaryFired: true,
        boundaryAnchor: 0,
        pagedSlots: [
          {
            id: 'pg-0',
            label: 'c₀ (0→3)',
            sublabel: '锚点 p₀=0 · 584 B',
            filled: true,
            active: true,
          },
          { id: 'pg-1', label: 'CSA 槽 1', sublabel: '空闲', filled: false, active: false },
          { id: 'pg-2', label: 'CSA 槽 2', sublabel: '空闲', filled: false, active: false },
        ],
        swaWindow: ['0:The', '1:patient', '2:was', '3:born'],
        swaRange: '[0..3]',
        hcaBuffered: 4,
        csaInLcmPage: 1,
      },
      caption:
        '位置 $p=3$ 抵达首个边界，触发前驱 Zero Padding 加当前 4 词的重叠压缩与 Partial RoPE（锚点 $p_0=0$），写出首条 584 B 压缩条目并占满 $\\mathrm{lcm}(4,128)=128$ 页内的第 1 个 CSA 槽位。',
    },
    {
      label: '尾部覆写蓄水',
      state: {
        stepIndex: 2,
        currentPos: 6,
        formulaTex:
          '$p \\in \\{4,5,6\\}:\\; \\text{Prev 4 保留 } \\mathbf{H}_{0:3},\\; \\text{Curr 4 覆写 } p\\bmod 4 \\in \\{0,1,2\\}$',
        prevBank: ['0:The', '1:patient', '2:was', '3:born'],
        currBank: ['4:in', '5:New', '6:York', null],
        boundaryFired: false,
        boundaryAnchor: null,
        pagedSlots: [
          { id: 'pg-0', label: 'c₀ (0→3)', sublabel: '已落定 p₀=0', filled: true, active: false },
          { id: 'pg-1', label: 'CSA 槽 1', sublabel: '待 p=7 闭合', filled: false, active: false },
          { id: 'pg-2', label: 'CSA 槽 2', sublabel: '空闲', filled: false, active: false },
        ],
        swaWindow: ['3:born', '4:in', '5:New', '6:York'],
        swaRange: '[3..6]',
        hcaBuffered: 7,
        csaInLcmPage: 1,
      },
      caption:
        '进入第二段后，FP32 状态缓存双段视图将块 0 留作前驱角色 $b$，同时按 $p\\bmod 4$ 将新词 $4,5,6$ 覆写进当前角色 $a$；近邻 SWA 滑窗同步前滚至 $[3..6]$，直接覆盖跨界词 “born in”。',
    },
    {
      label: '重叠触发写回',
      state: {
        stepIndex: 3,
        currentPos: 7,
        formulaTex:
          '$p=7:\\; (7+1)\\bmod 4 = 0 \\;\\Longrightarrow\\; \\mathbf{c}_1^{\\text{Comp}} = \\operatorname{Compress}(\\mathbf{H}_{0:3},\\; \\mathbf{H}_{4:7}),\\; p_1=4$',
        prevBank: ['0:The', '1:patient', '2:was', '3:born'],
        currBank: ['4:in', '5:New', '6:York', '7:in'],
        boundaryFired: true,
        boundaryAnchor: 4,
        pagedSlots: [
          { id: 'pg-0', label: 'c₀ (0→3)', sublabel: '已落定 p₀=0', filled: true, active: false },
          {
            id: 'pg-1',
            label: 'c₁ (0→7)',
            sublabel: '锚点 p₁=4 · 584 B',
            filled: true,
            active: true,
          },
          { id: 'pg-2', label: 'CSA 槽 2', sublabel: '空闲', filled: false, active: false },
        ],
        swaWindow: ['4:in', '5:New', '6:York', '7:in'],
        swaRange: '[4..7]',
        hcaBuffered: 8,
        csaInLcmPage: 2,
      },
      caption:
        '在 $p=7$ 凑满 8 词完整重叠窗口，计算 8 行 Softmax 加权后在锚点 $p_1=4$ 写出第二条主缓存 $\\mathbf{c}_1^{\\text{Comp}}$，完整保住跨界短语 “born in”。',
    },
    {
      label: '滑窗滚动与对齐',
      state: {
        stepIndex: 4,
        currentPos: 11,
        formulaTex:
          '$p=11:\\; \\mathbf{c}_2^{\\text{Comp}}\\; (4\\to 11,\\; p_2=8),\\; \\text{HCA 累计 } 12/128\\; (\\mathrm{lcm}=128)$',
        prevBank: ['4:in', '5:New', '6:York', '7:in'],
        currBank: ['8:1974', '9:with', '10:severe', '11:asthma'],
        boundaryFired: true,
        boundaryAnchor: 8,
        pagedSlots: [
          { id: 'pg-0', label: 'c₀ (0→3)', sublabel: '已落定 p₀=0', filled: true, active: false },
          { id: 'pg-1', label: 'c₁ (0→7)', sublabel: '已落定 p₁=4', filled: true, active: false },
          {
            id: 'pg-2',
            label: 'c₂ (4→11)',
            sublabel: '锚点 p₂=8 · 584 B',
            filled: true,
            active: true,
          },
        ],
        swaWindow: ['8:1974', '9:with', '10:severe', '11:asthma'],
        swaRange: '[8..11]',
        hcaBuffered: 12,
        csaInLcmPage: 3,
      },
      caption:
        '走完 12 词临床序列，$p=11$ 写出第 3 条 CSA 缓存并把 SWA 滚至 $[8..11]$；同一批 12 个 token 在 $\\mathrm{lcm}(4,128)=128$ 逻辑页内占 3/32 个 CSA 槽位，同时在 HCA 分支继续累积至 12/128 步。',
    },
  ];
}
