import './evolution.css';
import { useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  SvgLegend,
  SvgStage,
  SvgTex,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  type AnyTone,
} from '@/interactive/kit';

export type DeepSeekGenId = 'v2' | 'v3' | 'v32' | 'v4' | 'v41';
export type SeqLenId = '32k' | '128k';

export interface EvolutionStepState {
  gen: DeepSeekGenId;
  seqLen: SeqLenId;
  formulaTex: string;
}

interface GenSpec {
  id: DeepSeekGenId;
  short: string;
  name: string;
  kvPerTok: number;
  kvLabel: string;
  flops32k: number;
  flops128k: number;
  sparse32k: number;
  sparse128k: number;
  sparseLabel32k: string;
  sparseLabel128k: string;
  formula32k: string;
  formula128k: string;
  stages: readonly [
    { title: string; detail: string },
    { title: string; detail: string },
    { title: string; detail: string },
  ];
}

const SCOPES = [
  { id: 'encoder', label: '编码器' },
  { id: 'decoder', label: '解码器' },
  { id: 'pool', label: '候选池' },
] as const;
type Scope = (typeof SCOPES)[number]['id'];

function selection(n: number, scope: Scope) {
  const count =
    scope === 'encoder' ? Math.floor(n / 2) : scope === 'pool' ? Math.min(n, 2048 * 8) : n;
  const ratio = Math.min(512, count) / count;
  const label = `${(ratio * 100).toFixed(scope === 'pool' ? 3 : 2)}%`;
  return { count, ratio, label, formula: `\\frac{512}{${count}}=${label.replace('%', '\\%')}` };
}

function v41Ratios(scope: Scope) {
  const short = selection(32768, scope);
  const long = selection(131072, scope);
  return {
    sparse32k: short.ratio,
    sparse128k: long.ratio,
    sparseLabel32k: short.label,
    sparseLabel128k: long.label,
    formula32k: short.formula,
    formula128k: long.formula,
  };
}

// Count only index dot products and the main attention QK and AV operations.
// Both lengths exceed the window, Top-K and HSI candidate limits.
function attentionCost(n: number, gen: 'v4' | 'v41') {
  const mainRows = gen === 'v4' ? 43 * 128 + 21 * 512 + 20 * (n / 128) : 40 * 128 + 38 * 512;
  const indexRows = gen === 'v4' ? 21 * (n / 4) : 3 * (n / 2) + n + 4 * 16384;
  const indexHeads = gen === 'v4' ? 64 : 32;
  return (2 * (64 * (512 + 512) * mainRows + indexHeads * 128 * indexRows)) / 1e9;
}

