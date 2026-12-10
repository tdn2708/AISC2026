const taxonomy = require('./taxonomy');
const { maskPII, stripHtml } = require('./normalizer');

// Reported symptoms only. A phrase such as "không lên nguồn" cannot establish
// which component failed. Keep the customer's words alongside the label.
const symptoms = [
  ['NO_POWER', /(?:không|chẳng) (?:lên nguồn|vào điện)|bật (?:mãi )?không lên/iu],
  ['WEAK_HEAT', /(?:hâm|nướng|đun|ủi) (?:mãi )?không nóng|nhiệt (?:rất |quá )?(?:yếu|kém)/iu],
  ['CONTROL_FAULT', /(?:phím|nút bấm|cảm ứng) (?:bị )?(?:đơ|liệt|loạn)|màn hình (?:bị )?mất số/iu],
  ['NOISE', /(?:máy|quạt|động cơ) (?:kêu|rung) (?:rất |quá )?(?:to|mạnh|lạch cạch)|tiếng (?:kêu )?lạch cạch/iu],
  ['SMELL', /(?:có |bị |nồng )?mùi (?:nhựa|khét)/iu],
  ['LEAK', /(?:rò rỉ|rò|rỉ) nước/iu],
  ['MECH_PART', /(?:bản lề|tay cầm|que đánh|khớp khay) (?:đã |bị )?(?:gãy|kẹt)|(?:mâm|đĩa) (?:xoay )?không quay/iu],
  ['WARRANTY_ACTIVATION', /không (?:thể )?kích hoạt (?:được )?bảo hành/iu],
  ['MISSING_PART', /(?:giao thiếu|thiếu mất|thiếu) (?:lưỡi dao|khay nướng|dây nguồn|đầu đánh trứng)/iu],
  ['NO_MANUAL', /(?:thiếu|không có) (?:sách|giấy|tờ) hướng dẫn/iu],
  ['OTHER_DEFECT', /(?:máy|sản phẩm) (?:bị |đã )?(?:hỏng|trục trặc) (?:ngay khi nhận|sau vài lần dùng)/iu],
  ['FINISH_DEFECT', /(?:lớp sơn|lớp phủ|men) (?:bị )?(?:bong|tróc|phồng)/iu],
  ['SIZE_CAPACITY', /(?:dung tích|kích thước) (?:thực tế )?(?:nhỏ hơn|khác với) (?:mô tả|quảng cáo)/iu],
  ['USED_OPENED', /(?:giao|nhận) (?:phải |toàn )?(?:máy|hàng) (?:đã qua sử dụng|đã dùng)|(?:tem niêm phong|seal) (?:đã |bị )?(?:bóc|rách)/iu],
  ['USABILITY', /(?:bảng điều khiển|nút bấm) (?:rất |quá )?khó (?:dùng|hiểu|bấm)/iu],
  ['INSTALLATION', /(?:không (?:được )?hỗ trợ lắp đặt|kỹ thuật viên lắp sai)/iu],
  ['GIFT_NOT_DELIVERED', /(?:không nhận được|giao thiếu) quà (?:tặng|khuyến mãi)/iu],
  ['TRANSIT_DENT', /(?:thùng|hộp) (?:hàng )?(?:bị )?(?:móp|bẹp) (?:khi giao|khi nhận|lúc nhận)/iu],
  ['NO_WARRANTY_CARD', /(?:thiếu|không có) (?:phiếu|thẻ) bảo hành/iu]
];

function observedSymptoms(text) {
  const evidence = [];
  const clauses = text.split(/[.,;!?\n]|\s+(?:nhưng|tuy nhiên|trái lại)\s+/iu);
  for (const clause of clauses) {
    if (/(?:nếu|giả sử|không biết liệu|lo rằng|sợ rằng|đã hết|không còn)/iu.test(clause)) continue;
    for (const [key, pattern] of symptoms) {
      const hit = pattern.exec(clause);
      if (!hit || evidence.some((e) => e.key === key)) continue;
      const before = clause.slice(0, hit.index);
      const after = clause.slice(hit.index + hit[0].length);
      if (/(?:không|chẳng|chưa|chả|hết)\s+(?:(?:hề|còn|thấy|bị|có|phải)\s+)*$/iu.test(before)
          || /^\s*(?:không|chưa)(?:\s+(?:ạ|nhỉ))?\s*$/iu.test(after)) continue;
      evidence.push({ key, quote: hit[0] });
    }
  }
  return evidence;
}

