import { LayoutGrid, Table2 } from 'lucide-react';

export type ViewMode = 'grid' | 'table';

interface ViewToggleProps {
  mode: ViewMode;
  onChange: (next: ViewMode) => void;
}

export function ViewToggle({ mode, onChange }: ViewToggleProps) {
  return (
    <div
      role="group"
      aria-label="Layout view switcher"
      className="inline-flex items-center p-1 rounded-lg bg-slate-200/75 border border-slate-200/80 shrink-0"
    >
      <button
        type="button"
        onClick={() => onChange('grid')}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
          mode === 'grid'
            ? 'bg-white text-slate-950 shadow-xs'
            : 'text-slate-600 hover:text-slate-950'
        }`}
        aria-pressed={mode === 'grid'}
        title="Grid view"
      >
        <LayoutGrid className="w-3.5 h-3.5" />
        <span>Grid</span>
      </button>
      <button
        type="button"
        onClick={() => onChange('table')}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
          mode === 'table'
            ? 'bg-white text-slate-950 shadow-xs'
            : 'text-slate-600 hover:text-slate-950'
        }`}
        aria-pressed={mode === 'table'}
        title="Table view"
      >
        <Table2 className="w-3.5 h-3.5" />
        <span>Table</span>
      </button>
    </div>
  );
}
