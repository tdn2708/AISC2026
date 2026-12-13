/**
 * PHẦN TÍNH TOÁN CỦA NGỮ CẢNH PHÂN TÍCH — hàm thuần, không đụng database
 * ==================================================================
 * Tách khỏi analysis_context.js để chạy được trong LUỒNG RIÊNG (worker thread).
 * Trust Layer chạy đồng bộ trên cả kho: đo trên CPU của Render, một lần tính
 * mất 18 giây (kho 6 nghìn phản hồi) tới gần một phút (kho 15 nghìn). Chạy
 * ngay trong luồng chính thì suốt thời gian đó MỌI request đều đứng, kể cả
 * luồng bình luận livestream. Luồng chính giờ chỉ đọc database (bất đồng bộ)
 * rồi giao phần tính cho worker.
 *
 * Vì kết quả đi qua postMessage (structured clone): `_id` phải là chuỗi (đối
 * tượng ObjectId mất prototype khi sao chép), và kết quả không được chứa hàm.
 */

const { runTrustLayer } = require('./trust_layer');
const taxonomy = require('./taxonomy');
const { decodeEntities } = require('./normalizer');
const { analysisCadence } = require('./cadence');
const { findPainPoints } = require('./pain_points');
const { modelCodeOf } = require('./product_group');

/** Chuẩn hóa nhãn danh mục/nguyên nhân về taxonomy hiện hành */
// Tên phiên live do hệ thống tự đặt ("@kênh 18:19 25-11", "Live TikTok 4/12/2026"): dữ liệu trước
// 04/12 lấy tên phiên làm tên sản phẩm của bình luận live, nên phiên hiện như một sản phẩm
const LIVE_TITLE_RE = /^(@\S+\s+\d{1,2}:\d{2}\s+\d{1,2}[-/]\d{1,2}|Live\s+\S+\s+\d{1,2}\/\d{1,2}\/\d{4})$/;
const UNKNOWN_PRODUCT = 'Sản phẩm chưa xác định';

function normalizeLabels(fb) {
  let productName = typeof fb.productName === 'string' && fb.productName.includes('&')
    ? decodeEntities(fb.productName)
    : fb.productName;
  if (fb.collectedVia === 'livestream' && LIVE_TITLE_RE.test(String(productName || '').trim())) productName = UNKNOWN_PRODUCT;
  const category = taxonomy.normalizeCategory(fb.category);
  const cause = taxonomy.normalizeCause(category, fb.subCategory);
  const rootCauses = taxonomy.normalizeRootCauses(fb.rootCauses, { nonComplaint: category === 'Other' });
  const productType = fb.productType || taxonomy.productTypeOf(productName) || null;
  const modelCode = fb.modelCode || modelCodeOf(productName) || null;
  return {
    ...fb,
    // Tên lưu từ trước còn mã HTML ("&amp;") thì giải ngay lúc đọc
    ...(productName !== fb.productName ? { productName } : {}),
    ...(productType ? { productType } : {}),
    ...(modelCode ? { modelCode } : {}),
    category,
    subCategory: cause,
    rootCauses,
    failureTiming: rootCauses.length ? taxonomy.normalizeTiming(fb.failureTiming) : null,
    categoryLabel: taxonomy.categoryLabel(category),
    causeLabel: taxonomy.causeLabel(category, cause),
    rootCauseLabels: rootCauses.map((k) => taxonomy.rootCauseLabel(k)).filter(Boolean)
  };
}

/**
 * Ghi đè nhãn máy bằng nhãn người duyệt (collection audit_labels).
 * Chỉ ghi đè trường người đã sửa; trường người xác nhận "đúng" giữ nguyên.
 * Hàm thuần trên mảng, để kiểm thử được không cần database.
 */