function sourceText(text) {
  return maskPII(stripHtml(String(text || ''))).text.normalize('NFC');
}

function alignResults(results, size) {
  if (results.length !== size) throw new Error('Số nhãn trả về khác số phản hồi.');
  const aligned = new Array(size);
  for (const r of results) {
    const id = r?.reviewId;
    if (!Number.isInteger(id) || id < 0 || id >= size || aligned[id]) throw new Error('Mã phản hồi thiếu, trùng hoặc sai.');
    aligned[id] = r;
  }
  return aligned;
}

function groundedLabels(label, item) {
  const text = sourceText(item.text);
  const appliance = taxonomy.isApplianceProduct(item.productName, item.productType);
  const observed = appliance ? observedSymptoms(text) : [];
  const reported = Array.isArray(label.rootEvidence) ? label.rootEvidence : [];
  const proposals = taxonomy.normalizeRootCauses(label.rootCauses);
  const evidence = [];
  for (const key of proposals) {
    const quote = reported.find((e) => e?.key === key)?.quote;
    const observedHit = observed.find((e) => e.key === key);
    if (observedHit) {
      const span = typeof quote === 'string' ? quote.trim() : '';
      evidence.push(span && span.length <= 200 && span.includes(observedHit.quote) && text.includes(span)
        ? { key, quote: span } : observedHit);
    } else if (appliance && label.corroboratedRoots?.includes(key) && typeof quote === 'string') {
      // Two classifiers agree on a symptom expressed outside our vocabulary.
      // Check the entire source clause: an extract may have omitted "nếu" or "không".
      const span = quote.trim();
      const clause = text.split(/[.,;!?\n]|\s+nhưng\s+/iu).find((part) => part.includes(span));
      if (span.length >= 8 && span.length <= 200 && clause && !text.includes('?') &&
          !/(?:nếu|giả sử|lo rằng|sợ rằng|không còn|đã hết|không (?:hề |bị |có )|chưa (?:bị|thấy))/iu.test(clause)) {
        evidence.push({ key, quote: span });
      }
    }
  }
  if (label.labelledBy === 'rules') {
    for (const e of observed) if (!evidence.some((v) => v.key === e.key)) evidence.push(e);
  }
  let { category, subCategory, sentiment } = label;
  if (label.labelledBy === 'rules' && evidence.length && (category === 'Other' || !subCategory || category === taxonomy.rootCauseInfo(evidence[0].key).parentCategory)) {
    const parent = taxonomy.rootCauseInfo(evidence[0].key);
    category = parent.parentCategory;
    subCategory = parent.parentCause;
    sentiment = 'Negative';
  }
  const supported = evidence.filter((e) => {
    const root = taxonomy.rootCauseInfo(e.key);
    return root.parentCategory === category && root.parentCause === subCategory && sentiment !== 'Positive';
  });
  // For local classifiers without extractive output, preserve their prediction
  // for review, but only grounded roots can drive a targeted playbook.
  const roots = supported.map((e) => e.key);
  const secondary = sentiment !== 'Positive' && category !== 'Other'
    ? evidence.filter((e) => !roots.includes(e.key) && observed.some((v) => v.key === e.key))
    : [];
  const candidates = proposals.filter((key) => !roots.includes(key) && !secondary.some((e) => e.key === key));
  const aiSummary = label.labelledBy === 'rules' && supported.length
    ? supported.map((e) => taxonomy.rootCauseLabel(e.key)).join(', ') : label.aiSummary;
  return { ...label, aiSummary, category, subCategory, sentiment, rootCauses: roots, rootEvidence: supported, secondaryRootEvidence: secondary, rootCandidates: candidates,
    failureTiming: roots.length ? label.failureTiming || null : null,
    needsReview: Boolean(label.needsReview || candidates.length > 0 ||
      evidence.length > supported.length + secondary.length || (sentiment === 'Negative' && category === 'Other')) };
}

module.exports = { groundedLabels, alignResults, sourceText };
