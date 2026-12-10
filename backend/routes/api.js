const express = require('express');
const router = express.Router();

const { scrapeShopeeReviews } = require('../services/scraper');
const { classifyByRulesFallback } = require('../services/ai_analyzer');
const { findDecision } = require('../services/decision_match');
const { getContext, invalidate, isRefreshing, patchServing, applyFilters, scopeTransactions, ctxNow, cadenceOf, healthNow, timeBounds, applyHumanLabels, applyReviewLabel } = require('../services/analysis_context');
const workItems = require('../services/work_items');
const { detectAlertsCached, buildRecommendationsCached, painPointsFor, buildInboxItems, recordDecision } = workItems;
const { rateLimit } = require('../services/rate_limit');
// Các API tốn lượt mô hình ngôn ngữ (dùng chung 500 lượt Gemini mỗi ngày)
const llmLimit = rateLimit({ max: 12, windowMs: 60 * 1000, name: 'trợ lý' });
const importLimit = rateLimit({ max: 60, windowMs: 60 * 1000, name: 'nạp file' });
const collectLimit = rateLimit({ max: 3, windowMs: 10 * 60 * 1000, name: 'thu thập' });
// Cả danh sách phản hồi (xuất CSV, khoảng 11 MB trên kho demo): đường GET nặng nhất
const exportLimit = rateLimit({ max: 6, windowMs: 60 * 1000, name: 'xuất toàn bộ phản hồi' });
const trustLayer = require('../services/trust_layer');
const alertEngine = require('../services/alert_engine');
const metrics = require('../services/metrics');
const playbook = require('../services/playbook');
const taxonomy = require('../services/taxonomy');
const { buildFeedbackDocs, saveFeedbacks, shownName } = require('../services/ingest');
const normalizer = require('../services/normalizer');
const visobert = require('../services/visobert_client');
const insights = require('../services/insights');
const { labelReviews } = require('../services/label_cascade');

/** Bọc handler async để lỗi không làm treo request */
const wrap = (fn) => (req, res) => {
  Promise.resolve(fn(req, res)).catch((err) => {
    // Lỗi do đầu vào (err.status 4xx) không phải lỗi máy chủ
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(`[API] ${req.method} ${req.path}:`, err.message);
    if (res.headersSent) return;
    // Lỗi máy chủ: ghi chi tiết vào log, không trả nguyên thông báo (có thể lộ tên kho, đường dẫn, câu truy vấn)
    res.status(status).json({ error: status === 500 ? 'Lỗi máy chủ, vui lòng thử lại sau.' : err.message, ...(err.code === 'plan_required' ? { code: err.code } : {}) });
  });
};

/**
 * Độ dài tối đa một phản hồi đưa vào phân tích. Khớp với trần của
 * nlp_service (/explain nhận tối đa 2000 ký tự); dài hơn thì mô hình từ chối
 * và màn hình trình diễn lặng lẽ rơi về lớp luật mà không nói vì sao.
 */
const MAX_TEXT_CHARS = 2000;

/** Văn bản người dùng gửi lên: chỉ nhận chuỗi, đưa về NFC, bỏ khoảng trắng hai đầu */
function readText(v) {
  if (typeof v !== 'string') return null;
  const t = normalizer.canonicalize(v).trim();
  return t || null;
}

/** Số nguyên trong [min, max]; thiếu hoặc sai thì lấy mặc định */
function clampInt(v, def, min, max) {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

/** Chỉ trả ra phần trust cần cho giao diện, bỏ các trường nội bộ nặng */
function publicItem(f) {
  return {
    _id: f._id,
    source: f.source,
    productName: f.productName,
    productType: f.productType || taxonomy.productTypeOf(f.productName) || null,
    region: f.region,
    author: shownName(f.author),
    originalText: f.originalText,
    timestamp: f.timestamp,
    rating: f.rating,
    category: f.category,
    categoryLabel: f.categoryLabel || taxonomy.categoryLabel(f.category),
    subCategory: f.subCategory,
    causeLabel: f.causeLabel || taxonomy.causeLabel(f.category, f.subCategory),
    rootCauses: Array.isArray(f.rootCauses) ? f.rootCauses : [],
    rootCauseLabels: Array.isArray(f.rootCauseLabels)
      ? f.rootCauseLabels
      : (Array.isArray(f.rootCauses) ? f.rootCauses.map((k) => taxonomy.rootCauseLabel(k)).filter(Boolean) : []),
    sentiment: f.sentiment,
    aiSummary: f.aiSummary,
    entities: f.entities || null,
    // Dữ kiện đối soát và nguồn gán nhãn — để giao diện nói được phản hồi này
    // đứng trên chứng từ gì, và ai đã xếp nó vào nhóm vấn đề
    verifiedPurchase: f.verifiedPurchase === true,
    hasOrder: Boolean(f.orderId),
    labelledBy: f.labelledBy || 'synthetic',
    // Mỉa mai và hàng chờ người duyệt (label_cascade.js); nhãn máy trước khi người sửa
    sarcasm: f.sarcasm || null,
    needsReview: Boolean(f.needsReview),
    machineLabel: f.machineLabel
      ? {
          sentiment: f.machineLabel.sentiment,
          category: f.machineLabel.category,
          subCategory: f.machineLabel.subCategory,
          labelledBy: f.machineLabel.labelledBy,
          categoryLabel: f.machineLabel.category && f.machineLabel.category !== 'Other' ? taxonomy.categoryLabel(f.machineLabel.category) : null
        }
      : null,
    trust: f.trust
      ? {
          tier: f.trust.tier,
          tierWeight: f.trust.tierWeight,
          weight: f.trust.weight,
          band: f.trust.band,
          bandLabelVi: f.trust.bandLabelVi,
          authenticityScore: f.trust.authenticityScore,
          triggeredSignals: f.trust.triggeredSignals || [],
          humanLabel: f.trust.humanLabel || null,
          lowInfo: Boolean(f.trust.lowInfo)
        }
      : null
  };
}

// ==================================================================
// PHẢN HỒI
// ==================================================================

/** Gấp tiếng Việt về không dấu, chữ thường (khớp foldVi ở giao diện) */
const foldVi = (v) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
// Chuỗi để tìm của mỗi phản hồi, tính một lần cho mỗi bản ngữ cảnh
const haystacks = new WeakMap();
const haystackOf = (f) => {
  let h = haystacks.get(f);
  if (h === undefined) {
    h = foldVi(`${f.originalText || ''} ${f.author || ''} ${f.productName || ''}`);
    haystacks.set(f, h);
  }
  return h;
};

/** Phản hồi đứng trên bằng chứng gì (khớp evidenceOf ở giao diện) */
function evidenceKind(f) {
  const t = f.trust || {};
  if (t.humanLabel) return 'human';
  if (f.verifiedPurchase === true || f.orderId || t.tier === 'P1' || t.tier === 'P2') return 'verified';
  return 'inferred';
}

/** Bản gọn cho trang Phân tích nguyên nhân: chỉ các trường trang đó dùng */
const slimItem = (f) => ({
  _id: f._id,
  timestamp: f.timestamp,
  source: f.source,
  productName: f.productName,
  productType: f.productType || taxonomy.productTypeOf(f.productName) || null,
  rating: f.rating ?? null,
  sentiment: f.sentiment,
  category: f.category,
  categoryLabel: f.categoryLabel || taxonomy.categoryLabel(f.category),
  subCategory: f.subCategory,
  causeLabel: f.causeLabel || taxonomy.causeLabel(f.category, f.subCategory),
  rootCauses: Array.isArray(f.rootCauses) ? f.rootCauses : [],
  rootCauseLabels: Array.isArray(f.rootCauseLabels)
    ? f.rootCauseLabels
    : (Array.isArray(f.rootCauses) ? f.rootCauses.map((k) => taxonomy.rootCauseLabel(k)).filter(Boolean) : []),
  originalText: f.originalText
});

/**
 * PHẢN HỒI — phân trang, tìm và lọc ở máy chủ.
 * Bản cũ trả cả kho mỗi lần (đo trên demo: 11 MB cho 14 nghìn phản hồi) để
 * trình duyệt tự cắt 10 dòng; trang Tổng quan, Phản hồi và Phân tích đều tải
 * nguyên khối đó.
 *   ?page&limit            một trang { items, total, page, pages, counts }
 *   ?q=                    tìm không phân biệt dấu trong nội dung, tác giả, sản phẩm
 *   ?sentiment= &evidence= lọc; `counts` đếm theo kết quả TÌM (trước khi lọc)
 *                          để các nút lọc hiện đúng số
 *   ?view=negative         bản gọn của phản hồi tiêu cực + mốc thời gian (trang Phân tích)
 *   không có page/limit    cả danh sách (chỉ còn dùng cho xuất CSV)
 */
const isFullList = (q) => q.limit == null && q.page == null && q.view !== 'negative';
router.get('/feedbacks', (req, res, next) => (isFullList(req.query) ? exportLimit(req, res, next) : next()), wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  let items = applyFilters(ctx.items, req.query, ctx.asOf);

  // Mặc định CHỈ trả phản hồi đã qua Trust Layer. Muốn xem cả phần bị
  // loại thì phải hỏi rõ (?include=all) — để không ai vô tình phân tích
  // trên dữ liệu chưa lọc.
  if (req.query.include !== 'all') {
    items = items.filter(metrics.isCountable);
  }

  if (req.query.view === 'negative') {
    // Mốc và nhịp CỦA CẢ KHO (không phải phản hồi mới nhất trong phạm vi lọc), để
    // "kỳ gần nhất" ở trang Phân tích trùng với trang Tổng quan khi lọc một sản phẩm
    return res.json({
      total: items.length,
      anchor: ctxNow(ctx).toISOString(),
      cadence: cadenceOf(ctx),
      items: items.filter((f) => f.sentiment === 'Negative').map(slimItem)
    });
  }

  if (req.query.limit == null && req.query.page == null) {
    return res.json(items.map(publicItem));
  }

  const q = foldVi(readText(req.query.q) || '').trim().slice(0, 120);
  const searched = q ? items.filter((f) => haystackOf(f).includes(q)) : items;
  const counts = { all: searched.length, counted: 0, sentiment: { Positive: 0, Neutral: 0, Negative: 0 }, evidence: { verified: 0, human: 0, inferred: 0 } };
  for (const f of searched) {
    if (counts.sentiment[f.sentiment] != null) counts.sentiment[f.sentiment] += 1;
    counts.evidence[evidenceKind(f)] += 1;
    if (metrics.isCountable(f)) counts.counted += 1;
  }
  const sentiment = counts.sentiment[req.query.sentiment] != null ? req.query.sentiment : null;
  const evidence = counts.evidence[req.query.evidence] != null ? req.query.evidence : null;
  const filtered = sentiment || evidence
    ? searched.filter((f) => (!sentiment || f.sentiment === sentiment) && (!evidence || evidenceKind(f) === evidence))
    : searched;

  const limit = clampInt(req.query.limit, 20, 1, 200);
  const pages = Math.max(1, Math.ceil(filtered.length / limit));
  const page = clampInt(req.query.page, 1, 1, pages);
  res.json({
    items: filtered.slice((page - 1) * limit, page * limit).map(publicItem),
    total: filtered.length,
    page,
    pages,
    limit,
    counts,
    refreshing: Boolean(ctx.refreshing)
  });
}));

router.get('/products', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const names = [...new Set(ctx.items.map((f) => f.productName).filter((p) => p && p.trim()))];
  res.json(names.sort());
}));

// ==================================================================
// CHỈ SỐ — mỗi thẻ kèm MẪU SỐ và ĐỘ PHỦ
// ==================================================================

/**
 * Thẻ chỉ số quét cả kho ba lượt (thẻ, so sánh hai kỳ, bằng chứng). Trang nào
 * cũng gọi /stats, nên nhớ kết quả theo đúng bản ngữ cảnh và bộ lọc; bản ngữ
 * cảnh đổi (computedAt) là tính lại. Hết hạn sau 5 phút để cửa sổ thời gian trượt.
 */
const ALERT_MEMO_TTL_MS = 5 * 60 * 1000;
const statsMemo = new Map();
router.get('/stats', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const memoKey = `${ctx.dbName}|${ctx.computedAt}|${ctx.refreshing ? 'stale' : 'ok'}|${ctx.patchedAt || 0}|${JSON.stringify([req.query.time, req.query.source, req.query.product, req.query.region])}`;
  const hit = statsMemo.get(memoKey);
  if (hit && Date.now() - hit.at < ALERT_MEMO_TTL_MS) {
    const h = healthNow(ctx);
    return res.json({
      ...hit.body,
      dataHealthScore: h ? h.dataHealthScore : hit.body.dataHealthScore,
      healthComponents: h ? h.components : hit.body.healthComponents,
      channelCoverage: h ? h.channelCoverage : hit.body.channelCoverage,
      lastSyncAt: h?.lastSyncAt ?? ctx.lastSyncAt ?? null,
      lastSyncSource: h?.lastSyncSource ?? ctx.lastSyncSource ?? null,
      ingestedAt: h?.lastSyncAt || ctx.ingestedAt
    });
  }
  const sendStats = res.json.bind(res);
  res.json = (body) => {
    if (statsMemo.size > 60) statsMemo.clear();
    statsMemo.set(memoKey, { at: Date.now(), body });
    return sendStats(body);
  };
  const items = applyFilters(ctx.items, req.query, ctx.asOf);

  // Mẫu số WCR: giao dịch CÙNG phạm vi lọc (thời gian, sản phẩm, vùng) với phản hồi
  const scopedTxns = scopeTransactions(ctx.transactions, req.query, ctx.asOf);
  const cadence = cadenceOf(ctx);
  const cards = metrics.buildMetricCards(items, scopedTxns.length, ctxNow(ctx), cadence);
  const health = healthNow(ctx);

  res.json({
    ...cards,
    // So sánh hai kỳ liền nhau, để thẻ chỉ số nói được "đang tốt lên hay
    // xấu đi" thay vì chỉ đưa ra một con số trần trụi.
    comparison: metrics.periodComparison(items, scopedTxns, ctxNow(ctx), cadence.windowDays),
    // Nhịp phân tích của kho: giao diện ghi đúng "6 tháng gần nhất" thay vì viết cứng "7 ngày"
    cadence,
    dataHealthScore: health.dataHealthScore,
    // Thành phần bằng chứng của từng thẻ: đối soát được / người duyệt / suy luận
    evidence: metrics.buildEvidence(items, ctxNow(ctx), 5, cadence.windowDays),
    healthComponents: health.components,
    channelCoverage: health.channelCoverage,
    // Giữ các khóa cũ để giao diện chưa nâng cấp không vỡ
    totalComplaints: items.filter((f) => metrics.isCountable(f) && metrics.isComplaint(f)).length,
    complaintRate: cards.weightedComplaintRate.display,
    computedAt: ctx.computedAt,
    // Kho đang xem và mốc thời gian của nó: kho thật tính theo đánh giá mới nhất
    // (asOf), giao diện phải ghi rõ "dữ liệu đến ngày…" thay vì ngầm hiểu là hôm nay
    workspace: req.workspace,
    asOf: ctx.asOf,
    halfLifeDays: ctx.halfLifeDays,
    lastSyncAt: health.lastSyncAt ?? ctx.lastSyncAt ?? null,
    lastSyncSource: health.lastSyncSource ?? ctx.lastSyncSource ?? null,
    ingestedAt: health.lastSyncAt || ctx.ingestedAt
  });
}));

