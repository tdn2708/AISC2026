/** Giá trị đơn đối soát và thay đổi quan sát sau khi thực hiện. */
const DAY = 86400000;
const { modelCodeOf } = require('./product_group');

function avgOrderValue(transactions = []) {
  let sum = 0;
  let n = 0;
  for (const t of transactions) {
    const a = Number(t.amount);
    if (Number.isFinite(a) && a > 0) { sum += a; n += 1; }
  }
  return n ? Math.round(sum / n) : null;
}

/**
 * Giá trị đơn trung bình THEO MÃ MÁY từ sổ giao dịch (B4):
 * khi shop có đơn hàng gắn mã máy, tiền rủi ro của từng cảnh báo dùng đơn giá thật
 * của đúng mã máy đó thay vì lấy bình quân cả shop (vốn lệch lớn giữa máy sấy và bếp từ đôi).
 */
function avgOrderValueByModel(transactions = []) {
  const agg = new Map();
  for (const t of transactions || []) {
    const a = Number(t?.amount);
    if (!Number.isFinite(a) || a <= 0) continue;
    const codes = new Set();
    const topMc = t.modelCode || modelCodeOf(t.productName);
    if (topMc) codes.add(topMc);
    if (Array.isArray(t.lines)) {
      for (const l of t.lines) {
        const lmc = l?.modelCode || modelCodeOf(l?.productName);
        if (lmc) codes.add(lmc);
      }
    }
    for (const mc of codes) {
      const cur = agg.get(mc) || { sum: 0, n: 0 };
      cur.sum += a;
      cur.n += 1;
      agg.set(mc, cur);
    }
  }
  const out = new Map();
  for (const [mc, { sum, n }] of agg.entries()) {
    if (n > 0) out.set(mc, Math.round(sum / n));
  }
  return out;
}

function computeValue({ recs = [], decisions = [], items = [], transactions = [], liveSessions = [], orderRows, now = new Date(), windowDays = 30 } = {}) {
  const since = new Date(now).getTime() - windowDays * DAY;
  const open = recs.filter((r) => !r.status || r.status === 'PROPOSED');
  const itemById = new Map(items.map((f) => [String(f._id), f]));
  const evidenceIds = new Set(open.flatMap((r) => (r.evidence?.reconciledIds || r.evidence?.evidenceIds || []).map(String)));
  const evidence = [...evidenceIds].map((id) => itemById.get(id));
  const { estimateRevenueAtRisk } = require('./evidence_profile');
  const exposure = estimateRevenueAtRisk(evidence, transactions);
  const { executionEffect } = require('./execution');
  let measured = 0;
  let improved = 0;
  let pending = 0;
  let awaitingExecution = 0;
  for (const d of decisions) {
    if (d.decision !== 'ACCEPTED') continue;
    if (!d.work?.completedAt) { awaitingExecution += 1; continue; }
    if (new Date(d.work.completedAt).getTime() < since) continue;
    const effect = executionEffect(items, d, now, orderRows);
    if (!effect || effect.status !== 'done' || !effect.enough) { pending += 1; continue; }
    measured += 1;
    if (effect.adjustedChange < 0) improved += 1;
  }
  // 3. Livestream trong kỳ
  let sessions = 0;
  let liveRevenue = 0;
  let liveOrders = 0;
  let lostFlagged = 0;
  let actionsDone = 0;
  for (const s of liveSessions) {
    const ref = new Date(s.endedAt || s.startedAt || s.createdAt || 0).getTime();
    if (!ref || ref < since || ref > +new Date(now) || s.platform === 'simulator' || s.simulated) continue;
    sessions += 1;
    liveRevenue += Number(s.summary?.revenue) || 0;
    liveOrders += Number(s.summary?.byIntent?.order ?? s.summary?.orders) || 0;
    lostFlagged += Number(s.summary?.lostRevenue) || 0;
    actionsDone += (s.actions || []).filter((a) => a.status === 'done').length;
  }

  return {
    windowDays,
    atRisk: {
      amount: exposure.measurable ? exposure.atRiskVnd : null,
      alerts: open.length,
      matchedOrders: exposure.matchedOrders,
      unmatched: exposure.unmatched,
      evidenceCount: evidence.length,
      orders: exposure.orders
    },
    saved: { measured, improved, pending, awaitingExecution },
    // orders: lượt chốt trên bình luận; revenue 0 mà có lượt chốt nghĩa là phiên chưa có giá trong danh mục
    live: { sessions, orders: liveOrders, revenue: Math.round(liveRevenue), lostFlagged: Math.round(lostFlagged), actionsDone }
  };
}

