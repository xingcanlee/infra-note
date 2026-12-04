import { RichText } from 'astro-wisp/explainers';
import { motion } from 'motion/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { AnimatedNumber, useExplainerReplay } from './ExplainerShell';
import { SPRING, useIsClient, type AnyTone } from './tokens';

export interface StageBlockProps {
  title?: string;
  badge?: string;
  tone?: AnyTone;
  children: ReactNode;
  className?: string;
}

/** 轻量内容区块：用清晰小标题与留白划分层次，避免虚线套框噪音。 */
export function StageBlock({
  title,
  badge,
  tone = 'neutral',
  children,
  className,
}: StageBlockProps) {
  return (
    <section className={className ? `wisp-block ${className}` : 'wisp-block'} data-tone={tone}>
      {(title || badge) && (
        <header className="wisp-block__head">
          {title && (
            <h4 className="wisp-block__title">
              <RichText text={title} />
            </h4>
          )}
          {badge && (
            <span className="wisp-pill" data-tone={tone}>
              <RichText text={badge} />
            </span>
          )}
        </header>
      )}
      {children}
    </section>
  );
}

export interface MatrixGridProps {
  values: readonly (readonly (number | string | null)[])[];
  tone?: AnyTone;
  title?: string;
  rowLabels?: readonly string[];
  colLabels?: readonly string[];
  rowSums?: readonly (string | number)[];
  selected?: ReadonlySet<string>;
  selectedTone?: AnyTone;
  masks?: readonly (readonly boolean[])[];
  maskText?: string;
  decimals?: number;
  min?: number;
  max?: number;
  dimmed?: boolean;
  compact?: boolean;
  cellMinWidth?: number;
}

/**
 * 自适应 CSS Grid 矩阵/热力格：
 * - 自动响应式排布与换行公式表头
 * - 选中格切步微弹强调，数字单元格通过 @number-flow/react 平滑滚动
 */
