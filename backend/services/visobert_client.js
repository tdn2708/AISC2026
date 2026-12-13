/**
 * CẦU NỐI TỚI DỊCH VỤ VISOBERT
 * ==================================================================
 * ViSoBERT (Nguyen và cs., EMNLP 2023) là mô hình ngôn ngữ huấn luyện
 * trên văn bản mạng xã hội tiếng Việt — đúng loại văn bản của phản hồi
 * TMĐT: teencode, emoji, viết tắt. Mô hình chạy trong dịch vụ Python
 * riêng (`nlp_service/`), backend gọi sang qua HTTP.
 *
 * NGUYÊN TẮC SUY GIẢM, giống hệt cách xử lý khóa API ở ai_analyzer.js:
 * dịch vụ tắt, lỗi hay chậm thì mọi hàm ở đây trả `null`, và nơi gọi lùi
 * về lớp luật. Không một tính năng thống kê nào phụ thuộc vào dịch vụ này.
 *
 * HAI MỨC SẴN SÀNG:
 *   - reachable + encoderLoaded: dùng được vector nhúng (tầng T2)
 *   - finetuned: có checkpoint tinh chỉnh, mới được lấy nhãn dự đoán
 */

const axios = require('axios');
const taxonomy = require('./taxonomy');
const { normalize, maskPII, stripHtml } = require('./normalizer');

const INPUT_MODES = ['masked', 'normalized'];
const STATUS_TTL_MS = 15 * 1000;
// Khớp MAX_TEXTS = 32 của nlp_service/service.py (mục 3.5 kế hoạch v5)
const CHUNK_SIZE = 32;
const CACHE_LIMIT = 20000;

function config() {
  const raw = process.env.VISOBERT_URL;
  // Dịch vụ suy luận TẮT MẶC ĐỊNH khi chưa đặt VISOBERT_URL (hoặc đặt off/false/0)
  const trimmed = raw == null ? '' : raw.trim();
  const enabled = Boolean(trimmed) && !['off', 'false', '0'].includes(trimmed.toLowerCase());
  const mode = process.env.VISOBERT_INPUT_MODE;
  return {
    enabled,
    url: (enabled ? trimmed : 'http://127.0.0.1:8001').replace(/\/+$/, ''),
    timeoutMs: Number(process.env.VISOBERT_TIMEOUT_MS) || 30000,
    healthTimeoutMs: Number(process.env.VISOBERT_HEALTH_TIMEOUT_MS) || 8000,
    // Hỗ trợ cả VISOBERT_KEY (mục 3.5) và VISOBERT_API_KEY (tương thích cũ)
    apiKey: (process.env.VISOBERT_KEY || process.env.VISOBERT_API_KEY || '').trim(),
    configured: enabled,
    inputMode: INPUT_MODES.includes(mode) ? mode : 'masked',
    trustSignals: process.env.VISOBERT_TRUST_SIGNALS === '1',
    confL2: Number(process.env.VISOBERT_CONF_L2) || 0.65,
    confL3: Number(process.env.VISOBERT_CONF_L3) || 0.50,
    confNone: Number(process.env.VISOBERT_CONF_NONE) || 0.80
  };
}

/**
 * TIỀN XỬ LÝ ĐẦU VÀO MÔ HÌNH — dùng chung cho LÚC HUẤN LUYỆN (qua
 * scripts/prepare_nlp_data.js) và LÚC CHẠY THẬT. Hai bên lệch nhau dù
 * chỉ một bước là mô hình nhìn thấy phân phối khác với lúc học.
 *
 *   masked     chỉ che PII và gỡ HTML; GIỮ teencode, emoji, chữ hoa.
 *              Mặc định, vì ViSoBERT được huấn luyện trên chính dạng văn
 *              bản thô này.
 *   normalized đi qua toàn bộ normalizer (dịch teencode, emoji thành chữ).
 *              Giữ lại để chạy ablation.
 *
 * Tiền tố "[N sao] [loại hàng] " chỉ thêm khi checkpoint được huấn luyện với nó
 * (meta inputRating, inputProductType). PII luôn bị che ở cả hai chế độ — văn
 * bản chưa che không bao giờ rời khỏi tiến trình Node.
 *
 * Dịch vụ TẮT khi chưa đặt VISOBERT_URL (prod không có dịch vụ này; trước đây
 * backend vẫn gọi thử 127.0.0.1:8001 ở mỗi lần kiểm trạng thái). start-demo.ps1
 * tự đặt VISOBERT_URL khi mở dịch vụ ở máy.
 */
