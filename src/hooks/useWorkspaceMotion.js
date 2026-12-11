import { useEffect } from 'react';
import { useReducedMotion } from '../components/motion/useReducedMotion';

/** Chuyển động theo cuộn: chỉ các nhóm nội dung được chọn, hiện một lần, luôn có nội dung dự phòng. */
export function useWorkspaceMotion(ref, route) {
  const reduced = useReducedMotion();
  useEffect(() => {
    const root = ref.current;
    if (!root || reduced || !window.IntersectionObserver) return undefined;
    const seen = new WeakSet();
    const loopNodes = new Set();
    const animations = new Set();
    let frame = 0;
    const reveal = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (!isIntersecting) return;
        reveal.unobserve(target);
        if (typeof target.animate !== 'function') return;
        const animation = target.animate([
          { opacity: .55, transform: 'translateY(18px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ], { duration: 620, easing: 'cubic-bezier(.16,1,.3,1)' });
        animations.add(animation);
        animation.finished.then(() => animations.delete(animation), () => animations.delete(animation));
      });
    }, { root, threshold: .06, rootMargin: '0px 0px -24px 0px' });
    const loop = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => { target.dataset.loopVisible = String(isIntersecting); });
    }, { root });
    const visibility = () => { root.dataset.motionPaused = String(document.hidden); };
    const scan = () => {
      frame = 0;
      const bottom = root.getBoundingClientRect().bottom;
      root.querySelectorAll('[data-scroll-reveal], .reveal').forEach((node) => {
        if (seen.has(node) || !node.getClientRects().length || node.getBoundingClientRect().height === 0) return;
        // Không lặp chuyển động trên một khối con đã có nhóm cha được chọn.
        if (node.parentElement.closest('[data-scroll-reveal], .reveal')) return;
        // Màn đầu đã do PageEnter phụ trách; chỉ quan sát phần ở dưới màn.
        if (node.getBoundingClientRect().top >= bottom - 24) {
          seen.add(node);
          reveal.observe(node);
        }
      });
      root.querySelectorAll('[data-soft-loop]').forEach((node) => {
        if (loopNodes.has(node)) return;
        loopNodes.add(node);
        loop.observe(node);
      });
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(scan); };
    const mutation = new MutationObserver(schedule);
    mutation.observe(root, { childList: true, subtree: true });
    document.addEventListener('visibilitychange', visibility);
    visibility();
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      reveal.disconnect();
      loop.disconnect();
      mutation.disconnect();
      animations.forEach((animation) => animation.cancel());
      loopNodes.forEach((node) => delete node.dataset.loopVisible);
      delete root.dataset.motionPaused;
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [ref, route, reduced]);
}
