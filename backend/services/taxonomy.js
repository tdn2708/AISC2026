/**
 * TAXONOMY NHÃN PHÂN CẤP (Level 1 -> Level 2)
 * ------------------------------------------------------------------
 * Nguyên tắc phân nhánh: theo BỘ PHẬN CÓ THỂ HÀNH ĐỘNG ĐỂ KHẮC PHỤC,
 * không theo đối tượng được nhắc tới trong câu.
 *
 * Hệ quả quan trọng: "hư hỏng khi vận chuyển" thuộc nhánh Giao hàng
 * (Delivery), KHÔNG thuộc Chất lượng sản phẩm — vì nguyên nhân gốc và
 * bộ phận chịu trách nhiệm nằm ở khâu vận chuyển.
 */

const TAXONOMY = {
  Delivery: {
    label: 'Giao hàng',
    owner: 'Vận hành / Logistics',
    impact: 0.55,
    causes: {
      LateDelivery:         { label: 'Giao chậm',                   keywords: [/(?:đợi|chờ|đặt|hẹn giao)[^.,;!?]{0,38}(?:chưa (?:thấy|nhận|giao)|mới (?:tới|đến|nhận|giao))/u, 'giao trễ', 'ship chậm', 'chờ mãi', 'mấy ngày rồi chưa', 'chưa thấy', 'chưa nhận được hàng', 'giữ hàng', 'bao giờ mới', 'vẫn chưa tới', 'tăm hơi', 'chưa giao', 'quá hẹn', 'trễ hẹn'] },
      LostPackage:          { label: 'Thất lạc',                    keywords: ['thất lạc', 'mất hàng', 'không nhận được', 'mất đơn', 'không có hàng'] },
      DamagedInTransit:     { label: 'Hư hỏng khi vận chuyển',      keywords: ['móp', 'bẹp', 'hộp nát', 'rách nát', 'vỡ khi nhận', 'đóng gói ẩu', 'bể khi giao', 'nát bươm', 'quăng quật', 'dập nát', 'không còn nguyên', 'bẹp dúm'], mentions: [{ terms: ['thùng carton'], cues: 'damage' }] },
      WrongAddress:         { label: 'Sai địa chỉ',                 keywords: ['sai địa chỉ', 'giao nhầm', 'nhầm nhà', 'giao sai người', 'đưa nhầm', 'nhà người khác', 'tòa đối diện', 'nhầm địa chỉ'] },
      CourierAttitude:      { label: 'Thái độ nhân viên giao hàng', keywords: ['ném hàng'], mentions: [{ terms: ['shipper', 'tài xế', 'người giao hàng'], cues: 'attitude' }] }
    }
  },
  ProductQuality: {
    label: 'Chất lượng sản phẩm',
    owner: 'Sản phẩm / QC',
    impact: 0.70,
    causes: {
      NotAsDescribed:       { label: 'Không đúng mô tả',            keywords: [/(?:hình|ảnh|mô tả|quảng cáo)[^.,;!?]{0,18}(?:khác (?:xa|hẳn)|một đằng)|(?:khác (?:xa|hẳn)|chẳng giống)[^.,;!?]{0,15}(?:ảnh|hình|mô tả)/u, 'không giống', 'khác ảnh', 'không đúng mô tả', 'khác quảng cáo', 'khác hình', 'size ghi', 'mặc vào chật', 'không như mô tả'] },
      TechnicalDefect:      { label: 'Lỗi kỹ thuật',                keywords: [/(?:mới dùng|vừa dùng|dùng được)[^.,;!?]{0,24}(?:đã|thì) (?:hỏng|tắt ngúm|chết máy|không lên)/u, 'hỏng', 'không lên nguồn', 'chết máy', 'không hoạt động', 'tụt pin', 'lỗi phần cứng', 'yếu pin', 'hết pin nhanh', 'cục gạch', 'không nhận sạc', 'chập chờn', 'dùng được mấy hôm', 'dùng được đúng'], mentions: [{ terms: ['đèn báo'], cues: 'device' }] },
      ExpiredOrStale:       { label: 'Hết hạn / kém tươi',          keywords: ['hết hạn', 'mốc', 'ôi thiu', 'không tươi', 'cận date', 'quá date', 'quá hạn', 'héo', 'úa', 'hư thối', 'có mùi'] },
      MissingAccessory:     { label: 'Thiếu phụ kiện',              keywords: ['thiếu phụ kiện', 'thiếu cáp', 'thiếu sạc', 'thiếu quà', 'không có dây', 'chẳng có dây', 'thiếu đồ', 'không kèm', 'thiếu món', 'chẳng thấy'] },
      SuspectedCounterfeit: { label: 'Nghi ngờ hàng giả',           keywords: ['hàng giả', 'hàng nhái', 'hàng dựng', 'không chính hãng'] }
    }
  },
  CustomerService: {
    label: 'Dịch vụ khách hàng',
    owner: 'CSKH',
    impact: 0.45,
    causes: {
      SlowResponse:         { label: 'Phản hồi chậm',               keywords: [/(?:nhắn|liên hệ|gửi tin)[^.,;!?]{0,36}(?:không|chẳng|chưa) (?:ai |thấy ai )?(?:trả lời|phản hồi|hồi âm)/u, 'không trả lời', 'không rep', 'gọi không nghe máy', 'chờ phản hồi', 'không ai bắt máy', 'không phản hồi', 'không rep gì'] },
      BadAttitude:          { label: 'Thái độ phục vụ',             keywords: ['thái độ', 'hống hách', 'lồi lõm', 'mất lịch sự', 'khó chịu ra mặt', 'cáu gắt', 'xấc'] },
      WrongInformation:     { label: 'Tư vấn sai thông tin',        keywords: ['tư vấn sai', 'sai thông tin', 'nói một đằng', 'lúc mua thì bảo', 'giờ lại nói', 'nói khác'] },
      UnresolvedCase:       { label: 'Không giải quyết dứt điểm',   keywords: ['chưa giải quyết', 'đá qua đá lại', 'vẫn chưa xong', 'không ai xử lý'] }
    }
  },
  Payment: {
    label: 'Thanh toán',
    owner: 'Tài chính / Kỹ thuật',
    impact: 0.90,
    causes: {
      GatewayError:         { label: 'Lỗi cổng thanh toán',         keywords: ['lỗi thanh toán', 'không thanh toán được', 'giao dịch thất bại', 'thanh toán trục trặc', 'cổng cứ treo', 'không đặt được hàng', 'thẻ khác cũng không', /thanh toán[^.,;]{0,15}(lỗi|không được|thất bại|trục trặc)/], mentions: [{ terms: ['cổng thanh toán'], cues: 'payment' }] },
      DoubleCharge:         { label: 'Trừ tiền hai lần',            keywords: [/(?:trừ tiền|trừ trong tài khoản|tính tiền|thu tiền)[^.,;!?]{0,18}(?:hai|2) (?:lần|lượt)/u, 'trừ hai lần', 'trừ 2 lần', 'trừ tiền thừa', 'mất tiền oan', 'trừ tiền hai'] },
      WrongPromotion:       { label: 'Sai khuyến mãi',              keywords: [/(?:mã giảm|voucher|mã khuyến mãi|giảm giá)[^.,;!?]{0,48}(?:không|chẳng|chưa) (?:được trừ|áp dụng được|thấy trừ|giảm đồng nào)/u, 'không áp mã', 'mã giảm giá lỗi', 'voucher không dùng được', 'chẳng thấy trừ', 'không được giảm', 'mã hết hạn'] },
      WrongInvoice:         { label: 'Sai hóa đơn',                 keywords: ['sai hóa đơn', 'hóa đơn lỗi', 'sai số tiền', 'sai mã số thuế', 'sai tên công ty'], mentions: [{ terms: ['xuất vat', 'hóa đơn xuất ra'], cues: 'invoice' }] }
    }
  },
  TechnicalApp: {
    label: 'Kỹ thuật / Ứng dụng',
    owner: 'Kỹ thuật / IT',
    impact: 0.60,
    causes: {
      AppSlowOrCrash:       { label: 'Ứng dụng chậm hoặc treo',     keywords: [/(?:ứng dụng|app)[^.,;!?]{0,20}(?:tự thoát|văng ra|quay vòng|đứng hình)/u, 'app lag', 'app chậm', 'lag', 'treo app', 'văng app', 'đơ app', 'giật lag', 'muốn xỉu'] },
      LoginError:           { label: 'Lỗi đăng nhập',               keywords: [/(?:đăng nhập|vào tài khoản)[^.,;!?]{0,24}(?:không được|báo lỗi|thất bại)/u, 'không đăng nhập', 'lỗi đăng nhập', 'không vào được tài khoản', 'báo sai mật khẩu', 'đăng nhập không được'] },
      DisplayError:         { label: 'Lỗi hiển thị',                keywords: ['lỗi hiển thị', 'giao diện lỗi', 'ảnh không hiện', 'ô trắng', 'không hiện', 'mất chữ', 'vỡ giao diện'] },
      SearchError:          { label: 'Lỗi tìm kiếm',                keywords: ['tìm không ra', 'lỗi tìm kiếm', 'search không được', 'ô tìm kiếm', 'chẳng ra kết quả', 'không tìm thấy sản phẩm'] }
    }
  },
  ReturnRefund: {
    label: 'Đổi trả & Hoàn tiền',
    owner: 'CSKH / Tài chính',
    impact: 0.75,
    causes: {
      SlowRefund:           { label: 'Hoàn tiền chậm',              keywords: [/(?:hoàn tiền|trả hàng)[^.,;!?]{0,44}(?:tiền chưa về|chưa (?:thấy|nhận được) tiền)/u, 'hoàn tiền chậm', 'chưa hoàn tiền', 'đợi hoàn tiền', 'chưa thấy tiền'] },
      ReturnRejected:       { label: 'Từ chối đổi trả',             keywords: [/(?:shop|cửa hàng|người bán)[^.,;!?]{0,18}(?:không (?:chịu|chấp nhận)|từ chối) (?:đổi|nhận lại|cho trả)/u, 'không cho đổi', 'từ chối trả hàng', 'không đổi trả', 'không chịu đổi'] },
      ComplexProcess:       { label: 'Quy trình phức tạp',          keywords: ['thủ tục rườm rà', 'quy trình phức tạp', 'nhiều bước quá', 'rắc rối quá', 'rườm rà'] }
    }
  },
  PricePromotion: {
    label: 'Giá & Khuyến mãi',
    owner: 'Kinh doanh / Marketing',
    impact: 0.30,
    causes: {
      HigherThanExpected:   { label: 'Giá cao hơn kỳ vọng',         keywords: ['giá cao', 'đắt', 'giá chát', 'không đáng tiền', 'bên kia bán rẻ hơn', 'rẻ hơn cả', 'chặt chém', 'mắc quá'] },
      MisleadingPromo:      { label: 'Khuyến mãi gây hiểu nhầm',    keywords: ['quảng cáo sai', 'sale ảo', 'khuyến mãi ảo', 'nâng giá rồi giảm', 'đội giá', 'giảm sâu', 'treo biển giảm'] }
    }
  }
};

