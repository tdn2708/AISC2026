/**
 * ĐƯA PHẢN HỒI THU THẬP ĐƯỢC VÀO KHO
 * ==================================================================
 * Dùng chung cho POST /scrape (một đường dẫn) và bộ thu thập hàng loạt
 * (scripts/collect_real.js), để hai đường cùng che thông tin cá nhân, cùng
 * giữ dữ kiện sàn xác nhận và cùng chống trùng theo một cách.
 */

const crypto = require('crypto');
const normalizer = require('./normalizer');
const taxonomy = require('./taxonomy');
const { modelCodeOf } = require('./product_group');
const { saltReady } = require('./pii_salt');

const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');

/**
 * Khóa chống trùng. Có mã đánh giá của sàn thì dùng mã đó — ổn định tuyệt đối,
 * kể cả khi nội dung bị sửa hay tên hiển thị đã che. Không có thì ghép nguồn,
 * sản phẩm, tác giả, ngày và nội dung như trước.
 */
function dedupKey(doc) {
  const reviewId = doc.platformFacts?.reviewId;
  if (reviewId != null) return sha1(`${doc.source}|review|${reviewId}`);
  const day = doc.timestamp instanceof Date && !Number.isNaN(doc.timestamp.getTime())
    ? doc.timestamp.toISOString().slice(0, 10)
    : '';
  const text = normalizer.canonicalize(doc.originalText).toLowerCase().replace(/\s+/g, ' ').trim();
  if (doc.collectedVia === 'import') {
    // File shop nạp: tên đã che dễ trùng ("Nguyễn Văn An" và "Nguyễn Văn Anh" đều là
    // "Nguyễn V. A."), nên dùng mã khách ẩn danh nếu có; dòng không có ngày mang
    // chung ngày nạp nên thêm vị trí dòng trong file (nạp lại đúng file vẫn bỏ trùng).
    // Không thế thì hai khách khác nhau cùng viết "hàng tốt" bị gộp làm một.
    return sha1([doc.source, doc.productName, doc.customerId || doc.author, day, text, doc.importRef || '', 'import'].join('\u0001'));
  }
  return sha1([doc.source, doc.productName, doc.author, day, text].join('\u0001'));
}

/**
 * Tính khóa chống trùng ngay từ bản ghi thô TRƯỚC khi gọi mô hình gán nhãn.
 * Kết quả trùng khớp tuyệt đối với `dedupKey(doc)` sau `buildFeedbackDocs`.
 */
function dedupKeyRaw(review, meta = {}) {
  const facts = review?.platformFacts || null;
  if (facts?.reviewId != null) {
    return dedupKey({ source: review.source, platformFacts: { reviewId: facts.reviewId } });
  }
  const productName = normalizer.decodeEntities(review?.productName || meta.fallbackProduct) || 'Sản phẩm chưa xác định';
  const author = facts ? maskName(review?.author) : review?.author;
  const customerId = review?.customerId !== undefined
    ? review.customerId
    : (facts ? pseudoCustomerId(facts.platform, facts.rawCustomerId) : null);
  const rawTs = review?.timestamp;
  const timestamp = rawTs instanceof Date ? rawTs : (rawTs ? new Date(rawTs) : null);
  const originalText = normalizer.maskPII(review?.rawText || '').text;
  return dedupKey({
    source: review?.source,
    productName,
    author,
    customerId,
    timestamp,
    originalText,
    importRef: review?.importRef,
    collectedVia: meta.collectedVia || review?.collectedVia
  });
}

/**
 * Che tên người mua (Nghị định 13/2023): giữ chữ đầu, các chữ sau còn chữ cái
 * đầu. "Quang Duy Ha" -> "Quang D. H."; tên một chữ -> "Q***".
 */
function maskName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Ẩn danh';
  if (parts.length === 1) return `${parts[0][0]}***`;
  return [parts[0], ...parts.slice(1).map((p) => `${p[0].toUpperCase()}.`)].join(' ');
}

/**
 * Mã khách ẩn danh, ổn định giữa các lần thu thập: băm mã khách của sàn kèm
 * một chuỗi bí mật, nên không suy ngược được ra tài khoản thật. Bộ phát hiện
 * hành vi tài khoản gom theo mã này thay vì tên đã che (tên che dễ trùng).
 *
 * Chưa có muối bí mật thì KHÔNG lưu mã khách (trả null): mã khách của sàn là
 * số tuần tự, băm với muối công khai thì thử ngược ra được ngay. Dữ liệu vẫn
 * vào kho và vẫn được phân tích, chỉ thiếu bước gom theo tài khoản.
 */
function pseudoCustomerId(platform, rawId) {
  if (rawId == null || !saltReady()) return null;
  const salt = process.env.PII_SALT;
  return `${String(platform).toLowerCase()}:${sha1(`${salt}|${platform}|${rawId}`).slice(0, 12)}`;
}

/**
 * Ghép kết quả thu thập với nhãn AI thành bản ghi phản hồi.
 * @param {Array} rawReviews kết quả của trình thu thập
 * @param {Array} aiResults nhãn AI, cùng thứ tự với rawReviews
 * @param {{ fallbackProduct?: string, collectedVia: string, sourceUrl?: string }} meta
 */
