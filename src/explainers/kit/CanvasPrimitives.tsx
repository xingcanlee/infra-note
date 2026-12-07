import { RichText, Tex } from 'astro-wisp/explainers';
import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { Slider } from './ExplainerShell';
import { toneFillVar, toneStrokeVar, type AnyTone } from './tokens';
import type { TimelineController } from './useTimeline';

export interface TimelineControlsProps {
  timeline: TimelineController;
  /** 提示操作文字，如 "拖动时间轴或点击线程追踪访存" */
  hint?: string;
  /** 是否显示速度调节滑块（默认 true） */
  showSpeed?: boolean;
  /** 可选自定义时间文本徽标 */
  timeLabel?: string;
  /** 可选追加在右侧的快捷控件 */
  extra?: ReactNode;
}

/** 贴近画布底部的轻量播放与倍速控制条（对标 fast-cold-starts 底栏） */
export function TimelineControls({
  timeline,
  hint,
  showSpeed = true,
  timeLabel,
  extra,
}: TimelineControlsProps) {
  return (
    <div className="wisp-tl-bar">
      <div className="wisp-tl-bar__left">
        <button
          type="button"
          className="wisp-play-btn"
          data-active={timeline.playing ? 'true' : undefined}
          onClick={timeline.toggle}
        >
          {timeline.playing ? '暂停' : '播放'}
        </button>
        <button type="button" className="wisp-play-btn" onClick={timeline.replay}>
          重播
        </button>
        {timeLabel && <span className="wisp-play-status">{timeLabel}</span>}
        {hint && <span className="wisp-tl-bar__hint">{hint}</span>}
      </div>
      <div className="wisp-tl-bar__right">
        {extra}
        {showSpeed && (
          <Slider
            label="速度"
            min={0.5}
            max={2.5}
            step={0.25}
            value={timeline.speed}
            valueText={`${timeline.speed.toFixed(2)}×`}
            onChange={timeline.setSpeed}
          />
        )}
      </div>
    </div>
  );
}

export interface ScrubberTrackBlock {
  start: number;
  dur: number;
  label?: string;
  tone?: AnyTone;
  hatched?: boolean;
  dashed?: boolean;
}

export interface ScrubberTrack {
  id: string;
  label: string;
  sublabel?: string;
  blocks: readonly ScrubberTrackBlock[];
}

export interface SvgScrubberProps {
  x: number;
  y: number;
  width: number;
  duration: number;
  t: number;
  onSeek: (nextT: number) => void;
  tracks: readonly ScrubberTrack[];
  /** 当前选中的对照轨 ID（用于单选对比，点击任意轨即可切换） */
  activeTrackId?: string;
  onSelectTrack?: (id: string) => void;
  /** 左侧标签区宽度 */
  labelWidth?: number;
  /** 单轨高度 */
  rowHeight?: number;
  /** 行间距 */
  rowGap?: number;
  /** 刻度值列表 */
  ticks?: readonly number[];
  /** 单位后缀 */
  unit?: string;
  /** 格式化游标气泡标签 */
  formatCursor?: (t: number) => string;
}

/**
 * 嵌入 SVG 舞台的可拖拽时间轴 + 多方案对照甘特轨：
 * - 指针拖拽轨道任意位置实时更新 t
 * - 多轨模式下点击左侧单选圆点切换活跃方案，垂直游标停在同一时刻瞬间对照差异
 */