/**
 * Ánh xạ nhãn cũ (bản v1 + dữ liệu seed cũ) sang taxonomy chuẩn, để dữ
 * liệu lịch sử đang nằm trong MongoDB không mất nghĩa sau khi nâng cấp.
 */
const LEGACY_CATEGORY_MAP = {
  Delivery: 'Delivery',
  'Giao hàng': 'Delivery',
  'Product Quality': 'ProductQuality',
  Product: 'ProductQuality',
  'Chất lượng sản phẩm': 'ProductQuality',
  'Customer Service': 'CustomerService',
  'Dịch vụ khách hàng': 'CustomerService',
  Payment: 'Payment',
  'Thanh toán': 'Payment',
  'Technical Issue': 'TechnicalApp',
  Software: 'TechnicalApp',
  App: 'TechnicalApp',
  Refund: 'ReturnRefund',
  Return: 'ReturnRefund',
  Pricing: 'PricePromotion',
  Price: 'PricePromotion',
  Other: 'Other'
};

const LEGACY_CAUSE_MAP = {
  'Late Delivery': 'LateDelivery',
  Damaged: 'DamagedInTransit',
  Defective: 'TechnicalDefect',
  Battery: 'TechnicalDefect',
  Overheating: 'TechnicalDefect',
  Camera: 'TechnicalDefect',
  Unresponsive: 'SlowResponse',
  Misinformation: 'WrongInformation',
  'Bad Attitude': 'BadAttitude',
  'Wrong Info': 'WrongInformation',
  'App Error': 'AppSlowOrCrash',
  Bug: 'AppSlowOrCrash',
  Expensive: 'HigherThanExpected'
};

const CATEGORY_KEYS = Object.keys(TAXONOMY);

const CAUSE_COUNT = CATEGORY_KEYS.reduce(
  (sum, key) => sum + Object.keys(TAXONOMY[key].causes).length,
  0
);

/** Bề mặt kiểm định: dùng cho hiệu chỉnh đa kiểm định Benjamini-Hochberg */
const TEST_SURFACE = { categories: CATEGORY_KEYS.length, causes: CAUSE_COUNT };

function normalizeCategory(raw) {
  if (!raw) return 'Other';
  if (TAXONOMY[raw]) return raw;
  return LEGACY_CATEGORY_MAP[raw] || 'Other';
}

function normalizeCause(categoryKey, rawCause) {
  if (!rawCause) return null;
  const cat = TAXONOMY[categoryKey];
  if (cat && cat.causes[rawCause]) return rawCause;
  const mapped = LEGACY_CAUSE_MAP[rawCause];
  if (mapped && cat && cat.causes[mapped]) return mapped;
  if (!cat) return null;
  const hit = Object.entries(cat.causes).find(
    ([, v]) => v.label.toLowerCase() === String(rawCause).toLowerCase()
  );
  return hit ? hit[0] : null;
}

function categoryLabel(key) {
  return TAXONOMY[key] ? TAXONOMY[key].label : 'Khác';
}

