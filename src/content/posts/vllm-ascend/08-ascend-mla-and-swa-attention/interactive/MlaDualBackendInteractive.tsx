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

export type MlaBackend = 'cuda' | 'ascend';
export type MlaPhase = 'prefill' | 'decode';
export type MlaFocusNode = 'query' | 'kv' | 'core' | 'vup';

export interface MlaDualBackendInteractiveProps {
  title?: string;
}

const LEGEND_ITEMS = [
  { label: 'Query / 吸收路径', tone: 'active' as const },
  { label: 'KV 潜缓存 (512+64)', tone: 'highlight' as const },
  { label: 'Cube / TensorCore 计算', tone: 'done' as const },
];

const TOUR_MODES: readonly { backend: MlaBackend; phase: MlaPhase }[] = [
  { backend: 'cuda', phase: 'decode' },
  { backend: 'cuda', phase: 'prefill' },
  { backend: 'ascend', phase: 'decode' },
  { backend: 'ascend', phase: 'prefill' },
];

export function MlaDualBackendInteractive({
  title = '图 9：MLA 双端在 Prefill 展开与 Decode 矩阵吸收间的路径与布局切换',
}: MlaDualBackendInteractiveProps) {
  assertMaxHues(['active', 'highlight', 'done']);

  const figureRef = useRef<HTMLElement>(null);
  const [backend, setBackend] = useState<MlaBackend>('cuda');
  const [phase, setPhase] = useState<MlaPhase>('decode');
  const [selNode, setSelNode] = useState<MlaFocusNode>('query');
  const [hoverNode, setHoverNode] = useState<MlaFocusNode | null>(null);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${backend}-${phase}-${selNode}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const curIdx = TOUR_MODES.findIndex((m) => m.backend === backend && m.phase === phase);
          const next = TOUR_MODES[(curIdx + 1) % TOUR_MODES.length] ?? TOUR_MODES[0];
          setHoverNode(null);
          setSelNode('query');
          setBackend(next.backend);
          setPhase(next.phase);
        }
      : undefined,
  });

  const effBeat = hoverNode !== null ? seq.totalBeats - 1 : seq.beat;

  const focusNode = hoverNode ?? selNode;
  const isCuda = backend === 'cuda';
  const isDecode = phase === 'decode';

  const kvBandwidthRatio = isDecode ? 1 / 32 : 1;
  const kvBandwidthLabel = isDecode ? '576 B/tok (1/32)' : '16 头展开 (32×)';

  const focusDetail = (() => {
    if (focusNode === 'query') {
      if (isDecode) {
        return isCuda
          ? 'CUDA Decode 吸收：_prepare_mqa_query 预分配 (B, 16, 576) 连续缓冲 mqa_q_cat，用 torch.bmm(..., W_UK_T, out=...) 原地写入前 512 维，消除拼接拷贝。'
          : 'Ascend Decode 吸收：PROLOG_V3 / mla_prolog 将 W_UK_T 转为 FRACTAL_NZ，在预处理算子内直接完成 q_nope · W_UK_T 吸收与 RoPE 拼接。';
      }
      return isCuda
        ? 'CUDA Prefill 展开：外层 Wrapper 直接算 16 头 q_nope [T, 16, 128] 与 q_pe [T, 16, 64]，保留 128 维非旋转头不吸收。'
        : 'Ascend Prefill 展开：混合批中 PROLOG_V3 仅处理 Decode；Prefill 分块重算 q_proj 产出未吸收 128 维 TND 查询。';
    }
    if (focusNode === 'kv') {
      return isCuda
        ? 'CUDA KV 潜缓存：[NB, BS=64, 1, 576] 单张连续缓冲，前 512 维存 kv_c、后 64 维存 k_pe；Prefill 由 chunked_prefill_workspace 拉取并经 kv_b_proj 展开 16 头。'
        : 'Ascend KV 潜缓存：默认分离 PA_BSND (kv_c 512, k_pe 64)；PD 解码可开 enable_kv_nz 转 5D PA_NZ（BS=128, C0=16），但会互斥关闭 PROLOG_V3 与 MLA_FLASH。';
    }
    if (focusNode === 'core') {
      if (isDecode) {
        return isCuda
          ? 'TensorCore Decode：FlashMLA 将 64×512 输出拆成 O_L/O_R 交由 WG0/WG1 Seesaw 调度，发 9 次 64×64 TMA 搬运 576 维潜向量并保留 LSE。'
          : 'Ascend Cube Decode：A2/A3 走 npu_fused_infer_attention_score_v2（FIA v2）输出 [B, 16, 512]；A5 MRv2 在无 PA_NZ 时直走 MLA_FLASH。';
      }
      return isCuda
        ? 'TensorCore Prefill：分别计算 chunked_prefill_workspace 展开前缀与当前块，再用 merge_attn_states 按 LSE 在线归并。'
        : 'Ascend Cube Prefill：当前块以 TND 调 npu_fused_infer_attention_score，前缀分块逐批展开后受 16 路限制调 npu_attention_update 归并。';
    }
    return isDecode
      ? 'Decode 输出还原 (_v_up_proj)：注意力输出仍在 512 维潜空间 [B, 16, 512]，乘以 W_UV [16, 512, 128] 还原 128 维头输出。'
      : 'Prefill 免独立 _v_up_proj：kv_b_proj 已在注意力前把潜缓存展开为 16 头 128 维 V，算子直接产出最终 [T, 16, 128]。';
  })();

  const caption = `${isCuda ? 'CUDA FlashMLA' : 'Ascend FIA / MLAProlog'} · ${isDecode ? 'Decode 矩阵吸收态' : 'Prefill 展开态'}：${focusDetail}`;

  return (
    <InteractiveFigure
      title={title}
      label="MLA 双端架构在 Prefill 展开与 Decode 矩阵吸收间的路径与布局切换"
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
        label: tourPlaying ? '停止双端连播' : '双端与阶段连播',
      }}
      caption={caption}
      onReset={() => {
        setTourPlaying(false);
        setBackend('cuda');
        setPhase('decode');
        setSelNode('query');
        setHoverNode(null);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换硬件执行后端"
          value={backend}
          onChange={(nextBackend) => {
            setTourPlaying(false);
            setHoverNode(null);
            setSelNode('query');
            if (nextBackend === backend) seq.restart();
            else setBackend(nextBackend);
          }}
          options={[
            { id: 'cuda', label: 'CUDA FlashMLA' },
            { id: 'ascend', label: 'Ascend FIA / MLAProlog' },
          ]}
        />
      }
      controls={
        <div className="wisp-step-meta" style={{ width: '100%' }}>
          <div className="wisp-step-meta__controls">
            <Segmented
              ariaLabel="切换注意力执行阶段"
              value={phase}
              onChange={(nextPhase) => {
                setTourPlaying(false);
                setHoverNode(null);
                setSelNode('query');
                if (nextPhase === phase) seq.restart();
                else setPhase(nextPhase);
              }}
              options={[
                { id: 'prefill', label: 'Prefill (展开态)' },
                { id: 'decode', label: 'Decode (矩阵吸收)' },
              ]}
            />
            <span className="wisp-stage-hint">点击或悬停画布节点查看张量形状与硬件约束</span>
          </div>
          <span className="wisp-play-status">{kvBandwidthLabel}</span>
        </div>
      }
    >
      <MlaDualStageSvg
        backend={backend}
        phase={phase}
        beat={effBeat}
        focusNode={focusNode}
        kvBandwidthRatio={kvBandwidthRatio}
        kvBandwidthLabel={kvBandwidthLabel}
        onSelectNode={(n) => {
          setTourPlaying(false);
          setSelNode(n);
        }}
        onHoverNode={setHoverNode}
      />
    </InteractiveFigure>
  );
}