export function SvgScrubber({
  x,
  y,
  width,
  duration,
  t,
  onSeek,
  tracks,
  activeTrackId,
  onSelectTrack,
  labelWidth = 152,
  rowHeight = 22,
  rowGap = 10,
  ticks,
  unit = '',
  formatCursor,
}: SvgScrubberProps) {
  const safeDur = duration > 0 ? duration : 1;
  const trackX = x + labelWidth;
  const trackW = Math.max(80, width - labelWidth - 10);
  const totalRowsH = tracks.length * rowHeight + Math.max(0, tracks.length - 1) * rowGap;
  const clampedT = Math.max(0, Math.min(safeDur, t));
  const cursorX = trackX + (clampedT / safeDur) * trackW;

  const trackGroupRef = useRef<SVGGElement>(null);
  const [dragging, setDragging] = useState(false);

  const clientXToT = useCallback(
    (clientX: number, target: Element) => {
      const rect = target.getBoundingClientRect();
      if (rect.width <= 0) return clampedT;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * safeDur;
    },
    [clampedT, safeDur],
  );

  const onPointerDown = (e: PointerEvent<SVGRectElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    onSeek(clientXToT(e.clientX, e.currentTarget));
  };

  const onPointerMove = (e: PointerEvent<SVGRectElement>) => {
    if (!dragging) return;
    onSeek(clientXToT(e.clientX, e.currentTarget));
  };

  const onPointerUp = (e: PointerEvent<SVGRectElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  const onKeyDown = (e: KeyboardEvent<SVGRectElement>) => {
    const step = safeDur / 20;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSeek(Math.min(safeDur, clampedT + step));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSeek(Math.max(0, clampedT - step));
    }
  };

  const tickList =
    ticks ?? Array.from({ length: 5 }, (_, i) => Number(((safeDur * i) / 4).toFixed(1)));
  const cursorLabel = formatCursor ? formatCursor(clampedT) : `${clampedT.toFixed(1)}${unit}`;

  return (
    <g ref={trackGroupRef} className="wisp-scrubber">
      {tracks.map((tr, idx) => {
        const ry = y + idx * (rowHeight + rowGap);
        const isSelected = activeTrackId === undefined || activeTrackId === tr.id;
        const selectable = Boolean(onSelectTrack);

        return (
          <g key={tr.id} opacity={isSelected ? 1 : 0.62} className="wisp-svg-fade">
            {/* 左侧方案标签（支持多方案切换点击） */}
            <g
              className={selectable ? 'wisp-svg-cell' : undefined}
              role={selectable ? 'button' : undefined}
              tabIndex={selectable ? 0 : undefined}
              aria-pressed={selectable ? isSelected : undefined}
              aria-label={selectable ? `切换方案：${tr.label}` : undefined}
              onClick={selectable ? () => onSelectTrack?.(tr.id) : undefined}
              onKeyDown={
                selectable
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectTrack?.(tr.id);
                      }
                    }
                  : undefined
              }
            >
              {selectable && (
                <>
                  <circle
                    cx={x + 9}
                    cy={ry + rowHeight / 2}
                    r={6}
                    fill="var(--wisp-bg)"
                    stroke={isSelected ? 'var(--wisp-accent)' : 'var(--wisp-muted)'}
                    strokeWidth={isSelected ? 1.8 : 1.2}
                  />
                  {isSelected && (
                    <circle cx={x + 9} cy={ry + rowHeight / 2} r={3} fill="var(--wisp-accent)" />
                  )}
                </>
              )}
              <text
                x={selectable ? x + 21 : x + 4}
                y={ry + (tr.sublabel ? rowHeight / 2 - 1 : rowHeight / 2 + 4)}
                className="wisp-svg-lbl"
                fontWeight={isSelected ? 600 : 500}
              >
                {tr.label}
              </text>
              {tr.sublabel && (
                <text
                  x={selectable ? x + 21 : x + 4}
                  y={ry + rowHeight / 2 + 10}
                  className="wisp-svg-note"
                >
                  {tr.sublabel}
                </text>
              )}
            </g>

            {/* 轨道背景槽 */}
            <rect
              x={trackX}
              y={ry}
              width={trackW}
              height={rowHeight}
              rx={3}
              fill="var(--wisp-surface)"
              stroke={isSelected && selectable ? 'var(--wisp-accent)' : 'var(--wisp-border)'}
              strokeWidth={isSelected && selectable ? 1.25 : 1}
            />

            {/* 色块段 */}
            {tr.blocks.map((blk, bi) => {
              const bx = trackX + Math.max(0, Math.min(1, blk.start / safeDur)) * trackW;
              const bw = Math.max(2, Math.min(trackX + trackW - bx, (blk.dur / safeDur) * trackW));
              const tone = blk.tone ?? 'active';
              return (
                <g key={`${tr.id}-b-${bi}`}>
                  <rect
                    x={bx + 0.5}
                    y={ry + 2}
                    width={Math.max(1, bw - 1)}
                    height={rowHeight - 4}
                    rx={2}
                    fill={blk.hatched ? 'var(--wisp-surface)' : toneFillVar(tone)}
                    stroke={toneStrokeVar(tone)}
                    strokeWidth={1}
                    strokeDasharray={blk.dashed ? '3 2' : undefined}
                  />
                  {blk.hatched && (
                    <rect
                      x={bx + 0.5}
                      y={ry + 2}
                      width={Math.max(1, bw - 1)}
                      height={rowHeight - 4}
                      rx={2}
                      fill="none"
                      stroke={toneStrokeVar(tone)}
                      strokeWidth={1}
                      strokeDasharray="2 3"
                    />
                  )}
                  {blk.label && bw >= 36 && (
                    <text
                      x={bx + bw / 2}
                      y={ry + rowHeight / 2 + 4}
                      textAnchor="middle"
                      className="wisp-svg-mono"
                      fill="var(--wisp-fg)"
                    >
                      {blk.label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}

      {/* 刻度线 */}
      {tickList.map((tk) => {
        const tx = trackX + (tk / safeDur) * trackW;
        const anchor = tk <= 0 ? 'start' : tk >= safeDur ? 'end' : 'middle';
        return (
          <g key={`tk-${tk}`}>
            <line
              x1={tx}
              y1={y + totalRowsH + 2}
              x2={tx}
              y2={y + totalRowsH + 6}
              stroke="var(--wisp-border)"
              strokeWidth={1}
            />
            <text
              x={tx}
              y={y + totalRowsH + 17}
              textAnchor={anchor}
              className="wisp-svg-mono"
              fill="var(--wisp-muted)"
            >
              {`${tk}${unit}`}
            </text>
          </g>
        );
      })}

      {/* 垂直共享游标线 + 顶部时间标签 */}
      <line
        x1={cursorX}
        y1={y - 6}
        x2={cursorX}
        y2={y + totalRowsH + 3}
        stroke="var(--wisp-fg)"
        strokeWidth={1.6}
        pointerEvents="none"
      />
      <circle cx={cursorX} cy={y - 6} r={3.5} fill="var(--wisp-fg)" pointerEvents="none" />
      <text
        x={Math.max(trackX + 20, Math.min(trackX + trackW - 20, cursorX))}
        y={y - 12}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill="var(--wisp-fg)"
        pointerEvents="none"
      >
        {cursorLabel}
      </text>

      {/* 透明拖拽热区覆盖全部轨道 */}
      <rect
        x={trackX}
        y={y - 8}
        width={trackW}
        height={totalRowsH + 16}
        fill="transparent"
        style={{ cursor: dragging ? 'grabbing' : 'ew-resize' }}
        role="slider"
        tabIndex={0}
        aria-label="拖动时间轴游标"
        aria-valuemin={0}
        aria-valuemax={safeDur}
        aria-valuenow={Number(clampedT.toFixed(1))}
        aria-valuetext={cursorLabel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onKeyDown={onKeyDown}
      />
    </g>
  );
}

export interface MiniCodeLine {
  text: string;
  active?: boolean;
  dimmed?: boolean;
  tone?: AnyTone;
}

export interface MiniCodePanelProps {
  x: number;
  y: number;
  width: number;
  title?: string;
  lines: readonly MiniCodeLine[];
  lineHeight?: number;
}

/** 嵌入 SVG 内的精简同步代码窗（3-6 行），随状态或模式切换即时高亮/改写 */
export function MiniCodePanel({ x, y, width, title, lines, lineHeight = 20 }: MiniCodePanelProps) {
  const headH = title ? 24 : 8;
  const height = headH + lines.length * lineHeight + 8;

  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={4}
        fill="var(--wisp-code-bg)"
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      {title && (
        <>
          <text x={x + 10} y={y + 16} className="wisp-svg-mono" fill="var(--wisp-muted)">
            {title}
          </text>
          <line
            x1={x}
            y1={y + headH}
            x2={x + width}
            y2={y + headH}
            stroke="var(--wisp-border)"
            strokeWidth={1}
          />
        </>
      )}
      {lines.map((ln, idx) => {
        const ly = y + headH + 4 + idx * lineHeight;
        const tone = ln.tone ?? 'active';
        return (
          <g key={idx} opacity={ln.dimmed ? 0.42 : 1}>
            {ln.active && (
              <rect
                x={x + 4}
                y={ly}
                width={width - 8}
                height={lineHeight - 2}
                rx={2}
                fill={toneFillVar(tone)}
                stroke={toneStrokeVar(tone)}
                strokeWidth={0.9}
              />
            )}
            <text
              x={x + 10}
              y={ly + lineHeight - 6}
              className="wisp-svg-mono"
              fill={ln.active ? toneStrokeVar(tone) : 'var(--wisp-fg)'}
            >
              {ln.text}
            </text>
          </g>
        );
      })}
    </g>
  );
}

export interface LegendItem {
  label: string;
  tone: AnyTone;
  hatched?: boolean;
  dashed?: boolean;
}

/** 极简水平 SVG 图例条 */
export function SvgLegend({
  x,
  y,
  items,
  itemGap = 118,
}: {
  x: number;
  y: number;
  items: readonly LegendItem[];
  itemGap?: number;
}) {
  return (
    <g>
      {items.map((it, i) => {
        const ix = x + i * itemGap;
        return (
          <g key={it.label}>
            <rect
              x={ix}
              y={y}
              width={11}
              height={11}
              rx={2}
              fill={it.hatched ? 'var(--wisp-surface)' : toneFillVar(it.tone)}
              stroke={toneStrokeVar(it.tone)}
              strokeWidth={1.1}
              strokeDasharray={it.dashed || it.hatched ? '2 2' : undefined}
            />
            <text x={ix + 16} y={y + 9.5} className="wisp-svg-note">
              {it.label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

export interface InteractiveCellProps {
  label: string;
  active?: boolean;
  onActivate: () => void;
  onHover?: (hovered: boolean) => void;
  children: ReactNode;
}

/** 统一 SVG 可点击与悬停联动元素（支持键盘 Enter/Space 与指针移入移出） */
export function InteractiveCell({
  label,
  active,
  onActivate,
  onHover,
  children,
}: InteractiveCellProps) {
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={active}
      className="wisp-svg-cell"
      onClick={onActivate}
      onPointerEnter={onHover ? () => onHover(true) : undefined}
      onPointerLeave={onHover ? () => onHover(false) : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onActivate();
        }
      }}
    >
      {children}
    </g>
  );
}

export interface SvgTexProps {
  /** 锚点 X（anchor="middle" 为中心，"start"/"end" 为左右缘） */
  x: number;
  /** 锚点 Y（垂直居中） */
  y: number;
  width?: number;
  height?: number;
  /** 纯 TeX 公式（不含 $），与 text 二选一 */
  tex?: string;
  /** 混排文本（含 $...$ 行内公式），与 tex 二选一 */
  text?: string;
  tone?: AnyTone;
  muted?: boolean;
  anchor?: 'start' | 'middle' | 'end';
  size?: number;
}

const TEX_JUSTIFY = { start: 'flex-start', middle: 'center', end: 'flex-end' } as const;

/**
 * SVG 内嵌真 KaTeX 公式渲染原语：
 * - 通过 foreignObject + astro-wisp <Tex>/<RichText> 渲染，SSR 直出无闪烁、跟随明暗主题
 * - pointerEvents: none + overflow: visible，绝不遮挡父级 InteractiveCell 点击或裁切上下标
 */
export function SvgTex({
  x,
  y,
  width = 140,
  height = 26,
  tex,
  text,
  tone,
  muted = false,
  anchor = 'middle',
  size,
}: SvgTexProps) {
  const left = anchor === 'middle' ? x - width / 2 : anchor === 'end' ? x - width : x;
  const color = tone ? toneStrokeVar(tone) : muted ? 'var(--wisp-muted)' : 'var(--wisp-fg)';
  const style: CSSProperties = {
    color,
    justifyContent: TEX_JUSTIFY[anchor],
    ...(size ? { fontSize: `${size}px` } : {}),
  };

  return (
    <foreignObject
      x={left}
      y={y - height / 2}
      width={width}
      height={height}
      style={{ overflow: 'visible', pointerEvents: 'none' }}
    >
      <div className="wisp-svg-tex" style={style}>
        {tex !== undefined ? <Tex tex={tex} /> : <RichText text={text ?? ''} />}
      </div>
    </foreignObject>
  );
}