function applyHumanLabels(feedbacks, labels) {
  if (!labels || !labels.length) return 0;
  const byId = new Map(labels.map((l) => [String(l.feedbackId), l]));
  let applied = 0;
  for (const f of feedbacks) {
    const l = byId.get(String(f._id));
    if (!l) continue;
    // Áp lại lên phản hồi đã có nhãn người (sửa nhãn lần hai): giữ nhãn máy GỐC
    if (!f.machineLabel) {
      f.machineLabel = {
        sentiment: f.sentiment,
        category: f.category,
        subCategory: f.subCategory,
        rootCauses: Array.isArray(f.rootCauses) ? f.rootCauses.slice() : [],
        failureTiming: f.failureTiming || null,
        labelledBy: f.labelledBy
      };
    }
    if (l.correctSentiment) f.sentiment = l.correctSentiment;
    if (l.correctCategory) {
      if (l.correctCategory !== f.category) f.subCategory = l.correctCause || null;
      f.category = l.correctCategory;
    }
    if (l.correctCause) f.subCategory = l.correctCause;
    if (Array.isArray(l.correctRootCauses)) {
      f.rootCauses = taxonomy.normalizeRootCauses(l.correctRootCauses, { nonComplaint: f.category === 'Other' });
    } else {
      f.rootCauses = (f.rootCauses || []).filter((key) => {
        const root = taxonomy.rootCauseInfo(key);
        return root && root.parentCategory === f.category && root.parentCause === f.subCategory;
      });
    }
    f.categoryLabel = taxonomy.categoryLabel(f.category);
    f.causeLabel = taxonomy.causeLabel(f.category, f.subCategory);
    f.rootCauseLabels = (f.rootCauses || []).map((k) => taxonomy.rootCauseLabel(k)).filter(Boolean);
    if (l.correctTiming !== undefined) f.failureTiming = (f.rootCauses || []).length ? taxonomy.normalizeTiming(l.correctTiming) : null;
    if (typeof l.sarcasm === 'boolean') {
      f.sarcasm = { ...(f.sarcasm || {}), verdict: l.sarcasm ? 'sarcastic' : 'literal', by: 'human' };
    }
    f.rootEvidence = (f.rootEvidence || []).filter((e) => f.rootCauses?.includes(e.key));
    f.rootCandidates = [];
    f.secondaryRootEvidence = [];
    if (!f.rootCauses?.length) f.failureTiming = null;
    f.labelledBy = 'human';
    // Một lượt AI rà soát sau lần duyệt có thể phát hiện bất đồng mới.
    // Nhãn người vẫn thắng; chỉ mở lại hàng chờ, không tự ghi đè nhãn người.
    const checkedAt = new Date(f.analysisReview?.checkedAt || 0).getTime();
    const humanAt = new Date(l.at || l.updatedAt || 0).getTime();
    f.needsReview = ['needs_review', 'failed'].includes(f.analysisReview?.status) && checkedAt > humanAt;
    if (checkedAt && humanAt >= checkedAt && ['needs_review', 'failed'].includes(f.analysisReview?.status)) {
      f.analysisReview = { ...f.analysisReview, status: 'human_confirmed', resolvedAt: l.at || l.updatedAt };
    }
    applied += 1;
  }
  return applied;
}

/**
 * Nhãn kiểm duyệt (thật / rác / ảo) GHI ĐÈ phán đoán của Trust Layer trên một
 * phản hồi. Dùng lúc tính cả kho và lúc người dùng vừa bấm duyệt (vá ngay bản
 * đang phục vụ, không chờ tính lại).
 */
function applyReviewLabel(item, label) {
  if (!item?.trust || !label) return;
  item.trust.humanLabel = label.label;
  item.trust.labelledBy = label.by || 'người kiểm duyệt';
  item.trust.labelledAt = label.at;
  if (label.label === 'valid') {
    item.trust.band = 'ACCEPTED';
    item.trust.bandLabelVi = 'Chấp nhận (người kiểm duyệt xác nhận)';
    item.trust.weight = item.trust.tierWeight;
  } else if (label.label === 'inauthentic' || label.label === 'spam') {
    item.trust.band = label.label === 'spam' ? 'SPAM' : 'LIKELY_INAUTHENTIC';
    item.trust.bandLabelVi = label.label === 'spam' ? 'Nội dung rác (xác nhận)' : 'Không xác thực (xác nhận)';
    item.trust.weight = 0;
  }
}

/**
 * Chọn mốc đồng bộ mới nhất giữa 4 nguồn (A1):
 *   collect  — meta._id='autocollect'.finishedAt (khi lần chạy không có lastError)
 *   import   — meta._id='last_import'.at
 *   live     — live_sessions.lastActiveAt mới nhất (không phải mô phỏng)
 *   feedback — feedbacks.collectedAt mới nhất
 */
function resolveLastSync(syncMeta = {}, feedbacks = []) {
  let bestMs = 0;
  let bestSource = null;
  const consider = (val, source) => {
    if (!val) return;
    const ms = new Date(val).getTime();
    if (Number.isFinite(ms) && ms > 0 && ms >= bestMs) {
      bestMs = ms;
      bestSource = source;
    }
  };
  let maxCollectedMs = 0;
  if (syncMeta?.lastFeedbackCollectedAt) {
    const t = new Date(syncMeta.lastFeedbackCollectedAt).getTime();
    if (Number.isFinite(t) && t > maxCollectedMs) maxCollectedMs = t;
  }
  for (const f of feedbacks || []) {
    const t = f?.collectedAt ? new Date(f.collectedAt).getTime() : 0;
    if (Number.isFinite(t) && t > maxCollectedMs) maxCollectedMs = t;
  }
  if (maxCollectedMs > 0) consider(maxCollectedMs, 'feedback');
  if (syncMeta?.lastLiveAt) consider(syncMeta.lastLiveAt, 'live');
  if (syncMeta?.lastImportAt) consider(syncMeta.lastImportAt, 'import');
  if (syncMeta?.autocollect && syncMeta.autocollect.finishedAt && !syncMeta.autocollect.lastError) {
    consider(syncMeta.autocollect.finishedAt, 'collect');
  }
  if (!bestMs) return { lastSyncAt: null, lastSyncSource: null };
  return { lastSyncAt: new Date(bestMs).toISOString(), lastSyncSource: bestSource };
}

