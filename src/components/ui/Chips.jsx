import React, { useLayoutEffect, useRef } from 'react';
import { prefersReducedMotion } from '../motion/useReducedMotion';

/**
 * Chọn và lọc (F1-05: 7 cách viết gộp còn 3 thành phần, 1 ngôn ngữ "đang chọn").
 *   Chip       lọc nhanh, bật tắt từng cái (ChipGroup: chọn một trong nhóm)
 *   Segmented  đổi chế độ xem trong cùng một panel
 *   Tabs       đổi khu vực của trang, gạch chân
 * Đang chọn ở cả ba: nền accent-dim, viền hoặc gạch nhấn, chữ accent-hi.
 * Tô đặc màu nhấn chỉ dành cho nút chính.
 * Rê: viền và chữ đổi một bước; focus-visible: viền ngoài chung ở index.css.
 */
export const SELECTED = 'border-accent bg-accent-dim text-accent-hi';

/**
 * Chip mang màu trạng thái (lọc mức độ, trạng thái cảnh báo): chưa chọn thì viền và chữ
 * nhạt theo màu, chọn thì nền màu đậm hơn. Luôn đi kèm biểu tượng + chữ, không chỉ dựa vào màu.
 */
const TONE = {
  crit: { on: 'border-crit bg-crit/15 text-crit', off: 'border-crit/35 bg-crit/5 text-crit hover:border-crit' },
  high: { on: 'border-high bg-high/15 text-high', off: 'border-high/35 bg-high/5 text-high hover:border-high' },
  med: { on: 'border-med bg-med/15 text-med', off: 'border-med/40 bg-med/5 text-med hover:border-med' },
  ok: { on: 'border-ok bg-ok/15 text-ok', off: 'border-ok/35 bg-ok/5 text-ok hover:border-ok' }
};

export const Chip = ({ active, onClick, icon: Icon, count, tone, children, className = '', ...rest }) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={`inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-ctrl border px-3 text-xs font-medium whitespace-nowrap transition-[background-color,border-color,color] duration-micro ease-out disabled:cursor-not-allowed disabled:opacity-55 ${
      TONE[tone] ? (active ? `${TONE[tone].on} font-semibold` : TONE[tone].off) : active ? SELECTED : 'border-line bg-surface text-ink-mid hover:border-ink-lo hover:text-ink-hi'
    } ${className}`}
    {...rest}
  >
    {Icon && <Icon size={14} aria-hidden="true" />}
    {children}
    {count != null && (
      <span className={`text-xs tabular-nums ${TONE[tone] ? '' : active ? 'text-accent-hi' : 'text-ink-lo'}`}>{typeof count === 'number' ? count.toLocaleString('vi-VN') : count}</span>
    )}
  </button>
);

/** Nhóm chip chọn một */
export const ChipGroup = ({ options, value, onChange, label, className = '' }) => (
  <div role="group" aria-label={label} className={`flex flex-wrap items-center gap-2 ${className}`}>
    {options.map((o) => (
      <Chip key={o.value} active={value === o.value} onClick={() => onChange(o.value)} icon={o.icon} count={o.count} tone={o.tone} disabled={o.disabled}>
        {o.label}
      </Chip>
    ))}
  </div>
);