router.get('/categories', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const items = applyFilters(ctx.items, req.query, ctx.asOf).filter(metrics.isCountable);

  const colorMap = {
    Delivery: 'var(--accent-blue)',
    ProductQuality: 'var(--accent-purple)',
    CustomerService: 'var(--accent-cyan)',
    Payment: 'var(--accent-indigo)',
    TechnicalApp: '#f59e0b',
    ReturnRefund: '#ef4444',
    PricePromotion: '#14b8a6',
    Other: '#94a3b8'
  };

  const agg = new Map();
  for (const f of items) {
    const key = f.category || 'Other';
    if (!agg.has(key)) agg.set(key, { count: 0, weight: 0 });
    const e = agg.get(key);
    e.count += 1;
    e.weight += f.trust.weight;
  }

  const data = [...agg.entries()]
    .map(([key, v]) => ({
      key,
      name: taxonomy.categoryLabel(key),
      value: v.count,
      weightedValue: Number(v.weight.toFixed(2)),
      fill: colorMap[key] || colorMap.Other
    }))
    .sort((a, b) => b.value - a.value);

  res.json(data);
}));

/** Bóc tách nguyên nhân cốt lõi trong một danh mục (Level 1 -> Level 2 -> Level 3) */
router.get('/root-causes', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const items = applyFilters(ctx.items, req.query, ctx.asOf).filter(metrics.isCountable);
  const category = req.query.category;

  const scope = category
    ? items.filter((f) => f.category === category)
    : items;

  const agg = new Map();
  const rootGlobal = new Map();

  const bumpRoot = (bucket, f, rk, info) => {
    if (!bucket.has(rk)) {
      bucket.set(rk, {
        key: rk,
        label: info.label,
        parentCategory: info.parentCategory,
        parentCause: info.parentCause,
        count: 0,
        products: new Map(),
        productTypes: new Map(),
        examples: []
      });
    }
    const r = bucket.get(rk);
    r.count += 1;
    if (f.productName) r.products.set(f.productName, (r.products.get(f.productName) || 0) + 1);
    const pt = f.productType || taxonomy.productTypeOf(f.productName);
    if (pt) r.productTypes.set(pt, (r.productTypes.get(pt) || 0) + 1);
    if (f.originalText && r.examples.length < 3) {
      r.examples.push({
        id: String(f._id),
        text: f.originalText,
        productName: f.productName || null,
        productType: pt || null,
        source: f.source || null,
        rating: f.rating ?? null,
        timestamp: f.timestamp || null
      });
    }
  };

  const formatRoots = (bucket, denom) => [...bucket.values()]
    .map((r) => ({
      key: r.key,
      label: r.label,
      parentCategory: r.parentCategory,
      parentCause: r.parentCause,
      count: r.count,
      share: denom ? Number(((r.count / denom) * 100).toFixed(1)) : 0,
      byProduct: [...r.products.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count })),
      byProductType: [...r.productTypes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count })),
      examples: r.examples
    }))
    .sort((a, b) => b.count - a.count);

  for (const f of scope) {
    if (!f.subCategory) continue;
    const key = `${f.category}||${f.subCategory}`;
    if (!agg.has(key)) {
      agg.set(key, {
        category: f.category,
        categoryLabel: f.categoryLabel,
        cause: f.subCategory,
        causeLabel: f.causeLabel,
        count: 0,
        roots: new Map()
      });
    }
    const row = agg.get(key);
    row.count += 1;
    for (const rk of Array.isArray(f.rootCauses) ? f.rootCauses : []) {
      const info = taxonomy.rootCauseInfo(rk);
      if (!info) continue;
      bumpRoot(row.roots, f, info.key, info);
      bumpRoot(rootGlobal, f, info.key, info);
    }
  }

  const total = [...agg.values()].reduce((s, v) => s + v.count, 0);
  const data = [...agg.values()]
    .map((v) => ({
      category: v.category,
      categoryLabel: v.categoryLabel,
      cause: v.cause,
      causeLabel: v.causeLabel,
      count: v.count,
      share: total ? Number(((v.count / total) * 100).toFixed(1)) : 0,
      rootCauses: formatRoots(v.roots, v.count)
    }))
    .sort((a, b) => b.count - a.count);

  res.json({ total, causes: data, rootCauses: formatRoots(rootGlobal, total) });
}));

router.get('/sentiment', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const items = applyFilters(ctx.items, req.query, ctx.asOf).filter(metrics.isCountable);

  const colorMap = {
    Negative: 'var(--risk-critical)',
    Neutral: 'var(--risk-medium)',
    Positive: 'var(--risk-low)'
  };
  const labelMap = { Negative: 'Tiêu cực', Neutral: 'Trung tính', Positive: 'Tích cực' };

  const agg = new Map();
  for (const f of items) {
    const key = f.sentiment || 'Neutral';
    agg.set(key, (agg.get(key) || 0) + 1);
  }

  res.json(
    [...agg.entries()].map(([key, value]) => ({
      key,
      name: labelMap[key] || key,
      value,
      fill: colorMap[key] || '#94a3b8'
    }))
  );
}));

router.get('/trend', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const items = applyFilters(ctx.items, req.query, ctx.asOf);
  // Có trần: ?buckets=1e9 từng bắt máy chủ cấp phát một tỉ ô thời gian
  // Khung biểu đồ: có bộ lọc thời gian thì đúng khoảng lọc; không thì theo nhịp
  // của kho (kho dày 28 ngày, kho thưa giãn ra để biểu đồ không trống)
  const cad = cadenceOf(ctx);
  const b = timeBounds(Array.isArray(req.query.time) ? req.query.time[0] : req.query.time, ctxNow(ctx));
  let end = ctxNow(ctx);
  let defSpan = cad.trendSpanDays || 28;
  if (b) {
    const endMs = b.end != null ? Math.min(b.end, end.getTime()) : end.getTime();
    end = new Date(endMs);
    defSpan = Math.max(1, Math.ceil((endMs - b.start) / 86400000));
  }
  const spanDays = clampInt(req.query.spanDays, defSpan, 1, 3650);
  // Mỗi ô ít nhất một ngày, để nhãn ngày không trùng nhau
  const buckets = Math.min(clampInt(req.query.buckets, cad.trendBuckets || 14, 1, 366), spanDays);
  res.json(metrics.weightedTimeSeries(items, buckets, end, spanDays));
}));

/**
 * Khối dữ liệu cho trang Bảng số liệu (services/bi_cube.js): mỗi phản hồi được
 * tính là một hàng số nguyên, trình duyệt tự lọc chéo. Không theo bộ lọc của
 * trang khác; nhớ theo bản ngữ cảnh, đổi bản là tính lại.
 */
const { buildCube } = require('../services/bi_cube');
const cubeMemo = new Map();
router.get('/bi/cube', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const key = `${ctx.dbName}|${ctx.computedAt}|${ctx.patchedAt || 0}`;
  let body = cubeMemo.get(ctx.dbName);
  if (!body || body.key !== key) {
    body = {
      key,
      data: buildCube(ctx.items, {
        asOf: ctxNow(ctx),
        evidenceKind,
        isCountable: metrics.isCountable,
        categoryLabel: taxonomy.categoryLabel,
        causeLabel: taxonomy.causeLabel
      })
    };
    cubeMemo.set(ctx.dbName, body);
  }
  res.json({ ...body.data, workspace: req.workspace, refreshing: Boolean(ctx.refreshing) });
}));

// ==================================================================
// TRUST LAYER
// ==================================================================

/** Phễu dữ liệu + Chỉ số Sức khỏe Dữ liệu */
router.get('/trust/health', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const health = healthNow(ctx);
  res.json({
    ...health,
    workspace: req.workspace,
    asOf: ctx.asOf,
    halfLifeDays: ctx.halfLifeDays,
    ingestedAt: health.lastSyncAt || ctx.ingestedAt,
    provenanceTiers: trustLayer.PROVENANCE_TIERS,
    tierBreakdown: ['P1', 'P2', 'P3', 'P4', 'P5'].map((tier) => ({
      tier,
      label: trustLayer.PROVENANCE_TIERS[tier].label,
      weight: trustLayer.PROVENANCE_TIERS[tier].weight,
      reconciliation: trustLayer.PROVENANCE_TIERS[tier].reconciliation,
      count: ctx.items.filter((f) => f.trust && f.trust.tier === tier).length
    })),
    humanLabelCount: ctx.humanLabelCount,
    // Số phản hồi thực sự góp vào chỉ số (trọng số > 0): khớp con số trên mọi
    // trang; khác validForAnalysis ở phần phản hồi quá cũ, trọng số về 0
    countedForMetrics: ctx.items.filter(metrics.isCountable).length,
    // Các phần của phép trừ trên sổ đối chiếu, tách đúng theo trọng số
    ledger: metrics.ledgerSplit(ctx.items),
    dictionarySize: normalizer.DICTIONARY_SIZE,
    computedAt: ctx.computedAt
  });
}));

/** Các cụm trùng lặp gần bị đánh dấu nghi vấn, kèm phản hồi thành viên */
router.get('/trust/clusters', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const byId = new Map(ctx.items.map((f) => [String(f._id), f]));

  res.json(
    ctx.clusters.map((c) => ({
      clusterId: c.clusterId,
      size: c.size,
      avgSimilarity: Number(c.avgSimilarity.toFixed(3)),
      spanMinutes: c.spanMinutes,
      densityPerHour: c.densityPerHour,
      productName: c.productName,
      sampleText: c.sampleText,
      members: c.memberIds
        .map((id) => byId.get(String(id)))
        .filter(Boolean)
        .map(publicItem)
    }))
  );
}));

/** Các đợt đột biến thời gian đã phát hiện */

/**
 * Hàng đợi kiểm duyệt, sắp theo ĐỘ BẤT ĐỊNH của mô hình (entropy cao
 * nhất lên trước) thay vì theo thời gian — tối đa hóa lượng thông tin
 * thu được trên mỗi thao tác của người dùng.
 */
router.get('/trust/queue', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const limit = clampInt(req.query.limit, 50, 1, 1000);
  res.json(trustLayer.buildReviewQueue(ctx.items, limit).map((q) => ({ ...q, author: shownName(q.author) })));
}));

/**
 * TRẠNG THÁI CHO THANH ĐIỀU HƯỚNG
 * ------------------------------------------------------------------
 * Thanh bên hiện là 260px chiều rộng không mang một thông tin nào — nó
 * chỉ là một danh sách liên kết. Trong một sản phẩm giám sát, thanh
 * điều hướng nên đồng thời là một mặt đồng hồ: bao nhiêu cảnh báo đang
 * mở, hàng đợi kiểm duyệt còn bao nhiêu, dữ liệu tươi tới đâu.
 *
 * Đây là một endpoint riêng và rất nhẹ, cố ý KHÔNG để thanh bên gọi
 * thẳng /alerts hay /trust/queue — hai endpoint đó trả về toàn bộ nội
 * dung kèm bằng chứng, tốn băng thông gấp nhiều lần, mà thanh bên chỉ
 * cần đúng mấy con số đếm.
 */
router.get('/nav/status', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const { alerts } = detectAlertsCached(ctx, {});

  const queue = trustLayer.buildReviewQueue(ctx.items, 500);
  const queueCount = Array.isArray(queue) ? queue.length : (queue?.items?.length ?? 0);

  // Huy hiệu trên thanh bên đếm việc CẦN QUYẾT, khớp với mục "Đang chờ"
  // của trang Cảnh báo — cảnh báo đã chấp nhận/bỏ qua không còn là việc chờ
  const decisions = await req.db.collection('recommendation_log').find({}, { projection: { alertId: 1, at: 1 } }).toArray();
  // Khớp theo phạm vi cảnh báo trong cửa sổ theo dõi lại, để quyết định không mất khi sang ngày mới
  const nowMs = Date.now();
  const pending = alerts.filter((a) => !findDecision(a.id, decisions, nowMs));

  res.json({
    openAlerts: pending.length,
    totalAlerts: alerts.length,
    criticalAlerts: pending.filter((a) => a.severity === 'Critical' || a.severity === 'High').length,
    reviewQueue: queueCount,
    dataHealth: healthNow(ctx)?.dataHealthScore ?? null,
    validFeedbacks: ctx.items.filter((f) => f.trust && f.trust.weight > 0).length,
    computedAt: ctx.computedAt,
    // Vừa có thao tác ghi: số liệu đang được tính lại ở nền, giao diện báo và tự tải lại khi xong
    refreshing: isRefreshing(req.db)
  });
}));

/**
 * HỘP VIỆC HÔM NAY — các việc cần người làm, gộp từ mọi nguồn trừ cảnh báo
 * (trang Tổng quan đã có cảnh báo kèm trạng thái quyết định, tự ghép vào).
 * Mỗi việc: mức độ, việc gì, vì sao, và chỗ để làm.
 *   - Phiên đang live: việc khẩn trợ lý đang gợi ý
 *   - Đơn chốt từ live chưa lên đơn, khiếu nại từ live chưa đưa vào hệ thống
 *   - Phản hồi chờ người duyệt (nghi ngờ ảo, AI chưa chắc nhãn)
 *   - Kho thật lâu chưa thu thập thêm
 */
