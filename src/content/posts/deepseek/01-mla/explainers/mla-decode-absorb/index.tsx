import { useEffect, useMemo, useState } from 'react';
import { type Step } from 'astro-wisp/explainers';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  PlayControls,
  Segmented,
  SvgLegend,
  SvgStage,
  SvgTex,
  VisualBar,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  type AnyTone,
} from '@/explainers/kit';
import {
  ATTN_WEIGHTS,
  C_KV_1,
  C_KV_2,
  K_UNABSORBED,
  O_HEAD_ABSORBED,
  O_HEAD_UNABSORBED,
  O_TILDE,
  Q_C1,
  Q_TILDE,
  RAW_DOTS,
  V_UNABSORBED,
  buildMlaDecodeAbsorbSteps,
  type MlaDecodeAbsorbState,
  type MlaPathMode,
} from './steps';

export { buildMlaDecodeAbsorbSteps };

export interface MlaDecodeAbsorbExplainerProps {
  title?: string;
}

const MODE_OPTIONS = [
  { id: 'absorbed' as const, label: 'Decode 双向吸收' },
  { id: 'unabsorbed' as const, label: '原始展开对照' },
] as const;

function getCaption(mode: MlaPathMode, stepIdx: number, focusTok: number): string {
  const dot = RAW_DOTS[focusTok];
  const alpha = ATTN_WEIGHTS[focusTok].toFixed(2);
  if (mode === 'absorbed') {
    switch (stepIdx) {
      case 0:
        return '压缩存缓存：历史位置仅把低秩潜向量 $\\bar{c}_j^{KV}$ 与共享位置键 $k_j^R$ 存入 HBM，不保存解压后的多头 $K, V$。';
      case 1:
        return '吸收 K 投影：只在查询侧做一次矩阵右乘 $\\tilde{q}_{t,0}^C = (W_0^{UK})^\\top q_{t,0}^C = [2, 1]^\\top$，历史缓存保持零解压。';
      case 2:
        return `潜空间打分：吸收查询 $\\tilde{q}_{t,0}^C$ 直接与缓存 $\\bar{c}_j^{KV}$ 点积，聚焦槽 $j=${focusTok}$ 得内积 ${dot}、权重 $\\alpha_${focusTok} \\approx ${alpha}$。`;
      case 3:
        return '低秩加权和：直接在 $d_c$ 维潜空间对 $\\bar{c}_j^{KV}$ 加权归约得 $\\tilde{o}_{t,0} \\approx [1.67, 1.33]^\\top$，仍无需解压历史 $V$。';
      default:
        return '还原输出头：全历史归约完成后才对汇总向量 $\\tilde{o}_{t,0}$ 乘一次 $W_0^{UV}$ 得 $o_{t,0} = [3.00, 1.33]^\\top$，输出偏差 $|\\Delta o| = 0$。';
    }
  }

  switch (stepIdx) {
    case 0:
      return '原始展开对照：必须先把每条历史潜向量 $\\bar{c}_j^{KV}$ 分别乘 $W_0^{UK}$ 与 $W_0^{UV}$ 解压出完整多头 $K, V$，访存按头数成倍膨胀。';
    case 1:
      return '展开 K 投影：查询保持 $q_{t,0}^C = [1, 1]^\\top$ 不变，每个历史位置逐一乘 $W_0^{UK}$ 解压出 $k_0^C=[1,3]^\\top$ 与 $k_1^C=[2,3]^\\top$。';
    case 2:
      return `展开点积：扫描解压后的完整多头键向量，聚焦槽 $j=${focusTok}$ 得相同内积 ${dot} 与权重 $\\alpha_${focusTok} \\approx ${alpha}$，但 K 侧投影按历史长度放大。`;
    case 3:
      return '展开 V 投影：加权前还需把全部历史潜向量再乘 $W_0^{UV}$ 解压出 $v_0^C = [3, 2]^\\top$ 与 $v_1^C = [3, 1]^\\top$，产生 4 次历史矩阵解压。';
    default:
      return '汇总输出：对已解压的多头值向量加权求和得 $o_{t,0} = [3.00, 1.33]^\\top$；结果与双向吸收路径等价，但多出 4 次历史投影解压。';
  }
}