/**
 * @param {object} input
 *   rawFeedbacks  đã sắp mới nhất trước, `_id` là chuỗi
 *   transactions, auditLabels, reviewLabels
 *   anchorToData  kho thật: mọi mốc thời gian tính theo đánh giá mới nhất
 *   halfLifeDays, modelSignals, syncMeta, sellingChannels, orderCancellations, liveSessions
 * @returns phần kết quả phụ thuộc dữ liệu của ngữ cảnh (không gồm transactions)
 */
function computeContext(input) {
  const {
    rawFeedbacks,
    transactions,
    orderCancellations = [],
    liveSessions = [],
    sellingChannels = [],
    syncMeta = null,
    auditLabels = [],
    reviewLabels = [],
    anchorToData,
    halfLifeDays,
    modelSignals
  } = input;
  const feedbacks = rawFeedbacks.map(normalizeLabels);

  let dataAsOf = null;
  if (anchorToData && feedbacks.length) {
    // Mốc dữ liệu: phản hồi mới nhất CÓ ngày thật (dòng nạp không ngày mang ngày nạp)
    const dated = feedbacks.find((f) => !f.timeInferred) || feedbacks[0];
    dataAsOf = new Date(dated.timestamp);
    if (Number.isNaN(dataAsOf.getTime())) dataAsOf = null;
  }

  const sync = (anchorToData || syncMeta)
    ? resolveLastSync(syncMeta || {}, feedbacks)
    : { lastSyncAt: null, lastSyncSource: null };

  // NHÃN NGƯỜI DUYỆT THẮNG NHÃN MÁY, áp TRƯỚC Trust Layer vì luật lệch sao đọc
  // chính nhãn cảm xúc này. Nhãn máy cũ giữ ở `machineLabel`.
  applyHumanLabels(feedbacks, auditLabels);

  const result = runTrustLayer(feedbacks, {
    orders: transactions,
    orderCancellations,
    liveSessions,
    sellingChannels,
    orderBookSize: Number.isFinite(input.orderBookSize) ? input.orderBookSize : undefined,
    halfLifeDays,
    now: dataAsOf || undefined,
    lastSyncAt: sync.lastSyncAt || undefined,
    lastSyncSource: sync.lastSyncSource || undefined,
    modelSignals: modelSignals || undefined
  });

  if (reviewLabels.length) {
    const labelMap = new Map(reviewLabels.map((l) => [String(l.feedbackId), l]));
    for (const item of result.items) {
      const label = labelMap.get(String(item._id));
      if (label) applyReviewLabel(item, label);
    }
  }

  // Nhịp phân tích (cửa sổ theo mật độ dữ liệu) và điểm đau của cả kho (không
  // lọc) tính luôn ở đây, trong worker: tách cụm từ cả kho mất vài giây, chạy
  // ở luồng chính thì chặn mọi request lần đầu mở trang Tổng quan.
  const anchor = dataAsOf || new Date();
  const cadence = analysisCadence(result.items, anchor);
  let pain = null;
  try {
    pain = findPainPoints(result.items, { now: anchor, trendDays: cadence.windowDays });
    // `members` (để dựng hồ sơ) là thuộc tính ẩn, không qua được postMessage: gửi kèm
    // mã các phản hồi thành viên, luồng chính ghép lại (analysis_context.attachPainMembers)
    for (const g of [...pain.groups, ...(pain.shop ? [pain.shop] : [])]) {
      for (const p of g.painPoints) p.memberIds = (p.members || []).map((f) => String(f._id));
    }
  } catch {
    pain = null;
  }

  // Trường nội bộ của Trust Layer (văn bản đã chuẩn hóa, khoảng 600 byte mỗi
  // phản hồi): không trang nào dùng, bỏ trước khi gửi về luồng chính để không
  // giữ thêm hàng chục MB và tốn thêm công sao chép giữa hai luồng
  for (const it of result.items) {
    delete it._norm;
    delete it._normalized;
  }

  return {
    cadence,
    pain,
    items: result.items,
    clusters: result.clusters,
    bursts: result.bursts,
    accountProfiles: result.accountProfiles,
    funnel: result.funnel,
    modelSignals: result.modelSignals,
    asOf: dataAsOf ? dataAsOf.toISOString() : null,
    lastSyncAt: result.funnel.lastSyncAt || sync.lastSyncAt || null,
    lastSyncSource: result.funnel.lastSyncSource || sync.lastSyncSource || null,
    ingestedAt: result.funnel.lastSyncAt || sync.lastSyncAt || null
  };
}

module.exports = { computeContext, resolveLastSync, normalizeLabels, applyHumanLabels, applyReviewLabel };
