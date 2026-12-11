import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { readToken } from '../lib/tokens';
import { prefersReducedMotion } from '../components/motion/useReducedMotion';
import '../styles/theme-transition.css';

/**
 * Theme là trạng thái TOÀN CỤC, không phải trạng thái của từng component.
 * Bản cũ gọi useState trong mỗi nơi dùng, nên Cài đặt và thanh trên giữ
 * hai bản sao có thể lệch nhau. Một store nhỏ ở cấp module giải quyết
 * việc đó, và áp theme ngay lúc tải module để không nháy màn hình.
 *
 * Khoá lưu đổi từ 'app-theme' sang 'cr-theme': bản thiết kế mới lấy theme
 * sáng làm mặc định, người dùng cũ không bị kẹt lại ở theme tối cũ.
 */
const KEY = 'cr-theme';
const listeners = new Set();

const read = () => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'dark' || v === 'light' ? v : 'light';
  } catch {
    return 'light';
  }
};

let current = read();
// Màu thanh trạng thái / thanh địa chỉ trên điện thoại đi theo theme — để cố
// định màu sáng thì ở theme tối đầu màn hình là một dải sáng chói. Màu lấy
// từ token --canvas; nếu CSS chưa nạp thì thử lại ở khung hình sau.
const syncThemeColor = (retry = true) => {
  const c = readToken('--canvas');
  if (c) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c);
  else if (retry && typeof requestAnimationFrame === 'function') requestAnimationFrame(() => syncThemeColor(false));
};
const apply = (t) => {
  document.documentElement.setAttribute('data-theme', t);
  syncThemeColor();
};
apply(current);

const commitTheme = (t) => {
  current = t;
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* trình duyệt chặn lưu trữ: theme vẫn áp dụng trong phiên */
  }
  apply(t);
  listeners.forEach((l) => l());
};

let activeTransition = null;

/** Chốt lựa chọn trước khi điều hướng hoặc nhận cú bấm đổi màu tiếp theo. */
export const finishThemeTransition = () => {
  const run = activeTransition;
  if (!run) return;
  activeTransition = null;
  if (!run.applied) commitTheme(run.target);
  run.transition?.skipTransition();
  run.dispose?.();
  delete document.documentElement.dataset.themeTransition;
};

export const setTheme = (t) => {
  if (t !== 'dark' && t !== 'light') return;
  finishThemeTransition();
  if (t === current) return;
  const root = document.documentElement;
  // Không tranh ảnh chụp với hiệu ứng chuyển trang; khởi động app vẫn áp màu ngay.
  if (prefersReducedMotion() || typeof document.startViewTransition !== 'function'
      || document.hidden || root.matches('.vt-route, .vt-auth')) {
    commitTheme(t);
    return;
  }
  const run = { target: t, applied: false };
  activeTransition = run;
  root.dataset.themeTransition = t;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const stopIfNeeded = () => { if (document.hidden || reduce.matches) finishThemeTransition(); };
  reduce.addEventListener('change', stopIfNeeded);
  document.addEventListener('visibilitychange', stopIfNeeded);
  run.dispose = () => {
    reduce.removeEventListener('change', stopIfNeeded);
    document.removeEventListener('visibilitychange', stopIfNeeded);
  };
  const finish = () => {
    run.dispose();
    if (activeTransition !== run) return;
    activeTransition = null;
    delete root.dataset.themeTransition;
  };
  try {
    run.transition = document.startViewTransition(() => {
      if (activeTransition !== run) return;
      flushSync(() => commitTheme(t));
      run.applied = true;
    });
    // Bấm nhanh/chuyển trang có thể bỏ qua ảnh chụp; lựa chọn màu vẫn được giữ.
    run.transition.ready.catch(() => {});
    run.transition.finished.then(finish, finish);
  } catch {
    commitTheme(t);
    run.applied = true;
    finish();
  }
};

const subscribe = (cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const useTheme = () => {
  const theme = useSyncExternalStore(subscribe, () => current);
  return { theme, setTheme, toggleTheme: setTheme };
};

/**
 * Hiệu ứng kính có thể tắt: backdrop-filter tốn GPU trên máy yếu, và một
 * số người đọc thấy nền xuyên thấu gây mỏi mắt. Tắt thì mọi panel về nền đặc.
 */
const GLASS_KEY = 'cr-glass';
let glass = (() => {
  try {
    return localStorage.getItem(GLASS_KEY) !== 'off';
  } catch {
    return true;
  }
})();
const glassListeners = new Set();
const applyGlass = (on) => document.documentElement.setAttribute('data-glass', on ? 'on' : 'off');
applyGlass(glass);

export const setGlass = (on) => {
  glass = on;
  try {
    localStorage.setItem(GLASS_KEY, on ? 'on' : 'off');
  } catch {
    /* bỏ qua */
  }
  applyGlass(on);
  glassListeners.forEach((l) => l());
};

export const useGlass = () => {
  const on = useSyncExternalStore((cb) => {
    glassListeners.add(cb);
    return () => glassListeners.delete(cb);
  }, () => glass);
  return { glass: on, setGlass };
};
