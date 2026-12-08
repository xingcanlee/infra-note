import { useMemo, useRef, useState } from 'react';
import {
  FlowPath,
  InteractiveFigure,
  Segmented,
  SvgLegend,
  SvgScrubber,
  SvgStage,
  SvgTex,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useTimeline,
  type AnyTone,
  type ScrubberTrack,
} from '@/interactive/kit';
import { buildDboMicrobatchSteps } from './steps';

export { buildDboMicrobatchSteps };

export interface DboMicrobatchInteractiveProps {
  title?: string;
}

type FocusRoute = 'both' | 'A' | 'B';

interface EngineUnitStatus {
  active: boolean;
  sub: string;
  tone: AnyTone;
}

interface RouteLiveSnapshot {
  attn: EngineUnitStatus;
  dispatch: EngineUnitStatus;
  mlp: EngineUnitStatus;
  combine: EngineUnitStatus;
  prefetch: EngineUnitStatus;
  routeATag: string;
  routeBTag: string;
  routeAEff: number;
  routeBEff: number;
}

function getRouteLiveSnapshot(t: number): RouteLiveSnapshot {
  let attnA: EngineUnitStatus = { active: false, sub: '待调度', tone: 'neutral' };
  let dispA: EngineUnitStatus = { active: false, sub: '空闲', tone: 'neutral' };
  let mlpA: EngineUnitStatus = { active: false, sub: '待运行', tone: 'neutral' };
  let combA: EngineUnitStatus = { active: false, sub: '待回传', tone: 'neutral' };
  let routeATag: string;
  let routeAEff: number;

  if (t < 10) {
    attnA = { active: true, sub: '切片+barrier', tone: 'active' };
    routeATag = '按中点切 $uB_0/uB_1$';
    routeAEff = 0.5;
  } else if (t < 28) {
    attnA = { active: true, sub: 'uB0 Attn', tone: 'active' };
    routeATag = '线程 0 先行 Attn';
    routeAEff = 0.68;
  } else if (t < 46) {
    attnA = { active: true, sub: 'uB1 Attn', tone: 'active' };
    dispA = { active: true, sub: 'uB0 Dispatch', tone: 'highlight' };
    routeATag = '$uB_1.\\text{Attn} \\parallel uB_0.\\text{Dispatch}$';
    routeAEff = 0.88;
  } else if (t < 66) {
    dispA = { active: true, sub: 'uB1 Dispatch', tone: 'highlight' };
    mlpA = { active: true, sub: 'uB0 MoE', tone: 'done' };
    routeATag = '$uB_0.\\text{MoE} \\parallel uB_1.\\text{Dispatch}$';
    routeAEff = 0.9;
  } else if (t < 84) {
    mlpA = { active: true, sub: 'uB1 MoE', tone: 'done' };
    combA = { active: true, sub: 'uB0 Combine', tone: 'highlight' };
    routeATag = '$uB_1.\\text{MoE} \\parallel uB_0.\\text{Combine}$';
    routeAEff = 0.88;
  } else {
    attnA = { active: true, sub: '下层 Attn', tone: 'active' };
    combA = { active: true, sub: 'uB1 Combine', tone: 'highlight' };
    routeATag = '下层 Attn $\\parallel$ Combine';
    routeAEff = 0.84;
  }

  let prefB: EngineUnitStatus;
  let routeBTag: string;
  let routeBEff: number;

  if (t < 14) {
    prefB = { active: true, sub: 'prime 事件', tone: 'active' };
    routeBTag = 'NgramHash + 桶预热';
    routeBEff = 0.56;
  } else if (t < 36) {
    prefB = { active: true, sub: 'L1 查表', tone: 'highlight' };
    routeBTag = 'Layer 0 $\\parallel$ L1 H2D';
    routeBEff = 0.84;
  } else if (t < 50) {
    prefB = { active: true, sub: 'E1 wait+注入', tone: 'done' };
    routeBTag = 'L1 注入 + L14 排队';
    routeBEff = 0.78;
  } else if (t < 76) {
    prefB = { active: true, sub: 'L14 查表', tone: 'highlight' };
    routeBTag = 'L1..13 $\\parallel$ L14 H2D';
    routeBEff = 0.86;
  } else {
    prefB = { active: true, sub: 'E14+retire', tone: 'done' };
    routeBTag = 'L14 注入 + CED 尾段';
    routeBEff = 0.82;
  }

  return {
    attn: attnA,
    dispatch: dispA,
    mlp: mlpA,
    combine: combA,
    prefetch: prefB,
    routeATag,
    routeBTag,
    routeAEff,
    routeBEff,
  };
}