function buildFeedbackDocs(rawReviews, aiResults, meta) {
  const collectedAt = new Date();
  return rawReviews.map((review, index) => {
    const ai = aiResults[index] || {};
    const category = taxonomy.normalizeCategory(ai.category);
    const subCategory = taxonomy.normalizeCause(category, ai.subCategory);
    const productName = normalizer.decodeEntities(review.productName || meta.fallbackProduct) || 'Sản phẩm chưa xác định';
    const productType = review.productType || taxonomy.productTypeOf(productName) || null;
    const modelCode = review.modelCode || modelCodeOf(productName) || null;
    const rootCauses = taxonomy.normalizeRootCauses(ai.rootCauses, { nonComplaint: category === 'Other' });
    // Trường 2 của L3: lúc khách phát hiện lỗi (ON_ARRIVAL, EARLY, LATER, UNKNOWN); chỉ có khi có L3
    const failureTiming = rootCauses.length ? taxonomy.normalizeTiming(ai.failureTiming) : null;
    const facts = review.platformFacts || null;
    const { rawCustomerId, ...publicFacts } = facts || {};
    return {
      source: review.source,
      // Che số điện thoại, email... như normalizer làm cho văn bản đưa vào mô hình: không lưu thông tin cá nhân
      originalText: normalizer.maskPII(review.rawText).text,
      author: facts ? maskName(review.author) : review.author,
      customerId: facts ? pseudoCustomerId(facts.platform, rawCustomerId) : null,
      timestamp: review.timestamp,
      // Dòng nạp từ file không có ngày: timestamp là ngày nạp, không dùng cho phép so thời gian
      ...(review.timeInferred ? { timeInferred: true } : {}),
      ...(review.importRef ? { importRef: review.importRef } : {}),
      productName,
      // Mảng hàng: danh mục của sàn hoặc cột danh mục trong file shop nạp lên (product_group.js)
      productCategory: review.productCategory || meta.productCategory || null,
      // Loại hàng gia dụng suy từ tên sản phẩm (tùy chọn, dùng cho tiền tố v5 và phân tích L3)
      ...(productType ? { productType } : {}),
      ...(modelCode ? { modelCode } : {}),
      accountAgeDays: review.accountAgeDays ?? null,
      rating: review.rating ?? null,
      orderId: review.orderId ?? null,
      // Dữ kiện sàn xác nhận nằm ở cấp trên cùng để Trust Layer đọc trực tiếp
      verifiedPurchase: facts ? facts.verifiedPurchase === true : false,
      deliveredAt: facts?.deliveredAt || null,
      platformFacts: facts ? publicFacts : null,
      category,
      subCategory,
      // Nguyên nhân gốc rễ cấp 3 (L3, đa nhãn, tùy chọn; câu không phải khiếu nại là [])
      ...(rootCauses.length ? { rootCauses } : { rootCauses: [] }),
      ...(ai.rootCandidates?.length ? { rootCandidates: ai.rootCandidates } : {}),
      ...(ai.secondaryRootEvidence?.length ? { secondaryRootEvidence: ai.secondaryRootEvidence } : {}),
      ...(Array.isArray(ai.rootEvidence) ? { rootEvidence: ai.rootEvidence.filter((e) => rootCauses.includes(e?.key)) } : {}),
      ...(failureTiming ? { failureTiming } : {}),
      sentiment: ai.sentiment || 'Neutral',
      aiSummary: ai.aiSummary || null,
      entities: ai.entities || null,
      // Giữ đủ khía cạnh: mô hình đa nhãn có thể nêu nhiều vấn đề trong một phản hồi,
      // `category` chỉ là danh mục chính dùng để đếm chỉ số
      aspects: Array.isArray(ai.aspects) ? ai.aspects : [],
      // Nhãn do đâu gán (visobert / llm / rules / cascade) — để biết độ tin của nhãn
      labelledBy: ai.labelledBy || null,
      ...(ai.labelProvenance ? { labelProvenance: ai.labelProvenance } : {}),
      // Mỉa mai và các phiếu bầu nhãn (label_cascade.js); câu bất đồng chờ người duyệt
      ...(ai.sarcasm ? { sarcasm: ai.sarcasm } : {}),
      ...(ai.labelVotes ? { labelVotes: ai.labelVotes } : {}),
      needsReview: Boolean(ai.needsReview),
      collectedAt,
      collectedVia: meta.collectedVia,
      sourceUrl: meta.sourceUrl || null
    };
  });
}

/**
 * Ghi theo khóa chống trùng thay vì insertMany: cào lại cùng trang từng chèn
 * nguyên bản sao của mọi bình luận, và chính các bản sao cùng thời điểm đó bị
 * Trust Layer bắt thành "cụm đánh giá ảo".
 * @returns {Promise<{ inserted: number, duplicates: number }>}
 */
async function saveFeedbacks(db, docs) {
  if (!docs.length) return { inserted: 0, duplicates: 0 };
  for (const doc of docs) doc.dedupKey = dedupKey(doc);
  const write = await db.collection('feedbacks').bulkWrite(
    docs.map((doc) => ({
      updateOne: { filter: { dedupKey: doc.dedupKey }, update: { $setOnInsert: doc }, upsert: true }
    })),
    { ordered: false }
  );
  return { inserted: write.upsertedCount, duplicates: docs.length - write.upsertedCount };
}

/**
 * Tên hiển thị ra giao diện: luôn ở dạng che ("Quang D. H.", "l***"). Dữ liệu
 * mô phỏng và bản ghi cũ lưu tên đầy đủ; gom khách theo tên gốc vẫn chạy ở phía
 * máy chủ, chỉ chữ đi ra ngoài mới bị che. Tên đã che che lại vẫn ra chính nó.
 */
function shownName(name) {
  if (!name) return name ?? null;
  if (/^(anonymous|ẩn danh)$/i.test(String(name).trim())) return name;
  return maskName(name);
}

module.exports = { dedupKey, dedupKeyRaw, maskName, shownName, pseudoCustomerId, buildFeedbackDocs, saveFeedbacks };