/** Header gửi kèm mọi lệnh gọi sang dịch vụ */
function authHeaders(cfg = config()) {
  if (!cfg.apiKey) return {};
  return {
    Authorization: `Bearer ${cfg.apiKey}`,
    'X-Api-Key': cfg.apiKey
  };
}

/**
 * Tiền xử lý DÙNG CHUNG cho lúc huấn luyện và lúc chạy thật.
 * Checkpoint huấn luyện kèm số sao (meta.inputRating = true) nhận tiền tố
 * "[1 sao] " — tín hiệu mạnh nhất để nhận ra câu mỉa mai trên sàn. Không có
 * số sao (Facebook, TikTok) thì không có tiền tố, đúng như lúc huấn luyện.
 */
const RATING_PREFIX = (rating) => (Number.isFinite(rating) && rating >= 1 && rating <= 5 ? `[${Math.round(rating)} sao] ` : '');
const PRODUCT_TYPE_PREFIX = (productType) => {
  const s = String(productType || '').normalize('NFC').replace(/[[\]]/g, '').trim();
  return s ? `[${s}] ` : '';
};

function prepareInput(text, mode = 'masked', rating = null, productType = null) {
  const body = mode === 'normalized'
    ? normalize(text).normalized
    : maskPII(stripHtml(text)).text.replace(/\s+/g, ' ').trim();
  return RATING_PREFIX(rating) + PRODUCT_TYPE_PREFIX(productType) + body;
}

let statusCache = { at: 0, value: null };

function invalidateStatus() {
  statusCache = { at: 0, value: null };
}

async function status({ fresh = false } = {}) {
  const cfg = config();
  if (!cfg.enabled) {
    return {
      enabled: false, reachable: false, encoderLoaded: false, finetuned: false,
      canLabel: false, canScoreSpam: false, canLabelRoot: false,
      reason: 'Dịch vụ ViSoBERT đang tắt mặc định (đặt VISOBERT_URL để bật)'
    };
  }
  if (!fresh && statusCache.value && Date.now() - statusCache.at < STATUS_TTL_MS) {
    return statusCache.value;
  }

  let value;
  try {
    const { data } = await axios.get(`${cfg.url}/health`, { timeout: cfg.healthTimeoutMs, headers: authHeaders(cfg) });
    const checkpoint = data.checkpoint || null;
    const tasks = checkpoint?.trainedTasks || {};
    // Chỉ coi là "đã tinh chỉnh" cho mục đích gán nhãn khi hai đầu ra cốt
    // lõi đều đã được huấn luyện; checkpoint chỉ học spam thì không gán nhãn ABSA được
    const canLabel = Boolean(data.finetuned && tasks.sentiment && tasks.category);
    value = {
      enabled: true,
      reachable: true,
      url: cfg.url,
      encoderLoaded: Boolean(data.encoderLoaded),
      finetuned: Boolean(data.finetuned),
      canLabel,
      canScoreSpam: Boolean(data.finetuned && tasks.spam),
      canLabelRoot: Boolean(data.finetuned && tasks.root),
      checkpoint,
      // Mô hình phải nhận đầu vào đúng kiểu nó đã học, bất kể cấu hình hiện tại
      inputMode: checkpoint?.inputMode || cfg.inputMode,
      reason: data.finetuned
        ? (canLabel ? null : 'Checkpoint chưa huấn luyện đủ hai đầu ra cảm xúc và danh mục')
        : 'Dịch vụ đang chạy nhưng chưa có checkpoint tinh chỉnh — mới dùng được vector nhúng'
    };
  } catch (e) {
    value = {
      enabled: true, reachable: false, encoderLoaded: false, finetuned: false,
      canLabel: false, canScoreSpam: false, url: cfg.url,
      // Câu này hiện ra cho người xem web (màn Lab): nói điều họ cần biết, không
      // lộ địa chỉ nội bộ. Chi tiết kỹ thuật để ở `detail` và trong log.
      reason: cfg.configured
        ? 'Dịch vụ mô hình ViSoBERT đang khởi động hoặc tạm thời không truy cập được.'
        : 'Máy chủ này chưa được nối với dịch vụ mô hình ViSoBERT.',
      detail: e.code || e.message
    };
  }
  statusCache = { at: Date.now(), value };
  return value;
}

