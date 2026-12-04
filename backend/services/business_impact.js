/**
 * TÁC ĐỘNG KINH DOANH TỪ DỮ LIỆU BÁN THẬT (hàm thuần, không đọc Mongo)
 * ==================================================================
 * Trả lời câu "lỗi này tốn shop bao nhiêu" bằng số bán thật, không bằng giả định:
 *   - Số bán: ảnh chụp sản phẩm trên sàn (Tiki: giá, "đã bán" cộng dồn) và đơn hàng
 *     nạp từ file (Shopee, theo mã máy). Tốc độ bán = phần "đã bán" tăng thêm giữa
 *     hai ảnh chụp cách nhau ít nhất 7 ngày, quy về 30 ngày.
 *   - Tỉ lệ khách gặp lỗi: trong các đánh giá có chữ của chính sản phẩm đó (bỏ rác và
 *     đánh giá nghi ảo), khoảng tin cậy Wilson 95%.
 *   - Khách gặp lỗi mỗi 30 ngày = tỉ lệ x tốc độ bán; tiền hàng dính lỗi = số khách x giá.
 *     Đây là giá trị hàng bán ra cho người gặp lỗi (phần có thể phải đổi, trả, bảo hành),
 *     KHÔNG phải doanh thu đã mất.
 *   - So với nhóm hàng cùng loại (gộp các sản phẩm khác cùng loại): phần vượt mức chung
 *     là mục tiêu shop kéo về được; chỉ gắn cờ "cao hơn nhóm" khi kiểm định chính xác Fisher (một phía)
 *     qua hiệu chỉnh Benjamini–Hochberg.
 * Giả định chính (ghi trong `method`): người viết đánh giá đại diện cho người mua của
 * sản phẩm đó; giá là giá đang niêm yết lúc chụp.
 */
const taxonomy = require('./taxonomy');
const { modelCodeOf } = require('./product_group');
const { wilsonInterval, twoProportionZTest, benjaminiHochberg } = require('./statistics');

/** log(n!) có nhớ, dùng cho kiểm định chính xác Fisher */
const logFactCache = [0];
function logFact(n) {
  for (let i = logFactCache.length; i <= n; i++) logFactCache[i] = logFactCache[i - 1] + Math.log(i);
  return logFactCache[n];
}
/**
 * Kiểm định chính xác Fisher MỘT PHÍA: xác suất thấy từ k1 lỗi trở lên ở sản phẩm (trên n1 đánh giá)
 * nếu sản phẩm và nhóm (k2 trên n2) cùng một tỉ lệ. Không cần điều kiện "mỗi ô kỳ vọng >= 5" như
 * kiểm định z, nên sản phẩm 30 đến 60 đánh giá có lỗi cao bất thường vẫn được nhận ra.
 */
function fisherGreater(k1, n1, k2, n2) {
  const K = k1 + k2;
  const N = n1 + n2;
  const logC = (n, k) => logFact(n) - logFact(k) - logFact(n - k);
  const denom = logC(N, K);
  let p = 0;
  for (let x = k1; x <= Math.min(K, n1); x++) p += Math.exp(logC(n1, x) + logC(n2, K - x) - denom);
  return Math.min(1, p);
}

const DAY = 86400000;
const MIN_REVIEWS = 20;        // dưới mức này tỉ lệ của một sản phẩm quá nhiễu
const MIN_HITS = 3;            // một lỗi phải có ít nhất 3 khách nói tới mới thành một dòng
const MIN_PEER_PRODUCTS = 2;   // nền so sánh phải gồm ít nhất 2 sản phẩm khác cùng loại
const RECENT_DAYS = 730;       // ưu tiên đánh giá 24 tháng gần nhất nếu đủ mẫu
const MIN_VELOCITY_SPAN_DAYS = 7;
const VELOCITY_LOOKBACK_DAYS = 60;
const EXCLUDED_BANDS = new Set(['SPAM', 'LIKELY_INAUTHENTIC']);

const tsOf = (f) => {
  const t = new Date(f?.timestamp || f?.collectedAt || 0).getTime();
  return Number.isFinite(t) ? t : 0;
};
const round = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n));
const range = (share, units) => (share && units != null
  ? { est: share.p * units, low: share.low * units, high: share.high * units }
  : null);
