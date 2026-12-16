import { useEffect, useRef, RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isElementVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  if (el.closest('[aria-hidden="true"]')) {
    return false;
  }
  // JSDOM has offsetParent === null for everything; guard on style display/visibility instead
  const style = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
  if (style && (style.display === 'none' || style.visibility === 'hidden')) {
    return false;
  }
  return true;
}

export function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter(isElementVisible);
}

/**
 * Accessible dialog keyboard handler:
 * - Stores the opener element when opened and restores focus when closed.
 * - Moves initial focus into the dialog (preferring `[data-autofocus]`).
 * - Traps Tab / Shift+Tab within focusable elements inside `containerRef`.
 * - Closes on Escape via `onClose`.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  isOpen: boolean,
  onClose?: () => void
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;

    const previousFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const container = containerRef.current;
    if (container) {
      const autoFocusEl = container.querySelector<HTMLElement>('[data-autofocus="true"]');
      const focusable = getFocusableElements(container);
      const initialTarget = autoFocusEl || focusable[0] || container;
      if (initialTarget === container && !container.hasAttribute('tabindex')) {
        container.setAttribute('tabindex', '-1');
      }
      if (!container.contains(document.activeElement)) {
        try {
          initialTarget.focus({ preventScroll: true });
        } catch {
          initialTarget.focus?.();
        }
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (onCloseRef.current) {
          e.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (e.key === 'Tab') {
        const currentContainer = containerRef.current;
        if (!currentContainer) return;
        const focusable = getFocusableElements(currentContainer);
        if (focusable.length === 0) {
          e.preventDefault();
          currentContainer.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !currentContainer.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !currentContainer.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (previousFocused && typeof previousFocused.focus === 'function' && document.contains(previousFocused)) {
        try {
          previousFocused.focus({ preventScroll: true });
        } catch {
          previousFocused.focus();
        }
      }
    };
  }, [containerRef, isOpen]);
}
