import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { ArrowRight, FileSearch, MessagesSquare, RotateCcw, Search } from 'lucide-react';
import { Badge, Button, ChipGroup, GlassPanel, Skeleton } from '../ui';
import { fmtDate, fmtInt } from '../../lib/format';
import { useDataVersion } from '../../lib/dataVersion';

/** Các vấn đề đã được API tìm trong dữ liệu thật. Xem trước hồ sơ chỉ là thao tác đọc. */
export default function CaseOpportunities({ mode = 'cases', cases = [] }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [group, setGroup] = useState('all');
  const [showAll, setShowAll] = useState(false);
  const dataVersion = useDataVersion();
  const watch = mode === 'watch';

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    axios.get('/pain-points', { signal: controller.signal })
      .then(({ data: result }) => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, dataVersion]);

  const groups = useMemo(() => {
    const list = [...(data?.groups || [])];
    if (data?.shop?.painPoints?.length) list.push(data.shop);
    return list.filter((g) => g.painPoints?.length);
  }, [data]);
  const points = useMemo(() => groups.flatMap((g) => (g.painPoints || []).map((p) => ({ ...p, groupKey: g.key, groupLabel: g.label })))
    .sort((a, b) => (b.customers || 0) - (a.customers || 0) || (b.count || 0) - (a.count || 0)), [groups]);
  const openKeys = new Set(cases.filter((c) => c.status === 'open').map((c) => c.key));
  const candidates = watch ? points : points.filter((p) => !openKeys.has(p.key));
  const availableGroups = groups.filter((g) => candidates.some((p) => p.groupKey === g.key));
  const activeGroup = availableGroups.some((g) => g.key === group) ? group : 'all';
  const filtered = activeGroup === 'all' ? candidates : candidates.filter((p) => p.groupKey === activeGroup);
  const shown = showAll ? filtered : filtered.slice(0, 6);
  const title = watch ? 'Vấn đề nên theo dõi' : 'Gợi ý mở hồ sơ từ phản hồi thật';

  return (
    <section className="mt-7" aria-label={title}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 className="text-heading font-semibold text-ink-hi">{title}</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-mid">
            {watch
              ? 'Những chuyện khách nhắc lại trong dữ liệu của shop. Xem bằng chứng và chuẩn bị cách xử lý, kể cả khi chưa có biến động cần cảnh báo.'
              : 'Chọn một vấn đề để xem phản hồi gốc, phân công công việc và chuẩn bị nội dung xử lý. Bản xem trước chỉ được lưu khi bạn bấm Mở hồ sơ xử lý.'}
          </p>
        </div>
        <Button as={Link} to="/analytics?tab=pain" variant="ghost" size="sm" iconRight={ArrowRight}>Phân tích nguyên nhân</Button>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2" aria-label="Đang tải vấn đề từ phản hồi">
          {[0, 1].map((i) => <Skeleton as="div" key={i} className="h-64 rounded-surf bg-raised" />)}
        </div>
      ) : error ? (
        <GlassPanel className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="text-sm text-ink-mid">Chưa tải được các vấn đề từ phản hồi. Bạn có thể thử lại.</p>
          <Button variant="secondary" size="sm" icon={RotateCcw} onClick={() => setRevision((v) => v + 1)}>Tải lại vấn đề</Button>
        </GlassPanel>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-lo">
            <p>Toàn bộ dữ liệu trong kho hiện tại. {data?.counted != null && <>{fmtInt(data.counted)} phản hồi được tính. </>}
              {data?.asOf && <>Dữ liệu đến {fmtDate(data.asOf)}.</>}
            </p>
            {candidates.length > 0 && <Badge tone="neutral">{fmtInt(candidates.length)} vấn đề{watch ? ' để xem xét' : ' chưa có hồ sơ mở'}</Badge>}
          </div>
          {availableGroups.length > 1 && (
            <div className="mb-4">
              <ChipGroup label="Lọc vấn đề theo mảng hàng" value={activeGroup}
                onChange={(value) => { setGroup(value); setShowAll(false); }}
                options={[{ value: 'all', label: 'Mọi mảng hàng' }, ...availableGroups.map((g) => ({ value: g.key, label: g.label }))]} />
            </div>
          )}
          {candidates.length === 0 ? (
            <GlassPanel className="p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <Search size={22} className="shrink-0 text-accent-hi" aria-hidden="true" />
                <div>
                  <h3 className="font-semibold text-ink-hi">{points.length ? 'Các vấn đề đã có hồ sơ đang mở' : 'Chưa đủ bằng chứng để đề xuất vấn đề cụ thể'}</h3>
                  <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-mid">
                    {points.length ? 'Tiếp tục cập nhật người phụ trách và tiến độ trong các hồ sơ phía trên.' : 'Xem các phản hồi đã thu thập hoặc bổ sung đánh giá mới của shop. Khi đủ dữ liệu, các vấn đề lặp lại sẽ xuất hiện tại đây.'}
                  </p>
                  <Button as={Link} to="/feedbacks" variant="secondary" size="sm" className="mt-4">Xem phản hồi của shop</Button>
                </div>
              </div>
            </GlassPanel>
          ) : (
            <>
              <ul className="grid list-none gap-4 md:grid-cols-2">
                {shown.map((point) => {
                  const example = point.examples?.[0];
                  return (
                    <GlassPanel as="li" key={point.key} tone="strong" className="flex min-w-0 flex-col p-5 sm:p-6">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge tone="accent">{point.groupLabel}</Badge>
                        <span className="text-xs text-ink-lo">{watch ? 'Theo dõi chủ động' : 'Gợi ý xử lý'}</span>
                      </div>
                      <h3 className="mt-3 text-heading font-semibold leading-snug text-ink-hi">“{point.phrase}”</h3>
                      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-mid">
                        <span className="inline-flex items-center gap-1.5"><MessagesSquare size={15} aria-hidden="true" /><strong className="tabular-nums text-ink-hi">{fmtInt(point.customers)}</strong> khách nhắc</span>
                        <span>{fmtInt(point.count)} phản hồi</span>
                        {point.verified > 0 && <span>{fmtInt(point.verified)} có chứng từ</span>}
                      </p>
                      {example && (
                        <figure className="my-4 border-y border-line-soft py-3">
                          <blockquote className="line-clamp-3 break-words text-sm leading-relaxed text-ink-hi">{example.text}</blockquote>
                          <figcaption className="mt-2 text-xs leading-relaxed text-ink-lo">
                            {[example.productName, example.source, example.timestamp && fmtDate(example.timestamp)].filter(Boolean).join(', ')}
                          </figcaption>
                        </figure>
                      )}
                      <div className="mt-auto pt-3">
                        <p className="text-xs text-ink-mid">{point.owner ? `Bộ phận đề xuất: ${point.owner}` : 'Phân công người phụ trách trong bản xem trước.'}</p>
                        {point.causeLabel && <p className="mt-1 text-xs text-ink-lo">Nhóm nguyên nhân được gán: {point.causeLabel}</p>}
                        <Button as={Link} to={`/cases?key=${encodeURIComponent(point.key)}`} variant="secondary" size="sm" icon={FileSearch} className="mt-4">Xem trước hồ sơ</Button>
                      </div>
                    </GlassPanel>
                  );
                })}
              </ul>
              {filtered.length > 6 && <Button variant="ghost" className="mt-4" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Thu gọn danh sách' : `Xem thêm ${fmtInt(filtered.length - shown.length)} vấn đề`}</Button>}
            </>
          )}
        </>
      )}
    </section>
  );
}