/** Bộ nhớ đệm có giới hạn: phản hồi cũ không đổi nội dung nên không cần tính lại */
function makeCache() {
  const map = new Map();
  return {
    get: (k) => map.get(k),
    has: (k) => map.has(k),
    set(k, v) {
      if (map.size >= CACHE_LIMIT) map.delete(map.keys().next().value);
      map.set(k, v);
    },
    clear: () => map.clear()
  };
}

const embedCache = makeCache();
const predictCache = makeCache();

async function postChunked(path, inputs, key) {
  const cfg = config();
  const out = [];
  for (let i = 0; i < inputs.length; i += CHUNK_SIZE) {
    const { data } = await axios.post(
      `${cfg.url}${path}`,
      { texts: inputs.slice(i, i + CHUNK_SIZE) },
      { timeout: cfg.timeoutMs, headers: authHeaders(cfg) }
    );
    out.push(...data[key]);
  }
  return out;
}

/** Gọi dịch vụ chỉ cho phần chưa có trong bộ đệm, rồi trả đủ theo thứ tự đầu vào */
async function cachedCall(cache, cacheKeyPrefix, path, key, inputs, transform = (x) => x) {
  const missing = [...new Set(inputs)].filter((x) => !cache.has(cacheKeyPrefix + x));
  if (missing.length) {
    const results = await postChunked(path, missing, key);
    missing.forEach((input, i) => cache.set(cacheKeyPrefix + input, transform(results[i])));
  }
  return inputs.map((input) => cache.get(cacheKeyPrefix + input) ?? null);
}

/** Vector nhúng từ trọng số gốc (không cần tinh chỉnh). Lỗi -> null */
async function embed(texts) {
  if (!Array.isArray(texts) || texts.length === 0) return [];
  const s = await status();
  if (!s.reachable || !s.encoderLoaded) return null;
  const mode = config().inputMode;
  try {
    const inputs = texts.map((t) => prepareInput(t, mode));
    return await cachedCall(embedCache, `${mode}|`, '/embed', 'vectors', inputs, (v) => Float32Array.from(v));
  } catch (e) {
    console.warn('[VISOBERT] Lỗi /embed, bỏ qua vector nhúng:', e.message);
    invalidateStatus();
    return null;
  }
}

/**
 * LỚP AN TOÀN SAU MÔ HÌNH.
 * Mô hình học lối tắt "nhắc tới shipper = khiếu nại thái độ shipper" (dữ liệu
 * huấn luyện chỉ có shipper trong lời chê). Khi câu là lời khen người giao
 * hàng và không có từ chê thái độ nào, khía cạnh đó bị gỡ và ghi lại lý do —
 * không im lặng sửa kết quả. Xem taxonomy.isCourierPraise.
 */
function guardPrediction(pred, rawText) {
  if (!pred) return pred;
  const flagged = pred.cause === 'CourierAttitude' ||
    (Array.isArray(pred.categories) && pred.categories.some((c) => c.cause === 'CourierAttitude'));
  if (!flagged || !taxonomy.isCourierPraise(normalize(rawText).normalized)) return pred;

  const categories = (pred.categories || []).filter((c) => c.cause !== 'CourierAttitude');
  const out = {
    ...pred,
    categories,
    guard: {
      removed: 'Delivery.CourierAttitude',
      reason: 'Câu khen người giao hàng, không có từ chê thái độ nào — gỡ khía cạnh khiếu nại mà mô hình gán do lối tắt học từ dữ liệu huấn luyện'
    }
  };
  if (pred.cause === 'CourierAttitude') {
    const top = categories[0] || null;
    out.category = top ? top.category : null;
    out.categoryConfidence = top ? top.p : pred.noneProbability ?? null;
    out.cause = top ? top.cause : null;
    out.causeConfidence = top ? top.causeConfidence : null;
  }
  return out;
}

/**
 * Dự đoán thô từ checkpoint tinh chỉnh. Chưa tinh chỉnh hoặc lỗi -> null.
 * `cache: false` chạy thẳng, không dùng bộ đệm — dùng khi cần ĐO tốc độ thật,
 * vì đọc từ đệm sẽ cho ra một con số throughput không có thật.
 */