/** Đọc đủ dữ liệu của một kho rồi tính (dùng chung cho GET /api/value và bản tin Zalo sáng) */
async function valueForContext(db, ctx, { windowDays = 30, now = new Date(), productSales = [] } = {}) {
  const { detectAlertsCached, buildRecommendationsCached } = require('./work_items');
  const { findDecision } = require('./decision_match');
  const result = detectAlertsCached(ctx, {});
  const decisions = await db.collection('recommendation_log').find({}).toArray();
  const built = buildRecommendationsCached(ctx, {}, {}, result, decisions);
  const nowMs = new Date(now).getTime();
  const recs = built.recommendations.map((r) => ({ ...r, status: findDecision(r.alertId, decisions, nowMs)?.decision || 'PROPOSED' }));
  const since = new Date(nowMs - windowDays * DAY);
  const liveSessions = await db.collection('live_sessions')
    .find({ platform: { $ne: 'simulator' }, simulated: { $ne: true }, $or: [{ endedAt: { $gte: since } }, { startedAt: { $gte: since } }] }, { projection: { summary: 1, actions: 1, startedAt: 1, endedAt: 1, createdAt: 1 } })
    .limit(200).toArray();
  const orderRows = await require('./execution').loadOrderWindows(db, decisions.filter((d) => +new Date(d.work?.completedAt) >= +since));
  return computeValue({ recs, decisions, orderRows, items: ctx.items, transactions: ctx.transactions, liveSessions, productSales, now, windowDays });
}

/** Ảnh chụp sản phẩm cần cho tác động kinh doanh: mọi lần chụp 60 ngày gần nhất + lần chụp mới nhất của từng sản phẩm */
async function loadSnapshots(db, now = new Date()) {
  const since = new Date(new Date(now).getTime() - 60 * DAY);
  const proj = { _id: 0, productId: 1, name: 1, price: 1, quantitySold: 1, reviewCount: 1, ratingAverage: 1, query: 1, snapshotAt: 1 };
  const [recent, latest] = await Promise.all([
    db.collection('products').find({ snapshotAt: { $gte: since } }, { projection: proj }).toArray(),
    db.collection('products').aggregate([
      { $match: { snapshotAt: { $lt: since } } },
      { $sort: { snapshotAt: -1 } },
      { $group: { _id: '$productId', doc: { $first: '$$ROOT' } } },
      { $replaceRoot: { newRoot: '$doc' } },
      { $project: proj }
    ]).toArray()
  ]);
  return [...latest, ...recent];
}

const impactMemo = new Map();
const IMPACT_TTL_MS = 10 * 60 * 1000;
/**
 * Tác động kinh doanh của một kho thật (services/business_impact.js). Kho riêng của shop được
 * so với sản phẩm cùng loại trong kho thật dùng chung (mức chung thị trường).
 * @param {{ peerDb?: import('mongodb').Db, peerCtx?: object }} opts
 */
async function impactForContext(db, ctx, { peerDb = null, peerCtx = null, now = new Date() } = {}) {
  const { computeImpact } = require('./business_impact');
  const snapCount = await db.collection('products').estimatedDocumentCount();
  const key = `${ctx.computedAt}|${ctx.patchedAt || 0}|${snapCount}|${peerCtx?.computedAt || ''}`;
  const hit = impactMemo.get(db.databaseName);
  if (hit && hit.key === key && Date.now() - hit.at < IMPACT_TTL_MS) return hit.body;
  const [snapshots, peerSnapshots] = await Promise.all([
    loadSnapshots(db, now),
    peerDb && peerCtx ? loadSnapshots(peerDb, now) : Promise.resolve([])
  ]);
  const body = computeImpact({
    items: ctx.items,
    snapshots,
    transactions: ctx.transactions,
    peerItems: peerDb && peerCtx ? peerCtx.items : [],
    peerSnapshots,
    now
  });
  if (impactMemo.size > 20) impactMemo.clear();
  impactMemo.set(db.databaseName, { key, at: Date.now(), body });
  return body;
}

module.exports = { computeValue, avgOrderValue, avgOrderValueByModel, valueForContext, impactForContext, loadSnapshots };
