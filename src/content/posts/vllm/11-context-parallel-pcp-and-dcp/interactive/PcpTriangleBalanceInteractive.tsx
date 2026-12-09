import { useState } from 'react';
import { RichText, type Step } from '@/interactive/kit';
import {
  FlowPath,
  InteractiveCell,
  InteractiveFigure,
  Segmented,
  SvgStage,
  SvgTex,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type PcpBalanceMode = 'naive' | 'dualchunk';

export interface PcpBalanceStepState {
  mode: PcpBalanceMode;
  formulaTex: string;
}

export function buildPcpTriangleBalanceSteps(): Step<PcpBalanceStepState>[] {
  assertMaxHues(['active', 'done', 'highlight']);
  return [
    {
      label: '连续切分偏斜',
      state: {
        mode: 'naive',
        formulaTex:
          '$\\text{Naive：Rank 0..3 计算格数 } = [3, 7, 11, 15]\\;(\\text{负载差 } 5.0\\times)$',
      },
      caption:
        '按序列连续切分导致末尾 Rank 3 既要处理靠后查询，又要关注全部前缀，算力负载达首卡 5 倍。',
    },
    {
      label: 'DualChunkSwap 首尾配对',
      state: {
        mode: 'dualchunk',
        formulaTex:
          '$\\text{DualChunkSwap：}[0+7],\\;[1+6],\\;[2+5],\\;[3+4] \\Rightarrow [9, 9, 9, 9]\\;(1.0\\times)$',
      },
      caption:
        '将长序列切成 2P=8 段，Rank r 同时持有首段 r 与尾段 7-r，四卡三角面积精确均摊为 9 格。',
    },
  ];
}

const RANK_TONES: readonly AnyTone[] = ['active', 'done', 'highlight', 'neutral'];
const RANK_NAMES = ['Rank 0', 'Rank 1', 'Rank 2', 'Rank 3'] as const;

function ownerRankForRow(row: number, mode: PcpBalanceMode): number {
  if (mode === 'naive') {
    return Math.floor(row / 2);
  }
  return Math.min(row, 7 - row);
}

export default function PcpTriangleBalanceInteractive({
  title = '图 6：PCP 因果注意力下三角负载均衡（连续切分 vs DualChunkSwap）',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const [mode, setMode] = useState<PcpBalanceMode>('dualchunk');
  const [selRank, setSelRank] = useState<number | null>(null);
  const [hoverRank, setHoverRank] = useState<number | null>(null);

  const activeRank = hoverRank ?? selRank;

  const rankCounts = [0, 1, 2, 3].map((r) => {
    let total = 0;
    for (let row = 0; row < 8; row++) {
      if (ownerRankForRow(row, mode) === r) {
        total += row + 1;
      }
    }
    return total;
  });

  const minLoad = Math.min(...rankCounts);
  const maxLoad = Math.max(...rankCounts);
  const skew = (maxLoad / minLoad).toFixed(1);

  const focusInfo =
    activeRank !== null
      ? mode === 'dualchunk'
        ? `R${activeRank} = Q${activeRank}(${activeRank + 1}) + Q${7 - activeRank}(${8 - activeRank}) = ${rankCounts[activeRank]} 格`
        : `R${activeRank} = Chunk[${activeRank * 2},${activeRank * 2 + 1}] = ${rankCounts[activeRank]} 格`
      : mode === 'dualchunk'
        ? '四卡均摊 [9, 9, 9, 9] · 偏斜 1.0×'
        : '四卡负载 [3, 7, 11, 15] · 偏斜 5.0×';

  const caption =
    mode === 'naive'
      ? `Naive 连续切分（负载 $[3, 7, 11, 15]$，偏斜 $${skew}\\times$）：因果注意力仅算左下角下三角，末尾 Rank 3 既处理靠后查询又关注全部前缀，计算面积达 15 格，导致前序卡空等。`
      : 'DualChunkSwap 首尾配对（负载 $[9, 9, 9, 9]$，偏斜 $1.0\\times$）：将序列切为 $2P=8$ 段，Rank $r$ 同时认领首段 $r$ 与对称尾段 $7-r$，每卡三角面积精确折叠均摊为 9 格。';

  return (
    <InteractiveFigure
      title={title}
      label="PCP DualChunkSwap 首尾配对消除因果注意力下三角算力偏斜"
      caption={caption}
      onReset={() => {
        setMode('dualchunk');
        setSelRank(null);
        setHoverRank(null);
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 PCP 序列切分策略"
          value={mode}
          onChange={(nextMode) => {
            setHoverRank(null);
            setSelRank(null);
            setMode(nextMode);
          }}
          options={[
            { id: 'naive', label: 'Naive 连续切分 (5.0×)' },
            { id: 'dualchunk', label: 'DualChunkSwap 首尾配对 (1.0×)' },
          ]}
        />
      }
      controls={
        <div className="wisp-step-meta" style={{ width: '100%' }}>
          <div className="wisp-step-meta__controls">
            <span className="wisp-stage-hint">
              <RichText text="悬停或点击矩阵行与柱条，查看 $[r, 7-r]$ 折叠" />
            </span>
          </div>
          <span className="wisp-play-status">{focusInfo}</span>
        </div>
      }
    >
      <PcpTriangleSvg
        mode={mode}
        rankCounts={rankCounts}
        activeRank={activeRank}
        onToggleRank={(r) => setSelRank((prev) => (prev === r ? null : r))}
        onHoverRank={setHoverRank}
        skew={skew}
      />
    </InteractiveFigure>
  );
}

function PcpTriangleSvg({
  mode,
  rankCounts,
  activeRank,
  onToggleRank,
  onHoverRank,
  skew,
}: {
  mode: PcpBalanceMode;
  rankCounts: number[];
  activeRank: number | null;
  onToggleRank: (rank: number) => void;
  onHoverRank: (rank: number | null) => void;
  skew: string;
}) {
  const { hatch } = useSvgDefs();

  const spotlightRank = activeRank ?? (mode === 'dualchunk' ? 0 : 3);
  const pairRank = mode === 'dualchunk' ? (activeRank ?? 0) : null;
  const pairTopY = pairRank !== null ? 52 + pairRank * 28 : 0;
  const pairBotY = pairRank !== null ? 52 + (7 - pairRank) * 28 : 0;

  return (
    <SvgStage
      width={700}
      height={300}
      ariaLabel="8x8 因果注意力下三角矩阵分片归属与四卡负载均衡柱图"
    >
      {/* Left: 8x8 Causal Lower Triangle */}
      <SvgTex
        x={16}
        y={19}
        width={220}
        anchor="start"
        size={12.5}
        text={'$8\\times 8$ 因果下三角（$36$ 格）'}
      />
      <text x={338} y={23} textAnchor="end" className="wisp-svg-note">
        上三角掩码跳过
      </text>

      {Array.from({ length: 8 }, (_, row) => {
        const owner = ownerRankForRow(row, mode);
        const tone = RANK_TONES[owner] ?? 'active';
        const isDimmed = activeRank !== null && activeRank !== owner;
        const isFocused = activeRank === owner;
        const ry = 40 + row * 28;

        return (
          <InteractiveCell
            key={`row-${row}`}
            label={`Chunk Q${row} 归属 Rank ${owner}`}
            active={isFocused}
            onActivate={() => onToggleRank(owner)}
            onHover={(h) => onHoverRank(h ? owner : null)}
          >
            <g className="wisp-svg-fade" opacity={isDimmed ? 0.2 : 1}>
              <SvgTex x={26} y={ry + 12} width={26} size={11.5} tone={tone} tex={`Q_${row}`} />
              {Array.from({ length: 8 }, (_, col) => {
                const cx = 44 + col * 28;
                const isCausal = col <= row;
                return (
                  <rect
                    key={`c-${row}-${col}`}
                    x={cx}
                    y={ry}
                    width={24}
                    height={24}
                    rx={3}
                    fill={
                      !isCausal
                        ? 'var(--wisp-bg)'
                        : owner === 3
                          ? hatch('neutral')
                          : toneFillVar(tone)
                    }
                    stroke={
                      !isCausal
                        ? 'var(--wisp-border)'
                        : isFocused
                          ? 'var(--wisp-accent)'
                          : toneStrokeVar(tone)
                    }
                    strokeWidth={isCausal ? (isFocused ? 1.7 : 1.15) : 0.75}
                    strokeDasharray={!isCausal ? '2 2' : undefined}
                    opacity={!isCausal ? 0.32 : 1}
                  />
                );
              })}
              <text x={274} y={ry + 16} className="wisp-svg-mono" fill={toneStrokeVar(tone)}>
                {`R${owner}`}
              </text>
            </g>
          </InteractiveCell>
        );
      })}

      {/* Symmetric pairing bracket arc [r, 7-r] in DualChunkSwap mode */}
      {mode === 'dualchunk' && pairRank !== null ? (
        <g className="wisp-svg-fade" opacity={activeRank !== null ? 1 : 0.85}>
          <FlowPath
            d={`M 298 ${pairTopY} C 334 ${pairTopY}, 334 ${pairBotY}, 298 ${pairBotY}`}
            tone={RANK_TONES[pairRank] ?? 'active'}
            active
            flow
            arrowStart
            arrowEnd
            strokeWidth={1.7}
          />
          <SvgTex
            x={324}
            y={(pairTopY + pairBotY) / 2}
            width={62}
            size={11.5}
            tone={RANK_TONES[pairRank] ?? 'active'}
            tex={`[${pairRank},${7 - pairRank}]`}
          />
        </g>
      ) : (
        <FlowPath
          d={`M 304 ${52 + spotlightRank * 56 + 14} L 348 ${52 + spotlightRank * 56 + 14}`}
          tone={RANK_TONES[spotlightRank] ?? 'highlight'}
          active
          flow
          strokeWidth={1.7}
        />
      )}

      <SvgTex
        x={168}
        y={280}
        width={260}
        muted
        size={11.5}
        text={
          mode === 'dualchunk' ? '对称行 $[r,\\; 7-r]$ 首尾配对均摊' : '行越靠下宽度越长，末尾过载'
        }
      />

      {/* Center vertical divider */}
      <line x1={356} y1={12} x2={356} y2={286} stroke="var(--wisp-border)" strokeWidth={1} />

      {/* Right: 4-Rank Load Balance VisualBars */}
      <text x={374} y={23} className="wisp-svg-title">
        4 卡计算面积分布
      </text>
      <SvgTex
        x={684}
        y={19}
        width={130}
        anchor="end"
        size={12.5}
        tone={mode === 'naive' ? 'highlight' : 'done'}
        tex={`\\text{skew} = ${skew}\\times`}
      />

      {[0, 1, 2, 3].map((r) => {
        const cnt = rankCounts[r] ?? 0;
        const tone = RANK_TONES[r] ?? 'active';
        const isDimmed = activeRank !== null && activeRank !== r;
        const isFocused = activeRank === r;
        const pairTex =
          mode === 'naive'
            ? `Q_{${r * 2}}(${r * 2 + 1}) + Q_{${r * 2 + 1}}(${r * 2 + 2}) = ${cnt}`
            : `Q_${r}(${r + 1}) + Q_{${7 - r}}(${8 - r}) = 9`;

        return (
          <InteractiveCell
            key={`bar-r-${r}`}
            label={`Rank ${r} 负载 ${cnt} 格`}
            active={isFocused}
            onActivate={() => onToggleRank(r)}
            onHover={(h) => onHoverRank(h ? r : null)}
          >
            <g className="wisp-svg-fade" opacity={isDimmed ? 0.28 : 1}>
              <VisualBar
                x={374}
                y={52 + r * 56}
                labelWidth={56}
                maxWidth={198}
                height={18}
                ratio={cnt / 15}
                label={RANK_NAMES[r]!}
                valueText={`${cnt} 格`}
                tone={tone}
                hatched={r === 3}
              />
              <SvgTex
                x={430}
                y={83 + r * 56}
                width={210}
                anchor="start"
                muted
                size={11.5}
                tex={pairTex}
              />
            </g>
          </InteractiveCell>
        );
      })}
    </SvgStage>
  );
}