router.get('/inbox', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  res.json({ items: await buildInboxItems(req.db, req.wsKey || req.workspace, ctx) });
}));

/**
 * Người dùng xác nhận hoặc sửa nhãn. Mỗi nhãn được nạp vào tập huấn
 * luyện — đây là vòng lặp học chủ động, không phải một nút bấm trang trí.
 */
router.post('/trust/label', wrap(async (req, res) => {
  const { feedbackId, label, by } = req.body;
  const allowed = ['valid', 'spam', 'inauthentic'];
  if (typeof feedbackId !== 'string' || !feedbackId || !allowed.includes(label)) {
    return res.status(400).json({
      error: `Cần feedbackId và label thuộc: ${allowed.join(', ')}`
    });
  }
  // Chỉ ghi nhãn cho phản hồi có thật: trước đây mã bất kỳ cũng được lưu thành nhãn rác
  if (!ObjectId.isValid(feedbackId) || !(await req.db.collection('feedbacks').findOne({ _id: new ObjectId(feedbackId) }, { projection: { _id: 1 } }))) {
    return res.status(404).json({ error: 'Không tìm thấy phản hồi' });
  }
  const reviewer = typeof by === 'string' && by.trim() ? by.trim().slice(0, 80) : 'admin';

  await req.db.collection('review_labels').updateOne(
    { feedbackId: String(feedbackId) },
    { $set: { feedbackId: String(feedbackId), label, by: reviewer, at: new Date() } },
    { upsert: true }
  );

  invalidate(req.db);
  // Thấy kết quả ngay trên bản đang phục vụ; bản tính lại đầy đủ chạy ở nền
  patchServing(req.db, (ctx) => {
    const item = ctx.items.find((f) => String(f._id) === String(feedbackId));
    if (item) applyReviewLabel(item, { label, by: reviewer, at: new Date() });
    ctx.patchedAt = Date.now();
  });
  const total = await req.db.collection('review_labels').countDocuments();
  res.json({
    success: true,
    label,
    totalLabels: total,
    note: 'Đã lưu nhãn, số liệu tính lại ngay. Nhãn này cũng được dùng khi nhóm huấn luyện lại mô hình.'
  });
}));

/**
 * CÔNG TẮC "TẮT TRUST LAYER".
 * Trả về số cảnh báo sinh ra khi CÓ và khi KHÔNG có tầng kiểm soát tin
 * cậy, trên cùng một tập dữ liệu. Đây là bằng chứng nhìn thấy được cho
 * câu hỏi "nếu không lọc thì sao".
 */
router.get('/trust/impact', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const items = applyFilters(ctx.items, req.query, ctx.asOf);
  const impact = alertEngine.trustLayerImpact(items, {
    transactionCount: scopeTransactions(ctx.transactions, req.query, ctx.asOf).length
  });

  // WCR hai kịch bản nay do chính trustLayerImpact tính, để route và các
  // nơi gọi trực tiếp cùng dùng một nguồn số liệu
  res.json(impact);
}));

/** Cây taxonomy nhãn (7 danh mục x các nguyên nhân cốt lõi + gói L3) */
router.get('/taxonomy', wrap(async (req, res) => {
  res.json({
    categories: taxonomy.flatTaxonomy(),
    categoryCount: taxonomy.CATEGORY_KEYS.length,
    causeCount: taxonomy.CAUSE_COUNT,
    rootPacks: taxonomy.flatRootPacks()
  });
}));

/** Đồng hồ mili-giây độ phân giải cao, để mỗi bước trong trace có thời gian thật */
const nowMs = () => Number(process.hrtime.bigint()) / 1e6;
const since = (t0) => Number((nowMs() - t0).toFixed(1));

/** Nhãn tiếng Việt cho phân bố xác suất của mô hình */
function labelDistribution(rows, kind, category) {
  if (!Array.isArray(rows)) return rows;
  return rows.map((r) => ({
    ...r,
    labelVi: kind === 'category'
      ? (r.label === 'NONE' ? 'Không phải khiếu nại' : taxonomy.categoryLabel(r.label))
      : kind === 'cause'
        ? taxonomy.causeLabel(category, r.label) || r.label
        : ({ Positive: 'Tích cực', Negative: 'Tiêu cực', Neutral: 'Trung tính' }[r.label] || r.label)
  }));
}

/**
 * Phân tích trực tiếp một câu — màn hình trình diễn xử lý ngôn ngữ.
 *
 * Ngoài kết quả, route trả `trace`: dữ liệu TRUNG GIAN thật của từng bước
 * (văn bản sau che PII, từng cặp teencode đã dịch, tín hiệu rác, token mô
 * hình nhìn thấy, phân bố xác suất, mức ảnh hưởng từng từ) kèm thời gian
 * đo được. Giao diện chỉ hiển thị lại những gì có trong trace, không vẽ sẵn.
 */
router.post('/analyze', llmLimit, wrap(async (req, res) => {
  // Chỉ nhận chuỗi: số hay đối tượng từng làm `text.trim()` ném lỗi 500
  const text = readText(req.body?.text);
  if (!text) {
    return res.status(400).json({ error: 'Cần trường text là chuỗi không rỗng' });
  }
  if (text.length > MAX_TEXT_CHARS) {
    return res.status(413).json({ error: `Phản hồi dài ${text.length} ký tự, tối đa ${MAX_TEXT_CHARS}` });
  }
  const tStart = nowMs();

  let t0 = nowMs();
  const { text: maskedOnly, piiTypes } = normalizer.maskPII(normalizer.stripHtml(text));
  const piiMs = since(t0);

  t0 = nowMs();
  const normalized = normalizer.normalize(text);
  const withoutSlang = normalizer.normalize(text, { skipSlang: true });
  const normalizeMs = since(t0);

  t0 = nowMs();
  const matches = taxonomy.classifyByRules(normalized.normalized);
  const rulesMs = since(t0);

  // Mô hình chạy SONG SONG với luật, không thay thế trên màn hình này: người
  // xem thấy được cả hai kết quả cạnh nhau, đúng tinh thần giữ luật để đối chứng
  const nlpStatus = await visobert.status();
  let model = { name: 'ViSoBERT', available: false, reason: nlpStatus.reason };
  let modelSpamScore = null;
  let explained = null;
  if (nlpStatus.finetuned) {
    explained = await visobert.explain(text);
    const p = explained && explained.prediction;
    if (p) {
      modelSpamScore = Number.isFinite(p.spamProbability) ? p.spamProbability : null;
      model = nlpStatus.canLabel
        ? { name: 'ViSoBERT', available: true, inputMode: nlpStatus.inputMode, ...visobert.toAnalysis(p), spamProbability: modelSpamScore }
        : { name: 'ViSoBERT', available: false, reason: nlpStatus.reason, spamProbability: modelSpamScore };
    } else {
      explained = null;
      model.reason = 'Dịch vụ ViSoBERT không trả kết quả cho câu này';
    }
  } else if (req.body?.clientExplain) {
    // Máy chủ không có dịch vụ mô hình: trình duyệt đã tự chạy bản ONNX của
    // cùng checkpoint trên đúng `modelInput` mà route này trả về ở lượt trước
    explained = visobert.sanitizeClientExplain(req.body.clientExplain, text);
    const p = explained && explained.prediction;
    if (p) {
      modelSpamScore = Number.isFinite(p.spamProbability) ? p.spamProbability : null;
      model = { name: 'ViSoBERT', available: true, inputMode: 'masked', runtime: 'browser', ...visobert.toAnalysis(p), spamProbability: modelSpamScore };
    } else {
      explained = null;
    }
  }

  t0 = nowMs();
  const spam = trustLayer.runSpamFilter({ originalText: text }, normalized, modelSpamScore);
  const spamMs = since(t0);

  const aspects = matches.slice(0, 5).map((m) => ({
    category: m.category,
    categoryLabel: taxonomy.categoryLabel(m.category),
    cause: m.cause,
    causeLabel: taxonomy.causeLabel(m.category, m.cause),
    confidence: Number(m.confidence.toFixed(2)),
    owner: taxonomy.categoryOwner(m.category),
    // Mọi nguyên nhân được bóc tách ở đây đều là khía cạnh TIÊU CỰC theo
    // định nghĩa taxonomy (taxonomy chỉ liệt kê nguyên nhân khiếu nại)
    polarity: 'Negative'
  }));

  // Bản ghi cuối: ViSoBERT nếu gán nhãn được, ngược lại luật từ khóa
  const top = matches[0] || null;
  const useModel = model.available;
  const finalCategory = useModel ? (model.category === 'Other' ? null : model.category) : (top ? top.category : null);
  const finalCause = useModel ? model.subCategory : (top ? top.cause : null);
  // Cảm xúc theo luật có xét phủ định ("không có gì để chê" là khen), không
  // chỉ suy từ việc có khớp khiếu nại hay không
  const rulesSentiment = classifyByRulesFallback(text).sentiment;

  const modelTrace = explained && model.available
    ? {
        available: true,
        inputMode: explained.inputMode,
        // Mô hình chạy ở đâu: máy chủ (nlp_service) hay ngay trong trình duyệt
        runtime: explained.runtime || 'server',
        modelInput: explained.modelInput,
        tokens: explained.tokens,
        tokenCount: explained.tokenCount,
        maxLength: explained.maxLength,
        truncated: explained.truncated,
        device: explained.device,
        timings: explained.timings,
        words: explained.words,
        distributions: {
          sentiment: labelDistribution(explained.distributions.sentiment, 'sentiment'),
          category: labelDistribution(explained.distributions.category, 'category'),
          cause: labelDistribution(explained.distributions.cause, 'cause', model.category),
          spam: explained.distributions.spam ?? null
        },
        importance: explained.importance
          ? Object.fromEntries(Object.entries(explained.importance).map(([k, v]) => [k, {
              ...v,
              targetVi: labelDistribution([{ label: v.target }], k)[0].labelVi
            }]))
          : null,
        // Đa nhãn: mọi khía cạnh vượt ngưỡng, không chỉ danh mục mạnh nhất
        multiLabel: Boolean(explained.multiLabel),
        thresholds: explained.thresholds || null,
        calibrated: Boolean(explained.calibrated),
        calibration: explained.calibration || null,
        detected: visobert.detectedAspects(explained.prediction),
        // Lớp an toàn sau mô hình đã gỡ khía cạnh nào (nếu có) và vì sao
        guard: explained.prediction?.guard || null,
        checkpointTrainedAt: explained.checkpoint?.trainedAt || null
      }
    : { available: false, reason: model.reason || nlpStatus.reason };

  const trace = {
    totalMs: since(tStart),
    input: {
      text,
      chars: text.length,
      words: text.trim().split(/\s+/).length,
      hasDigits: /\d/.test(text),
      hasEmoji: /\p{Extended_Pictographic}/u.test(text)
    },
    pii: { ms: piiMs, masked: maskedOnly, types: piiTypes },
    normalize: {
      ms: normalizeMs,
      normalized: normalized.normalized,
      // Từ kéo dài / Telex đã khôi phục đứng trước các cặp teencode đã dịch
      replacements: [
        ...normalized.restoredWords.map(({ from, to }) => ({ from, to })),
        ...normalized.slangReplacements
      ],
      syllables: normalized.syllables
    },
    spam: {
      ms: spamMs,
      isSpam: spam.isSpam,
      reasons: spam.reasons,
      signals: spam.signals,
      modelScore: spam.modelScore,
      threshold: trustLayer.SPAM_MODEL_THRESHOLD
    },
    rules: {
      ms: rulesMs,
      matches: matches.slice(0, 5).map((m) => ({
        category: m.category,
        categoryLabel: taxonomy.categoryLabel(m.category),
        cause: m.cause,
        causeLabel: taxonomy.causeLabel(m.category, m.cause),
        confidence: Number(m.confidence.toFixed(2)),
        keywords: m.keywords || []
      }))
    },
    model: modelTrace,
    final: {
      source: useModel ? 'visobert' : 'rules',
      // Danh sách đầy đủ khía cạnh: một phản hồi có thể nêu nhiều vấn đề
      aspects: useModel
        ? visobert.detectedAspects(explained.prediction)
        : matches.slice(0, 5).map((m) => ({
            category: m.category,
            categoryLabel: taxonomy.categoryLabel(m.category),
            cause: m.cause,
            causeLabel: taxonomy.causeLabel(m.category, m.cause),
            owner: taxonomy.categoryOwner(m.category),
            confidence: Number(m.confidence.toFixed(2))
          })),
      category: finalCategory,
      categoryLabel: finalCategory ? taxonomy.categoryLabel(finalCategory) : 'Không phải khiếu nại',
      cause: finalCause,
      causeLabel: finalCategory ? taxonomy.causeLabel(finalCategory, finalCause) : null,
      sentiment: useModel ? model.sentiment : rulesSentiment,
      owner: finalCategory ? taxonomy.categoryOwner(finalCategory) : null,
      blocked: spam.isSpam,
      agreeWithRules: useModel ? (top ? top.category : null) === finalCategory : null,
      note: useModel
        ? 'Tín hiệu xác thực (trùng lặp, đột biến, hành vi tài khoản) cần nhìn cả quần thể phản hồi nên không tính trên một câu — xem trang Tin cậy dữ liệu.'
        : 'Dịch vụ ViSoBERT không sẵn sàng nên bản ghi dùng luật từ khóa. Cảm xúc theo luật dựa trên từ khen/chê có xét phủ định, kém tin cậy hơn mô hình.'
    }
  };

  // ĐỐI CHỨNG cho màn "Đối đầu": cách các công cụ CRM/helpdesk phổ biến đang
  // làm — một nhãn cảm xúc cho cả câu, không bóc tách vấn đề. Dùng ĐÚNG hàm
  // B2 của khung đánh giá, để thứ hiện trên màn hình là thứ đã được đo.
  const { B2_sentenceSentiment } = require('../evaluation/baselines');
  const genericBaseline = { ...B2_sentenceSentiment(text), method: 'B2' };

  res.json({
    original: text,
    genericBaseline,
    // Đầu vào ĐÚNG như mô hình cần (đã che PII), để trình duyệt tự chạy mô hình
    // khi máy chủ không có dịch vụ — không tự che PII lại ở phía trình duyệt
    modelInput: visobert.prepareInput(text, nlpStatus.inputMode || visobert.config().inputMode),
    masked: normalized.masked,
    normalized: normalized.normalized,
    normalizedWithoutSlang: withoutSlang.normalized,
    slangHits: normalized.slangHits,
    piiMasked: normalized.piiMasked,
    piiTypes: normalized.piiTypes,
    syllables: normalized.syllables,
    aspects,
    spam: { isSpam: spam.isSpam, reasons: spam.reasons, modelScore: spam.modelScore },
    model,
    trace,
    note: model.available
      ? 'Khía cạnh ở trên theo luật từ khóa (baseline B1); trường "model" là kết quả ViSoBERT tinh chỉnh để đối chiếu.'
      : 'Phân loại theo luật từ khóa (baseline B1). ViSoBERT tinh chỉnh thay lớp này khi dịch vụ nlp_service có checkpoint; luật được giữ để đối chứng.'
  });
}));

