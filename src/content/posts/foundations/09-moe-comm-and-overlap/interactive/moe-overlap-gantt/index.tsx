import { useMemo, useRef, useState } from 'react';
import {
  FlowPath,
  InteractiveFigure,
  Slider,
  SvgLegend,
  SvgScrubber,
  SvgStage,
  SvgTex,
  VisualBar,
  assertMaxHues,
  toneFillVar,
  toneStrokeVar,
  useSvgDefs,
  useTimeline,
  type ScrubberTrack,
} from '@/interactive/kit';
import {
  buildDynamicMoeSchedules,
  buildMoeOverlapGanttSteps,
  type DynamicMoeSchedule,
  type EngineWindow,
  type MoeSchemeId,
} from './steps';

export { buildMoeOverlapGanttSteps };

export interface MoeOverlapGanttInteractiveProps {
  title?: string;
}

function findWindowAt(windows: readonly EngineWindow[], t: number): EngineWindow | null {
  return windows.find((w) => t >= w.start && t < w.start + w.dur) ?? null;
}

export function MoeOverlapGanttInteractive({ title }: MoeOverlapGanttInteractiveProps) {
  assertMaxHues(['active', 'done', 'error']);
  const figRef = useRef<HTMLElement>(null);
  const [schemeId, setSchemeId] = useState<MoeSchemeId>('dbo');
  const [commRatio, setCommRatio] = useState<number>(0.6);

  const timeline = useTimeline({
    duration: 15,
    initialT: 4.5,
    loop: true,
    autoPlay: true,
    observeRef: figRef,
  });

  const schedules = useMemo(() => buildDynamicMoeSchedules(commRatio), [commRatio]);
  const activeSch = schedules.find((s) => s.id === schemeId) ?? schedules[2];
  const tComm = Number((commRatio * 6.0).toFixed(2));
  const isCommBound = commRatio > 1.0;

  const caption = useMemo(() => {
    const boundMsg = isCommBound
      ? `当前通信/计算比 ${commRatio.toFixed(2)}×（$T_{\\text{comm}}=${tComm.toFixed(1)}\\,\\text{ms} > T_{\\text{comp}}=6.0\\,\\text{ms}$）已跨越物理下界拐点，即便启用 DBO 或 MC2 也会被迫暴露 ${activeSch.exposedBubble.toFixed(1)}\\,\\text{ms} 等待气泡。`
      : `当前通信/计算比 ${commRatio.toFixed(2)}×（$T_{\\text{comm}}=${tComm.toFixed(1)}\\,\\text{ms} \\le T_{\\text{comp}}=6.0\\,\\text{ms}$），${activeSch.label}单层耗时 ${activeSch.stepTime.toFixed(1)}\\,\\text{ms}，暴露气泡 ${activeSch.exposedBubble.toFixed(1)}\\,\\text{ms}。`;
    return `${boundMsg}点击左侧圆点切换方案时将自动从头重放，方便直接对照四条轨道的并发差。`;
  }, [activeSch, commRatio, isCommBound, tComm]);

  return (
    <InteractiveFigure
      title={title}
      label={title ?? 'MoE Compute 与 Interconnect 双引擎状态机及四方案共享时间轴'}
      figureRef={figRef}
      onReset={() => {
        setSchemeId('dbo');
        setCommRatio(0.6);
        timeline.replay();
      }}
      playback={{
        playing: timeline.playing,
        onToggle: timeline.toggle,
        label: timeline.playing ? '暂停时间轴' : '播放时间轴',
      }}
      controls={
        <div className="wisp-tl-bar">
          <Slider
            label="通信/计算比"
            min={0.4}
            max={1.4}
            step={0.05}
            value={commRatio}
            valueText={`${commRatio.toFixed(2)}×`}
            onChange={setCommRatio}
          />
        </div>
      }
      caption={caption}
    >
      <MoeOverlapSvg
        schedules={schedules}
        activeSch={activeSch}
        schemeId={schemeId}
        commRatio={commRatio}
        t={timeline.t}
        onSelectScheme={(id) => {
          setSchemeId(id as MoeSchemeId);
          timeline.replay();
        }}
        onSeek={timeline.seek}
      />
    </InteractiveFigure>
  );
}

