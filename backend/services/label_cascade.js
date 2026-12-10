/**
 * GÁN NHÃN NHIỀU TẦNG CHO DỮ LIỆU THẬT
 * ==================================================================
 *   1. Mô hình chính gán nhãn (ViSoBERT nếu có, không thì LLM; LLM nhận cả
 *      số sao và được dặn cách nhận ra mỉa mai).
 *   2. Luật mỉa mai (sarcasm.js) đánh dấu câu NGHI mỉa mai hoặc lệch sao.
 *   3. Câu bị đánh dấu được hỏi thêm MỘT mô hình khác (judgeSarcasm).
 *   4. Bỏ phiếu: mô hình chính + mô hình thứ hai + số sao. Không có đa số,
 *      hoặc hai mô hình chỉ ra hai vấn đề khác nhau → cần người duyệt.
 *
 * Mọi phiếu được lưu lại trong `labelVotes`, nên nhãn cuối luôn truy được
 * về: ai nói gì, số sao là bao nhiêu, vì sao chọn nhãn này.
 */

const taxonomy = require('./taxonomy');
const { groundedLabels } = require('./review_evidence');
const { analyzeFeedbackBatch, judgeSarcasm } = require('./ai_analyzer');
const { sarcasmSignals, resolveVotes, ratingVote, hasPraise } = require('./sarcasm');

const toItem = (r) => {
  if (typeof r === 'string') return { text: r, rating: null, productName: null, productType: null };
  const productName = r?.productName || null;
  const productType = r?.productType || (productName ? taxonomy.productTypeOf(productName) : null);
  return {
    text: String(r?.text ?? r?.rawText ?? ''),
    rating: Number.isFinite(Number(r?.rating)) && r?.rating != null ? Number(r.rating) : null,
    productName,
    productType
  };
};

/**
 * Gắn kết quả kiểm tra mỉa mai và bỏ phiếu vào một nhãn đã có.
 * Hàm thuần — dùng chung cho lúc thu thập và cho script gán lại kho cũ.
 */
function applyJudgement(item, primary, judge) {
  const signals = sarcasmSignals({ text: item.text, rating: item.rating, sentiment: primary.sentiment });
  const flagged = signals.suspected || signals.ratingConflict || primary.sarcasm === true;
  if (!flagged) {
    return {
      ...primary,
      sarcasm: { suspected: false, verdict: primary.sarcasm === true ? 'sarcastic' : null, signals: [], by: primary.labelledBy },
      needsReview: Boolean(primary.needsReview)
    };
  }

  // Câu không có lời khen nào thì không thể là mỉa mai: bỏ cờ của mô hình,
  // giữ phần cảm xúc/nhóm vấn đề nó đưa ra.
  const praise = hasPraise(item.text);
  if (judge && judge.sarcastic && !praise) judge = { ...judge, sarcastic: false, reason: `${judge.reason || ''} (không có lời khen nên không tính là mỉa mai)`.trim() };
  const vote = resolveVotes(primary, judge, item.rating);
  // Phiếu thứ hai hỏng (mất mạng, hết lượt): không đoán, đẩy sang người duyệt
  const judgeMissing = !judge;
  const verdict = judge ? (judge.sarcastic ? 'sarcastic' : 'literal') : primary.sarcasm === true && praise ? 'sarcastic' : null;
  // Mỉa mai nghĩa là ý thật ngược lời khen; kết luận mỉa mai mà vẫn Tích cực
  // là tự mâu thuẫn, để người quyết.
  const contradiction = verdict === 'sarcastic' && vote.sentiment === 'Positive';
  return {
    ...primary,
    sentiment: vote.sentiment,
    category: vote.category,
    subCategory: vote.subCategory,
    sarcasm: {
      suspected: true,
      verdict,
      signals: signals.signals.concat(signals.ratingConflict ? ['Sao cao nhưng nhãn Tiêu cực'] : []),
      reason: judge?.reason || null,
      by: judge?.by || primary.labelledBy
    },
    labelVotes: {
      primary: { sentiment: primary.sentiment, category: primary.category, subCategory: primary.subCategory, by: primary.labelledBy, sarcasm: primary.sarcasm ?? null },
      judge: judge ? { sentiment: judge.sentiment, category: judge.category, subCategory: judge.subCategory, sarcastic: judge.sarcastic, by: judge.by } : null,
      rating: ratingVote(item.rating),
      tally: vote.tally
    },
    needsReview: Boolean(primary.needsReview) || judgeMissing || vote.needsReview || contradiction,
    labelledBy: vote.sentiment !== primary.sentiment || vote.category !== primary.category ? 'cascade' : primary.labelledBy
  };
}

/**
 * @param {Array<string|{text, rating}>} reviews
 * @returns {Promise<Array>} nhãn cùng thứ tự đầu vào
 */
async function labelReviews(reviews, deps = {}) {
  const items = (reviews || []).map(toItem);
  if (!items.length) return [];
  const analyzeFn = deps.analyzeFeedbackBatch || analyzeFeedbackBatch;
  const judgeFn = deps.judgeSarcasm || judgeSarcasm;
  const primary = await analyzeFn(items);

  const flaggedIdx = [];
  items.forEach((it, i) => {
    const s = sarcasmSignals({ text: it.text, rating: it.rating, sentiment: primary[i]?.sentiment });
    if (s.suspected || s.ratingConflict || primary[i]?.sarcasm === true) flaggedIdx.push(i);
  });

  let judges = [];
  if (flaggedIdx.length) {
    judges = (await judgeFn(flaggedIdx.map((i) => ({ text: items[i].text, rating: items[i].rating, primary: primary[i] })))) || flaggedIdx.map(() => null);
  }
  const judgeAt = new Map(flaggedIdx.map((i, k) => [i, judges[k] || null]));

  return items.map((it, i) => {
    const voted = applyJudgement(it, primary[i] || {}, judgeAt.get(i) ?? null);
    return groundedLabels(voted, it);
  });
}

module.exports = { labelReviews, applyJudgement };
