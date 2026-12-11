import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { HandCoins } from 'lucide-react';
import { TitleIcon } from '../ui';
import { fmtInt, fmtDec, fmtRate } from '../../lib/format';

/**
 * LỖI ĐANG TỐN SHOP BAO NHIÊU VÀ CUSTOMER RADAR GIÚP ĐƯỢC GÌ (30 ngày, GET /api/value)
 *  - Kho thật: tác động từ số bán thật (backend services/business_impact.js): người mua gặp lỗi
 *    mỗi 30 ngày = tỉ lệ khách nêu lỗi x tốc độ bán; tiền hàng dính lỗi = x giá. Kèm các lỗi
 *    đáng sửa nhất và mức chung của nhóm hàng.
 *  - Kho có đơn hàng: giá trị đơn của khách đang khiếu nại (đứng sau cảnh báo chưa xử lý).
 *  - Kế hoạch đã chấp nhận: khiếu nại (hoặc người mua) tránh được, đo trước / sau.
 *  - Livestream.
 * Cách tính nằm trong phần gập "Cách tính", không viết thành chữ nhỏ.
 */
const money = (n) => {
  if (n == null) return '—';
  if (n >= 1e9) return `${fmtDec(n / 1e9, 1)} tỉ đ`;
  if (n >= 1e6) return `${fmtDec(n / 1e6, 1)} triệu đ`;
  return `${fmtInt(Math.round(n / 1000))} nghìn đ`;
};

const Col = ({ label, value, sub, tone }) => (
  <div className="min-w-0 border-t border-line-soft pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5 first:border-0 first:pl-0 first:pt-0">
    <p className="text-sm text-ink-mid">{label}</p>
    <p className={`mt-1 tabular-nums text-metric leading-none font-semibold ${tone === 'crit' ? 'text-crit' : tone === 'ok' ? 'text-ok' : 'text-ink-hi'}`}>{value}</p>
    {sub && <p className="mt-1.5 text-sm text-ink-mid">{sub}</p>}
  </div>
);

/** Một lỗi đáng sửa: sản phẩm, lỗi, tỉ lệ so với nhóm hàng, số người mua và tiền hàng */
const IssueRow = ({ r }) => {
  // Bán chậm (dưới 1 người gặp lỗi mỗi 30 ngày) thì số theo tháng không nói lên gì: dùng số từ trước tới nay
  const monthly = r.buyersPer30 && r.buyersPer30.est >= 1;
  const scale = monthly
    ? `khoảng ${fmtInt(r.buyersPer30.est)} người mua mỗi 30 ngày${r.valuePer30 ? `, ${money(r.valuePer30.est)} tiền hàng` : ''}`
    : r.buyersLifetime
      ? `từ trước tới nay khoảng ${fmtInt(r.buyersLifetime.est)} người mua${r.valueLifetime ? `, ${money(r.valueLifetime.est)} tiền hàng` : ''}`
      : r.buyersPer30 ? 'dưới 1 người mua mỗi 30 ngày' : null;
  return (
    <li className="min-w-0 border-t border-line-soft py-3 first:border-0 first:pt-0">
      <p className="truncate text-sm font-semibold text-ink-hi" title={r.product}>{r.product}</p>
      <p className="mt-0.5 text-sm text-ink-mid">
        <span className={r.aboveGroup ? 'font-semibold text-crit' : 'text-ink-hi'}>{r.issue}</span>
        {`: ${fmtRate(r.share.p)} khách nêu (${fmtInt(r.hits)}/${fmtInt(r.reviews)} đánh giá)`}
        {r.peer ? `, nhóm ${r.group.toLowerCase()} ${fmtRate(r.peer.share)}` : ''}
        {r.aboveGroup ? ', cao hơn nhóm' : ''}
      </p>
      {scale && <p className="mt-0.5 text-sm tabular-nums text-ink-mid">{scale}</p>}
    </li>
  );
};

