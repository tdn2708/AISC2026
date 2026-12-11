import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import {
  Copy, Zap, UserX, Star, Receipt, HelpCircle, CheckCircle2, XCircle, Ban, ChevronDown, ShieldCheck, ShieldOff
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader, GlassPanel, PanelHeader, Switch, Badge, ProgressBar, EmptyState, Button, Tabs, Skeleton } from './ui';
import Audit from './trust/Audit';
import { LedgerRun, Pulse, PageEnter, prefersReducedMotion } from './motion';
import { fmtInt, fmtDateTime, lastSyncLine, missingChannelsLine } from '../lib/format';
import { reportRefreshing } from '../lib/dataVersion';

/**
 * TIN CẬY DỮ LIỆU
 * ------------------------------------------------------------------
 * Toàn bộ hoạt động của Trust Layer hiển thị công khai: phễu dữ liệu, điểm
 * sức khỏe, so sánh có / không có Trust Layer, các nguồn được tin đến đâu,
 * cụm đánh giá giống nhau, và hàng đợi để người kiểm duyệt đọc lại.
 */

const SIGNAL_ICONS = {
  'Trùng lặp gần về nội dung': Copy,
  'Đột biến thời gian': Zap,
  'Bất thường hành vi tài khoản': UserX,
  'Bất nhất điểm sao và nội dung': Star,
  'Bất nhất với dữ liệu giao dịch': Receipt
};

const LABEL_WORD = { valid: 'hợp lệ', inauthentic: 'không xác thực', spam: 'rác, quảng cáo' };
const SIGNAL_LABELS = {
  'Bất thường hành vi tài khoản': 'Cần đối chiếu lịch sử tài khoản',
  'Bất nhất điểm sao và nội dung': 'Cần đối chiếu số sao và câu viết',
  'Bất nhất với dữ liệu giao dịch': 'Cần đối chiếu đơn hàng',
};

const pct1 = (v) => `${String(v).replace('.', ',')}%`;

const Signal = ({ s, tone = 'med', explain = false }) => {
  const Icon = SIGNAL_ICONS[s.signal] || HelpCircle;
  return (
    <div title={explain ? undefined : s.detail || ''}>
      <Badge tone={tone} icon={Icon}>{SIGNAL_LABELS[s.signal] || s.signal}</Badge>
      {explain && s.detail && <p className="mt-1 text-xs leading-relaxed text-ink-mid">{s.detail}</p>}
    </div>
  );
};

/** Vòng sức khỏe dữ liệu */
/** Điểm tin cậy: một con số lớn và một câu đánh giá, không vẽ đồng hồ */
const HealthDial = ({ score = 0 }) => {
  const tone = score >= 75 ? 'text-ok' : score >= 50 ? 'text-high' : 'text-crit';
  const label = score >= 75 ? 'Đáng tin' : score >= 50 ? 'Cần chú ý' : 'Chưa đáng tin';
  return (
    <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="tabular-nums text-metric font-semibold tracking-[-0.02em] text-ink-hi">{score}</span>
      <span className="text-base text-ink-lo">trên 100</span>
      <span className={`w-full text-base font-semibold ${tone}`}>{label}</span>
    </p>
  );
};