const scale = (r, k) => (r ? { est: r.est * k, low: r.low * k, high: r.high * k } : null);
const roundRange = (r) => (r ? { est: round(r.est), low: round(r.low), high: round(r.high) } : null);

/**
 * Tốc độ bán từ các ảnh chụp sản phẩm (mảng các lần chụp của nhiều sản phẩm).
 * @returns {Map<string, object>} productId -> { name, price, quantitySold, reviewCount, ratingAverage, group, unitsPer30, spanDays, snapshots }
 */
function salesFromSnapshots(snapshots = [], now = new Date()) {
  const nowMs = new Date(now).getTime();
  const byId = new Map();
  for (const s of snapshots || []) {
    if (s?.productId == null) continue;
    const key = String(s.productId);
    if (!byId.has(key)) byId.set(key, []);
    byId.get(key).push(s);
  }
  const out = new Map();
  for (const [key, list] of byId.entries()) {
    list.sort((a, b) => new Date(a.snapshotAt) - new Date(b.snapshotAt));
    const last = list[list.length - 1];
    let unitsPer30 = null;
    let spanDays = null;
    const recent = list.filter((s) => Number.isFinite(Number(s.quantitySold)) && nowMs - new Date(s.snapshotAt).getTime() <= VELOCITY_LOOKBACK_DAYS * DAY);
    if (recent.length >= 2) {
      // Cộng từng khoảng giữa hai lần chụp liền nhau, BỎ khoảng sàn gộp hoặc tách listing:
      // số đánh giá hay số "đã bán" nhảy bất thường (đo 04/12: một máy sấy tóc nhảy 159 -> 2.409
      // đã bán và 92 -> 985 đánh giá trong một ngày, sau đó 10 ngày chỉ bán thêm 1 chiếc).
      let sold = 0;
      let days = 0;
      for (let i = 1; i < recent.length; i++) {
        const a = recent[i - 1];
        const b = recent[i];
        const d = (new Date(b.snapshotAt) - new Date(a.snapshotAt)) / DAY;
        if (!(d > 0)) continue;
        const dq = Number(b.quantitySold) - Number(a.quantitySold);
        const dr = Number(b.reviewCount) - Number(a.reviewCount);
        const qa = Math.max(1, Number(a.quantitySold));
        const ra = Math.max(1, Number(a.reviewCount) || 0);
        const merged = dq < 0 || dr < 0 || (dq > 50 && dq > qa) || (dr > 20 && dr > ra * 0.5);
        if (merged) continue;
        sold += dq;
        days += d;
      }
      if (days >= MIN_VELOCITY_SPAN_DAYS) {
        unitsPer30 = (sold / days) * 30;
        spanDays = days;
      }
    }
    out.set(key, {
      productId: key,
      name: last.name || null,
      price: Number(last.price) > 0 ? Number(last.price) : null,
      quantitySold: Number.isFinite(Number(last.quantitySold)) ? Number(last.quantitySold) : null,
      reviewCount: Number.isFinite(Number(last.reviewCount)) ? Number(last.reviewCount) : null,
      ratingAverage: Number.isFinite(Number(last.ratingAverage)) ? Number(last.ratingAverage) : null,
      group: last.query || null,
      unitsPer30,
      spanDays: spanDays == null ? null : Number(spanDays.toFixed(1)),
      snapshots: list.length,
      lastAt: last.snapshotAt ? new Date(last.snapshotAt).toISOString() : null
    });
  }
  return out;
}

/**
 * Số bán theo mã máy từ đơn hàng nạp file (đơn không hủy; số lượng theo dòng sản phẩm).
 * @returns {Map<string, object>} modelCode -> { units, revenue, price, unitsPer30, spanDays }
 */
