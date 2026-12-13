import { useCallback, useState } from 'react';
import type { ViewMode } from '../components/ViewToggle';

export function useViewModePreference(storageKey: string, defaultMode: ViewMode = 'table') {
  const [mode, setMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved === 'grid' || saved === 'table' ? saved : defaultMode;
    } catch {
      return defaultMode;
    }
  });

  const set = useCallback(
    (next: ViewMode) => {
      setMode(next);
      try {
        localStorage.setItem(storageKey, next);
      } catch {
        // storage unavailable — ignore
      }
    },
    [storageKey]
  );

  return [mode, set] as const;
}