/**
 * XỬ LÝ HÀNG LOẠT — màn hình trình diễn quy mô.
 *
 * Một câu chạy 200ms thì ai cũng gật đầu; câu hỏi thật của doanh nghiệp là
 * "mỗi ngày mười nghìn phản hồi thì sao". Endpoint này chạy cả lô qua đúng
 * đường chạy nóng (che PII -> lọc rác -> ViSoBERT) và trả về thời gian ĐO
 * ĐƯỢC, không phải ước tính.
 *
 * Bộ đệm bị tắt có chủ đích: đọc lại kết quả cũ sẽ cho một con số tốc độ
 * không có thật.
 */
const BATCH_LIMIT = 500;

router.post('/analyze/batch', importLimit, wrap(async (req, res) => {
  const texts = Array.isArray(req.body?.texts) ? req.body.texts.map(readText).filter(Boolean) : [];
  if (texts.length === 0) return res.status(400).json({ error: 'Cần mảng texts gồm các chuỗi không rỗng' });
  if (texts.length > BATCH_LIMIT) {
    return res.status(400).json({ error: `Tối đa ${BATCH_LIMIT} phản hồi mỗi lượt` });
  }
  const tooLong = texts.findIndex((t) => t.length > MAX_TEXT_CHARS);
  if (tooLong !== -1) {
    return res.status(413).json({ error: `Phản hồi thứ ${tooLong + 1} dài ${texts[tooLong].length} ký tự, tối đa ${MAX_TEXT_CHARS}` });
  }

  const t0 = nowMs();
  const normalized = texts.map((t) => normalizer.normalize(t));
  const normalizeMs = since(t0);

  const nlpStatus = await visobert.status();
  let preds = null;
  let modelMs = 0;
  let modelRuntime = 'server';
  if (nlpStatus.canLabel) {
    const tModel = nowMs();
    preds = await visobert.predict(texts, { cache: false });
    modelMs = since(tModel);
  } else if (Array.isArray(req.body?.clientPredictions) && req.body.clientPredictions.length === texts.length) {
    // Trình duyệt đã chạy mô hình trên /model-inputs của chính lô này
    preds = req.body.clientPredictions.map((p, i) => visobert.guardPrediction(visobert.sanitizeClientPrediction(p), texts[i]));
    modelMs = Number.isFinite(req.body.clientModelMs) ? Number(req.body.clientModelMs) : 0;
    modelRuntime = 'browser';
  }

  const items = texts.map((text, i) => {
    const pred = preds && preds[i];
    const spam = trustLayer.runSpamFilter({ originalText: text }, normalized[i],
      pred && Number.isFinite(pred.spamProbability) ? pred.spamProbability : null);
    const aspects = pred
      ? visobert.detectedAspects(pred)
      : taxonomy.classifyByRules(normalized[i].normalized).slice(0, 3).map((m) => ({
          category: m.category,
          categoryLabel: taxonomy.categoryLabel(m.category),
          cause: m.cause,
          causeLabel: taxonomy.causeLabel(m.category, m.cause),
          confidence: Number(m.confidence.toFixed(2))
        }));
    return {
      text,
      sentiment: pred ? pred.sentiment : (aspects.length ? 'Negative' : classifyByRulesFallback(text).sentiment),
      aspects,
      spam: spam.isSpam,
      piiMasked: normalized[i].piiMasked
    };
  });

  const byCategory = new Map();
  const sentiment = {};
  let multiIssue = 0;
  let spamCount = 0;
  let piiCount = 0;
  for (const it of items) {
    if (it.spam) { spamCount++; continue; }
    if (it.piiMasked) piiCount++;
    sentiment[it.sentiment] = (sentiment[it.sentiment] || 0) + 1;
    if (it.aspects.length > 1) multiIssue++;
    for (const a of it.aspects) {
      const cur = byCategory.get(a.category) || { category: a.category, label: a.categoryLabel, count: 0 };
      cur.count++;
      byCategory.set(a.category, cur);
    }
  }

  // Mô hình chạy trên trình duyệt thì thời gian của nó nằm ngoài máy chủ: cộng
  // vào để tốc độ báo ra là tốc độ thật của cả quy trình, không bị thổi phồng
  const totalMs = since(t0) + (modelRuntime === 'browser' ? modelMs : 0);
  res.json({
    count: texts.length,
    source: preds ? 'visobert' : 'rules',
    modelRuntime: preds ? modelRuntime : null,
    timings: {
      totalMs,
      normalizeMs,
      modelMs,
      msPerItem: Number((totalMs / texts.length).toFixed(2)),
      itemsPerSecond: Number((texts.length / (totalMs / 1000)).toFixed(1))
    },
    summary: {
      spam: spamCount,
      piiMasked: piiCount,
      multiIssue,
      complaints: items.filter((i) => !i.spam && i.aspects.length > 0).length,
      sentiment,
      byCategory: [...byCategory.values()].sort((a, b) => b.count - a.count)
    },
    items: items.slice(0, 60)
  });
}));

/**
 * Đầu vào mô hình cho một lô (đã che PII), để trình duyệt tự chạy ViSoBERT khi
 * máy chủ không có dịch vụ mô hình. Che PII luôn ở máy chủ — một nơi duy nhất.
 */
router.post('/model-inputs', wrap(async (req, res) => {
  const texts = Array.isArray(req.body?.texts) ? req.body.texts.map(readText).filter(Boolean) : [];
  if (texts.length === 0) return res.status(400).json({ error: 'Cần mảng texts gồm các chuỗi không rỗng' });
  if (texts.length > BATCH_LIMIT) return res.status(400).json({ error: `Tối đa ${BATCH_LIMIT} phản hồi mỗi lượt` });
  if (texts.some((t) => t.length > MAX_TEXT_CHARS)) return res.status(413).json({ error: `Mỗi phản hồi tối đa ${MAX_TEXT_CHARS} ký tự` });
  const mode = visobert.config().inputMode;
  res.json({ texts, inputs: texts.map((t) => visobert.prepareInput(t, mode)) });
}));

/** Lấy mẫu phản hồi THẬT trong kho dữ liệu để chạy thử hàng loạt */
router.get('/analyze/batch/sample', wrap(async (req, res) => {
  // n âm hay 0 từng đi thẳng vào $sample và làm MongoDB báo lỗi
  const n = clampInt(req.query.n, 200, 1, BATCH_LIMIT);
  const docs = await req.db.collection('feedbacks')
    .aggregate([
      // Bỏ qua dữ liệu phát lại chưa tới giờ (seed với --future)
      { $match: { timestamp: { $not: { $gt: new Date() } } } },
      { $sample: { size: n } },
      { $project: { originalText: 1, _id: 0 } }
    ])
    .toArray();
  // Ô nhập của Lab tách theo dòng: phản hồi có xuống dòng phải gộp lại một dòng,
  // nếu không 200 phản hồi thành 201 dòng và một câu bị cắt làm đôi
  res.json({ texts: docs.map((d) => String(d.originalText || '').replace(/\s*\n+\s*/g, ' ').trim()).filter(Boolean) });
}));

/** Trạng thái dịch vụ ViSoBERT: có chạy không, đã tinh chỉnh chưa, học những đầu ra nào */
router.get('/nlp/status', wrap(async (req, res) => {
  const s = await visobert.status({ fresh: true });
  const cfg = visobert.config();
  res.json({ ...s, trustSignalsEnabled: cfg.trustSignals, configuredInputMode: cfg.inputMode });
}));

// ==================================================================
// CẢNH BÁO CÓ KIỂM ĐỊNH THỐNG KÊ
// ==================================================================

router.get('/alerts', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const opts = {
    windowDays: Number(req.query.windowDays) || undefined,
    baselineDays: Number(req.query.baselineDays) || undefined
  };
  const result = detectAlertsCached(ctx, req.query, opts);

  const decisions = await req.db.collection('recommendation_log').find({}).toArray();
  const built = buildRecommendationsCached(ctx, req.query, opts, result, decisions);
  const recByAlert = new Map(built.recommendations.map((r) => [r.alertId, r]));

  const withRecommendations = result.alerts.map((a) => ({
    ...a,
    summary: playbook.summarize(a),
    recommendation: recByAlert.get(a.id)
  }));

  res.json({ alerts: withRecommendations, diagnostics: result.diagnostics, bundles: built.bundles });
}));

/**
 * Endpoint cũ /risks — giữ nguyên hình dạng dữ liệu để giao diện hiện
 * tại không vỡ, nhưng nội dung bên dưới đã là cảnh báo có kiểm định.
 */
const { issueTitle } = require('../services/wording');

/** Bằng chứng gốc của một cảnh báo — nhấp để mở xuống tận phản hồi thô */
router.get('/alerts/:id/evidence', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const result = detectAlertsCached(ctx, req.query);

  const alert = result.alerts.find((a) => a.id === req.params.id);
  if (!alert) return res.status(404).json({ error: 'Không tìm thấy cảnh báo' });

  const ids = new Set(alert.evidenceIds.map(String));
  res.json({
    alert: { id: alert.id, categoryLabel: alert.categoryLabel, causeLabel: alert.causeLabel },
    evidence: ctx.items.filter((f) => ids.has(String(f._id))).map(publicItem),
    excludedByTrust: alert.excludedByTrust
  });
}));

// ==================================================================
// KHUYẾN NGHỊ — LUÔN LÀ ĐỀ XUẤT, KHÔNG BAO GIỜ TỰ THỰC THI
// ==================================================================

/** Hướng dẫn bắt đầu: kho đã có đánh giá, đơn hàng, phiên live chưa (đếm nhanh, không dựng ngữ cảnh) */
router.get('/onboarding', wrap(async (req, res) => {
  const [feedbacks, orders, liveSessions] = await Promise.all([
    req.db.collection('feedbacks').estimatedDocumentCount(),
    req.db.collection('transactions').estimatedDocumentCount(),
    req.db.collection('live_sessions').countDocuments({ simulated: { $ne: true } }, { limit: 1 })
  ]);
  res.json({ workspace: req.workspace, feedbacks, orders, liveSessions });
}));

/** Customer Radar giúp shop được bao nhiêu trong 30 ngày (services/value_summary.js) */
/** Giá trị cho shop + tác động kinh doanh (dùng chung cho GET /value và trợ lý) */
async function valueAndImpact(req, ctx) {
  const vs = require('../services/value_summary');
  // Kho thật: tác động kinh doanh từ số bán thật (ảnh chụp sản phẩm trên sàn, đơn nạp file).
  // Kho riêng của shop so thêm với sản phẩm cùng loại trong kho thật dùng chung.
  let impact = null;
  if (req.workspace === 'real') {
    const tenants = require('../services/tenants');
    const sharedReal = tenants.isTenantKey(req.wsKey) ? tenants.dbForKey('real') : null;
    const peerCtx = sharedReal && sharedReal.databaseName !== req.db.databaseName ? await getContext(sharedReal) : null;
    impact = await vs.impactForContext(req.db, ctx, { peerDb: peerCtx ? sharedReal : null, peerCtx });
  }
  const value = await vs.valueForContext(req.db, ctx, { windowDays: 30, productSales: impact?.products || [] });
  return { ...value, impact };
}

router.get('/value', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  res.json(await valueAndImpact(req, ctx));
}));

router.get('/recommendations', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const result = detectAlertsCached(ctx, req.query);

  const decisions = await req.db.collection('recommendation_log').find({}).toArray();
  const nowMs = Date.now();

  const built = buildRecommendationsCached(ctx, req.query, {}, result, decisions);
  const alertById = new Map(result.alerts.map((a) => [a.id, a]));

  const recommendations = built.recommendations.map((rec) => {
      const a = alertById.get(rec.alertId);
      const decision = findDecision(rec.alertId, decisions, nowMs);
      return {
        ...rec,
        summary: playbook.summarize(a),
        alert: {
          id: a.id,
          categoryLabel: a.categoryLabel,
          causeLabel: a.causeLabel,
          productName: a.productName,
          severity: a.severity,
          severityVi: a.severityVi,
          sla: a.sla
        },
        status: decision ? decision.decision : 'PROPOSED',
        decidedBy: decision ? decision.by : null,
        decidedAt: decision ? decision.at : null,
        dismissReason: decision ? decision.reason : null
      };
    });
  // Cảnh báo nặng: bản đề xuất cụ thể do mô hình viết, đã qua cổng kiểm số liệu
  // (rec_drafter.js). Không chờ mô hình: chưa có thì lần tải sau mới hiện.
  require('../services/rec_drafter').attachDrafts(
    recommendations.filter((r) => r.status === 'PROPOSED'),
    alertById,
    ctx,
    { dbName: req.db.databaseName }
  );
  res.json({
    safetyPolicy:
      'Hệ thống không tự thực thi bất kỳ hành động nào phát sinh chi phí hoặc tác động tới khách hàng cuối. Mọi hành động đều ở dạng đề xuất kèm bằng chứng và độ tin cậy, và phải được người có thẩm quyền phê duyệt.',
    playbookCount: playbook.PLAYBOOK_COUNT,
    engine: built.meta,
    bundles: built.bundles,
    recommendations
  });
}));

