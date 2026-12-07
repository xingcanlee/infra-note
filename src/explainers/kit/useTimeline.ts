import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsClient } from './tokens';

export interface UseTimelineOptions {
  /** 总时长（任意无量纲单位或秒/毫秒，默认 100） */
  duration?: number;
  /** SSR 与首帧默认停驻位置，应选择有信息量的典型状态 */
  initialT?: number;
  /** 默认倍速 */
  defaultSpeed?: number;
  /** 是否循环播放 */
  loop?: boolean;
  /** 外部容器 ref：离开视口时自动暂停 */
  observeRef?: React.RefObject<HTMLElement | null>;
}

export interface TimelineController {
  t: number;
  duration: number;
  playing: boolean;
  speed: number;
  reducedMotion: boolean;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  replay: () => void;
  seek: (nextT: number) => void;
  setSpeed: (nextSpeed: number) => void;
}

/**
 * 连续时间轴时钟：
 * - SSR 阶段固定输出 initialT，保证首屏即呈现清晰典型帧
 * - 客户端由 requestAnimationFrame 驱动，自动遵循 prefers-reduced-motion 与离屏暂停
 */
export function useTimeline({
  duration = 100,
  initialT = 40,
  defaultSpeed = 1,
  loop = true,
  observeRef,
}: UseTimelineOptions = {}): TimelineController {
  const safeDur = duration > 0 ? duration : 1;
  const clampT = useCallback((val: number) => Math.max(0, Math.min(safeDur, val)), [safeDur]);

  const isClient = useIsClient();
  const [t, setT] = useState(() => clampT(initialT));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeedState] = useState(defaultSpeed);
  const [reducedMotion, setReducedMotion] = useState(false);

  const tRef = useRef(t);
  tRef.current = t;
  const speedRef = useRef(speed);
  speedRef.current = speed;

  useEffect(() => {
    if (!isClient || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [isClient]);

  useEffect(() => {
    if (!playing || !isClient) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      // 基准速度：约 10 秒走完整个 duration（按 speed 缩放）
      const delta = dtSec * (safeDur / 10) * speedRef.current;
      let next = tRef.current + delta;
      if (next >= safeDur) {
        if (loop) {
          next = next % safeDur;
        } else {
          next = safeDur;
          setT(next);
          setPlaying(false);
          return;
        }
      }
      setT(next);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, isClient, safeDur, loop]);

  useEffect(() => {
    if (!playing || !isClient) return;
    const onVis = () => {
      if (document.hidden) setPlaying(false);
    };
    document.addEventListener('visibilitychange', onVis);

    let io: IntersectionObserver | undefined;
    const el = observeRef?.current;
    if (el && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => !entry.isIntersecting)) setPlaying(false);
        },
        { threshold: 0.05 },
      );
      io.observe(el);
    }

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      io?.disconnect();
    };
  }, [playing, isClient, observeRef]);

  const play = useCallback(() => {
    if (tRef.current >= safeDur) {
      setT(0);
    }
    setPlaying(true);
  }, [safeDur]);

  const pause = useCallback(() => setPlaying(false), []);

  const toggle = useCallback(() => {
    setPlaying((p) => {
      if (!p && tRef.current >= safeDur) {
        setT(0);
      }
      return !p;
    });
  }, [safeDur]);

  const replay = useCallback(() => {
    setT(0);
    setPlaying(true);
  }, []);

  const seek = useCallback(
    (nextT: number) => {
      setPlaying(false);
      setT(clampT(nextT));
    },
    [clampT],
  );

  const setSpeed = useCallback((nextSpeed: number) => {
    setSpeedState(Math.max(0.25, Math.min(4, nextSpeed)));
  }, []);

  return {
    t,
    duration: safeDur,
    playing,
    speed,
    reducedMotion,
    play,
    pause,
    toggle,
    replay,
    seek,
    setSpeed,
  };
}