const ValueCard = () => {
  const [v, setV] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    axios.get('/value').then((r) => alive && setV(r.data)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, []);
  if (!v) return <section className="glass-strong mb-8 rounded-surf p-5" role="status">
    <h2 className="text-heading font-semibold text-ink-hi">Giá trị đơn và kết quả xử lý</h2>
    <p className="mt-2 text-sm text-ink-mid">{failed ? 'Không tải được dữ liệu đối soát. Tải lại trang để thử lại.' : 'Đang đối soát đơn và kết quả xử lý…'}</p>
  </section>;
  const { atRisk, saved, live, impact } = v;
  const hasImpact = Boolean(impact?.available);


  const monthly = impact?.monthly;
  const rows = (impact?.rows || []).slice(0, 3);
  const above = (impact?.rows || []).filter((r) => r.aboveGroup).length;
  const liveNoPrice = live.sessions && !live.revenue && live.orders;

  return (
    <section data-scroll-reveal data-surface-tone="mint" aria-labelledby="value-title" className="glass-strong mb-8 rounded-surf p-5 sm:p-6">
      <h2 id="value-title" className="flex items-center gap-3 text-heading font-bold text-ink-hi"><TitleIcon icon={HandCoins} tone="ok" />Giá trị đơn và kết quả xử lý</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {hasImpact ? (
          monthly ? (
            <Col
              label="Ước tính người mua gặp lỗi mỗi 30 ngày"
              value={fmtInt(monthly.buyersWithIssue.est)}
              tone={monthly.buyersWithIssue.est ? 'crit' : undefined}
              sub={`khoảng ${fmtInt(monthly.buyersWithIssue.low)} đến ${fmtInt(monthly.buyersWithIssue.high)} người, ${money(monthly.valueWithIssue.est)} tiền hàng trên ${money(monthly.salesValue)} bán ra`}
            />
          ) : (
            <Col
              label="Khách nêu vấn đề"
              value={fmtRate(impact.complaintShare?.p)}
              tone={impact.complaintShare?.p ? 'crit' : undefined}
              sub={`${fmtInt(impact.complaintShare?.k)}/${fmtInt(impact.complaintShare?.n)} đánh giá của ${fmtInt(impact.productsMeasured)} sản phẩm${above ? `, ${fmtInt(above)} lỗi cao hơn nhóm hàng` : ''}. Nạp file đơn hoặc bật tự thu thập để quy ra người mua và tiền`}
            />
          )
        ) : (
          <Col
            label="Giá trị đơn đã đối soát"
            value={atRisk.amount ? money(atRisk.amount) : '—'}
            tone={atRisk.amount ? 'crit' : undefined}
            sub={atRisk.alerts ? `${fmtInt(atRisk.alerts)} cảnh báo chưa xử lý · ${fmtInt(atRisk.matchedOrders)} đơn có chứng từ` : 'Không có cảnh báo nào đang chờ'}
          />
        )}
        <Col
          label={`Việc đã đo sau thực hiện · ${v.windowDays} ngày`}
          value={fmtInt(saved.measured)}
          sub={`${fmtInt(saved.improved)} việc có tỉ lệ giảm · ${fmtInt(saved.pending)} chờ đủ dữ liệu · ${fmtInt(saved.awaitingExecution)} chưa ghi hoàn thành`}
        />
        <Col
          label="Giá trị lượt chốt live ước tính"
          value={live.sessions ? (liveNoPrice ? `${fmtInt(live.orders)} lượt chốt` : money(live.revenue)) : '—'}
          sub={live.sessions
            ? `${fmtInt(live.sessions)} phiên${liveNoPrice ? ', danh mục phiên chưa có giá nên chưa quy ra tiền' : ''}${live.lostFlagged ? `, báo kịp ${money(live.lostFlagged)} lỡ vì hết hàng` : ''}${live.actionsDone ? `, ${fmtInt(live.actionsDone)} việc gấp đã làm` : ''}`
            : 'Chưa có phiên live nào'}
        />
      </div>

      <details className="mt-5 border-t border-line-soft pt-3">
        <summary className="cursor-pointer font-medium text-ink-hi">Đối soát đơn liên quan cảnh báo · {atRisk.amount == null ? 'Chưa có giá trị đối soát' : money(atRisk.amount)}</summary>
        <p className="my-2 text-sm text-ink-mid">{fmtInt(atRisk.matchedOrders)} đơn có giá trị liên quan bằng chứng · {fmtInt(atRisk.unmatched)} phản hồi chưa khớp đơn có giá trị. Mỗi mã đơn được cộng một lần.</p>
        {atRisk.orders?.length > 0 && <div className="max-h-64 overflow-auto"><table className="data-table"><thead><tr><th>Mã đơn</th><th>Ngày đặt</th><th>Giá trị theo sổ đơn</th></tr></thead><tbody>{atRisk.orders.map((o) => <tr key={o.orderId}><td>{o.orderId}</td><td>{o.orderedAt ? new Date(o.orderedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—'}</td><td>{fmtInt(o.amount)} đ</td></tr>)}</tbody></table></div>}
      </details>

      {rows.length > 0 && (
        <div className="mt-5 border-t border-line-soft pt-4">
          <h3 className="text-sm font-semibold text-ink-hi">Lỗi đáng sửa nhất</h3>
          <ul className="mt-3 list-none pl-0">
            {rows.map((r) => <IssueRow key={`${r.productKey}|${r.issueKey}`} r={r} />)}
          </ul>
        </div>
      )}

      <details className="group mt-4 border-t border-line-soft">
        <summary className="cursor-pointer list-none rounded-ctrl pt-3 text-sm font-medium text-ink-mid hover:text-ink-hi">Cách tính</summary>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed text-ink-mid">
          {hasImpact && (
            <>
              <li>Số bán lấy từ sàn: giá và số "đã bán" chụp lại mỗi lần thu thập{impact.sources?.includes('orders') ? ', và đơn hàng nạp từ file' : ''}. Tốc độ bán là phần "đã bán" tăng thêm giữa các lần chụp cách nhau từ 7 ngày, quy về 30 ngày; bỏ các lần sàn gộp hay tách sản phẩm.</li>
              <li>Tỉ lệ gặp lỗi tính trên đánh giá có chữ của chính sản phẩm đó (ít nhất {fmtInt(impact.method?.minReviews)} đánh giá, ưu tiên 24 tháng gần nhất), khoảng tin cậy 95%. Người mua gặp lỗi = tỉ lệ x số bán; tiền hàng = x giá đang bán.</li>
              <li>Nhóm hàng là ít nhất 2 sản phẩm khác cùng loại{impact.benchmarkProducts ? ` (lấy từ ${fmtInt(impact.benchmarkProducts)} sản phẩm của các hãng khác)` : ''}, chỉ tính đánh giá cùng khoảng thời gian; lỗi cấp 3 chỉ so với sản phẩm cũng đã gán cấp 3. "Cao hơn nhóm" chỉ ghi khi qua kiểm định chính xác Fisher có hiệu chỉnh Benjamini-Hochberg. Chưa đủ nhóm để so thì để trống.</li>
              <li>Tiền hàng dính lỗi là giá trị hàng đã bán cho người gặp lỗi (có thể phải đổi, trả, bảo hành), không phải doanh thu đã mất. Giả định người viết đánh giá đại diện cho người mua.</li>
            </>
          )}
          <li>Đối soát theo mã đơn từ các phản hồi bằng chứng của cảnh báo đang mở. Tổng này mô tả giá trị đơn liên quan. Muốn xác định thiệt hại cần chứng từ hoàn tiền hoặc chi phí xử lý.</li>
          <li>Sau khi người thực hiện ghi kết quả, so tỉ lệ khiếu nại, hủy hoặc trả hàng 7 ngày trước và sau trong cùng phạm vi, với ít nhất 30 phản hồi hoặc dòng đơn mỗi bên. Có nhóm so sánh thì trừ thay đổi chung của nhóm. Xem mẫu số tại Nhật ký quyết định.</li>
          <li>Livestream: doanh thu ước tính từ lượt chốt trên bình luận nhân giá trong danh mục phiên; doanh thu lỡ là lượt chốt đến sau khi biến thể đã hết, đã được báo trong phiên.</li>
        </ul>
      </details>
    </section>
  );
};

export default ValueCard;