export function DboMicrobatchInteractive({
  title = '图 6：路线 A（GPU DBO 双微批让渡）与路线 B（单批异步 Prefetch）调度对比推演',
}: DboMicrobatchInteractiveProps) {
  assertMaxHues(['active', 'highlight', 'done']);

  const figRef = useRef<HTMLElement>(null);
  const tl = useTimeline({ duration: 100, initialT: 54, autoPlay: true, observeRef: figRef });
  const [focus, setFocus] = useState<FocusRoute>('both');

  const snap = useMemo(() => getRouteLiveSnapshot(tl.t), [tl.t]);

  const scrubberTracks: ScrubberTrack[] = useMemo(
    () => [
      {
        id: 'a-comp',
        label: 'A · compute_stream',
        sublabel: 'total_sms - 20',
        blocks: [
          { start: 0, dur: 10, label: '切片', tone: 'active' },
          { start: 10, dur: 18, label: 'uB0 Attn', tone: 'active' },
          { start: 28, dur: 18, label: 'uB1 Attn', tone: 'active' },
          { start: 46, dur: 20, label: 'uB0 MoE', tone: 'done' },
          { start: 66, dur: 18, label: 'uB1 MoE', tone: 'done' },
          { start: 84, dur: 16, label: 'merge', tone: 'active' },
        ],
      },
      {
        id: 'a-comm',
        label: 'A · comm_stream',
        sublabel: '20 SM 通信',
        blocks: [
          { start: 0, dur: 28, label: '等待 dbo_yield', tone: 'neutral', dashed: true },
          { start: 28, dur: 18, label: 'uB0 Dispatch', tone: 'highlight' },
          { start: 46, dur: 20, label: 'uB1 Dispatch', tone: 'highlight' },
          { start: 66, dur: 18, label: 'uB0 Combine', tone: 'highlight' },
          { start: 84, dur: 16, label: 'uB1 Combine', tone: 'highlight' },
        ],
      },
      {
        id: 'b-main',
        label: 'B · Main 主计算流',
        sublabel: '单批 (禁 DBO)',
        blocks: [
          { start: 0, dur: 14, label: 'Hash', tone: 'done' },
          { start: 14, dur: 22, label: 'Layer 0', tone: 'done' },
          { start: 36, dur: 14, label: 'wait+L1', tone: 'active' },
          { start: 50, dur: 26, label: 'L1–L13 窗口', tone: 'done' },
          { start: 76, dur: 24, label: 'L14+CED', tone: 'active' },
        ],
      },
      {
        id: 'b-pf',
        label: 'B · Prefetch 异步流',
        sublabel: 'ExternalEvent 桶',
        blocks: [
          { start: 0, dur: 14, label: 'prime', tone: 'active' },
          { start: 14, dur: 18, label: 'L1 Host 查表', tone: 'highlight' },
          { start: 32, dur: 4, label: 'E1', tone: 'done' },
          { start: 50, dur: 22, label: 'L14 Host 查表', tone: 'highlight' },
          { start: 72, dur: 28, label: 'E14 + retire', tone: 'done' },
        ],
      },
    ],
    [],
  );

  const caption = `时刻 $t=${tl.t.toFixed(0)}\\%$：路线 A 正处于 ${snap.routeATag}（掩盖率 ${(snap.routeAEff * 100).toFixed(0)}%，双线程通过 dbo_yield 在 compute 与 comm 流间让渡，禁开 mhc_stream）；路线 B 正处于 ${snap.routeBTag}（掩盖率 ${(snap.routeBEff * 100).toFixed(0)}%，单批主计算流与异步 Prefetch 流按 ExternalEvent 桶交叠）。`;

  return (
    <InteractiveFigure
      figureRef={figRef}
      title={title}
      label={title ?? '路线 A（GPU DBO 双微批让渡）与路线 B（单批异步 Prefetch）调度对比推演'}
      caption={caption}
      onReset={() => {
        setFocus('both');
        tl.replay();
      }}
      playback={{
        playing: tl.playing,
        onToggle: tl.toggle,
        label: tl.playing ? '暂停时间轴' : '播放时间轴',
      }}
      headerExtra={
        <Segmented
          ariaLabel="聚焦路线视角"
          value={focus}
          onChange={(next) => {
            setFocus(next);
            tl.replay();
          }}
          options={[
            { id: 'both', label: '双路线对照' },
            { id: 'A', label: '聚焦路线 A' },
            { id: 'B', label: '聚焦路线 B' },
          ]}
        />
      }
    >
      <DboEngineSvg
        snap={snap}
        focus={focus}
        scrubberTracks={scrubberTracks}
        t={tl.t}
        onSeek={tl.seek}
        onSelectTrack={(id) => {
          setFocus(id.startsWith('a-') ? 'A' : 'B');
          tl.replay();
        }}
      />
    </InteractiveFigure>
  );
}