async function predict(texts, { cache = true, ratings = null, productTypes = null } = {}) {
  if (!Array.isArray(texts) || texts.length === 0) return [];
  const s = await status();
  if (!s.finetuned) return null;
  try {
    // Chỉ thêm số sao / loại hàng khi checkpoint được huấn luyện với tiền tố tương ứng
    const useRating = Boolean(s.checkpoint?.inputRating);
    const useProductType = Boolean(s.checkpoint?.inputProductType);
    const inputs = texts.map((t, i) => prepareInput(
      t,
      s.inputMode,
      useRating && ratings ? ratings[i] : null,
      useProductType && productTypes ? productTypes[i] : null
    ));
    const guard = (preds) => preds.map((p, i) => guardPrediction(p, texts[i]));
    if (!cache) return guard(await postChunked('/predict', inputs, 'predictions'));
    // Khóa đệm gắn với thời điểm train: đổi checkpoint thì kết quả cũ tự vô hiệu
    const prefix = `${s.checkpoint?.trainedAt || 'ckpt'}|${s.inputMode}|`;
    return guard(await cachedCall(predictCache, prefix, '/predict', 'predictions', inputs));
  } catch (e) {
    console.warn('[VISOBERT] Lỗi /predict, lùi về tầng dự phòng:', e.message);
    invalidateStatus();
    return null;
  }
}

/**
 * Phơi quá trình suy luận của một câu (token, phân bố xác suất, mức ảnh
 * hưởng từng từ) cho màn hình trình diễn. Không dùng bộ đệm: mỗi lần gọi là
 * một lần chạy thật, để thời gian đo hiển thị ra là thời gian thật.
 */
async function explain(text) {
  const s = await status();
  if (!s.finetuned) return null;
  const cfg = config();
  try {
    const input = prepareInput(text, s.inputMode);
    const { data } = await axios.post(`${cfg.url}/explain`, { text: input }, { timeout: cfg.timeoutMs, headers: authHeaders(cfg) });
    return { ...data, prediction: guardPrediction(data.prediction, text), inputMode: s.inputMode, checkpoint: s.checkpoint };
  } catch (e) {
    console.warn('[VISOBERT] Lỗi /explain:', e.message);
    invalidateStatus();
    return null;
  }
}

const round2 = (x) => (Number.isFinite(x) ? Number(x.toFixed(2)) : null);

/** Nhãn danh mục của mô hình chỉ được nhận khi nằm trong taxonomy hiện hành */
function taxonomyLabels(pred) {
  const category = pred && pred.category && taxonomy.TAXONOMY[pred.category] ? pred.category : null;
  const cause = category ? taxonomy.normalizeCause(category, pred.cause) : null;
  const sentiment = ['Positive', 'Negative', 'Neutral'].includes(pred?.sentiment)
    ? pred.sentiment
    : 'Neutral';
  return { category, cause, sentiment };
}

/**
 * Mọi khía cạnh mô hình phát hiện, đã ép về taxonomy.
 * Mô hình đa nhãn trả `categories`; checkpoint một nhãn đời cũ chỉ có nhãn
 * chính, nên hàm này dựng lại danh sách một phần tử cho nó.
 */
function detectedAspects(pred) {
  const list = Array.isArray(pred?.categories) && pred.categories.length
    ? pred.categories
    : [{ category: pred?.category, p: pred?.categoryConfidence, cause: pred?.cause, causeConfidence: pred?.causeConfidence }];

  return list
    .flatMap((d) => {
      const category = d.category && taxonomy.TAXONOMY[d.category] ? d.category : null;
      if (!category) return [];
      // Nhiều nguyên nhân CÙNG nhóm ("giao chậm, hộp móp"): mỗi nguyên nhân vượt
      // ngưỡng là một khía cạnh riêng. Checkpoint cũ không có `causes` thì như trước.
      const causes = Array.isArray(d.causes) && d.causes.length > 1
        ? d.causes.map((c) => ({ cause: c.cause, p: c.p, uncertain: false }))
        : [{ cause: d.cause, p: d.causeConfidence, uncertain: Boolean(d.causeUncertain) }];
      return causes.map((c) => {
        const cause = taxonomy.normalizeCause(category, c.cause);
        return {
          category,
          categoryLabel: taxonomy.categoryLabel(category),
          cause,
          causeLabel: taxonomy.causeLabel(category, cause),
          owner: taxonomy.categoryOwner(category),
          confidence: round2(d.p),
          causeConfidence: round2(c.p),
          // Nguyên nhân dưới ngưỡng vẫn được nêu, nhưng phải hiện rõ là chưa chắc
          causeUncertain: c.uncertain
        };
      });
    });
}

