import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useReducedMotion } from './useReducedMotion';
import { routeGate } from './routeGate';
import { finishThemeTransition } from '../../hooks/useTheme';

/**
 * CHUYỂN TRANG (F2-06), hiệu ứng toàn cục duy nhất của khung ứng dụng.
 *
 * Chrome, Edge, Safari 18+: View Transitions API. Thanh bên và thanh trên
 * đứng yên (view-transition-name riêng, không animation), chỉ vùng nội dung
 * mờ ra rồi hiện vào và dịch lên 6px (CSS ở index.css, mục "Chuyển trang").
 * Trình duyệt không có API: vùng nội dung chạy animate-fade-in như cũ.
 * Giảm chuyển động: không hiệu ứng nào.
 *
 * Vì sao bắt cú bấm liên kết: app dùng <BrowserRouter> (không phải data
 * router) nên prop viewTransition của <Link> không có tác dụng. Ở pha capture
 * của document, cú bấm vào liên kết nội bộ được preventDefault (onClick riêng
 * của liên kết vẫn chạy; <Link> thấy defaultPrevented nên không tự điều hướng),
 * rồi điều hướng trong document.startViewTransition. Router cập nhật trong
 * startTransition nên callback chờ tới khi trang mới đã gắn vào DOM (lời hứa
 * được giải ở useLayoutEffect của trang mới), tối đa 600ms.
 * Điều hướng bằng code (navigate() từ nút, bảng lệnh) không qua đây và rơi về
 * animate-fade-in.
 */

const supportsVT = () => typeof document !== 'undefined' && typeof document.startViewTransition === 'function';

// Lời hứa của lần chuyển đang chờ trang mới gắn vào DOM (một lúc chỉ một lần)
let pending = null;
const settlePending = () => {
  if (!pending) return;
  clearTimeout(pending.timer);
  routeGate.mounting = false;
  pending.resolve();
  pending = null;
};

const internalTarget = (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.dataset.noTransition != null) return null;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  const here = window.location;
  // Cùng trang (chỉ đổi #) thì để trình duyệt tự xử lý
  if (url.pathname === here.pathname && url.search === here.search) return null;
  return url.pathname + url.search + url.hash;
};

/** Vùng nội dung của một trang; gắn mới mỗi lần đổi đường dẫn */
const RoutePane = ({ reduced, children }) => {
  // Trang này đến bằng View Transition không? Có thì không chạy thêm fade CSS
  const [viaVT] = useState(() => pending != null);
  // data-route-pane: PageEnter (M1) tìm vùng này để bỏ fade dự phòng khi nó tự dàn dựng
  return <div data-route-pane="" className={viaVT || reduced ? '' : 'animate-fade-in motion-reduce:animate-none'}>{children}</div>;
};

export const RouteTransition = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const navigateRef = useRef(navigate);
  useLayoutEffect(() => { navigateRef.current = navigate; }, [navigate]);

  // Trang mới đã gắn vào DOM: cho View Transition chụp trạng thái mới
  useLayoutEffect(() => {
    finishThemeTransition();
    settlePending();
  }, [location.key]);

  useEffect(() => {
    if (reduced || !supportsVT()) return undefined;
    let active = null;
    const onClick = (e) => {
      const to = internalTarget(e);
      if (!to) return;
      finishThemeTransition();
      e.preventDefault();
      active?.skipTransition();
      settlePending();
      const root = document.documentElement;
      root.classList.add('vt-route');
      const vt = document.startViewTransition(
        () =>
          new Promise((resolve) => {
            pending = { resolve, timer: setTimeout(settlePending, 600) };
            routeGate.mounting = true;
            navigateRef.current(to);
          })
      );
      active = vt;
      // Bị bỏ qua (bấm liên kết khác giữa chừng) thì ready bị từ chối: không phải lỗi
      routeGate.promise = vt.ready.then(() => {}, () => {});
      const finish = () => {
        if (active !== vt) return;
        active = null;
        root.classList.remove('vt-route');
        routeGate.promise = null;
      };
      vt.finished.then(finish, finish);
    };
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      active?.skipTransition();
      settlePending();
    };
  }, [reduced]);

  return (
    <RoutePane key={location.pathname} reduced={reduced}>
      {children}
    </RoutePane>
  );
};

export default RouteTransition;
