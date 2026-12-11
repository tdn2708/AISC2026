import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Bell, Menu, Moon, Search, Sun, MessageSquareText, Loader2, BookOpen } from 'lucide-react';
import { saveTourProgress } from '../../lib/productTour';
import { openAssistant } from '../../lib/assistant';
import { Button, IconButton, Popover } from '../ui';
import { findPage } from '../../lib/nav';
import { useTheme } from '../../hooks/useTheme';
import { alertTitle } from '../../lib/format';
import { useRefreshing } from '../../lib/dataVersion';

/**
 * THANH TRÊN — dính theo cuộn, trong suốt ở đỉnh trang, thành kính khi nội dung cuộn qua (M3).
 * Chứa đúng ba thứ dùng ở mọi trang: ô lệnh Ctrl+K, đổi giao diện sáng/tối
 * và thông báo. Tên trang không lặp ở đây vì mỗi trang đã có tiêu đề riêng;
 * kho dữ liệu nằm ở thanh bên.
 */

const POLL_MS = 60000;

const loadReadIds = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem('readNotifs') || '[]');
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
};

const Notifications = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [risks, setRisks] = useState([]);
  const [readIds, setReadIds] = useState(loadReadIds);
  const ref = useRef(null);

  useEffect(() => {
    let alive = true;
    // Chỉ báo những cảnh báo CÒN CHỜ quyết định — việc đã chấp nhận hay bỏ
    // qua không nên tiếp tục nháy chuông
    const load = () =>
      axios
        .get('/recommendations')
        .then((r) => {
          if (!alive) return;
          const recs = r.data?.recommendations || [];
          setRisks(
            recs
              .filter((x) => x.status === 'PROPOSED')
              .map((x) => ({ id: x.alertId, issue: alertTitle(x.alert), insight: x.summary }))
          );
        })
        .catch(() => {});
    load();
    const id = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('readNotifs', JSON.stringify([...readIds]));
  }, [readIds]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const unread = risks.filter((r) => !readIds.has(r.id)).length;

  const openRisk = (id) => {
    setReadIds((prev) => new Set([...prev, id]));
    setOpen(false);
    navigate(`/risk?alert=${encodeURIComponent(id)}`);
  };

  return (
    <div className="relative" ref={ref}>
      <IconButton
        icon={Bell}
        label={unread ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        badge={
          unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 grid min-w-[18px] place-items-center rounded-full bg-crit px-1 tabular-nums text-xs leading-[18px] font-semibold text-on-crit ring-2 ring-canvas">
              {unread > 9 ? '9+' : unread}
            </span>
          )
        }
      />
      {open && (
        <Popover className="absolute top-[calc(100%+10px)] right-0 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden p-0!">
          <div className="flex items-center justify-between border-b border-line-soft px-4 py-3">
            <h3 className="text-sm font-semibold text-ink-hi">Thông báo</h3>
            {unread > 0 && <span className="rounded-ctrl bg-crit/12 px-1.5 py-0.5 text-xs font-medium text-crit tabular-nums">{unread} mới</span>}
          </div>
          <ul className="max-h-[340px] list-none overflow-y-auto">
            {risks.length === 0 ? (
              <li className="px-4 py-10 text-center text-sm text-ink-lo">Không có cảnh báo nào chờ quyết định</li>
            ) : (
              risks.map((risk) => {
                const isRead = readIds.has(risk.id);
                return (
                  <li key={risk.id}>
                    <button
                      type="button"
                      onClick={() => openRisk(risk.id)}
                      className={`flex w-full gap-3 border-b border-line-soft px-4 py-3 text-left transition-colors hover:bg-raised ${isRead ? 'opacity-60' : ''}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-ink-hi">{risk.issue}</span>
                          {!isRead && <span className="shrink-0 text-xs font-medium text-crit">Chưa đọc</span>}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-ink-mid">{risk.insight}</span>
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
          <Button variant="ghost" size="sm" block className="rounded-none" onClick={() => setReadIds(new Set([...readIds, ...risks.map((r) => r.id)]))}>
            Đánh dấu tất cả đã đọc
          </Button>
        </Popover>
      )}
    </div>
  );
};

const Topbar = ({ onOpenMenu, onOpenCommand }) => {
  const navigate = useNavigate();
  const refreshing = useRefreshing();
  const { pathname } = useLocation();
  const page = findPage(pathname);
  const { theme, setTheme } = useTheme();
  const barRef = useRef(null);

  // Báo chiều cao thanh trên cho vùng cuộn (--topbar-h): thanh lọc dính và scroll-padding đọc số này
  useEffect(() => {
    const bar = barRef.current;
    const scroller = bar?.closest('.main-content');
    if (!bar || !scroller) return undefined;
    const sync = () => scroller.style.setProperty('--topbar-h', `${bar.offsetHeight}px`);
    sync();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(sync);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);

  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

  return (
    // .topbar: dải kính trải hết bề ngang vùng main; nền kính là ::before, hiện dần theo cuộn (index.css)
    <div ref={barRef} className="cx topbar sticky top-0 z-[120]">
      <div className="flex items-center gap-2 py-2 sm:gap-3">
        <IconButton icon={Menu} label="Mở menu" onClick={onOpenMenu} className="lg:hidden" />

        {/* Điện thoại: tên trang hiện tại, vì thanh bên đã ẩn sau nút menu */}
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink-hi lg:hidden">{page?.label}</span>

        <button
          type="button"
          onClick={onOpenCommand}
          aria-label="Tìm nhanh"
          className="flex h-10 w-10 shrink-0 items-center justify-center gap-2.5 rounded-ctrl border border-line bg-surface text-sm text-ink-mid transition-colors hover:border-ink-lo hover:text-ink-hi lg:w-auto lg:min-w-0 lg:flex-1 lg:max-w-[300px] lg:justify-start lg:pr-2 lg:pl-3"
        >
          <Search size={16} aria-hidden="true" />
          {/* Màn hẹp chỉ còn biểu tượng: ô tìm kiếm từng đẩy thanh trên tràn ngang */}
          <span className="hidden flex-1 truncate text-left lg:inline">Tìm nhanh…</span>
          <kbd className="hidden rounded-ctrl border border-line bg-surface/70 px-1.5 py-0.5 font-sans text-xs text-ink-mid lg:inline">
            {isMac ? '⌘' : 'Ctrl'} K
          </kbd>
        </button>

        <div className="hidden flex-1 lg:block" />

        {/* Sau một thao tác ghi, máy chủ tính lại số liệu ở nền; trang tự tải lại khi xong */}
        {refreshing && (
          <span role="status" className="hidden shrink-0 items-center gap-2 rounded-full bg-accent-dim px-3 py-1.5 text-xs font-medium text-accent-hi xl:inline-flex">
            <Loader2 size={13} className="keep-motion animate-spin" aria-hidden="true" />
            Đang cập nhật số liệu
          </span>
        )}


        {/* Trợ lý: nút có chữ trên màn rộng, chỉ biểu tượng trên điện thoại */}
        <IconButton icon={BookOpen} label="Hướng dẫn sử dụng" data-tour-launcher onClick={() => {
          saveTourProgress(0);
          navigate('/dashboard');
          document.querySelector('.main-content')?.scrollTo({ top: 0, behavior: 'instant' });
        }} />
        <Button icon={MessageSquareText} onClick={openAssistant} aria-label="Hỏi dữ liệu" data-tour="assistant" className="px-3">
          <span className="hidden sm:inline">Hỏi dữ liệu</span>
        </Button>

        {/* Màn điện thoại không đủ chỗ cho năm nút; đổi giao diện vẫn có trong Cài đặt */}
        <span className="hidden sm:contents">
          <IconButton
            icon={theme === 'dark' ? Sun : Moon}
            label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          />
        </span>
        <Notifications />
      </div>
    </div>
  );
};

export default Topbar;
