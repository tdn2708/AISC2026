/** Kiểm tra nhãn LLM và bằng chứng; không gọi API hoặc ghi dữ liệu. */
const taxonomy = require('./taxonomy');
const { groundedLabels, sourceText } = require('./review_evidence');

const signature = (label) => JSON.stringify({
  sentiment: label?.sentiment || null,
  category: label?.category || 'Other',
  subCategory: label?.subCategory || null,
  rootCauses: [...(label?.rootCauses || [])].sort()
});

// Nội dung trùng có thể đang mang các nhãn cũ khác nhau; phải đối chiếu đủ mọi bản ghi.
const needsVerification = (originals, proposal) => proposal?.sentiment === 'Negative' ||
  Boolean(proposal?.rootCauses?.length) || originals.some(original => signature(original) !== signature(proposal));

function validateProposal(item, label) {
  if (!label || label.labelledBy !== 'llm' || !label.labelProvenance?.model) return ['llm_unavailable'];
  const issues = [];
  const text = sourceText(item.text);
  if (!['Positive', 'Negative', 'Neutral'].includes(label.sentiment)) issues.push('invalid_sentiment');
  if (label.category !== 'Other' && !taxonomy.CATEGORY_KEYS.includes(label.category)) issues.push('invalid_category');
  if (label.category === 'Other' && (label.subCategory || label.rootCauses?.length)) issues.push('noncomplaint_has_cause');
  if (label.category !== 'Other' && label.subCategory && !taxonomy.normalizeCause(label.category, label.subCategory)) issues.push('invalid_cause');
  for (const key of label.rootCauses || []) {
    const root = taxonomy.rootCauseInfo(key);
    if (!root || root.parentCategory !== label.category || root.parentCause !== label.subCategory) issues.push('root_parent_mismatch');
    const quote = label.rootEvidence?.find(e => e.key === key)?.quote;
    if (typeof quote !== 'string' || quote.trim().length < 2 || !text.includes(quote)) issues.push('missing_root_evidence');
  }
  if (label.sentiment === 'Positive' && label.category !== 'Other') issues.push('positive_complaint_conflict');
  return [...new Set(issues)];
}

function reviewDecision(item, original, first, second, { humanReviewed = false } = {}) {
  const issues = validateProposal(item, first);
  if (issues.length) return { status: 'failed', issues, apply: false };
  const changed = signature(original) !== signature(first);
  const needsSecond = needsVerification([original], first);
  if (needsSecond) {
    const secondIssues = validateProposal(item, second);
    if (secondIssues.length) return { status: 'needs_review', issues: ['verification_failed', ...secondIssues], apply: false };
    if (signature(first) !== signature(second)) return { status: 'needs_review', issues: ['llm_disagreement'], apply: false };
  }
  const independent = second && `${first.labelProvenance.provider}/${first.labelProvenance.model}` !== `${second.labelProvenance?.provider}/${second.labelProvenance?.model}`;
  const corroboratedRoots = needsSecond && independent ? (first.rootCauses || []).filter(k => second.rootCauses?.includes(k)) : [];
  const proposal = groundedLabels({ ...first, corroboratedRoots }, item);
  if (signature(proposal) !== signature(first) || proposal.needsReview) {
    return { status: 'needs_review', issues: ['insufficient_grounding'], apply: false, proposal };
  }
  const eligible = taxonomy.isApplianceProduct(item.productName, item.productType) &&
    proposal.category !== 'Other' && taxonomy.rootCausesFor(proposal.subCategory).length > 0;
  if (proposal.category !== 'Other' && (!proposal.subCategory || (eligible && !proposal.rootCauses.length))) {
    return { status: 'needs_review', issues: ['cause_not_specific'], apply: false, proposal };
  }
  if (humanReviewed && changed) return { status: 'needs_review', issues: ['human_label_disagreement'], apply: false, proposal };
  return { status: 'reviewed', issues: [], apply: !humanReviewed, changed, proposal };
}

module.exports = { signature, needsVerification, validateProposal, reviewDecision };