/**
 * Chấp nhận / Bỏ qua một khuyến nghị. Bỏ qua thì BẮT BUỘC chọn lý do —
 * lý do bỏ qua chính là dữ liệu để cải thiện playbook.
 */
/**
 * NHẬT KÝ QUYẾT ĐỊNH — ai đã chấp nhận hay bỏ qua đề xuất nào, lúc nào, vì
 * sao. Doanh nghiệp cần đúng thứ này để kiểm toán: hệ thống chỉ đề xuất,
 * và mọi quyết định đều có người chịu trách nhiệm.
 */
router.post('/decisions/work', wrap(async (req, res) => {
  const { updateExecution } = require('../services/execution');
  const actor = req.user?.name || req.user?.email || String(req.user?._id || '');
  if (!actor) return res.status(401).json({ error: 'Cần đăng nhập để ghi nhận công việc.' });
  res.json({ work: await updateExecution(req.db, req.body, actor) });
}));

router.get('/decisions', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const log = await req.db.collection('recommendation_log').find(typeof req.query.alert === 'string' ? { alertId: req.query.alert } : {}).sort({ at: -1 }).limit(200).toArray();
  const { executionEffect, loadOrderWindows } = require('../services/execution');
  const orderRows = await loadOrderWindows(req.db, log);
  // Bản ghi cũ chưa có ảnh chụp: thử ghép với cảnh báo hiện tại để lấy tên vấn đề
  const current = new Map(detectAlertsCached(ctx, {}, {}).alerts.map((a) => [a.id, a]));
  res.json({
    decisions: log.map((d) => {
      const a = current.get(d.alertId);
      // Mã cảnh báo có dạng "Nhóm|Nguyên nhân|Sản phẩm|Khu vực|Ngày": đọc tên từ đó
      // khi cảnh báo đã không còn và bản ghi cũ chưa có ảnh chụp
      const [cat, cause, product] = String(d.alertId).split('|');
      const fromId = cat ? [taxonomy.categoryLabel(cat), cause && cause !== '*' ? taxonomy.causeLabel(cat, cause) : null].filter(Boolean).join(' — ') : null;
      const title = d.snapshot?.title || (a ? issueTitle(a.categoryLabel, a.causeLabel) : fromId);
      return {
        alertId: d.alertId,
        decision: d.decision,
        by: d.by,
        reason: d.reason,
        at: d.at,
        followUpAt: d.followUpAt,
        title,
        productName: d.snapshot?.productName ?? a?.productName ?? (product && product !== '*' ? product : null),
        severity: d.snapshot?.severity ?? a?.severity ?? null,
        // Tỉ lệ khiếu nại đúng phạm vi cảnh báo, 7 ngày trước và sau khi chấp nhận
        work: d.work || null,
        step: d.snapshot?.step || null,
        effect: executionEffect(ctx.items, d, new Date(), orderRows)
      };
    })
  });
}));

// ==================================================================
// KIỂM TRA NGẪU NHIÊN DO NGƯỜI LÀM
// Đo độ chính xác thật của nhãn AI: người đọc phản hồi lấy ngẫu nhiên và
// chấm AI đúng hay sai. Kết quả kèm khoảng tin cậy 95%.
// ==================================================================

const SENTIMENTS = ['Positive', 'Neutral', 'Negative'];

router.get('/audit/sample', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const done = await req.db.collection('audit_labels').find({}, { projection: { feedbackId: 1 } }).toArray();
  const n = Math.min(20, Math.max(1, Number(req.query.n) || 10));
  const mode = insights.AUDIT_MODES.includes(req.query.mode) ? req.query.mode : 'random';
  const doneIds = new Set(done.map((d) => d.feedbackId));
  const { items, remaining } = insights.auditSample(ctx.items, doneIds, n, Math.random, mode);
  // Số câu còn chờ ở từng hàng, để người duyệt biết nên làm hàng nào trước
  const goldRemaining = insights.auditSample(ctx.items, doneIds, 1, Math.random, 'gold').remaining;
  const queues = {
    sarcasm: ctx.items.filter((f) => insights.inQueue(f, 'sarcasm') && !doneIds.has(String(f._id))).length,
    review: ctx.items.filter((f) => insights.inQueue(f, 'review') && !doneIds.has(String(f._id))).length,
    gold: goldRemaining
  };
  res.json({
    mode,
    items: items.map((f) => ({
      ...publicItem(f),
      sarcasm: f.sarcasm || null,
      labelVotes: f.labelVotes || null,
      needsReview: Boolean(f.needsReview),
      blindTest: insights.isBlindTest(f._id),
      goldSplit: insights.goldSplit(f.productName),
      failureTiming: f.failureTiming || null
    })),
    remaining,
    queues,
    categories: ['Other', ...taxonomy.CATEGORY_KEYS].map((key) => ({
      key,
      label: key === 'Other' ? 'Không nêu vấn đề' : taxonomy.categoryLabel(key),
      causes: key === 'Other' ? [] : taxonomy.flatTaxonomy().find((c) => c.key === key)?.causes.map((c) => ({ key: c.key, label: c.label })) || []
    })),
    rootCauses: taxonomy.flatRootPacks().gia_dung,
    timings: Object.entries(taxonomy.FAILURE_TIMINGS).map(([key, v]) => ({ key, label: v.label, description: v.description }))
  });
}));

router.post('/audit/label', wrap(async (req, res) => {
  const { feedbackId, sentimentCorrect, categoryCorrect, correctSentiment, correctCategory, correctCause, correctRootCauses, correctTiming, sarcasm, sampleMode, by } = req.body || {};
  if (!feedbackId || typeof sentimentCorrect !== 'boolean' || typeof categoryCorrect !== 'boolean') {
    return res.status(400).json({ error: 'Cần feedbackId, sentimentCorrect và categoryCorrect (true/false)' });
  }
  const ctx = await getContext(req.db);
  const item = ctx.items.find((f) => String(f._id) === String(feedbackId));
  if (!item) return res.status(404).json({ error: 'Không tìm thấy phản hồi' });
  if (!sentimentCorrect && !SENTIMENTS.includes(correctSentiment)) {
    return res.status(400).json({ error: 'AI sai cảm xúc thì phải chọn cảm xúc đúng' });
  }
  if (!categoryCorrect && !(correctCategory === 'Other' || taxonomy.CATEGORY_KEYS.includes(correctCategory))) {
    return res.status(400).json({ error: 'AI sai nhóm vấn đề thì phải chọn nhóm đúng' });
  }
  // Nhãn MÁY lúc chấm (trước khi bị nhãn người ghi đè) — để đo AI đúng hay sai
  const machine = item.machineLabel || item;
  const cat = categoryCorrect ? machine.category || 'Other' : correctCategory;
  const causeOk = correctCause && cat !== 'Other' && taxonomy.normalizeCause(cat, correctCause) === correctCause;
  const hasRootInput = Array.isArray(correctRootCauses);
  const normalizedRoots = hasRootInput
    ? taxonomy.normalizeRootCauses(correctRootCauses, { nonComplaint: cat === 'Other' })
    : undefined;
  // Lúc phát hiện lỗi: chỉ có nghĩa khi có L3; không gửi thì giữ nguyên nhãn cũ
  const timingInput = correctTiming === undefined ? undefined
    : (normalizedRoots && normalizedRoots.length ? taxonomy.normalizeTiming(correctTiming) : null);
  let finalCause = categoryCorrect
    ? (causeOk ? correctCause : machine.subCategory || null)
    : (causeOk ? correctCause : null);
  // Nếu L2 đang trống nhưng người duyệt chọn L3 thuộc đúng nhóm L1 hiện tại thì suy ra L2 cha
  if (!finalCause && normalizedRoots && normalizedRoots.length > 0 && cat !== 'Other') {
    const firstInfo = taxonomy.rootCauseInfo(normalizedRoots[0]);
    if (firstInfo && firstInfo.parentCategory === cat) finalCause = firstInfo.parentCause;
  }
  const humanLabel = {
    feedbackId: String(feedbackId),
    correctSentiment: sentimentCorrect ? machine.sentiment : correctSentiment,
    correctCategory: cat,
    correctCause: finalCause,
    ...(normalizedRoots !== undefined ? { correctRootCauses: normalizedRoots } : {}),
    sarcasm: typeof sarcasm === 'boolean' ? sarcasm : null
  };
  const productType = item.productType || taxonomy.productTypeOf(item.productName) || null;
  const split = insights.goldSplit(item.productName);
  await req.db.collection('audit_labels').updateOne(
    { feedbackId: String(feedbackId) },
    {
      $set: {
        feedbackId: String(feedbackId),
        sentimentCorrect,
        categoryCorrect,
        correctSentiment: humanLabel.correctSentiment,
        correctCategory: cat,
        correctCause: finalCause,
        ...(normalizedRoots !== undefined ? { correctRootCauses: normalizedRoots } : {}),
        ...(timingInput !== undefined ? { correctTiming: timingInput } : {}),
        // Có mỉa mai không (true/false); null = người duyệt không trả lời câu này
        sarcasm: typeof sarcasm === 'boolean' ? sarcasm : null,
        sampleMode: insights.AUDIT_MODES.includes(sampleMode) ? sampleMode : 'random',
        blindTest: insights.isBlindTest(feedbackId),
        goldSplit: split,
        productName: item.productName || null,
        productType,
        aiSentiment: machine.sentiment,
        aiCategory: machine.category || 'Other',
        aiCause: machine.subCategory || null,
        aiRootCauses: Array.isArray(machine.rootCauses) ? machine.rootCauses : [],
        aiTiming: machine.failureTiming || null,
        aiSarcasm: item.sarcasm?.verdict ?? null,
        labelledBy: machine.labelledBy || 'synthetic',
        by: typeof by === 'string' ? by.slice(0, 80) : 'admin',
        at: new Date()
      }
    },
    { upsert: true }
  );
  // Nhãn người phải có hiệu lực ngay trong mọi chỉ số: vá bản đang phục vụ,
  // bản tính lại đầy đủ (Trust Layer đọc nhãn cảm xúc) chạy ở nền
  invalidate(req.db);
  patchServing(req.db, (c) => {
    const target = c.items.find((f) => String(f._id) === String(feedbackId));
    if (target) {
      applyHumanLabels([target], [humanLabel]);
      target.categoryLabel = taxonomy.categoryLabel(target.category);
      target.causeLabel = taxonomy.causeLabel(target.category, target.subCategory);
    }
    c.patchedAt = Date.now();
  });
  const labels = await req.db.collection('audit_labels').find({}).toArray();
  res.json({ success: true, summary: insights.auditSummary(labels) });
}));

router.get('/audit/gold-export', wrap(async (req, res) => {
  const [feedbacks, labels] = await Promise.all([
    req.db.collection('feedbacks').find({}, {
      projection: { originalText: 1, rating: 1, productName: 1, productType: 1, productCategory: 1, source: 1, sentiment: 1 }
    }).toArray(),
    req.db.collection('audit_labels').find({}).toArray()
  ]);
  const modeFilter = req.query.mode;
  const filtered = modeFilter && insights.AUDIT_MODES.includes(modeFilter)
    ? labels.filter((l) => (l.sampleMode || 'random') === modeFilter)
    : labels;
  const exported = insights.buildGoldExport(feedbacks, filtered);
  if (req.query.format === 'jsonl') {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="gold_gia_dung.jsonl"');
    return res.send(exported.rows.map((r) => JSON.stringify(r)).join('\n') + (exported.rows.length ? '\n' : ''));
  }
  res.json(exported);
}));

router.get('/audit/summary', wrap(async (req, res) => {
  const labels = await req.db.collection('audit_labels').find({}).toArray();
  res.json(insights.auditSummary(labels));
}));

// ==================================================================
// SO SÁNH HAI SẢN PHẨM (của mình và của đối thủ, hoặc hai sản phẩm bất kỳ)
// ==================================================================

router.get('/compare/products', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  res.json({ products: insights.productList(ctx.items) });
}));

router.get('/compare', wrap(async (req, res) => {
  const a = readText(req.query.a);
  const b = readText(req.query.b);
  if (!a || !b) return res.status(400).json({ error: 'Cần hai tham số a và b là tên sản phẩm' });
  if (a === b) return res.status(400).json({ error: 'Chọn hai sản phẩm khác nhau để so sánh' });
  const ctx = await getContext(req.db);
  res.json(insights.compareProducts(ctx.items, a, b));
}));

// ==================================================================
// SOẠN NHÁP TRẢ LỜI KHÁCH — người duyệt và tự gửi, hệ thống không gửi
// ==================================================================

router.post('/reply/draft', llmLimit, wrap(async (req, res) => {
  const { feedbackId, tone } = req.body || {};
  const ctx = await getContext(req.db);
  const item = ctx.items.find((f) => String(f._id) === String(feedbackId));
  if (!item) return res.status(404).json({ error: 'Không tìm thấy phản hồi' });
  const t = insights.TONES[tone] ? tone : 'formal';

  // Hướng xử lý đã được người duyệt cho đúng nhóm vấn đề này (nếu có): chỉ khi
  // đó câu trả lời mới được nhắc tới hành động cụ thể
  const accepted = await req.db.collection('recommendation_log').find({ decision: 'ACCEPTED' }).toArray();
  const match = accepted.find((d) => {
    const [cat, cause] = String(d.alertId).split('|');
    return cat === item.category && (!cause || cause === '*' || cause === item.subCategory);
  });
  let plan = null;
  if (match) {
    const alert = detectAlertsCached(ctx, {}, {}).alerts.find((a) => a.id === match.alertId);
    plan = alert?.recommendation?.steps?.[0]?.text || null;
  }

  const enriched = {
    ...item,
    categoryLabel: item.categoryLabel || taxonomy.categoryLabel(item.category),
    causeLabel: item.causeLabel || taxonomy.causeLabel(item.category, item.subCategory)
  };
  const chatEngine = require('../services/chat_engine');
  const llm = await chatEngine.synthesize(insights.buildReplyPrompt(enriched, plan, t));
  res.json({
    text: llm ? llm.text.replace(/^["“]|["”]$/g, '').trim() : insights.fallbackReply(enriched, t),
    provider: llm ? llm.provider : 'template',
    tone: t,
    grounding: { issue: enriched.causeLabel || enriched.categoryLabel, plan }
  });
}));