function salesFromOrders(transactions = []) {
  const agg = new Map();
  let minT = Infinity;
  let maxT = -Infinity;
  for (const t of transactions || []) {
    const at = new Date(t?.orderedAt || 0).getTime();
    if (!Number.isFinite(at) || at <= 0) continue;
    const lines = Array.isArray(t.lines) && t.lines.length ? t.lines : [{ productName: t.productName, modelCode: t.modelCode, quantity: t.quantity, unitPrice: t.unitPrice }];
    for (const l of lines) {
      const mc = l?.modelCode || modelCodeOf(l?.productName);
      if (!mc) continue;
      const q = Number(l.quantity) > 0 ? Number(l.quantity) : 1;
      const cur = agg.get(mc) || { units: 0, revenue: 0, priced: 0, name: l.productName || null };
      cur.units += q;
      const unit = Number(l.unitPrice) > 0 ? Number(l.unitPrice) : (lines.length === 1 && Number(t.amount) > 0 ? Number(t.amount) / q : null);
      if (unit) { cur.revenue += unit * q; cur.priced += q; }
      agg.set(mc, cur);
    }
    minT = Math.min(minT, at);
    maxT = Math.max(maxT, at);
  }
  const spanDays = Number.isFinite(minT) && maxT > minT ? Math.max(1, (maxT - minT) / DAY + 1) : null;
  const out = new Map();
  for (const [mc, a] of agg.entries()) {
    out.set(mc, {
      modelCode: mc,
      name: a.name,
      units: a.units,
      price: a.priced ? a.revenue / a.priced : null,
      unitsPer30: spanDays && spanDays >= MIN_VELOCITY_SPAN_DAYS ? (a.units / spanDays) * 30 : null,
      spanDays: spanDays == null ? null : Number(spanDays.toFixed(1))
    });
  }
  return out;
}

/** Nhóm hàng để so sánh: loại hàng đọc được từ tên, không có thì danh mục thu thập */
function peerGroupOf(name, fallback) {
  return taxonomy.productTypeOf(name) || fallback || 'Khác';
}

/** Các "lỗi" một đánh giá nêu: nguyên nhân cấp 3 (nếu có) và cấp 2 */
function issuesOf(f) {
  const out = [];
  if (f.category && f.category !== 'Other' && f.subCategory) {
    out.push({ key: `L2:${f.category}|${f.subCategory}`, level: 'L2', label: taxonomy.causeLabel(f.category, f.subCategory) || f.subCategory, category: f.category });
  }
  for (const r of Array.isArray(f.rootCauses) ? f.rootCauses : []) {
    const info = taxonomy.rootCauseInfo(r);
    if (info) out.push({ key: `L3:${r}`, level: 'L3', label: info.label, category: info.parentCategory });
  }
  return out;
}

/**
 * @param {object} p
 *   items         ctx.items (đã qua Trust Layer)
 *   snapshots     các lần chụp sản phẩm (collection `products`)
 *   transactions  đơn hàng (ctx.transactions); chỉ đơn có mã máy mới dùng được
 *   now           giờ thật
 */
function computeImpact({ items = [], snapshots = [], transactions = [], peerItems = [], peerSnapshots = [], now = new Date() } = {}) {
  const nowMs = new Date(now).getTime();
  const own = buildProducts(items, salesFromSnapshots(snapshots, now), salesFromOrders(transactions), nowMs);
  // Mức chung thị trường cho kho riêng của shop: sản phẩm cùng loại trong kho thật dùng chung
  // (shop thường chỉ có một mẫu mỗi loại, tự so với mình thì không có nhóm)
  const peers = peerItems.length ? buildProducts(peerItems, salesFromSnapshots(peerSnapshots, now), new Map(), nowMs) : [];
  return summarize(own, peers);
}

