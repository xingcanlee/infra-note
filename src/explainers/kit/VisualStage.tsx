import { createContext, useContext, useId, type ReactNode } from 'react';
import { toneFillVar, toneStrokeVar, type AnyTone } from './tokens';

export type SvgHueKey =
  'blue' | 'green' | 'amber' | 'rose' | 'violet' | 'teal' | 'orange' | 'slate';

const HUE_LIST: readonly SvgHueKey[] = [
  'blue',
  'green',
  'amber',
  'rose',
  'violet',
  'teal',
  'orange',
  'slate',
];

const TONE_TO_HUE: Record<AnyTone, SvgHueKey> = {
  q: 'blue',
  active: 'blue',
  blue: 'blue',
  k: 'amber',
  highlight: 'amber',
  amber: 'amber',
  v: 'green',
  done: 'green',
  green: 'green',
  grad: 'rose',
  error: 'rose',
  rose: 'rose',
  weight: 'violet',
  violet: 'violet',
  activation: 'teal',
  teal: 'teal',
  bias: 'orange',
  orange: 'orange',
  mask: 'slate',
  visited: 'slate',
  slate: 'slate',
  neutral: 'slate',
};

export function toneToHue(tone: AnyTone = 'neutral'): SvgHueKey {
  return TONE_TO_HUE[tone] ?? 'slate';
}

export interface SvgDefsCtx {
  hatch: (tone?: AnyTone) => string;
  arrow: (tone?: AnyTone) => string;
}

const SvgDefsContext = createContext<SvgDefsCtx>({
  hatch: () => 'none',
  arrow: () => 'none',
});

/** 获取当前 SvgStage 注入的作用域斜线纹理与箭头引用。 */
export function useSvgDefs(): SvgDefsCtx {
  return useContext(SvgDefsContext);
}

export interface SvgStageProps {
  width?: number;
  height: number;
  ariaLabel: string;
  children?: ReactNode;
}

/**
 * 固定舞台纯语义内联 SVG 画布：
 * - 100% 绑定 --wisp-* 语义令牌，跟随站点明暗主题自适应
 * - 作用域化注入斜线填充（hatch）与矢端箭头（marker），禁止硬编码色值
 */
export function SvgStage({ width = 700, height, ariaLabel, children }: SvgStageProps) {
  const rawId = useId();
  const scope = rawId.replace(/[^a-zA-Z0-9_-]/g, '') || 'stage';

  const ctx: SvgDefsCtx = {
    hatch: (tone = 'neutral') => `url(#wisp-pat-${scope}-${toneToHue(tone)})`,
    arrow: (tone = 'neutral') => `url(#wisp-mk-${scope}-${toneToHue(tone)})`,
  };

  return (
    <SvgDefsContext.Provider value={ctx}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="wisp-svg-stage"
        role="img"
        aria-label={ariaLabel}
      >
        <defs>
          {HUE_LIST.map((hue) => (
            <pattern
              key={`pat-${hue}`}
              id={`wisp-pat-${scope}-${hue}`}
              width={6}
              height={6}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width={6} height={6} fill={toneFillVar(hue)} />
              <line
                x1={0}
                y1={0}
                x2={0}
                y2={6}
                stroke={toneStrokeVar(hue)}
                strokeWidth={1.25}
                strokeOpacity={0.34}
              />
            </pattern>
          ))}
          {HUE_LIST.map((hue) => (
            <marker
              key={`mk-${hue}`}
              id={`wisp-mk-${scope}-${hue}`}
              viewBox="0 0 8 8"
              refX={6.5}
              refY={4}
              markerWidth={5.5}
              markerHeight={5.5}
              orient="auto-start-reverse"
            >
              <path d="M1 1.5 L6.5 4 L1 6.5 Z" fill={toneStrokeVar(hue)} />
            </marker>
          ))}
        </defs>
        {children}
      </svg>
    </SvgDefsContext.Provider>
  );
}

export interface FlowPathProps {
  d: string;
  tone?: AnyTone;
  active?: boolean;
  dimmed?: boolean;
  dashed?: boolean;
  flow?: boolean;
  speed?: 'slow' | 'normal' | 'fast';
  arrowEnd?: boolean;
  arrowStart?: boolean;
  strokeWidth?: number;
}