function causeLabel(categoryKey, causeKey) {
  const cat = TAXONOMY[categoryKey];
  if (!cat || !causeKey || !cat.causes[causeKey]) return null;
  return cat.causes[causeKey].label;
}

function categoryImpact(key) {
  return TAXONOMY[key] ? TAXONOMY[key].impact : 0.25;
}

function categoryOwner(key) {
  return TAXONOMY[key] ? TAXONOMY[key].owner : 'Chưa phân công';
}

/**
 * Phân loại bằng luật từ khóa.
 * Đây là baseline B1 trong khung thực nghiệm, đồng thời là lưới an toàn
 * khi LLM lỗi hoặc trả về nhãn nằm ngoài taxonomy. Mô hình ViSoBERT tinh
 * chỉnh thay lớp này khi dịch vụ nlp_service sẵn sàng; giữ luật lại để đối chứng baseline.
 */
/**
 * DẤU HIỆU PHỦ ĐỊNH VÀ GIẢ ĐỊNH.
 *
 * Bộ khớp từ khóa thuần túy đọc "không hề bị móp méo" thành một khiếu
 * nại về hư hỏng, và "sợ hàng hỏng nhưng nhận về nguyên vẹn" thành một
 * khiếu nại về lỗi kỹ thuật. Cả hai đều là lời KHEN.
 *
 * Đây là giới hạn cố hữu của phương pháp từ khóa, và cũng chính là lý
 * do cần mô hình ngôn ngữ hiểu ngữ cảnh. Lớp luật dưới đây chỉ vá được
 * dạng phủ định trực tiếp, không vá được mỉa mai hay phủ định xa.
 */
const NEGATION_CUES = [
  'không hề', 'chẳng hề', 'không bị', 'chẳng bị', 'không có gì',
  'đâu có', 'chả thấy', 'không thấy', 'nguyên vẹn'
];

/** Dấu hiệu giả định: điều được nhắc tới là nỗi lo, không phải sự việc đã xảy ra */
const HYPOTHETICAL_CUES = ['sợ ', 'lo ', 'tưởng ', 'nghĩ là ', 'nghe nói '];

const NEGATION_WINDOW = 18; // số ký tự nhìn ngược lại trước vị trí từ khóa

/**
 * Kiểm tra một lần khớp từ khóa có bị phủ định hoặc chỉ là giả định không.
 * @param {string} text văn bản đã chuẩn hóa
 * @param {number} pos vị trí bắt đầu của từ khóa khớp được
 */
function isNegatedAt(text, pos) {
  const before = text.slice(Math.max(0, pos - NEGATION_WINDOW), pos);
  for (const cue of NEGATION_CUES) if (before.includes(cue)) return true;
  for (const cue of HYPOTHETICAL_CUES) if (before.includes(cue)) return true;
  // Phủ định đứng NGAY trước từ khóa: "không lag", "chưa hỏng", "không nói
  // khác gì". Không dùng "không" bất kỳ trong cửa sổ, vì "không nhận được
  // hàng, hộp móp" thì "móp" vẫn là lời chê thật.
  return IMMEDIATE_NEGATION.test(before);
}

const IMMEDIATE_NEGATION = /(?:^|\s)(?:không|chẳng|chả|chưa|đâu có)(?:\s+(?:bị|có|hề|thấy|còn))?\s*$/;

/**
 * Từ khóa đứng ngay trước một lời khen thì không phải lời chê: "thái độ rất
 * tốt", "thái độ phục vụ chuyên nghiệp". Cho phép xen tối đa hai từ, nhưng
 * từ xen không được là từ phủ định ("thái độ không tốt" vẫn là chê).
 */
const PRAISE_AFTER = /^(?:\s+(?!(?:không|chẳng|chả|chưa)(?![\p{L}]))[\p{L}]+){0,2}?\s+(?:(?:rất|cực|khá|quá|siêu|luôn|cũng|vô cùng)\s+)?(?:tốt|thân thiện|nhiệt tình|vui vẻ|lịch sự|dễ thương|chuyên nghiệp|ổn|tuyệt|chu đáo|niềm nở|cẩn thận|hài lòng)(?![\p{L}])/u;

function praiseFollows(text, end) {
  return PRAISE_AFTER.test(text.slice(end, end + 48));
}

/**
 * TỪ CHÊ dùng để xác nhận một DANH TỪ KHÍA CẠNH (mentions). Nhắc tới
 * "shipper" hay "cổng thanh toán" chưa phải khiếu nại — "shipper thân thiện"
 * là lời khen. Danh từ chỉ thành khiếu nại khi cùng mệnh đề có lời chê
 * đúng loại, và lời chê đó không bị phủ định ("shipper không hề cáu gắt").
 */
const MENTION_CUES = {
  attitude: ['thái độ', 'cáu', 'gắt', 'quát', 'chửi', 'hỗn', 'láo', 'thô lỗ', 'mất lịch sự', 'bất lịch sự',
    'khó chịu', 'bực bội', 'hống hách', 'cọc', 'xấc', 'ném', 'quăng', 'vứt', 'không nghe máy', 'không gọi',
    'bắt chờ', 'đòi thêm', 'tự ý', 'lừa', 'kém', 'tệ'],
  damage: ['móp', 'bẹp', 'rách', 'nát', 'ướt', 'vỡ', 'bể', 'dập', 'thủng', 'méo', 'hư'],
  device: ['nhấp nháy', 'không sáng', 'không lên', 'chớp', 'lỗi', 'tắt ngúm', 'báo đỏ'],
  payment: ['lỗi', 'treo', 'đơ', 'trục trặc', 'thất bại', 'không vào được', 'không được', 'chậm', 'văng', 'quay mãi'],
  invoice: ['sai', 'lỗi', 'nhầm', 'thiếu', 'chưa', 'không xuất', 'mãi', 'chậm', 'trễ']
};

/**
 * LỜI KHEN NGƯỜI GIAO HÀNG, KHÔNG KÈM LỜI CHÊ.
 *
 * Dữ liệu huấn luyện ViSoBERT chỉ nhắc tới shipper trong lời chê, nên mô hình
 * học lối tắt "có shipper = khiếu nại thái độ shipper": đo trên câu mới, "Anh
 * shipper vui tính, còn phụ mình bê thùng lên lầu" bị gán khiếu nại. Hàm này
 * là lớp an toàn cho đúng lối tắt đó — nó KHÔNG thay mô hình phân loại, chỉ
 * báo khi câu có lời khen người giao hàng và không có từ chê thái độ nào đi
 * cùng. Sửa tận gốc cần dữ liệu gán nhãn thật có lời khen shipper.
 */
const COURIER_REF = /(?:shipper|nhân viên giao hàng|người giao hàng|tài xế|(?:anh|chị|cô|chú|bạn|em|bác) giao hàng|bên giao hàng)/g;
const COURIER_PRAISE = /(?<!không |chẳng |chưa |chả )(?:vui tính|vui vẻ|thân thiện|dễ thương|nhiệt tình|lịch sự|chu đáo|tận tình|tận tâm|nhanh nhẹn|niềm nở|tử tế|hài lòng|cảm ơn|dễ mến|phụ (?:mình|em|tôi)|giúp (?:mình|em|tôi)|gọi (?:báo )?trước|thái độ (?:(?:rất|cực|khá|quá) )?(?:tốt|ổn|dễ chịu|chuyên nghiệp))/;

