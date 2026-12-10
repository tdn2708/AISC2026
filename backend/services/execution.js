const { decisionEffect } = require('./insights');

const DAY = 86400000;
const { linesOfOrder, hasReturn } = require('./order_insights');
const { modelCodeOf } = require('./product_group');

function orderEffect(decision, now, orders) {
  const [, type, model] = decision.alertId.split('|');
  if (!orders || model.startsWith('SALE_')) return null;
  const at = new Date(decision.work.completedAt).getTime();
  const afterEnd = at + 7 * DAY;
  const returning = type === 'RETURN_HIGH';
  const before = { n: 0, hits: 0 };
  const after = { n: 0, hits: 0 };
  for (const row of orders) {
    if (row.time < at - 7 * DAY || row.time >= afterEnd || row.time > +now || row.model !== model || (returning && row.cancelled)) continue;
    const sample = row.time < at ? before : after;
    sample.n += 1;
    if (returning ? row.returned : row.cancelled) sample.hits += 1;
  }
  for (const sample of [before, after]) sample.rate = sample.n ? sample.hits / sample.n : null;
  const change = before.rate == null || after.rate == null ? null : after.rate - before.rate;
  return { source: returning ? 'Tỉ lệ trả trên dòng đơn không hủy' : 'Tỉ lệ hủy trên dòng đơn',
    unit: 'dòng đơn', before, after, change, adjustedChange: change, enough: before.n >= 30 && after.n >= 30,
    status: +now < afterEnd ? 'pending' : 'done', daysLeft: Math.max(0, Math.ceil((afterEnd - now) / DAY)) };
}

async function loadOrderWindows(db, decisions) {
  const targets = decisions.filter((d) => d.work?.completedAt && d.alertId?.startsWith('Orders|') && !d.alertId.split('|')[2]?.startsWith('SALE_'));
  if (!targets.length) return [];
  const times = targets.map((d) => +new Date(d.work.completedAt)).filter(Number.isFinite).sort((a, b) => a - b);
  const windows = [];
  for (const at of times) {
    const start = new Date(at - 7 * DAY);
    const end = new Date(at + 7 * DAY);
    const last = windows[windows.length - 1]?.orderedAt;
    if (last && start <= last.$lt) last.$lt = end;
    else windows.push({ orderedAt: { $gte: start, $lt: end } });
  }
  if (!windows.length) return [];
  const projection = { _id: 0, orderedAt: 1, orderId: 1, productName: 1, modelCode: 1, lines: 1, returnStatus: 1, returnQty: 1 };
  const models = new Set(targets.map((d) => d.alertId.split('|')[2]));
  const cancelledIds = new Set();
  const rows = [];
  function append(doc, cancelled) {
    for (const line of linesOfOrder(doc)) {
      const model = line.modelCode || modelCodeOf(line.productName) || line.productName;
      if (models.has(model)) rows.push({ time: +new Date(doc.orderedAt), cancelled, returned: hasReturn(doc, line), model });
    }
  }
  const dates = (name) => db.collection(name).find({ $or: windows }, { projection }).batchSize(256);
  for await (const doc of dates('order_cancellations')) {
    if (doc.orderId != null && doc.orderId !== '') cancelledIds.add(String(doc.orderId));
    append(doc, true);
  }
  for await (const doc of dates('transactions')) {
    if (doc.orderId == null || !cancelledIds.has(String(doc.orderId))) append(doc, false);
  }
  return rows;
}

function executionEffect(items, decision, now, orders) {
  if (!decision.work?.completedAt || !decision.work?.proof) return null;
  if (String(decision.alertId).startsWith('Orders|')) return orderEffect(decision, now, orders);
  const region = String(decision.alertId).split('|')[3];
  const scope = region && region !== '*' ? items.filter((f) => f.region === region) : items;
  return decisionEffect(scope, { ...decision, at: decision.work.completedAt }, now, 7, 7);
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function field(value, max) {
  return typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
}

async function updateExecution(db, input, actor, now = new Date()) {
  const alertId = field(input.alertId, 1024);
  if (!alertId) fail(400, 'Thiếu mã cảnh báo.');
  const log = db.collection('recommendation_log');
  const filter = { alertId, decision: 'ACCEPTED' };
  let update;
  if (input.action === 'assign') {
    const owner = field(input.owner, 100);
    const step = field(input.step, 500);
    const due = field(input.due, 10);
    const timestamp = Date.parse(due + 'T00:00:00Z');
    const today = new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10);
    if (!owner || !step || !/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(timestamp)
      || new Date(timestamp).toISOString().slice(0, 10) !== due || due < today) fail(400, 'Cần người phụ trách, việc cụ thể và hạn hợp lệ từ hôm nay.');
    filter.work = { $exists: false };
    update = { work: { owner, step, due, assignedAt: now, assignedBy: actor } };
  } else if (input.action === 'complete') {
    const proof = field(input.proof, 1000);
    if (!proof) fail(400, 'Cần ghi kết quả thực hiện hoặc mã chứng từ.');
    filter['work.assignedAt'] = { $exists: true };
    filter['work.completedAt'] = { $exists: false };
    update = { 'work.completedAt': now, 'work.completedBy': actor, 'work.proof': proof,
      followUpAt: new Date(now.getTime() + 7 * 86400000) };
  } else fail(400, 'Thao tác không hợp lệ.');
  const result = await log.updateOne(filter, { $set: update });
  if (!result.matchedCount) fail(409, 'Trạng thái công việc đã thay đổi. Tải lại nhật ký để kiểm tra.');
  return (await log.findOne({ alertId })).work;
}

module.exports = { executionEffect, updateExecution, loadOrderWindows };
