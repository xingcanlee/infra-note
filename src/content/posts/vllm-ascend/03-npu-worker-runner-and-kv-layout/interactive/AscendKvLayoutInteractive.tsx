import { useMemo, useState } from 'react';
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
  useSvgDefs,
  type AnyTone,
} from '@/interactive/kit';

export type KvLayoutMode = 'nd' | 'nz' | 'bhsd';
export type TransposeSubMode = 'bsnd' | 'bhsd';

const DEFAULT_COORD: Coord = { s: 1, h: 0, d: 16 };

const S_DIM = 32;
const H_DIM = 2;
const D_DIM = 32;
const Z_TILE = 16;

const S_SAMPLES = [0, 1, 16, 17] as const;
const D_SAMPLES = [0, 1, 16, 17] as const;

type SSample = (typeof S_SAMPLES)[number];
type DSample = (typeof D_SAMPLES)[number];
type HSample = 0 | 1;

interface Coord {
  s: SSample;
  h: HSample;
  d: DSample;
}

function computeOffset(mode: KvLayoutMode, subMode: TransposeSubMode, c: Coord): number {
  if (mode === 'nd' || (mode === 'bhsd' && subMode === 'bsnd')) {
    return c.s * (H_DIM * D_DIM) + c.h * D_DIM + c.d;
  }
  if (mode === 'bhsd') {
    return c.h * (S_DIM * D_DIM) + c.s * D_DIM + c.d;
  }
  const dOut = Math.floor(c.d / Z_TILE);
  const dIn = c.d % Z_TILE;
  const sOut = Math.floor(c.s / Z_TILE);
  const sIn = c.s % Z_TILE;
  const tileIdx = c.h * 4 + dOut * 2 + sOut;
  return tileIdx * 256 + sIn * Z_TILE + dIn;
}