function isCourierPraise(normalizedText) {
  const text = String(normalizedText || '').normalize('NFC').toLowerCase();
  // Có bất kỳ lời chê thái độ nào ở bất kỳ đâu thì không can thiệp
  if (mentionHit({ terms: ['shipper', 'tài xế', 'người giao hàng'], cues: 'attitude' }, text)) return false;
  let praised = false;
  for (const m of text.matchAll(COURIER_REF)) {
    if (isNegatedAt(text, m.index)) continue;
    const [cs, ce] = clauseAround(text, m.index);
    if (clauseHasCue(text, cs, ce, MENTION_CUES.attitude)) return false;
    if (COURIER_PRAISE.test(text.slice(cs, ce))) praised = true;
  }
  return praised;
}

/** Mệnh đề [cs, ce) có lời chê thật (không bị phủ định, không bị lời khen theo sau) */
function clauseHasCue(text, cs, ce, cues) {
  for (const cue of cues) {
    for (const form of keywordForms(cue)) {
      for (let c = text.indexOf(form, cs); c !== -1 && c + form.length <= ce; c = text.indexOf(form, c + 1)) {
        if (!isNegatedAt(text, c) && !praiseFollows(text, c + form.length)) return true;
      }
    }
  }
  return false;
}

/** Ranh giới mệnh đề quanh vị trí pos: dấu câu hoặc "nhưng" */
function clauseAround(text, pos) {
  const DELIM = /[.,;!?\n]|\snhưng\s/g;
  let start = 0;
  let end = text.length;
  let m;
  while ((m = DELIM.exec(text)) !== null) {
    if (m.index < pos) start = m.index + m[0].length;
    else {
      end = m.index;
      break;
    }
  }
  return [start, end];
}

/** Khớp một nhóm danh từ khía cạnh; trả nhãn truy vết "danh từ+từ chê" hoặc null */
function mentionHit(group, text) {
  const cues = MENTION_CUES[group.cues] || [];
  for (const term of group.terms) {
    for (const form of keywordForms(term)) {
      for (let pos = text.indexOf(form); pos !== -1; pos = text.indexOf(form, pos + 1)) {
        if (isNegatedAt(text, pos)) continue;
        const [cs, ce] = clauseAround(text, pos);
        for (const cue of cues) {
          for (const cueForm of keywordForms(cue)) {
            for (let c = text.indexOf(cueForm, cs); c !== -1 && c + cueForm.length <= ce; c = text.indexOf(cueForm, c + 1)) {
              const insideTerm = c >= pos && c < pos + form.length;
              if (insideTerm || isNegatedAt(text, c) || praiseFollows(text, c + cueForm.length)) continue;
              return `${term}+${cue}`;
            }
          }
        }
      }
    }
  }
  return null;
}

/**
 * Mục từ khóa có thể là chuỗi hoặc biểu thức chính quy.
 * Trả về `true` chỉ khi có ít nhất một lần khớp KHÔNG bị phủ định.
 */
function keywordHit(kw, text) {
  if (kw instanceof RegExp) {
    const re = new RegExp(kw.source, kw.flags.replace('g', '') + 'g');
    let m;
    while ((m = re.exec(text)) !== null) {
      if (!isNegatedAt(text, m.index) && !praiseFollows(text, m.index + m[0].length)) return true;
    }
    return false;
  }

  for (const form of keywordForms(kw)) {
    let from = 0;
    let pos = text.indexOf(form, from);
    while (pos !== -1) {
      if (!isNegatedAt(text, pos) && !praiseFollows(text, pos + form.length)) return true;
      from = pos + 1;
      pos = text.indexOf(form, from);
    }
  }
  return false;
}

/**
 * Luật chạy trên văn bản ĐÃ chuẩn hóa, nên từ khóa chứa teencode sẽ không bao
 * giờ khớp: "ship chậm" trong câu đã bị dịch thành "giao hàng chậm". Mỗi từ
 * khóa vì vậy được so ở cả dạng gốc lẫn dạng đã qua cùng bộ dịch teencode.
 */
const keywordFormCache = new Map();
function keywordForms(kw) {
  let forms = keywordFormCache.get(kw);
  if (!forms) {
    const { translateSlang } = require('./normalizer');
    const translated = translateSlang(kw).text;
    forms = translated && translated !== kw ? [kw, translated] : [kw];
    keywordFormCache.set(kw, forms);
  }
  return forms;
}

function classifyByRules(normalizedText) {
  const text = String(normalizedText || '').normalize('NFC').toLowerCase();
  const matches = [];

  for (const catKey of CATEGORY_KEYS) {
    for (const [causeKey, cause] of Object.entries(TAXONOMY[catKey].causes)) {
      let hits = 0;
      const matchedKeywords = [];
      for (const kw of cause.keywords) {
        if (keywordHit(kw, text)) {
          hits += 1;
          matchedKeywords.push(kw instanceof RegExp ? kw.source : kw);
        }
      }
      for (const group of cause.mentions || []) {
        const label = mentionHit(group, text);
        if (label) {
          hits += 1;
          matchedKeywords.push(label);
        }
      }
      if (hits > 0) {
        matches.push({
          category: catKey,
          cause: causeKey,
          confidence: Math.min(0.5 + hits * 0.15, 0.95),
          // Truy vết: nhãn luật nào cũng chỉ ra được từ khóa đã sinh ra nó
          keywords: matchedKeywords
        });
      }
    }
  }

  matches.sort((a, b) => b.confidence - a.confidence);
  return matches;
}

/** Dạng phẳng cho API /taxonomy và cho cây taxonomy trên giao diện */
function flatTaxonomy() {
  return CATEGORY_KEYS.map((key) => ({
    key,
    label: TAXONOMY[key].label,
    owner: TAXONOMY[key].owner,
    impact: TAXONOMY[key].impact,
    causes: Object.entries(TAXONOMY[key].causes).map(([ck, cv]) => ({
      key: ck,
      label: cv.label
    }))
  }));
}

// ==================================================================
// NGUYÊN NHÂN GỐC RỄ CẤP 3 (L3) THEO GÓI NGÀNH — KHÔNG ĐỔI L1/L2
// ==================================================================

const DEFAULT_ROOT_PACK = 'gia_dung';

/**
 * Mỗi khóa L3 gắn cố định vào đúng một L2 cha (`parentCategory`, `parentCause`).
 * Chia theo gói ngành để sau mở rộng ngành khác (quần áo, công nghệ) không đụng gói cũ.
 */
