import React from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, RotateCw } from 'lucide-react';
import { Button, EmptyState } from '../ui';
import { GlassPanel } from '../ui/Glass';
import { Skeleton } from '../ui/Skeleton';
import LedgerSkeleton from './LedgerSkeleton';
import { LedgerRun, prefersReducedMotion } from '../motion';
import { fmtDate, fmtDateTime } from '../../lib/format';

/**
 * CÂU TRẢ LỜI ĐỨNG TRƯỚC, CUỐN SỔ ĐỐI CHIẾU ĐỨNG NGAY CẠNH
 * ------------------------------------------------------------------
 * Đầu trang là MỘT khối kính (K4-01). Bên trái: một câu nói hôm nay có mấy việc và
 * việc nào gấp nhất. Bên phải: phép tính từ số phản hồi thu thập được tới số
 * được đưa vào chỉ số — bao nhiêu bị loại vì rác, vì nghi ảo, còn lại bao
 * nhiêu, trong đó bao nhiêu có chứng từ. Đây là thứ các công cụ khác không
 * cho người dùng thấy: con số nào cũng truy được về nguồn.
 *
 * Sổ đọc từ /trust/health (cả kho, không theo bộ lọc) để phép cộng trừ khớp
 * từng đơn vị; phần "có chứng từ" chỉ hiện khi không lọc, vì nó đến từ /stats.
 *
 * F5-01: sổ là "phép trừ chạy" (LedgerRun mode="auto"), màn mở đầu có dàn
 * dựng DUY NHẤT của trang: chạy một lần khi vào khung nhìn, dừng đúng ở
 * countedForMetrics (ledgerSplit: chỉ trừ phần chờ duyệt chưa tính), khớp số
 * "được tính" ở mọi trang. Xong thì gọi onLedgerDone để "Cửa hàng đang thế
 * nào" bắt đầu đếm. Tải lại dữ liệu thì sổ đổi số tại chỗ, không chạy lại.
 * Giảm chuyển động: tờ sổ tĩnh; nút "Xem việc hôm nay" cuộn không mượt.
 */

/** Tờ sổ là giấy đặc, không viền: nằm trên kính mà không thành thẻ lồng thẻ */
const SHEET = 'rounded-ctrl bg-(--sheet) px-5 pt-4 pb-5';

const lower1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

