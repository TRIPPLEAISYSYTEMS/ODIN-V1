import { observeElementRect, type Virtualizer } from '@tanstack/react-virtual';

export function observeVirtualRectWithFallback<
  TScrollElement extends Element,
  TItemElement extends Element,
>(
  instance: Virtualizer<TScrollElement, TItemElement>,
  cb: (rect: { width: number; height: number }) => void,
  fallback: { width: number; height: number } = { width: 1200, height: 600 }
) {
  return observeElementRect(instance, (rect) => {
    if (rect && rect.height > 0 && rect.width > 0) {
      cb(rect);
    } else {
      cb(fallback);
    }
  });
}

export function createSafeMeasureElement(fallbackHeight: number) {
  return (element: Element): number => {
    if (!element || typeof element.getBoundingClientRect !== 'function') {
      return fallbackHeight;
    }
    const h = element.getBoundingClientRect().height;
    return Number.isFinite(h) && h > 0 ? h : fallbackHeight;
  };
}
