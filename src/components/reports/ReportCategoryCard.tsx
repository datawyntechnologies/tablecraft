import { motion, useReducedMotion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';

export function ReportCategoryCard({
  icon: Icon,
  title,
  description,
  meta,
  index = 0,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  meta?: string;
  index?: number;
  onClick: () => void;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.button
      type="button"
      onClick={onClick}
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay: index * 0.04, ease: [0.16, 1, 0.3, 1] }}
      className="group text-left bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 hover:border-slate-300 hover:shadow-[0_8px_24px_-12px_rgba(15,23,42,0.18)] transition-all cursor-pointer"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 group-hover:bg-slate-900 group-hover:text-white transition-colors">
          <Icon className="w-4.5 h-4.5" />
        </span>
        {meta && (
          <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0 pt-1">{meta}</span>
        )}
      </div>
      <h3 className="font-display text-sm font-bold text-slate-950 mt-3">{title}</h3>
      <p className="text-xs text-slate-500 mt-1 leading-relaxed">{description}</p>
    </motion.button>
  );
}