export function MatrixGrid({
  values,
  tone = 'active',
  title,
  rowLabels,
  colLabels,
  rowSums,
  selected,
  selectedTone = 'highlight',
  masks,
  maskText = '—',
  decimals = 2,
  min,
  max,
  dimmed = false,
  compact = false,
  cellMinWidth,
}: MatrixGridProps) {
  const { reducedMotion } = useExplainerReplay();
  const scrollRef = useRef<HTMLDivElement>(null);
  const rows = values.length;
  const cols = values[0]?.length ?? 0;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.setAttribute('data-wisp-scroll', '');
    document.dispatchEvent(new Event('wisp:overflow'));
  }, [rows, cols]);

  let lo = min ?? Infinity;
  let hi = max ?? -Infinity;
  if (min === undefined || max === undefined) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = values[r]?.[c];
        if (typeof v === 'number' && !masks?.[r]?.[c]) {
          if (min === undefined) lo = Math.min(lo, v);
          if (max === undefined) hi = Math.max(hi, v);
        }
      }
    }
  }
  if (!Number.isFinite(lo)) lo = 0;
  if (!Number.isFinite(hi) || hi <= lo) hi = lo + 1;

  const hasRowLabels = Boolean(rowLabels && rowLabels.length > 0);
  const hasRowSums = Boolean(rowSums && rowSums.length > 0);
  const minCell = cellMinWidth ? `${cellMinWidth}px` : compact ? '2.5rem' : '3.25rem';
  const gridTemplateColumns = [
    hasRowLabels ? 'auto' : '',
    `repeat(${cols}, minmax(${minCell}, 1fr))`,
    hasRowSums ? 'auto' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={scrollRef}
      className={compact ? 'wisp-matrix wisp-matrix--compact' : 'wisp-matrix'}
      data-dimmed={dimmed ? 'true' : undefined}
    >
      {title && (
        <div className="wisp-matrix__title">
          <RichText text={title} />
        </div>
      )}
      <div className="wisp-matrix__grid" style={{ gridTemplateColumns }}>
        {colLabels && (
          <>
            {hasRowLabels && <span aria-hidden="true" />}
            {colLabels.map((lbl, c) => (
              <div key={`c-${c}`} className="wisp-matrix__col-lbl">
                <RichText text={lbl} />
              </div>
            ))}
            {hasRowSums && <span aria-hidden="true" />}
          </>
        )}

        {values.map((row, r) => (
          <div key={`row-${r}`} className="wisp-matrix__row-group">
            {hasRowLabels && (
              <div className="wisp-matrix__row-lbl">
                <RichText text={rowLabels![r] ?? ''} />
              </div>
            )}
            {row.map((val, c) => {
              const key = `${r},${c}`;
              const isMasked = Boolean(masks?.[r]?.[c]);
              const isNull = val === null || val === undefined;
              const isSel = selected?.has(key) ?? false;
              const heat =
                !isMasked && typeof val === 'number'
                  ? Math.max(0, Math.min(1, (val - lo) / (hi - lo)))
                  : 0;
              const cellTone = isMasked ? 'mask' : isSel ? selectedTone : tone;

              return (
                <motion.div
                  key={key}
                  initial={false}
                  animate={{ scale: isSel && !reducedMotion ? [0.95, 1.03, 1] : 1 }}
                  transition={isSel ? { duration: 0.28, ease: 'easeOut' } : SPRING}
                  className="wisp-matrix__cell"
                  data-tone={cellTone}
                  data-selected={isSel ? 'true' : undefined}
                  data-masked={isMasked || isNull ? 'true' : undefined}
                  style={{ '--wisp-heat': heat } as React.CSSProperties}
                >
                  {isMasked ? (
                    <span>{maskText}</span>
                  ) : isNull ? (
                    <span>·</span>
                  ) : typeof val === 'number' ? (
                    <AnimatedNumber
                      value={val}
                      format={{
                        minimumFractionDigits: decimals,
                        maximumFractionDigits: decimals,
                      }}
                    />
                  ) : (
                    <RichText text={val} />
                  )}
                </motion.div>
              );
            })}
            {hasRowSums && (
              <div className="wisp-matrix__sum">
                {typeof rowSums![r] === 'number' ? (
                  <AnimatedNumber
                    value={rowSums![r] as number}
                    format={{
                      minimumFractionDigits: decimals,
                      maximumFractionDigits: decimals,
                    }}
                  />
                ) : (
                  <RichText text={String(rowSums![r] ?? '')} />
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export interface SlotItem {
  id: string;
  label: string;
  sublabel?: string;
  value?: string | number;
  tone?: AnyTone;
  active?: boolean;
  dimmed?: boolean;
  dashed?: boolean;
  focusGroup?: string;
}

export interface SlotStripProps {
  items: readonly SlotItem[];
  title?: string;
  focusLayoutId?: string;
  columns?: number;
  compact?: boolean;
}

/**
 * 等宽响应式 CSS Grid 槽位序列（Token 轨道、KV 物理块、哈希桶、滑动卷积窗）：
 * 支持基于 motion layoutId 的平滑焦距框移动与激活微弹反馈。
 */
export function SlotStrip({
  items,
  title,
  focusLayoutId,
  columns,
  compact = false,
}: SlotStripProps) {
  const isClient = useIsClient();
  const { reducedMotion } = useExplainerReplay();

  return (
    <div className="wisp-strip-wrap">
      {title && (
        <div className="wisp-strip__title">
          <RichText text={title} />
        </div>
      )}
      <div
        className={compact ? 'wisp-strip wisp-strip--compact' : 'wisp-strip'}
        style={
          columns
            ? {
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
              }
            : undefined
        }
      >
        {items.map((item) => (
          <motion.div
            key={item.id}
            initial={false}
            animate={{ scale: item.active && !reducedMotion ? 1.02 : 1 }}
            transition={SPRING}
            className="wisp-slot"
            data-tone={item.tone ?? 'neutral'}
            data-active={item.active ? 'true' : undefined}
            data-dimmed={item.dimmed ? 'true' : undefined}
            data-dashed={item.dashed ? 'true' : undefined}
          >
            {isClient && focusLayoutId && item.active && (
              <motion.span
                layoutId={focusLayoutId}
                className="wisp-slot__focus"
                transition={SPRING}
                aria-hidden="true"
              />
            )}
            <div className="wisp-slot__label">
              <RichText text={item.label} />
            </div>
            {item.value !== undefined && (
              <div className="wisp-slot__val">
                {typeof item.value === 'number' ? (
                  <AnimatedNumber value={item.value} />
                ) : (
                  <RichText text={item.value} />
                )}
              </div>
            )}
            {item.sublabel && (
              <div className="wisp-slot__sub">
                <RichText text={item.sublabel} />
              </div>
            )}
          </motion.div>
        ))}
      </div>
    </div>
  );
}

export interface GanttBlock {
  id?: string;
  start: number;
  dur: number;
  label: string;
  tone?: AnyTone;
  kind?: 'op' | 'bubble' | 'error';
  active?: boolean;
  dimmed?: boolean;
}

export interface GanttLane {
  id: string;
  title: string;
  subtitle?: string;
  blocks: readonly GanttBlock[];
}

export interface TimelineGanttProps {
  lanes: readonly GanttLane[];
  totalTime: number;
  unit?: string;
  ticks?: readonly number[];
  title?: string;
  markerAt?: number;
  markerLabel?: string;
}

/** 百分比响应式硬件/多流时序甘特图（左起展开动画 + 弹簧形变 + KaTeX 标签 + 首尾防溢刻度）。 */
export function TimelineGantt({
  lanes,
  totalTime,
  unit = 'ms',
  ticks,
  title,
  markerAt,
  markerLabel,
}: TimelineGanttProps) {
  const { replayKey, reducedMotion } = useExplainerReplay();
  const safeTotal = totalTime > 0 ? totalTime : 1;
  const tickList =
    ticks ?? Array.from({ length: 5 }, (_, i) => Number(((safeTotal * i) / 4).toFixed(1)));

  return (
    <div className="wisp-gantt">
      {title && (
        <div className="wisp-gantt__title">
          <RichText text={title} />
        </div>
      )}
      <div className="wisp-gantt__rows">
        {lanes.map((lane) => (
          <div key={lane.id} className="wisp-gantt__row">
            <div className="wisp-gantt__lane-meta">
              <span className="wisp-gantt__lane-name">
                <RichText text={lane.title} />
              </span>
              {lane.subtitle && (
                <span className="wisp-gantt__lane-sub">
                  <RichText text={lane.subtitle} />
                </span>
              )}
            </div>
            <div className="wisp-gantt__track">
              {markerAt !== undefined && (
                <motion.div
                  className="wisp-gantt__marker"
                  initial={false}
                  animate={{ left: `${Math.min(100, Math.max(0, (markerAt / safeTotal) * 100))}%` }}
                  transition={SPRING}
                  title={markerLabel}
                />
              )}
              {lane.blocks.map((blk, bi) => {
                const leftPct = Math.max(0, Math.min(100, (blk.start / safeTotal) * 100));
                const widthPct = Math.max(
                  1.5,
                  Math.min(100 - leftPct, (blk.dur / safeTotal) * 100),
                );
                const isBubble = blk.kind === 'bubble';
                const effectiveTone: AnyTone =
                  blk.kind === 'error' ? 'error' : isBubble ? 'mask' : (blk.tone ?? 'active');

                return (
                  <motion.div
                    key={`${blk.id ?? `${blk.label}-${bi}`}-${replayKey}`}
                    initial={
                      replayKey === 0 || reducedMotion ? false : { scaleX: 0, opacity: 0.35 }
                    }
                    animate={{
                      scaleX: 1,
                      opacity: blk.dimmed ? 0.25 : 1,
                    }}
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : { ...SPRING, delay: Math.min(bi * 0.04, 0.24) }
                    }
                    className="wisp-gantt__bar"
                    data-tone={effectiveTone}
                    data-bubble={isBubble ? 'true' : undefined}
                    data-active={blk.active ? 'true' : undefined}
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      transformOrigin: 'left center',
                    }}
                    title={`${blk.label} (${blk.dur}${unit})`}
                  >
                    <span className="wisp-gantt__bar-lbl">
                      <RichText text={blk.label} />
                    </span>
                  </motion.div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="wisp-gantt__axis">
        <span aria-hidden="true" />
        <div className="wisp-gantt__ticks">
          {tickList.map((tk) => {
            const pct = Math.min(100, Math.max(0, (tk / safeTotal) * 100));
            const edge = pct <= 1 ? 'start' : pct >= 99 ? 'end' : undefined;
            return (
              <span
                key={tk}
                className="wisp-gantt__tick"
                data-edge={edge}
                style={{ left: `${pct}%` }}
              >
                {tk}
                {unit}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export interface StatItem {
  label: string;
  value: string | number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  tone?: AnyTone;
}

export interface StatStripProps {
  items: readonly StatItem[];
}

/** 极简细线指标条（无边框卡片堆砌，替代繁杂的 4 格数字卡片）。 */
export function StatStrip({ items }: StatStripProps) {
  return (
    <dl className="wisp-stats">
      {items.map((item, i) => (
        <div
          key={`${item.label}-${i}`}
          className="wisp-stats__item"
          data-tone={item.tone ?? 'neutral'}
        >
          <dt className="wisp-stats__lbl">
            <RichText text={item.label} />
          </dt>
          <dd className="wisp-stats__val">
            {typeof item.value === 'number' ? (
              <AnimatedNumber
                value={item.value}
                prefix={item.prefix}
                suffix={item.suffix}
                format={
                  item.decimals !== undefined
                    ? {
                        minimumFractionDigits: item.decimals,
                        maximumFractionDigits: item.decimals,
                      }
                    : undefined
                }
              />
            ) : (
              <RichText text={item.value} />
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
