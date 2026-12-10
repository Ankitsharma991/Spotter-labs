import { useCallback, useEffect, useState } from 'react';
import { useMediaQuery } from './useMediaQuery';

const STORAGE_KEY = 'spotter:sidebar';
// Must match the "stacked" media query in index.css: there the panel sits below the map,
// so it is never collapsed.
export const STACKED_LAYOUT_QUERY = '(max-width: 760px), (max-width: 1024px) and (orientation: portrait)';

function readStored() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'collapsed';
  } catch {
    return true; // storage blocked (private mode etc.): default to open
  }
}

/**
 * Open/collapsed state of the side panel, remembered between visits.
 * `collapsed` is only ever true in the side-by-side layout.
 */
export function useSidebar() {
  const [open, setOpen] = useState(readStored);
  const stacked = useMediaQuery(STACKED_LAYOUT_QUERY);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, open ? 'open' : 'collapsed');
    } catch {
      // ignore: the preference just won't persist
    }
  }, [open]);

  const toggle = useCallback(() => setOpen((current) => !current), []);
  const expand = useCallback(() => setOpen(true), []);

  return { collapsed: !open && !stacked, canCollapse: !stacked, toggle, expand };
}