router.post('/recommendations/decision', wrap(async (req, res) => {
  try {
    const result = await recordDecision(req.db, { ...req.body, by: req.user?.name || req.user?.email || String(req.user?._id || 'admin'), via: 'web' });
    res.json({ success: true, ...result });
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ error: e.message });
    throw e;
  }
}));

// ==================================================================
// PHÂN KHÚC KHÁCH HÀNG
// ==================================================================

router.get('/segments', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const items = applyFilters(ctx.items, req.query, ctx.asOf).filter(metrics.isCountable);

  const userMap = new Map();
  for (const fb of items) {
    const author = fb.author || 'Ẩn danh';
    // Gom theo MÃ KHÁCH ẩn danh (cùng cách Trust Layer gom tài khoản). Tên đã che dễ trùng:
    // kho thật có 4.057 mã khách nhưng chỉ 3.191 tên che, gom theo tên thì "Nguyễn T. T."
    // thành một khách 42 phản hồi. Không có mã: theo tên; "Ẩn danh" hoặc tên một chữ đã che
    // ("n***") thì không nhận ra được ai, mỗi phản hồi tính là một khách riêng.
    const anonymous = author === 'Ẩn danh' || /\*{3}$/.test(author);
    const key = fb.customerId ? `c:${fb.customerId}` : anonymous ? `f:${fb._id}` : `a:${author}`;
    if (!userMap.has(key)) {
      userMap.set(key, {
        // Khóa cho giao diện: số thứ tự, không lộ mã khách ẩn danh ra API
        id: `u${userMap.size + 1}`,
        author,
        total: 0,
        positive: 0,
        negative: 0,
        neutral: 0,
        critical: 0,
        weight: 0,
        latestFeedback: fb.timestamp
      });
    }
    const u = userMap.get(key);
    u.total += 1;
    u.weight += fb.trust.weight;
    if (fb.sentiment === 'Positive') u.positive += 1;
    else if (fb.sentiment === 'Negative') u.negative += 1;
    else u.neutral += 1;
    if (new Date(fb.timestamp) > new Date(u.latestFeedback)) u.latestFeedback = fb.timestamp;
  }

  const segments = { promoters: [], atRisk: [], passives: [] };
  // Khách chỉ có MỘT phản hồi không chê: chưa đủ để gọi là trung thành hay trung lập.
  // Dữ liệu sàn thường mỗi khách đánh giá một lần (kho thật 94%), xếp họ vào "trung thành"
  // làm nhóm này phình ra vô nghĩa. Khách có lời chê vẫn vào nhóm rủi ro dù chỉ một câu.
  let oneTime = 0;
  for (const user of userMap.values()) {
    user.weight = Number(user.weight.toFixed(2));
    if (user.negative > 0) {
      user.segment = 'At-Risk';
      segments.atRisk.push(user);
    } else if (user.total < 2) {
      oneTime += 1;
    } else if (user.positive >= user.neutral) {
      user.segment = 'Promoter';
      segments.promoters.push(user);
    } else {
      user.segment = 'Passive';
      segments.passives.push(user);
    }
  }

  // Gom theo tên gốc ở trên; chữ đi ra giao diện thì che
  for (const list of Object.values(segments)) if (Array.isArray(list)) for (const u of list) u.author = shownName(u.author);
  // asOf: mốc dữ liệu, để bộ lọc "7 ngày" của trang tính theo đánh giá mới nhất như mọi trang khác
  res.json({ ...segments, oneTime, asOf: ctx.asOf || null });
}));

// ==================================================================
// THU THẬP DỮ LIỆU
// ==================================================================

// ---------------------------------------------------------------
// TỰ THU THẬP KHO THẬT (services/real_collector.js)
// Chỉ kho "real" có luồng này; kho mô phỏng trả applicable:false.
// ---------------------------------------------------------------
const realCollector = require('../services/real_collector');

router.get('/collector/status', wrap(async (req, res) => {
  if (req.workspace !== 'real') return res.json({ applicable: false });
  res.json({ applicable: true, ...(await realCollector.collectorStatus(req.db)) });
}));

router.post('/collector/run', collectLimit, wrap(async (req, res) => {
  if (req.workspace !== 'real') return res.status(400).json({ error: 'Chỉ kho Dữ liệu thật mới tự thu thập' });
  // Bấm tay vẫn giữ khoảng cách tối thiểu 30 phút, để không ai vô tình chạy dồn
  const r = await realCollector.runOnce(req.db, { trigger: 'manual', minGapMs: realCollector.MANUAL_GAP_MS });
  const status = await realCollector.collectorStatus(req.db);
  if (!r.started) {
    return res.status(409).json({
      error: status.running ? 'Đang có một lượt thu thập chạy.' : 'Vừa thu thập xong trong 30 phút qua, thử lại sau.',
      status
    });
  }
  res.status(202).json({ started: true, status });
}));

// Cấu hình tự thu thập Tiki theo từng kho shop (A4): kho riêng chủ shop tự sửa; kho chung chỉ admin sửa
const canManageCollectConfig = (req) => {
  const key = req.wsKey || req.workspace;
  if (key && key !== 'real' && key !== 'demo') return true;
  return req.user?.role === 'admin';
};

router.get('/collect/config', wrap(async (req, res) => {
  if (req.workspace !== 'real') return res.json({ applicable: false });
  const data = await realCollector.getCollectConfig(req.db);
  res.json({ applicable: true, editable: canManageCollectConfig(req), ...data });
}));

router.put('/collect/config', wrap(async (req, res) => {
  if (req.workspace !== 'real') return res.status(400).json({ error: 'Chỉ cấu hình tự thu thập trên kho Dữ liệu thật' });
  if (!canManageCollectConfig(req)) {
    return res.status(403).json({ error: 'Kho dữ liệu thật dùng chung chỉ quản trị viên mới sửa được cấu hình' });
  }
  const by = req.user?.name || req.user?.email || null;
  const data = await realCollector.saveCollectConfig(req.db, req.body, by);
  res.json({ applicable: true, editable: true, ...data });
}));

router.post('/collect/run', collectLimit, wrap(async (req, res) => {
  if (req.workspace !== 'real') return res.status(400).json({ error: 'Chỉ kho Dữ liệu thật mới thu thập được' });
  if (!canManageCollectConfig(req)) {
    return res.status(403).json({ error: 'Kho dữ liệu thật dùng chung chỉ quản trị viên mới chạy thu thập theo cấu hình' });
  }
  const { config } = await realCollector.getCollectConfig(req.db);
  const isSharedReal = (req.wsKey || 'real') === 'real';
  if (!config.queries.length && !isSharedReal) {
    return res.status(400).json({ error: 'Chưa có từ khóa thu thập. Hãy lưu từ khóa trước khi thu ngay.' });
  }
  const opts = config.queries.length
    ? { queries: config.queries, productsPerQuery: config.productsPerQuery ?? 25, pages: config.pages ?? 3, minReviews: config.minReviews ?? 1, pauseMs: 1500 }
    : { productsPerQuery: 4, pages: 2, pauseMs: 5000 };
  const r = await realCollector.runOnce(req.db, { trigger: 'manual', minGapMs: 0, opts });
  const status = await realCollector.collectorStatus(req.db);
  if (!r.started) {
    return res.status(409).json({
      error: 'Đang có một lượt thu thập chạy, vui lòng đợi xong.',
      status
    });
  }
  res.status(202).json({ started: true, status });
}));

router.post('/scrape', collectLimit, wrap(async (req, res) => {
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!url) return res.status(400).json({ error: 'Cần trường url' });

  // Hạn mức tháng của gói Dùng thử: hết thì dừng trước khi tốn công thu thập
  const { left } = req.body?.dryRun === true ? { left: Infinity } : await feedbackRoomOr402(req);

  // URL sai định dạng / không phải http(s) / địa chỉ nội bộ -> lỗi 400 từ validateTargetUrl
  const rawReviews = await scrapeShopeeReviews(url);

  // Trình thu thập trả về rỗng khi trang chặn truy cập hoặc không có
  // bình luận nào. Đó là kết quả hợp lệ, không phải lỗi — nhưng phải
  // dừng ở đây, vì insertMany với mảng rỗng sẽ ném lỗi.
  if (rawReviews.length === 0) {
    return res.status(422).json({
      error: 'Không lấy được bình luận nào từ đường dẫn này',
      hint: 'Trang có thể đã chặn truy cập tự động, hoặc không chứa đánh giá công khai. Hệ thống không sinh dữ liệu giả để lấp chỗ trống.',
      count: 0
    });
  }

  // Gán nhãn nhiều tầng: kèm số sao, câu nghi mỉa mai được hỏi thêm mô hình thứ hai
  const fallbackProduct =
    url.split('/').pop()?.split('?')[0]?.replace(/-/g, ' ') || 'Sản phẩm chưa xác định';
  // Kèm tên sản phẩm: đồ gia dụng thì gán thêm nguyên nhân gốc rễ cấp 3 (rootCauses)
  const aiResults = await labelReviews(rawReviews.map((r) => ({ text: r.rawText, rating: r.rating, productName: r.productName || fallbackProduct })));

  // Che tên người mua, giữ dữ kiện sàn xác nhận (đã mua, mốc giao, câu khách tự chọn)
  const analyzed = buildFeedbackDocs(rawReviews, aiResults, { fallbackProduct, collectedVia: 'scrape', sourceUrl: url });

  // dryRun: thu thập và phân loại nhưng KHÔNG lưu — để kiểm tra kết nối tới
  // nguồn dữ liệu trên máy chủ thật mà không đụng vào kho đang phục vụ web
  if (req.body?.dryRun === true) {
    return res.json({
      dryRun: true,
      count: analyzed.length,
      productName: analyzed[0]?.productName || null,
      labelledBy: [...new Set(analyzed.map((d) => d.labelledBy))],
      complaints: analyzed.filter((d) => d.category && d.category !== 'Other').length
    });
  }

  // Ghi theo khóa chống trùng thay vì insertMany: cào lại cùng trang từng
  // chèn nguyên bản sao của mọi bình luận, và chính các bản sao cùng thời
  // điểm đó bị Trust Layer bắt thành "cụm đánh giá ảo".
  const { inserted } = await saveFeedbacks(req.db, analyzed.slice(0, left));
  if (inserted > 0) {
    await req.db.collection('predictions').deleteMany({});
    invalidate(req.db);
  }

  // Chạy lại Trust Layer để báo ngay lô mới ảnh hưởng thế nào tới chất lượng dữ liệu
  const ctx = await getContext(req.db, { force: inserted > 0 });
  const health = healthNow(ctx);

  res.json({
    message: inserted > 0 ? 'Đã thu thập và phân tích xong' : 'Mọi bình luận lấy được đều đã có trong kho',
    count: inserted,
    duplicatesSkipped: analyzed.length - inserted,
    dataHealthScore: health.dataHealthScore,
    funnel: health,
    productName: analyzed[0]?.productName || null,
    // Nguồn + sản phẩm để giao diện mở thẳng kho phản hồi đã lọc đúng lô vừa thu thập
    source: analyzed[0]?.source || null,
    labelledBy: analyzed[0]?.labelledBy || null,
    // Bản xem trước cho giao diện: chê trước, kèm nhãn tiếng Việt
    data: [...analyzed]
      .sort((a, b) => (a.rating ?? 6) - (b.rating ?? 6))
      .slice(0, 20)
      .map((d) => ({
        author: d.author,
        rating: d.rating,
        timestamp: d.timestamp,
        originalText: d.originalText,
        sentiment: d.sentiment,
        categoryLabel: d.category && d.category !== 'Other' ? taxonomy.categoryLabel(d.category) : null,
        causeLabel: d.category && d.subCategory ? taxonomy.causeLabel(d.category, d.subCategory) : null,
        owner: d.category && d.category !== 'Other' ? taxonomy.categoryOwner(d.category) : null
      }))
  });
}));

// ==================================================================
// ĐIỂM ĐAU + HỒ SƠ XỬ LÝ (từ dữ liệu tới việc làm)
// ==================================================================

const caseFile = require('../services/case_file');
const { ObjectId } = require('mongodb');

const findPoint = (result, key) => {
  const [groupKey] = String(key || '').split('::');
  const group = groupKey === 'shop' ? result.shop : result.groups.find((g) => g.key === groupKey);
  return { group, point: group?.painPoints.find((p) => p.key === key) || null };
};

router.get('/pain-points', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const r = painPointsFor(ctx, req.query);
  res.json({ ...r, asOf: ctx.asOf || null, computedAt: ctx.computedAt });
}));

router.get('/cases/preview', wrap(async (req, res) => {
  if (typeof req.query.key !== 'string' || !req.query.key) return res.status(400).json({ error: 'Thiếu mã điểm đau (key)' });
  const ctx = await getContext(req.db);
  const { group, point } = findPoint(painPointsFor(ctx, req.query), req.query.key);
  if (!point) return res.status(404).json({ error: 'Không còn điểm đau này với bộ lọc hiện tại' });
  res.json(caseFile.buildCaseFile(point, group, { items: ctx.items, transactions: ctx.transactions, now: ctxNow(ctx), cadence: cadenceOf(ctx) }));
}));

const clipText = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : null);
const cleanTasks = (tasks) => (Array.isArray(tasks) ? tasks.slice(0, 20) : []).map((t, i) => ({
  id: clipText(t?.id, 40) || `T${i + 1}`,
  text: clipText(t?.text, 600) || '',
  kind: clipText(t?.kind, 30) || 'INVESTIGATE',
  owner: clipText(t?.owner, 80) || null,
  due: t?.due && !Number.isNaN(new Date(t.due).getTime()) ? new Date(t.due) : null,
  done: t?.done === true,
  doneAt: t?.done === true ? (t.doneAt ? new Date(t.doneAt) : new Date()) : null
})).filter((t) => t.text);

/** Hồ sơ đang xử lý + hiệu quả trước/sau (tính lại theo dữ liệu hiện tại) */
router.get('/cases', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const list = await req.db.collection('cases').find({}).sort({ createdAt: -1 }).limit(50).toArray();
  // Đồng hồ thật cho số ngày đã trôi; nền trước theo nhịp của kho
  const now = new Date();
  res.json({
    cases: list.map((c) => ({ ...c, _id: String(c._id), effect: caseFile.caseEffect(ctx.items, c, now, 7, cadenceOf(ctx).windowDays) })),
    asOf: ctx.asOf || null
  });
}));

