import { useState } from 'react';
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
} from '@/interactive/kit';

export type CgConfigMode = 'NONE' | 'PIECEWISE' | 'FULL' | 'FULL_DECODE_ONLY';
export type BatchKind = 'uniform' | 'mixed';
export type LayerSegId = 'sub0' | 'attn' | 'sub2';
type RuntimeMode = 'NONE' | 'PIECEWISE' | 'FULL';

const MODE_TUPLES: Record<CgConfigMode, { decode: RuntimeMode; mixed: RuntimeMode }> = {
  NONE: { decode: 'NONE', mixed: 'NONE' },
  PIECEWISE: { decode: 'PIECEWISE', mixed: 'PIECEWISE' },
  FULL: { decode: 'FULL', mixed: 'FULL' },
  FULL_DECODE_ONLY: { decode: 'FULL', mixed: 'NONE' },
};

interface LayerSegSpec {
  id: LayerSegId;
  x: number;
  title: string;
  sub: string;
}

const LAYER_SEGS: readonly LayerSegSpec[] = [
  { id: 'sub0', x: 28, title: 'submod_0', sub: 'RMSNorm + QKV + RoPE' },
  { id: 'attn', x: 253, title: 'submod_1', sub: 'Attention + KV 写回' },
  { id: 'sub2', x: 478, title: 'submod_2', sub: 'OutProj + SwiGLU' },
];

function getLayerVisual(
  segId: LayerSegId,
  runtime: RuntimeMode,
): { badge: string; tone: AnyTone; hatched?: boolean; note: string } {
  if (runtime === 'FULL') {
    return {
      badge: segId === 'attn' ? 'FULL 整图内 (透传)' : 'FULL 整图内',
      tone: 'active',
      note:
        segId === 'attn'
          ? 'FULL 模式下外层设置运行时为 FULL，内层分段包装透传，注意力与前后层一同录进单张 CUDA Graph。'
          : '纯张量段由外层 ModelCudaGraphManager 统一录进整网静态图，单次 cudaGraphLaunch 连续执行。',
    };
  }
  if (runtime === 'PIECEWISE') {
    if (segId === 'attn') {
      return {
        badge: '图外 Eager 执行',
        tone: 'highlight',
        hatched: true,
        note: '注意力算子属于 splitting_ops 边界，被切到静态图外以 Eager 方式动态调度变长 KV 块表。',
      };
    }
    return {
      badge: 'CUDAGraphWrapper',
      tone: 'done',
      note: '纯张量前向段封装为独立 PIECEWISE 静态图，运行期由 execution_fn 按 token 桶重放。',
    };
  }
  return {
    badge: '原生 Eager 发射',
    tone: 'highlight',
    hatched: segId === 'attn',
    note: 'NONE 模式跳过所有静态图封装，CPU 逐算子原生下发，无需静态地址固化或尾槽填充。',
  };
}