const todayLabel = () => {
  const s = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/**
 * Việc gấp nhất thành một mệnh đề đọc liền: cảnh báo ghép "nguyên nhân ở sản phẩm"
 * ("giao chậm ở Điện thoại Samsung Galaxy A55"), không dồn tiêu đề "Giao hàng: Giao chậm,
 * …" với hai dấu hai chấm và chữ hoa giữa câu.
 */
const topWords = (t) => {
  const a = t.kind === 'alert' ? t.alert : null;
  if (!a) return lower1(t.title);
  const what = lower1(a.causeLabel || a.categoryLabel || t.title);
  return a.productName ? `${what} ở ${a.productName}` : what;
};

/** todo: danh sách việc đã gộp và xếp (TodayInbox.buildTodo) */
const SummaryHeader = ({ stats, todo = [], todoReady = true, loading, error, lastUpdated, ledger, ledgerFailed, onRetryLedger, onLedgerDone, playRun = true, evidence, urgent = null, hasUrgent = false, asOfRight = false, ownerMode = true }) => {
  const navigate = useNavigate();
  const top = todo[0];
  const urgentCount = todo.filter((t) => t.severity === 'critical').length;
  const real = stats?.workspace === 'real';

  let sentence;
  if (error && !stats) {
    sentence = 'Không kết nối được máy chủ phân tích, nên chưa có số liệu để hiện.';
  } else if (error) {
    sentence = 'Không kết nối được máy chủ phân tích. Số liệu bên dưới có thể đã cũ.';
  } else if ((loading && !stats) || !todoReady) {
    sentence = null; // khung xương hai dòng, đúng cỡ câu tóm tắt; giữ tới khi đủ nguồn của danh sách việc
  } else if (top) {
    sentence = (
      <>
        {hasUrgent ? <>Hôm nay có {todo.length} việc cần xử lý{urgentCount ? `, ${urgentCount} việc khẩn` : ''}.</> : <>Có {todo.length} việc nên theo dõi.</>}
        {!hasUrgent && <>{' '}Gợi ý xem trước: {topWords(top)}.</>}
      </>
    );
  } else {
    sentence = 'Chưa có việc đang chờ xử lý.';
  }

  // Kho thật chưa có phản hồi nào (shop mới): không có mốc nào để ghi, tránh "Cập nhật 01/01/1970"
  const realStamp = stats?.ingestedAt || (stats?.totalFeedbacks?.value ? stats.asOf : null);
  const asOfLine = real
    ? (realStamp ? `Dữ liệu thật từ sàn, đã che tên người mua. Cập nhật ${stats.ingestedAt ? fmtDateTime(stats.ingestedAt) : fmtDate(stats.asOf)}.` : 'Kho dữ liệu thật của shop chưa có phản hồi nào.')
    : `Dữ liệu mô phỏng, cập nhật lúc ${lastUpdated}.`;

  const asOf = !stats && error ? null : loading && !stats
    ? <Skeleton className="mt-5 h-3.5 w-64 max-w-full" />
    : <p className="mt-5 max-w-[60ch] text-sm leading-relaxed text-ink-mid">{asOfLine}</p>;

  return (
    <GlassPanel as="section" tone="strong" aria-labelledby="summary-title" className="summary-hero mt-2 mb-8 overflow-hidden">
      {/* Một khối kính: bên trái câu tóm tắt, nút và "Việc gấp nhất" (hàng kẻ, không thẻ); bên phải sổ đối chiếu
          là giấy đặc không viền. Điện thoại xếp một cột: câu, việc gấp, rồi sổ. */}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
        <div className="flex min-w-0 flex-col">
          <div className="summary-intro px-5 pt-6 pb-6 sm:px-8 sm:pt-8">
            <svg className="summary-signature" data-soft-loop viewBox="0 0 120 120" aria-hidden="true" focusable="false">
              <path d="M64 22h34v34M80 38h2" />
              <path d="M56 98H22V64M40 82h2" />
            </svg>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-mid">
              <span className="font-semibold text-ink-hi" data-dashboard-mode={ownerMode ? 'owner' : 'full'}>{ownerMode ? 'Chế độ chủ shop' : 'Chế độ đầy đủ'}</span>
              <time>{todayLabel()}</time>
            </div>
            <h1 id="summary-title" className="mt-3 max-w-[30ch] text-display font-semibold tracking-[-0.02em] text-ink-hi" aria-live="polite">
              {sentence ?? (
                <>
                  <span className="sr-only">Đang tải việc hôm nay</span>
                  <span className="flex flex-col gap-2.5 py-1" aria-hidden="true">
                    <Skeleton className="h-6 w-[26ch] max-w-full" />
                    <Skeleton className="h-6 w-[17ch] max-w-full" />
                    <Skeleton className="h-6 w-[20ch] max-w-full sm:hidden" />
                  </span>
                </>
              )}
            </h1>
            <div className="summary-actions mt-6 flex flex-wrap gap-2">
              {top && !hasUrgent && (
                <Button className="summary-primary" onClick={() => document.getElementById('today')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })}>
                  Xem việc hôm nay
                </Button>
              )}
              <Button className="summary-secondary" variant="secondary" icon={RefreshCw} onClick={() => navigate('/data')}>
                Thu thập dữ liệu mới
              </Button>
            </div>
            {!asOfRight && asOf}
          </div>
          {urgent && <div className="summary-priority border-t border-line-soft">{urgent}</div>}
        </div>
        <div className="summary-ledger flex min-w-0 flex-col">
          {ledger ? (
            <LedgerRun ledger={ledger} evidence={evidence} mode="auto" play={playRun} onDone={onLedgerDone} bare className={SHEET} />
          ) : ledgerFailed ? (
            <div className="rounded-ctrl bg-(--sheet)">
              <EmptyState
                variant="error"
                compact
                title="Không tải được sổ đối chiếu"
                description="Chưa lấy được số thu thập và số được tính từ máy chủ."
                action={<Button size="sm" variant="secondary" icon={RotateCw} onClick={onRetryLedger}>Thử lại</Button>}
              />
            </div>
          ) : (
            <LedgerSkeleton flat />
          )}
          {/* Cột trái cao hơn sổ (2 việc gấp): dòng cập nhật xuống đáy cột, thẳng hàng với hàng nút cuối bên trái */}
          {asOfRight && <div className="mt-auto lg:px-5">{asOf}</div>}
        </div>
      </div>
    </GlassPanel>
  );
};

export default SummaryHeader;
