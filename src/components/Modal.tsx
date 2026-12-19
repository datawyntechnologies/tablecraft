import React, { useEffect } from 'react';
import { motion, useReducedMotion } from 'motion/react';

const EASE = [0.16, 1, 0.3, 1] as const;

interface ModalProps {
  onClose: () => void;
  /** Extra classes for the dialog panel. */
  panelClassName?: string;
  /** Render as a side drawer instead of a centered dialog. */
  drawer?: 'right' | 'left';
  /** Disable backdrop-click dismissal (e.g. while a request is in flight). */
  disableBackdropClose?: boolean;
  /** Accessible label for the dialog. */
  ariaLabel?: string;
  children: React.ReactNode;
}

/**
 * Shared animated modal shell for Admin/Vendor dashboards.
 *
 * Usage: wrap the conditional render in <AnimatePresence> so both enter and
 * exit animations play — e.g.
 *   <AnimatePresence>{editing && <MyModal onClose={...}>...</MyModal>}</AnimatePresence>
 *
 * Backdrop blur + scale/fade entrance, slide for drawers, ESC to close,
 * respects prefers-reduced-motion.
 */
export function Modal({
  onClose,
  panelClassName = '',
  drawer,
  disableBackdropClose = false,
  ariaLabel,
  children,
}: ModalProps) {
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const panelMotion = drawer
    ? {
        initial: reduceMotion ? (false as const) : { x: drawer === 'right' ? '100%' : '-100%' },
        animate: { x: 0 },
        exit: reduceMotion ? { opacity: 0 } : { x: drawer === 'right' ? '100%' : '-100%', opacity: 0.6 },
        transition: { duration: 0.24, ease: EASE },
      }
    : {
        initial: reduceMotion ? (false as const) : { opacity: 0, scale: 0.96, y: 10 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 },
        transition: { duration: 0.2, ease: EASE },
      };

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className={
        drawer
          ? 'fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex'
          : 'fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4'
      }
      onClick={() => {
        if (!disableBackdropClose) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        {...panelMotion}
        onClick={(e) => e.stopPropagation()}
        className={
          drawer
            ? `h-full w-full max-w-md bg-white shadow-2xl flex flex-col ${panelClassName}`
            : `w-full bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden ${panelClassName}`
        }
      >
        {children}
      </motion.div>
    </motion.div>
  );
}