function MlaDualStageSvg({
  backend,
  phase,
  beat,
  focusNode,
  kvBandwidthRatio,
  kvBandwidthLabel,
  onSelectNode,
  onHoverNode,
}: {
  backend: MlaBackend;
  phase: MlaPhase;
  beat: number;
  focusNode: MlaFocusNode;
  kvBandwidthRatio: number;
  kvBandwidthLabel: string;
  onSelectNode: (n: MlaFocusNode) => void;
  onHoverNode: (n: MlaFocusNode | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const isCuda = backend === 'cuda';
  const isDecode = phase === 'decode';

  const nodeTone = (n: MlaFocusNode, base: AnyTone): AnyTone => (focusNode === n ? base : base);

  return (
    <SvgStage
      width={700}
      height={334}
      ariaLabel="MLA 在 CUDA FlashMLA 与 Ascend FIA/MLAProlog 下的权重吸收、KV 潜缓存与 Cube/TensorCore 调度对比"
    >
      {/* 顶部图例与数学不变量 */}
      <SvgLegend x={16} y={10} items={LEGEND_ITEMS} itemGap={132} />
      <SvgTex
        x={684}
        y={15}
        width={260}
        height={22}
        anchor="end"
        size={12}
        tone={isDecode ? 'active' : 'done'}
        tex={
          isDecode
            ? 'Q_L = Q_{\\text{nope}} W^{UK},\\; O = O_L W^{UV}'
            : 'K_{\\text{exp}} = c_{KV} W^{UK},\\; V_{\\text{exp}} = c_{KV} W^{UV}'
        }
      />

      {/* 左区：Query 与 W_UK 吸收入口 */}
      <InteractiveCell
        label="Query 与 W_UK 矩阵吸收路径"
        active={focusNode === 'query'}
        onActivate={() => onSelectNode('query')}
        onHover={(h) => onHoverNode(h ? 'query' : null)}
      >
        {beat === 0 && (
          <rect
            x={13}
            y={55}
            width={192}
            height={114}
            rx={5}
            fill="none"
            stroke={toneStrokeVar('active')}
            strokeWidth={2}
            className="wisp-svg-pulse"
            pointerEvents="none"
          />
        )}
        <rect
          x={16}
          y={58}
          width={186}
          height={108}
          rx={4}
          fill={toneFillVar(nodeTone('query', 'active'))}
          stroke={focusNode === 'query' ? 'var(--wisp-accent)' : toneStrokeVar('active')}
          strokeWidth={focusNode === 'query' ? 2.1 : 1.15}
        />
        <text x={26} y={76} className="wisp-svg-title" fill={toneStrokeVar('active')}>
          {isDecode ? 'Query 吸收入口' : 'Query 展开入口'}
        </text>
        <text x={26} y={92} className="wisp-svg-mono" fill="var(--wisp-fg)">
          {isDecode
            ? isCuda
              ? '_prepare_mqa_query'
              : 'PROLOG_V3 / mlapo'
            : isCuda
              ? 'Wrapper q_b_proj'
              : 'Prefill q_proj (TND)'}
        </text>

        {/* q_L (512) + q_pe (64) 或 q_nope (128) + q_pe (64) */}
        <rect
          x={26}
          y={102}
          width={116}
          height={26}
          rx={3}
          fill="var(--wisp-bg)"
          stroke={toneStrokeVar('active')}
          strokeWidth={1.1}
        />
        <SvgTex
          x={84}
          y={115}
          width={112}
          height={20}
          size={11}
          tone="active"
          tex={isDecode ? 'q_L\\;[16, 512]' : 'q_{\\text{nope}}\\;[16, 128]'}
        />
        <rect
          x={144}
          y={102}
          width={48}
          height={26}
          rx={3}
          fill="var(--wisp-surface)"
          stroke={toneStrokeVar('active')}
          strokeWidth={1.1}
        />
        <SvgTex x={168} y={115} width={44} height={20} size={11} muted tex="q_{pe}\;64" />

        {/* W_UK 吸收指示条 */}
        <rect
          x={26}
          y={135}
          width={166}
          height={22}
          rx={3}
          fill={isDecode ? 'var(--wisp-bg)' : hatch('neutral')}
          stroke={isDecode ? toneStrokeVar('active') : 'var(--wisp-border)'}
          strokeWidth={1}
          strokeDasharray={isDecode ? undefined : '3 2'}
        />
        <SvgTex
          x={109}
          y={146}
          width={160}
          height={18}
          size={10.5}
          tone={isDecode ? 'active' : undefined}
          muted={!isDecode}
          tex={
            isDecode
              ? isCuda
                ? 'W^{UK}\\;\\text{torch.bmm 原地写}'
                : 'W^{UK}\\;\\text{FRACTAL\\_NZ 融合}'
              : 'W^{UK}\\;\\text{移交 KV 侧展开}'
          }
        />
      </InteractiveCell>

      {/* 中区：KV Latent Buffer (512 + 64) 布局与 Prefill 展开 */}
      <InteractiveCell
        label="KV 潜缓存物理布局 (512 + 64)"
        active={focusNode === 'kv'}
        onActivate={() => onSelectNode('kv')}
        onHover={(h) => onHoverNode(h ? 'kv' : null)}
      >
        <g className="wisp-svg-fade" opacity={beat >= 1 ? 1 : 0.45}>
          {beat === 1 && (
            <rect
              x={233}
              y={55}
              width={218}
              height={188}
              rx={5}
              fill="none"
              stroke={toneStrokeVar('highlight')}
              strokeWidth={2}
              className="wisp-svg-pulse"
              pointerEvents="none"
            />
          )}
          <rect
            x={236}
            y={58}
            width={212}
            height={182}
            rx={4}
            fill={toneFillVar('highlight')}
            stroke={focusNode === 'kv' ? 'var(--wisp-accent)' : toneStrokeVar('highlight')}
            strokeWidth={focusNode === 'kv' ? 2.1 : 1.15}
          />
          <text x={246} y={76} className="wisp-svg-title" fill={toneStrokeVar('highlight')}>
            {isCuda ? 'GPU 统一 KV 潜缓存' : '昇腾分离 / 分形 KV 缓存'}
          </text>
          <text x={246} y={92} className="wisp-svg-mono" fill="var(--wisp-fg)">
            {isCuda ? '[NB, BS=64, 1, 576] · 连续' : 'PA_BSND / 5D PA_NZ (C0=16)'}
          </text>

          {/* 512 + 64 缓冲可视化条 */}
          {isCuda ? (
            <g>
              <rect
                x={246}
                y={102}
                width={148}
                height={32}
                rx={3}
                fill="var(--wisp-bg)"
                stroke={toneStrokeVar('highlight')}
                strokeWidth={1.2}
              />
              <SvgTex
                x={320}
                y={118}
                width={142}
                height={22}
                size={11.5}
                tone="highlight"
                tex="c_{KV}\;(512)"
              />
              <rect
                x={396}
                y={102}
                width={42}
                height={32}
                rx={3}
                fill="var(--wisp-surface)"
                stroke={toneStrokeVar('highlight')}
                strokeWidth={1.2}
              />
              <SvgTex x={417} y={118} width={40} height={22} size={11} muted tex="k_{pe}\;64" />
            </g>
          ) : (
            <g>
              <rect
                x={246}
                y={102}
                width={136}
                height={32}
                rx={3}
                fill="var(--wisp-bg)"
                stroke={toneStrokeVar('highlight')}
                strokeWidth={1.2}
              />
              <SvgTex
                x={314}
                y={118}
                width={130}
                height={22}
                size={11}
                tone="highlight"
                tex={isDecode ? 'k_{nope}\\;512\\;(NZ/BSND)' : 'k_{nope}\\;512\\;(BSND)'}
              />
              <rect
                x={392}
                y={102}
                width={46}
                height={32}
                rx={3}
                fill="var(--wisp-surface)"
                stroke={toneStrokeVar('highlight')}
                strokeWidth={1.2}
              />
              <SvgTex x={415} y={118} width={44} height={22} size={11} muted tex="k_{pe}\;64" />
            </g>
          )}

          {/* Prefill 展开子槽 vs Decode 零展开直读 */}
          <rect
            x={246}
            y={144}
            width={192}
            height={86}
            rx={3}
            fill={isDecode ? hatch('neutral') : 'var(--wisp-bg)'}
            stroke={isDecode ? 'var(--wisp-border)' : toneStrokeVar('highlight')}
            strokeWidth={1.1}
            strokeDasharray={isDecode ? '3 2' : undefined}
          />
          <text
            x={254}
            y={162}
            className="wisp-svg-lbl"
            fill={isDecode ? 'var(--wisp-muted)' : toneStrokeVar('highlight')}
          >
            {isDecode ? 'Decode 模式：跳过 kv_b_proj 展开' : 'Prefill 模式：展开 16 头 K/V'}
          </text>
          <SvgTex
            x={342}
            y={184}
            width={182}
            height={22}
            size={11}
            tone={isDecode ? undefined : 'highlight'}
            muted={isDecode}
            tex={
              isDecode
                ? '\\text{直接读取 } 576 \\text{ 维潜缓存}'
                : 'c_{KV} \\xrightarrow{W^{UK},\\,W^{UV}} [S, 16, 128]'
            }
          />
          <text x={254} y={218} className="wisp-svg-note">
            {isDecode
              ? isCuda
                ? '9 次 64×64 TMA + EVICT_FIRST'
                : 'PA_NZ 互斥关闭 PROLOG_V3'
              : isCuda
                ? 'chunked_prefill_workspace'
                : 'npu_attention_update (≤16 路)'}
          </text>
        </g>
      </InteractiveCell>

      {/* 右区：Cube / TensorCore 调度与 W_UV 还原 */}
      <InteractiveCell
        label="Cube 与 TensorCore 算子调度"
        active={focusNode === 'core'}
        onActivate={() => onSelectNode('core')}
        onHover={(h) => onHoverNode(h ? 'core' : null)}
      >
        <g className="wisp-svg-fade" opacity={beat >= 2 ? 1 : 0.4}>
          {beat === 2 && (
            <rect
              x={479}
              y={55}
              width={208}
              height={114}
              rx={5}
              fill="none"
              stroke={toneStrokeVar('done')}
              strokeWidth={2}
              className="wisp-svg-pulse"
              pointerEvents="none"
            />
          )}
          <rect
            x={482}
            y={58}
            width={202}
            height={108}
            rx={4}
            fill={toneFillVar('done')}
            stroke={focusNode === 'core' ? 'var(--wisp-accent)' : toneStrokeVar('done')}
            strokeWidth={focusNode === 'core' ? 2.1 : 1.15}
          />
          <text x={492} y={76} className="wisp-svg-title" fill={toneStrokeVar('done')}>
            {isCuda ? 'TensorCore 调度' : 'Ascend Cube 调度'}
          </text>
          <text x={492} y={92} className="wisp-svg-mono" fill="var(--wisp-fg)">
            {isCuda
              ? isDecode
                ? 'FlashMLA forward_mqa'
                : 'merge_attn_states (LSE)'
              : isDecode
                ? 'FIA v2 / A5 MLA_FLASH'
                : 'TND FIA + attn_update'}
          </text>
          <rect
            x={492}
            y={102}
            width={182}
            height={54}
            rx={3}
            fill="var(--wisp-bg)"
            stroke={toneStrokeVar('done')}
            strokeWidth={1.1}
          />
          <SvgTex
            x={583}
            y={118}
            width={176}
            height={20}
            size={11}
            tone="done"
            tex={
              isDecode
                ? isCuda
                  ? 'O_L, O_R\\;[64\\times 256]\\;\\text{Seesaw}'
                  : 'O_L \\in [B, 16, 512]\\;(\\text{潜空间})'
                : 'O_{\\text{out}} = \\text{merge}(O_{\\text{pfx}}, O_{\\text{cur}})'
            }
          />
          <text x={583} y={146} textAnchor="middle" className="wisp-svg-note">
            {isDecode
              ? isCuda
                ? 'WG0/WG1 交错避 65,536 寄存器上限'
                : 'UpdatableGraph 热更新 seqlen'
              : '展开态直接算 16 头 128 维'}
          </text>
        </g>
      </InteractiveCell>

      {/* 右下：_v_up_proj (W_UV) 输出还原 */}
      <InteractiveCell
        label="W_UV 上投影还原输出"
        active={focusNode === 'vup'}
        onActivate={() => onSelectNode('vup')}
        onHover={(h) => onHoverNode(h ? 'vup' : null)}
      >
        <g
          className="wisp-svg-glide"
          opacity={beat >= 3 ? 1 : 0.38}
          style={{ transform: beat >= 3 ? 'translateY(0px)' : 'translateY(4px)' }}
        >
          {beat === 3 && (
            <rect
              x={479}
              y={179}
              width={208}
              height={64}
              rx={5}
              fill="none"
              stroke={isDecode ? toneStrokeVar('active') : 'var(--wisp-border)'}
              strokeWidth={2}
              className="wisp-svg-pulse"
              pointerEvents="none"
            />
          )}
          <rect
            x={482}
            y={182}
            width={202}
            height={58}
            rx={4}
            fill={isDecode ? toneFillVar('active') : hatch('neutral')}
            stroke={
              focusNode === 'vup'
                ? 'var(--wisp-accent)'
                : isDecode
                  ? toneStrokeVar('active')
                  : 'var(--wisp-border)'
            }
            strokeWidth={focusNode === 'vup' ? 2.1 : 1.15}
            strokeDasharray={isDecode ? undefined : '3 2'}
          />
          <text
            x={492}
            y={200}
            className="wisp-svg-title"
            fill={isDecode ? toneStrokeVar('active') : 'var(--wisp-muted)'}
          >
            {isDecode ? '_v_up_proj 输出还原' : 'Prefill 直出 [T, 16, 128]'}
          </text>
          <SvgTex
            x={583}
            y={222}
            width={186}
            height={20}
            size={11}
            tone={isDecode ? 'active' : undefined}
            muted={!isDecode}
            tex={
              isDecode
                ? 'O_L [16,512] \\times W^{UV} [16,512,128]'
                : '\\text{已提前乘 } W^{UV}\\text{，本步旁路}'
            }
          />
        </g>
      </InteractiveCell>

      {/* 静态图元信息与缓存协同条（左下） */}
      <rect
        x={16}
        y={182}
        width={186}
        height={58}
        rx={4}
        fill="var(--wisp-surface)"
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      <text x={26} y={200} className="wisp-svg-title">
        {isCuda ? 'CUDA Graph 定序与刷新' : 'ACL Graph 与非 2 次幂头对齐'}
      </text>
      <text x={26} y={216} className="wisp-svg-mono" fill="var(--wisp-muted)">
        {isCuda ? 'kv_cache_dummy_dep 定序' : 'head_pad -> 32 -> [:N]'}
      </text>
      <text x={26} y={231} className="wisp-svg-note">
        {isCuda ? 'cg_buf 每步原地 copy_ 刷新' : 'update_stream + ExternalEvent'}
      </text>

      {/* 数据流连线（避免横穿 KV 卡片文字） */}
      <FlowPath
        d="M 202 118 L 236 118"
        tone="active"
        active={isDecode && beat >= 1}
        dimmed={!isDecode || beat < 1}
        flow={isDecode && beat >= 1}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 140 58 C 210 34, 470 34, 544 58"
        tone="active"
        active={!isDecode && beat >= 1}
        dimmed={isDecode || beat < 1}
        flow={!isDecode && beat >= 1}
        dashed={isDecode}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 448 118 L 482 118"
        tone="highlight"
        active={beat >= 2}
        dimmed={beat < 2}
        flow={beat >= 2}
        strokeWidth={1.7}
      />
      <FlowPath
        d="M 583 166 L 583 182"
        tone={isDecode ? 'active' : 'done'}
        active={beat >= 3}
        dimmed={beat < 3}
        flow={isDecode && beat >= 3}
        dashed={!isDecode}
        strokeWidth={1.6}
      />

      {/* 底部访存倍率与硬件代际对比条 */}
      <line x1={16} y1={256} x2={684} y2={256} stroke="var(--wisp-border)" strokeWidth={1} />
      <g
        className="wisp-svg-glide"
        opacity={beat >= 2 ? 1 : 0.45}
        style={{ transform: beat >= 2 ? 'translateY(0px)' : 'translateY(3px)' }}
      >
        <VisualBar
          x={16}
          y={268}
          maxWidth={390}
          height={16}
          ratio={kvBandwidthRatio}
          label="KV 单 Token 访存"
          valueText={kvBandwidthLabel}
          tone={isDecode ? 'done' : 'highlight'}
          hatched={!isDecode}
          labelWidth={112}
        />
      </g>
      <text x={16} y={308} className="wisp-svg-lbl">
        {isCuda
          ? 'GPU 队列 (SM80-120)：SM90 主打 FlashMLA Seesaw / SM100 切 FlashInfer / SM80 回退 Triton'
          : 'Ascend 代际：310P 无 MLA / A2·A3 走 PROLOG_V3 + FIA v2 / A5 开放原生 FP8 + MLA_FLASH'}
      </text>
    </SvgStage>
  );
}

export default MlaDualBackendInteractive;
