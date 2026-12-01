import { useEffect } from 'react';

/**
 * Calls onEscape when Escape is pressed while `active` is true (modal dialogs).
 * Yields to inner layers that already handled the key (event.defaultPrevented or stopped).
 */
export function useEscapeKey(onEscape, active = true) {
  useEffect(() => {
    if (!active) return undefined;
    const handler = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      onEscape();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onEscape, active]);
}
