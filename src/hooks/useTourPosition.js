import { useLayoutEffect, useState } from 'react';

const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

/** Đo điểm neo thật, kể cả sau khi cuộn, mở menu, đổi cỡ hoặc bàn phím xuất hiện. */
export function useTourPosition({ active, targetName, preferredSide, routeReady, panelRef }) {
  const [position, setPosition] = useState(null);
  useLayoutEffect(() => {
    if (!active) return undefined;
    let frame = 0;
    let target = null;
    let trackUntil = performance.now() + 700;
    let scrolled = false;
    const measure = () => {
      frame = 0;
      const viewport = window.visualViewport;
      const x = viewport?.offsetLeft || 0;
      const y = viewport?.offsetTop || 0;
      const width = viewport?.width || window.innerWidth;
      const height = viewport?.height || window.innerHeight;
      const bounds = { left: x + 12, top: y + 12, right: x + width - 12, bottom: y + height - 12 };
      const cardWidth = Math.min(360, width - 24);
      const cardHeight = (panelRef.current?.scrollHeight || 270) + 2;
      const nodes = routeReady ? [...document.querySelectorAll(`[data-tour="${targetName}"]`)] : [];
      const nextTarget = nodes.find((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility !== 'hidden';
      }) || null;
      if (nextTarget !== target) {
        if (target) resize.unobserve(target);
        target = nextTarget;
        if (target) resize.observe(target);
        trackUntil = performance.now() + 700;
        scrolled = false;
      }
      // Chỉ cuộn một lần mỗi bước, không giành cuộn của người dùng.
      if (target && !scrolled) {
        if (!target.closest('.sidebar-container') && !target.closest('.topbar')) {
          target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        }
        scrolled = true;
      }
      let rect = target?.getBoundingClientRect();
      const list = target?.querySelector('[role="listbox"]')?.getBoundingClientRect();
      if (rect && list) rect = { left: Math.min(rect.left, list.left), top: Math.min(rect.top, list.top), right: Math.max(rect.right, list.right), bottom: Math.max(rect.bottom, list.bottom) };
      const toolbarBottom = target?.closest('.main-content') && !target?.closest('.topbar')
        ? document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0 : 0;
      const visibleTop = Math.max(y + 4, toolbarBottom);
      const visible = rect && rect.bottom > visibleTop && rect.top < bounds.bottom && rect.right > bounds.left && rect.left < bounds.right;
      let hole = null;
      let card = { left: x + (width - cardWidth) / 2, top: y + Math.max(12, (height - Math.min(cardHeight, height - 24)) / 2), width: cardWidth, maxHeight: height - 24, side: null };
      if (visible) {
        hole = { left: Math.max(x + 4, rect.left - 6), top: Math.max(visibleTop, rect.top - 6), right: Math.min(x + width - 4, rect.right + 6), bottom: Math.min(y + height - 4, rect.bottom + 6) };
        const gap = 14;
        const alignedX = clamp(hole.left, bounds.left, bounds.right - cardWidth);
        const alignedY = clamp(hole.top, bounds.top, bounds.bottom - cardHeight);
        const candidates = { right: { left: hole.right + gap, top: alignedY }, left: { left: hole.left - gap - cardWidth, top: alignedY }, bottom: { left: alignedX, top: hole.bottom + gap }, top: { left: alignedX, top: hole.top - gap - cardHeight } };
        const preferred = preferredSide || 'bottom';
        const sides = [preferred, ...['bottom', 'top', 'right', 'left'].filter((s) => s !== preferred)];
        const side = sides.find((s) => { const c = candidates[s]; return c.left >= bounds.left && c.top >= bounds.top && c.left + cardWidth <= bounds.right && c.top + cardHeight <= bounds.bottom; });
        if (side) card = { ...card, ...candidates[side], side };
        else {
          const below = bounds.bottom - hole.bottom - gap;
          const above = hole.top - gap - bounds.top;
          const side = below >= above ? 'bottom' : 'top';
          const available = Math.max(below, above);
          if (available >= 120) card = { ...card, left: alignedX, top: side === 'bottom' ? hole.bottom + gap : bounds.top, maxHeight: available, side };
          else hole = null;
        }
        if (hole && card.side) {
          card.arrowX = clamp((hole.left + hole.right) / 2 - card.left, 22, cardWidth - 22);
          card.arrowY = clamp((hole.top + hole.bottom) / 2 - card.top, 22, Math.min(cardHeight, card.maxHeight) - 22);
        }
      }
      const next = { hole, card, found: Boolean(visible), targetExists: nodes.length > 0, viewport: { x, y, width, height } };
      setPosition((old) => JSON.stringify(old) === JSON.stringify(next) ? old : next);
      if (performance.now() < trackUntil) frame = requestAnimationFrame(measure);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const onResize = () => { trackUntil = performance.now() + 700; schedule(); };
    const resize = new ResizeObserver(schedule);
    if (panelRef.current) resize.observe(panelRef.current);
    const mutation = new MutationObserver((entries) => { if (entries.some((e) => !e.target.closest?.('[data-product-tour-layer]'))) schedule(); });
    mutation.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    document.addEventListener('scroll', schedule, true);
    document.addEventListener('transitionrun', onResize, true);
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('scroll', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      document.removeEventListener('scroll', schedule, true);
      document.removeEventListener('transitionrun', onResize, true);
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('scroll', schedule);
    };
  }, [active, targetName, preferredSide, routeReady, panelRef]);
  return position;
}
