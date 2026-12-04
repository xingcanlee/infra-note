import { Tex } from 'astro-wisp/explainers';
import { Mafs, useTransformContext, vec, type MafsProps } from 'mafs';
import 'mafs/core.css';
import type { ReactNode } from 'react';
import { useIsClient } from './tokens';

export interface MafsCanvasProps extends Omit<MafsProps, 'children'> {
  ariaLabel: string;
  interactive?: boolean;
  children: ReactNode;
}

/**
 * Mafs 2D 几何与向量交互画布：
 * - 全部颜色通过 kit.css 将 --mafs-* 映射至 --wisp-* 令牌
 * - 服务端渲染干净语义占位，避免第三方库内联颜色触发校验或水合告警
 */
export function MafsCanvas({
  ariaLabel,
  interactive = false,
  height = 280,
  pan = false,
  zoom = false,
  children,
  ...rest
}: MafsCanvasProps) {
  const isClient = useIsClient();
  const role = interactive ? 'group' : 'img';
  if (!isClient) {
    return (
      <div
        className="wisp-mafs-host wisp-mafs-ssr"
        style={{ height }}
        role={role}
        aria-label={ariaLabel}
      />
    );
  }
  return (
    <div className="wisp-mafs-host" role={role} aria-label={ariaLabel}>
      <Mafs height={height} pan={pan} zoom={zoom} {...rest}>
        {children}
      </Mafs>
    </div>
  );
}

export interface MafsTexProps {
  /** 数学坐标系中的锚点 `[x, y]` */
  at: readonly [number, number];
  /** TeX 源码（不带 `$`），直接交给 astro-wisp `<Tex />` 渲染 KaTeX */
  tex: string;
  color?: string;
}

/** 在 Mafs SVG 画布内按数学坐标精确定位 KaTeX 公式标注（零 Unicode 降级）。 */
export function MafsTex({ at, tex, color }: MafsTexProps) {
  const { viewTransform, userTransform } = useTransformContext();
  const combined = vec.matrixMult(viewTransform, userTransform);
  const [px, py] = vec.transform([at[0], at[1]], combined);
  const boxW = 140;
  const boxH = 36;

  return (
    <foreignObject
      x={px - boxW / 2}
      y={py - boxH / 2}
      width={boxW}
      height={boxH}
      style={{ overflow: 'visible', pointerEvents: 'none' }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <span className="wisp-mafs-tex" style={color ? { color } : undefined}>
          <Tex tex={tex} />
        </span>
      </div>
    </foreignObject>
  );
}
