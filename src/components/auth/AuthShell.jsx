import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Logo from '../Logo';
import { useReducedMotion, MOTION, EASE } from '../motion';
import SignalFlow from '../motion/SignalFlow';
import './auth-shell.css';

/** Khung tài khoản giữ nguyên khi chuyển giữa chọn tài khoản, đăng nhập và đăng ký. */
const ORDER = { '/auth': 0, '/login': 1, '/signup': 2 };
const supportsVT = () => typeof document !== 'undefined' && typeof document.startViewTransition === 'function';

const AuthCtx = createContext(null);
export const useAuthFlow = () => useContext(AuthCtx);

const InkBlock = () => {
  return (
    <section className="auth-brand-panel">
      {/* Đổi token chữ cục bộ để logo và chữ đọc được trên nền mực */}
      <div style={{ '--text-hi': 'var(--on-strip)', '--accent': 'var(--accent-on-strip)' }}>
        <Link to="/" aria-label="Customer Radar, về trang giới thiệu" className="inline-block rounded-ctrl">
          <Logo size="md" showTagline={false} />
        </Link>
      </div>
      <div className="auth-brand-panel__body">
        <h2 className="auth-brand-panel__title">
          Hiểu khách hàng.<br />Rõ việc cần làm.
        </h2>
        <p className="auth-brand-panel__lede">
          Từ những phản hồi rời rạc đến vấn đề cần ưu tiên. Mỗi đề xuất đều có cơ sở để bạn xem lại.
        </p>
        <SignalFlow />
      </div>
      <p className="auth-brand-panel__footer">Customer Radar, được phát triển bởi đội LDS tại UIT.</p>
    </section>
  );
};

const AuthShell = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const highlightedRef = useRef(null);
  const paneRef = useRef(null);
  const targetRef = useRef(null); // thứ đang được ngắm (rê, focus)
  const homeRef = useRef(null); // chỗ khung về khi không ngắm gì (do từng trang đặt)
  const pendingRef = useRef(null);
  const navigatedRef = useRef(false);
  const dirRef = useRef(1);
  const viaVTRef = useRef(false);
  const pathRef = useRef(location.pathname);
  const searchRef = useRef(location.search);
  const lastKeyRef = useRef(location.key);

  /** Đặt hai góc quanh thứ đang ngắm; không có gì để ngắm thì ẩn */
  const place = useCallback(() => {
    const next = targetRef.current?.isConnected ? targetRef.current : homeRef.current;
    if (highlightedRef.current === next) return;
    highlightedRef.current?.removeAttribute('data-auth-highlight');
    next?.setAttribute('data-auth-highlight', '');
    highlightedRef.current = next;
  }, []);

  const frame = useCallback((el) => {
    targetRef.current = el || null;
    place();
  }, [place]);

  const setHome = useCallback((el) => {
    homeRef.current = el || null;
    place();
  }, [place]);

  const settle = useCallback(() => {
    const p = pendingRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingRef.current = null;
    p.resolve();
  }, []);

  /** Điều hướng giữa ba trang có hiệu ứng; giữ ?next= khi đi giữa chúng */
  const go = useCallback((to, { state, replace = false } = {}) => {
    const dest = to.includes('?') ? to : `${to}${searchRef.current}`;
    const destPath = dest.split('?')[0];
    if (destPath === pathRef.current) return;
    dirRef.current = (ORDER[destPath] ?? 1) >= (ORDER[pathRef.current] ?? 0) ? 1 : -1;
    navigatedRef.current = true;
    if (reduced || !supportsVT()) {
      viaVTRef.current = false;
      navigate(dest, { state, replace });
      return;
    }
    const root = document.documentElement;
    root.classList.add('vt-auth');
    root.style.setProperty('--auth-dir', String(dirRef.current));
    viaVTRef.current = true;
    const vt = document.startViewTransition(
      () =>
        new Promise((resolve) => {
          pendingRef.current = { resolve, timer: setTimeout(settle, 600) };
          navigate(dest, { state, replace });
        })
    );
    vt.finished.finally(() => {
      root.classList.remove('vt-auth');
      root.style.removeProperty('--auth-dir');
      viaVTRef.current = false;
    });
  }, [navigate, reduced, settle]);

  // Trang mới đã gắn: trang con đã đặt "home" trong layout effect của nó (chạy trước
  // effect này), nên khung đã ở chỗ mới khi View Transition chụp trạng thái mới.
  useLayoutEffect(() => {
    pathRef.current = location.pathname;
    searchRef.current = location.search;
    // Lần gắn đầu (và lần chạy lại của StrictMode) không có gì để chuyển: PageEnter lo màn vào.
    // So theo key chứ không theo cờ "đã gắn": Back về trang đầu mang key khác key đang hiện.
    if (location.key === lastKeyRef.current) return;
    lastKeyRef.current = location.key;
    // Không xóa targetRef: trang mới có thể vừa focus ô đầu (khung phải ở đó);
    // nếu targetRef còn là phần tử của trang cũ thì nó đã rời DOM và place() bỏ qua
    place();
    if (pendingRef.current) {
      settle();
      return;
    }
    // Không qua View Transition (trình duyệt cũ, nút Back): ô mới hiện bằng Web Animations
    navigatedRef.current = true;
    const pane = paneRef.current;
    if (!reduced && pane?.animate) {
      const dir = location.state?.dir ?? dirRef.current;
      pane.animate(
        [{ opacity: 0, transform: `translateX(${dir * 24}px)` }, { opacity: 1, transform: 'none' }],
        { duration: MOTION.medium, easing: EASE.out, fill: 'backwards' }
      );
    }
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = { '/auth': 'Vào Customer Radar', '/login': 'Đăng nhập', '/signup': 'Tạo tài khoản' }[location.pathname];
    document.title = t ? `${t} | Customer Radar` : 'Customer Radar';
  }, [location.pathname]);

  // Rời khung (đăng nhập xong) giữa lúc chuyển: đừng để View Transition treo
  useEffect(() => () => settle(), [settle]);

  const ctx = useMemo(() => ({ go, frame, setHome, isFirstView: () => !navigatedRef.current }), [go, frame, setHome]);

  return (
    <AuthCtx.Provider value={ctx}>
      <div className="auth-shell cx grid min-h-screen min-h-dvh w-full min-w-0 bg-canvas lg:grid-cols-[minmax(0,1.1fr)_minmax(440px,1fr)]">
        <InkBlock />
        <section className="auth-stage relative flex min-w-0 flex-col px-6 py-8 sm:px-10 lg:justify-center">
          <div className="mb-10 lg:hidden">
            <Link to="/" aria-label="Customer Radar, về trang giới thiệu" className="inline-block rounded-ctrl">
              <Logo size="md" showTagline={false} />
            </Link>
          </div>
          <main id="noi-dung" ref={paneRef} className="auth-pane mx-auto w-full max-w-[400px]">
            <Outlet />
          </main>
        </section>
      </div>
    </AuthCtx.Provider>
  );
};

export default AuthShell;