function EngineBox({
  x,
  y,
  w,
  h,
  name,
  status,
  dimmed = false,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  status: EngineUnitStatus;
  dimmed?: boolean;
}) {
  return (
    <g opacity={status.active ? 1 : 0.44} className="wisp-svg-fade">
      {status.active && !dimmed && (
        <rect
          x={x - 2.5}
          y={y - 2.5}
          width={w + 5}
          height={h + 5}
          rx={5}
          fill="none"
          stroke={toneStrokeVar(status.tone)}
          strokeWidth={1.7}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={4}
        fill={toneFillVar(status.tone)}
        stroke={status.active ? toneStrokeVar(status.tone) : 'var(--wisp-border)'}
        strokeWidth={status.active ? 1.8 : 1}
        strokeDasharray={status.active ? undefined : '3 2'}
      />
      <text
        x={x + w / 2}
        y={y + 18}
        textAnchor="middle"
        className="wisp-svg-title"
        fill={status.active ? toneStrokeVar(status.tone) : 'var(--wisp-fg)'}
      >
        {name}
      </text>
      <text
        x={x + w / 2}
        y={y + 34}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill="var(--wisp-fg)"
      >
        {status.sub}
      </text>
    </g>
  );
}

function DboEngineSvg({
  snap,
  focus,
  scrubberTracks,
  t,
  onSeek,
  onSelectTrack,
}: {
  snap: RouteLiveSnapshot;
  focus: FocusRoute;
  scrubberTracks: readonly ScrubberTrack[];
  t: number;
  onSeek: (nextT: number) => void;
  onSelectTrack: (id: string) => void;
}) {
  const dimA = focus === 'B';
  const dimB = focus === 'A';
  const mainBActive = t >= 14 && t < 96;
  const mainBTone: AnyTone = t >= 36 && t < 50 ? 'active' : 'done';
  const mainBSub =
    t < 14
      ? 'Embed+Hash'
      : t < 36
        ? 'Layer 0 全层'
        : t < 50
          ? 'L1 wait+注入'
          : t < 76
            ? 'L1–L13'
            : 'L14+CED';

  return (
    <SvgStage
      width={700}
      height={340}
      ariaLabel="路线 A 与路线 B 极简双路引擎状态及四轨共享时间轴对比画布"
    >
      <SvgLegend
        x={16}
        y={10}
        itemGap={128}
        items={[
          { label: 'Attn / 注入事件', tone: 'active' },
          { label: 'Dispatch / H2D', tone: 'highlight' },
          { label: 'MoE / 主计算', tone: 'done' },
        ]}
      />
      <text x={684} y={19} textAnchor="end" className="wisp-svg-mono" fill="var(--wisp-muted)">
        FULL 图契约 · 禁 PIECEWISE
      </text>

      {/* Route A (GPU DBO) minimalist engine indicators */}
      <g opacity={dimA ? 0.34 : 1} className="wisp-svg-fade">
        <text x={16} y={44} className="wisp-svg-title">
          路线 A · GPU DBO
        </text>
        <SvgTex
          x={404}
          y={41}
          width={210}
          anchor="end"
          size={11.5}
          tone="active"
          text={`${snap.routeATag} ($\\eta=${(snap.routeAEff * 100).toFixed(0)}\\%$)`}
        />

        <EngineBox x={16} y={54} w={88} h={44} name="Attention" status={snap.attn} dimmed={dimA} />
        <EngineBox
          x={116}
          y={54}
          w={88}
          h={44}
          name="Dispatch"
          status={snap.dispatch}
          dimmed={dimA}
        />
        <EngineBox x={216} y={54} w={88} h={44} name="MLP / MoE" status={snap.mlp} dimmed={dimA} />
        <EngineBox
          x={316}
          y={54}
          w={88}
          h={44}
          name="Combine"
          status={snap.combine}
          dimmed={dimA}
        />

        <FlowPath
          d="M 104 76 L 116 76"
          tone="active"
          active={snap.attn.active || snap.dispatch.active}
          flow={snap.attn.active && snap.dispatch.active}
          strokeWidth={1.5}
        />
        <FlowPath
          d="M 204 76 L 216 76"
          tone="highlight"
          active={snap.dispatch.active || snap.mlp.active}
          flow={snap.dispatch.active && snap.mlp.active}
          strokeWidth={1.5}
        />
        <FlowPath
          d="M 304 76 L 316 76"
          tone="done"
          active={snap.mlp.active || snap.combine.active}
          flow={snap.mlp.active && snap.combine.active}
          strokeWidth={1.5}
        />
      </g>

      {/* Divider */}
      <line x1={420} y1={34} x2={420} y2={106} stroke="var(--wisp-border)" strokeWidth={1} />

      {/* Route B (Single Batch + Async Prefetch) minimalist engine indicators */}
      <g opacity={dimB ? 0.34 : 1} className="wisp-svg-fade">
        <text x={436} y={44} className="wisp-svg-title">
          路线 B · 单批异步
        </text>
        <SvgTex
          x={684}
          y={41}
          width={145}
          anchor="end"
          size={11.5}
          tone="done"
          text={`${snap.routeBTag} ($\\eta=${(snap.routeBEff * 100).toFixed(0)}\\%$)`}
        />

        <EngineBox
          x={436}
          y={54}
          w={116}
          h={44}
          name="Attn + MLP"
          status={{ active: mainBActive, sub: mainBSub, tone: mainBTone }}
          dimmed={dimB}
        />
        <EngineBox
          x={568}
          y={54}
          w={116}
          h={44}
          name="Prefetch"
          status={snap.prefetch}
          dimmed={dimB}
        />

        <FlowPath
          d="M 568 76 L 552 76"
          tone={snap.prefetch.tone}
          active={snap.prefetch.active}
          flow={snap.prefetch.active}
          strokeWidth={1.6}
        />
      </g>

      {/* Shared 4-track SvgScrubber */}
      <SvgScrubber
        x={16}
        y={168}
        width={668}
        duration={100}
        t={t}
        onSeek={onSeek}
        tracks={scrubberTracks}
        activeTrackId={focus === 'A' ? 'a-comp' : focus === 'B' ? 'b-main' : undefined}
        onSelectTrack={onSelectTrack}
        labelWidth={140}
        rowHeight={24}
        rowGap={10}
        ticks={[0, 25, 50, 75, 100]}
        unit="%"
        formatCursor={(val) => `${val.toFixed(0)}%`}
      />
    </SvgStage>
  );
}

export default DboMicrobatchInteractive;