const GEN_SPECS: readonly GenSpec[] = [
  {
    id: 'v2',
    short: 'V2',
    name: 'DeepSeek-V2',
    kvPerTok: 69120,
    kvLabel: '69,120 B',
    flops32k: 547.6,
    flops128k: 2190.4,
    sparse32k: 1.0,
    sparse128k: 1.0,
    sparseLabel32k: '100% (全长)',
    sparseLabel128k: '100% (全长)',
    formula32k: '\\text{KV}=60\\times 1152=69{,}120\\;\\text{B},\\; \\text{全序列 } 32\\text{K}',
    formula128k: '\\text{KV}=60\\times 1152=69{,}120\\;\\text{B},\\; \\text{全序列 } 128\\text{K}',
    stages: [
      { title: '1. 注意力与缓存', detail: '60 层 BF16 MLA（512+64 维，1,152 B/层）' },
      { title: '2. 稀疏筛选策略', detail: '稠密全历史注意力，未引入稀疏索引' },
      { title: '3. 专家路由', detail: '160 选 6 细粒度 MoE + 2 共享专家（21B 激活）' },
    ],
  },
  {
    id: 'v3',
    short: 'V3',
    name: 'DeepSeek-V3',
    kvPerTok: 70272,
    kvLabel: '70,272 B',
    flops32k: 556.7,
    flops128k: 2226.9,
    sparse32k: 1.0,
    sparse128k: 1.0,
    sparseLabel32k: '100% (全长)',
    sparseLabel128k: '100% (全长)',
    formula32k: '\\text{KV}=61\\times 1152=70{,}272\\;\\text{B},\\; \\text{全序列 } 32\\text{K}',
    formula128k: '\\text{KV}=61\\times 1152=70{,}272\\;\\text{B},\\; \\text{全序列 } 128\\text{K}',
    stages: [
      { title: '1. 注意力与缓存', detail: '61 层 BF16 MLA（1,152 B/层），矩阵吸收解码' },
      { title: '2. 稀疏筛选策略', detail: '读取全部历史潜变量，计算量随序列长度线性增长' },
      { title: '3. 专家与预测模块', detail: '256 选 8 无辅助损失 MoE + 因果 MTP-1' },
    ],
  },
  {
    id: 'v32',
    short: 'V3.2',
    name: 'DeepSeek-V3.2',
    kvPerTok: 48068,
    kvLabel: '48,068 B',
    flops32k: 67.5,
    flops128k: 165.8,
    sparse32k: 2048 / 32768,
    sparse128k: 2048 / 131072,
    sparseLabel32k: '6.25% (2048)',
    sparseLabel128k: '1.56% (2048)',
    formula32k:
      '\\text{KV}=61\\times(656+132)=48{,}068\\;\\text{B},\\; \\frac{2048}{32768}=6.25\\%',
    formula128k:
      '\\text{KV}=61\\times(656+132)=48{,}068\\;\\text{B},\\; \\frac{2048}{131072}=1.56\\%',
    stages: [
      { title: '1. 注意力与缓存', detail: '61 层 FP8 MLA（656 B 主 KV + 132 B 索引 K）' },
      { title: '2. 稀疏筛选策略', detail: '64×128 FP8 ReLU Lightning Indexer 选 Top-2048' },
      { title: '3. 值向量聚合', detail: '稀疏 MQA 仅对前 512 维内容加权求和' },
    ],
  },
  {
    id: 'v4',
    short: 'V4',
    name: 'DeepSeek-V4-Flash',
    kvPerTok: 3514,
    kvLabel: '3,514 B',
    flops32k: attentionCost(32768, 'v4'),
    flops128k: attentionCost(131072, 'v4'),
    sparse32k: 512 / 8192,
    sparse128k: 512 / 32768,
    sparseLabel32k: '6.25% (m=4)',
    sparseLabel128k: '1.56% (m=4)',
    formula32k:
      '\\text{KV}=3{,}514\\;\\text{B/tok}\\;(\\text{CSA } m=4),\\; \\frac{512}{8192}=6.25\\%',
    formula128k:
      '\\text{KV}=3{,}514\\;\\text{B/tok}\\;(\\text{CSA } m=4),\\; \\frac{512}{32768}=1.56\\%',
    stages: [
      { title: '1. 注意力与缓存', detail: '2 层 SWA，其余层交替使用 CSA 和 HCA' },
      { title: '2. 稀疏筛选策略', detail: 'CSA 选取 512 条记录，HCA 读取全部完整组' },
      { title: '3. 残差与输出投影', detail: 'mHC 四流残差，共享键值的注意力输出需逆旋转' },
    ],
  },
  {
    id: 'v41',
    short: 'V4.1',
    name: 'DeepSeek-V4.1-Flash',
    kvPerTok: 890,
    kvLabel: '890 B',
    flops32k: attentionCost(32768, 'v41'),
    flops128k: attentionCost(131072, 'v41'),
    ...v41Ratios('decoder'),
    stages: [
      { title: '1. 注意力与缓存', detail: '4 层写入，平均每个位置 2.5 槽，每槽 356 B' },
      { title: '2. 稀疏筛选策略', detail: 'L20 最多保留 16,384 个候选位置，4 层重新打分' },
      {
        title: '3. 条件记忆与投机解码',
        detail: 'Engram 记忆表含 196B 参数，DSpark 使用 3 层滑窗注意力',
      },
    ],
  },
] as const;

const GEN_OPTIONS = GEN_SPECS.map((g) => ({ id: g.id, label: g.short }));
const SEQ_OPTIONS = [
  { id: '32k' as const, label: '上下文 32K' },
  { id: '128k' as const, label: '上下文 128K' },
] as const;