/**
 * Gói gia_dung, bản 2 (25/11, Claude): chia để HAI NGƯỜI GÁN RA CÙNG NHÃN và để phân tích được.
 *  - Trường 1 `rootCauses` (kiểu lỗi): mỗi khóa trả lời "hỏng KIỂU GÌ", có `notThis` ghi ranh giới
 *    với khóa dễ nhầm. Bỏ EARLY_FAIL của bản 1 (đó là LÚC NÀO hỏng, chồng lên mọi khóa khác), tách
 *    NOISE_SMELL thành NOISE và SMELL (nguyên nhân khác hẳn: động cơ, quạt và vật liệu), thêm
 *    OTHER_DEFECT cho câu chê mà không nói lỗi gì (không có ô này thì mỗi người ép vào một khóa khác).
 *  - Trường 2 `failureTiming` (lúc phát hiện): FAILURE_TIMINGS ở dưới. "Hỏng sớm" = khóa lỗi + EARLY.
 *  - Trường 3 `owner` (khâu chịu trách nhiệm) và `component` (bộ phận): SUY RA từ khóa, người gán không
 *    phải chọn. Dùng để giao việc: sản xuất, đóng gói và vận chuyển, người bán, hậu mãi.
 * Hướng dẫn gán đầy đủ (cây quyết định, ví dụ thật): nlp_service/data/root_guide_gia_dung.md.
 */