export default function CudaGraphModeInteractive({
  title = '图 9：CUDAGraphMode 批型路由、层级载体与 B_real=3 分桶填充',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const [mode, setMode] = useState<CgConfigMode>('FULL_DECODE_ONLY');
  const [batchKind, setBatchKind] = useState<BatchKind>('uniform');
  const [selSeg, setSelSeg] = useState<LayerSegId>('attn');
  const [hoverSeg, setHoverSeg] = useState<LayerSegId | null>(null);

  const tuple = MODE_TUPLES[mode];
  const runtime: RuntimeMode = batchKind === 'uniform' ? tuple.decode : tuple.mixed;
  const activeSegId = hoverSeg ?? selSeg;
  const activeLayerVis = getLayerVisual(activeSegId, runtime);

  const isPadded = runtime !== 'NONE';
  const payloadRatio = batchKind === 'uniform' ? (isPadded ? 0.75 : 1) : isPadded ? 22 / 32 : 1;

  const modeSummary =
    batchKind === 'uniform'
      ? isPadded
        ? `Uniform Decode (B_real=3) 路由至 ${runtime} 分桶 B_cap=4，第 3 槽写入 PAD_SLOT_ID=-1`
        : 'Uniform Decode (B_real=3) 落入 NONE 原生 Eager，按真实 3 条请求执行'
      : runtime === 'FULL'
        ? 'Mixed 混合批 (T=22) 路由至 FULL (需 ALWAYS 注意力支持)，填充至 T_cap=32'
        : runtime === 'PIECEWISE'
          ? 'Mixed 混合批 (T=22) 路由至 PIECEWISE (T_cap=32)，注意力保持图外 Eager'
          : 'Mixed 混合批 (T=22) 在当前模式下退回 NONE 原生 Eager，避免静态图过度填充';

  const caption = `${modeSummary}。当前关注 ${activeSegId}：${activeLayerVis.note}`;

  return (
    <InteractiveFigure
      title={title}
      label="vLLM CUDAGraphMode 批型分发、层级执行载体与分桶尾部填充"
      caption={caption}
      onReset={() => {
        setMode('FULL_DECODE_ONLY');
        setBatchKind('uniform');
        setSelSeg('attn');
        setHoverSeg(null);
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 CUDAGraphMode 配置模式"
          value={mode}
          onChange={(nextMode) => {
            setHoverSeg(null);
            setSelSeg('attn');
            setMode(nextMode);
          }}
          options={[
            { id: 'NONE', label: 'NONE' },
            { id: 'PIECEWISE', label: 'PIECEWISE' },
            { id: 'FULL', label: 'FULL' },
            { id: 'FULL_DECODE_ONLY', label: 'FULL_DECODE_ONLY' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <Segmented
              ariaLabel="切换输入批次形态"
              value={batchKind}
              onChange={(nextBatch) => {
                setHoverSeg(null);
                setSelSeg('attn');
                setBatchKind(nextBatch);
              }}
              options={[
                { id: 'uniform', label: 'Uniform Decode (B_real=3)' },
                { id: 'mixed', label: 'Mixed Prefill+Decode (T=22)' },
              ]}
            />
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-play-status">
              {`(${tuple.decode}, ${tuple.mixed}) -> runtime=${runtime}`}
            </span>
          </div>
        </div>
      }
    >
      <ModeStageSvg
        mode={mode}
        runtime={runtime}
        batchKind={batchKind}
        activeSegId={activeSegId}
        payloadRatio={payloadRatio}
        onSelectSeg={setSelSeg}
        onHoverSeg={setHoverSeg}
      />
    </InteractiveFigure>
  );
}

function ModeStageSvg({
  mode,
  runtime,
  batchKind,
  activeSegId,
  payloadRatio,
  onSelectSeg,
  onHoverSeg,
}: {
  mode: CgConfigMode;
  runtime: RuntimeMode;
  batchKind: BatchKind;
  activeSegId: LayerSegId;
  payloadRatio: number;
  onSelectSeg: (id: LayerSegId) => void;
  onHoverSeg: (id: LayerSegId | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const tuple = MODE_TUPLES[mode];
  const isPadded = runtime !== 'NONE';

  const outerTone: AnyTone =
    runtime === 'FULL' ? 'active' : runtime === 'PIECEWISE' ? 'done' : 'highlight';
  const outerTitle =
    runtime === 'FULL'
      ? 'ModelCudaGraphManager: FULL 单次 cudaGraphLaunch 整图重放 (内层分段包装透传)'
      : runtime === 'PIECEWISE'
        ? 'execution_fn 分段调度: submod_0 与 submod_2 走静态图，submod_1 保持 Eager'
        : 'NONE 原生 Eager 路径: 逐算子发射执行，无静态图缓冲填充约束';

  const slots =
    batchKind === 'uniform'
      ? [
          { title: 'Req 0 (q=1)', sub: 'slot=12 · q_loc=0', tone: 'active' as AnyTone, pad: false },
          { title: 'Req 1 (q=1)', sub: 'slot=19 · q_loc=1', tone: 'active' as AnyTone, pad: false },
          { title: 'Req 2 (q=1)', sub: 'slot=25 · q_loc=2', tone: 'active' as AnyTone, pad: false },
          isPadded
            ? {
                title: 'PAD 尾槽 3',
                sub: 'is_padding=True · -1',
                tone: 'highlight' as AnyTone,
                pad: true,
              }
            : {
                title: '未启用第 4 槽',
                sub: 'Eager 按 B=3 执行',
                tone: 'neutral' as AnyTone,
                pad: true,
              },
        ]
      : [
          { title: 'Decode R0', sub: '1 token · slot=12', tone: 'active' as AnyTone, pad: false },
          { title: 'Decode R1', sub: '1 token · slot=19', tone: 'active' as AnyTone, pad: false },
          { title: 'Prefill R2', sub: '20 tokens · 打破均一', tone: 'done' as AnyTone, pad: false },
          isPadded
            ? {
                title: 'PAD 10 token',
                sub: 'T=22 -> T_cap=32',
                tone: 'highlight' as AnyTone,
                pad: true,
              }
            : {
                title: '无分桶填充',
                sub: 'Eager 按 T=22 直跑',
                tone: 'neutral' as AnyTone,
                pad: true,
              },
        ];

  return (
    <SvgStage
      width={700}
      height={332}
      ariaLabel="CUDAGraphMode 层级执行模式与静态输入分桶填充结构图"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={122}
        items={[
          { label: 'FULL 整图 / 请求', tone: 'active' },
          { label: 'PIECEWISE / Prefill', tone: 'done' },
          { label: 'Eager / PAD 尾槽', tone: 'highlight', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={255}
        anchor="end"
        size={11.5}
        tone={outerTone}
        tex={`(${tuple.decode},\\;${tuple.mixed}) \\xrightarrow{\\text{${batchKind}}} \\text{${runtime}}`}
      />

      {/* Tier 1: Outer Graph Container & 3 Layer Segments */}
      <g>
        <rect
          x={16}
          y={42}
          width={668}
          height={112}
          rx={4}
          fill={runtime === 'FULL' ? toneFillVar('active') : 'var(--wisp-surface)'}
          stroke={toneStrokeVar(outerTone)}
          strokeWidth={runtime === 'FULL' ? 1.6 : 1.15}
          strokeDasharray={runtime === 'FULL' ? undefined : '5 3'}
        />
        <text x={28} y={60} className="wisp-svg-title" fill={toneStrokeVar(outerTone)}>
          {outerTitle}
        </text>

        {/* Gliding segment focus outline */}
        <g
          className="wisp-svg-glide"
          style={{
            transform: `translateX(${(LAYER_SEGS.find((s) => s.id === activeSegId) ?? LAYER_SEGS[1]).x}px)`,
          }}
          pointerEvents="none"
        >
          <rect
            x={-3}
            y={71}
            width={200}
            height={72}
            rx={5}
            fill="none"
            stroke={toneStrokeVar(getLayerVisual(activeSegId, runtime).tone)}
            strokeWidth={1.9}
          />
        </g>

        {LAYER_SEGS.map((seg, idx) => {
          const vis = getLayerVisual(seg.id, runtime);
          const isSel = seg.id === activeSegId;

          return (
            <g key={seg.id}>
              {idx < LAYER_SEGS.length - 1 && (
                <FlowPath
                  d={`M ${seg.x + 194} 106 L ${LAYER_SEGS[idx + 1].x} 106`}
                  tone={runtime === 'FULL' ? 'active' : 'done'}
                  flow={runtime !== 'NONE'}
                  dashed={runtime === 'NONE'}
                  strokeWidth={1.7}
                />
              )}
              <InteractiveCell
                label={`模型段 ${seg.title}`}
                active={isSel}
                onActivate={() => onSelectSeg(seg.id)}
                onHover={(h) => onHoverSeg(h ? seg.id : null)}
              >
                <rect
                  x={seg.x}
                  y={74}
                  width={194}
                  height={66}
                  rx={4}
                  fill={vis.hatched ? hatch(vis.tone) : toneFillVar(vis.tone)}
                  stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(vis.tone)}
                  strokeWidth={isSel ? 2.2 : 1.2}
                  strokeDasharray={vis.hatched ? '4 2' : undefined}
                />
                <text
                  x={seg.x + 97}
                  y={93}
                  textAnchor="middle"
                  className="wisp-svg-mono"
                  fill="var(--wisp-fg)"
                >
                  {seg.title}
                </text>
                <text x={seg.x + 97} y={110} textAnchor="middle" className="wisp-svg-note">
                  {seg.sub}
                </text>
                <rect
                  x={seg.x + 22}
                  y={117}
                  width={150}
                  height={18}
                  rx={3}
                  fill="var(--wisp-bg)"
                  stroke={toneStrokeVar(vis.tone)}
                  strokeWidth={0.9}
                />
                <text
                  x={seg.x + 97}
                  y={130}
                  textAnchor="middle"
                  className="wisp-svg-mono"
                  fill={toneStrokeVar(vis.tone)}
                >
                  {vis.badge}
                </text>
              </InteractiveCell>
            </g>
          );
        })}
      </g>

      {/* Dispatch FlowPath from InputBuffers up to Outer Graph */}
      <FlowPath d="M 350 184 L 350 156" tone={outerTone} flow speed="fast" strokeWidth={1.9} />

      {/* Tier 2: Static InputBuffers & Bucket Padding */}
      <text x={16} y={182} className="wisp-svg-title">
        {batchKind === 'uniform'
          ? isPadded
            ? 'InputBuffers 静态分桶：B_real = 3 -> B_cap = 4'
            : 'InputBuffers：按真实 B_real = 3 直跑（无分桶填充）'
          : isPadded
            ? 'InputBuffers 静态分桶：T_real = 22 -> T_cap = 32'
            : 'InputBuffers：按真实 T_real = 22 直跑（无分桶填充）'}
      </text>
      <SvgTex
        x={684}
        y={180}
        width={290}
        anchor="end"
        size={11.5}
        tone={isPadded ? 'highlight' : 'done'}
        tex={
          batchKind === 'uniform'
            ? isPadded
              ? '\\text{q\\_start}=[0,1,2,3,\\mathbf{3}],\\; \\text{slot}[3]=-1'
              : '\\text{q\\_start}=[0,1,2,3]\\;(\\text{无尾槽})'
            : isPadded
              ? '\\text{is\\_padding}[22{:}32]=\\text{True},\\; T_{\\text{cap}}=32'
              : 'T_{\\text{real}}=22\\;(\\text{免静态填充})'
        }
      />

      {slots.map((slot, idx) => {
        const sx = 16 + idx * 170;
        const inactiveUnpadded = !isPadded && slot.pad;
        return (
          <g key={`slot-${idx}`} opacity={inactiveUnpadded ? 0.5 : 1}>
            <rect
              x={sx}
              y={196}
              width={158}
              height={54}
              rx={4}
              fill={slot.pad && isPadded ? hatch(slot.tone) : toneFillVar(slot.tone)}
              stroke={toneStrokeVar(slot.tone)}
              strokeWidth={1.2}
              strokeDasharray={slot.pad ? '4 2' : undefined}
            />
            <text
              x={sx + 79}
              y={218}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill={toneStrokeVar(slot.tone)}
            >
              {slot.title}
            </text>
            <text x={sx + 79} y={237} textAnchor="middle" className="wisp-svg-note">
              {slot.sub}
            </text>
          </g>
        );
      })}

      {/* Bottom Summary Bars & Constraints */}
      <g>
        <line x1={16} y1={266} x2={684} y2={266} stroke="var(--wisp-border)" strokeWidth={1} />
        <VisualBar
          x={16}
          y={278}
          labelWidth={112}
          maxWidth={340}
          height={14}
          ratio={payloadRatio}
          label="有效算力载荷"
          valueText={
            batchKind === 'uniform'
              ? isPadded
                ? '3 / 4 槽 (75% · 1 填充槽)'
                : '3 / 3 槽 (100% · 无图加速)'
              : isPadded
                ? '22 / 32 (68.8% · 10 填充槽)'
                : '22 / 22 (100% · 无图加速)'
          }
          tone={isPadded ? 'active' : 'highlight'}
        />

        <SvgTex
          x={16}
          y={312}
          width={420}
          anchor="start"
          size={11.5}
          muted
          text={
            mode === 'FULL' && batchKind === 'mixed'
              ? '注意：Mixed 批走 FULL 需全模型具备 ALWAYS 注意力支持，否则自动降级'
              : mode === 'FULL_DECODE_ONLY' && batchKind === 'mixed'
                ? 'FULL_DECODE_ONLY 下混批主动降回 NONE，避免为长 Prefill 预留巨大全图池'
                : '尾部填充 slot_mappings=-1 阻止越界写入 KV Cache'
          }
        />
        <SvgTex
          x={684}
          y={312}
          width={220}
          anchor="end"
          size={11.5}
          tone={outerTone}
          tex={
            runtime === 'FULL'
              ? '\\text{Host Launch} = 1\\text{ 次/步}'
              : runtime === 'PIECEWISE'
                ? '\\text{Host Launch} = 2\\text{ 段} + \\text{Attn}'
                : '\\text{Host Launch} = \\text{全量 Eager}'
          }
        />
      </g>
    </SvgStage>
  );
}