function MoeOverlapSvg({
  schedules,
  activeSch,
  schemeId,
  commRatio,
  t,
  onSelectScheme,
  onSeek,
}: {
  schedules: DynamicMoeSchedule[];
  activeSch: DynamicMoeSchedule;
  schemeId: MoeSchemeId;
  commRatio: number;
  t: number;
  onSelectScheme: (id: string) => void;
  onSeek: (nextT: number) => void;
}) {
  const { hatch } = useSvgDefs();
  const compWin = findWindowAt(activeSch.computeWindows, t);
  const commWin = findWindowAt(activeSch.commWindows, t);
  const isFinished = t >= activeSch.stepTime;

  const compBusy = compWin?.kind === 'compute';
  const compBubble = compWin?.kind === 'bubble';
  const commBusy = commWin?.kind === 'comm';
  const bothOverlap = Boolean(compBusy && commBusy);
  const isDispActive = Boolean(commBusy && !isFinished && commWin?.label.includes('Disp'));
  const isCombActive = Boolean(commBusy && !isFinished && commWin?.label.includes('Comb'));
  const isCommBound = commRatio > 1.0;

  const tracks: ScrubberTrack[] = useMemo(
    () =>
      schedules.map((sch) => ({
        id: sch.id,
        label: sch.label,
        sublabel: sch.sublabel,
        blocks: sch.scrubberBlocks,
      })),
    [schedules],
  );

  return (
    <SvgStage
      width={700}
      height={330}
      ariaLabel="MoE Compute 与 Interconnect 双引擎实时状态机与四方案共享拖拽时间轴"
    >
      {/* Top Header */}
      <text x={16} y={20} className="wisp-svg-title">
        {`双引擎实时状态（${activeSch.label}）`}
      </text>
      <SvgTex
        x={684}
        y={16}
        width={260}
        height={22}
        anchor="end"
        tex={`T_{\\text{comm}} / T_{\\text{comp}} = ${commRatio.toFixed(2)}\\times`}
        tone={isCommBound ? 'error' : 'done'}
        size={12}
      />

      {/* Minimalist Left Engine: Compute */}
      {compBusy && !isFinished && (
        <rect
          x={13.5}
          y={31.5}
          width={267}
          height={63}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('active')}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={16}
        y={34}
        width={262}
        height={58}
        rx={4}
        fill={compBubble ? hatch('error') : compBusy ? toneFillVar('active') : 'var(--wisp-bg)'}
        stroke={toneStrokeVar(compBubble ? 'error' : compBusy ? 'active' : 'neutral')}
        strokeWidth={compBusy || compBubble ? 1.6 : 1}
      />
      <text
        x={28}
        y={54}
        className="wisp-svg-title"
        fill={toneStrokeVar(compBubble ? 'error' : compBusy ? 'active' : 'neutral')}
      >
        Compute
      </text>
      <SvgTex
        x={266}
        y={50}
        width={120}
        height={20}
        anchor="end"
        tex="T_{\text{comp}} = 6.0\,\text{ms}"
        muted
        size={11.5}
      />
      <text x={28} y={77} className="wisp-svg-mono" fill="var(--wisp-fg)">
        {isFinished
          ? '本层执行完成'
          : compBubble
            ? `阻塞：${compWin?.label}`
            : compBusy
              ? `计算：${compWin?.label}`
              : '空闲'}
      </text>

      {/* Center Overlap Bridge */}
      <FlowPath
        d="M 278 52 L 420 52"
        tone={bothOverlap || isDispActive ? 'done' : compBubble ? 'error' : 'neutral'}
        active={bothOverlap || isDispActive}
        flow={bothOverlap || isDispActive}
        dashed={!bothOverlap && !isDispActive}
        strokeWidth={bothOverlap || isDispActive ? 2.2 : 1.3}
      />
      <FlowPath
        d="M 420 74 L 278 74"
        tone={bothOverlap || isCombActive ? 'done' : 'neutral'}
        active={bothOverlap || isCombActive}
        flow={bothOverlap || isCombActive}
        dashed={!bothOverlap && !isCombActive}
        strokeWidth={bothOverlap || isCombActive ? 2.2 : 1.3}
      />
      <text
        x={350}
        y={67}
        textAnchor="middle"
        className="wisp-svg-mono"
        fill={toneStrokeVar(bothOverlap ? 'done' : compBubble ? 'error' : 'neutral')}
      >
        {bothOverlap ? '通算并发' : compBubble ? '算力空等' : isFinished ? '层尾' : '单引擎'}
      </text>

      {/* Minimalist Right Engine: Interconnect */}
      {commBusy && !isFinished && (
        <rect
          x={419.5}
          y={31.5}
          width={267}
          height={63}
          rx={5}
          fill="none"
          stroke={toneStrokeVar('done')}
          strokeWidth={1.8}
          className="wisp-svg-pulse"
          pointerEvents="none"
        />
      )}
      <rect
        x={422}
        y={34}
        width={262}
        height={58}
        rx={4}
        fill={commBusy ? toneFillVar('done') : 'var(--wisp-bg)'}
        stroke={toneStrokeVar(commBusy ? 'done' : 'neutral')}
        strokeWidth={commBusy ? 1.6 : 1}
      />
      <text
        x={434}
        y={54}
        className="wisp-svg-title"
        fill={toneStrokeVar(commBusy ? 'done' : 'neutral')}
      >
        Interconnect
      </text>
      <SvgTex
        x={672}
        y={50}
        width={120}
        height={20}
        anchor="end"
        tex={`T_{\\text{comm}} = ${(commRatio * 6.0).toFixed(1)}\\,\\text{ms}`}
        muted
        size={11.5}
      />
      <text x={434} y={77} className="wisp-svg-mono" fill="var(--wisp-fg)">
        {isFinished ? '通信收束' : commBusy ? `传输：${commWin?.label}` : '链路空闲'}
      </text>

      {/* Legend + Compact VisualBar */}
      <SvgLegend
        x={16}
        y={114}
        itemGap={114}
        items={[
          { label: '算力执行', tone: 'active' },
          { label: '互连并发', tone: 'done' },
          { label: '暴露通信气泡', tone: 'error', hatched: true },
        ]}
      />
      <VisualBar
        x={408}
        y={112}
        labelWidth={72}
        maxWidth={140}
        ratio={activeSch.exposedBubble / 8.5}
        label="暴露气泡"
        valueText={`${activeSch.exposedBubble.toFixed(1)} ms`}
        tone={activeSch.exposedBubble > 0.1 ? 'error' : 'done'}
        hatched={activeSch.exposedBubble > 0.1}
      />

      {/* Shared 4-track SvgScrubber */}
      <SvgScrubber
        x={16}
        y={166}
        width={668}
        duration={15}
        t={t}
        onSeek={onSeek}
        tracks={tracks}
        activeTrackId={schemeId}
        onSelectTrack={onSelectScheme}
        labelWidth={132}
        rowHeight={26}
        rowGap={10}
        ticks={[0, 3, 6, 9, 12, 15]}
        unit="ms"
        formatCursor={(val) => `${val.toFixed(1)}ms`}
      />
    </SvgStage>
  );
}

export default MoeOverlapGanttInteractive;