const ROOT_PACKS = {
  gia_dung: {
    NO_POWER: {
      label: 'Không lên nguồn, chết máy',
      parentCategory: 'ProductQuality', parentCause: 'TechnicalDefect', owner: 'manufacturer', component: 'Nguồn, mạch điện',
      description: 'Máy không chạy được chức năng nào: cắm điện không lên đèn, không khởi động, hoặc đang dùng thì tắt hẳn không bật lại được.',
      notThis: 'Máy vẫn chạy nhưng nóng yếu (WEAK_HEAT); chỉ một nút hay màn hình hỏng (CONTROL_FAULT).',
      examples: ['Cắm thử không lên đèn, đổi ổ điện khác cũng im ru.', 'Mua cái đầu: có nguồn nhưng không nóng; đổi cái thứ hai thì hoàn toàn không có điện.']
    },
    WEAK_HEAT: {
      label: 'Nóng yếu, nấu lâu, không chín',
      parentCategory: 'ProductQuality', parentCause: 'TechnicalDefect', owner: 'manufacturer', component: 'Bộ gia nhiệt',
      description: 'Máy chạy nhưng nhiệt không đủ: hâm không nóng, nướng lâu không vàng, không chín, hơi ủi yếu, rã đông rất lâu.',
      notThis: 'Chế độ cài sẵn lệch nhưng chỉnh tay là được và khách không chê nhiệt (USABILITY); không lên nguồn (NO_POWER).',
      examples: ['Nhiệt kém, nướng thịt chỉ xém vàng trong khi nồi cũ vàng ruộm.', 'Máy khá yếu, rã đông và hâm nóng mất nhiều thời gian.']
    },
    CONTROL_FAULT: {
      label: 'Nút bấm, cảm ứng, màn hình lỗi',
      parentCategory: 'ProductQuality', parentCause: 'TechnicalDefect', owner: 'manufacturer', component: 'Bảng điều khiển',
      description: 'Phần bấm, chạm, hiển thị không phản hồi đúng: phím đơ, không nhạy, cảm ứng loạn, màn hình mất số hoặc tắt.',
      notThis: 'Nút cứng hay khó hiểu do thiết kế nhưng vẫn bấm được (USABILITY); bộ phận chuyển động (MECH_PART).',
      examples: ['Phím giảm nhấn mãi không có phản ứng, nhấn 3 lần mới ăn một lần.', 'Dùng 1-2 lần màn hình hiển thị mất con số đầu tiên.']
    },
    MECH_PART: {
      label: 'Bộ phận cơ khí hỏng',
      parentCategory: 'ProductQuality', parentCause: 'TechnicalDefect', owner: 'manufacturer', component: 'Bộ phận cơ khí',
      description: 'Bộ phận chuyển động hoặc chịu lực bị hỏng, gãy, kẹt, lỏng: mâm xoay không quay, que đánh gãy, lưỡi dao, khớp khay, bản lề, tay cầm gãy.',
      notThis: 'Khay chỉ khó kéo do thiết kế, không hỏng (USABILITY); vỏ móp do va đập khi giao (TRANSIT_DENT).',
      examples: ['Bật chế độ nào đĩa cũng không quay, thức ăn chín không đều.', 'Thanh đánh bột mới dùng 2 lần đã gãy mối hàn chính giữa.']
    },
    NOISE: {
      label: 'Ồn, rung bất thường',
      parentCategory: 'ProductQuality', parentCause: 'TechnicalDefect', owner: 'manufacturer', component: 'Động cơ, quạt',
      description: 'Tiếng kêu to, lạch cạch, rung mạnh khi máy chạy, hoặc linh kiện bên trong rơi kêu lộc cộc.',
      notThis: 'Mùi (SMELL). Khen nhưng nói "hơi ồn" vẫn chọn NOISE (câu chê nhẹ vẫn là chê).',
      examples: ['Bên trong máy linh kiện rớt ra kêu lộc cộc.', 'Khi chiên máy phát ra tiếng ồn, quạt quay vù vù.']
    },
    SMELL: {
      label: 'Mùi nhựa, mùi khét',
      parentCategory: 'ProductQuality', parentCause: 'TechnicalDefect', owner: 'manufacturer', component: 'Vật liệu',
      description: 'Mùi nhựa, hóa chất, mùi khét kéo dài khi dùng.',
      notThis: 'Tiếng ồn (NOISE); nilon cháy dính trong máy vì hàng đã qua sử dụng (USED_OPENED).',
      examples: ['Mùi nhựa rất rõ dù đã dùng 2-3 lần, chán quá để một chỗ luôn.', 'Máy sấy dùng ổn nhưng hơi có mùi nhựa.']
    },
    LEAK: {
      label: 'Rò nước, hơi, nhỏ giọt',
      parentCategory: 'ProductQuality', parentCause: 'TechnicalDefect', owner: 'manufacturer', component: 'Gioăng, bình chứa',
      description: 'Nước hoặc hơi thoát sai chỗ: rỉ nước, nhỏ giọt thay vì phun hơi, xì hơi quanh nắp.',
      notThis: 'Hơi nước yếu nhưng không rò (WEAK_HEAT).',
      examples: ['Hơi nước đọng lại và nhỏ giọt khi để chế độ phun tay.', 'Chế độ phun sương bị lỗi, nước rỉ ra.']
    },
    OTHER_DEFECT: {
      label: 'Lỗi máy khác, không nói rõ',
      parentCategory: 'ProductQuality', parentCause: 'TechnicalDefect', owner: 'manufacturer', component: 'Không rõ',
      description: 'Khách nói máy lỗi, hỏng, không dùng được, chất lượng có vấn đề nhưng không nêu lỗi gì cụ thể.',
      notThis: 'Có nêu triệu chứng thì chọn khóa của triệu chứng đó, không chọn khóa này.',
      examples: ['Chất lượng sản phẩm có vấn đề, mong được tư vấn.', 'Lỗi to như thế này mà không phát hiện ra vẫn gửi cho khách.']
    },
    FINISH_DEFECT: {
      label: 'Hoàn thiện kém: xước, bavia, sơn hoặc chống dính bong, gỉ',
      parentCategory: 'ProductQuality', parentCause: 'NotAsDescribed', owner: 'manufacturer', component: 'Bề mặt, lòng nồi',
      description: 'Lỗi bề mặt từ lúc sản xuất: xước, bavia nhựa, đốm sơn, chống dính bong, gỉ sét.',
      notThis: 'Móp, vỡ do va đập khi giao (TRANSIT_DENT); dấu hiệu hàng cũ: bẩn, bao bì đã mở (USED_OPENED).',
      examples: ['Mở nồi ra thấy cả hai lớp bị đốm trắng dày đặc giống phun sơn.', 'Mới xài vài lần đã bị gỉ sét.']
    },
    SIZE_CAPACITY: {
      label: 'Dung tích, kích thước khác mô tả',
      parentCategory: 'ProductQuality', parentCause: 'NotAsDescribed', owner: 'seller', component: 'Thông tin sản phẩm',
      description: 'Dung tích hay kích thước dùng được nhỏ hoặc khác so với thông số trên trang bán.',
      notThis: 'Khách chỉ thấy nhỏ so với nhu cầu, không nói khác mô tả (để trống, câu nhận xét chứ không phải lỗi).',
      examples: ['Nồi 5,5 lít mà ngăn nhỏ xíu y như 4 lít, thất vọng.']
    },
    USED_OPENED: {
      label: 'Hàng như đã qua sử dụng, đã mở',
      parentCategory: 'ProductQuality', parentCause: 'NotAsDescribed', owner: 'seller', component: 'Bao bì, tình trạng hàng',
      description: 'Dấu hiệu hàng cũ, hàng trưng bày, hàng hoàn: bao bì đã mở, nilon rách sẵn, bẩn, có vết dùng.',
      notThis: 'Xước, sơn lỗi trên hàng mới nguyên hộp (FINISH_DEFECT); móp do giao (TRANSIT_DENT).',
      examples: ['Mở ra thấy sản phẩm nằm ngoài vỏ nilon, nilon đã bị xé từ lúc nào.', 'Giao sản phẩm cũ, có trầy xước và dính bẩn.']
    },
    USABILITY: {
      label: 'Khó dùng do thiết kế',
      parentCategory: 'ProductQuality', parentCause: 'NotAsDescribed', owner: 'manufacturer', component: 'Thiết kế',
      description: 'Máy không hỏng nhưng thao tác bất tiện: khay khó kéo, tay cầm lỏng hoặc cứng, chế độ cài sẵn phải chỉnh lại, khó vệ sinh, khó hiểu cách dùng.',
      notThis: 'Nút không phản hồi (CONTROL_FAULT); khay gãy, kẹt hỏng (MECH_PART); chê nhiệt không đủ (WEAK_HEAT).',
      examples: ['Thời gian và nhiệt độ cài sẵn chưa chuẩn, phải chỉnh theo thực tế.', 'Rổ chiên bị vênh, tay cầm quá cứng nên mẹ không dám rút mạnh.']
    },
    NO_MANUAL: {
      label: 'Thiếu sách hướng dẫn, hướng dẫn lắp đặt',
      parentCategory: 'ProductQuality', parentCause: 'MissingAccessory', owner: 'seller', component: 'Giấy tờ đi kèm',
      description: 'Trong hộp không có sách hướng dẫn sử dụng hoặc hướng dẫn đấu nối, lắp đặt; hoặc có nhưng sơ sài, sai.',
      notThis: 'Thiếu phiếu bảo hành (NO_WARRANTY_CARD); có hướng dẫn nhưng vẫn thấy khó dùng (USABILITY).',
      examples: ['Giao hàng nhanh nhưng trong thùng không có sách hướng dẫn thì biết đường nào mà dùng.', 'Không có hướng dẫn đấu nguồn, có tới 4 dây không hiểu đấu kiểu gì.']
    },
    NO_WARRANTY_CARD: {
      label: 'Thiếu phiếu bảo hành',
      parentCategory: 'ProductQuality', parentCause: 'MissingAccessory', owner: 'seller', component: 'Giấy tờ đi kèm',
      description: 'Không thấy phiếu hay sổ bảo hành giấy trong kiện hàng.',
      notThis: 'Có máy nhưng kích hoạt bảo hành điện tử báo lỗi (WARRANTY_ACTIVATION).',
      examples: ['Sao không có phiếu bảo hành bạn ơi.', 'Bảo hành 2 năm mà giao đến không thấy có phiếu bảo hành.']
    },
    MISSING_PART: {
      label: 'Thiếu linh kiện, phụ kiện',
      parentCategory: 'ProductQuality', parentCause: 'MissingAccessory', owner: 'seller', component: 'Phụ kiện',
      description: 'Thiếu bộ phận đi kèm theo máy: nắp, cốc đong, vỉ, que đánh, dây nguồn, chân đế.',
      notThis: 'Thiếu quà tặng khuyến mãi (GIFT_NOT_DELIVERED); thiếu giấy tờ (NO_MANUAL, NO_WARRANTY_CARD).',
      examples: ['Thiếu nắp cối nhỏ, mô tả ghi có 2 cối mà chỉ có 1.']
    },
    WARRANTY_ACTIVATION: {
      label: 'Không kích hoạt được bảo hành điện tử',
      parentCategory: 'CustomerService', parentCause: 'UnresolvedCase', owner: 'after_sales', component: 'Bảo hành điện tử',
      description: 'Quét mã hoặc nhắn tin kích hoạt bảo hành báo lỗi, không tìm thấy serial, máy chưa được đăng ký.',
      notThis: 'Không có phiếu giấy (NO_WARRANTY_CARD). Khách nghi hàng nhái VÌ không kích hoạt được thì vẫn chọn khóa này.',
      examples: ['Quét serial để kích hoạt bảo hành nhưng hệ thống báo lỗi vì không tìm thấy serial.', 'Nhắn tin bảo hành thì người ta gửi lại máy chưa được đăng ký bảo hành.']
    },
    INSTALLATION: {
      label: 'Lắp đặt, kỹ thuật viên',
      parentCategory: 'CustomerService', parentCause: 'WrongInformation', owner: 'after_sales', component: 'Dịch vụ lắp đặt',
      description: 'Vấn đề ở khâu lắp đặt: không hỗ trợ lắp, hẹn lắp chậm, kỹ thuật viên không hiểu sản phẩm, lắp sai.',
      notThis: 'Thiếu giấy hướng dẫn lắp đặt (NO_MANUAL).',
      examples: ['Nhân viên lắp ráp chẳng am hiểu về sản phẩm, chỉ có đấu dây điện.', 'Dùng tốt nhưng không hỗ trợ lắp đặt nên hơi mệt.']
    },
    GIFT_NOT_DELIVERED: {
      label: 'Quà tặng, khuyến mãi không giao',
      parentCategory: 'PricePromotion', parentCause: 'MisleadingPromo', owner: 'seller', component: 'Chương trình khuyến mãi',
      description: 'Trang bán hứa tặng kèm quà hoặc giảm giá nhưng khách không nhận được, nhận thiếu, hoặc quà bị tách đơn rồi hủy.',
      notThis: 'Thiếu phụ kiện thuộc bộ máy (MISSING_PART).',
      examples: ['Treo tặng bình nước nhưng đặt hàng vẫn không có.', 'Mua vào 9.11 có tặng 2 ly inox mà nhận hàng lại có 1.']
    },
    TRANSIT_DENT: {
      label: 'Móp, vỡ do vận chuyển',
      parentCategory: 'Delivery', parentCause: 'DamagedInTransit', owner: 'logistics', component: 'Đóng gói, vận chuyển',
      description: 'Thùng bẹp, máy hoặc quà móp méo, vỡ, sứt do va đập khi giao hay đóng gói sơ sài.',
      notThis: 'Xước, sơn lỗi từ nhà máy (FINISH_DEFECT). Phân vân giữa hai bên thì chọn khóa khách nói tới: "do vận chuyển", "đóng gói" là TRANSIT_DENT.',
      examples: ['Lần 1 đóng gói không cẩn thận nên về đến tay móp méo tùm lum.', 'Mới nhận hàng mà chân kệ lưới bị sứt ra rồi.']
    }
  }
};