function buildProducts(items, tiki, orders, nowMs) {
  // 1. Gom đánh giá hợp lệ theo sản phẩm (khóa: mã sản phẩm trên sàn, không có thì mã máy)
  const byProduct = new Map();
  for (const f of items) {
    if (!f || !String(f.originalText || '').trim()) continue;
    if (f.trust && EXCLUDED_BANDS.has(f.trust.band)) continue;
    if (f.collectedVia === 'livestream') continue;
    const pid = f.platformFacts?.productId != null ? String(f.platformFacts.productId) : null;
    const mc = f.modelCode || modelCodeOf(f.productName);
    const key = pid && tiki.has(pid) ? `tiki:${pid}` : (mc && orders.has(mc) ? `mc:${mc}` : null);
    if (!key) continue;
    if (!byProduct.has(key)) byProduct.set(key, { key, pid, mc, name: f.productName, list: [] });
    byProduct.get(key).list.push(f);
  }

  // 2. Mỗi sản phẩm: số bán, kỳ đánh giá, tỉ lệ khiếu nại và từng lỗi
  const products = [];
  for (const p of byProduct.values()) {
    const sale = p.key.startsWith('tiki:') ? tiki.get(p.pid) : orders.get(p.mc);
    const source = p.key.startsWith('tiki:') ? 'tiki' : 'orders';
    const recent = p.list.filter((f) => nowMs - tsOf(f) <= RECENT_DAYS * DAY);
    const reviews = recent.length >= MIN_REVIEWS ? recent : p.list;
    if (reviews.length < MIN_REVIEWS) continue;
    const times = reviews.map(tsOf).filter(Boolean);
    const counts = new Map();
    let complaints = 0;
    let issueReviews = 0;
    let l3Reviews = 0;
    const marks = [];
    for (const f of reviews) {
      const iss = issuesOf(f);
      marks.push({ t: tsOf(f), keys: new Set(iss.map((i) => i.key)) });
      if (f.sentiment === 'Negative' || iss.length) complaints += 1;
      if (iss.some((i) => i.level === 'L2')) issueReviews += 1;
      if (iss.some((i) => i.level === 'L3')) l3Reviews += 1;
      const seen = new Set();
      for (const i of iss) {
        if (seen.has(i.key)) continue;
        seen.add(i.key);
        const c = counts.get(i.key) || { ...i, k: 0 };
        c.k += 1;
        counts.set(i.key, c);
      }
    }
    products.push({
      key: p.key,
      source,
      name: sale?.name || p.name,
      modelCode: p.mc || modelCodeOf(sale?.name),
      group: peerGroupOf(sale?.name || p.name, sale?.group || p.list[0]?.productCategory),
      price: sale?.price ?? null,
      quantitySold: source === 'tiki' ? sale?.quantitySold ?? null : sale?.units ?? null,
      unitsPer30: sale?.unitsPer30 ?? null,
      velocitySpanDays: sale?.spanDays ?? null,
      reviews: reviews.length,
      period: { from: times.length ? new Date(Math.min(...times)).toISOString() : null, to: times.length ? new Date(Math.max(...times)).toISOString() : null, recentOnly: reviews === recent },
      complaints,
      complaintShare: wilsonInterval(complaints, reviews.length),
      // Sản phẩm đã được gán nguyên nhân cấp 3 (người duyệt hoặc mô hình thầy) cho ít nhất nửa số
      // câu có vấn đề. Chỉ những sản phẩm này mới làm nền so sánh cho lỗi cấp 3: sản phẩm chưa gán
      // cấp 3 luôn có 0 lỗi cấp 3 vì THIẾU NHÃN, không phải vì không hỏng.
      l3Annotated: issueReviews > 0 && l3Reviews / issueReviews >= 0.5,
      marks,
      issues: counts
    });
  }
  return products;
}