export function buildDeepSeekEvolutionSteps(): Step<EvolutionStepState>[] {
  assertMaxHues(['active', 'done', 'highlight']);
  return GEN_SPECS.map((g) => ({
    label: g.short,
    state: {
      gen: g.id,
      seqLen: '128k',
      formulaTex: `$${g.formula128k}$`,
    },
    caption: `${g.name}：全局 KV 平均增量 ${g.kvLabel}，128K 下的全局记录选择比例 ${g.sparseLabel128k}。`,
  }));
}

export default function DeepSeekEvolutionInteractive({
  title = '图 5：DeepSeek 五代模型的全局 KV 平均增量、注意力计算量与记录选择比例',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const [gen, setGen] = useState<DeepSeekGenId>('v41');
  const [seqLen, setSeqLen] = useState<SeqLenId>('128k');
  const [hoveredGen, setHoveredGen] = useState<DeepSeekGenId | null>(null);

  const [scope, setScope] = useState<Scope>('decoder');
  const specs = GEN_SPECS.map((spec) =>
    spec.id === 'v41' ? { ...spec, ...v41Ratios(scope) } : spec,
  );
  const activeGen = hoveredGen ?? gen;
  const spec = specs.find((g) => g.id === activeGen) ?? GEN_SPECS[4];
  const is128k = seqLen === '128k';
  const flopsVal = is128k ? spec.flops128k : spec.flops32k;
  const sparseLabel = is128k ? spec.sparseLabel128k : spec.sparseLabel32k;

  const statusText = `${spec.name} · ${spec.kvLabel}/tok · 理论 ${flopsVal.toFixed(1)} GFLOPs · 选择比例 ${sparseLabel}`;

  const { count } = selection(is128k ? 131072 : 32768, scope);
  const denominator =
    spec.id === 'v41'
      ? `${SCOPES.find((s) => s.id === scope)?.label}中的 ${count.toLocaleString('en-US')} 条记录`
      : spec.id === 'v4'
        ? 'CSA 每层按 4 个位置压缩得到的记录'
        : '全部历史位置';
  const caption = `${spec.name} 的全局 KV 平均增量为 ${spec.kvLabel}/token，约为 V3 的 ${((spec.kvPerTok / 70272) * 100).toFixed(1)}%。选择比例为 ${sparseLabel}，分母为${denominator}，不计局部窗口。计算量为全模型的理论估算。`;

  return (
    <InteractiveFigure
      title={title}
      label="DeepSeek 五代模型的全局 KV 平均增量、注意力计算量与记录选择比例"
      wide
      caption={caption}
      onReset={() => {
        setGen('v41');
        setSeqLen('128k');
        setScope('decoder');
        setHoveredGen(null);
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 DeepSeek 模型代际"
          value={gen}
          onChange={(nextGen) => {
            setHoveredGen(null);
            setGen(nextGen);
          }}
          options={GEN_OPTIONS}
        />
      }
      controls={
        <>
          <div className="wisp-play-bar">
            <Segmented
              ariaLabel="切换上下文序列长度"
              value={seqLen}
              onChange={setSeqLen}
              options={SEQ_OPTIONS}
            />
          </div>
          {gen === 'v41' && (
            <div className="wisp-play-bar">
              <Segmented
                ariaLabel="V4.1 选择比例的分母"
                value={scope}
                onChange={setScope}
                options={SCOPES}
              />
            </div>
          )}
          <div className="ds-evolution-wide">
            <span className="wisp-play-status">{statusText}</span>
          </div>
        </>
      }
    >
      <div className="ds-evolution-wide">
        <EvolutionSvgStage
          gen={activeGen}
          specs={specs}
          seqLen={seqLen}
          onSelectGen={setGen}
          onHoverGen={setHoveredGen}
        />
      </div>
      <div className="ds-evolution-narrow">
        <strong>
          {spec.short} · {is128k ? '128K' : '32K'}
        </strong>
        <p>
          全局 KV 平均增量 {spec.kvLabel} / token
          <br />
          V3 基准 70,272 B，当前占 {((spec.kvPerTok / 70272) * 100).toFixed(1)}%
          <br />
          选择比例 {sparseLabel}
          <br />
          计算量约 {flopsVal.toFixed(1)} GFLOPs
        </p>
        {spec.stages.map(({ title, detail }) => (
          <div key={title}>
            <strong>{title}</strong>
            <br />
            {detail}
          </div>
        ))}
      </div>
    </InteractiveFigure>
  );
}

function EvolutionSvgStage({
  specs,
  gen,
  seqLen,
  onSelectGen,
  onHoverGen,
}: {
  gen: DeepSeekGenId;
  seqLen: SeqLenId;
  specs: readonly GenSpec[];
  onSelectGen: (g: DeepSeekGenId) => void;
  onHoverGen: (g: DeepSeekGenId | null) => void;
}) {
  const is128k = seqLen === '128k';
  const activeIdx = Math.max(
    0,
    specs.findIndex((g) => g.id === gen),
  );
  const activeSpec = specs[activeIdx] ?? GEN_SPECS[4];
  const activeRowY = 60 + activeIdx * 35 + 15;
  const maxFlops = is128k ? 2226.9 : 556.7;
  const maxKv = 70272;
  const stageTone: AnyTone =
    activeSpec.id === 'v4' || activeSpec.id === 'v41'
      ? 'done'
      : activeSpec.id === 'v32'
        ? 'active'
        : 'highlight';

  return (
    <SvgStage
      width={700}
      height={370}
      ariaLabel="DeepSeek V2 至 V4.1 五代架构 KV 字节、注意力计算量与记录选择比例对齐条形对比"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={122}
        items={[
          { label: '当前模型', tone: 'active' },
          { label: '压缩与稀疏注意力', tone: 'done' },
          { label: '稠密全量基线', tone: 'highlight' },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={280}
        anchor="end"
        size={11.5}
        tone="active"
        tex={is128k ? activeSpec.formula128k : activeSpec.formula32k}
      />

      {/* Column Headers */}
      <text x={20} y={48} className="wisp-svg-title">
        代际
      </text>
      <text x={82} y={48} className="wisp-svg-title">
        全局 KV 平均增量
      </text>
      <text x={294} y={48} className="wisp-svg-title">
        {`注意力计算量 (${is128k ? '128K' : '32K'})`}
      </text>
      <text x={508} y={48} className="wisp-svg-title">
        {`记录选择比例 (${is128k ? '128K' : '32K'})`}
      </text>

      {/* Aligned 5-Generation Comparison Rows */}
      {specs.map((row, idx) => {
        const ry = 60 + idx * 35;
        const isSel = row.id === gen;
        const flops = is128k ? row.flops128k : row.flops32k;
        const sparse = is128k ? row.sparse128k : row.sparse32k;
        const sparseLbl = is128k ? row.sparseLabel128k : row.sparseLabel32k;

        const kvRatio = Math.max(0.025, row.kvPerTok / maxKv);
        const flopsRatio = Math.max(0.025, flops / maxFlops);
        const sparseRatio = Math.max(0.025, sparse);

        const rowTone: AnyTone =
          row.id === 'v4' || row.id === 'v41' ? 'done' : row.id === 'v32' ? 'active' : 'highlight';
        const barTone: AnyTone = isSel ? 'active' : rowTone;

        const kvW = 132;
        const flW = 132;
        const spW = 92;

        return (
          <InteractiveCell
            key={row.id}
            label={`选择 ${row.name}`}
            active={isSel}
            onActivate={() => onSelectGen(row.id)}
            onHover={(h) => onHoverGen(h ? row.id : null)}
          >
            <rect
              x={14}
              y={ry}
              width={672}
              height={30}
              rx={3}
              className="wisp-svg-glide"
              fill={isSel ? toneFillVar('active') : 'var(--wisp-surface)'}
              stroke={isSel ? 'var(--wisp-accent)' : 'var(--wisp-border)'}
              strokeWidth={isSel ? 1.5 : 0.85}
              opacity={isSel ? 1 : 0.86}
            />
            <text
              x={24}
              y={ry + 19}
              className="wisp-svg-title"
              fill={isSel ? 'var(--wisp-accent)' : 'var(--wisp-fg)'}
            >
              {row.short}
            </text>

            {/* Metric 1: KV per token */}
            <rect
              x={82}
              y={ry + 7}
              width={kvW}
              height={16}
              rx={2}
              fill="var(--wisp-bg)"
              stroke="var(--wisp-border)"
              strokeWidth={0.8}
            />
            <rect
              x={82}
              y={ry + 7}
              width={Math.max(4, kvW * kvRatio)}
              height={16}
              rx={2}
              className="wisp-svg-bar-fill wisp-svg-glide"
              fill={toneFillVar(barTone)}
              stroke={toneStrokeVar(barTone)}
              strokeWidth={1.1}
            />
            <text x={220} y={ry + 19} className="wisp-svg-mono" fill="var(--wisp-fg)">
              {row.kvLabel}
            </text>

            {/* Metric 2: Attention FLOPs */}
            <rect
              x={294}
              y={ry + 7}
              width={flW}
              height={16}
              rx={2}
              fill="var(--wisp-bg)"
              stroke="var(--wisp-border)"
              strokeWidth={0.8}
            />
            <rect
              x={294}
              y={ry + 7}
              width={Math.max(4, flW * flopsRatio)}
              height={16}
              rx={2}
              className="wisp-svg-bar-fill wisp-svg-glide"
              fill={toneFillVar(barTone)}
              stroke={toneStrokeVar(barTone)}
              strokeWidth={1.1}
            />
            <text x={432} y={ry + 19} className="wisp-svg-mono" fill="var(--wisp-fg)">
              {`${flops.toFixed(1)}G`}
            </text>

            {/* Metric 3: Active Sparse Ratio */}
            <rect
              x={508}
              y={ry + 7}
              width={spW}
              height={16}
              rx={2}
              fill="var(--wisp-bg)"
              stroke="var(--wisp-border)"
              strokeWidth={0.8}
            />
            <rect
              x={508}
              y={ry + 7}
              width={Math.max(4, spW * sparseRatio)}
              height={16}
              rx={2}
              className="wisp-svg-bar-fill wisp-svg-glide"
              fill={toneFillVar(barTone)}
              stroke={toneStrokeVar(barTone)}
              strokeWidth={1.1}
            />
            <text x={606} y={ry + 19} className="wisp-svg-mono" fill="var(--wisp-fg)">
              {sparseLbl}
            </text>
          </InteractiveCell>
        );
      })}

      {/* Causal FlowPath from active generation row -> Stage 1..3 */}
      <FlowPath
        d={`M 14 ${activeRowY} L 6 ${activeRowY} L 6 308 L 16 308`}
        tone={stageTone}
        flow
        speed="fast"
        strokeWidth={1.7}
      />
      <FlowPath d="M 230 308 L 243 308" tone={stageTone} flow speed="fast" strokeWidth={1.7} />
      <FlowPath d="M 457 308 L 470 308" tone={stageTone} flow speed="fast" strokeWidth={1.7} />

      {/* Architecture Stage Callouts for Selected Generation */}
      <text x={16} y={252} className="wisp-svg-title">
        {`${activeSpec.name} 的架构特征`}
      </text>
      {activeSpec.stages.map((st, sIdx) => {
        const sx = 16 + sIdx * 227;
        return (
          <g key={st.title}>
            <rect
              x={sx}
              y={264}
              width={214}
              height={88}
              rx={4}
              className="wisp-svg-glide"
              fill={toneFillVar(stageTone)}
              stroke={toneStrokeVar(stageTone)}
              strokeWidth={1.4}
            />
            <text x={sx + 12} y={286} className="wisp-svg-title" fill={toneStrokeVar(stageTone)}>
              {st.title}
            </text>
            <foreignObject x={sx + 12} y={294} width={190} height={50}>
              <div className="wisp-svg-lbl" style={{ fontSize: '11.5px', lineHeight: '1.45' }}>
                {st.detail}
              </div>
            </foreignObject>
          </g>
        );
      })}
    </SvgStage>
  );
}
