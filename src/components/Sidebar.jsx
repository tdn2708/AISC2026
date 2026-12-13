import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { PanelLeftClose, PanelLeftOpen, LogOut, Settings, ChevronsUpDown, Cpu, X, Database, ShieldCheck, ChevronDown, LayoutList, Gem } from 'lucide-react';
import { Popover, MenuItem } from './ui';
import Logo, { LogoMark } from './Logo';
import { ADMIN_PAGE, navFor } from '../lib/nav';
import { useOwnerMode } from '../lib/ownerMode';
import { useWorkspaceEmpty } from '../lib/workspaceEmpty';
import { DEFAULT_USER, currentUser } from '../hooks/useDecisions';
import { currentAccount, isAdmin } from '../lib/auth';
import { useBrowserModelStatus } from '../lib/analyze';
import { useRefreshing, useDataVersion, reportRefreshing } from '../lib/dataVersion';
import { useReducedMotion } from './motion';
import { Skeleton } from './ui/Skeleton';

/**
 * THANH BÊN — áp sát mép trái: kho dữ liệu đang xem, sáu trang chính (kèm
 * số cảnh báo chờ và hàng đợi kiểm duyệt), sức khỏe dữ liệu, bộ phân loại
 * đang chạy bằng gì, và menu người dùng.
 * Số liệu lấy từ /api/nav/status — endpoint nhẹ, chỉ trả số đếm.
 */

const STATUS_POLL_MS = 60000;
// Máy chủ đang tính lại số liệu sau một thao tác ghi: hỏi dày hơn để trang tự tải lại ngay khi xong
const REFRESH_POLL_MS = 4000;

/**
 * KHO DỮ LIỆU — nhắc nguồn đang xem ngay dưới logo. Backend chọn kho thật
 * của đúng tài khoản; không còn bộ chuyển sang dữ liệu mô phỏng.
 */
const WorkspacePicker = ({ collapsed }) => {
  return (
    <div data-tour="workspace" className="shrink-0 px-3 pb-2">
      <div
        aria-label="Kho dữ liệu thật"
        title={collapsed ? 'Dữ liệu thật' : undefined}
        className={`flex h-10 w-full items-center rounded-ctrl border border-line bg-surface ${collapsed ? 'justify-center' : 'gap-2.5 px-3'}`}
      >
        <Database size={15} className="shrink-0 text-ink-lo" aria-hidden="true" />
        {!collapsed && <span className="truncate text-sm font-semibold text-ink-hi">Dữ liệu thật</span>}
      </div>
    </div>
  );
};

const NavItem = ({ item, collapsed, count, critical, onNavigate }) => {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      data-tour-route={item.to}
      onClick={onNavigate}
      title={`${item.label}${count ? ` (${count})` : ''}`}
      className={({ isActive }) =>
        // Nền "đang ở trang này" là dấu trượt chung của cả danh sách (NavList), không vẽ ở từng mục
        `group relative z-[1] flex h-10 items-center rounded-ctrl text-sm transition-colors duration-micro ease-out ${
          collapsed ? 'justify-center' : 'gap-3 px-3'
        } ${isActive ? 'font-semibold text-ink-hi' : 'text-ink-mid hover:bg-raised hover:text-ink-hi'}`
      }
    >
      {({ isActive }) => (
        <>
          <Icon size={18} className={`shrink-0 ${isActive ? 'text-accent' : 'text-ink-lo group-hover:text-ink-mid'}`} aria-hidden="true" />
          {!collapsed && <span className="flex-1 truncate">{item.short || item.label}</span>}
          {!collapsed && count ? (
            <span
              className={`rounded-ctrl px-1.5 py-px text-xs font-semibold tabular-nums ${
                critical ? 'bg-crit text-on-crit' : 'bg-raised text-ink-mid'
              }`}
            >
              {count}
            </span>
          ) : null}
          {collapsed && count ? (
            <span className={`absolute top-0.5 right-0.5 min-w-4 rounded-ctrl px-1 text-center text-xs leading-4 font-semibold tabular-nums ${critical ? 'bg-crit text-on-crit' : 'bg-raised text-ink-mid'}`} aria-hidden="true">
              {count > 9 ? '9+' : count}
            </span>
          ) : null}
        </>
      )}
    </NavLink>
  );
};

