import { useSyncExternalStore } from 'react';
import { HUE_TONES, SEMANTIC_TONES, type HueTone, type Tone } from 'astro-wisp/explainers/core';

export type AnyTone = Tone | 'neutral';

export const MAX_HUES = 3;
export const SPRING = { type: 'spring' as const, visualDuration: 0.34, bounce: 0.06 };

const SEM_SET = new Set<string>(SEMANTIC_TONES);
const NEUTRAL_TONES = new Set<string>(['slate', 'mask', 'visited', 'neutral']);

const SEMANTIC_TO_HUE: Record<string, HueTone> = {
  q: 'blue',
  active: 'blue',
  k: 'amber',
  highlight: 'amber',
  v: 'green',
  done: 'green',
  weight: 'violet',
  activation: 'teal',
  grad: 'rose',
  error: 'rose',
  bias: 'orange',
  mask: 'slate',
  visited: 'slate',
  blue: 'blue',
  amber: 'amber',
  green: 'green',
  rose: 'rose',
  violet: 'violet',
  teal: 'teal',
  orange: 'orange',
  slate: 'slate',
};

function toneVarPrefix(tone: AnyTone): string {
  if (tone === 'neutral') return '';
  return SEM_SET.has(tone) ? `--wisp-sem-${tone}` : `--wisp-hue-${tone}`;
}

export function toneStrokeVar(tone: AnyTone): string {
  if (tone === 'neutral') return 'var(--wisp-muted)';
  return `var(${toneVarPrefix(tone)})`;
}

export function toneFillVar(tone: AnyTone): string {
  if (tone === 'neutral') return 'var(--wisp-surface)';
  return `var(${toneVarPrefix(tone)}-fill)`;
}

function nonSlateHues(tones: readonly (AnyTone | undefined)[]): HueTone[] {
  const seen = new Set<HueTone>();
  for (const t of tones) {
    if (!t || NEUTRAL_TONES.has(t)) continue;
    const h = SEMANTIC_TO_HUE[t];
    if (h && h !== 'slate' && (HUE_TONES as readonly string[]).includes(h)) {
      seen.add(h);
    }
  }
  return [...seen];
}

export function assertMaxHues(tones: readonly (AnyTone | undefined)[], limit = MAX_HUES): void {
  const hues = nonSlateHues(tones);
  if (hues.length > limit) {
    throw new Error(
      `[explainer-kit] Too many non-slate hues (${hues.length} > ${limit}): ${hues.join(', ')}`,
    );
  }
}

const emptySub = () => () => {};
const clientSnap = () => true;
const serverSnap = () => false;

/** React 19 SSR-safe hydration hook without useEffect setState. */
export function useIsClient(): boolean {
  return useSyncExternalStore(emptySub, clientSnap, serverSnap);
}
