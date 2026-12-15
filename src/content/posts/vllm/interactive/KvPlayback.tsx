import { useRef, useState, type ReactNode } from 'react';
import { usePlaybackSequence } from '@/interactive/kit';
import './kv-compact.css';

const prefersStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Index the whole demonstration, including scenes with just one operation.
// The Wisp clock handles offscreen tabs, reduced motion and manual playback.
export function useKvPlayback(
  count: number,
  initial: number,
  beatMs: number,
  clearSelection?: () => void,
  resetLabel?: string,
) {
  const figureRef = useRef<HTMLElement>(null);
  const [hasStarted, setHasStarted] = useState(false);
  const [rest, setRest] = useState(initial);
  const [segment, setSegment] = useState<{ from: number; end?: number } | null>(null);
  const last = count - 1;
  // A reset may also replace the sequence in this render. Follow its new length.
  const from = Math.min(segment?.from ?? 0, last);
  const end = Math.min(segment?.end ?? last, last);
  const seq = usePlaybackSequence({
    beats: end - from + 1,
    beatMs,
    holdMs: 350,
    resetKey: 0,
    observeRef: figureRef,
    onCycleEnd: () => pause(end),
  });
  const frame = Math.min(last, seq.playing ? from + seq.beat : rest);
  const playing = seq.playing && frame < end;

  function pause(at = frame) {
    setRest(at);
    setSegment(null);
    seq.setPlaying(false);
  }
  function seek(to: number) {
    clearSelection?.();
    pause(Math.max(0, Math.min(last, to)));
  }
  function start(startFrame: number, until?: number) {
    clearSelection?.();
    setHasStarted(true);
    setSegment({ from: startFrame, end: until });
    seq.setPlaying(true);
    seq.restart();
  }
  // Selecting a scene shows its operations once, then holds the result.
  function preview(from: number, to: number) {
    if (from === to || prefersStill()) seek(to);
    else start(from, to);
  }

  return {
    figureRef,
    frame,
    last,
    seek,
    preview,
    pause,
    playing,
    demo: {
      resetLabel: resetLabel ?? (frame === last ? '恢复默认' : '重播'),
      playing,
      onToggle: () => (playing ? pause() : start(frame === last ? 0 : frame)),
      label: playing
        ? '暂停演示'
        : frame === last
          ? '重新播放'
          : frame === 0 && !hasStarted
            ? '播放演示'
            : '继续播放',
    },
    reset: () => (prefersStill() ? seek(initial) : start(0)),
  };
}

export function KvStepper({
  player,
  children,
}: {
  player: ReturnType<typeof useKvPlayback>;
  children: ReactNode;
}) {
  const { frame, last, seek } = player;
  return (
    <div className="kv-stepper">
      <button
        type="button"
        aria-disabled={frame === 0}
        onClick={() => frame > 0 && seek(frame - 1)}
      >
        上一步
      </button>
      <div aria-live={player.playing ? 'off' : 'polite'} aria-atomic="true">
        <span>
          {frame + 1} / {last + 1}
        </span>{' '}
        {children}
      </div>
      <button
        type="button"
        aria-disabled={frame === last}
        onClick={() => frame < last && seek(frame + 1)}
      >
        下一步
      </button>
    </div>
  );
}