/*
 * DẤU "ĐANG Ở TRANG NÀY" (F4-01): một khối nền nhấn nhạt + vạch nhấn 3px,
 * dùng chung cho cả danh sách, trượt dọc (transform: translateY) tới mục
 * mới thay vì nhảy. Xa hơn hai mục thì chạy --motion-medium, gần thì
 * --motion-short, ease-out. Giảm chuyển động: nhảy thẳng, không trượt.
 * Khung trang có thể dựng lại thanh bên khi đổi trang, nên vị trí cũ giữ ở
 * biến cấp module: thanh bên mới đặt dấu ở chỗ cũ rồi mới trượt tới chỗ mới.
 * Trang không nằm trên thanh bên (Báo cáo, Cài đặt...) thì dấu ẩn.
 */
const ROW = 42; // h-10 + gap-0.5
let lastMarkY = null;

const NavList = ({ items, children }) => {
  const { pathname } = useLocation();
  const listRef = useRef(null);
  const markRef = useRef(null);
  const reduced = useReducedMotion();

  // animate=false: đặt thẳng (lần đầu, giảm chuyển động, thanh bên vừa hiện lại)
  const place = (animate) => {
    const list = listRef.current;
    const mark = markRef.current;
    if (!list || !mark) return;
    const active = [...list.querySelectorAll('a[aria-current="page"]')].find((node) => node.getClientRects().length);
    // Thanh bên đang ẩn (điện thoại, menu đóng): chưa đo được, đợi nó hiện
    if (!list.offsetParent) return;
    if (!active) {
      mark.style.transition = 'none';
      mark.style.opacity = '0';
      mark.dataset.hidden = '1';
      lastMarkY = null;
      return;
    }
    const y = active.getBoundingClientRect().top - list.getBoundingClientRect().top;
    const from = mark.dataset.y != null ? Number(mark.dataset.y) : lastMarkY;
    const wasHidden = mark.dataset.hidden === '1';
    // Đo lại mà dấu đã đúng chỗ (hoặc đang trượt tới đó): để yên
    if (!animate && !wasHidden && mark.dataset.y === String(y)) return;
    mark.dataset.y = String(y);
    delete mark.dataset.hidden;
    lastMarkY = y;
    mark.style.opacity = '1';
    if (!animate || reduced || from == null || from === y || wasHidden) {
      mark.style.transition = 'none';
      mark.style.transform = `translateY(${y}px)`;
      return;
    }
    // Đặt ở chỗ cũ (không chuyển tiếp), ép trình duyệt ghi nhận, rồi trượt
    mark.style.transition = 'none';
    mark.style.transform = `translateY(${from}px)`;
    mark.getBoundingClientRect();
    const far = Math.abs(y - from) > ROW * 2;
    mark.style.transition = `transform var(${far ? '--motion-medium' : '--motion-short'}) var(--ease-out)`;
    mark.style.transform = `translateY(${y}px)`;
  };
  const placeRef = useRef(place);
  placeRef.current = place;

  useLayoutEffect(() => {
    placeRef.current(true);
  }, [pathname, reduced, items]);

  // Menu điện thoại mở ra (display: none sang hiện) thì đo lại, không trượt
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(() => placeRef.current(false));
    ro.observe(list);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={listRef} className="relative flex flex-col gap-0.5">
      <span
        ref={markRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-0 left-0 h-10 rounded-ctrl bg-accent-dim before:absolute before:top-2 before:bottom-2 before:left-0 before:w-[3px] before:rounded-r-ctrl before:bg-accent"
        style={{ opacity: 0 }}
      />
      {children}
    </div>
  );
};

