import NumberFlow, { type Format } from '@number-flow/react';
import {
  Explainer,
  ExplainerIcon,
  RichText,
  labelsFor,
  loadKatex,
  plainInlineMath,
  splitFigureLabel,
  type ExplainerStageContext,
  type Step,
} from 'astro-wisp/explainers';
import { MotionConfig, motion, useReducedMotion } from 'motion/react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { SPRING, useIsClient } from './tokens';
import './kit.css';

export interface ExplainerReplayState {
  stepIndex: number;
  replayKey: number;
  reducedMotion: boolean;
  expanded: boolean;
}

const DEFAULT_REPLAY_STATE: ExplainerReplayState = {
  stepIndex: 0,
  replayKey: 0,
  reducedMotion: false,
  expanded: false,
};

const ExplainerReplayContext = createContext<ExplainerReplayState>(DEFAULT_REPLAY_STATE);

/** 让子原语自动响应当前步骤、重播信号、reduced-motion 与全屏态。 */
export function useExplainerReplay(): ExplainerReplayState {
  return useContext(ExplainerReplayContext);
}

export interface StepExplainerProps<S> {
  steps: Step<S>[];
  title?: string;
  label?: string;
  wide?: boolean;
  stageMinHeight?: number | string;
  getFormula?: (step: Step<S>, index: number) => string | undefined;
  controls?: ReactNode;
  children: (step: Step<S>, index: number, ctx: ExplainerStageContext) => ReactNode;
}

/**
 * 分步推演容器：直接复用 astro-wisp 原生 <Explainer> 顶栏与下划线阶段标签，
 * 同时通过 ExplainerReplayContext 向全部子原语广播切步与重播信号。
 */
export function StepExplainer<S>({
  steps,
  title,
  label,
  wide = false,
  stageMinHeight,
  getFormula,
  controls,
  children,
}: StepExplainerProps<S>) {
  return (
    <Explainer
      steps={steps}
      title={title}
      label={label}
      wide={wide}
      stageMinHeight={stageMinHeight}
    >
      {(step, index, ctx) => {
        const formula = getFormula?.(step, index);
        return (
          <ExplainerReplayContext.Provider
            value={{
              stepIndex: index,
              replayKey: ctx.replayKey,
              reducedMotion: ctx.reducedMotion,
              expanded: ctx.expanded,
            }}
          >
            <div className="wisp-step-body">
              {(formula || controls) && (
                <div className="wisp-step-meta">
                  {controls && <div className="wisp-step-meta__controls">{controls}</div>}
                  {formula && (
                    <motion.div
                      key={formula}
                      initial={ctx.reducedMotion ? false : { opacity: 0.35, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18 }}
                      className="wisp-formula-line"
                    >
                      <RichText text={formula} />
                    </motion.div>
                  )}
                </div>
              )}
              {children(step, index, ctx)}
            </div>
          </ExplainerReplayContext.Provider>
        );
      }}
    </Explainer>
  );
}

export interface LabExplainerCtx {
  expanded: boolean;
}

export interface LabExplainerProps {
  title?: string;
  label?: string;
  wide?: boolean;
  stageMinHeight?: number | string;
  formula?: string;
  controls?: ReactNode;
  caption: string;
  onReset?: () => void;
  lang?: string;
  children: ReactNode | ((ctx: LabExplainerCtx) => ReactNode);
}

function LabTitleText({ title }: { title: string }) {
  const { label, rest } = splitFigureLabel(title);
  if (!label) {
    return (
      <span className="wisp-explainer__title-text">
        <RichText text={title} />
      </span>
    );
  }
  return (
    <span className="wisp-explainer__title-text" data-numbered="">
      <span className="wisp-fig-no">{label}</span>
      <RichText text={rest} />
    </span>
  );
}

/**
 * 连续参数微实验容器：与 astro-wisp <Explainer> 共享顶栏、全屏 <dialog> 与图注结构，
 * 顶部一条贴齐底线的齐平控件栏，重置时广播 replayKey 触发动画重放。
 */