/** Dạng kết quả của analyzeFeedbackBatch, để các tầng sau không phải biết nguồn nhãn */
function toAnalysis(pred) {
  const { category, cause, sentiment } = taxonomyLabels(pred);
  const catLabel = category ? taxonomy.categoryLabel(category) : null;
  const causeLbl = category ? taxonomy.causeLabel(category, cause) : null;
  const aspects = detectedAspects(pred);
  const rawRoots = Array.isArray(pred?.rootCauseKeys)
    ? pred.rootCauseKeys
    : Array.isArray(pred?.rootCauses)
      ? pred.rootCauses.map((x) => (typeof x === 'string' ? x : x?.root))
      : [];
  const rootCauses = taxonomy.normalizeRootCauses(rawRoots, { nonComplaint: !category });
  const hasRootHead = Array.isArray(pred?.rootCauses) || Array.isArray(pred?.rootCauseKeys);

  return {
    // Danh mục CHÍNH dùng cho bản ghi và cho mọi chỉ số đếm theo danh mục
    category: category || 'Other',
    subCategory: cause,
    rootCauses,
    sentiment,
    // Toàn bộ khía cạnh: một phản hồi thật thường nêu nhiều vấn đề cùng lúc
    aspects: aspects.map((a) => ({
      aspect: a.causeLabel || a.categoryLabel,
      category: a.category,
      cause: a.cause,
      owner: a.owner,
      // Taxonomy chỉ liệt kê nguyên nhân khiếu nại, nên khía cạnh bóc được luôn tiêu cực
      polarity: 'Negative',
      confidence: a.causeConfidence ?? a.confidence
    })),
    // ViSoBERT ở đây không làm nhận diện thực thể; để trống thay vì đoán
    entities: {},
    aiSummary: aspects.length
      ? aspects.map((a) => `${a.categoryLabel} — ${a.causeLabel || 'chưa rõ nguyên nhân'}`).join(' · ')
      : (category ? `${catLabel} — ${causeLbl || 'chưa rõ nguyên nhân'}` : 'Không thuộc nhóm khiếu nại nào trong taxonomy'),
    labelledBy: 'visobert',
    // Checkpoint v4 có đầu ra mỉa mai riêng; bản cũ không có thì để trống
    ...(Number.isFinite(pred?.sarcasmProbability) ? { sarcasm: pred.sarcasmProbability >= 0.5, sarcasmProbability: round2(pred.sarcasmProbability) } : {}),
    modelConfidence: {
      sentiment: round2(pred?.sentimentConfidence),
      category: round2(pred?.categoryConfidence),
      cause: round2(pred?.causeConfidence),
      causeUncertain: Boolean(pred?.causeUncertain),
      none: round2(pred?.noneProbability),
      root: round2(pred?.rootConfidence),
      hasRootHead
    }
  };
}

/**
 * Cổng tự tin cho thứ tự gán nhãn ViSoBERT v5 trước, LLM sau (mục 3.5.2):
 *  - Không phải khiếu nại chắc chắn (`Other`, không tiêu cực, không mỉa mai, none/cat >= confNone) -> nhận luôn.
 *  - Khiếu nại có L2 chắc (`!causeUncertain`, p(L2) >= confL2): nếu L2 có bộ L3 gia dụng
 *    và checkpoint có đầu `root` thì cần thêm L3 đạt ngưỡng (`p(L3) >= confL3`).
 *  - Câu chưa đủ chắc -> chuyển sang LLM xử lý.
 */