router.post('/cases', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const { key, tasks, by } = req.body || {};
  const { group, point } = findPoint(painPointsFor(ctx, req.body?.filters || {}), key);
  if (!point) return res.status(404).json({ error: 'Không còn điểm đau này với bộ lọc hiện tại' });
  const existing = await req.db.collection('cases').findOne({ key, status: 'open' });
  if (existing) return res.status(409).json({ error: 'Điểm đau này đã có hồ sơ đang mở', id: String(existing._id) });
  const doc = {
    key,
    groupKey: group.key,
    groupLabel: group.label,
    phrase: point.phrase,
    phraseKeys: point.phraseKeys,
    category: point.category,
    cause: point.cause,
    owner: point.owner,
    // Mốc lúc mở hồ sơ: theo thời gian của dữ liệu (kho thật neo vào đánh giá mới nhất)
    createdAt: ctxNow(ctx),
    openedAt: new Date(),
    by: clipText(by, 80) || 'Chủ shop',
    status: 'open',
    snapshot: { count: point.count, customers: point.customers, weight: point.weight, firstSeen: point.firstSeen, lastSeen: point.lastSeen, products: point.products.slice(0, 3) },
    tasks: cleanTasks(tasks)
  };
  const r = await req.db.collection('cases').insertOne(doc);
  res.status(201).json({ id: String(r.insertedId) });
}));

router.patch('/cases/:id', wrap(async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ error: 'Mã hồ sơ không hợp lệ' });
  const set = { updatedAt: new Date() };
  if (Array.isArray(req.body?.tasks)) set.tasks = cleanTasks(req.body.tasks);
  if (['open', 'closed'].includes(req.body?.status)) {
    set.status = req.body.status;
    set.closedAt = req.body.status === 'closed' ? new Date() : null;
  }
  if (typeof req.body?.note === 'string') set.note = clipText(req.body.note, 1000);
  const r = await req.db.collection('cases').findOneAndUpdate({ _id: new ObjectId(req.params.id) }, { $set: set }, { returnDocument: 'after' });
  if (!r) return res.status(404).json({ error: 'Không tìm thấy hồ sơ' });
  res.json({ ...r, _id: String(r._id) });
}));

// ==================================================================
// NẠP FILE PHẢN HỒI CỦA SHOP (CSV đọc ở trình duyệt, gửi lên từng lô)
// ==================================================================

const IMPORT_MAX_ROWS = 50;
const IMPORT_SOURCES = ['Shopee', 'Lazada', 'Tiki', 'TikTok', 'Facebook', 'Zalo', 'Website', 'CSKH', 'Email', 'Hotline', 'Form', 'Khác'];
const { maskName, pseudoCustomerId, dedupKey } = require('../services/ingest');

/**
 * Nhận tối đa IMPORT_MAX_ROWS dòng mỗi lần: gán nhãn bằng cùng tầng nhãn với
 * thu thập sàn (ViSoBERT, LLM, luật), che PII, chống trùng, rồi tính lại. Chỉ
 * nhận ở kho Dữ liệu thật: kho Mô phỏng giữ nguyên câu chuyện demo.
 */

// ---------- Gói dùng (services/billing.js) ----------
const billing = require('../services/billing');
/**
 * Hạn mức phản hồi mỗi tháng của gói Dùng thử: trả số dòng còn được nạp (Infinity nếu
 * không giới hạn). Hết hạn mức thì ném 402 để giao diện dẫn sang trang Bảng giá.
 * Tài khoản mẫu và kho chung không bị tính (billing.effectivePlan trả 'live').
 */
async function feedbackRoomOr402(req) {
  const room = await billing.feedbackRoom(req.db, req.user);
  if (room.left == null) return { left: Infinity, room };
  if (room.left <= 0) {
    const e = new Error(`Gói Dùng thử nạp tối đa ${room.limit} phản hồi mỗi tháng và tháng này đã đủ. Nâng lên gói Shop để nạp không giới hạn.`);
    e.status = 402;
    e.code = 'plan_required';
    throw e;
  }
  return { left: room.left, room };
}

router.post('/import/feedbacks', importLimit, wrap(async (req, res) => {
  if (req.workspace !== 'real') return res.status(403).json({ error: 'Chỉ nạp file vào kho Dữ liệu thật. Chọn kho ở góc trên thanh bên.' });
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows || !rows.length) return res.status(400).json({ error: 'Cần ít nhất một dòng' });
  if (rows.length > IMPORT_MAX_ROWS) return res.status(400).json({ error: `Mỗi lần gửi tối đa ${IMPORT_MAX_ROWS} dòng` });
  const fileSource = IMPORT_SOURCES.includes(req.body?.source) ? req.body.source : 'Khác';
  const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.slice(0, 120) : null;

  const skipped = [];
  const raw = [];
  rows.forEach((r, i) => {
    const text = readText(r?.text);
    if (!text) { skipped.push({ row: r?.row ?? i, reason: 'Không có nội dung' }); return; }
    const ts = r?.date ? new Date(r.date) : null;
    const rating = Number(r?.rating);
    const customer = typeof r?.customer === 'string' ? r.customer.trim().slice(0, 100) : '';
    raw.push({
      source: IMPORT_SOURCES.includes(r?.source) ? r.source : fileSource,
      rawText: text.slice(0, MAX_TEXT_CHARS),
      author: customer ? maskName(customer) : 'Ẩn danh',
      customerKey: customer || null,
      rating: Number.isFinite(rating) && rating >= 1 && rating <= 5 ? Math.round(rating) : null,
      orderId: typeof r?.orderId === 'string' && r.orderId.trim() ? r.orderId.trim().slice(0, 60) : null,
      productName: typeof r?.product === 'string' && r.product.trim() ? r.product.trim().slice(0, 200) : null,
      productCategory: typeof r?.category === 'string' && r.category.trim() ? r.category.trim().slice(0, 80) : null,
      timestamp: ts && !Number.isNaN(ts.getTime()) && ts.getTime() <= Date.now() + 86400000 ? ts : new Date(),
      timeInferred: !(ts && !Number.isNaN(ts.getTime()) && ts.getTime() <= Date.now() + 86400000),
      // Mã khách ẩn danh: băm tên/mã khách trong file kèm muối bí mật (không có muối thì null)
      customerId: customer ? pseudoCustomerId('import', customer) : null
    });
    const last = raw[raw.length - 1];
    // Dòng không có ngày mang chung ngày nạp: nhớ vị trí trong file để khóa chống
    // trùng phân biệt được hai khách khác nhau cùng viết một câu
    if (last.timeInferred) last.importRef = `${fileName || 'file'}#${r?.row ?? i}`;
  });
  if (!raw.length) return res.json({ inserted: 0, duplicates: 0, skipped });

  // Bỏ dòng đã nạp TRƯỚC khi gán nhãn: nạp lại cả file không tốn thêm lượt gọi mô hình
  const keyOf = (r) => dedupKey({ source: r.source, productName: r.productName || 'Sản phẩm chưa ghi tên', author: r.author, customerId: r.customerId, importRef: r.importRef, collectedVia: 'import', timestamp: r.timestamp, originalText: normalizer.maskPII(r.rawText).text });
  const keys = raw.map(keyOf);
  const seen = new Set((await req.db.collection('feedbacks').find({ dedupKey: { $in: keys } }, { projection: { dedupKey: 1 } }).toArray()).map((d) => d.dedupKey));
  const fresh = raw.filter((r, i) => !seen.has(keys[i]));
  if (!fresh.length) {
    const syncAt = new Date();
    await req.db.collection('meta').updateOne({ _id: 'last_import' }, { $set: { at: syncAt, kind: 'feedbacks', source: fileSource } }, { upsert: true });
    const iso = syncAt.toISOString();
    patchServing(req.db, (c) => {
      c.lastSyncAt = iso;
      c.lastSyncSource = 'import';
      c.ingestedAt = iso;
      if (c.funnel) { c.funnel.lastSyncAt = iso; c.funnel.lastSyncSource = 'import'; }
      c.patchedAt = Date.now();
    });
    return res.json({ inserted: 0, duplicates: raw.length, skipped, labelledBy: [], negatives: 0 });
  }
  // Gói Dùng thử: cắt phần vượt hạn mức tháng TRƯỚC khi gán nhãn (không tốn lượt AI cho dòng không lưu)
  const { left, room } = await feedbackRoomOr402(req);
  const overQuota = fresh.length > left ? fresh.length - left : 0;
  raw.splice(0, raw.length, ...fresh.slice(0, left));

  const ai = await labelReviews(raw.map((r) => ({ text: r.rawText, rating: r.rating, productName: r.productName || null })));
  const docs = buildFeedbackDocs(raw, ai, { collectedVia: 'import', sourceUrl: fileName ? `file:${fileName}` : null, fallbackProduct: 'Sản phẩm chưa ghi tên' });
  docs.forEach((d, i) => {
    d.customerId = raw[i].customerId;
  });
  const { inserted, duplicates } = await saveFeedbacks(req.db, docs);
  await req.db.collection('meta').updateOne({ _id: 'last_import' }, { $set: { at: new Date(), kind: 'feedbacks', source: fileSource } }, { upsert: true });
  if (inserted > 0) {
    await req.db.collection('predictions').deleteMany({});
    invalidate(req.db);
  }
  res.json({
    inserted,
    duplicates: duplicates + seen.size,
    skipped,
    labelledBy: [...new Set(docs.map((d) => d.labelledBy).filter(Boolean))],
    negatives: docs.filter((d) => d.sentiment === 'Negative').length,
    // Số dòng bị cắt vì vượt hạn mức tháng của gói Dùng thử
    overQuota,
    quota: room.limit != null ? { limit: room.limit, used: room.used + inserted } : null
  });
}));

/**
 * NẠP ĐƠN HÀNG TỪ FILE XUẤT CỦA TRANG NGƯỜI BÁN (Shopee, TikTok Shop, Lazada)
 * Đơn hàng là mẫu số của tỉ lệ khiếu nại trên đơn và là sổ đối soát: phản hồi
 * có mã đơn khớp được Trust Layer kiểm (đánh giá viết trước ngày giao...).
 * Ghi đè theo mã đơn nên nạp lại cả file không sinh bản trùng. Đơn đã hủy bỏ qua.
 */
const ORDER_IMPORT_MAX = 500;
function normRegion(v) {
  const t = String(v || '').trim();
  if (!t) return null;
  const f = foldVi(t).replace(/^(thanh pho|tp\.?|tinh)\s*/, '').trim();
  if (/^(ho chi minh|hcm|sai gon)/.test(f)) return 'TP.HCM';
  if (/^ha noi/.test(f)) return 'Hà Nội';
  if (/^da nang/.test(f)) return 'Đà Nẵng';
  if (/^hai phong/.test(f)) return 'Hải Phòng';
  if (/^can tho/.test(f)) return 'Cần Thơ';
  return t.replace(/^(Thành phố|Thành Phố|TP\.?|Tỉnh)\s*/i, '').slice(0, 60);
}
const toDate = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 86400000 ? null : d;
};
const { modelCodeOf, listingTagOf } = require('../services/product_group');
const orderInsights = require('../services/order_insights');

const cleanOrderText = (v, max = 120) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

