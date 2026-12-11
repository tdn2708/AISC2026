import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { Button } from '../ui';
import { saveTourProgress, TOUR_STEPS, useProductTour } from '../../lib/productTour';
import { useTourPosition } from '../../hooks/useTourPosition';
import './product-tour.css';

/** Spotlight bám điểm thao tác thật; bấm ngoài hoặc Escape không đóng hướng dẫn. */
export default function ProductTour({ onOpenMenu, onCloseMenu }) {
  const { key, step, dismissed, blocked } = useProductTour();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const panel = useRef(null);
  const maskId = useId();
  const current = TOUR_STEPS[step];
  const visible = Boolean(key) && !dismissed && !blocked;
  const routeReady = pathname === current.route;
  const position = useTourPosition({ active: visible, targetName: current.target, preferredSide: current.side, routeReady, panelRef: panel });
  const placed = Boolean(position);

  useEffect(() => {
    if (!visible || current.target !== 'workspace' || !routeReady) return undefined;
    const media = window.matchMedia('(max-width: 1023px)');
    const sync = () => { if (media.matches) onOpenMenu(); };
    // Chờ hiệu ứng đóng menu khi đổi route của MainLayout chạy xong.
    const frame = requestAnimationFrame(sync);
    media.addEventListener('change', sync);
    return () => { cancelAnimationFrame(frame); media.removeEventListener('change', sync); onCloseMenu(); };
  }, [visible, current.target, routeReady, onOpenMenu, onCloseMenu]);

  useEffect(() => {
    if (visible && placed) panel.current?.querySelector('h2')?.focus({ preventScroll: true });
  }, [visible, step, placed]);

  if (!visible) return null;
  const go = (next) => { saveTourProgress(next); navigate(TOUR_STEPS[next].route); };
  const dismiss = () => { saveTourProgress(step, true); onCloseMenu(); document.querySelector('[data-tour-launcher]')?.focus(); };
  const reveal = () => {
    if (current.target === 'workspace') onOpenMenu();
    else document.querySelector(`[data-tour="${current.target}"]`)?.scrollIntoView({ block: 'center', behavior: 'instant' });
  };
  const hole = position?.hole;
  const card = position?.card;

  return createPortal(
    <div className="product-tour-layer cx" data-product-tour-layer>
      {hole && (
        <svg className="product-tour-shade" aria-hidden="true" width="100%" height="100%">
          <defs><mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
            <rect width="100%" height="100%" fill="white" />
            <rect x={hole.left} y={hole.top} width={hole.right - hole.left} height={hole.bottom - hole.top} rx="8" fill="black" />
          </mask></defs>
          <rect width="100%" height="100%" fill="var(--scrim)" mask={`url(#${maskId})`} />
          <rect className="product-tour-outline" x={hole.left} y={hole.top} width={hole.right - hole.left} height={hole.bottom - hole.top} rx="8" />
        </svg>
      )}
      <div className="product-tour-position" data-side={card?.side || ''} style={card ? { left: card.left, top: card.top, width: card.width, '--tour-arrow-x': `${card.arrowX || 22}px`, '--tour-arrow-y': `${card.arrowY || 22}px` } : { left: 12, top: 88, width: 'min(360px, calc(100vw - 24px))', visibility: 'hidden' }}>
        {hole && card?.side && <span className="product-tour-arrow" aria-hidden="true" />}
        <section ref={panel} className="product-tour" role="dialog" aria-modal="false" aria-labelledby="tour-title" aria-describedby="tour-description" style={{ maxHeight: card?.maxHeight }}>
          <div className="product-tour-heading">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-accent-hi"><BookOpen size={16} aria-hidden="true" /> Hướng dẫn</span>
            <button type="button" onClick={dismiss} className="product-tour-skip">Bỏ qua tất cả</button>
          </div>
          <div className="product-tour-copy" aria-live="polite" aria-atomic="true">
            <p className="mb-1 text-xs font-medium text-ink-mid">Bước {step + 1} / {TOUR_STEPS.length}</p>
            <h2 id="tour-title" tabIndex={-1} className="product-tour-title">{current.title}</h2>
            <p id="tour-description" className="product-tour-description">{current.body}</p>
            {!routeReady && <Button variant="link" size="sm" className="mt-2" onClick={() => go(step)}>Mở {current.page} để xem bước này</Button>}
            {routeReady && position && !position.found && <div className="mt-3 text-xs text-ink-mid" role="status">
              <p>Vùng hướng dẫn chưa hiện trên màn hình.</p>
              {position.targetExists ? <Button variant="link" size="sm" onClick={reveal}>Xem vùng được hướng dẫn</Button> : <p>Đợi nội dung tải xong hoặc chuyển sang bước tiếp theo.</p>}
            </div>}
          </div>
          <div className="product-tour-actions">
            <Button variant="ghost" icon={ChevronLeft} disabled={step === 0} onClick={() => go(step - 1)}>Quay lại</Button>
            {step < TOUR_STEPS.length - 1 ? <Button variant="primary" iconRight={ChevronRight} onClick={() => go(step + 1)}>Tiếp theo</Button> : <Button variant="primary" icon={RotateCcw} onClick={() => go(0)}>Xem lại từ đầu</Button>}
          </div>
          <div className="product-tour-progress" aria-hidden="true">{TOUR_STEPS.map((item, index) => <span key={item.target} data-reached={index <= step} />)}</div>
        </section>
      </div>
    </div>, document.body,
  );
}