/** Trường 2: lúc khách phát hiện lỗi. Không nói thì UNKNOWN; câu không phải lỗi sản phẩm hoặc giao hàng thì để trống */
const FAILURE_TIMINGS = {
  ON_ARRIVAL: { label: 'Ngay khi nhận hoặc lần dùng đầu', description: 'Mở hộp đã thấy, hoặc vừa cắm thử, dùng lần đầu đã lỗi.' },
  EARLY: { label: 'Sau vài lần dùng (dưới khoảng 1 tháng)', description: 'Lúc đầu chạy được rồi hỏng: "dùng 1-2 lần", "được 2 tuần", "mới mua chưa được 1 tháng".' },
  LATER: { label: 'Sau thời gian dài', description: 'Dùng từ khoảng 1 tháng trở lên mới hỏng.' },
  UNKNOWN: { label: 'Không rõ', description: 'Câu không cho biết lúc nào.' }
};

/** Trường 3 (suy ra): khâu chịu trách nhiệm sửa */
const ROOT_OWNERS = {
  manufacturer: 'Sản xuất, chất lượng máy',
  logistics: 'Đóng gói và vận chuyển',
  seller: 'Người bán, gian hàng',
  after_sales: 'Bảo hành, lắp đặt'
};

function normalizeTiming(raw) {
  if (raw == null) return null;
  const k = String(raw).trim().toUpperCase();
  return FAILURE_TIMINGS[k] ? k : null;
}

function timingLabel(key) {
  return FAILURE_TIMINGS[key]?.label || null;
}

function rootOwnerOf(code, pack = DEFAULT_ROOT_PACK) {
  const info = rootCauseInfo(code, pack);
  return info?.owner || null;
}

function rootPack(pack = DEFAULT_ROOT_PACK) {
  return ROOT_PACKS[pack] || ROOT_PACKS[DEFAULT_ROOT_PACK];
}

function rootCauseKeys(pack = DEFAULT_ROOT_PACK) {
  return Object.keys(rootPack(pack));
}

function rootCauseInfo(code, pack = DEFAULT_ROOT_PACK) {
  if (!code) return null;
  const p = rootPack(pack);
  const key = String(code).trim().toUpperCase();
  if (p[key]) return { key, pack, ...p[key] };
  // Tìm ngược theo nhãn hiển thị (không phân biệt hoa thường)
  const low = String(code).trim().toLowerCase();
  const hit = Object.entries(p).find(([, v]) => v.label.toLowerCase() === low);
  return hit ? { key: hit[0], pack, ...hit[1] } : null;
}

function rootCauseLabel(code, pack = DEFAULT_ROOT_PACK) {
  const info = rootCauseInfo(code, pack);
  return info ? info.label : null;
}

function rootCausesFor(subCategory, pack = DEFAULT_ROOT_PACK) {
  const p = rootPack(pack);
  return Object.entries(p)
    .filter(([, v]) => !subCategory || v.parentCause === subCategory)
    .map(([key, v]) => ({
      key,
      label: v.label,
      parentCategory: v.parentCategory,
      parentCause: v.parentCause,
      description: v.description,
      notThis: v.notThis || null,
      owner: v.owner || null,
      component: v.component || null
    }));
}

/**
 * Chuẩn hóa danh sách nguyên nhân gốc rễ cấp 3 (L3):
 *  - Chấp nhận mảng, chuỗi đơn hoặc chuỗi phân cách dấu phẩy;
 *  - Loại bỏ NONE, giá trị rỗng, khóa lạ, khử trùng lặp theo thứ tự;
 *  - Tùy chọn lọc theo `subCategory` / `allowedCauses` khi `strictParent: true`;
 *  - Trả `[]` nếu `nonComplaint: true` hoặc `category === 'Other'`.
 */
function normalizeRootCauses(raw, opts = {}) {
  const {
    pack = DEFAULT_ROOT_PACK,
    subCategory = null,
    allowedCauses = null,
    strictParent = false,
    category = null,
    nonComplaint = false
  } = opts || {};

  if (nonComplaint || category === 'Other') return [];
  if (raw == null) return [];

  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;|]+/)
      : [];

  const allowedSet = Array.isArray(allowedCauses)
    ? new Set(allowedCauses.filter(Boolean))
    : allowedCauses instanceof Set
      ? allowedCauses
      : subCategory && strictParent
        ? new Set([subCategory])
        : null;

  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (item == null) continue;
    const rawStr = typeof item === 'object' ? (item.key || item.code || item.rootCause || '') : String(item);
    const trimmed = rawStr.trim();
    if (!trimmed || trimmed.toUpperCase() === 'NONE') continue;
    const info = rootCauseInfo(trimmed, pack);
    if (!info) continue;
    if (strictParent && allowedSet && !allowedSet.has(info.parentCause)) continue;
    if (seen.has(info.key)) continue;
    seen.add(info.key);
    out.push(info.key);
  }
  return out;
}

function flatRootPacks() {
  const out = {};
  for (const [packName, items] of Object.entries(ROOT_PACKS)) {
    out[packName] = Object.entries(items).map(([key, v]) => ({
      key,
      label: v.label,
      parentCategory: v.parentCategory,
      parentCause: v.parentCause,
      description: v.description,
      notThis: v.notThis || null,
      owner: v.owner || null,
      component: v.component || null,
      examples: v.examples || []
    }));
  }
  return out;
}

// ==================================================================
// LOẠI HÀNG GIA DỤNG (`productTypeOf`) — HÀM THUẦN
// ==================================================================

/**
 * Từ điển nhận diện loại sản phẩm gia dụng từ tên sản phẩm (dùng làm tiền tố
 * `[loại hàng]` cho mô hình v5 và chiều gom nhóm phân tích L3).
 * Thứ tự ưu tiên cụm cụ thể trước cụm chung (ví dụ "nồi chiên không dầu" trước "nồi").
 */