export default function MlaDecodeAbsorbExplainer({
  title = '图 4：MLA Decode 五步双向矩阵吸收推演',
}: MlaDecodeAbsorbExplainerProps) {
  const [mode, setMode] = useState<MlaPathMode>('absorbed');
  const [stepIdx, setStepIdx] = useState<number>(4);
  const [playing, setPlaying] = useState<boolean>(false);
  const [selectedTok, setSelectedTok] = useState<number>(1);
  const [hoveredTok, setHoveredTok] = useState<number | null>(null);

  const steps = useMemo<Step<MlaDecodeAbsorbState>[]>(() => buildMlaDecodeAbsorbSteps(), []);
  const activeTok = hoveredTok ?? selectedTok;
  const isAbsorbed = mode === 'absorbed';

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= steps.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1500);
    return () => window.clearInterval(id);
  }, [playing, steps.length]);

  const caption = getCaption(mode, stepIdx, activeTok);

  return (
    <InteractiveFigure
      title={title}
      label="MLA Decode 五步双向矩阵吸收推演"
      wide
      headerExtra={
        <Segmented
          options={MODE_OPTIONS}
          value={mode}
          onChange={setMode}
          ariaLabel="切换吸收路径与展开对照"
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            <div className="wisp-play-bar" role="group" aria-label="推演步骤切换">
              {steps.map((st, idx) => (
                <button
                  key={st.label}
                  type="button"
                  className="wisp-play-btn"
                  data-active={idx === stepIdx ? 'true' : undefined}
                  aria-pressed={idx === stepIdx}
                  onClick={() => {
                    setPlaying(false);
                    setStepIdx(idx);
                  }}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>
          <div className="wisp-tl-bar__right">
            <PlayControls
              playing={playing}
              onTogglePlay={() => {
                if (!playing && stepIdx >= steps.length - 1) setStepIdx(0);
                setPlaying((p) => !p);
              }}
              onPrev={() => {
                setPlaying(false);
                setStepIdx((s) => Math.max(0, s - 1));
              }}
              onNext={() => {
                setPlaying(false);
                setStepIdx((s) => Math.min(steps.length - 1, s + 1));
              }}
              onReset={() => {
                setPlaying(false);
                setStepIdx(0);
              }}
              canPrev={stepIdx > 0}
              canNext={stepIdx < steps.length - 1}
              stepText={`${stepIdx + 1}/${steps.length}`}
            />
          </div>
        </div>
      }
      onReset={() => {
        setPlaying(false);
        setMode('absorbed');
        setStepIdx(4);
        setSelectedTok(1);
        setHoveredTok(null);
      }}
      caption={caption}
    >
      <MlaSvgStage
        stepIdx={stepIdx}
        activeTok={activeTok}
        onSelectTok={setSelectedTok}
        onHoverTok={setHoveredTok}
        isAbsorbed={isAbsorbed}
      />
    </InteractiveFigure>
  );
}

function MlaSvgStage({
  stepIdx,
  activeTok,
  onSelectTok,
  onHoverTok,
  isAbsorbed,
}: {
  stepIdx: number;
  activeTok: number;
  onSelectTok: (tok: number) => void;
  onHoverTok: (tok: number | null) => void;
  isAbsorbed: boolean;
}) {
  const { hatch } = useSvgDefs();

  const kReady = stepIdx >= 1;
  const scoreReady = stepIdx >= 2;
  const vReady = stepIdx >= 3;
  const outReady = stepIdx >= 4;

  const latents = [C_KV_1, C_KV_2] as const;
  const slotYs = [62, 166] as const;

  const outVec = outReady
    ? isAbsorbed
      ? O_HEAD_ABSORBED
      : O_HEAD_UNABSORBED
    : vReady && isAbsorbed
      ? O_TILDE
      : null;

  return (
    <SvgStage width={700} height={320} ariaLabel="MLA Decode 双向矩阵吸收与原始展开对照舞台">
      <SvgLegend
        x={16}
        y={14}
        itemGap={96}
        items={[
          { label: '潜向量', tone: 'active' },
          { label: '算力命中', tone: 'done' },
          { label: '解压膨胀', tone: 'error', hatched: true },
        ]}
      />
      <SvgTex
        x={684}
        y={20}
        width={340}
        height={24}
        anchor="end"
        tex={
          isAbsorbed
            ? '\\tilde{q}_{t,i}^C = (W_i^{UK})^\\top q_{t,i}^C,\\; o_{t,i} = W_i^{UV}\\tilde{o}_{t,i}'
            : 'k_j^C = W_i^{UK}\\bar{c}_j^{KV},\\; v_j^C = W_i^{UV}\\bar{c}_j^{KV}'
        }
        tone={isAbsorbed ? 'active' : 'error'}
        size={12}
      />

      {/* Zone labels (no outer gray boxes) */}
      <text x={16} y={48} className="wisp-svg-title">
        HBM 历史缓存
      </text>
      <text x={256} y={48} className="wisp-svg-title">
        {isAbsorbed ? '查询吸收 + 潜空间通道' : '逐历史解压通道'}
      </text>
      <text x={542} y={48} className="wisp-svg-title">
        单头输出
      </text>

      {/* Left: HBM Historical KV Slots j=0, j=1 */}
      {[0, 1].map((j) => {
        const sy = slotYs[j];
        const isSel = j === activeTok;
        const cVec = latents[j];
        const kVec = K_UNABSORBED[j];
        const vVec = V_UNABSORBED[j];
        const slotTone: AnyTone = isAbsorbed ? 'active' : 'error';

        return (
          <InteractiveCell
            key={`kv-slot-${j}`}
            label={`历史位置 j=${j}，内积 ${RAW_DOTS[j]}，权重 ${ATTN_WEIGHTS[j].toFixed(2)}`}
            active={isSel}
            onActivate={() => onSelectTok(j)}
            onHover={(h) => onHoverTok(h ? j : null)}
          >
            <rect
              x={16}
              y={sy}
              width={186}
              height={84}
              rx={4}
              fill={isAbsorbed ? toneFillVar('active') : hatch('error')}
              stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(slotTone)}
              strokeWidth={isSel ? 2.2 : 1.2}
            />
            <SvgTex
              x={26}
              y={sy + 20}
              width={166}
              height={24}
              anchor="start"
              tex={`j=${j}:\\; \\bar{c}_${j}^{KV}=[${cVec[0]},${cVec[1]}]^\\top,\\; k_${j}^R`}
              tone={slotTone}
              size={12}
            />
            {isAbsorbed ? (
              <SvgTex
                x={26}
                y={sy + 46}
                width={166}
                height={20}
                anchor="start"
                text="零解压 · 直接读潜向量"
                tone="done"
                size={11.5}
              />
            ) : (
              <SvgTex
                x={26}
                y={sy + 46}
                width={166}
                height={22}
                anchor="start"
                tex={`k_${j}^C=[${kVec[0]},${kVec[1]}],\\; v_${j}^C=[${vVec[0]},${vVec[1]}]`}
                tone="error"
                size={11.5}
              />
            )}
            <SvgTex
              x={26}
              y={sy + 70}
              width={166}
              height={20}
              anchor="start"
              tex={
                scoreReady
                  ? `s_${j}=${RAW_DOTS[j]},\\; \\alpha_${j}=${ATTN_WEIGHTS[j].toFixed(2)}`
                  : 's_j = - ,\\; \\alpha_j = -'
              }
              muted={!scoreReady}
              size={11.5}
            />
          </InteractiveCell>
        );
      })}

      {/* Center: 3 Compact Stages */}
      <rect
        x={256}
        y={62}
        width={220}
        height={52}
        rx={4}
        fill="var(--wisp-bg)"
        stroke={toneStrokeVar(kReady ? (isAbsorbed ? 'active' : 'error') : 'neutral')}
        strokeWidth={kReady ? 1.5 : 1}
      />
      <SvgTex
        x={366}
        y={88}
        width={208}
        height={40}
        tex={
          isAbsorbed
            ? kReady
              ? `q_{t,0}^C=[${Q_C1[0]},${Q_C1[1]}]^\\top \\xrightarrow{(W_0^{UK})^\\top} \\tilde{q}_{t,0}^C=[${Q_TILDE[0]},${Q_TILDE[1]}]^\\top`
              : `q_{t,0}^C=[${Q_C1[0]},${Q_C1[1]}]^\\top \\;(\\text{待吸收})`
            : `q_{t,0}^C=[${Q_C1[0]},${Q_C1[1]}]^\\top \\;(\\text{历史端解压 } W_0^{UK})`
        }
        tone={kReady ? (isAbsorbed ? 'active' : 'error') : undefined}
        size={12}
      />

      <rect
        x={256}
        y={128}
        width={220}
        height={52}
        rx={4}
        fill={scoreReady ? toneFillVar('done') : 'var(--wisp-bg)'}
        stroke={scoreReady ? toneStrokeVar('done') : 'var(--wisp-border)'}
        strokeWidth={scoreReady ? 1.5 : 1}
      />
      <SvgTex
        x={366}
        y={154}
        width={208}
        height={40}
        tex={
          scoreReady
            ? isAbsorbed
              ? `\\tilde{q}_{t,0}^{C\\top}\\bar{c}_j^{KV}=[4,5] \\to \\alpha=[0.33,0.67]`
              : `q_{t,0}^{C\\top}k_j^C=[4,5] \\to \\alpha=[0.33,0.67]`
            : `\\mathrm{Softmax}(s_j/\\sqrt{2})`
        }
        tone={scoreReady ? 'done' : undefined}
        muted={!scoreReady}
        size={12}
      />

      <rect
        x={256}
        y={194}
        width={220}
        height={56}
        rx={4}
        fill={vReady ? (isAbsorbed ? toneFillVar('active') : hatch('error')) : 'var(--wisp-bg)'}
        stroke={toneStrokeVar(vReady ? (isAbsorbed ? 'active' : 'error') : 'neutral')}
        strokeWidth={vReady ? 1.5 : 1}
      />
      <SvgTex
        x={366}
        y={222}
        width={208}
        height={42}
        tex={
          isAbsorbed
            ? vReady
              ? `\\tilde{o}_{t,0}=[${O_TILDE[0].toFixed(2)},${O_TILDE[1].toFixed(2)}]^\\top \\xrightarrow{W_0^{UV}} o_{t,0}`
              : '\\tilde{o}_{t,0} = \\sum \\alpha_j \\bar{c}_j^{KV}'
            : 'o_{t,0} = \\sum \\alpha_j (W_0^{UV}\\bar{c}_j^{KV})'
        }
        tone={vReady ? (isAbsorbed ? 'active' : 'error') : undefined}
        muted={!vReady}
        size={12}
      />

      {/* FlowPaths: HBM slots -> Center Channel */}
      {[0, 1].map((j) => {
        const yFrom = slotYs[j] + 42;
        const isFocus = j === activeTok;
        if (isAbsorbed) {
          return (
            <FlowPath
              key={`fp-abs-${j}`}
              d={`M 202 ${yFrom} C 228 ${yFrom}, 230 154, 256 154`}
              tone={isFocus ? 'done' : 'active'}
              flow={scoreReady && isFocus}
              active={scoreReady}
              dimmed={!scoreReady && !isFocus}
              strokeWidth={isFocus ? 2.2 : 1.4}
            />
          );
        }
        return (
          <g key={`fp-unabs-${j}`}>
            <FlowPath
              d={`M 202 ${yFrom - 12} C 228 ${yFrom - 12}, 230 144, 256 144`}
              tone="error"
              flow={scoreReady}
              dashed={!scoreReady}
              strokeWidth={isFocus ? 2.2 : 1.5}
            />
            <FlowPath
              d={`M 202 ${yFrom + 12} C 228 ${yFrom + 12}, 230 222, 256 222`}
              tone="error"
              flow={vReady}
              dashed
              strokeWidth={isFocus ? 2.2 : 1.5}
            />
          </g>
        );
      })}

      {/* FlowPath: Center -> Output */}
      <FlowPath
        d="M 476 222 C 504 222, 506 154, 542 154"
        tone={outReady ? 'done' : isAbsorbed ? 'active' : 'error'}
        flow={outReady}
        dimmed={!vReady}
        strokeWidth={2}
      />

      {/* Right: Output Vector Box */}
      <rect
        x={542}
        y={92}
        width={142}
        height={124}
        rx={4}
        fill={outReady ? toneFillVar('done') : 'var(--wisp-bg)'}
        stroke={outReady ? toneStrokeVar('done') : 'var(--wisp-border)'}
        strokeWidth={outReady ? 1.6 : 1}
      />
      <SvgTex
        x={613}
        y={114}
        width={126}
        height={24}
        tex={outReady ? 'o_{t,0}' : vReady && isAbsorbed ? '\\tilde{o}_{t,0}' : 'o_{t,0}'}
        tone={outReady ? 'done' : undefined}
        size={13}
      />
      <text
        x={613}
        y={152}
        textAnchor="middle"
        className="wisp-svg-mono"
        style={{ fontSize: '15px' }}
        fill={outReady ? toneStrokeVar('done') : 'var(--wisp-fg)'}
      >
        {outVec ? `[${outVec[0].toFixed(2)}, ${outVec[1].toFixed(2)}]` : '—'}
      </text>
      <SvgTex
        x={613}
        y={188}
        width={128}
        height={24}
        tex={
          outReady
            ? '|\\Delta o| = 0'
            : isAbsorbed
              ? '\\times W_0^{UV} \\text{ 仅 1 次}'
              : '4\\times \\text{ 历史解压}'
        }
        tone={outReady ? 'done' : isAbsorbed ? 'active' : 'error'}
        size={11.5}
      />

      {/* Bottom Single VisualBar */}
      <VisualBar
        x={16}
        y={282}
        labelWidth={96}
        maxWidth={410}
        ratio={isAbsorbed ? 1 / 32 : 1}
        label="历史 KV 读写"
        valueText={isAbsorbed ? '1× 潜缓存 (576 维)' : '32× 展开 (32,768 维)'}
        tone={isAbsorbed ? 'done' : 'error'}
        hatched={!isAbsorbed}
      />
    </SvgStage>
  );
}