const TrustOverview = () => {
  const navigate = useNavigate();
  const [health, setHealth] = useState(null);
  const [clusters, setClusters] = useState([]);
  const [queue, setQueue] = useState([]);
  const [impact, setImpact] = useState(null);
  const [trustOn, setTrustOn] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [openCluster, setOpenCluster] = useState(null);
  const [labelling, setLabelling] = useState(null);
  const [labelError, setLabelError] = useState(null);
  // Phản hồi vừa gán nhãn: dòng giữ lại một nhịp (Pulse) rồi mới sang dòng kế
  const [settled, setSettled] = useState({});

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [h, c, q, i] = await Promise.all([
        axios.get('/trust/health'),
        axios.get('/trust/clusters'),
        axios.get('/trust/queue?limit=20'),
        axios.get('/trust/impact')
      ]);
      setHealth(h.data);
      setClusters(c.data);
      setQueue(q.data);
      setImpact(i.data);
      setError(null);
    } catch (e) {
      console.error('Lỗi tải Trust Layer:', e);
      setError('Không tải được dữ liệu. Bấm Thử lại, hoặc kiểm tra mạng.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const submitLabel = async (feedbackId, label) => {
    try {
      setLabelling(feedbackId);
      setLabelError(null);
      await axios.post('/trust/label', { feedbackId, label });
      reportRefreshing(true);
      setSettled((m) => ({ ...m, [feedbackId]: label }));
      setTimeout(() => {
        setQueue((prev) => prev.filter((q) => q._id !== feedbackId));
        setSettled((m) => { const { [feedbackId]: _gone, ...rest } = m; return rest; });
        load();
      }, prefersReducedMotion() ? 0 : 900);
    } catch (e) {
      setLabelError(`Không lưu được nhãn: ${e.message}`);
    } finally {
      setLabelling(null);
    }
  };

  // Tiêu đề trang và thanh tab do TrustLayerPage dựng
  const header = null;

  if (error) return <div>{header}<GlassPanel><EmptyState variant="error" title="Không tải được" description={error} action={<Button onClick={load}>Thử lại</Button>} /></GlassPanel></div>;
  if (loading && !health) {
    return (
      <div>
        {header}
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton as="div" className="h-[260px] rounded-surf bg-raised lg:col-span-2" />
          <Skeleton as="div" className="h-[260px] rounded-surf bg-raised" />
        </div>
      </div>
    );
  }

  const shown = trustOn ? impact?.withTrustLayer : impact?.withoutTrustLayer;
  const comps = health.components || {};
  const syncLine = lastSyncLine(health.lastSyncAt || health.ingestedAt, health.lastSyncSource);
  const missingLine = missingChannelsLine(health.channelCoverage?.missing);

  return (
    <div>
      {header}

      <div className="mb-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <GlassPanel tone="strong" className="flex min-w-0 flex-col p-6 lg:col-span-2">
          <PanelHeader title="Phễu dữ liệu" subtitle="Từ lúc thu thập tới lúc được tính vào chỉ số" />
          {/* Cùng phép trừ chạy với sổ đối chiếu ở Tổng quan; số cuối là countedForMetrics */}
          <div className="paper mb-6 p-4">
            <LedgerRun ledger={health} mode="auto" play={false} showLink={false} title={null} bare />
          </div>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 border-t border-line-soft pt-4 text-xs">
            <div className="flex gap-1.5"><dt className="text-ink-lo">Số kênh có dữ liệu</dt><dd className="tabular-nums font-semibold text-ink-hi">{health.channelCoverage.covered}/{health.channelCoverage.expected}</dd></div>
            <div className="flex gap-1.5"><dt className="text-ink-lo">Khớp với đơn hàng</dt><dd className="tabular-nums font-semibold text-ink-hi">{pct1(health.reconciliationRate)}</dd></div>
            {health.lowInformation?.count > 0 && (
              <div className="flex gap-1.5" title="Đánh giá ngắn kiểu “ok”, “hàng tốt”: không phải rác, vẫn được tính vào chỉ số">
                <dt className="text-ink-lo">Đánh giá ngắn, vẫn được tính</dt>
                <dd className="tabular-nums font-semibold text-ink-hi">{fmtInt(health.lowInformation.count)}</dd>
              </div>
            )}
            {health.halfLifeDays && (
              <div className="flex gap-1.5"><dt className="text-ink-lo">Trọng số giảm một nửa sau</dt><dd className="tabular-nums font-semibold text-ink-hi">{health.halfLifeDays} ngày</dd></div>
            )}
            <div className="flex gap-1.5"><dt className="text-ink-lo">Độ trễ thu thập</dt><dd className="tabular-nums font-semibold text-ink-hi">{health.ingestionLagMinutes != null ? `${fmtInt(health.ingestionLagMinutes)} phút` : 'chưa rõ'}</dd></div>
          </dl>
        </GlassPanel>

        <GlassPanel tone="strong" data-surface-tone="mint" className="flex min-w-0 flex-col p-6">
          <PanelHeader title="Độ tin số liệu" />
          <HealthDial score={health.dataHealthScore} />
          <div className="mt-6 flex w-full flex-col gap-3 border-t border-line-soft pt-5">
            <ProgressBar label="Vượt qua kiểm tra tin cậy" value={(comps.passRate ?? 0) / 100} showValue />
            <div>
              <ProgressBar label="Số kênh có dữ liệu" value={(comps.channelCoverage ?? 0) / 100} showValue />
              {missingLine && (
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-mid">
                  <span>{missingLine}</span>
                  <Button variant="link" size="sm" onClick={() => navigate('/data?tab=file')}>Nạp đánh giá</Button>
                </div>
              )}
            </div>
            <div>
              <ProgressBar label="Độ mới của dữ liệu" value={(comps.freshness ?? 0) / 100} showValue />
              {syncLine && <p className="mt-1 text-xs text-ink-lo">{syncLine}</p>}
            </div>
            <ProgressBar label="Khớp với đơn hàng" value={(comps.reconciliation ?? 0) / 100} showValue />
          </div>
        </GlassPanel>
      </div>

      {impact && (
        <GlassPanel tone="strong" className={`mb-6 p-6 ${!trustOn ? 'border-crit/35' : ''}`}>
          <PanelHeader
            title="Nếu không có Trust Layer thì sao?"
            subtitle="Tính lại cùng dữ liệu như một hệ thống đếm mọi phản hồi bằng nhau."
            right={
              <label className="flex shrink-0 items-center gap-3 rounded-ctrl border border-line bg-surface py-1.5 pr-1.5 pl-3">
                <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${trustOn ? 'text-ok' : 'text-crit'}`}>
                  {trustOn ? <ShieldCheck size={16} /> : <ShieldOff size={16} />}
                  {trustOn ? 'Đang bật' : 'Đã tắt'}
                </span>
                <Switch checked={trustOn} onChange={setTrustOn} label="Bật hoặc tắt Trust Layer" />
              </label>
            }
          />

          <div className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4">
            {[
              { label: 'Cảnh báo sinh ra', value: shown?.alertCount ?? 0 },
              { label: 'Tỉ lệ khiếu nại', value: trustOn ? impact.wcrWithTrustLayer : impact.wcrWithoutTrustLayer },
              { label: 'Phản hồi bị loại', value: trustOn ? fmtInt(impact.excludedFeedbacks) : '0' },
              { label: 'Cảnh báo không còn sau lọc', value: impact.phantomAlerts, keep: true }
            ].map((m) => (
              <div key={m.label} className={`min-w-0 border-t-2 pt-3 transition-colors ${!trustOn && !m.keep ? 'border-crit' : 'border-line'}`}>
                <p className="text-sm text-ink-mid">{m.label}</p>
                <p className={`mt-1.5 tabular-nums text-display font-semibold ${!trustOn && !m.keep ? 'text-crit' : 'text-ink-hi'}`}>{m.value}</p>
              </div>
            ))}
          </div>

          {impact.phantomAlerts > 0 && (
            <p className="mt-4 text-sm leading-relaxed text-ink-mid">
              Khi tính đều mọi phản hồi, hệ thống có thêm{' '}
              <b className="text-ink-hi">{impact.phantomAlerts} cảnh báo</b>
              {impact.phantomExamples?.length > 0 && <>, ví dụ {impact.phantomExamples.map((p) => `${p.category}${p.cause ? ` (${p.cause})` : ''}`).join('; ')}</>}. Chênh lệch này cho thấy ảnh hưởng của cách tính, chưa chứng minh cảnh báo nào là sai.
            </p>
          )}
        </GlassPanel>
      )}

      <div className="reveal mb-6 grid items-start gap-6 xl:grid-cols-2">
        <GlassPanel tone="strong" className="overflow-hidden">
          <div className="px-5 pt-5">
            <PanelHeader
              title="Nguồn được tin đến đâu"
              subtitle="Mỗi nguồn có trọng số tối đa riêng. Nguồn hạng P5 chỉ để theo dõi xu hướng, không đủ để bật cảnh báo mức Cao trở lên."
            />
          </div>
          {/* Màn hẹp: cột nguồn giữ tối thiểu 8rem, bảng cuộn ngang thay vì bóp chữ thành cột một từ */}
          <div className="paper mx-3 mb-3 table-responsive">
          <table className="data-table">
            <thead>
              <tr><th className="pl-3 sm:pl-5">Hạng</th><th className="min-w-[7.5rem]">Nguồn</th><th className="text-right">Trọng số</th><th className="pr-3 text-right sm:pr-5">Phản hồi</th></tr>
            </thead>
            <tbody>
              {health.tierBreakdown.map((t) => (
                <tr key={t.tier}>
                  <td className="pl-3 sm:pl-5"><span className="tabular-nums font-semibold text-accent">{t.tier}</span></td>
                  <td>
                    <span className="block text-sm text-ink-hi">{t.label}</span>
                    <span className="block text-xs text-ink-lo">Đối soát: {t.reconciliation.toLowerCase()}</span>
                  </td>
                  <td className="text-right tabular-nums">{t.weight.toFixed(2).replace('.', ',')}</td>
                  <td className="pr-3 text-right tabular-nums sm:pr-5">{fmtInt(t.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </GlassPanel>

        <GlassPanel tone="strong" className="p-5">
          <PanelHeader title="Cụm đánh giá cần đối chiếu" subtitle="Nội dung giống nhau và đăng gần nhau là dấu hiệu cần kiểm tra, chưa đủ kết luận đánh giá ảo." />
          {clusters.length === 0 ? (
            <EmptyState compact variant="calm" title="Không có cụm nào" description="Chưa thấy nhóm đánh giá nào giống nhau bất thường." />
          ) : (
            <ul className="paper flex list-none flex-col divide-y divide-line-soft">
              {clusters.map((c) => {
                const isOpen = openCluster === c.clusterId;
                return (
                  <li key={c.clusterId}>
                    <button
                      type="button"
                      onClick={() => setOpenCluster(isOpen ? null : c.clusterId)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-raised"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-ink-hi">{c.size} đánh giá trong {c.spanMinutes} phút, giống nhau {(c.avgSimilarity * 100).toFixed(0)}%</span>
                        <span className="mt-0.5 block truncate text-xs text-ink-lo">{c.productName}: “{c.sampleText}”</span>
                      </span>
                      <ChevronDown size={16} className={`shrink-0 text-ink-lo transition-transform duration-short ease-out ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isOpen && (
                      <ul className="flex list-none flex-col divide-y divide-line-soft border-t border-line-soft px-4 pb-2">
                        {c.members.map((m) => (
                          <li key={m._id} className="py-3 text-sm">
                            <div className="mb-1 flex flex-wrap justify-between gap-2">
                              <b className="font-medium text-ink-hi">{m.author}</b>
                              <span className="tabular-nums text-xs text-ink-lo">{fmtDateTime(m.timestamp)}</span>
                            </div>
                            <p className="leading-relaxed text-ink-mid">{m.originalText}</p>
                            {m.trust?.triggeredSignals?.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">{m.trust.triggeredSignals.map((s, i) => <Signal key={i} s={s} tone="crit" />)}</div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </GlassPanel>
      </div>

      <GlassPanel tone="strong" data-surface-tone="warm" className="reveal p-5">
        <PanelHeader
          title="Phản hồi cần rà soát"
          subtitle={health.humanLabelCount > 0 ? `Đã duyệt ${fmtInt(health.humanLabelCount)} phản hồi.` : undefined}
          right={queue.length > 0 && <Badge tone="med">{queue.length} đang hiển thị</Badge>}
        />
        <p className="mb-4 text-sm leading-relaxed text-ink-mid">Đây là các trường hợp hệ thống chưa chắc, không phải danh sách đánh giá ảo. Câu ngắn hoặc lời chê không phải bằng chứng gian lận. Hãy đọc câu gốc và đối chiếu các dấu hiệu bên dưới trước khi gán nhãn.</p>
        {labelError && <p className="mb-3 rounded-ctrl bg-crit/10 px-3 py-2 text-sm text-crit">{labelError}</p>}
        {queue.length === 0 ? (
          <EmptyState compact variant="calm" title="Hàng đợi trống" description="Không còn phản hồi nào cần người đọc lại." />
        ) : (
          <ul className="paper flex list-none flex-col divide-y divide-line-soft px-3">
            {queue.map((q) => {
              const done = settled[q._id];
              return (
                <Pulse as="li" key={q._id} trigger={done || null} className="py-4">
                  <div className="grid gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-ink-hi">{q.author} <span className="font-normal text-ink-lo">trên {q.source}</span></span>
                        <Badge tone="med">Chờ người rà soát</Badge>
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-ink-mid">{q.originalText}</p>
                      <p className="mt-2 text-xs text-ink-mid">
                        {Number.isFinite(q.rating) && <span>{q.rating}/5 sao. </span>}
                        {q.verifiedPurchase && <span>Sàn xác nhận đã mua. </span>}
                        {q.weight > 0 ? 'Vẫn được tính với trọng số giảm trong lúc chờ rà soát.' : q.weight === 0 ? 'Không còn trọng số để tính vào chỉ số.' : 'Chưa có thông tin trọng số.'}
                      </p>
                      {q.triggeredSignals?.length > 0 && (
                        <div className="mt-3 flex flex-col gap-3">{q.triggeredSignals.map((s, i) => <Signal key={i} s={s} explain />)}</div>
                      )}
                    </div>
                    {done ? (
                      <p className="inline-flex items-center gap-1.5 self-center text-sm font-medium text-ok">
                        <CheckCircle2 size={16} aria-hidden="true" />
                        Đã gán nhãn: {LABEL_WORD[done]}
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-start gap-2 lg:w-40 lg:flex-col lg:items-stretch">
                        <Button size="sm" variant="secondary" icon={CheckCircle2} loading={labelling === q._id} onClick={() => submitLabel(q._id, 'valid')}>Hợp lệ</Button>
                        <Button size="sm" variant="danger" icon={XCircle} disabled={labelling === q._id} onClick={() => submitLabel(q._id, 'inauthentic')}>Không xác thực</Button>
                        <Button size="sm" variant="ghost" icon={Ban} disabled={labelling === q._id} onClick={() => submitLabel(q._id, 'spam')}>Rác, quảng cáo</Button>
                      </div>
                    )}
                  </div>
                </Pulse>
              );
            })}
          </ul>
        )}
      </GlassPanel>
    </div>
  );
};

/** Trang Tin cậy dữ liệu: tab tổng quan và tab người duyệt nhãn AI */
const TrustLayerPage = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'audit' ? 'audit' : 'overview';
  return (
    <PageEnter className="cx">
      <PageHeader
        title="Tin cậy dữ liệu"
        subtitle={tab === 'audit'
          ? 'Sửa nhãn cho những câu AI chưa chắc.'
          : 'Phản hồi nào được tính vào chỉ số, phản hồi nào bị loại, và vì sao.'}
      />
      <Tabs
        className="mb-6"
        value={tab}
        onChange={(v) => setParams(v === 'audit' ? { tab: 'audit' } : {}, { replace: true })}
        tabs={[
          { value: 'overview', label: 'Tổng quan' },
          { value: 'audit', label: 'Duyệt nhãn' }
        ]}
      />
      {tab === 'audit' ? <Audit /> : <TrustOverview />}
    </PageEnter>
  );
};

export default TrustLayerPage;
