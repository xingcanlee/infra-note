import { useRef, useState } from 'react';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  MiniCodePanel,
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
  type MiniCodeLine,
} from '@/interactive/kit';

export type CompileTraceMode = 'full_split' | 'graph_break';
export type FxNodeId = 'sub0' | 'split' | 'sub2' | 'exec';

const COMPILE_MODES: readonly CompileTraceMode[] = ['full_split', 'graph_break'];

interface FxNodeSpec {
  id: FxNodeId;
  y: number;
  title: string;
  badge: string;
  tone: AnyTone;
  hatched?: boolean;
  texSummary: string;
  note: string;
}

function getFxNodes(mode: CompileTraceMode): readonly FxNodeSpec[] {
  if (mode === 'full_split') {
    return [
      {
        id: 'sub0',
        y: 42,
        title: 'submod_0 · Norm+QKV+RoPE',
        badge: 'Inductor 融合',
        tone: 'done',
        texSummary: '\\text{submod}_0 \\to \\text{Triton 融合 (3 趟 HBM)}',
        note: '前置算子保持纯张量语义，TorchInductor 融为单个 Triton Kernel 并按 RangeEntry 缓存。',
      },
      {
        id: 'split',
        y: 96,
        title: 'splitting_ops · unified_attn',
        badge: 'Custom Op 切段',
        tone: 'highlight',
        texSummary: '\\text{mutates\\_args} \\Rightarrow \\text{无 Break 隔离}',
        note: '注意力封装为 Custom Op，依靠 mutates_args 与 fake_impl 维持整图连续，仅在 split_graph 切出 Eager 段。',
      },
      {
        id: 'sub2',
        y: 150,
        title: 'submod_2 · OutProj+SwiGLU',
        badge: 'Inductor 融合',
        tone: 'done',
        texSummary: '\\text{submod}_2 \\to \\text{SiLU} \\odot \\text{Up 融合}',
        note: '后半段残差与 SwiGLU 独立编译进 TorchInductor 静态产物，外层可再套分段静态图。',
      },
      {
        id: 'exec',
        y: 204,
        title: 'execution_fn 三段 · 0 Guard',
        badge: '无 Guard 直达',
        tone: 'done',
        texSummary: '\\text{guard\\_filter\\_fn} \\equiv \\text{False}',
        note: 'TorchCompileWithNoGuardsWrapper 跳过全部运行时 Guard 检查，变长批大小直接命中缓存。',
      },
    ];
  }

  return [
    {
      id: 'sub0',
      y: 42,
      title: 'submod_0 · Norm+QKV+RoPE',
      badge: 'Inductor 碎图 A',
      tone: 'done',
      texSummary: '\\text{submod}_0 \\to \\text{独立碎图 A}',
      note: '断点前的算子被独立编译成第一张碎图，无法与后续层共享调度上下文。',
    },
    {
      id: 'split',
      y: 96,
      title: 'seq_len.item() 同步断点',
      badge: 'Graph Break',
      tone: 'error',
      hatched: true,
      texSummary: '\\text{.item()} \\Rightarrow \\text{阻塞同步并撕裂图}',
      note: '数据依赖的 .item() 迫使 CPU 等待设备返回标量，TorchDynamo 中断追踪并退回 Python 栈帧。',
    },
    {
      id: 'sub2',
      y: 150,
      title: 'python_attn() 退回 Python',
      badge: 'Eager 回退',
      tone: 'error',
      hatched: true,
      texSummary: '\\text{Frame Fallback} \\to \\text{逐算子发射}',
      note: '断点后的动态注意力直接在 Python 解释器逐算子发射，丢失跨算子调度与静态图封装机会。',
    },
    {
      id: 'exec',
      y: 204,
      title: 'submod_1 · OutProj+SwiGLU',
      badge: 'Guard 触发编译',
      tone: 'highlight',
      texSummary: '\\text{Eq}(\\text{Mod}(s_{72}, 128), 0)',
      note: '后半段被撕成第二张孤立碎图，且隐式取模与 0/1 步长 Guard 在长度变化时触发在线重新编译。',
    },
  ];
}

function getCodeLines(mode: CompileTraceMode, sel: FxNodeId): readonly MiniCodeLine[] {
  if (mode === 'full_split') {
    return [
      {
        text: 'x = rms_norm(hidden_states)',
        active: sel === 'sub0',
        tone: 'done',
      },
      {
        text: 'q, k, v = rope(qkv_proj(x))',
        active: sel === 'sub0',
        tone: 'done',
      },
      {
        text: 'o = unified_attention(q, k, v)',
        active: sel === 'split',
        tone: 'highlight',
      },
      {
        text: 'y = out_proj(o) + hidden_states',
        active: sel === 'sub2',
        tone: 'done',
      },
      {
        text: 'out = w_down(silu(gate) * up)',
        active: sel === 'sub2',
        tone: 'done',
      },
      {
        text: '# fullgraph=True, skip_all_guards',
        active: sel === 'exec',
        dimmed: sel !== 'exec',
        tone: 'done',
      },
    ];
  }

  return [
    {
      text: 'x = rms_norm(hidden_states)',
      active: sel === 'sub0',
      tone: 'done',
    },
    {
      text: 'q, k, v = rope(qkv_proj(x))',
      active: sel === 'sub0',
      tone: 'done',
    },
    {
      text: 'if seq_len.item() > 128:  # Break',
      active: sel === 'split',
      tone: 'error',
    },
    {
      text: '  o = python_attn(q, k, v) # Eager',
      active: sel === 'sub2',
      tone: 'error',
    },
    {
      text: 'out = w_down(silu(gate) * up)',
      active: sel === 'exec',
      tone: 'highlight',
    },
    {
      text: '# 退回 Python 栈帧 + Mod Guard 重新编译',
      dimmed: true,
    },
  ];
}