function KvStageSvg({
  mode,
  subMode,
  coord,
  hoveredCoord,
  onSelectCoord,
  onHoverCoord,
}: {
  mode: KvLayoutMode;
  subMode: TransposeSubMode;
  coord: Coord;
  hoveredCoord: Coord | null;
  onSelectCoord: (next: Coord) => void;
  onHoverCoord: (next: Coord | null) => void;
}) {
  const { hatch } = useSvgDefs();
  const active = hoveredCoord ?? coord;
  const offset = computeOffset(mode, subMode, active);

  const dOut = Math.floor(active.d / Z_TILE);
  const dIn = active.d % Z_TILE;
  const sOut = Math.floor(active.s / Z_TILE);
  const sIn = active.s % Z_TILE;
  const tileIdx = active.h * 4 + dOut * 2 + sOut;

  const isNz = mode === 'nz';
  const isHeadOuter = mode === 'bhsd' && subMode === 'bhsd';

  const sIdx = S_SAMPLES.indexOf(active.s);
  const dIdx = D_SAMPLES.indexOf(active.d);

  const cellGeom = (row: number, col: number) => ({
    x: 56 + col * 56,
    y: 100 + row * 31,
    w: 52,
    h: 27,
  });

  const selCell = cellGeom(sIdx, dIdx);
  const srcX = selCell.x + selCell.w;
  const srcY = selCell.y + selCell.h / 2;

  // Compute physical target anchor on right panel
  const targetAnchor = (() => {
    if (isNz) {
      const tx = 370 + dOut * 162;
      const ty = 62 + sOut * 86;
      return { x: tx, y: ty + 36 };
    }
    if (isHeadOuter) {
      const by = 62 + active.h * 86;
      return { x: 370, y: by + 22 + sIdx * 13 };
    }
    const ry = 62 + sIdx * 41;
    const rx = 370 + active.h * 158;
    return { x: rx, y: ry + 17 };
  })();

  const formulaTex = isNz
    ? `\\text{offset}_{\\text{NZ}}(${active.s},${active.h},${active.d}) = (${active.h}\\cdot 4 + ${dOut}\\cdot 2 + ${sOut})\\cdot 256 + ${sIn}\\cdot 16 + ${dIn} = ${offset}`
    : isHeadOuter
      ? `\\text{offset}_{\\text{BHSD}}(${active.s},${active.h},${active.d}) = ${active.h}\\cdot 1024 + ${active.s}\\cdot 32 + ${active.d} = ${offset}`
      : `\\text{offset}_{\\text{${mode === 'nd' ? 'ND' : 'BSND'}}}(${active.s},${active.h},${active.d}) = ${active.s}\\cdot 64 + ${active.h}\\cdot 32 + ${active.d} = ${offset}`;

  const activeTone: AnyTone = isNz ? 'done' : isHeadOuter ? 'active' : 'highlight';

  return (
    <SvgStage
      width={700}
      height={320}
      ariaLabel="ND 连续、NZ 16x16 分形与 BSND/BHSD 转置物理布局及偏移追踪画布"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={132}
        items={[
          { label: 'Head 0 / 常规通道', tone: 'active' },
          { label: 'Head 1 / 32 B 对齐', tone: 'done' },
          { label: 'Z 序索引 / 追踪焦点', tone: 'highlight' },
        ]}
      />
      <SvgTex
        x={684}
        y={16}
        width={216}
        anchor="end"
        size={11.5}
        tone={activeTone}
        tex={`(s,h,d)=(${active.s},${active.h},${active.d}) \\to ${offset}`}
      />

      {/* Left Panel Title & Head Tabs */}
      <text x={16} y={42} className="wisp-svg-title">
        逻辑坐标 (S=32, H=2, D=32)
      </text>
      {([0, 1] as const).map((h) => {
        const isSelH = active.h === h;
        const hx = 56 + h * 112;
        const hTone: AnyTone = h === 0 ? 'active' : 'done';
        return (
          <InteractiveCell
            key={`head-${h}`}
            label={`切换 Head ${h}`}
            active={isSelH}
            onActivate={() => onSelectCoord({ ...coord, h })}
            onHover={(hv) => onHoverCoord(hv ? { ...active, h } : null)}
          >
            <rect
              x={hx}
              y={52}
              width={106}
              height={24}
              rx={3}
              fill={isSelH ? toneFillVar(hTone) : 'var(--wisp-surface)'}
              stroke={isSelH ? 'var(--wisp-accent)' : 'var(--wisp-border)'}
              strokeWidth={isSelH ? 1.8 : 1}
            />
            <SvgTex
              x={hx + 53}
              y={64}
              width={90}
              size={11.5}
              tone={isSelH ? hTone : undefined}
              muted={!isSelH}
              tex={`h = ${h}`}
            />
          </InteractiveCell>
        );
      })}

      {/* Left Matrix Column (d) & Row (s) Headers */}
      {D_SAMPLES.map((d, ci) => (
        <SvgTex
          key={`dlbl-${d}`}
          x={56 + ci * 56 + 26}
          y={89}
          width={48}
          size={11}
          muted={active.d !== d}
          tone={active.d === d ? 'highlight' : undefined}
          tex={`d_{${d}}`}
        />
      ))}
      {S_SAMPLES.map((s, ri) => (
        <SvgTex
          key={`slbl-${s}`}
          x={32}
          y={100 + ri * 31 + 13.5}
          width={36}
          size={11}
          muted={active.s !== s}
          tone={active.s === s ? 'highlight' : undefined}
          tex={`s_{${s}}`}
        />
      ))}

      {/* 16x16 Fractal Tile Boundary Guides */}
      <line
        x1={166}
        y1={96}
        x2={166}
        y2={224}
        stroke={isNz ? toneStrokeVar('highlight') : 'var(--wisp-border)'}
        strokeWidth={isNz ? 1.3 : 1}
        strokeDasharray="3 3"
      />
      <line
        x1={52}
        y1={160.5}
        x2={280}
        y2={160.5}
        stroke={isNz ? toneStrokeVar('highlight') : 'var(--wisp-border)'}
        strokeWidth={isNz ? 1.3 : 1}
        strokeDasharray="3 3"
      />

      {/* 4x4 Interactive (s, d) Coordinate Grid */}
      {S_SAMPLES.map((s, ri) =>
        D_SAMPLES.map((d, ci) => {
          const g = cellGeom(ri, ci);
          const isSel = active.s === s && active.d === d;
          const cellTone: AnyTone = isSel ? 'highlight' : active.h === 0 ? 'active' : 'done';
          const cellOff = computeOffset(mode, subMode, { s, h: active.h, d });

          return (
            <InteractiveCell
              key={`cell-${s}-${d}`}
              label={`选择坐标 s=${s}, h=${active.h}, d=${d}`}
              active={isSel}
              onActivate={() => onSelectCoord({ s, h: active.h, d })}
              onHover={(hv) => onHoverCoord(hv ? { s, h: active.h, d } : null)}
            >
              <rect
                x={g.x}
                y={g.y}
                width={g.w}
                height={g.h}
                rx={3}
                fill={isSel ? toneFillVar('highlight') : toneFillVar(cellTone)}
                stroke={isSel ? 'var(--wisp-accent)' : toneStrokeVar(cellTone)}
                strokeWidth={isSel ? 2.1 : 1}
                opacity={isSel ? 1 : 0.78}
              />
              <text
                x={g.x + g.w / 2}
                y={g.y + 17}
                textAnchor="middle"
                className="wisp-svg-mono"
                fill={isSel ? toneStrokeVar('highlight') : toneStrokeVar(cellTone)}
              >
                {String(cellOff)}
              </text>
            </InteractiveCell>
          );
        }),
      )}

      {/* Gliding focus ring around selected logical (s, d) cell */}
      <g
        className="wisp-svg-glide"
        style={{ transform: `translate(${selCell.x}px, ${selCell.y}px)` }}
        pointerEvents="none"
      >
        <rect
          x={-2.5}
          y={-2.5}
          width={selCell.w + 5}
          height={selCell.h + 5}
          rx={4}
          fill="none"
          stroke={toneStrokeVar('highlight')}
          strokeWidth={1.8}
        />
      </g>

      {/* Middle Corridor FlowPath */}
      <g>
        <FlowPath
          d={`M ${srcX + 2} ${srcY} C 325 ${srcY}, 325 ${targetAnchor.y}, ${targetAnchor.x - 2} ${targetAnchor.y}`}
          tone={activeTone}
          flow
          speed="fast"
          strokeWidth={2}
        />
      </g>

      {/* Right Panel Header */}
      <g>
        <text x={370} y={42} className="wisp-svg-title">
          {isNz
            ? `物理视图：FRACTAL_NZ (h=${active.h} · Cube 16×16 分形)`
            : isHeadOuter
              ? '物理视图：BHSD / BNSD [B, H, S, D] (Head 外置)'
              : `物理视图：${mode === 'nd' ? 'ND 连续 [S, H, D]' : 'BSND [B, S, N, D]'} (Token 外置)`}
        </text>

        {/* Right Mode 1: NZ Fractal Cube 16x16 with Z-order / N-order tile indexing */}
        {isNz && (
          <>
            {/* Z-order / column-major tile traversal path */}
            <FlowPath d="M 444 138 L 444 146" tone="highlight" strokeWidth={1.6} />
            <FlowPath
              d="M 518 184 C 526 184, 526 98, 532 98"
              tone="highlight"
              dashed
              strokeWidth={1.6}
            />
            <FlowPath d="M 606 138 L 606 146" tone="highlight" strokeWidth={1.6} />

            {[0, 1].map((doIdx) =>
              [0, 1].map((soIdx) => {
                const tx = 370 + doIdx * 162;
                const ty = 62 + soIdx * 86;
                const tId = active.h * 4 + doIdx * 2 + soIdx;
                const isHitTile = doIdx === dOut && soIdx === sOut;
                const tTone: AnyTone = isHitTile ? 'done' : 'neutral';

                return (
                  <g key={`tile-${doIdx}-${soIdx}`}>
                    <rect
                      x={tx}
                      y={ty}
                      width={148}
                      height={74}
                      rx={4}
                      fill={isHitTile ? toneFillVar('done') : 'var(--wisp-surface)'}
                      stroke={isHitTile ? 'var(--wisp-accent)' : 'var(--wisp-border)'}
                      strokeWidth={isHitTile ? 2 : 1.1}
                    />
                    <SvgTex
                      x={tx + 8}
                      y={ty + 13}
                      width={132}
                      anchor="start"
                      size={10.5}
                      tone={isHitTile ? 'done' : undefined}
                      muted={!isHitTile}
                      tex={`T_{${tId}}\\; (d_{16}=${doIdx}, s_{16}=${soIdx})`}
                    />

                    {/* Mini 4x4 internal Cube 16x16 tile representation */}
                    {[0, 1, 2, 3].map((mr) => {
                      const rowActive = isHitTile && mr === sIn;
                      return (
                        <g key={`mr-${mr}`}>
                          {/* 32B Cube Row Highlight */}
                          <rect
                            x={tx + 10}
                            y={ty + 25 + mr * 10.5}
                            width={128}
                            height={9}
                            rx={2}
                            fill={rowActive ? toneFillVar('highlight') : 'var(--wisp-bg)'}
                            stroke={rowActive ? toneStrokeVar('highlight') : 'var(--wisp-border)'}
                            strokeWidth={rowActive ? 1.2 : 0.7}
                          />
                          {[0, 1, 2, 3].map((mc) => {
                            const colActive = rowActive && mc === dIn;
                            return (
                              <rect
                                key={`mc-${mc}`}
                                x={tx + 12 + mc * 31.5}
                                y={ty + 26.5 + mr * 10.5}
                                width={28}
                                height={6}
                                rx={1.5}
                                fill={
                                  colActive
                                    ? toneStrokeVar('highlight')
                                    : isHitTile
                                      ? toneFillVar(tTone)
                                      : hatch('neutral')
                                }
                              />
                            );
                          })}
                        </g>
                      );
                    })}
                  </g>
                );
              }),
            )}
          </>
        )}

        {/* Right Mode 2: ND Contiguous or BSND Token-Outer */}
        {!isNz && !isHeadOuter && (
          <>
            {S_SAMPLES.map((s, ri) => {
              const ry = 62 + ri * 41;
              const isSelRow = active.s === s;
              return (
                <g key={`nd-row-${s}`}>
                  <SvgTex
                    x={354}
                    y={ry + 17}
                    width={26}
                    anchor="end"
                    size={10.5}
                    muted={!isSelRow}
                    tone={isSelRow ? 'highlight' : undefined}
                    tex={`s_{${s}}`}
                  />
                  {([0, 1] as const).map((h) => {
                    const rx = 370 + h * 158;
                    const isHit = isSelRow && active.h === h;
                    const hTone: AnyTone = h === 0 ? 'active' : 'done';
                    const slotCol = dIdx;
                    return (
                      <g key={`nd-seg-${s}-${h}`}>
                        <rect
                          x={rx}
                          y={ry}
                          width={150}
                          height={34}
                          rx={3}
                          fill={isHit ? toneFillVar(hTone) : 'var(--wisp-surface)'}
                          stroke={isHit ? 'var(--wisp-accent)' : toneStrokeVar(hTone)}
                          strokeWidth={isHit ? 2 : 1}
                          opacity={isHit ? 1 : 0.72}
                        />
                        <text
                          x={rx + 8}
                          y={ry + 14}
                          className="wisp-svg-mono"
                          fill={isHit ? toneStrokeVar(hTone) : 'var(--wisp-muted)'}
                        >
                          {`h=${h} · +${s * 64 + h * 32}`}
                        </text>
                        {[0, 1, 2, 3].map((dc) => {
                          const isCellHit = isHit && dc === slotCol;
                          return (
                            <rect
                              key={`nd-d-${dc}`}
                              x={rx + 8 + dc * 34}
                              y={ry + 20}
                              width={30}
                              height={8}
                              rx={1.5}
                              fill={isCellHit ? toneStrokeVar('highlight') : 'var(--wisp-bg)'}
                              stroke={isCellHit ? toneStrokeVar('highlight') : 'var(--wisp-border)'}
                              strokeWidth={0.8}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </>
        )}

        {/* Right Mode 3: BHSD / BNSD Transposed Head-Outer */}
        {isHeadOuter && (
          <>
            {([0, 1] as const).map((h) => {
              const by = 62 + h * 86;
              const isSelHead = active.h === h;
              const hTone: AnyTone = h === 0 ? 'active' : 'done';
              return (
                <g key={`bhsd-head-${h}`}>
                  <rect
                    x={370}
                    y={by}
                    width={312}
                    height={76}
                    rx={4}
                    fill={isSelHead ? toneFillVar(hTone) : 'var(--wisp-surface)'}
                    stroke={isSelHead ? 'var(--wisp-accent)' : toneStrokeVar(hTone)}
                    strokeWidth={isSelHead ? 1.8 : 1.1}
                    opacity={isSelHead ? 1 : 0.65}
                  />
                  <text
                    x={380}
                    y={by + 14}
                    className="wisp-svg-mono"
                    fill={isSelHead ? toneStrokeVar(hTone) : 'var(--wisp-muted)'}
                  >
                    {`Head ${h} 连续区 (基址 +${h * 1024} 元素)`}
                  </text>
                  {S_SAMPLES.map((s, ri) => {
                    const rowY = by + 20 + ri * 13;
                    const isHitRow = isSelHead && active.s === s;
                    return (
                      <g key={`bhsd-s-${h}-${s}`}>
                        <rect
                          x={380}
                          y={rowY}
                          width={292}
                          height={10.5}
                          rx={2}
                          fill={isHitRow ? toneFillVar('highlight') : 'var(--wisp-bg)'}
                          stroke={isHitRow ? toneStrokeVar('highlight') : 'var(--wisp-border)'}
                          strokeWidth={isHitRow ? 1.3 : 0.75}
                        />
                        <text
                          x={386}
                          y={rowY + 8.5}
                          className="wisp-svg-mono"
                          fill={isHitRow ? toneStrokeVar('highlight') : 'var(--wisp-muted)'}
                        >
                          {`s=${s} (+${h * 1024 + s * 32})`}
                        </text>
                        {D_SAMPLES.map((_, dc) => {
                          const isSpot = isHitRow && dc === dIdx;
                          return (
                            <rect
                              key={`bhsd-d-${dc}`}
                              x={510 + dc * 39}
                              y={rowY + 1.5}
                              width={34}
                              height={7.5}
                              rx={1.5}
                              fill={isSpot ? toneStrokeVar('highlight') : toneFillVar(hTone)}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </>
        )}
      </g>

      {/* Physical Offset Formula Strip */}
      <g>
        <line x1={16} y1={238} x2={684} y2={238} stroke="var(--wisp-border)" strokeWidth={1} />
        <SvgTex x={350} y={260} width={664} size={12.5} tone={activeTone} tex={formulaTex} />
      </g>

      {/* Bottom Stride VisualBar + Cube Alignment Cue */}
      <g>
        <VisualBar
          x={16}
          y={290}
          labelWidth={104}
          maxWidth={168}
          height={15}
          ratio={isNz ? 16 / 64 : isHeadOuter ? 32 / 64 : 1}
          label="邻接 token 跨度"
          valueText={
            isNz ? '16 元素 (32 B 对齐)' : isHeadOuter ? '32 元素 (64 B)' : '64 元素 (128 B)'
          }
          tone={activeTone}
        />
        <SvgTex
          x={684}
          y={297}
          width={260}
          anchor="end"
          size={11.5}
          tone={activeTone}
          tex={
            isNz
              ? '\\text{Cube } 16\\times 16\\;\\;(T_{' + tileIdx + '}:\\; \\Delta s = z = 16)'
              : isHeadOuter
                ? '\\text{Transposed } [H,S,D]\\;\\;(\\Delta s = D = 32)'
                : '\\text{Row-Major } [S,H,D]\\;\\;(\\Delta s = H\\cdot D = 64)'
          }
        />
      </g>
    </SvgStage>
  );
}

export function AscendKvLayoutInteractive({
  title = '图 8：昇腾 KV Cache 布局演化与物理地址偏移追踪',
}: {
  title?: string;
}) {
  assertMaxHues(['active', 'done', 'highlight']);

  const [mode, setMode] = useState<KvLayoutMode>('nz');
  const [subMode, setSubMode] = useState<TransposeSubMode>('bhsd');
  const [coord, setCoord] = useState<Coord>(DEFAULT_COORD);
  const [hoveredCoord, setHoveredCoord] = useState<Coord | null>(null);

  const active = hoveredCoord ?? coord;
  const offset = computeOffset(mode, subMode, active);
  const dOut = Math.floor(active.d / Z_TILE);
  const sOut = Math.floor(active.s / Z_TILE);
  const dIn = active.d % Z_TILE;
  const sIn = active.s % Z_TILE;

  const caption = useMemo(() => {
    if (mode === 'nd') {
      return `ND 连续布局（选中 $(s,h,d)=(${active.s},${active.h},${active.d})$，物理偏移 $${offset}$）：按 token 顺序先放满所有头再换下一 token，相邻 token 地址跨度达 $H\\cdot D = 64$ 元素（$128\\text{ B}$）。`;
    }
    if (mode === 'nz') {
      return `NZ 分形布局（选中 $(${active.s},${active.h},${active.d})$ 落入第 $${active.h * 4 + dOut * 2 + sOut}$ 个 $16\\times 16$ Cube 块，块内 $(s_{\\text{in}}, d_{\\text{in}})=(${sIn},${dIn})$，偏移 $${offset}$）：Z 序块索引把同一头相邻 token 跨度压至 $z = 16$ 元素（精确对齐 $32\\text{ B}$ 读行）。`;
    }
    if (subMode === 'bsnd') {
      return `BSND 布局（选中 $(${active.s},${active.h},${active.d})$，偏移 $${offset}$）：块内保持 token 外置、头内连续，相邻 token 仍需跨越 $H\\cdot D = 64$ 元素。`;
    }
    return `BHSD / BNSD 转置布局（选中 $(${active.s},${active.h},${active.d})$，偏移 $${offset}$）：将头维 $H$ 换到 $S$ 外侧后，同头内相邻 token 跨度降为 $D = 32$ 元素，消除了多头交织跳跃。`;
  }, [mode, subMode, active, offset, dOut, sOut, dIn, sIn]);

  return (
    <InteractiveFigure
      title={title}
      label="ND 连续、NZ Cube 16x16 分形与 BSND/BHSD 物理布局对比交互图"
      caption={caption}
      onReset={() => {
        setMode('nz');
        setSubMode('bhsd');
        setCoord(DEFAULT_COORD);
        setHoveredCoord(null);
      }}
      headerExtra={
        <Segmented
          ariaLabel="切换 KV Cache 物理布局"
          value={mode}
          onChange={(nextMode) => {
            setHoveredCoord(null);
            setCoord(DEFAULT_COORD);
            if (nextMode === 'bhsd') setSubMode('bhsd');
            setMode(nextMode);
          }}
          options={[
            { id: 'nd', label: 'ND 连续' },
            { id: 'nz', label: 'NZ 分形 (Cube 16×16)' },
            { id: 'bhsd', label: 'BSND / BHSD' },
          ]}
        />
      }
      controls={
        <div className="wisp-tl-bar">
          <div className="wisp-tl-bar__left">
            {mode === 'bhsd' ? (
              <Segmented
                ariaLabel="切换 BSND 与 BHSD 轴序"
                value={subMode}
                onChange={(nextSub) => {
                  setHoveredCoord(null);
                  setCoord(DEFAULT_COORD);
                  setSubMode(nextSub);
                }}
                options={[
                  { id: 'bsnd', label: 'BSND (Token 外置)' },
                  { id: 'bhsd', label: 'BHSD / BNSD (Head 外置)' },
                ]}
              />
            ) : (
              <span className="wisp-tl-bar__hint">
                点击或悬停左侧 (s, h, d) 逻辑格，实时追踪物理偏移与分形块落点
              </span>
            )}
          </div>
          <div className="wisp-tl-bar__right">
            <span className="wisp-play-status">{`(s=${active.s}, h=${active.h}, d=${active.d}) -> offset ${offset}`}</span>
          </div>
        </div>
      }
    >
      <KvStageSvg
        mode={mode}
        subMode={subMode}
        coord={coord}
        hoveredCoord={hoveredCoord}
        onSelectCoord={setCoord}
        onHoverCoord={setHoveredCoord}
      />
    </InteractiveFigure>
  );
}

export default AscendKvLayoutInteractive;