const WB_L = '(?<![\\p{L}\\p{N}])';
const WB_R = '(?![\\p{L}\\p{N}])';
const viRe = (pattern) => new RegExp(`${WB_L}(?:${pattern})${WB_R}`, 'iu');

const PRODUCT_TYPE_RULES = [
  ['Nồi chiên không dầu', viRe('nồi\\s+chiên(?:\\s+không\\s+dầu|\\s+hơi\\s+nước|\\s+nướng)?|air\\s*fryer')],
  ['Lò vi sóng', viRe('lò\\s+vi\\s+sóng|microwave')],
  ['Lò nướng', viRe('lò\\s+nướng')],
  ['Máy làm sữa hạt', viRe('máy\\s+(?:làm\\s+|nấu\\s+)?sữa\\s+hạt')],
  ['Máy xay sinh tố', viRe('máy\\s+xay\\s+sinh\\s+tố|máy\\s+xay\\s+cầm\\s+tay|máy\\s+xay\\s+đa\\s+năng')],
  ['Máy xay thịt', viRe('máy\\s+xay\\s+thịt|máy\\s+xay\\s+tỏi')],
  ['Máy xay', viRe('máy\\s+xay')],
  ['Máy ép chậm', viRe('máy\\s+ép\\s+(?:chậm|trái\\s+cây|hoa\\s+quả|cam)')],
  ['Bếp từ', viRe('bếp\\s+(?:điện\\s+)?từ')],
  ['Bếp hồng ngoại', viRe('bếp\\s+hồng\\s+ngoại')],
  ['Bếp điện', viRe('bếp\\s+(?:điện|nướng|lẩu)')],
  ['Nồi áp suất', viRe('nồi\\s+áp\\s+suất')],
  ['Nồi cơm điện', viRe('nồi\\s+cơm(?:\\s+điện(?:\\s+tử)?)?')],
  ['Nồi lẩu điện', viRe('nồi\\s+lẩu(?:\\s+điện)?|ca\\s+nấu\\s+mì')],
  ['Nồi nấu chậm', viRe('nồi\\s+(?:nấu|hầm)\\s+chậm|nồi\\s+chưng\\s+yến')],
  ['Ấm siêu tốc', viRe('(?:ấm|bình)\\s+(?:đun\\s+)?siêu\\s+tốc|ấm\\s+đun\\s+nước')],
  ['Bình thủy điện', viRe('bình\\s+thủy(?:\\s+điện)?')],
  ['Bàn ủi hơi nước', viRe('bàn\\s+(?:ủi|là)\\s+hơi\\s+nước')],
  ['Bàn ủi', viRe('bàn\\s+(?:ủi|là)')],
  ['Máy sấy tóc', viRe('máy\\s+sấy\\s+tóc')],
  ['Máy đánh trứng', viRe('máy\\s+đánh\\s+trứng|máy\\s+trộn\\s+bột')],
  ['Máy pha cà phê', viRe('máy\\s+pha\\s+cà\\s+phê')],
  ['Máy hút bụi', viRe('máy\\s+hút\\s+bụi|robot\\s+hút\\s+bụi')],
  ['Máy lọc không khí', viRe('máy\\s+lọc\\s+không\\s+khí')],
  ['Máy lọc nước', viRe('máy\\s+lọc\\s+nước')],
  ['Quạt điện', viRe('quạt\\s+(?:đứng|bàn|treo|tháp|hơi\\s+nước|điều\\s+hòa|tích\\s+điện|sạc|điện)')],
  ['Máy hút mùi', viRe('máy\\s+hút\\s+mùi')],
  ['Máy rửa chén', viRe('máy\\s+rửa\\s+(?:chén|bát)')],
  ['Máy vắt cam', viRe('máy\\s+vắt\\s+cam')],
  ['Máy nướng bánh', viRe('máy\\s+(?:nướng|làm)\\s+bánh')],
  ['Nồi, chảo', viRe('bộ\\s+nồi|chảo\\s+chống\\s+dính|nồi\\s+inox|chảo\\s+từ')]
];

/** Tiền tố mã máy BlueStone dự phòng khi tên sản phẩm chỉ ghi mã model */
const BLUESTONE_CODE_RULES = [
  ['Nồi chiên không dầu', /\bAFB[-_\s]?\d{3,4}\b/i],
  ['Lò vi sóng', /\bMOB[-_\s]?\d{3,4}\b/i],
  ['Lò nướng', /\bEOB[-_\s]?\d{3,4}\b/i],
  ['Bếp từ', /\bICB[-_\s]?\d{3,4}\b/i],
  ['Nồi áp suất', /\bPCB[-_\s]?\d{3,4}\b/i],
  ['Nồi cơm điện', /\bRCB[-_\s]?\d{3,4}\b/i],
  ['Bàn ủi hơi nước', /\b(?:GSB|SIB)[-_\s]?\d{3,4}\b/i],
  ['Bàn ủi', /\bDIB[-_\s]?\d{3,4}\b/i],
  ['Máy sấy tóc', /\bHDB[-_\s]?\d{3,4}\b/i],
  ['Máy đánh trứng', /\bHMB[-_\s]?\d{3,4}\b/i],
  ['Ấm siêu tốc', /\bKTB[-_\s]?\d{3,4}\b/i],
  ['Máy ép chậm', /\bSJB[-_\s]?\d{3,4}\b/i],
  ['Máy làm sữa hạt', /\bSMB[-_\s]?\d{3,4}\b/i],
  ['Máy xay sinh tố', /\bBLB[-_\s]?\d{3,4}\b/i]
];

function productTypeOf(productName) {
  const s = String(productName || '').normalize('NFC').trim();
  if (!s) return null;
  for (const [label, re] of PRODUCT_TYPE_RULES) {
    if (re.test(s)) return label;
  }
  for (const [label, re] of BLUESTONE_CODE_RULES) {
    if (re.test(s)) return label;
  }
  return null;
}

const APPLIANCE_CAT_RE = /gia\s*dụng|nhà\s*bếp|điện\s*gia\s*dụng|thiết\s*bị\s*bếp|đồ\s*bếp|bluestone/i;

function isApplianceProduct(productName, productCategory) {
  if (productTypeOf(productName)) return true;
  return APPLIANCE_CAT_RE.test(String(productCategory || '').normalize('NFC'));
}

module.exports = {
  TAXONOMY,
  CATEGORY_KEYS,
  CAUSE_COUNT,
  TEST_SURFACE,
  DEFAULT_ROOT_PACK,
  ROOT_PACKS,
  FAILURE_TIMINGS,
  ROOT_OWNERS,
  normalizeTiming,
  timingLabel,
  rootOwnerOf,
  normalizeCategory,
  normalizeCause,
  categoryLabel,
  causeLabel,
  categoryImpact,
  categoryOwner,
  classifyByRules,
  isCourierPraise,
  keywordForms,
  flatTaxonomy,
  rootPack,
  rootCauseKeys,
  rootCauseInfo,
  rootCauseLabel,
  rootCausesFor,
  normalizeRootCauses,
  flatRootPacks,
  productTypeOf,
  isApplianceProduct
};
