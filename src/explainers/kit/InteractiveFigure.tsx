import {
  ExplainerIcon,
  RichText,
  labelsFor,
  loadKatex,
  plainInlineMath,
  splitFigureLabel,
} from 'astro-wisp/explainers';
import { MotionConfig } from 'motion/react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import './kit.css';

export interface InteractiveFigureProps {
  title?: string;
  label?: string;
  /** 宽画布（桌面无侧栏时展开，有侧栏时保持与正文对齐） */
  wide?: boolean;
  /** 标题栏右侧方案切换槽（可选） */
  headerExtra?: ReactNode;
  /** 紧贴舞台下方的直接操控区（按钮组、播放条、滑块等） */
  controls?: ReactNode;
  /** 精炼的动态解释（1-2 句为佳），支持 $...$ 公式 */
  caption: string;
  /** 点击重播/重置按钮回调 */
  onReset?: () => void;
  /** 外部容器 ref 透传（供 useTimeline 离屏自动暂停） */
  figureRef?: React.RefObject<HTMLElement | null>;
  lang?: string;
  children: ReactNode | ((ctx: { expanded: boolean }) => ReactNode);
}

function FigureTitleText({ title }: { title: string }) {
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
 * 画布优先交互图解容器：
 * - 极简标题栏 + 纯净纸底舞台 + 贴近舞台底部的直接操控区 + 1-2 句精炼动态图注
 * - 去掉冗余灰框与底部统计复读区，原生 <dialog> 支持全屏展开（F / Esc）
 */
export function InteractiveFigure({
  title,
  label,
  wide = false,
  headerExtra,
  controls,
  caption,
  onReset,
  figureRef: externalRef,
  lang,
  children,
}: InteractiveFigureProps) {
  const t = labelsFor(lang);
  const accessibleLabel = label ?? (title ? plainInlineMath(title) : 'Interactive figure');
  const innerRef = useRef<HTMLElement>(null);
  const figureRef = externalRef ?? innerRef;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const expandBtnRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const wasExpandedRef = useRef(false);
  const pressedOutsideRef = useRef(false);

  const [expanded, setExpanded] = useState(false);
  const [placeholderHeight, setPlaceholderHeight] = useState(0);

  useEffect(() => {
    void loadKatex();
  }, []);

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

  const openExpand = () => {
    const h = figureRef.current?.getBoundingClientRect().height ?? 0;
    if (h > 0) setPlaceholderHeight(h);
    setExpanded(true);
  };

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

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      if (expanded) closeExpand();
      else openExpand();
    } else if ((e.key === 'r' || e.key === 'R') && onReset) {
      e.preventDefault();
      onReset();
    }
  };

  const renderInner = (isExpanded: boolean) => {
    const HeaderTag = !isExpanded ? 'figcaption' : 'div';
    const body = typeof children === 'function' ? children({ expanded: isExpanded }) : children;

    return (
      <div className="wisp-explainer__inner" data-expanded={isExpanded ? '' : undefined}>
        {(title || headerExtra || onReset) && (
          <HeaderTag className="wisp-explainer__header wisp-canvas-fig__header">
            <div className="wisp-explainer__title">
              {title && <FigureTitleText title={title} />}
            </div>
            <div className="wisp-explainer__toolbar wisp-canvas-fig__toolbar">
              {headerExtra && <div className="wisp-canvas-fig__extra">{headerExtra}</div>}
              {onReset && (
                <button
                  type="button"
                  className="wisp-explainer__btn"
                  aria-label="重置状态"
                  title="重置 (R)"
                  onClick={onReset}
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
        )}

        <MotionConfig reducedMotion="user">
          <div className="wisp-canvas-stage" data-wisp-vscroll={isExpanded ? '' : undefined}>
            {body}
          </div>
        </MotionConfig>

        {controls && <div className="wisp-canvas-controls">{controls}</div>}

        <div className="wisp-canvas-caption">
          <RichText text={caption} />
        </div>
      </div>
    );
  };

  return (
    <figure
      ref={figureRef as React.RefObject<HTMLElement>}
      className={
        wide ? 'wisp-wide wisp-explainer wisp-canvas-fig' : 'wisp-explainer wisp-canvas-fig'
      }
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
