import { useRef, useState } from 'react';
import { type Step } from '@/interactive/kit';
import {
  FlowPath,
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

export type EngramPairId = 'pair_a' | 'pair_b' | 'compare';
export type EngramHeadMode = 'k1' | 'k2';

export interface EngramHashStepState {
  pair: EngramPairId;
  headMode: EngramHeadMode;
  formulaTex: string;
}

interface PrimeTableSpec {
  id: string;
  order: 2 | 3;
  headIdx: 0 | 1;
  prime: number;
  offset: number;
  label: string;
}

const PRIME_TABLES: readonly PrimeTableSpec[] = [
  { id: 't2h0', order: 2, headIdx: 0, prime: 5, offset: 0, label: '2-gram H0 · P=5 (+0)' },
  { id: 't2h1', order: 2, headIdx: 1, prime: 7, offset: 5, label: '2-gram H1 · P=7 (+5)' },
  { id: 't3h0', order: 3, headIdx: 0, prime: 11, offset: 12, label: '3-gram H0 · P=11 (+12)' },
  { id: 't3h1', order: 3, headIdx: 1, prime: 13, offset: 23, label: '3-gram H1 · P=13 (+23)' },
] as const;

interface PhraseSpec {
  id: 'pair_a' | 'pair_b';
  name: string;
  tokens: readonly { text: string; cid: number; mult: number }[];
  g2: number;
  g3: number;
  locals: readonly [number, number, number, number];
  slots: readonly [number, number, number, number];
  z: number;
  alpha: number;
}

// Values directly verified by the Python reference script in 08-engram/index.mdx
const PHRASE_A: PhraseSpec = {
  id: 'pair_a',
  name: '张仲景',
  tokens: [
    { text: '张', cid: 308, mult: 9 },
    { text: '仲', cid: 12, mult: 7 },
    { text: '景', cid: 88, mult: 3 },
  ],
  g2: 348,
  g3: 2952,
  locals: [3, 5, 4, 1],
  slots: [3, 10, 16, 24],
  z: 2.0,
  alpha: 0.8044,
};

const PHRASE_B: PhraseSpec = {
  id: 'pair_b',
  name: '山水景',
  tokens: [
    { text: '山', cid: 159, mult: 9 },
    { text: '水', cid: 45, mult: 7 },
    { text: '景', cid: 88, mult: 3 },
  ],
  g2: 51,
  g3: 1444,
  locals: [1, 2, 3, 1],
  slots: [1, 7, 15, 24],
  z: -2.0,
  alpha: 0.1956,
};

const PAIR_OPTIONS = [
  { id: 'pair_a' as const, label: '“张 仲 景”' },
  { id: 'pair_b' as const, label: '“山 水 景”' },
  { id: 'compare' as const, label: '双短语对照 (CRT 隔离)' },
] as const;

const HEAD_OPTIONS = [
  { id: 'k1' as const, label: '单头哈希 (K=1 · H1)' },
  { id: 'k2' as const, label: '多头素数 (K=2 · CRT)' },
] as const;

const TOUR_SCENES: readonly {
  pair: EngramPairId;
  headMode: EngramHeadMode;
  bucket: { tableIdx: number; bucketIdx: number };
}[] = [
  { pair: 'pair_a', headMode: 'k2', bucket: { tableIdx: 3, bucketIdx: 1 } },
  { pair: 'pair_b', headMode: 'k2', bucket: { tableIdx: 2, bucketIdx: 3 } },
  { pair: 'compare', headMode: 'k1', bucket: { tableIdx: 3, bucketIdx: 1 } },
  { pair: 'compare', headMode: 'k2', bucket: { tableIdx: 2, bucketIdx: 4 } },
];

export function buildEngramHashLookupSteps(): Step<EngramHashStepState>[] {
  assertMaxHues(['active', 'done', 'error']);
  return [
    {
      label: '奇乘子滚动异或',
      state: {
        pair: 'pair_a',
        headMode: 'k2',
        formulaTex: '$g_2 = 348,\\; g_3 = 2952$',
      },
      caption:
        '对后缀“张 仲 景”按奇乘子 (3, 7, 9) 执行滚动异或，得到 2-gram 混合值 348 与 3-gram 混合值 2952。',
    },
    {
      label: '素数分桶定位',
      state: {
        pair: 'pair_a',
        headMode: 'k2',
        formulaTex: '$\\text{slot}_{n,j} = (g_n \\bmod p_{n,j}) + o_{n,j} = [3, 10, 16, 24]$',
      },
      caption:
        '将混合值对素数桶长 [5, 7, 11, 13] 取模并叠加偏移 [0, 5, 12, 23]，一次 Gather 取出物理槽位 [3, 10, 16, 24]。',
    },
    {
      label: 'CRT 冲突隔离',
      state: {
        pair: 'compare',
        headMode: 'k2',
        formulaTex: '$\\text{slot}_{3,1} = 24\\;(\\text{冲突}),\\; \\text{H0 错开 } 16 \\ne 15$',
      },
      caption:
        '“张仲景”与“山水景”在 3-gram H1 (P=13) 同占物理槽 24，但其余三头完全错开，单头噪声被隔离在 1/4 切片内。',
    },
    {
      label: '语境门控写回',
      state: {
        pair: 'pair_a',
        headMode: 'k2',
        formulaTex: '$\\alpha_t = \\sigma(\\operatorname{sign}(z_t)\\sqrt{|z_t|}) \\in (0, 1)$',
      },
      caption:
        '正反向对齐分数 z = ±2.00 经 Signed-Sqrt 门控分别给出 0.8044 与 0.1956，动态过滤冲突与语境不符特征。',
    },
  ];
}

export default function EngramHashLookupInteractive({
  title = '图 9：Engram 多阶素数哈希分桶、冲突隔离与门控融合实验',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'error']);

  const figureRef = useRef<HTMLElement>(null);
  const [pair, setPair] = useState<EngramPairId>('compare');
  const [headMode, setHeadMode] = useState<EngramHeadMode>('k2');
  const [selBucket, setSelBucket] = useState<{ tableIdx: number; bucketIdx: number }>({
    tableIdx: 3,
    bucketIdx: 1,
  });
  const [hoverBucket, setHoverBucket] = useState<{ tableIdx: number; bucketIdx: number } | null>(
    null,
  );
  const [tourIdx, setTourIdx] = useState<number>(3);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);

  const seq = usePhaseSequence({
    beats: 4,
    beatMs: 1200,
    holdMs: 2400,
    resetKey: `${pair}-${headMode}-${selBucket.tableIdx}-${selBucket.bucketIdx}`,
    autoPlay: true,
    observeRef: figureRef,
    onCycleEnd: tourPlaying
      ? () => {
          const nextIdx = (tourIdx + 1) % TOUR_SCENES.length;
          const scene = TOUR_SCENES[nextIdx] ?? TOUR_SCENES[0];
          setTourIdx(nextIdx);
          setPair(scene.pair);
          setHeadMode(scene.headMode);
          setSelBucket(scene.bucket);
          setHoverBucket(null);
        }
      : undefined,
  });

  const effBeat = hoverBucket !== null ? seq.totalBeats - 1 : seq.beat;
  const inspect = hoverBucket ?? selBucket;
  const specTable = PRIME_TABLES[inspect.tableIdx] ?? PRIME_TABLES[3];
  const physSlot = specTable.offset + inspect.bucketIdx;

  const enabled = headMode === 'k2' || specTable.headIdx === 1;
  const hitA = enabled && PHRASE_A.locals[inspect.tableIdx] === inspect.bucketIdx;
  const hitB = enabled && PHRASE_B.locals[inspect.tableIdx] === inspect.bucketIdx;
  const showA = pair === 'pair_a' || pair === 'compare';
  const showB = pair === 'pair_b' || pair === 'compare';
  const bucketState =
    showA && showB && hitA && hitB
      ? 'error'
      : (showA && hitA) || (showB && hitB)
        ? 'done'
        : 'neutral';

  const activeHeadsCount = headMode === 'k1' ? 2 : 4;
  const activePhrase = pair === 'pair_b' ? PHRASE_B : PHRASE_A;
  const statusText =
    pair === 'compare'
      ? headMode === 'k1'
        ? '单头 K=1：3-gram 100% 冲突于 slot 24'
        : '双头 K=2：1/4 冲突 (slot 24)，3/4 干净命中'
      : `${activePhrase.name} · 激活 ${activeHeadsCount} 路 · α=${activePhrase.alpha.toFixed(4)}`;

  const bucketDesc =
    bucketState === 'error'
      ? '物理槽 24 发生哈希冲突（“张仲景”与“山水景”均满足 mod 13 = 1）'
      : showA && hitA
        ? `命中“张仲景” ${specTable.order}-gram H${specTable.headIdx} 槽位`
        : showB && hitB
          ? `命中“山水景” ${specTable.order}-gram H${specTable.headIdx} 槽位`
          : '空闲素数桶位';

  const caption = `${specTable.order}-gram H${specTable.headIdx} · 桶 ${inspect.bucketIdx} · 槽 ${physSlot}。${!enabled ? '这个头未启用。' : bucketDesc + '。'}`;

  return (
    <InteractiveFigure
      title={title}
      label="Engram 多阶素数哈希分桶、冲突隔离与门控融合实验"
      wide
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
        label: tourPlaying ? '停止跨场景连播' : '跨场景全程连播',
      }}
      caption={caption}
      onReset={() => {
        setTourPlaying(false);
        setPair('compare');
        setHeadMode('k2');
        setSelBucket({ tableIdx: 3, bucketIdx: 1 });
        setHoverBucket(null);
        setTourIdx(3);
        seq.restart();
      }}
      headerExtra={
        <Segmented
          ariaLabel="选择 N-gram 短语组合"
          value={pair}
          onChange={(nextPair) => {
            setTourPlaying(false);
            setHoverBucket(null);
            if (nextPair === pair) {
              seq.restart();
            } else {
              setPair(nextPair);
              setSelBucket(
                nextPair === 'pair_b'
                  ? { tableIdx: 2, bucketIdx: 3 }
                  : { tableIdx: 3, bucketIdx: 1 },
              );
            }
          }}
          options={PAIR_OPTIONS}
        />
      }
      controls={
        <>
          <div className="wisp-play-bar">
            <Segmented
              ariaLabel="切换单头与多头素数哈希"
              value={headMode}
              onChange={(nextHead) => {
                setTourPlaying(false);
                setHoverBucket(null);
                if (nextHead === headMode) seq.restart();
                else setHeadMode(nextHead);
              }}
              options={HEAD_OPTIONS}
            />
          </div>
          <div className="wisp-play-bar">
            <label className="infra-picker">
              检查物理槽
              <select
                value={PRIME_TABLES[selBucket.tableIdx].offset + selBucket.bucketIdx}
                onChange={(event) => {
                  const slot = Number(event.target.value);
                  const tableIdx = PRIME_TABLES.findIndex(
                    (t) => slot >= t.offset && slot < t.offset + t.prime,
                  );
                  setTourPlaying(false);
                  setHoverBucket(null);
                  setSelBucket({ tableIdx, bucketIdx: slot - PRIME_TABLES[tableIdx].offset });
                }}
              >
                {PRIME_TABLES.map((t) => (
                  <optgroup key={t.id} label={t.label}>
                    {Array.from({ length: t.prime }, (_, i) => (
                      <option key={i} value={t.offset + i}>
                        槽 {t.offset + i} · 桶 {i}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <span className="wisp-play-status">{statusText}</span>
          </div>
        </>
      }
    >
      <EngramSvgStage
        pair={pair}
        headMode={headMode}
        beat={effBeat}
        inspect={inspect}
        physSlot={physSlot}
        bucketState={bucketState}
        selected={selBucket}
        onSelectBucket={(b) => {
          setTourPlaying(false);
          if (b.tableIdx === selBucket.tableIdx && b.bucketIdx === selBucket.bucketIdx) {
            seq.restart();
          } else {
            setSelBucket(b);
          }
        }}
        onHoverBucket={setHoverBucket}
      />
    </InteractiveFigure>
  );
}

function EngramSvgStage({
  pair,
  headMode,
  beat,
  inspect,
  physSlot,
  bucketState,
  selected,
  onSelectBucket,
  onHoverBucket,
}: {
  pair: EngramPairId;
  headMode: EngramHeadMode;
  beat: number;
  inspect: { tableIdx: number; bucketIdx: number };
  physSlot: number;
  bucketState: AnyTone;
  selected: { tableIdx: number; bucketIdx: number };
  onSelectBucket: (b: { tableIdx: number; bucketIdx: number }) => void;
  onHoverBucket: (b: { tableIdx: number; bucketIdx: number } | null) => void;
}) {
  const { hatch } = useSvgDefs();

  const showA = pair === 'pair_a' || pair === 'compare';
  const showB = pair === 'pair_b' || pair === 'compare';
  const activePhrase = pair === 'pair_b' ? PHRASE_B : PHRASE_A;
  const specTable = PRIME_TABLES[inspect.tableIdx] ?? PRIME_TABLES[3];

  const headerTex =
    pair === 'compare'
      ? '\\prod_{k} P_k = 5\\cdot 7\\cdot 11\\cdot 13 = 5005'
      : `z_t = ${activePhrase.z > 0 ? '+2.00' : '-2.00'} \\implies \\alpha_t = ${activePhrase.alpha.toFixed(4)}`;

  const gateAlpha = pair === 'pair_b' ? PHRASE_B.alpha : PHRASE_A.alpha;
  const gateTone: AnyTone = pair === 'pair_b' ? 'error' : 'done';

  return (
    <SvgStage
      width={700}
      height={375}
      ariaLabel="Engram 2-gram 与 3-gram 奇乘子滚动哈希、素数桶位命中冲突及门控残差融合画布"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={114}
        items={[
          { label: '干净命中 (done)', tone: 'done' },
          { label: '槽位冲突 (error)', tone: 'error', hatched: true },
          { label: '当前检查桶位', tone: 'active' },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={260}
        anchor="end"
        size={12}
        tone={pair === 'pair_b' ? 'error' : 'done'}
        tex={headerTex}
      />

      {/* Tier 1: N-gram Suffix Tokens & Rolling XOR */}
      <rect
        x={16}
        y={36}
        width={668}
        height={60}
        rx={4}
        fill="var(--wisp-surface)"
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      {activePhrase.tokens.map((tok, idx) => {
        const tx = 26 + idx * 96;
        const posLbl = idx === 0 ? 't-2' : idx === 1 ? 't-1' : 't';
        return (
          <g key={`tok-${idx}`}>
            {beat === 0 && (
              <rect
                x={tx - 2.5}
                y={41.5}
                width={91}
                height={49}
                rx={4}
                fill="none"
                stroke={toneStrokeVar('active')}
                strokeWidth={1.8}
                className="wisp-svg-pulse"
                pointerEvents="none"
              />
            )}
            <rect
              x={tx}
              y={44}
              width={86}
              height={44}
              rx={3}
              fill={toneFillVar('active')}
              stroke={toneStrokeVar('active')}
              strokeWidth={beat === 0 ? 1.6 : 1.1}
            />
            <text x={tx + 43} y={62} textAnchor="middle" className="wisp-svg-title">
              {pair === 'compare' && idx < 2
                ? `${tok.text} / ${PHRASE_B.tokens[idx].text}`
                : tok.text}
            </text>
            <text
              x={tx + 43}
              y={79}
              textAnchor="middle"
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {pair === 'compare' ? `${posLbl} · ×${tok.mult}` : `c=${tok.cid} · ×${tok.mult}`}
            </text>
          </g>
        );
      })}
      <FlowPath
        d="M 308 66 L 340 66"
        tone="active"
        flow={beat >= 1}
        dimmed={beat === 0}
        speed="fast"
        strokeWidth={1.8}
      />
      <g className="wisp-svg-fade" opacity={beat >= 1 ? 1 : 0.35}>
        <SvgTex
          x={350}
          y={56}
          width={326}
          anchor="start"
          size={11.5}
          tone="active"
          tex={
            pair === 'compare'
              ? `\\text{A: } g_2=348,\\; g_3=2952 \\quad|\\quad \\text{B: } g_2=51,\\; g_3=1444`
              : `g_2 = ${activePhrase.g2},\\; g_3 = ${activePhrase.g3}`
          }
        />
        <SvgTex
          x={350}
          y={79}
          width={326}
          anchor="start"
          size={11.5}
          muted
          tex={`\\text{slot}_{n,j} = (g_n \\bmod P_{n,j}) + o_{n,j}`}
        />
      </g>

      {/* Tier 2: 4 Prime-Modulus Embedding Tables */}
      <text x={16} y={114} className="wisp-svg-title">
        可点击素数分桶记忆大表 E（共 36 物理槽，每阶 K={headMode === 'k1' ? 1 : 2} 路）
      </text>
      {PRIME_TABLES.map((tbl, tIdx) => {
        const ry = 124 + tIdx * 38;
        const isHeadEnabled = headMode === 'k2' || tbl.headIdx === 1;
        const idxA = PHRASE_A.locals[tIdx];
        const idxB = PHRASE_B.locals[tIdx];
        const tableOpacity = !isHeadEnabled ? 0.34 : beat >= 2 ? 1 : 0.45;

        return (
          <g key={tbl.id} opacity={tableOpacity} className="wisp-svg-fade">
            <text x={16} y={ry + 18} className="wisp-svg-mono" fill="var(--wisp-fg)">
              {tbl.label}
            </text>
            {Array.from({ length: tbl.prime }, (_, bIdx) => {
              const bx = 186 + bIdx * 37;
              const hitByA = isHeadEnabled && showA && idxA === bIdx;
              const hitByB = isHeadEnabled && showB && idxB === bIdx;
              const isCollision = hitByA && hitByB;
              const isHit = hitByA || hitByB;
              const isSel = inspect.tableIdx === tIdx && inspect.bucketIdx === bIdx;

              const cellTone: AnyTone = isCollision ? 'error' : isHit ? 'done' : 'neutral';
              const tag = isCollision ? 'A∩B' : hitByA ? 'A' : hitByB ? 'B' : `${bIdx}`;

              return (
                <g
                  key={bIdx}
                  className="wisp-svg-cell"
                  role="button"
                  data-slot={tbl.offset + bIdx}
                  aria-label={[
                    tag,
                    tbl.label,
                    '桶',
                    bIdx,
                    '物理槽',
                    tbl.offset + bIdx,
                    isCollision ? '冲突' : '',
                  ].join(' ')}
                  aria-pressed={selected.tableIdx === tIdx && selected.bucketIdx === bIdx}
                  tabIndex={selected.tableIdx === tIdx && selected.bucketIdx === bIdx ? 0 : -1}
                  onClick={() => onSelectBucket({ tableIdx: tIdx, bucketIdx: bIdx })}
                  onPointerEnter={() => onHoverBucket({ tableIdx: tIdx, bucketIdx: bIdx })}
                  onPointerLeave={() => onHoverBucket(null)}
                  onKeyDown={(e) => {
                    const keys = [
                      'ArrowLeft',
                      'ArrowRight',
                      'ArrowUp',
                      'ArrowDown',
                      'Home',
                      'End',
                      'Enter',
                      ' ',
                    ];
                    if (!keys.includes(e.key)) return;
                    e.preventDefault();
                    const row = Math.max(
                      0,
                      Math.min(
                        PRIME_TABLES.length - 1,
                        tIdx + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0),
                      ),
                    );
                    const last = PRIME_TABLES[row].prime - 1;
                    const col = Math.max(
                      0,
                      Math.min(
                        last,
                        e.key === 'Home'
                          ? 0
                          : e.key === 'End'
                            ? last
                            : bIdx + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0),
                      ),
                    );
                    onHoverBucket(null);
                    onSelectBucket({ tableIdx: row, bucketIdx: col });
                    e.currentTarget.ownerSVGElement
                      ?.querySelector<SVGGElement>(
                        '[data-slot="' + (PRIME_TABLES[row].offset + col) + '"]',
                      )
                      ?.focus();
                  }}
                >
                  {isSel && beat >= 2 && (
                    <rect
                      x={bx - 2.5}
                      y={ry - 2.5}
                      width={38}
                      height={33}
                      rx={4}
                      fill="none"
                      stroke={toneStrokeVar(cellTone === 'neutral' ? 'active' : cellTone)}
                      strokeWidth={1.8}
                      className={beat === 2 ? 'wisp-svg-pulse' : 'wisp-svg-glide'}
                      pointerEvents="none"
                    />
                  )}
                  <rect
                    x={bx}
                    y={ry}
                    width={33}
                    height={28}
                    rx={3}
                    fill={isCollision ? hatch('error') : toneFillVar(cellTone)}
                    stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(cellTone)}
                    strokeWidth={isSel ? 2.2 : isHit ? 1.35 : 0.9}
                  />
                  <text
                    x={bx + 16.5}
                    y={ry + 18}
                    textAnchor="middle"
                    className="wisp-svg-mono"
                    fill={isHit ? toneStrokeVar(cellTone) : 'var(--wisp-muted)'}
                  >
                    {tag}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}

      {/* Tier 3: Bucket Inspector + Gated Residual Fusion */}
      <g className="wisp-svg-fade" opacity={beat >= 3 ? 1 : 0.38}>
        <rect
          x={16}
          y={282}
          width={326}
          height={78}
          rx={4}
          className="wisp-svg-glide"
          fill={bucketState === 'error' ? hatch('error') : toneFillVar(bucketState)}
          stroke={toneStrokeVar(bucketState)}
          strokeWidth={1.2}
        />
        <text x={28} y={302} className="wisp-svg-title">
          {`桶位 ${inspect.bucketIdx}（物理槽 ${physSlot} · P=${specTable.prime}）`}
        </text>
        <SvgTex
          x={28}
          y={324}
          width={302}
          anchor="start"
          size={11.5}
          tone={bucketState}
          tex={`${specTable.order === 2 ? 'g_2' : 'g_3'} \\bmod ${specTable.prime} = ${inspect.bucketIdx},\\; \\text{slot} = ${inspect.bucketIdx} + ${specTable.offset} = ${physSlot}`}
        />
        <text x={28} y={348} className="wisp-svg-note">
          {bucketState === 'error' ? 'A∩B · 同槽冲突' : bucketState === 'done' ? '命中' : '未命中'}
        </text>

        <FlowPath
          d="M 342 321 L 360 321"
          tone={gateTone}
          flow={beat >= 3}
          dimmed={beat < 3}
          strokeWidth={1.8}
        />

        <rect
          x={360}
          y={282}
          width={324}
          height={78}
          rx={4}
          fill="var(--wisp-surface)"
          stroke={beat >= 3 ? toneStrokeVar(gateTone) : 'var(--wisp-border)'}
          strokeWidth={beat >= 3 ? 1.3 : 1}
        />
        <text x={374} y={302} className="wisp-svg-title">
          上下文门控残差写回（Signed-Sqrt）
        </text>
        <VisualBar
          x={368}
          y={312}
          labelWidth={68}
          maxWidth={150}
          height={16}
          ratio={gateAlpha}
          label="门控 α_t"
          valueText={`${gateAlpha.toFixed(4)}`}
          tone={gateTone}
        />
        <SvgTex
          x={374}
          y={346}
          width={298}
          anchor="start"
          size={11.5}
          tone={gateTone}
          tex={`\\mathbf{h}'_t = \\mathbf{h}_t + ${gateAlpha.toFixed(4)}\\,\\mathbf{v}_t \\quad (${pair === 'pair_b' ? 'z_t=-2.00\\text{ 抑制}' : 'z_t=+2.00\\text{ 放行}'})`}
        />
      </g>
    </SvgStage>
  );
}
