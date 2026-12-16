import ExecutionForm from './ExecutionForm';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Check, CircleSlash, Clock, Siren, TriangleAlert, CircleAlert, Info, Hourglass, CircleCheck, FileSearch, RotateCcw, MessageSquareText, ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { askAssistant } from '../lib/assistant';
import {
  PageHeader, GlassPanel, SeverityBadge, Button, ChipGroup, Drawer, EmptyState, Badge, SentimentFace, Toast, Tabs,
  Skeleton,
} from './ui';
import { Evidence, ConfidenceMeter, DismissModal, Fold } from './alerts/AlertParts';
import { Pulse, PageEnter, MOTION, EASE, prefersReducedMotion } from './motion';
import { useDecisions } from '../hooks/useDecisions';
import CaseOpportunities from './cases/CaseOpportunities';
import { alertTitle, alertInWords, upFirst, fmtInt, fmtPct, fmtDateTime, SEVERITY, SEVERITY_ORDER } from '../lib/format';

/**
 * CẢNH BÁO
 * ------------------------------------------------------------------
 * Tab "Cảnh báo": danh sách bên trái (quét nhanh, viết bằng lời thường),
 * chi tiết bên phải (quyết định). Quyết định ghi về máy chủ qua
 * /recommendations, đi vào vòng lặp học của bộ đề xuất.
 * Tab "Nhật ký quyết định": ai đã quyết gì, lúc nào, vì sao — thứ doanh
 * nghiệp cần để kiểm toán.
 */

// Nền theo trạng thái: còn chờ thì theo mức độ, đã chấp nhận xanh, đã bỏ qua xám
const SEV_CHIP = { Critical: { tone: 'crit', icon: Siren }, High: { tone: 'high', icon: TriangleAlert }, Medium: { tone: 'med', icon: CircleAlert }, Low: { icon: Info } };

const ROW_TONE = {
  Critical: 'bg-crit/10 border-crit/35',
  High: 'bg-high/8 border-high/30',
  Medium: 'bg-raised border-med/45',
  Low: 'bg-raised border-line-soft'
};
const rowTone = (alert, status) =>
  status === 'ACCEPTED' ? 'bg-ok/8 border-ok/30'
    : status === 'DISMISSED' ? 'bg-raised border-line-soft opacity-75'
      : ROW_TONE[alert.severity] || ROW_TONE.Low;

