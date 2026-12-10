import React, { useState } from 'react';
import axios from 'axios';
import { Button } from './ui';
import { fmtDateTime } from '../lib/format';

export default function ExecutionForm({ decision, onSaved }) {
  const { work, alertId } = decision;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (decision.decision !== 'ACCEPTED') return decision.reason || '—';

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      const response = await axios.post('/decisions/work', { alertId, action: work ? 'complete' : 'assign', ...fields });
      onSaved(response.data.work);
      setOpen(false);
    } catch (err) {
      setError(err.response?.data?.error || 'Chưa lưu được. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }
  const inputClass = 'block w-full rounded-ctrl border border-line bg-surface p-2 text-sm text-ink-hi';
  return (
    <div className="min-w-48 max-w-sm space-y-2 whitespace-normal">
      {work && <><p className="font-medium text-ink-hi">{work.step}</p><p>{work.owner} · Hạn {work.due}</p></>}
      {work?.completedAt ? <><p className="text-ok">Hoàn thành · {fmtDateTime(work.completedAt)}</p><p>{work.completedBy} · {work.proof}</p></> : (
        <>
          <Button onClick={() => setOpen(!open)}>{open ? 'Đóng' : work ? 'Ghi kết quả thực hiện' : 'Giao việc'}</Button>
          {open && <form className="space-y-2" onSubmit={submit}>
            {work
              ? <label>Kết quả hoặc mã chứng từ<textarea name="proof" required maxLength={1000} className={inputClass} /></label>
              : <>
                <label>Người phụ trách<input name="owner" required maxLength={100} className={inputClass} /></label>
                <label>Việc cần làm<textarea name="step" required maxLength={500} defaultValue={decision.step || ''} className={inputClass} /></label>
                <label>Hạn hoàn thành<input name="due" type="date" required className={inputClass} /></label>
              </>}
            <Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : work ? 'Xác nhận hoàn thành' : 'Xác nhận giao việc'}</Button>
          </form>}
          {error && <p role="alert" className="text-crit">{error}</p>}
        </>
      )}
    </div>
  );
}
