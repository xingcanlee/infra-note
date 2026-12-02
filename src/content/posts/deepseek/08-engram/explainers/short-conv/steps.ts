import type { Step } from 'astro-wisp/explainers';
import { assertMaxHues } from '@/explainers/kit';

export interface ConvToken {
  pos: number;
  text: string;
  xVal: number;
  inPrefix5: boolean;
}

export interface ConvTap {
  tapIdx: 0 | 1 | 2 | 3;
  srcPos: number;
  tokenText: string;
  xVal: number;
  weight: number;
  term: number;
  isPad: boolean;
}

export interface ConvEvalResult {
  pos: number;
  tokenText: string;
  xAtPos: number;
  taps: readonly ConvTap[];
  y: number;
  siluY: number;
  out: number;
}

export type ShortConvPhase = 'pad' | 'dilation' | 'scan' | 'tradeoff';

export interface ShortConvStepState {
  phase: ShortConvPhase;
  formulaTex: string;
  focusPos: number;
}

export const KERNEL_SIZE = 4;
export const DILATION_OPTIONS = [1, 3] as const;
export type DilationRate = (typeof DILATION_OPTIONS)[number];
export const MAX_LEFT_PAD = (KERNEL_SIZE - 1) * 3; // 9

// w[0] 乘当前位 x_t，w[3] 乘最远采样位置 x_{t-3d}
export const WEIGHTS: readonly [number, number, number, number] = [0.5, 0.25, -0.5, 1.0];

export const CONV_TOKENS: readonly ConvToken[] = [
  { pos: 0, text: '北京', xVal: 1, inPrefix5: true },
  { pos: 1, text: '是', xVal: 2, inPrefix5: true },
  { pos: 2, text: '中国', xVal: 4, inPrefix5: true },
  { pos: 3, text: '的', xVal: 3, inPrefix5: true },
  { pos: 4, text: '首', xVal: 1, inPrefix5: true },
  { pos: 5, text: '都', xVal: 2, inPrefix5: false },
  { pos: 6, text: '拥有', xVal: 4, inPrefix5: false },
  { pos: 7, text: '悠久', xVal: 0, inPrefix5: false },
  { pos: 8, text: '的', xVal: 2, inPrefix5: false },
  { pos: 9, text: '历史', xVal: 5, inPrefix5: false },
];

export const PROBE_POSITIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export function silu(v: number): number {
  return v / (1 + Math.exp(-v));
}

export function computeDilatedConvAt(t: number, dilation: number = 3): ConvEvalResult {
  const cur = CONV_TOKENS[t];
  const taps: ConvTap[] = ([0, 1, 2, 3] as const).map((tapIdx) => {
    const srcPos = t - tapIdx * dilation;
    const isPad = srcPos < 0;
    const xVal = isPad ? 0 : CONV_TOKENS[srcPos].xVal;
    const tokenText = isPad ? '补0' : CONV_TOKENS[srcPos].text;
    const weight = WEIGHTS[tapIdx];
    return {
      tapIdx,
      srcPos,
      tokenText,
      xVal,
      weight,
      term: weight * xVal,
      isPad,
    };
  });
  const y = taps.reduce((acc, item) => acc + item.term, 0);
  const siluY = silu(y);
  return {
    pos: t,
    tokenText: cur.text,
    xAtPos: cur.xVal,
    taps,
    y,
    siluY,
    out: cur.xVal + siluY,
  };
}

export const ALL_CONV_RESULTS_D1: readonly ConvEvalResult[] = CONV_TOKENS.map((t) =>
  computeDilatedConvAt(t.pos, 1),
);
export const ALL_CONV_RESULTS_D3: readonly ConvEvalResult[] = CONV_TOKENS.map((t) =>
  computeDilatedConvAt(t.pos, 3),
);

export function buildShortConvSteps(): Step<ShortConvStepState>[] {
  assertMaxHues(['active', 'done', 'highlight']);

  return [
    {
      label: '左侧 Padding',
      caption:
        '核长 $k=4$ 在左侧补 $(k-1)\\delta$ 个 0 格，使位置 $t=0$ 仅访问当前词与历史 Padding 区，不偷看未来 token。',
      state: {
        phase: 'pad',
        formulaTex: '$\\text{left\\_pad} = (k-1)\\delta,\\; y_0 = w_0 u_0 = 0.50$',
        focusPos: 0,
      },
    },
    {
      label: '空洞感受野',
      caption:
        '标准卷积 $\\delta=1$ 感受野仅覆盖近邻 4 格；切换为 $\\delta=3$ 后 4 个采样位置跨距拉伸到 10 格，在 $t=9$ 恰好落满序列首尾。',
      state: {
        phase: 'dilation',
        formulaTex:
          '$\\delta \\in \\{1, 3\\} \\;\\Rightarrow\\; \\text{taps}(t) = [t-3\\delta,\\; t-2\\delta,\\; t-\\delta,\\; t]$',
        focusPos: 9,
      },
    },
    {
      label: '加权求和扫描',
      caption:
        '拖动位置滑块 $t=0..9$ 可实时观察核长 $k=4$ 的卷积采样位置、左侧 Padding 退出过程以及输出 $y_t$ 的计算结果。',
      state: {
        phase: 'scan',
        formulaTex: '$y_t = \\sum_{i=0}^{3} w_i\\, u_{t - i\\delta}$',
        focusPos: 9,
      },
    },
    {
      label: '无状态取舍',
      caption:
        '推理解码时保留跨步历史采样点会迫使引擎为每个请求维护滑窗缓存，V4.1 因此移除 ShortConv 以保持无状态。',
      state: {
        phase: 'tradeoff',
        formulaTex: '$[B, 4d, T] \\xrightarrow{[4d, 1, 4]} [B, 4d, T]$',
        focusPos: 9,
      },
    },
  ];
}