/** Điều khiển phân đoạn: chuyển chế độ xem trong cùng một panel. Hẹp hơn chỗ thì cuộn ngang. */
export const Segmented = ({ options, value, onChange, label, size = 'sm' }) => (
  <div role="group" aria-label={label} className="inline-flex max-w-full min-w-0 gap-0.5 scroll-hint-x overflow-x-auto rounded-ctrl border border-line bg-surface p-0.5 [scrollbar-width:none]">
    {options.map((o) => {
      const active = o.value === value;
      return (
        <button
          key={o.value}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(o.value)}
          disabled={o.disabled}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-[calc(var(--r-ctrl)-2px)] border font-medium whitespace-nowrap transition-[background-color,border-color,color] duration-micro ease-out disabled:cursor-not-allowed disabled:opacity-55 ${
            size === 'sm' ? 'h-8 pointer-coarse:h-10 px-3 text-xs' : 'h-9 pointer-coarse:h-10 px-4 text-sm'
          } ${active ? SELECTED : 'border-transparent text-ink-mid hover:bg-raised hover:text-ink-hi'}`}
        >
          {o.icon && <o.icon size={14} aria-hidden="true" />}
          {o.label}
        </button>
      );
    })}
  </div>
);

/** Tab gạch chân. Hẹp hơn chỗ (điện thoại) thì cả hàng cuộn ngang, không bị cắt mép. */
export const Tabs = ({ tabs, value, onChange, className = '', label = 'Khu vực nội dung' }) => {
  const listRef = useRef(null);
  const indicatorRef = useRef(null);
  const previous = useRef(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const indicator = indicatorRef.current;
    let animation;
    const measure = () => {
      const selected = list.querySelector('[aria-selected="true"]');
      if (!selected) { indicator.hidden = true; previous.current = null; return; }
      indicator.hidden = false;
      const next = { x: selected.offsetLeft, width: selected.offsetWidth };
      if (previous.current?.x === next.x && previous.current?.width === next.width) return;
      indicator.style.width = `${next.width}px`;
      indicator.style.transform = `translateX(${next.x}px)`;
      animation?.cancel();
      if (previous.current && !prefersReducedMotion() && next.width) {
        animation = indicator.animate([
          { transform: `translateX(${previous.current.x}px) scaleX(${previous.current.width / next.width})` },
          { transform: `translateX(${next.x}px) scaleX(1)` }
        ], { duration: 280, easing: 'cubic-bezier(.16,1,.3,1)' });
      }
      previous.current = next;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list.querySelectorAll('[role="tab"]').forEach(tab => observer.observe(tab));
    return () => { observer.disconnect(); animation?.cancel(); };
  }, [value, tabs]);
  const onKeyDown = (event) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const enabled = tabs.filter(tab => !tab.disabled);
    if (!enabled.length) return;
    const current = enabled.findIndex(tab => tab.value === value);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length - 1
      : (current + (event.key === 'ArrowRight' ? 1 : -1) + enabled.length) % enabled.length;
    event.preventDefault();
    onChange(enabled[index].value);
    const buttons = [...listRef.current.querySelectorAll('[role="tab"]:not(:disabled)')];
    buttons[index]?.focus({ preventScroll: true });
    buttons[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  };
  return (
    <div ref={listRef} role="tablist" aria-label={label} onKeyDown={onKeyDown}
      className={`relative flex max-w-full min-w-0 gap-6 scroll-hint-x overflow-x-auto overscroll-x-contain border-b border-line-soft [scrollbar-width:thin] ${className}`}>
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button key={t.value} type="button" role="tab" aria-selected={active}
            tabIndex={active ? 0 : -1} disabled={t.disabled} onClick={() => onChange(t.value)}
            className={`relative inline-flex min-h-8 pointer-coarse:min-h-10 shrink-0 items-center gap-2 pt-1 pb-3 text-sm whitespace-nowrap transition-colors duration-micro ease-out disabled:opacity-55 ${active ? 'font-semibold text-accent-hi' : 'text-ink-mid hover:text-ink-hi'}`}>
            {t.icon && <t.icon size={16} aria-hidden="true" />}
            {t.label}
            {t.count != null && <span className={`rounded-ctrl px-1.5 text-xs tabular-nums ${active ? 'bg-accent-dim text-accent-hi' : 'bg-raised text-ink-mid'}`}>{t.count}</span>}
          </button>
        );
      })}
      <span ref={indicatorRef} aria-hidden="true" className="pointer-events-none absolute bottom-0 left-0 h-0.5 origin-left rounded-full bg-accent" />
    </div>
  );
};
