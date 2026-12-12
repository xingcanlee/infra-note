import { useEffect, useState } from 'react';
import { usePhaseSequence } from 'astro-wisp/interactive';

const query = '(prefers-reduced-motion: reduce)';

/** 单页推演的播放按钮同时控制本页节拍，手动选步不应隐式恢复播放。 */
export function usePlaybackSequence(options: Parameters<typeof usePhaseSequence>[0]) {
  const [playing, setPlaying] = useState(false);
  const seq = usePhaseSequence({ ...options, paused: options.paused || !playing });

  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => setPlaying(!media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  return {
    ...seq,
    playing,
    setPlaying(next: boolean) {
      if (next && window.matchMedia(query).matches && !seq.tourPlaying) seq.toggleTour();
      if (!next) seq.stopTour();
      setPlaying(next);
    },
  };
}