export default function DynamoGraphBreakInteractive({
  title = '图 6：TorchDynamo 全图捕获、Graph Break 与 splitting_ops 分段对照',
}: {
  title?: string;
}) {
  assertMaxHues(['done', 'highlight', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<CompileTraceMode>('full_split');
  const [selNode, setSelNode] = useState<FxNodeId>('split');
  const [hoverNode, setHoverNode] = useState<FxNodeId | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 3,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${mode}-${selNode}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const nextMode = COMPILE_MODES[(COMPILE_MODES.indexOf(mode) + 1) % COMPILE_MODES.length];
          setMode(nextMode);
          setSelNode('split');
          setHoverNode(null);
        }
      : undefined,
  });

  const activeId = hoverNode ?? selNode;
  const effBeat = hoverNode !== null ? seq.totalBeats - 1 : seq.beat;
  const nodes = getFxNodes(mode);
  const activeNode = nodes.find((n) => n.id === activeId) ?? nodes[1];

  const caption =
    mode === 'full_split'
      ? `全图捕获模式（选中 ${activeNode.title}）：${activeNode.note}`
      : `Graph Break 回退（选中 ${activeNode.title}）：${activeNode.note}`;

  return (
    <InteractiveFigure
      title={title}
      label="TorchDynamo 全图捕获与 Graph Break 分段路径对比"
      caption={caption}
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
        label: tourPlaying ? '停止模式轮播' : '全图与断点对照连播',
      }}
      onReset={() => {
        setTourPlaying(false);
        setMode('full_split');
        setSelNode('split');
        setHoverNode(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 TorchDynamo 追踪模式"
          value={mode}
          onChange={(nextMode) => {
            setTourPlaying(false);
            setHoverNode(null);
            setSelNode('split');
            if (nextMode === mode) seq.restart();
            else setMode(nextMode);
          }}
          options={[
            { id: 'full_split', label: '全图捕获' },
            { id: 'graph_break', label: 'Graph Break 回退' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <span className="wisp-tl-bar__hint">
              点击或悬停右侧 FX 节点，联动高亮左侧前向源码与分段产物边界
            </span>
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-play-status">
              {mode === 'full_split'
                ? '1 整图 -> 2 编译段 + 1 Custom Op · 0 Guard'
                : '2 碎图 + Python 帧回退 · 触发重新编译'}
            </span>
          </div>
        </div>
      }
    >
      <DynamoSvgStage
        mode={mode}
        beat={effBeat}
        activeId={activeId}
        activeNode={activeNode}
        nodes={nodes}
        onSelectNode={(id) => {
          setTourPlaying(false);
          if (id === selNode) seq.restart();
          else setSelNode(id);
        }}
        onHoverNode={setHoverNode}
      />
    </InteractiveFigure>
  );
}

function DynamoSvgStage({
  mode,
  beat,
  activeId,
  activeNode,
  nodes,
  onSelectNode,
  onHoverNode,
}: {
  mode: CompileTraceMode;
  beat: number;
  activeId: FxNodeId;
  activeNode: FxNodeSpec;
  nodes: readonly FxNodeSpec[];
  onSelectNode: (id: FxNodeId) => void;
  onHoverNode: (id: FxNodeId | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const isFull = mode === 'full_split';
  const codeLines = getCodeLines(mode, activeId);

  return (
    <SvgStage width={700} height={310} ariaLabel="TorchDynamo 前向代码与 FX 分段节点交互追踪画布">
      <SvgLegend
        x={16}
        y={10}
        itemGap={132}
        items={[
          { label: 'Inductor 编译子图', tone: 'done' },
          { label: 'splitting_ops / Guard', tone: 'highlight' },
          { label: 'Graph Break 回退', tone: 'error', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={240}
        anchor="end"
        size={11.5}
        tone={isFull ? 'done' : 'error'}
        tex={
          isFull
            ? '\\text{FX}_{\\text{full}} \\to \\text{submod}_0 \\oplus \\text{Attn} \\oplus \\text{submod}_2'
            : '\\text{.item()} \\Rightarrow \\text{Break} \\to 2\\text{ 碎图} + \\text{Python}'
        }
      />

      {/* Left Column: Synchronized MiniCodePanel */}
      {beat === 0 && (
        <rect
          x={13}
          y={39}
          width={278}
          height={165}
          rx={5}
          fill="none"
          stroke={toneStrokeVar(activeNode.tone)}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <MiniCodePanel
        x={16}
        y={42}
        width={272}
        lineHeight={22}
        title={isFull ? 'TorchCompileWithNoGuardsWrapper' : '默认 torch.compile (含同步断点)'}
        lines={codeLines}
      />

      {/* Left-side formula badge under MiniCodePanel */}
      <g className="wisp-svg-fade" opacity={beat === 0 ? 0.36 : 1}>
        <rect
          x={16}
          y={214}
          width={272}
          height={28}
          rx={3}
          fill={toneFillVar(activeNode.tone)}
          stroke={toneStrokeVar(activeNode.tone)}
          strokeWidth={1.1}
        />
        <SvgTex
          x={152}
          y={228}
          width={256}
          size={11.5}
          tone={activeNode.tone}
          tex={activeNode.texSummary}
        />
      </g>

      {/* Cross-column FlowPath connecting MiniCodePanel to selected FX node */}
      <g
        className="wisp-svg-glide"
        style={{ transform: `translateY(${activeNode.y + 19}px)` }}
        opacity={beat >= 1 ? 1 : 0.22}
      >
        <FlowPath
          d="M 288 0 L 310 0"
          tone={activeNode.tone}
          flow={beat >= 1}
          speed="fast"
          strokeWidth={2}
        />
      </g>

      {/* Gliding focus ring around selected FX node */}
      <g
        className="wisp-svg-glide"
        style={{ transform: `translateY(${activeNode.y}px)` }}
        opacity={beat >= 1 ? 1 : 0.25}
        pointerEvents="none"
      >
        <rect
          x={309}
          y={-3}
          width={378}
          height={44}
          rx={5}
          fill="none"
          stroke={toneStrokeVar(activeNode.tone)}
          strokeWidth={1.8}
          className={beat >= 1 ? 'wisp-svg-pulse' : undefined}
        />
      </g>

      {/* Right Column: Clickable FX Node Flow */}
      {nodes.map((node, idx) => {
        const isSel = node.id === activeId;
        const nextNode = nodes[idx + 1];
        const nodeVisible =
          beat >= 2 ? 1 : beat === 1 ? (idx <= 2 ? 1 : 0.42) : idx === 0 ? 0.55 : 0.3;

        return (
          <g key={node.id} className="wisp-svg-fade" opacity={nodeVisible}>
            {nextNode && (
              <FlowPath
                d={`M 498 ${node.y + 38} L 498 ${nextNode.y}`}
                tone={mode === 'graph_break' && idx >= 1 ? 'error' : 'done'}
                dashed={mode === 'graph_break' && (idx === 1 || idx === 2)}
                flow={beat >= 1 && (isFull || idx === 0)}
                dimmed={beat === 0}
                strokeWidth={1.6}
              />
            )}
            <InteractiveCell
              label={`FX 节点：${node.title}`}
              active={isSel}
              onActivate={() => onSelectNode(node.id)}
              onHover={(h) => onHoverNode(h ? node.id : null)}
            >
              <rect
                x={312}
                y={node.y}
                width={372}
                height={38}
                rx={4}
                fill={node.hatched ? hatch(node.tone) : toneFillVar(node.tone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(node.tone)}
                strokeWidth={isSel ? 2.2 : 1.2}
                strokeDasharray={node.hatched ? '4 2' : undefined}
              />
              <text x={324} y={node.y + 23} className="wisp-svg-mono" fill="var(--wisp-fg)">
                {node.title}
              </text>
              <rect
                x={548}
                y={node.y + 8}
                width={126}
                height={22}
                rx={3}
                fill="var(--wisp-bg)"
                stroke={toneStrokeVar(node.tone)}
                strokeWidth={1}
              />
              <text
                x={611}
                y={node.y + 23}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill={toneStrokeVar(node.tone)}
              >
                {node.badge}
              </text>
            </InteractiveCell>
          </g>
        );
      })}

      {/* Bottom Comparison Bars */}
      <g className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.36}>
        <line x1={16} y1={252} x2={684} y2={252} stroke="var(--wisp-border)" strokeWidth={1} />
        <VisualBar
          x={16}
          y={261}
          labelWidth={120}
          maxWidth={380}
          height={14}
          ratio={isFull ? 1 : 0.52}
          label="整图追踪连续度"
          valueText={isFull ? '100% (1 整图切 2 编译段)' : '52% (撕裂 2 段 + Python 帧)'}
          tone={isFull ? 'done' : 'error'}
          hatched={!isFull}
        />
        <VisualBar
          x={16}
          y={284}
          labelWidth={120}
          maxWidth={380}
          height={14}
          ratio={isFull ? 0.04 : 0.85}
          label="在线 Guard 重新编译"
          valueText={isFull ? '0 次 (skip_all_guards)' : '2+ 次 (0/1 与 Mod Guard)'}
          tone={isFull ? 'done' : 'highlight'}
        />
      </g>
    </SvgStage>
  );
}