function summarize(products, peerProducts = []) {
  // 3. Mức chung của nhóm hàng (gộp các sản phẩm KHÁC cùng nhóm, kể cả kho chung) và kiểm định
  const ownKeys = new Set(products.map((p) => p.key));
  const groupMembers = new Map();
  for (const pr of [...products, ...peerProducts.filter((p) => !ownKeys.has(p.key))]) {
    if (!groupMembers.has(pr.group)) groupMembers.set(pr.group, []);
    groupMembers.get(pr.group).push(pr);
  }
  /**
   * Nền của một lỗi: các sản phẩm KHÁC cùng nhóm (lỗi cấp 3: chỉ sản phẩm đã gán cấp 3), chỉ đếm
   * đánh giá trong CÙNG KHOẢNG THỜI GIAN với đánh giá của sản phẩm đang xét. Giao chậm năm 2021 và
   * năm 2025 không so được với nhau: lỗi phụ thuộc thời kỳ (dịch bệnh, mùa sale) chứ không chỉ sản phẩm.
   */
  const peerBase = (pr, c) => {
    const from = pr.period.from ? new Date(pr.period.from).getTime() : -Infinity;
    const to = pr.period.to ? new Date(pr.period.to).getTime() : Infinity;
    let n = 0;
    let k = 0;
    let members = 0;
    for (const o of groupMembers.get(pr.group) || []) {
      if (o === pr || (c.level === 'L3' && !o.l3Annotated)) continue;
      let used = 0;
      for (const m of o.marks) {
        if (m.t < from || m.t > to) continue;
        used += 1;
        if (m.keys.has(c.key)) k += 1;
      }
      if (used) { n += used; members += 1; }
    }
    return { n, k, members };
  };
  const rows = [];
  for (const pr of products) {
    for (const c of pr.issues.values()) {
      if (c.k < MIN_HITS) continue;
      const share = wilsonInterval(c.k, pr.reviews);
      const { n: peerN, k: peerK, members: peerMembers } = peerBase(pr, c);
      const peerShare = peerMembers >= MIN_PEER_PRODUCTS && peerN >= MIN_REVIEWS ? peerK / peerN : null;
      // Chỉ kiểm định phía xấu (sản phẩm cao hơn nhóm); z chỉ để hiển thị độ lệch
      const test = peerShare != null && share.p > peerShare
        ? { p: fisherGreater(c.k, pr.reviews, peerK, peerN), z: twoProportionZTest(c.k, pr.reviews, peerK, peerN).z }
        : null;
      const perMonth = pr.unitsPer30 != null ? range(share, pr.unitsPer30) : null;
      const lifetime = pr.quantitySold != null ? range(share, pr.quantitySold) : null;
      const excessShare = peerShare != null ? Math.max(0, share.p - peerShare) : null;
      rows.push({
        product: pr.name,
        productKey: pr.key,
        modelCode: pr.modelCode,
        group: pr.group,
        source: pr.source,
        issueKey: c.key,
        level: c.level,
        issue: c.label,
        category: c.category,
        categoryLabel: taxonomy.categoryLabel(c.category),
        hits: c.k,
        reviews: pr.reviews,
        share,
        peer: peerShare == null ? null : { share: peerShare, reviews: peerN, products: peerMembers },
        price: pr.price,
        unitsPer30: pr.unitsPer30 == null ? null : Number(pr.unitsPer30.toFixed(1)),
        buyersPer30: perMonth,
        valuePer30: perMonth && pr.price ? scale(perMonth, pr.price) : null,
        buyersLifetime: lifetime,
        valueLifetime: lifetime && pr.price ? scale(lifetime, pr.price) : null,
        excessBuyersPer30: excessShare != null && pr.unitsPer30 != null ? excessShare * pr.unitsPer30 : null,
        excessValuePer30: excessShare != null && pr.unitsPer30 != null && pr.price ? excessShare * pr.unitsPer30 * pr.price : null,
        test: test ? { z: Number(test.z.toFixed(2)), p: test.p, method: 'fisher-một-phía' } : null,
        period: pr.period
      });
    }
  }
  // Cao hơn nhóm: các dòng lệch về phía xấu, kiểm định Fisher một phía, hiệu chỉnh BH
  const tested = rows.filter((r) => r.test);
  const bh = benjaminiHochberg(tested.map((r) => ({ p: r.test.p })));
  tested.forEach((r, i) => { r.aboveGroup = Boolean(bh[i]?.significant); r.test.q = bh[i]?.qValue ?? null; });
  for (const r of rows) if (r.aboveGroup === undefined) r.aboveGroup = false;

  // 4. Tổng cả shop trong 30 ngày: theo tỉ lệ khiếu nại chung của từng sản phẩm (mỗi khách
  //    tính một lần dù nêu nhiều lỗi), chỉ các sản phẩm đo được tốc độ bán
  let buyers = { est: 0, low: 0, high: 0 };
  let value = { est: 0, low: 0, high: 0 };
  let unitsPer30 = 0;
  let salesPer30 = 0;
  let measuredProducts = 0;
  for (const pr of products) {
    if (pr.unitsPer30 == null) continue;
    measuredProducts += 1;
    const b = range(pr.complaintShare, pr.unitsPer30);
    buyers = { est: buyers.est + b.est, low: buyers.low + b.low, high: buyers.high + b.high };
    unitsPer30 += pr.unitsPer30;
    if (pr.price) {
      const v = scale(b, pr.price);
      value = { est: value.est + v.est, low: value.low + v.low, high: value.high + v.high };
      salesPer30 += pr.unitsPer30 * pr.price;
    }
  }
  // Nguyên nhân cấp 2 đã có nguyên nhân cấp 3 cụ thể hơn của cùng sản phẩm, cùng nhóm vấn đề
  // ("Lỗi kỹ thuật" chứa "Nóng yếu"): xếp sau, vì cấp 3 mới giao được việc
  const l3Cats = new Set(rows.filter((r) => r.level === 'L3').map((r) => `${r.productKey}|${r.category}`));
  for (const r of rows) r.coveredByL3 = r.level === 'L2' && l3Cats.has(`${r.productKey}|${r.category}`);
  // Thứ tự: lỗi cao hơn nhóm hàng (shop sửa được) trước, rồi tiền hàng dính lỗi 30 ngày, rồi cả
  // đời, rồi số khách nêu (khi chưa có số bán)
  const rank = (r) => (r.aboveGroup ? 1e15 : 0) + (r.coveredByL3 ? 0 : 1e14)
    + (r.valuePer30?.est || 0) * 1e3 + (r.valueLifetime?.est || 0) / 1e3 + r.hits;
  rows.sort((a, b) => rank(b) - rank(a));
  const sources = [...new Set(products.map((p) => p.source))];

  return {
    available: products.length > 0,
    sources,
    productsMeasured: products.length,
    // Tỉ lệ đánh giá nêu vấn đề trên mọi sản phẩm đo được (mỗi khách tính một lần)
    complaintShare: (() => {
      const n = products.reduce((s, p) => s + p.reviews, 0);
      const k = products.reduce((s, p) => s + p.complaints, 0);
      const w = wilsonInterval(k, n);
      return n ? { p: Number(w.p.toFixed(4)), low: Number(w.low.toFixed(4)), high: Number(w.high.toFixed(4)), k, n } : null;
    })(),
    benchmarkProducts: peerProducts.filter((p) => !ownKeys.has(p.key)).length,
    productsWithVelocity: measuredProducts,
    monthly: measuredProducts ? {
      unitsSold: round(unitsPer30),
      salesValue: round(salesPer30),
      buyersWithIssue: roundRange(buyers),
      valueWithIssue: roundRange(value)
    } : null,
    // Số bán và tỉ lệ khiếu nại từng sản phẩm (để quy đổi kết quả kế hoạch ra khách và tiền)
    products: products.slice().sort((a, b) => (b.unitsPer30 || 0) - (a.unitsPer30 || 0)).slice(0, 60).map((p) => ({
      name: p.name,
      modelCode: p.modelCode,
      group: p.group,
      source: p.source,
      price: round(p.price),
      quantitySold: p.quantitySold,
      unitsPer30: p.unitsPer30 == null ? null : Number(p.unitsPer30.toFixed(1)),
      reviews: p.reviews,
      complaints: p.complaints,
      complaintShare: Number(p.complaintShare.p.toFixed(4))
    })),
    rows: rows.slice(0, 30).map((r) => ({
      ...r,
      share: { p: Number(r.share.p.toFixed(4)), low: Number(r.share.low.toFixed(4)), high: Number(r.share.high.toFixed(4)), n: r.share.n },
      peer: r.peer ? { ...r.peer, share: Number(r.peer.share.toFixed(4)) } : null,
      buyersPer30: roundRange(r.buyersPer30),
      valuePer30: roundRange(r.valuePer30),
      buyersLifetime: roundRange(r.buyersLifetime),
      valueLifetime: roundRange(r.valueLifetime),
      excessBuyersPer30: r.excessBuyersPer30 == null ? null : Number(r.excessBuyersPer30.toFixed(1)),
      excessValuePer30: round(r.excessValuePer30),
      price: round(r.price)
    })),
    method: {
      minReviews: MIN_REVIEWS,
      minHits: MIN_HITS,
      recentDays: RECENT_DAYS,
      velocityLookbackDays: VELOCITY_LOOKBACK_DAYS,
      assumptions: [
        'Người viết đánh giá đại diện cho người mua của chính sản phẩm đó.',
        'Giá là giá niêm yết lúc chụp gần nhất (Tiki) hoặc giá bán trung bình trong file đơn.',
        'Nhóm hàng gồm ít nhất 2 sản phẩm khác cùng loại, chỉ tính đánh giá cùng khoảng thời gian; lỗi cấp 3 chỉ so với sản phẩm cũng đã gán cấp 3. Nhãn hai bên có thể đến từ nguồn khác nhau (người duyệt, mô hình).',
        'Tiền hàng dính lỗi là giá trị hàng đã bán cho người gặp lỗi (có thể phải đổi, trả, bảo hành), không phải doanh thu đã mất.'
      ]
    }
  };
}

module.exports = { computeImpact, salesFromSnapshots, salesFromOrders, peerGroupOf, issuesOf, MIN_REVIEWS, MIN_HITS };