const Sidebar = ({ onLogout, isOpen, onClose, collapsed: collapsedPref = false, onToggleCollapse }) => {
  // Trạng thái "thu gọn" là lựa chọn trên màn rộng. Menu trượt trên điện thoại
  // (isOpen) luôn hiện đầy đủ chữ — nếu không, ai đã thu gọn trên máy tính
  // sẽ thấy menu điện thoại chỉ còn biểu tượng trong một khung rộng 248px.
  const collapsed = collapsedPref && !isOpen;
  const [showMenu, setShowMenu] = useState(false);
  const [showModes, setShowModes] = useState(false);
  const [status, setStatus] = useState(null);
  // undefined = đang kiểm tra lần đầu; null = không lấy được trạng thái
  const [nlp, setNlp] = useState(undefined);
  const menuRef = useRef(null);
  const modeRef = useRef(null);
  const navigate = useNavigate();
  const { pathname: currentPath } = useLocation();
  const [owner, setOwner] = useOwnerMode();
  const nav = navFor(owner);
  const activeGroup = nav.find((g) => !g.hideLabel && g.items.some((i) => currentPath.startsWith(i.to)))?.group;
  // Chỉ mở một nhóm; nhóm đóng vẫn giữ liên kết của trang đang xem.
  const [groupChoice, setGroupChoice] = useState(null);
  const openGroup = groupChoice?.path === currentPath && groupChoice?.owner === owner
    ? groupChoice.group : owner ? null : activeGroup;
  const toggleGroup = (group) => setGroupChoice({ path: currentPath, owner, group: openGroup === group ? null : group });

  // Tên, email, cửa hàng của tài khoản đang đăng nhập (lib/auth.js); đổi tên ở Cài đặt thì cập nhật ngay
  const readProfile = () => {
    const acc = currentAccount();
    if (acc) return { name: acc.name || DEFAULT_USER, email: acc.email, role: acc.shop || 'Chủ cửa hàng' };
    return { name: currentUser(), email: '—', role: 'Chưa đăng nhập' };
  };
  const [profile, setProfile] = useState(readProfile);
  const [adminUser, setAdminUser] = useState(() => isAdmin());
  useEffect(() => {
    const onChange = () => {
      setProfile(readProfile());
      setAdminUser(isAdmin());
    };
    window.addEventListener('cr-settings', onChange);
    window.addEventListener('cr-auth', onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener('cr-settings', onChange);
      window.removeEventListener('cr-auth', onChange);
      window.removeEventListener('storage', onChange);
    };
  }, []);

  useEffect(() => {
    const onDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setShowMenu(false);
      if (modeRef.current && !modeRef.current.contains(e.target)) setShowModes(false);
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (modeRef.current?.contains(document.activeElement)) modeRef.current.querySelector('button')?.focus();
      if (menuRef.current?.contains(document.activeElement)) menuRef.current.querySelector('button[aria-expanded]')?.focus();
      setShowMenu(false);
      setShowModes(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, []);

  const refreshing = useRefreshing();
  const dataVersion = useDataVersion();

  useEffect(() => {
    let alive = true;
    const load = () => {
      // Hai yêu cầu song song: /nav/status chạy Trust Layer trên cả kho nên
      // chậm, không được bắt trạng thái mô hình chờ theo nó
      axios.get('/nav/status').then((r) => {
        if (!alive) return;
        setStatus(r.data);
        reportRefreshing(r.data?.refreshing);
      }).catch(() => alive && setStatus(null));
      axios.get('/nlp/status').then((r) => alive && setNlp(r.data)).catch(() => alive && setNlp(null));
    };
    load();
    const id = setInterval(load, refreshing ? REFRESH_POLL_MS : STATUS_POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [refreshing, dataVersion]);

  const counts = { alerts: status?.openAlerts || null, queue: status?.reviewQueue || null };
  // Kho chưa có phản hồi nào: điểm 0 màu đỏ là sai nghĩa (chưa có gì để chấm), hiện "—"
  const empty = useWorkspaceEmpty();
  const health = empty === true ? null : status?.dataHealth;
  const healthText = health == null ? 'text-ink-lo' : health >= 75 ? 'text-ok' : health >= 50 ? 'text-high' : 'text-crit';

  // Máy chủ không có mô hình nhưng trình duyệt đã nạp bản ONNX: nói đúng điều đó
  const browserModel = useBrowserModelStatus();
  const nlpView =
    browserModel.phase === 'ready' && !nlp?.canLabel
      ? { dot: 'bg-ok', label: 'ViSoBERT trên trình duyệt', title: 'Mô hình chạy ngay trên máy này, không qua máy chủ mô hình' }
      : nlp === undefined
      ? { dot: 'bg-ink-lo', label: 'Đang hỏi trạng thái mô hình', title: 'Đang hỏi trạng thái dịch vụ mô hình', pending: true }
      : !nlp || !nlp.reachable
        ? { dot: 'bg-ink-lo', label: 'AI chế độ cơ bản', title: nlp?.reason || 'Chưa kết nối dịch vụ ViSoBERT' }
        : nlp.canLabel
          ? { dot: 'bg-ok', label: 'ViSoBERT đang chạy', title: `Đầu vào ${nlp.inputMode}` }
          : { dot: 'bg-high', label: 'ViSoBERT chưa tinh chỉnh', title: nlp.reason };

  const updatedAt = status?.computedAt
    ? new Date(status.computedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <>
      <div className={`sidebar-overlay ${isOpen ? 'visible' : ''}`} onClick={onClose} />

      <aside
        className={`sidebar-container glass-chrome cx ${isOpen ? 'open' : ''}`}
        style={{ width: collapsed ? 'var(--sidebar-w-collapsed)' : 'var(--sidebar-w)' }}
        aria-label="Điều hướng chính"
      >
        {/* Thương hiệu + thu gọn */}
        <div className={`flex shrink-0 items-center pt-3 pb-2 ${collapsed ? 'flex-col gap-3 px-0' : 'justify-between pr-3 pl-4'}`}>
          {collapsed ? <LogoMark size={28} /> : <Logo size="sm" showTagline={false} />}
          <button
            type="button"
            onClick={isOpen ? onClose : onToggleCollapse}
            aria-label={isOpen ? 'Đóng menu' : collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            title={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            className={`grid place-items-center rounded-ctrl text-ink-lo transition-colors hover:bg-raised hover:text-ink-hi ${isOpen ? 'size-10' : 'size-8'}`}
          >
            {isOpen ? <X size={16} /> : collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <WorkspacePicker collapsed={collapsed} />

        {/* Điều hướng: ba nhóm trong MỘT danh sách để dấu "đang ở trang này" trượt được qua nhóm */}
        <nav aria-label="Trang" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 pb-3">
          <div className="mt-1">
            <NavList items={nav}>
              {nav.map((g, index) => {
                const open = openGroup === g.group && !collapsed;
                const active = g.items.find((item) => currentPath.startsWith(item.to));
                const GroupIcon = g.icon;
                const renderItem = (item) => (
                  <NavItem key={item.to} item={item} collapsed={collapsed}
                    count={item.badge ? counts[item.badge] : null}
                    critical={item.badge === 'alerts' && status?.criticalAlerts > 0}
                    onNavigate={onClose} />
                );
                if (g.hideLabel) return <React.Fragment key={g.group}>{g.items.map(renderItem)}</React.Fragment>;
                return (
                  <React.Fragment key={g.group}>
                    <button type="button"
                      aria-label={g.group} aria-expanded={open} aria-controls={`sidebar-group-${index}`}
                      title={collapsed ? g.group : undefined}
                      onClick={() => {
                        if (collapsed) {
                          setGroupChoice({ path: currentPath, owner, group: g.group });
                          onToggleCollapse?.();
                        } else toggleGroup(g.group);
                      }}
                      className={`mt-1 flex h-10 shrink-0 items-center rounded-ctrl text-sm text-ink-mid hover:bg-raised hover:text-ink-hi ${collapsed ? 'justify-center' : 'gap-3 px-3'}`}
                    >
                      <GroupIcon size={18} className="shrink-0 text-ink-lo" aria-hidden="true" />
                      {!collapsed && <><span className="flex-1 text-left">{g.group}</span><ChevronDown size={15} className={`transition-transform duration-short motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} aria-hidden="true" /></>}
                    </button>
                    <div id={`sidebar-group-${index}`} hidden={!open} style={{ display: open ? 'flex' : 'none' }} className="flex-col gap-0.5">
                      {g.items.map(renderItem)}
                    </div>
                    {!open && active && renderItem(active)}
                  </React.Fragment>
                );
              })}
              {adminUser && (
                <>
                  {collapsed ? (
                    <hr aria-hidden="true" className="mx-2 my-2 border-line" />
                  ) : (
                    <p className="mt-3 mb-1 px-3 text-xs text-ink-lo">{ADMIN_PAGE.group}</p>
                  )}
                  <NavItem item={ADMIN_PAGE} collapsed={collapsed} onNavigate={onClose} />
                </>
              )}
            </NavList>
          </div>
        </nav>

        {/* Chế độ và độ tin gói trong một hàng; trạng thái AI nằm trong menu tài khoản. */}
        <div className={`shrink-0 px-3 pb-2 ${collapsed ? 'flex flex-col gap-1' : 'flex items-center gap-1'}`}>
          <div ref={modeRef} className={`relative ${collapsed ? '' : 'min-w-0 flex-1'}`}>
            <button type="button" onClick={() => setShowModes((v) => !v)} aria-expanded={showModes}
              aria-label={`Chế độ hiển thị: ${owner ? 'Chủ shop' : 'Đầy đủ'}`}
              title={collapsed ? `Chế độ: ${owner ? 'Chủ shop' : 'Đầy đủ'}` : undefined}
              className={`flex h-10 w-full items-center rounded-ctrl text-sm text-ink-mid hover:bg-raised ${collapsed ? 'justify-center' : 'gap-2 px-2'}`}>
              <LayoutList size={16} aria-hidden="true" />
              {!collapsed && <><span className="flex-1 text-left">{owner ? 'Chủ shop' : 'Đầy đủ'}</span><ChevronDown size={14} aria-hidden="true" /></>}
            </button>
            {showModes && <Popover className="absolute bottom-[calc(100%+8px)] left-0 w-[212px]">
              <p className="px-3 py-2 text-xs text-ink-lo">Chế độ hiển thị</p>
              {[{ value: true, label: 'Chủ shop', hint: 'Ưu tiên việc hằng ngày' }, { value: false, label: 'Đầy đủ', hint: 'Thêm phân tích và báo cáo' }].map((mode) => (
                <MenuItem key={mode.label} active={owner === mode.value} aria-pressed={owner === mode.value}
                  onClick={() => { setOwner(mode.value); setGroupChoice(null); setShowModes(false); modeRef.current?.querySelector('button')?.focus(); }}>
                  <span><span className="block font-medium">{mode.label}</span><span className="block text-xs text-ink-lo">{mode.hint}</span></span>
                </MenuItem>
              ))}
            </Popover>}
          </div>
          <button type="button" onClick={() => { navigate('/trust'); onClose?.(); }}
            aria-label={`Độ tin số liệu: ${health ?? 'chưa có dữ liệu'}. Xem chi tiết`}
            title={`Độ tin số liệu: ${health ?? '—'}${updatedAt ? `, tính lúc ${updatedAt}` : ''}`}
            className={`flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-ctrl px-2 text-sm hover:bg-raised ${healthText}`}>
            <ShieldCheck size={15} aria-hidden="true" /><span className="font-semibold tabular-nums">{health ?? '—'}</span>
          </button>
        </div>

        {/* Người dùng */}
        <div className="relative shrink-0 border-t border-line-soft p-3" ref={menuRef}>
          {showMenu && (
            <Popover className="absolute bottom-[calc(100%+6px)] left-3 w-[212px] max-h-[calc(100dvh-100px)] overflow-y-auto">
              <div className="border-b border-line-soft px-3 py-2">
                <p className="text-xs text-ink-lo">Đang đăng nhập</p>
                <p className="truncate text-sm font-medium text-ink-hi">{profile.email}</p>
              </div>
              <MenuItem icon={Settings} onClick={() => { navigate('/settings'); setShowMenu(false); onClose?.(); }} className="mt-1">
                Cài đặt
              </MenuItem>
              <MenuItem icon={Cpu} onClick={() => { navigate('/lab'); setShowMenu(false); onClose?.(); }} title={nlpView.title}>
                <span className="min-w-0"><span className="block">Mô hình AI</span>
                  {nlpView.pending ? <Skeleton className="mt-1 h-3 w-28" /> : <span className="block text-xs text-ink-lo">{nlpView.label}</span>}
                </span>
              </MenuItem>
              <MenuItem icon={Gem} onClick={() => { navigate('/bang-gia'); setShowMenu(false); }}>
                Gói và nâng cấp
              </MenuItem>
              {onLogout && (
                <MenuItem icon={LogOut} onClick={onLogout} className="text-crit! hover:bg-crit/10!">
                  Đăng xuất
                </MenuItem>
              )}
            </Popover>
          )}
          <button
            type="button"
            onClick={() => setShowMenu((v) => !v)}
            aria-label={`Menu tài khoản: ${profile.name}`}
            aria-expanded={showMenu}
            title={collapsed ? profile.name : undefined}
            className={`flex w-full items-center rounded-ctrl p-1.5 transition-colors hover:bg-raised ${collapsed ? 'justify-center' : 'gap-2.5'}`}
          >
            <LogoMark size={collapsed ? 28 : 24} />
            {!collapsed && (
              <>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm font-medium text-ink-hi">{profile.name}</span>
                  <span className="block truncate text-xs text-ink-lo">{profile.role}</span>
                </span>
                <ChevronsUpDown size={14} className="shrink-0 text-ink-lo" />
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