export function LabExplainer({
  title,
  label,
  wide = false,
  stageMinHeight,
  formula,
  controls,
  caption,
  onReset,
  lang,
  children,
}: LabExplainerProps) {
  const t = labelsFor(lang);
  const accessibleLabel = label ?? (title ? plainInlineMath(title) : 'Interactive diagram');
  const figureRef = useRef<HTMLElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const expandBtnRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const wasExpandedRef = useRef(false);
  const pressedOutsideRef = useRef(false);
  const isClient = useIsClient();
  const rawReducedMotion = useReducedMotion();
  const reducedMotion = isClient && Boolean(rawReducedMotion);

  const [expanded, setExpanded] = useState(false);
  const [replayKey, setReplayKey] = useState(0);
  const [placeholderHeight, setPlaceholderHeight] = useState(0);
  const [liveCaption, setLiveCaption] = useState('');
  const initialCaptionRef = useRef(caption);
  const hasInteractedRef = useRef(false);

  useEffect(() => {
    void loadKatex();
  }, []);

  useEffect(() => {
    if (!hasInteractedRef.current) {
      if (caption === initialCaptionRef.current) return;
      hasInteractedRef.current = true;
    }
    const timer = setTimeout(() => {
      setLiveCaption(plainInlineMath(caption));
    }, 300);
    return () => clearTimeout(timer);
  }, [caption]);

  useEffect(() => {
    if (expanded) {
      wasExpandedRef.current = true;
      const dlg = dialogRef.current;
      if (dlg && typeof dlg.showModal === 'function' && !dlg.open) {
        dlg.showModal();
      }
      closeBtnRef.current?.focus();
      return;
    }
    if (wasExpandedRef.current) {
      wasExpandedRef.current = false;
      expandBtnRef.current?.focus();
    }
  }, [expanded]);

  const handleReset = useCallback(() => {
    setReplayKey((k) => k + 1);
    onReset?.();
  }, [onReset]);

  const openExpand = useCallback(() => {
    const h = figureRef.current?.getBoundingClientRect().height ?? 0;
    if (h > 0) setPlaceholderHeight(h);
    setExpanded(true);
  }, []);

  const closeExpand = useCallback(() => {
    const dlg = dialogRef.current;
    if (dlg && typeof dlg.close === 'function' && dlg.open) {
      dlg.close();
    } else {
      setExpanded(false);
    }
  }, []);

  const handleDialogClose = useCallback(() => setExpanded(false), []);

  const isOutsideDialog = (e: PointerEvent<HTMLDialogElement>, dlg: HTMLDialogElement) => {
    const rect = dlg.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const handleDialogPointerDown = useCallback((e: PointerEvent<HTMLDialogElement>) => {
    if ('closedBy' in HTMLDialogElement.prototype) return;
    const dlg = dialogRef.current;
    if (!dlg || e.target !== dlg) {
      pressedOutsideRef.current = false;
      return;
    }
    pressedOutsideRef.current = isOutsideDialog(e, dlg);
  }, []);

  const handleDialogPointerUp = useCallback(
    (e: PointerEvent<HTMLDialogElement>) => {
      if ('closedBy' in HTMLDialogElement.prototype) return;
      const wasOutside = pressedOutsideRef.current;
      pressedOutsideRef.current = false;
      if (!wasOutside) return;
      const dlg = dialogRef.current;
      if (!dlg || e.target !== dlg) return;
      if (isOutsideDialog(e, dlg)) closeExpand();
    },
    [closeExpand],
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        if (expanded) closeExpand();
        else openExpand();
      }
    },
    [expanded, closeExpand, openExpand],
  );

  const renderInner = (isExpanded: boolean) => {
    const HeaderTag = !isExpanded ? 'figcaption' : 'div';
    const stageStyle =
      !isExpanded && stageMinHeight !== undefined
        ? ({
            '--wisp-explainer-stage-min-h':
              typeof stageMinHeight === 'number' ? `${stageMinHeight}px` : stageMinHeight,
          } as CSSProperties)
        : undefined;
    const body = typeof children === 'function' ? children({ expanded: isExpanded }) : children;

    return (
      <div className="wisp-explainer__inner" data-expanded={isExpanded ? '' : undefined}>
        <HeaderTag className="wisp-explainer__header">
          <div className="wisp-explainer__title">{title && <LabTitleText title={title} />}</div>
          <div className="wisp-explainer__toolbar">
            {onReset && (
              <button
                type="button"
                className="wisp-explainer__btn"
                aria-label="重置参数"
                title="重置参数"
                onClick={handleReset}
              >
                <ExplainerIcon name="replay" />
              </button>
            )}
            {isExpanded ? (
              <button
                ref={closeBtnRef}
                type="button"
                className="wisp-explainer__btn"
                aria-label={t.close}
                aria-keyshortcuts="Escape"
                title={`${t.close} (Esc)`}
                onClick={closeExpand}
              >
                <ExplainerIcon name="close" />
              </button>
            ) : (
              <button
                ref={expandBtnRef}
                type="button"
                className="wisp-explainer__btn"
                aria-label={t.expand}
                aria-keyshortcuts="f"
                title={`${t.expand} (${t.keys.expand})`}
                onClick={openExpand}
              >
                <ExplainerIcon name="expand" />
              </button>
            )}
          </div>
        </HeaderTag>

        <MotionConfig reducedMotion="user">
          {(controls || formula) && (
            <div className="wisp-lab-bar">
              {controls && <div className="wisp-lab-bar__controls">{controls}</div>}
              {formula && (
                <motion.div
                  key={formula}
                  initial={false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.18 }}
                  className="wisp-lab-bar__eq"
                >
                  <RichText text={formula} />
                </motion.div>
              )}
            </div>
          )}

          <ExplainerReplayContext.Provider
            value={{
              stepIndex: 0,
              replayKey,
              reducedMotion,
              expanded: isExpanded,
            }}
          >
            <div
              className="wisp-explainer__stage"
              style={stageStyle}
              data-wisp-vscroll={isExpanded ? '' : undefined}
            >
              <div className="wisp-step-body">{body}</div>
            </div>
          </ExplainerReplayContext.Provider>
        </MotionConfig>

        <div className="wisp-explainer__captions">
          <div className="wisp-explainer__caption">
            <RichText text={caption} />
          </div>
          <div className="wisp-sr-only" role="status" aria-live="polite" aria-atomic="true">
            {liveCaption}
          </div>
        </div>
      </div>
    );
  };

  return (
    <figure
      ref={figureRef}
      className={wide ? 'wisp-wide wisp-explainer wisp-lab' : 'wisp-explainer wisp-lab'}
      role="group"
      aria-label={accessibleLabel}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      {expanded ? (
        <>
          <div
            className="wisp-explainer__placeholder"
            style={placeholderHeight > 0 ? { height: placeholderHeight } : undefined}
            aria-hidden="true"
          />
          <dialog
            ref={dialogRef}
            className="wisp-explainer__dialog"
            aria-label={accessibleLabel}
            {...({ closedby: 'any' } as Record<string, string>)}
            onClose={handleDialogClose}
            onPointerDown={handleDialogPointerDown}
            onPointerUp={handleDialogPointerUp}
            onKeyDown={onKeyDown}
          >
            {renderInner(true)}
          </dialog>
        </>
      ) : (
        renderInner(false)
      )}
    </figure>
  );
}

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
}

