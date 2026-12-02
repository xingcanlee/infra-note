import type { Step } from 'astro-wisp/explainers';
import { assertMaxHues } from '@/explainers/kit';

export type MlaPathMode = 'absorbed' | 'unabsorbed';

export interface MlaDecodeAbsorbState {
  stepIndex: number;
  phase: 'compress' | 'absorb_k' | 'score' | 'weighted' | 'project_v';
  formulaTex: string;
}

/** 微型算例（d_c=2, d_h=2, 第 1 头内容分支，无额外缩放对比）： */
export const C_KV_1: readonly [number, number] = [1, 2];
export const C_KV_2: readonly [number, number] = [2, 1];
export const Q_C1: readonly [number, number] = [1, 1];

export const W_UK_1: readonly [readonly [number, number], readonly [number, number]] = [
  [1, 0],
  [1, 1],
];

export const W_UV_1: readonly [readonly [number, number], readonly [number, number]] = [
  [1, 1],
  [0, 1],
];

/** \tilde{q}_{t,1}^C = (W_1^{UK})^T q_{t,1}^C = [2, 1]^T */
export const Q_TILDE: readonly [number, number] = [
  W_UK_1[0][0] * Q_C1[0] + W_UK_1[1][0] * Q_C1[1],
  W_UK_1[0][1] * Q_C1[0] + W_UK_1[1][1] * Q_C1[1],
];

/** 原始展开 K_c = W_1^{UK} c_j^{KV} */
export const K_UNABSORBED: readonly (readonly [number, number])[] = [
  [
    W_UK_1[0][0] * C_KV_1[0] + W_UK_1[0][1] * C_KV_1[1],
    W_UK_1[1][0] * C_KV_1[0] + W_UK_1[1][1] * C_KV_1[1],
  ],
  [
    W_UK_1[0][0] * C_KV_2[0] + W_UK_1[0][1] * C_KV_2[1],
    W_UK_1[1][0] * C_KV_2[0] + W_UK_1[1][1] * C_KV_2[1],
  ],
];

/** 未缩放内积与缩放后点积 (scale = 1 / sqrt(2)) */
export const RAW_DOTS: readonly [number, number] = [
  Q_TILDE[0] * C_KV_1[0] + Q_TILDE[1] * C_KV_1[1],
  Q_TILDE[0] * C_KV_2[0] + Q_TILDE[1] * C_KV_2[1],
];

const SCALE = 1 / Math.SQRT2;
const E0 = Math.exp(RAW_DOTS[0] * SCALE);
const E1 = Math.exp(RAW_DOTS[1] * SCALE);

export const ATTN_WEIGHTS: readonly [number, number] = [E0 / (E0 + E1), E1 / (E0 + E1)];

/** 潜空间加权求和 \tilde{o}_{t,1} */
export const O_TILDE: readonly [number, number] = [
  ATTN_WEIGHTS[0] * C_KV_1[0] + ATTN_WEIGHTS[1] * C_KV_2[0],
  ATTN_WEIGHTS[0] * C_KV_1[1] + ATTN_WEIGHTS[1] * C_KV_2[1],
];

/** 经 W_1^{UV} 上投影得到单头输出 o_{t,1} */
export const O_HEAD_ABSORBED: readonly [number, number] = [
  W_UV_1[0][0] * O_TILDE[0] + W_UV_1[0][1] * O_TILDE[1],
  W_UV_1[1][0] * O_TILDE[0] + W_UV_1[1][1] * O_TILDE[1],
];

/** 未吸收路径展开 V_c = W_1^{UV} c_j^{KV} 再加权 */
export const V_UNABSORBED: readonly (readonly [number, number])[] = [
  [
    W_UV_1[0][0] * C_KV_1[0] + W_UV_1[0][1] * C_KV_1[1],
    W_UV_1[1][0] * C_KV_1[0] + W_UV_1[1][1] * C_KV_1[1],
  ],
  [
    W_UV_1[0][0] * C_KV_2[0] + W_UV_1[0][1] * C_KV_2[1],
    W_UV_1[1][0] * C_KV_2[0] + W_UV_1[1][1] * C_KV_2[1],
  ],
];

export const O_HEAD_UNABSORBED: readonly [number, number] = [
  ATTN_WEIGHTS[0] * V_UNABSORBED[0][0] + ATTN_WEIGHTS[1] * V_UNABSORBED[1][0],
  ATTN_WEIGHTS[0] * V_UNABSORBED[0][1] + ATTN_WEIGHTS[1] * V_UNABSORBED[1][1],
];

export function buildMlaDecodeAbsorbSteps(): Step<MlaDecodeAbsorbState>[] {
  assertMaxHues(['active', 'highlight', 'done']);

  return [
    {
      label: '1 压缩存缓存',
      state: {
        stepIndex: 0,
        phase: 'compress',
        formulaTex:
          '$\\bar{c}_1^{KV}=[1,2]^\\top,\\; \\bar{c}_2^{KV}=[2,1]^\\top\\in\\mathbb{R}^{d_c}$',
      },
      caption:
        '历史位置仅把低秩潜向量 $\\bar{c}_j^{KV}$ 与共享位置键写入缓存，不保存解压后的多头 $K, V$。',
    },
    {
      label: '2 吸收 K 投影',
      state: {
        stepIndex: 1,
        phase: 'absorb_k',
        formulaTex:
          '$\\tilde{q}_{t,1}^C = (W_1^{UK})^\\top q_{t,1}^C = \\begin{bmatrix}1&1\\\\0&1\\end{bmatrix}\\begin{bmatrix}1\\\\1\\end{bmatrix} = [2,1]^\\top$',
      },
      caption:
        '在 Decode 步把键值上投影矩阵转置右乘到当前查询 $q_{t,1}^C$ 上，得到留在潜空间的吸收态查询 $\\tilde{q}_{t,1}^C$。',
    },
    {
      label: '3 潜空间打分',
      state: {
        stepIndex: 2,
        phase: 'score',
        formulaTex:
          '$\\tilde{q}_{t,1}^{C\\top}\\bar{c}_j^{KV} = [4, 5],\\; \\alpha = \\mathrm{Softmax}([4,5]/\\sqrt{2}) \\approx [0.33, 0.67]$',
      },
      caption:
        '吸收查询直接与缓存中的 $\\bar{c}_j^{KV}$ 做点积得 $[4, 5]$，与先解压 $K$ 再点积的结果精确相等。',
    },
    {
      label: '4 低秩加权和',
      state: {
        stepIndex: 3,
        phase: 'weighted',
        formulaTex:
          '$\\tilde{o}_{t,1} = 0.33\\bar{c}_1^{KV} + 0.67\\bar{c}_2^{KV} \\approx [1.67, 1.33]^\\top$',
      },
      caption:
        'Softmax 权重直接在低秩缓存空间 $\\mathbb{R}^{d_c}$ 对 $\\bar{c}_j^{KV}$ 加权求和，仍不解压历史 $V$。',
    },
    {
      label: '5 还原输出头',
      state: {
        stepIndex: 4,
        phase: 'project_v',
        formulaTex:
          '$o_{t,1} = W_1^{UV}\\tilde{o}_{t,1} = \\begin{bmatrix}1&1\\\\0&1\\end{bmatrix}\\begin{bmatrix}1.67\\\\1.33\\end{bmatrix} = [3.00, 1.33]^\\top$',
      },
      caption:
        '全历史归约完成后才对单个汇总向量 $\\tilde{o}_{t,1}$ 乘一次 $W_1^{UV}$ 并经 $W^O$ 输出，与解压全部历史 $V$ 分毫不差。',
    },
  ];
}