const AlertRow = ({ alert, status, active, onClick }) => {
  return (
    <Pulse as="li" trigger={status} className="lift rounded-ctrl">
      <button
        type="button"
        onClick={onClick}
        aria-current={active || undefined}
        className={`relative w-full rounded-ctrl border p-4 text-left transition-colors duration-micro ${rowTone(alert, status)} ${
          active ? 'outline-2 outline-offset-1 outline-accent' : 'hover:border-ink-lo'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm leading-snug font-semibold text-ink-hi">{alertTitle(alert)}</p>
          <SeverityBadge level={alert.severity} />
        </div>
        {alert.productName && <p className="mt-0.5 truncate text-xs text-ink-lo">{alert.productName}</p>}
        <p className="mt-1.5 text-xs text-ink-mid">{upFirst(alertInWords(alert))}</p>
        <p className="mt-1.5 text-xs text-ink-lo">
          {status === 'ACCEPTED' ? (
            <span className="inline-flex items-center gap-1 text-ok"><Check size={12} aria-hidden="true" /> Đã chấp nhận</span>
          ) : status === 'DISMISSED' ? (
            <span className="inline-flex items-center gap-1"><CircleSlash size={12} aria-hidden="true" /> Đã bỏ qua</span>
          ) : (
            alert.sla && <span className="inline-flex items-center gap-1"><Clock size={12} aria-hidden="true" /> Xử lý trong {alert.sla}</span>
          )}
        </p>
      </button>
    </Pulse>
  );
};

const Detail = ({ alert, rec, status, saving, onAccept, onDismiss, onEvidence }) => {
  // Đã quyết định thì kế hoạch gập lại sau một nhịp Pulse; bấm để xem lại
  const [planOpen, setPlanOpen] = useState(!status);
  const prevStatus = useRef(status);
  useEffect(() => {
    if (prevStatus.current === status) return undefined;
    const wasUndecided = !prevStatus.current;
    prevStatus.current = status;
    if (!status) { setPlanOpen(true); return undefined; }
    if (!wasUndecided) return undefined;
    const t = setTimeout(() => setPlanOpen(false), prefersReducedMotion() ? 0 : MOTION.long);
    return () => clearTimeout(t);
  }, [status]);
  const steps = rec?.steps || alert.recommendation?.steps || [];
  const confidence = rec?.confidence ?? alert.recommendation?.confidence;
  const evidence = rec?.evidence || {};
  const facts = [
    ['Khách bị ảnh hưởng', evidence.affectedCustomers != null ? fmtInt(evidence.affectedCustomers) : 'Chưa ước tính (xu hướng kéo dài, không có đợt tăng riêng)'],
    [
      'Phản hồi làm bằng chứng',
      <>
        {fmtInt(evidence.evidenceCount ?? alert.evidenceCount)}
        {alert.excludedByTrust > 0 && <span className="font-normal text-ink-lo">, đã loại {fmtInt(alert.excludedByTrust)} không đáng tin</span>}
      </>
    ],
    ['Bộ phận phụ trách', alert.owner || '—'],
    ['Giá trị đơn đối soát', rec?.dataProfile?.slots?.revenue || 'Chưa đủ dữ liệu đơn hàng để tính']
  ];

  return (
    <Pulse trigger={status} className="rounded-surf" key={alert.id}>
    <GlassPanel tone="strong" className="p-6">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge level={alert.severity} />
        {alert.typeVi && <Badge tone="neutral">{alert.typeVi}</Badge>}
        {alert.sla && <Badge tone="neutral" icon={Clock}>Xử lý trong {alert.sla}</Badge>}
      </div>
      <h2 className="mt-3 text-heading leading-snug font-semibold text-ink-hi">{alertTitle(alert)}</h2>
      {alert.productName && <p className="mt-1 text-sm text-ink-mid">{alert.productName}</p>}

      {alert.summary && <p className="mt-4 text-sm leading-relaxed text-ink-hi">{alert.summary}</p>}

      <dl className="mt-5 grid gap-x-6 gap-y-3 border-y border-line-soft py-4 sm:grid-cols-2">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-ink-lo">{k}</dt>
            <dd className="mt-0.5 text-sm font-medium text-ink-hi">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-ink-hi">Kế hoạch đề xuất</h3>
          {status && steps.length > 0 && (
            <Button variant="ghost" size="sm" pressed={planOpen} aria-expanded={planOpen} onClick={() => setPlanOpen((o) => !o)}>
              {planOpen ? 'Gập kế hoạch' : `Xem lại ${steps.length} bước`}
            </Button>
          )}
        </div>
        <Fold open={planOpen}>
        {rec?.aiDraft?.actions?.length > 0 && (
          <div className="mb-4">
            <p className="mb-2 text-sm font-semibold text-ink-hi">Việc cụ thể nên làm</p>
            <ol className="paper flex list-none flex-col divide-y divide-line-soft p-3">
              {rec.aiDraft.actions.map((a, i) => (
                <li key={i} className="py-2.5 first:pt-0 last:pb-0">
                  <p className="text-sm leading-snug text-ink-hi">{i + 1}. {a.text}</p>
                  {a.why && <p className="mt-1 text-xs leading-relaxed text-ink-lo">Vì: {a.why}</p>}
                </li>
              ))}
            </ol>
            <p className="mt-1.5 text-xs text-ink-lo">AI viết từ số liệu của cảnh báo, mọi con số đã đối chiếu với dữ liệu.</p>
          </div>
        )}
        {steps.length === 0 ? (
          <p className="text-sm text-ink-lo">Chưa có hành động nào khớp với dữ liệu của cảnh báo này.</p>
        ) : (
          <ol className="paper flex list-none flex-col divide-y divide-line-soft p-3">
            {steps.map((s, i) => (
              <li key={s.actionId || i} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                <span className={`grid size-6 shrink-0 place-items-center rounded-ctrl text-xs font-semibold tabular-nums ${i === 0 ? 'bg-accent-dim text-accent-hi' : 'bg-raised text-ink-mid'}`}>
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm leading-snug text-ink-hi">{s.text}</p>
                  <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-lo">
                    {s.kindLabel && <span>{s.kindLabel}</span>}
                    <span>Khoảng {s.effortDays} ngày công</span>
                    {s.reversible === false && <span className="text-high">Không đảo ngược được</span>}
                    {s.requiresApproval && s.approvalRole && <span>Cần {s.approvalRole} duyệt</span>}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
        {rec?.dataGaps?.length > 0 && (
          <div className="mt-4">
            <p className="mb-1.5 text-sm font-semibold text-ink-hi">Cần thêm dữ liệu</p>
            <ul className="flex list-none flex-col gap-1.5">
              {rec.dataGaps.map((g) => (
                <li key={g.actionId} className="text-sm leading-snug text-ink-mid">{g.text}</li>
              ))}
            </ul>
          </div>
        )}
        <ConfidenceMeter value={confidence} className="mt-4" />
        </Fold>
      </div>

      <details className="group mt-5 border-t border-line-soft">
        <summary className="cursor-pointer list-none rounded-ctrl py-2.5 text-xs font-semibold text-ink-mid hover:text-ink-hi">
          Số liệu kiểm định
        </summary>
        <div className="paper mb-1 p-3">
          <Evidence alert={alert} />
        </div>
      </details>

      <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line-soft pt-5">
        {status === 'ACCEPTED' ? (
          <p className="inline-flex items-center gap-2 text-sm font-medium text-ok"><Check size={16} /> Đã chấp nhận. Hệ thống đo lại hiệu quả sau 7 ngày.</p>
        ) : status === 'DISMISSED' ? (
          <p className="inline-flex items-center gap-2 text-sm text-ink-mid">
            <CircleSlash size={16} /> Đã bỏ qua{rec?.dismissReason ? `: ${rec.dismissReason}` : ''}
          </p>
        ) : (
          steps.length > 0 && (
            <>
              {/* Độ tin dưới một nửa: nút chấp nhận thành nút phụ và nói vì sao, không mời bấm như kế hoạch chắc chắn */}
              <Button variant={confidence != null && confidence < 0.5 ? 'secondary' : 'primary'} icon={Check} onClick={onAccept} loading={saving}>Chấp nhận kế hoạch</Button>
              <Button variant="ghost" onClick={onDismiss} disabled={saving}>Bỏ qua</Button>
              {confidence != null && confidence < 0.5 && (
                <p className="w-full text-sm text-ink-mid">Độ tin của kế hoạch còn thấp: ít phản hồi hoặc ít quyết định cũ để học. Xem bằng chứng trước khi chấp nhận.</p>
              )}
            </>
          )
        )}
        <Button
          variant="ghost"
          icon={MessageSquareText}
          className="sm:ml-auto"
          onClick={() => askAssistant(`Vì sao ${alertTitle(alert)}${alert.productName ? ` ở ${alert.productName}` : ''} lại bị cảnh báo?`)}
        >
          Hỏi trợ lý
        </Button>
        <Button variant="secondary" icon={FileSearch} onClick={onEvidence}>Xem phản hồi gốc</Button>
      </div>
    </GlassPanel>
    </Pulse>
  );
};

const SourceDrawer = ({ alert, onClose }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!alert) return;
    setData(null);
    setError(null);
    axios
      .get(`/alerts/${encodeURIComponent(alert.id)}/evidence`)
      .then((r) => setData(r.data))
      .catch(() => setError('Không tải được phản hồi gốc của cảnh báo này. Đóng rồi mở lại, hoặc kiểm tra mạng.'));
  }, [alert]);

  return (
    <Drawer open={Boolean(alert)} onClose={onClose} title="Phản hồi gốc" subtitle={alert ? alertTitle(alert) : undefined}>
      {error ? (
        <EmptyState variant="error" compact title="Không tải được" description={error} />
      ) : !data ? (
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => <Skeleton as="div" key={i} className="h-24 rounded-ctrl bg-raised" />)}
        </div>
      ) : data.evidence?.length === 0 ? (
        <EmptyState compact title="Không có phản hồi đính kèm" description="Cảnh báo tăng chậm được phát hiện trên chuỗi thời gian, không gắn với từng phản hồi riêng." />
      ) : (
        <>
          {data.excludedByTrust > 0 && (
            <p className="mb-4 rounded-ctrl bg-accent-dim px-3 py-2 text-xs text-accent-hi">
              Đã loại {fmtInt(data.excludedByTrust)} phản hồi không đáng tin khỏi bằng chứng của cảnh báo này.
            </p>
          )}
          <ul className="flex list-none flex-col gap-3">
            {data.evidence.map((f) => (
              <li key={f._id} className="rounded-ctrl border border-line-soft p-4">
                <div className="flex items-center gap-2.5">
                  <SentimentFace sentiment={f.sentiment} size={26} />
                  <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink-hi">{f.author || 'Ẩn danh'}</p>
                  <p className="shrink-0 text-xs text-ink-lo">{f.source}, hạng {f.trust?.tier}</p>
                </div>
                <p className="mt-2.5 text-sm leading-relaxed text-ink-hi">{f.originalText}</p>
                <p className="mt-2 tabular-nums text-xs text-ink-lo">{fmtDateTime(f.timestamp)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </Drawer>
  );
};

/** Tỉ lệ dưới 1% giữ hai chữ số, để 0,04% không thành 0,0% */
const pctSmart = (v) => fmtPct(v, v != null && v > 0 && v < 0.01 ? 2 : 1);

/**
 * Hiệu quả sau khi chấp nhận: tỉ lệ khiếu nại đúng phạm vi cảnh báo, 7 ngày
 * trước so với 7 ngày sau. Ghi rõ là so sánh trước/sau, chưa loại trừ yếu tố khác.
 */
const Effect = ({ e }) => {
  if (!e) return <span className="text-ink-lo">Chưa có</span>;
  if (e.status === 'pending') {
    return <span className="text-ink-lo">Còn {e.daysLeft} ngày nữa mới đủ 7 ngày để đo</span>;
  }
  if (e.change == null || e.enough === false) return <span className="text-ink-lo">Chưa đủ {e.unit || 'phản hồi'} để so (trước {fmtInt(e.before?.n)}, sau {fmtInt(e.after?.n)})</span>;
  // Có đối chứng (sản phẩm khác cùng kỳ) thì đánh giá theo phần thay đổi đã trừ nhịp chung
  const delta = e.control ? e.adjustedChange : e.change;
  const better = delta < -0.0005;
  const worse = delta > 0.0005;
  const pts = (v) => `${Math.abs(v * 100).toFixed(1).replace('.', ',')} điểm phần trăm`;
  const Icon = better ? ArrowDownRight : worse ? ArrowUpRight : Minus;
  return (
    <span className="inline-flex flex-col">
      <span className={`inline-flex items-center gap-1 font-semibold ${better ? 'text-ok' : worse ? 'text-crit' : 'text-ink-mid'}`}>
        <Icon size={14} aria-hidden="true" />
        {fmtInt(e.before.hits)}/{fmtInt(e.before.n)} ({pctSmart(e.before.rate)}) → {fmtInt(e.after.hits)}/{fmtInt(e.after.n)} ({pctSmart(e.after.rate)})
      </span>
      <span className="text-xs text-ink-lo">
        {e.control
          ? <>Sản phẩm khác cùng kỳ: {pctSmart(e.control.before.rate)} sang {pctSmart(e.control.after.rate)}. {better ? `Giảm so với nhóm đối chứng ${pts(delta)}` : worse ? `Tăng hơn nhịp chung ${pts(delta)}` : 'Không khác nhịp chung'}</>
          : <>{better ? 'Giảm' : worse ? 'Tăng' : 'Gần như không đổi'}, trên {fmtInt(e.before.n)} và {fmtInt(e.after.n)} {e.unit || 'phản hồi'}</>}
      </span>
    </span>
  );
};

/** Nhật ký quyết định: mới nhất trước */
const DecisionLog = ({ focus }) => {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    axios
      .get('/decisions', { params: focus ? { alert: focus } : {} })
      .then((r) => setRows(r.data?.decisions || []))
      .catch(() => setError('Không tải được nhật ký quyết định. Tải lại trang, hoặc kiểm tra mạng.'));
  }, [focus]);

  if (error) return <GlassPanel><EmptyState variant="error" title="Không tải được" description={error} /></GlassPanel>;
  if (!rows) return <Skeleton as="div" className="h-64 rounded-surf bg-raised" />;
  if (!rows.length || (focus && !rows.some((d) => d.alertId === focus))) {
    return (
      <GlassPanel>
        <EmptyState title="Chưa có quyết định nào" description="Quyết định chấp nhận hay bỏ qua đề xuất sẽ ghi ở đây." />
      </GlassPanel>
    );
  }

  return (
    <GlassPanel tone="strong" className="overflow-hidden">
      <p className="border-b border-line-soft px-5 py-3 text-xs leading-relaxed text-ink-lo">
        So sánh tỉ lệ trong 7 ngày trước và 7 ngày sau khi ghi nhận hoàn thành. Cảnh báo gắn một sản phẩm thì đã trừ thay đổi chung của các sản phẩm khác cùng kỳ.
      </p>
      <div className="paper mx-3 mb-3"><div className="table-responsive">
        <table className="data-table">
          <thead>
            <tr>
              <th>Thời điểm</th>
              <th>Vấn đề</th>
              <th>Quyết định</th>
              <th>Người quyết</th>
              <th>Thực hiện hoặc lý do bỏ qua</th>
              <th>Hiệu quả sau 7 ngày</th>
            </tr>
          </thead>
          <tbody>
            {(focus ? rows.filter((d) => d.alertId === focus) : rows).map((d) => (
              <tr key={`${d.alertId}-${d.at}`}>
                <td className="tabular-nums whitespace-nowrap text-ink-mid">{fmtDateTime(d.at)}</td>
                <td>
                  <p className="font-medium">{d.title || 'Cảnh báo không còn trong dữ liệu hiện tại'}</p>
                  {d.productName && <p className="text-xs text-ink-lo">{d.productName}</p>}
                </td>
                <td>
                  {d.decision === 'ACCEPTED' ? (
                    <Badge tone="ok" icon={Check}>Chấp nhận</Badge>
                  ) : (
                    <Badge icon={CircleSlash}>Bỏ qua</Badge>
                  )}
                </td>
                <td className="whitespace-nowrap">{d.by}</td>
                <td className="text-ink-mid"><ExecutionForm decision={d} onSaved={(work) => setRows((old) => old.map((r) => r.alertId === d.alertId ? { ...r, work } : r))} /></td>
                <td>{d.decision === 'DISMISSED' ? '—' : !d.work?.completedAt ? 'Chờ thực hiện' : d.effect ? <><p className="text-xs text-ink-mid">{d.effect.source || 'Tỉ lệ khiếu nại trong phản hồi'}</p><Effect e={d.effect} /></> : 'Chưa có kỳ đo phù hợp'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div></div>
    </GlassPanel>
  );
};

const RiskCenter = () => {
  const [params, setParams] = useSearchParams();
  const [alerts, setAlerts] = useState([]);
  const [recs, setRecs] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [severity, setSeverity] = useState('all');
  const [statusFilter, setStatusFilter] = useState('open');
  const [dismissing, setDismissing] = useState(null);
  const [evidenceFor, setEvidenceFor] = useState(null);
  const [toast, setToast] = useState(null);
  const tab = params.get('tab') === 'log' ? 'log' : 'alerts';
  // Cảnh báo vừa quyết định trong phiên này vẫn ở lại danh sách "Đang chờ"
  // để người dùng thấy kết quả, thay vì biến mất ngay dưới tay họ
  const [recent, setRecent] = useState(() => new Set());
  const { states, setStates, accept, dismiss } = useDecisions();

  const decide = async (alert, kind, reason) => {
    const target = { ...alert, recommendation: recs[alert.id] || alert.recommendation };
    const ok = kind === 'ACCEPTED' ? await accept(target) : await dismiss(target, reason);
    if (ok) {
      setRecent((s) => new Set(s).add(alert.id));
      setToast(kind === 'ACCEPTED' ? 'Đã chấp nhận kế hoạch' : 'Đã bỏ qua và ghi lại lý do');
      setTimeout(() => setToast(null), 2600);
    }
    return ok;
  };

  const load = () => {
    setLoading(true);
    Promise.all([axios.get('/alerts'), axios.get('/recommendations')])
      .then(([a, r]) => {
        setAlerts(a.data?.alerts || []);
        const byAlert = Object.fromEntries((r.data?.recommendations || []).map((x) => [x.alertId, x]));
        setRecs(byAlert);
        // Trạng thái quyết định lấy từ máy chủ, không từ trình duyệt
        setStates(Object.fromEntries(Object.values(byAlert).filter((x) => x.status !== 'PROPOSED').map((x) => [x.alertId, x.status])));
        setError(null);
      })
      .catch(() => setError('Không tải được danh sách cảnh báo. Bấm Thử lại, hoặc kiểm tra mạng.'))
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, []);

  const statusOf = (a) => (states[a.id] === 'ACCEPTED' || states[a.id] === 'DISMISSED' ? states[a.id] : null);

  const sorted = useMemo(
    () =>
      [...alerts].sort(
        (a, b) => (SEVERITY[b.severity]?.rank ?? 0) - (SEVERITY[a.severity]?.rank ?? 0) || (b.severityScore ?? 0) - (a.severityScore ?? 0)
      ),
    [alerts]
  );

  const visible = sorted.filter((a) => {
    const st = statusOf(a);
    const okStatus = statusFilter === 'all' || (statusFilter === 'open' ? !st || recent.has(a.id) : Boolean(st));
    return okStatus && (severity === 'all' || a.severity === severity);
  });

  const selectedId = params.get('alert');

  // Mở từ thông báo tới một cảnh báo đang bị bộ lọc che đi → nới bộ lọc ra,
  // thay vì lặng lẽ hiển thị một cảnh báo khác
  useEffect(() => {
    if (!selectedId || visible.some((a) => a.id === selectedId)) return;
    if (sorted.some((a) => a.id === selectedId)) {
      setStatusFilter('all');
      setSeverity('all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, sorted]);
  const selected = selectedId ? visible.find((a) => a.id === selectedId) : visible[0];
  const detailRef = useRef(null);
  // Màn mở đầu duy nhất: dòng nghiêm trọng nhất hiện trước, các dòng còn lại hiện theo sau một nhịp
  const listRef = useRef(null);
  const openedRef = useRef(false);
  useLayoutEffect(() => {
    const ul = listRef.current;
    if (openedRef.current || !ul || !ul.children.length) return;
    openedRef.current = true;
    if (prefersReducedMotion()) return;
    Array.from(ul.children).forEach((li, i) => {
      li.animate(
        i === 0 ? [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }] : [{ opacity: 0 }, { opacity: 1 }],
        { duration: i === 0 ? MOTION.medium : MOTION.short, delay: i === 0 ? 0 : 200, easing: EASE.out, fill: 'backwards' }
      );
    });
  });
  const select = (id) => {
    setParams(id ? { alert: id } : {}, { replace: true });
    // Màn hẹp: chi tiết nằm DƯỚI danh sách, chạm một cảnh báo mà không cuộn
    // tới thì người dùng không thấy gì thay đổi
    if (id && window.matchMedia('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  const open = sorted.filter((a) => !statusOf(a));
  const statusOptions = [
    { value: 'open', label: 'Đang chờ', count: open.length, tone: open.length ? 'high' : undefined, icon: Hourglass },
    { value: 'decided', label: 'Đã quyết định', count: sorted.length - open.length, tone: 'ok', icon: CircleCheck },
    { value: 'all', label: 'Tất cả', count: sorted.length }
  ];
  const sevOptions = [
    { value: 'all', label: 'Mọi mức' },
    ...SEVERITY_ORDER.map((k) => ({ value: k, label: SEVERITY[k].label, count: sorted.filter((a) => a.severity === k).length, tone: SEV_CHIP[k]?.tone, icon: SEV_CHIP[k]?.icon })).filter((o) => o.count > 0)
  ];

  return (
    <PageEnter className="cx">
      <PageHeader
        title="Cảnh báo"
        subtitle="Biến động bất thường và kế hoạch chờ bạn duyệt."
        actions={tab === 'alerts' && <Button variant="secondary" icon={RotateCcw} onClick={load} loading={loading}>Làm mới</Button>}
      />

      <div data-tour="risk-tabs">
      <Tabs
        className="mb-5"
        value={tab}
        onChange={(v) => setParams(v === 'log' ? { tab: 'log' } : {}, { replace: true })}
        tabs={[
          { value: 'alerts', label: 'Danh sách' },
          { value: 'log', label: 'Nhật ký quyết định' }
        ]}
      />
      </div>

      {tab === 'log' ? (
        <DecisionLog focus={selectedId} />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <ChipGroup label="Lọc theo trạng thái" options={statusOptions} value={statusFilter} onChange={setStatusFilter} />
            {sevOptions.length > 2 && <ChipGroup label="Lọc theo mức độ" options={sevOptions} value={severity} onChange={setSeverity} />}
          </div>

          {error ? (
            <GlassPanel><EmptyState variant="error" title="Không tải được cảnh báo" description={error} action={<Button onClick={load}>Thử lại</Button>} /></GlassPanel>
          ) : loading && alerts.length === 0 ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div className="flex flex-col gap-3">{[0, 1, 2, 3].map((i) => <Skeleton as="div" key={i} className="h-28 rounded-ctrl bg-raised" />)}</div>
              <Skeleton as="div" className="h-[520px] rounded-surf bg-raised" />
            </div>
          ) : visible.length === 0 ? (
            <GlassPanel tone="strong" className="flex flex-wrap items-start justify-between gap-5 p-5 sm:p-6">
              <div className="flex max-w-3xl items-start gap-3">
                <CircleCheck size={24} className="mt-0.5 shrink-0 text-ok" aria-hidden="true" />
                <div>
                  <h2 className="text-heading font-semibold text-ink-hi">{sorted.length === 0 ? 'Chưa phát hiện biến động cần cảnh báo' : statusFilter === 'open' && severity === 'all' ? 'Không còn cảnh báo chờ quyết định' : 'Không có cảnh báo khớp bộ lọc'}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-ink-mid">{sorted.length === 0
                    ? 'Các phép kiểm tra hiện tại chưa phát hiện bất thường đủ điều kiện cảnh báo. Bạn vẫn có thể xem những vấn đề khách nhắc lại ở bên dưới để chủ động xử lý.'
                    : 'Bạn có thể xem lại toàn bộ danh sách hoặc mở nhật ký để kiểm tra các quyết định đã ghi nhận.'}</p>
                </div>
              </div>
              {sorted.length > 0 ? <Button variant="secondary" onClick={() => { setSeverity('all'); setStatusFilter('all'); }}>Xem mọi cảnh báo</Button>
                : <Button as={Link} to="/risk?tab=log" variant="secondary">Nhật ký quyết định</Button>}
            </GlassPanel>
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              {/* Cuộn riêng chỉ trên màn rộng; trên điện thoại cuộn lồng trong trang cuộn rất khó dùng */}
              <ul ref={listRef} className="flex list-none flex-col gap-2 rounded-surf border border-line bg-surface p-2 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto" aria-label="Danh sách cảnh báo">
                {visible.map((a) => (
                  <AlertRow key={a.id} alert={a} status={statusOf(a)} active={selected?.id === a.id} onClick={() => select(a.id)} />
                ))}
              </ul>

              {selectedId && !selected && <EmptyState title="Cảnh báo này đã ra khỏi danh sách hiện tại" description="Mở nhật ký quyết định để kiểm tra việc đã giao." />}
              {selected && (
                <div ref={detailRef} className="lg:sticky lg:top-[calc(var(--topbar-h,5rem)+var(--filter-h,0px))]">
                  <Detail
                    alert={selected}
                    rec={recs[selected.id]}
                    status={statusOf(selected)}
                    saving={states[selected.id] === 'saving'}
                    onAccept={() => decide(selected, 'ACCEPTED')}
                    onDismiss={() => setDismissing(selected)}
                    onEvidence={() => setEvidenceFor(selected)}
                  />
                  {states[selected.id] === 'error' && <p className="mt-2 text-sm text-crit">Không lưu được quyết định. Thử lại.</p>}
                </div>
              )}
            </div>
          )}
          {!error && !loading && <CaseOpportunities mode="watch" />}
        </>
      )}

      <DismissModal
        alert={dismissing}
        open={Boolean(dismissing)}
        onClose={() => setDismissing(null)}
        onConfirm={(reason) => decide(dismissing, 'DISMISSED', reason)}
      />
      <SourceDrawer alert={evidenceFor} onClose={() => setEvidenceFor(null)} />
      <Toast show={Boolean(toast)}>{toast}</Toast>
    </PageEnter>
  );
};

export default RiskCenter;