/** 固定坐标数据流连线：支持透明淡化（fade）与轻量 CSS 虚线流动（遵循 reduced-motion）。 */
export function FlowPath({
  d,
  tone = 'active',
  active = true,
  dimmed = false,
  dashed = false,
  flow = false,
  speed = 'normal',
  arrowEnd = true,
  arrowStart = false,
  strokeWidth = 1.6,
}: FlowPathProps) {
  const { arrow } = useSvgDefs();
  const cls = [
    'wisp-svg-fade',
    flow
      ? speed === 'fast'
        ? 'wisp-svg-flow wisp-svg-flow--fast'
        : speed === 'slow'
          ? 'wisp-svg-flow wisp-svg-flow--slow'
          : 'wisp-svg-flow'
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <path
      d={d}
      fill="none"
      className={cls}
      stroke={toneStrokeVar(tone)}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={flow ? undefined : dashed ? '4 4' : undefined}
      opacity={dimmed ? 0.16 : active ? 1 : 0.45}
      markerEnd={arrowEnd ? arrow(tone) : undefined}
      markerStart={arrowStart ? arrow(tone) : undefined}
    />
  );
}

export interface VisualBarProps {
  x: number;
  y: number;
  maxWidth: number;
  height?: number;
  ratio: number;
  label: string;
  valueText: string;
  tone?: AnyTone;
  hatched?: boolean;
  dimmed?: boolean;
  labelWidth?: number;
}

/** 图内等比视觉尺：直观对比 HBM 吞吐、碎片率、拷贝字节或各卡算力负载。 */
export function VisualBar({
  x,
  y,
  maxWidth,
  height = 14,
  ratio,
  label,
  valueText,
  tone = 'done',
  hatched = false,
  dimmed = false,
  labelWidth = 96,
}: VisualBarProps) {
  const { hatch } = useSvgDefs();
  const clamped = Math.max(0, Math.min(1, ratio));
  const trackX = x + labelWidth;
  const fillW = Math.max(clamped > 0 ? 4 : 0, maxWidth * clamped);

  return (
    <g className="wisp-svg-fade" opacity={dimmed ? 0.25 : 1}>
      <text x={x + labelWidth - 8} y={y + height / 2 + 4} textAnchor="end" className="wisp-svg-lbl">
        {label}
      </text>
      <rect
        x={trackX}
        y={y}
        width={maxWidth}
        height={height}
        rx={3}
        fill="var(--wisp-bg)"
        stroke="var(--wisp-border)"
        strokeWidth={1}
      />
      <rect
        x={trackX}
        y={y}
        width={fillW}
        height={height}
        rx={3}
        className="wisp-svg-bar-fill"
        fill={hatched ? hatch(tone) : toneFillVar(tone)}
        stroke={toneStrokeVar(tone)}
        strokeWidth={1.25}
      />
      <text
        x={trackX + maxWidth + 8}
        y={y + height / 2 + 4}
        textAnchor="start"
        className="wisp-svg-mono"
        fill={toneStrokeVar(tone)}
      >
        {valueText}
      </text>
    </g>
  );
}

export interface PlayControlsProps {
  playing: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onReset: () => void;
  canPrev: boolean;
  canNext: boolean;
  stepText?: string;
}

/** 步进与自动推演控制条：用于多步时序与动画演示（尊重用户主动停顿）。 */
export function PlayControls({
  playing,
  onTogglePlay,
  onPrev,
  onNext,
  onReset,
  canPrev,
  canNext,
  stepText,
}: PlayControlsProps) {
  return (
    <div className="wisp-play-bar" role="group" aria-label="动画播放控制">
      <button type="button" className="wisp-play-btn" onClick={onReset}>
        重头开始
      </button>
      <button type="button" className="wisp-play-btn" onClick={onPrev} disabled={!canPrev}>
        上一步
      </button>
      <button type="button" className="wisp-play-btn" onClick={onNext} disabled={!canNext}>
        下一步
      </button>
      <button
        type="button"
        className="wisp-play-btn"
        data-active={playing ? 'true' : undefined}
        onClick={onTogglePlay}
      >
        {playing ? '暂停' : '播放'}
      </button>
      {stepText && <span className="wisp-play-status">{stepText}</span>}
    </div>
  );
}