router.post('/import/orders', importLimit, billing.requireFeature('orders_import'), wrap(async (req, res) => {
  if (req.workspace !== 'real') return res.status(403).json({ error: 'Chỉ nạp file vào kho Dữ liệu thật. Chọn kho ở góc trên thanh bên.' });
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows || !rows.length) return res.status(400).json({ error: 'Cần ít nhất một dòng' });
  if (rows.length > ORDER_IMPORT_MAX) return res.status(400).json({ error: `Mỗi lần gửi tối đa ${ORDER_IMPORT_MAX} dòng` });
  const channel = IMPORT_SOURCES.includes(req.body?.source) ? req.body.source : 'Khác';
  const buyerPlatform = channel.toLowerCase();
  const skipped = [];
  const activeByOrder = new Map();
  const cancelledByOrder = new Map();

  rows.forEach((r, i) => {
    const orderId = typeof r?.orderId === 'string' || typeof r?.orderId === 'number' ? String(r.orderId).trim().slice(0, 60) : '';
    if (!orderId) { skipped.push({ row: r?.row ?? i, reason: 'Không có mã đơn' }); return; }

    const status = cleanOrderText(r?.status, 120);
    const isCancelled = orderInsights.classifyOrderStatus(status) === 'cancelled';
    const targetMap = isCancelled ? cancelledByOrder : activeByOrder;

    const productName = cleanOrderText(r?.product, 200);
    const sku = cleanOrderText(r?.sku, 80);
    const modelCode = modelCodeOf(productName);
    const listingTag = listingTagOf(productName);
    const amount = Number(r?.amount);
    const unitPrice = Number(r?.unitPrice);
    const quantity = Number(r?.quantity);
    const returnQty = Number(r?.returnQty);
    const qtyClean = Number.isFinite(quantity) && quantity > 0 ? Math.round(quantity) : 1;
    const retQtyClean = Number.isFinite(returnQty) && returnQty >= 0 ? Math.round(returnQty) : 0;
    const unitPriceClean = Number.isFinite(unitPrice) && unitPrice > 0 ? Math.round(unitPrice) : null;
    const rawBuyer = cleanOrderText(r?.buyer, 100);
    // Chỉ lưu mã băm có muối của tài khoản người mua, tuyệt đối không lưu chuỗi gốc
    const buyerKey = rawBuyer ? pseudoCustomerId(buyerPlatform, rawBuyer) : null;

    const lineItem = {
      sku,
      productName,
      modelCode,
      listingTag,
      quantity: qtyClean,
      returnQty: retQtyClean,
      unitPrice: unitPriceClean
    };

    const prev = targetMap.get(orderId);
    // Nhiều dòng sản phẩm trong cùng một đơn: cộng số lượng, giữ tổng giá trị đơn một lần, lưu đủ từng dòng vào `lines`
    if (prev) {
      prev.quantity = (prev.quantity || 0) + qtyClean;
      prev.returnQty = (prev.returnQty || 0) + retQtyClean;
      if (!prev.amount && Number.isFinite(amount) && amount > 0) prev.amount = Math.round(amount);
      if (!prev.modelCode && modelCode) prev.modelCode = modelCode;
      if (!prev.listingTag && listingTag) prev.listingTag = listingTag;
      if (!prev.returnStatus && r?.returnStatus) prev.returnStatus = cleanOrderText(r.returnStatus, 80);
      prev.lines.push(lineItem);
      return;
    }

    const baseDoc = {
      orderId,
      productName,
      productCategory: cleanOrderText(r?.category, 80),
      sku,
      modelCode,
      listingTag,
      region: normRegion(r?.region),
      orderedAt: toDate(r?.orderedAt),
      deliveredAt: toDate(r?.deliveredAt),
      shippedAt: toDate(r?.shippedAt),
      completedAt: toDate(r?.completedAt),
      amount: Number.isFinite(amount) && amount > 0 ? Math.round(amount) : null,
      unitPrice: unitPriceClean,
      quantity: qtyClean,
      returnStatus: cleanOrderText(r?.returnStatus, 80),
      returnQty: retQtyClean,
      carrier: cleanOrderText(r?.carrier, 80),
      orderType: cleanOrderText(r?.orderType, 60),
      shopVoucher: cleanOrderText(r?.shopVoucher, 80),
      buyerKey,
      channel,
      status,
      lines: [lineItem]
    };

    if (isCancelled) {
      const parsedCancel = orderInsights.parseCancelReason(r?.cancelReason);
      targetMap.set(orderId, {
        ...baseDoc,
        cancelReason: parsedCancel.cancelReason,
        cancelGroup: parsedCancel.cancelGroup,
        cancelledBy: parsedCancel.cancelledBy,
        cancelledAt: toDate(r?.cancelledAt)
      });
    } else {
      targetMap.set(orderId, baseDoc);
    }
  });

  const docs = [...activeByOrder.values()];
  const cancelDocs = [...cancelledByOrder.values()];
  if (!docs.length && !cancelDocs.length) {
    return res.json({ upserted: 0, updated: 0, cancelled: 0, skipped });
  }

  const now = new Date();
  let upserted = 0;
  let updated = 0;
  let cancelledSaved = 0;

  if (docs.length > 0) {
    await req.db.collection('transactions').createIndex({ orderId: 1 }, { unique: true }).catch(() => {});
    const out = await req.db.collection('transactions').bulkWrite(docs.map((d) => ({
      updateOne: {
        filter: { orderId: d.orderId },
        update: {
          $set: { ...Object.fromEntries(Object.entries(d).filter(([, v]) => v != null)), importedAt: now },
          $setOnInsert: { collectedVia: 'import' }
        },
        upsert: true
      }
    })), { ordered: false });
    upserted = out.upsertedCount;
    updated = out.modifiedCount;
  }

  if (cancelDocs.length > 0) {
    const cancelCol = req.db.collection('order_cancellations');
    await Promise.allSettled([
      cancelCol.createIndex({ orderId: 1 }, { unique: true }),
      cancelCol.createIndex({ orderedAt: 1 }),
      cancelCol.createIndex({ modelCode: 1 })
    ]);
    const outCancel = await cancelCol.bulkWrite(cancelDocs.map((d) => ({
      updateOne: {
        filter: { orderId: d.orderId },
        update: {
          $set: { ...Object.fromEntries(Object.entries(d).filter(([, v]) => v != null)), importedAt: now },
          $setOnInsert: { collectedVia: 'import' }
        },
        upsert: true
      }
    })), { ordered: false });
    cancelledSaved = (outCancel.upsertedCount || 0) + (outCancel.modifiedCount || 0) || cancelDocs.length;
  }

  await req.db.collection('meta').updateOne({ _id: 'last_import' }, { $set: { at: now, kind: 'orders', source: channel } }, { upsert: true });
  orderInsightsMemo.delete(req.db.databaseName);
  invalidate(req.db);
  res.json({
    upserted,
    updated,
    cancelled: cancelledSaved,
    skipped,
    withDelivery: docs.filter((d) => d.deliveredAt).length,
    withAmount: docs.filter((d) => d.amount).length
  });
}));

const orderInsightsMemo = new Map();
router.get('/orders/insights', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const [txnCount, cancelCount] = await Promise.all([
    req.db.collection('transactions').estimatedDocumentCount(),
    req.db.collection('order_cancellations').estimatedDocumentCount().catch(() => 0)
  ]);
  const memoKey = `${ctx.dbName}|${ctx.computedAt}|${txnCount}|${cancelCount}`;
  const hit = orderInsightsMemo.get(ctx.dbName);
  if (hit && hit.key === memoKey && Date.now() - hit.at < ALERT_MEMO_TTL_MS) {
    return res.json(hit.body);
  }

  // Kho mô phỏng có 60 nghìn giao dịch giả lập không phải đơn sàn nạp file: chỉ tính trên đơn nạp file hoặc kho có đơn hủy
  const isDemo = req.workspace === 'demo';
  const txnFilter = isDemo ? { collectedVia: 'import' } : {};
  const [txns, cancellations, liveSessions] = await Promise.all([
    req.db.collection('transactions').find(txnFilter, { projection: { _id: 0 } }).batchSize(5000).toArray(),
    req.db.collection('order_cancellations').find({}, { projection: { _id: 0 } }).batchSize(5000).toArray(),
    req.db.collection('live_sessions')
      .find({ platform: { $ne: 'simulator' }, simulated: { $ne: true } }, { projection: { _id: 1, platform: 1, startedAt: 1, endedAt: 1, lastActiveAt: 1 } })
      .limit(100)
      .toArray()
      .catch(() => [])
  ]);

  const body = orderInsights.analyzeOrders({
    transactions: txns,
    cancellations,
    feedbacks: ctx.items,
    liveSessions
  });
  body.alerts = require('../services/order_alerts').buildOrderAlerts(body);
  if (orderInsightsMemo.size > 20) orderInsightsMemo.clear();
  orderInsightsMemo.set(ctx.dbName, { key: memoKey, at: Date.now(), body });
  res.json(body);
}));

const { seedRouteCheck } = require('../services/write_guard');

router.post('/seed', wrap(async (req, res) => {
  // Xóa sạch kho rồi nạp dữ liệu mô phỏng: mặc định tắt, chỉ chạy trên kho demo khi ALLOW_SEED_ROUTE=1
  const guard = seedRouteCheck({ dbName: req.db.databaseName, workspace: req.workspace });
  if (!guard.allowed) return res.status(guard.status).json({ error: guard.error });
  const { buildDataset } = require('../seed_realistic_data');
  const { feedbacks, orders } = buildDataset();

  await req.db.collection('feedbacks').deleteMany({});
  await req.db.collection('transactions').deleteMany({});
  await req.db.collection('predictions').deleteMany({});
  await req.db.collection('review_labels').deleteMany({});
  await req.db.collection('recommendation_log').deleteMany({});

  await req.db.collection('feedbacks').insertMany(feedbacks);
  await req.db.collection('transactions').insertMany(orders);
  invalidate(req.db);

  const ctx = await getContext(req.db, { force: true });
  res.json({
    message: 'Đã nạp dữ liệu thử nghiệm',
    feedbacks: feedbacks.length,
    transactions: orders.length,
    funnel: healthNow(ctx)
  });
}));

/** Nạp dữ liệu giao dịch — nguồn dữ liệu thứ 5, mẫu số của WCR */
router.post('/transactions', wrap(async (req, res) => {
  const rows = Array.isArray(req.body) ? req.body : req.body.transactions;
  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: 'Cần một mảng giao dịch' });
  }

  // Ngày sai định dạng thành null thay vì một Invalid Date nằm im trong kho
  const toDate = (v) => {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const text = (v) => (v == null || v === '' ? null : normalizer.canonicalize(v).trim().slice(0, 300) || null);

  const ops = rows
    // Phần tử null hoặc không phải đối tượng từng làm `r.orderId` ném TypeError
    .filter((r) => r && typeof r === 'object' && r.orderId != null && String(r.orderId).trim())
    .map((r) => ({
      updateOne: {
        filter: { orderId: String(r.orderId).trim() },
        update: {
          $set: {
            orderId: String(r.orderId).trim(),
            productName: text(r.productName),
            region: text(r.region),
            orderedAt: toDate(r.orderedAt),
            deliveredAt: toDate(r.deliveredAt),
            amount: Number.isFinite(Number(r.amount)) ? Number(r.amount) : 0
          }
        },
        upsert: true
      }
    }));

  if (ops.length === 0) return res.status(400).json({ error: 'Không có bản ghi nào có orderId' });

  const result = await req.db.collection('transactions').bulkWrite(ops, { ordered: false });
  invalidate(req.db);

  res.json({
    success: true,
    upserted: result.upsertedCount,
    modified: result.modifiedCount,
    total: await req.db.collection('transactions').countDocuments()
  });
}));

// ==================================================================
// AI: DỰ BÁO VÀ TRỢ LÝ HỘI THOẠI
// ==================================================================

/**
 * Trợ lý phân tích.
 *
 * Khác biệt so với bản cũ: KHÔNG đổ dữ liệu thô vào mô hình ngôn ngữ.
 * Động cơ định tuyến ý định, gọi các công cụ tính toán xác định trên
 * TOÀN BỘ dữ liệu, truy xuất dẫn chứng bằng BM25, rồi mới nhờ mô hình
 * diễn đạt. Xem `services/chat_engine.js`.
 */
router.post('/chat', llmLimit, wrap(async (req, res) => {
  const { history, filters } = req.body || {};
  const message = readText(req.body?.message);
  if (!message) {
    return res.status(400).json({ success: false, message: 'Cần trường message là chuỗi không rỗng' });
  }
  if (message.length > MAX_TEXT_CHARS) {
    return res.status(413).json({ success: false, message: `Câu hỏi dài quá ${MAX_TEXT_CHARS} ký tự` });
  }

  const baseCtx = await getContext(req.db);
  const chatEngine = require('../services/chat_engine');
  // Câu hỏi về livestream: lấy trước dữ kiện phiên live, gắn vào một bản ngữ
  // cảnh riêng của request (không sửa ngữ cảnh dùng chung đang được nhớ)
  let ctx = baseCtx;
  const intentId = chatEngine.routeIntent(message).intent.id;
  if (intentId === 'impact') {
    try {
      const v = await valueAndImpact(req, baseCtx);
      ctx = Object.assign(Object.create(baseCtx), { impact: v.impact, value: v });
    } catch (e) {
      console.warn('[CHAT] Không tính được tác động kinh doanh:', e.message);
    }
  }
  if (intentId === 'live') {
    try {
      const { liveBriefing } = require('../services/live/brief');
      ctx = Object.assign(Object.create(baseCtx), { live: await liveBriefing(req.db, req.wsKey || req.workspace) });
    } catch (e) {
      console.warn('[CHAT] Không lấy được dữ liệu livestream:', e.message);
    }
  }

  const result = await chatEngine.ask(
    ctx,
    message,
    Array.isArray(history) ? history : [],
    filters && typeof filters === 'object' ? filters : {}
  );

  res.json({
    success: true,
    text: result.text,
    evidence: result.evidence,
    facts: result.facts,
    meta: result.meta,
    // Bản trả lời tính bằng JavaScript, để người dùng đối chiếu khi nghi
    // ngờ mô hình nói khác dữ liệu
    deterministicAnswer: result.deterministicAnswer
  });
}));

/** Câu hỏi gợi ý, sinh theo tình hình dữ liệu thật */
router.get('/chat/suggestions', wrap(async (req, res) => {
  const ctx = await getContext(req.db);
  const chatEngine = require('../services/chat_engine');
  res.json({
    suggestions: chatEngine.suggestedQuestions(ctx),
    dataHealthScore: healthNow(ctx)?.dataHealthScore ?? null,
    validFeedbacks: ctx.items.filter(metrics.isCountable).length
  });
}));

// ==================================================================
// MÔ HÌNH KINH DOANH
// ==================================================================

/**
 * Bảng giá, kinh tế đơn vị và rủi ro kinh doanh.
 * Mọi con số đều kèm căn cứ và mức độ chắc chắn — đây là giả định có
 * cơ sở, không phải số liệu đo được từ vận hành thật.
 */
router.get('/business', wrap(async (req, res) => {
  const business = require('../services/business');
  const volume = Number(req.query.volume) || 5000;

  res.json({
    disclaimer:
      'Các con số dưới đây là GIẢ ĐỊNH CÓ CƠ SỞ, không phải số liệu đo được từ vận hành thật. ' +
      'Hệ thống chưa có khách hàng trả tiền. Mỗi giả định đều ghi rõ căn cứ và độ tin cậy.',
    pricing: business.PRICING_TIERS,
    assumptions: business.COST_ASSUMPTIONS,
    architectureCostComparison: business.compareArchitectureCost(volume),
    costPer1000Feedbacks: business.costPer1000Feedbacks(),
    unitEconomics: business.PRICING_TIERS
      .filter((t) => t.priceVnd > 0)
      .map((t) => business.unitEconomics(t.id)),
    risks: business.BUSINESS_RISKS
  });
}));

// ==================================================================
// KẾT QUẢ THỰC NGHIỆM
// ==================================================================

/**
 * Trả về kết quả đánh giá mô hình đã chạy gần nhất.
 * Số liệu sinh ra từ `npm run eval`, không tính lại trong request —
 * để con số hiển thị trên giao diện luôn TRÙNG KHỚP với con số in ra
 * lúc chạy đánh giá, thay vì hai nơi cho hai kết quả khác nhau.
 */
router.get('/evaluation', wrap(async (req, res) => {
  const fs = require('fs');
  const path = require('path');
  const file = path.join(__dirname, '..', 'evaluation', 'results.json');

  if (!fs.existsSync(file)) {
    return res.status(404).json({
      error: 'Chưa có kết quả đánh giá',
      hint: 'Chạy `npm run eval` trong thư mục backend để sinh kết quả'
    });
  }

  res.json(JSON.parse(fs.readFileSync(file, 'utf8')));
}));

/** Diễn đạt lại cảnh báo thành văn bản tự nhiên (tầng LLM tùy chọn) */

module.exports = router;