function isConfidentPrediction(analysis, opts = {}) {
  if (!analysis || analysis.labelledBy !== 'visobert') return false;
  const cfg = config();
  const l2Min = opts.confL2 ?? cfg.confL2;
  const l3Min = opts.confL3 ?? cfg.confL3;
  const noneMin = opts.confNone ?? cfg.confNone;
  const mc = analysis.modelConfidence || {};

  // Câu nghi mỉa mai luôn để tầng sau / LLM kiểm tra kỹ hơn
  if (analysis.sarcasm === true) return false;

  if (!analysis.category || analysis.category === 'Other') {
    if (analysis.sentiment === 'Negative') return false;
    const pNone = mc.none ?? mc.category ?? 0;
    return pNone >= noneMin;
  }

  if (!analysis.subCategory || mc.causeUncertain) return false;
  if ((mc.cause ?? 0) < l2Min) return false;

  // Yêu cầu L3 theo loại khiếu nại, không theo khả năng của checkpoint.
  // Model cũ thiếu head root phải chuyển sang LLM/người duyệt, không được coi là đã xong.
  const needsL3 = taxonomy.rootCausesFor(analysis.subCategory).length > 0 && opts.isAppliance !== false;
  if (needsL3) {
    return Array.isArray(analysis.rootCauses) && analysis.rootCauses.length > 0 && (mc.root ?? 0) >= l3Min;
  }
  return true;
}

/** Dạng dự đoán mà khung đánh giá (evaluation/) dùng */
function toBaselinePrediction(pred) {
  const { category, cause, sentiment } = taxonomyLabels(pred);
  const rootCauses = taxonomy.normalizeRootCauses(pred?.rootCauseKeys || [], { nonComplaint: !category });
  return { category, cause, rootCauses, sentiment, labelledBy: 'visobert' };
}

/** Gán nhãn theo lô bằng ViSoBERT; trả null nếu checkpoint chưa gán nhãn được */
async function predictAnalysis(texts, ratings = null, productTypes = null) {
  const s = await status();
  if (!s.canLabel) return null;
  const preds = await predict(texts, { ratings, productTypes });
  return preds ? preds.map(toAnalysis) : null;
}

/**
 * Tín hiệu mô hình cho Trust Layer, căn thẳng hàng với mảng feedbacks.
 * Bật bằng VISOBERT_TRUST_SIGNALS=1 — mặc định tắt, vì lần chạy đầu phải
 * nhúng toàn bộ kho phản hồi (các lần sau dùng bộ đệm).
 */
async function trustSignals(feedbacks) {
  const cfg = config();
  if (!cfg.trustSignals || !Array.isArray(feedbacks) || feedbacks.length === 0) return null;

  const s = await status();
  if (!s.reachable) return null;

  const texts = feedbacks.map((f) => String(f.originalText || ''));
  const [vectors, preds] = await Promise.all([
    embed(texts),
    s.canScoreSpam ? predict(texts) : Promise.resolve(null)
  ]);
  if (!vectors && !preds) return null;

  return {
    signals: feedbacks.map((_, i) => ({
      embedding: vectors ? vectors[i] : null,
      spamScore: preds && Number.isFinite(preds[i]?.spamProbability) ? preds[i].spamProbability : null
    })),
    meta: {
      embeddings: vectors ? vectors.filter(Boolean).length : 0,
      spamScores: preds ? preds.length : 0,
      checkpointTrainedAt: s.checkpoint?.trainedAt || null
    }
  };
}

// ==================================================================
// KẾT QUẢ MÔ HÌNH DO TRÌNH DUYỆT TÍNH (src/lib/visobertBrowser.js)
// ==================================================================
// Khi máy chủ không có dịch vụ mô hình, trình duyệt tự chạy bản ONNX của cùng
// checkpoint rồi gửi kết quả lên để đi tiếp qua đúng các tầng phía sau (lọc rác,
// lớp an toàn, gán bộ phận). Dữ liệu này đến từ phía người dùng: chỉ nhận các
// trường đã biết, đúng kiểu, có giới hạn — và chỉ dùng cho màn trình diễn,
// không bao giờ được ghi vào kho dữ liệu.

const num01 = (v) => (Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);
const shortStr = (v, max = 60) => (typeof v === 'string' ? v.slice(0, max) : null);
const SENTIMENTS = ['Positive', 'Negative', 'Neutral'];