export interface SegmentedProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: SegmentedProps<T>) {
  const uid = useId();
  const isClient = useIsClient();
  const rawReducedMotion = useReducedMotion();
  const reducedMotion = isClient && Boolean(rawReducedMotion);
  return (
    <div className="wisp-seg" role="group" aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            className="wisp-seg__btn"
            aria-pressed={active}
            data-active={active ? 'true' : undefined}
            onClick={() => onChange(opt.id)}
          >
            {active &&
              (isClient ? (
                <motion.span
                  layoutId={`${uid}-pill`}
                  className="wisp-seg__bg"
                  transition={reducedMotion ? { duration: 0 } : SPRING}
                  aria-hidden="true"
                />
              ) : (
                <span className="wisp-seg__bg" aria-hidden="true" />
              ))}
            <span className="wisp-seg__lbl">
              <RichText text={opt.label} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

export interface SliderProps {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  valueText?: string;
  onChange: (next: number) => void;
}

export function Slider({ label, min, max, step = 1, value, valueText, onChange }: SliderProps) {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1e-9, max - min)) * 100));
  return (
    <label className="wisp-slider" style={{ '--slider-pct': `${pct}%` } as CSSProperties}>
      <span className="wisp-slider__lbl">
        <RichText text={label} />
      </span>
      <span className="wisp-slider__control">
        <span className="wisp-slider__track" aria-hidden="true">
          <span className="wisp-slider__fill" />
        </span>
        <input
          className="wisp-slider__input"
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-valuetext={plainInlineMath(valueText ?? String(value))}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </span>
      <span className="wisp-slider__val">
        <RichText text={valueText ?? String(value)} />
      </span>
    </label>
  );
}

export interface AnimatedNumberProps {
  value: number;
  format?: Format;
  prefix?: string;
  suffix?: string;
  className?: string;
}

function formatStaticNumber(value: number, format?: Format): string {
  const minFrac = format?.minimumFractionDigits;
  const maxFrac = format?.maximumFractionDigits;
  if (minFrac !== undefined || maxFrac !== undefined) {
    return new Intl.NumberFormat('en-US', format).format(value);
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** SSR-safe animated number rolling via @number-flow/react. */
export function AnimatedNumber({ value, format, prefix, suffix, className }: AnimatedNumberProps) {
  const isClient = useIsClient();
  if (!isClient) {
    return (
      <span className={className ? `wisp-num ${className}` : 'wisp-num'}>
        {prefix}
        {formatStaticNumber(value, format)}
        {suffix}
      </span>
    );
  }
  return (
    <NumberFlow
      value={value}
      format={format}
      prefix={prefix}
      suffix={suffix}
      className={className ? `wisp-num ${className}` : 'wisp-num'}
    />
  );
}
