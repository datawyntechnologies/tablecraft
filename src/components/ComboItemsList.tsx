import React from 'react';
import type { OrderComboComponent } from '../shared/types';

/** Renders the immutable combo component snapshot stored on an order line. */
export function ComboItemsList({
  items,
  className = '',
}: {
  items?: OrderComboComponent[];
  className?: string;
}) {
  if (!items || items.length === 0) return null;
  return (
    <ul className={`space-y-0.5 ${className}`}>
      {items.map((c, idx) => (
        <li key={`${c.menuItemId}-${idx}`} className="flex items-center gap-1.5">
          <span className="text-[10px] font-mono text-stone-400 shrink-0">{c.qty}×</span>
          <span className="text-[11px] text-stone-500 dark:text-stone-400 truncate">{c.name}</span>
        </li>
      ))}
    </ul>
  );
}
