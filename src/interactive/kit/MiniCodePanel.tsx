import { toneFillVar, toneStrokeVar, type AnyTone } from 'astro-wisp/interactive';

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