function sanitizeClientPrediction(p) {
  if (!p || typeof p !== 'object') return null;
  const cats = Array.isArray(p.categories) ? p.categories.slice(0, 8) : [];
  return {
    sentiment: SENTIMENTS.includes(p.sentiment) ? p.sentiment : 'Neutral',
    sentimentConfidence: num01(p.sentimentConfidence),
    category: shortStr(p.category, 40),
    categoryConfidence: num01(p.categoryConfidence),
    cause: shortStr(p.cause, 60),
    causeConfidence: num01(p.causeConfidence),
    causeUncertain: Boolean(p.causeUncertain),
    noneProbability: num01(p.noneProbability),
    spamProbability: num01(p.spamProbability),
    ...(Array.isArray(p.rootCauseKeys) ? { rootCauseKeys: taxonomy.normalizeRootCauses(p.rootCauseKeys) } : {}),
    ...(num01(p.rootConfidence) != null ? { rootConfidence: num01(p.rootConfidence) } : {}),
    categories: cats
      .filter((c) => c && typeof c === 'object')
      .map((c) => ({
        category: shortStr(c.category, 40),
        p: num01(c.p),
        cause: shortStr(c.cause, 60),
        causeConfidence: num01(c.causeConfidence),
        causeUncertain: Boolean(c.causeUncertain)
      }))
  };
}

const numArr = (a, max) => (Array.isArray(a) ? a.slice(0, max).map((v) => (Number.isFinite(v) ? v : 0)) : []);
const distArr = (a, max = 40) =>
  Array.isArray(a) ? a.slice(0, max).filter((r) => r && typeof r === 'object').map((r) => ({ label: shortStr(r.label, 60), p: num01(r.p) ?? 0 })) : null;

/** Kết quả /explain do trình duyệt tính -> cùng dạng visobert.explain() trả về */
function sanitizeClientExplain(e, rawText) {
  if (!e || typeof e !== 'object') return null;
  const prediction = sanitizeClientPrediction(e.prediction);
  if (!prediction) return null;
  const imp = e.importance && typeof e.importance === 'object' ? e.importance : null;
  const importance = imp
    ? Object.fromEntries(['category', 'sentiment'].filter((k) => imp[k]).map((k) => [k, {
        target: shortStr(imp[k].target, 60),
        base: num01(imp[k].base),
        measure: 'log-odds',
        values: numArr(imp[k].values, 60),
        probAfter: numArr(imp[k].probAfter, 60)
      }]))
    : null;
  return {
    modelInput: shortStr(e.modelInput, 2000),
    tokens: Array.isArray(e.tokens) ? e.tokens.slice(0, 300).map((t) => shortStr(t, 40) ?? '') : [],
    tokenCount: Number.isInteger(e.tokenCount) ? e.tokenCount : null,
    maxLength: Number.isInteger(e.maxLength) ? e.maxLength : null,
    truncated: Boolean(e.truncated),
    device: 'trình duyệt (WebAssembly)',
    timings: e.timings && typeof e.timings === 'object'
      ? Object.fromEntries(['tokenizeMs', 'inferenceMs', 'explainMs'].map((k) => [k, Number.isFinite(e.timings[k]) ? e.timings[k] : null]))
      : null,
    words: Array.isArray(e.words) ? e.words.slice(0, 60).map((w) => shortStr(w, 60) ?? '') : [],
    distributions: {
      sentiment: distArr(e.distributions?.sentiment, 5),
      category: distArr(e.distributions?.category, 12),
      cause: distArr(e.distributions?.cause, 5),
      spam: num01(e.distributions?.spam)
    },
    importance,
    multiLabel: Boolean(e.multiLabel),
    thresholds: e.thresholds && typeof e.thresholds === 'object'
      ? { category: num01(e.thresholds.category), cause: num01(e.thresholds.cause) }
      : null,
    calibrated: false,
    calibration: null,
    prediction: guardPrediction(prediction, rawText),
    inputMode: 'masked',
    runtime: 'browser',
    checkpoint: { trainedAt: shortStr(e.trainedAt, 40) }
  };
}

module.exports = {
  sanitizeClientPrediction,
  sanitizeClientExplain,
  INPUT_MODES,
  config,
  prepareInput,
  status,
  invalidateStatus,
  embed,
  predict,
  explain,
  predictAnalysis,
  trustSignals,
  toAnalysis,
  isConfidentPrediction,
  toBaselinePrediction,
  detectedAspects,
  guardPrediction,
  _clearCaches: () => { embedCache.clear(); predictCache.clear(); }
};
