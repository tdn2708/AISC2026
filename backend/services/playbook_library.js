/**
 * THƯ VIỆN PLAYBOOK CÓ THAM SỐ
 * ==================================================================
 * Đây là bản kế thừa của `playbook.js`, giữ nguyên triết lý kiến trúc —
 * hành động do quy tắc nghiệp vụ quyết định, không do mô hình sinh ra —
 * nhưng sửa đúng chỗ làm cho tầng khuyến nghị trở nên cứng nhắc.
 *
 * ------------------------------------------------------------------
 * BA THAY ĐỔI SO VỚI BẢN CŨ
 *
 * 1. HÀNH ĐỘNG LÀ TEMPLATE CÓ CHỖ TRỐNG, KHÔNG PHẢI CHUỖI CỐ ĐỊNH.
 *    Bản cũ: "Làm việc với đơn vị vận chuyển tại khu vực bị ảnh hưởng".
 *    Bản này: "Làm việc với đơn vị vận chuyển tại {region}, nơi chiếm
 *    {share} phản hồi trễ trong kỳ". Chỗ trống chỉ được điền bằng giá
 *    trị đã qua kiểm định tập trung ở evidence_profile.
 *
 * 2. MỖI HÀNH ĐỘNG KHAI BÁO ĐIỀU KIỆN DỮ LIỆU CỦA NÓ (`requires`).
 *    Đây là cơ chế biến động cơ từ cố định thành hướng dữ liệu. Không
 *    xác định được khu vực thì hành động "chuyển tuyến cho khu vực đó"
 *    KHÔNG được đề xuất — thay vào đó hệ thống đề xuất việc thu thập
 *    đúng trường dữ liệu còn thiếu. Cùng một nguyên nhân, hai bộ dữ
 *    liệu khác nhau sẽ cho hai danh sách hành động khác nhau.
 *
 * 3. MỖI HÀNH ĐỘNG MANG THEO CHI PHÍ VÀ HIỆU QUẢ KỲ VỌNG.
 *    Nhờ đó thứ tự hiển thị là thứ tự giá trị kỳ vọng, không phải thứ
 *    tự khai báo trong mảng. Một danh sách mười việc không xếp hạng thì
 *    thực tế là một danh sách không việc nào.
 *
 * ------------------------------------------------------------------
 * `expectedReduction` là GIẢ ĐỊNH KHỞI TẠO, không phải số đo. Nó là
 * điểm xuất phát để xếp hạng khi chưa có lịch sử. Sau mỗi lần khuyến
 * nghị được chấp nhận, recommender đo lại tỉ lệ khiếu nật trong đúng
 * phạm vi đó sau `followUpDays` và cập nhật con số này bằng quan sát
 * thật. Giả định chỉ tồn tại cho tới lần đo đầu tiên.
 */

/** Ngữ nghĩa các chỗ trống dùng trong template */
const SLOTS = {
  region: 'khu vực',
  product: 'sản phẩm',
  productGroup: 'nhóm hàng',
  channel: 'kênh',
  hour: 'khung giờ',
  weekday: 'ngày trong tuần',
  carrier: 'đơn vị vận chuyển',
  batch: 'số lô',
  agent: 'mã nhân sự',
  appVersion: 'phiên bản ứng dụng'
};

/**
 * Hành động thu thập dữ liệu, dùng khi một chiều cần thiết còn thiếu.
 * Đây là loại khuyến nghị mà bản cũ hoàn toàn không có, dù nó thường là
 * việc đáng làm nhất: không có dữ liệu thì mọi vòng phân tích sau đều
 * dừng ở mức chung chung.
 */
const INSTRUMENTATION_ACTIONS = {
  carrier: {
    id: 'INS-CARRIER',
    kind: 'INTERNAL_FIX',
    template:
      'Bổ sung trường đơn vị vận chuyển vào bản ghi đơn hàng và phản hồi. Hiện {evidenceCount} phản hồi giao vận trong cảnh báo này không quy được về nhà xe nào, nên chưa thể đàm phán với đúng đối tác.',
    requires: [],
    effortDays: 3,
    reversible: true,
    expectedReduction: 0,
    strategicValue: 0.8,
    cooldownDays: 90
  },
  batch: {
    id: 'INS-BATCH',
    kind: 'INTERNAL_FIX',
    template:
      'Gắn số lô sản xuất vào dữ liệu bán hàng. Không có số lô thì phương án duy nhất khi phát hiện hàng lỗi là kiểm tra toàn bộ tồn kho, đắt hơn nhiều lần so với khoanh vùng một lô.',
    requires: [],
    effortDays: 5,
    reversible: true,
    expectedReduction: 0,
    strategicValue: 0.75,
    cooldownDays: 90
  },
  agent: {
    id: 'INS-AGENT',
    kind: 'INTERNAL_FIX',
    template:
      'Gắn mã nhân sự CSKH vào từng hội thoại. Hiện phản ánh về chất lượng phục vụ không quy được về ca trực nào, nên việc đào tạo lại buộc phải làm đại trà.',
    requires: [],
    effortDays: 2,
    reversible: true,
    expectedReduction: 0,
    strategicValue: 0.6,
    cooldownDays: 90
  },
  appVersion: {
    id: 'INS-APPVER',
    kind: 'INTERNAL_FIX',
    template:
      'Ghi phiên bản ứng dụng kèm mỗi phản hồi kỹ thuật. Không có phiên bản thì đội kỹ thuật không xác định được nên quay lui bản nào.',
    requires: [],
    effortDays: 1,
    reversible: true,
    expectedReduction: 0,
    strategicValue: 0.7,
    cooldownDays: 90
  }
};

/**
 * THƯ VIỆN HÀNH ĐỘNG THEO NGUYÊN NHÂN CỐT LÕI.
 *
 * `tier`        baseline áp dụng mọi mức; escalated chỉ khi Cao/Nghiêm trọng
 * `requires`    slot bắt buộc phải điền được, nếu không hành động bị loại
 * `worksWhen`   mức tập trung phù hợp: FOCUSED một điểm hỏng, DIFFUSE hỏng dàn đều
 * `gapSlot`     khi slot này thiếu, đề xuất hành động thu thập dữ liệu tương ứng
 */
const LIBRARY = {
  LateDelivery: {
    category: 'Delivery',
    gapSlot: 'carrier',
    actions: [
      {
        id: 'LD-AUDIT-REGION',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template:
          'Đối chiếu thời gian giao thực tế tại {region}, nơi chiếm {topShare} phản hồi trễ trong kỳ so với {topBaselineShare} ở nền.',
        requires: ['region'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.15,
        cooldownDays: 14
      },
      {
        id: 'LD-AUDIT-ALL',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template:
          'Đối chiếu thời gian giao thực tế theo từng đơn vị vận chuyển và từng khu vực. Phản hồi trễ trong kỳ trải đều, không dồn vào một khu vực nào, nên cần rà soát toàn tuyến.',
        requires: [],
        worksWhen: ['PARTIAL', 'DIFFUSE'],
        effortDays: 2,
        reversible: true,
        expectedReduction: 0.12,
        cooldownDays: 14
      },
      {
        id: 'LD-PEAK-CAPACITY',
        tier: 'baseline',
        kind: 'INTERNAL_FIX',
        template:
          'Tăng năng lực lấy hàng trong {hour}, khung giờ chiếm {topShare} số phản hồi trễ của kỳ này.',
        requires: ['hour'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 2,
        reversible: true,
        expectedReduction: 0.2,
        cooldownDays: 21
      },
      {
        id: 'LD-PARTNER-SLA',
        tier: 'escalated',
        kind: 'CONTACT_PARTNER',
        template:
          'Làm việc với đơn vị vận chuyển phụ trách {region} và yêu cầu cam kết thời gian bằng văn bản. Kỳ này có {affected} khách bị ảnh hưởng, giá trị đơn liên quan ước tính {revenue}.',
        requires: ['region'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 3,
        reversible: true,
        expectedReduction: 0.35,
        cooldownDays: 30
      },
      {
        id: 'LD-REROUTE',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template:
          'Tạm chuyển tuyến {region} sang đơn vị vận chuyển dự phòng cho tới khi tỉ lệ trễ trở lại nền {baselineRate}.',
        requires: ['region'],
        worksWhen: ['FOCUSED'],
        effortDays: 2,
        reversible: true,
        expectedReduction: 0.45,
        cooldownDays: 30
      },
      {
        id: 'LD-PROACTIVE-NOTICE',
        tier: 'escalated',
        kind: 'CUSTOMER_CONTACT',
        template:
          'Chủ động thông báo trễ hẹn cho khách đang có đơn treo tại {region}, ước tính {affected} khách.',
        requires: ['region'],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: false,
        expectedReduction: 0.25,
        cooldownDays: 7
      }
    ]
  },

  DamagedInTransit: {
    category: 'Delivery',
    gapSlot: 'carrier',
    actions: [
      {
        id: 'DT-PACKAGING',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Kiểm tra quy cách đóng gói của {productGroup}, nhóm chiếm {topShare} phản hồi hư hỏng trong kỳ.',
        requires: ['productGroup'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.2,
        cooldownDays: 21
      },
      {
        id: 'DT-PHOTO-LOG',
        tier: 'baseline',
        kind: 'INTERNAL_FIX',
        template: 'Chụp ảnh hiện trạng kiện hàng tại điểm xuất kho trong 7 ngày tới để xác định hư hỏng phát sinh trước hay sau khi rời kho.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.1,
        cooldownDays: 30
      },
      {
        id: 'DT-UPGRADE-PACK',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Nâng cấp vật liệu đệm cho {productGroup} từ lô xuất kho kế tiếp.',
        requires: ['productGroup'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 3,
        reversible: true,
        expectedReduction: 0.4,
        cooldownDays: 45
      },
      {
        id: 'DT-CLAIM',
        tier: 'escalated',
        kind: 'CONTACT_PARTNER',
        template: 'Lập biên bản tỉ lệ hư hỏng {currentRate} tại {region} và yêu cầu đơn vị vận chuyển bồi hoàn, giá trị liên quan {revenue}.',
        requires: ['region'],
        worksWhen: ['FOCUSED'],
        effortDays: 3,
        reversible: true,
        expectedReduction: 0.15,
        cooldownDays: 30
      },
      {
        id: 'DT-VOUCHER',
        tier: 'escalated',
        kind: 'FINANCIAL',
        template: 'Gửi voucher xin lỗi cho {affected} khách bị ảnh hưởng trong kỳ.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: false,
        expectedReduction: 0.2,
        cooldownDays: 30
      }
    ]
  },

  LostPackage: {
    category: 'Delivery',
    gapSlot: 'carrier',
    actions: [
      {
        id: 'LP-TRACE',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Truy vết mã vận đơn của {evidenceCount} đơn bị phản ánh thất lạc trong kỳ.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.1,
        cooldownDays: 7
      },
      {
        id: 'LP-FORMAL-CLAIM',
        tier: 'escalated',
        kind: 'CONTACT_PARTNER',
        template: 'Mở khiếu nại chính thức với đơn vị vận chuyển cho toàn bộ đơn thất lạc tại {region} trong kỳ, giá trị {revenue}.',
        requires: ['region'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 3,
        reversible: true,
        expectedReduction: 0.3,
        cooldownDays: 30
      },
      {
        id: 'LP-REFUND',
        tier: 'escalated',
        kind: 'FINANCIAL',
        template: 'Gửi bù hoặc hoàn tiền cho {affected} khách có đơn thất lạc, giá trị ước tính {revenue}.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 2,
        reversible: false,
        expectedReduction: 0.35,
        cooldownDays: 14
      }
    ]
  },

  CourierAttitude: {
    category: 'Delivery',
    gapSlot: 'carrier',
    actions: [
      {
        id: 'CA-REPORT',
        tier: 'baseline',
        kind: 'CONTACT_PARTNER',
        template: 'Gửi danh sách {evidenceCount} phản ánh về thái độ giao hàng tại {region} cho đối tác vận chuyển.',
        requires: ['region'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.2,
        cooldownDays: 21
      },
      {
        id: 'CA-REPLACE',
        tier: 'escalated',
        kind: 'CONTACT_PARTNER',
        template: 'Yêu cầu đối tác thay nhân sự phụ trách tuyến {region}, nơi chiếm {topShare} phản ánh loại này.',
        requires: ['region'],
        worksWhen: ['FOCUSED'],
        effortDays: 2,
        reversible: true,
        expectedReduction: 0.45,
        cooldownDays: 45
      }
    ]
  },

  TechnicalDefect: {
    category: 'ProductQuality',
    gapSlot: 'batch',
    actions: [
      {
        id: 'TD-TRACE-SKU',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Truy xuất lịch sử nhập và sản xuất của {product}, sản phẩm chiếm {topShare} phản hồi lỗi kỹ thuật trong kỳ.',
        requires: ['product'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.15,
        cooldownDays: 14
      },
      {
        id: 'TD-DEFECT-RATE',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Đối chiếu tỉ lệ lỗi theo lô để xác định lô nghi vấn. Tỉ lệ hiện tại {currentRate} so với nền {baselineRate}.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 2,
        reversible: true,
        expectedReduction: 0.15,
        cooldownDays: 14
      },
      {
        id: 'TD-HALT-SALE',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Tạm dừng bán {product} cho tới khi có kết quả kiểm tra. Doanh thu đang chịu rủi ro {revenue}.',
        requires: ['product'],
        worksWhen: ['FOCUSED'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.6,
        cooldownDays: 30
      },
      {
        id: 'TD-STOCK-CHECK',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Kiểm tra toàn bộ tồn kho của {product}.',
        requires: ['product'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 3,
        reversible: true,
        expectedReduction: 0.4,
        cooldownDays: 45
      },
      {
        id: 'TD-PROACTIVE-SWAP',
        tier: 'escalated',
        kind: 'FINANCIAL',
        template: 'Chương trình đổi trả chủ động cho khách đã mua {product}, ước tính {affected} khách trong kỳ.',
        requires: ['product'],
        worksWhen: ['FOCUSED'],
        effortDays: 5,
        reversible: false,
        expectedReduction: 0.5,
        cooldownDays: 60
      }
    ]
  },

  NotAsDescribed: {
    category: 'ProductQuality',
    actions: [
      {
        id: 'NAD-REVIEW-PAGE',
        tier: 'baseline',
        kind: 'INTERNAL_FIX',
        template: 'Rà soát ảnh và mô tả của {product} trên trang bán.',
        requires: ['product'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.3,
        cooldownDays: 30
      },
      {
        id: 'NAD-REVIEW-ALL',
        tier: 'baseline',
        kind: 'INTERNAL_FIX',
        template: 'Rà soát mô tả sản phẩm trên toàn gian hàng. Phản hồi loại này trải đều nhiều sản phẩm, cho thấy vấn đề nằm ở cách viết mô tả chứ không ở một mã hàng.',
        requires: [],
        worksWhen: ['PARTIAL', 'DIFFUSE'],
        effortDays: 3,
        reversible: true,
        expectedReduction: 0.25,
        cooldownDays: 45
      },
      {
        id: 'NAD-FIX-SPEC',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Cập nhật ảnh thật và ghi rõ thông số dễ gây hiểu nhầm của {product}.',
        requires: ['product'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 2,
        reversible: true,
        expectedReduction: 0.45,
        cooldownDays: 30
      },
      {
        id: 'NAD-AUDIT-ADS',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Rà soát nội dung quảng cáo đang chạy cho {product}.',
        requires: ['product'],
        worksWhen: ['FOCUSED'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.2,
        cooldownDays: 30
      }
    ]
  },

  SuspectedCounterfeit: {
    category: 'ProductQuality',
    gapSlot: 'batch',
    actions: [
      {
        id: 'SC-DOCS',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Đối chiếu chứng từ nhập hàng của {product}.',
        requires: ['product'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 2,
        reversible: true,
        expectedReduction: 0.2,
        cooldownDays: 30
      },
      {
        id: 'SC-DELIST',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Tạm ẩn {product} khỏi gian hàng cho tới khi xác minh xong nguồn gốc. Rủi ro uy tín cao hơn doanh thu {revenue} đang mất.',
        requires: ['product'],
        worksWhen: ['FOCUSED'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.7,
        cooldownDays: 30
      },
      {
        id: 'SC-DOSSIER',
        tier: 'escalated',
        kind: 'INVESTIGATE',
        template: 'Chuẩn bị hồ sơ chứng minh nguồn gốc để phản hồi sàn và khách hàng.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 3,
        reversible: true,
        expectedReduction: 0.2,
        cooldownDays: 30
      }
    ]
  },

  GatewayError: {
    category: 'Payment',
    actions: [
      {
        id: 'GE-LOG',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Kiểm tra log cổng thanh toán trong {hour}, khung giờ tập trung {topShare} phản ánh lỗi.',
        requires: ['hour'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.2,
        cooldownDays: 7
      },
      {
        id: 'GE-LOG-ALL',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Kiểm tra log cổng thanh toán trong toàn bộ cửa sổ {windowDays}. Lỗi rải đều các khung giờ, nghi vấn thiên về cấu hình hơn là tải.',
        requires: [],
        worksWhen: ['PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.2,
        cooldownDays: 7
      },
      {
        id: 'GE-ESCALATE',
        tier: 'escalated',
        kind: 'CONTACT_PARTNER',
        template: 'Báo khẩn cho nhà cung cấp cổng thanh toán kèm log khung giờ {hour} và {evidenceCount} giao dịch lỗi.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.4,
        cooldownDays: 14
      },
      {
        id: 'GE-FAILOVER',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Tạm ẩn cổng thanh toán đang lỗi và chuyển sang phương thức dự phòng. Doanh thu đang chịu rủi ro {revenue}.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.65,
        cooldownDays: 14
      }
    ]
  },

  DoubleCharge: {
    category: 'Payment',
    actions: [
      {
        id: 'DC-RECONCILE',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Đối soát giao dịch trùng trong hệ thống thanh toán cho {evidenceCount} trường hợp được phản ánh.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.15,
        cooldownDays: 7
      },
      {
        id: 'DC-LIST',
        tier: 'escalated',
        kind: 'INVESTIGATE',
        template: 'Lập danh sách giao dịch bị trừ hai lần kèm mã đơn, tổng giá trị liên quan {revenue}.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.2,
        cooldownDays: 7
      },
      {
        id: 'DC-REFUND',
        tier: 'escalated',
        kind: 'FINANCIAL',
        template: 'Hoàn tiền cho {affected} khách bị trừ trùng, giá trị {revenue}.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 2,
        reversible: false,
        expectedReduction: 0.6,
        cooldownDays: 7
      }
    ]
  },

  SlowResponse: {
    category: 'CustomerService',
    gapSlot: 'agent',
    actions: [
      {
        id: 'SR-MEASURE',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Đo thời gian phản hồi trung bình theo từng ca trực, tập trung vào {hour} nơi có {topShare} phản ánh chờ lâu.',
        requires: ['hour'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.15,
        cooldownDays: 14
      },
      {
        id: 'SR-STAFFING',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Bổ sung nhân sự trực trong {hour}, khung giờ có thời gian chờ dài nhất.',
        requires: ['hour'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 3,
        reversible: true,
        expectedReduction: 0.45,
        cooldownDays: 30
      },
      {
        id: 'SR-CALLBACK',
        tier: 'escalated',
        kind: 'CUSTOMER_CONTACT',
        template: 'Liên hệ lại {affected} khách đang chờ quá 24 giờ trên kênh {channel}.',
        requires: ['channel'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: false,
        expectedReduction: 0.3,
        cooldownDays: 7
      }
    ]
  },

  BadAttitude: {
    category: 'CustomerService',
    gapSlot: 'agent',
    actions: [
      {
        id: 'BA-EXTRACT',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Trích xuất {evidenceCount} hội thoại bị phản ánh trên kênh {channel} để đối chiếu.',
        requires: ['channel'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.15,
        cooldownDays: 14
      },
      {
        id: 'BA-ESCALATE-MGR',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Thông báo cho quản lý bộ phận và yêu cầu giải trình về {evidenceCount} phản ánh trong {windowDays} qua.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.3,
        cooldownDays: 21
      },
      {
        id: 'BA-TRAINING',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Đưa nhóm nhân sự trực {hour} vào lịch đào tạo lại kỹ năng phục vụ.',
        requires: ['hour'],
        worksWhen: ['FOCUSED'],
        effortDays: 5,
        reversible: true,
        expectedReduction: 0.4,
        cooldownDays: 60
      }
    ]
  },

  WrongInformation: {
    category: 'CustomerService',
    actions: [
      {
        id: 'WI-REVIEW-SCRIPT',
        tier: 'baseline',
        kind: 'INTERNAL_FIX',
        template: 'Rà soát kịch bản tư vấn đang dùng cho {product}.',
        requires: ['product'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.25,
        cooldownDays: 30
      },
      {
        id: 'WI-UPDATE-SCRIPT',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Cập nhật kịch bản tư vấn và thông báo tới toàn bộ nhân sự CSKH.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 2,
        reversible: true,
        expectedReduction: 0.4,
        cooldownDays: 45
      }
    ]
  },

  AppSlowOrCrash: {
    category: 'TechnicalApp',
    gapSlot: 'appVersion',
    actions: [
      {
        id: 'AS-CORRELATE',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Đối chiếu phản ánh với biểu đồ hiệu năng ứng dụng trong {hour}, khung giờ chiếm {topShare} phản ánh.',
        requires: ['hour'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.2,
        cooldownDays: 7
      },
      {
        id: 'AS-ALERT-ENG',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Báo đội kỹ thuật kèm khung giờ {hour} và {evidenceCount} phản ánh trong {windowDays}.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.45,
        cooldownDays: 7
      },
      {
        id: 'AS-NOTIFY-USERS',
        tier: 'escalated',
        kind: 'CUSTOMER_CONTACT',
        template: 'Thông báo cho người dùng nếu sự cố kéo dài quá 4 giờ, ước tính {affected} người bị ảnh hưởng.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: false,
        expectedReduction: 0.2,
        cooldownDays: 7
      }
    ]
  },

  SlowRefund: {
    category: 'ReturnRefund',
    actions: [
      {
        id: 'SRF-MEASURE',
        tier: 'baseline',
        kind: 'INVESTIGATE',
        template: 'Thống kê thời gian hoàn tiền trung bình theo từng phương thức thanh toán.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.15,
        cooldownDays: 14
      },
      {
        id: 'SRF-PRIORITIZE',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Ưu tiên xử lý các yêu cầu hoàn tiền quá hạn cam kết, tổng giá trị {revenue}.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 2,
        reversible: true,
        expectedReduction: 0.5,
        cooldownDays: 14
      },
      {
        id: 'SRF-NOTIFY',
        tier: 'escalated',
        kind: 'CUSTOMER_CONTACT',
        template: 'Thông báo tiến độ cho {affected} khách đang chờ hoàn tiền.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: false,
        expectedReduction: 0.25,
        cooldownDays: 7
      }
    ]
  },

  MisleadingPromo: {
    category: 'PricePromotion',
    actions: [
      {
        id: 'MP-REVIEW-TERMS',
        tier: 'baseline',
        kind: 'INTERNAL_FIX',
        template: 'Rà soát điều kiện áp dụng của chương trình khuyến mãi đang chạy trên {channel}.',
        requires: ['channel'],
        worksWhen: ['FOCUSED', 'PARTIAL'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.25,
        cooldownDays: 21
      },
      {
        id: 'MP-FIX-COPY',
        tier: 'escalated',
        kind: 'INTERNAL_FIX',
        template: 'Sửa nội dung truyền thông khuyến mãi và ghi rõ điều kiện áp dụng.',
        requires: [],
        worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
        effortDays: 1,
        reversible: true,
        expectedReduction: 0.45,
        cooldownDays: 21
      }
    ]
  }
};

/**
 * Hành động mặc định theo danh mục, khi chưa xác định được nguyên nhân.
 * Vẫn có tham số: ít nhất phải nói được phạm vi và quy mô.
 */
const CATEGORY_FALLBACK = {
  Delivery: [
    {
      id: 'FB-DELIVERY',
      tier: 'baseline',
      kind: 'INVESTIGATE',
      template: 'Rà soát khâu giao vận trong {windowDays} qua, {evidenceCount} phản hồi liên quan, tỉ lệ {currentRate} so với nền {baselineRate}.',
      requires: [],
      worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
      effortDays: 2,
      reversible: true,
      expectedReduction: 0.1,
      cooldownDays: 14
    }
  ],
  ProductQuality: [
    {
      id: 'FB-QUALITY',
      tier: 'baseline',
      kind: 'INVESTIGATE',
      template: 'Kiểm tra chất lượng hàng đang bán, {evidenceCount} phản hồi trong {windowDays}, tập trung nhiều nhất ở {product}.',
      requires: [],
      worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
      effortDays: 2,
      reversible: true,
      expectedReduction: 0.1,
      cooldownDays: 14
    }
  ],
  CustomerService: [
    {
      id: 'FB-CS',
      tier: 'baseline',
      kind: 'INVESTIGATE',
      template: 'Rà soát nhật ký hội thoại CSKH trong {windowDays}, {evidenceCount} phản hồi liên quan.',
      requires: [],
      worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
      effortDays: 2,
      reversible: true,
      expectedReduction: 0.1,
      cooldownDays: 14
    }
  ],
  Payment: [
    {
      id: 'FB-PAYMENT',
      tier: 'baseline',
      kind: 'INVESTIGATE',
      template: 'Đối soát log giao dịch thanh toán trong {windowDays}, {evidenceCount} phản hồi liên quan.',
      requires: [],
      worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
      effortDays: 1,
      reversible: true,
      expectedReduction: 0.1,
      cooldownDays: 14
    }
  ],
  TechnicalApp: [
    {
      id: 'FB-TECH',
      tier: 'baseline',
      kind: 'INVESTIGATE',
      template: 'Kiểm tra nhật ký lỗi ứng dụng trong {windowDays}, {evidenceCount} phản hồi liên quan.',
      requires: [],
      worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
      effortDays: 1,
      reversible: true,
      expectedReduction: 0.1,
      cooldownDays: 14
    }
  ],
  ReturnRefund: [
    {
      id: 'FB-REFUND',
      tier: 'baseline',
      kind: 'INVESTIGATE',
      template: 'Rà soát hàng đợi yêu cầu đổi trả và hoàn tiền, {evidenceCount} phản hồi trong {windowDays}.',
      requires: [],
      worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
      effortDays: 2,
      reversible: true,
      expectedReduction: 0.1,
      cooldownDays: 14
    }
  ],
  PricePromotion: [
    {
      id: 'FB-PROMO',
      tier: 'baseline',
      kind: 'INVESTIGATE',
      template: 'Rà soát chính sách giá và khuyến mãi đang áp dụng, {evidenceCount} phản hồi trong {windowDays}.',
      requires: [],
      worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
      effortDays: 1,
      reversible: true,
      expectedReduction: 0.1,
      cooldownDays: 14
    }
  ]
};

const GENERIC_FALLBACK = {
  id: 'FB-GENERIC',
  tier: 'baseline',
  kind: 'INVESTIGATE',
  template: 'Phân công người phụ trách rà soát {evidenceCount} phản hồi thuộc nhóm này trong {windowDays} qua.',
  requires: [],
  worksWhen: ['FOCUSED', 'PARTIAL', 'DIFFUSE'],
  effortDays: 1,
  reversible: true,
  expectedReduction: 0.05,
  cooldownDays: 14
};

const ACTION_COUNT = Object.values(LIBRARY).reduce((s, pb) => s + pb.actions.length, 0);

// ==================================================================
// PLAYBOOK HÀNH ĐỘNG THEO NGUYÊN NHÂN GỐC RỄ CẤP 3 (L3 — GÓI GIA DỤNG)
// Chỉ dùng dữ kiện thật từ dữ liệu (`{scope}`, `{rootCount}`, `{rootShare}`),
// không bịa số.
// ==================================================================

const ROOT_PLAYBOOKS = {
  NO_POWER: {
    id: 'L3-NO-POWER',
    kind: 'CONTACT_PARTNER',
    effortDays: 2,
    expectedReduction: 0.35,
    template: 'Tạm kiểm tra nguồn và dây cấp trên lô đang bán của {scope} ({rootCount} phản hồi không lên nguồn); đổi mới ngay cho khách gặp lỗi và gửi biên bản lỗi sang hãng.'
  },
  WEAK_HEAT: {
    id: 'L3-WEAK-HEAT',
    kind: 'INTERNAL_FIX',
    effortDays: 2,
    expectedReduction: 0.3,
    template: 'Kiểm tra lô và nhiệt độ thực tế của {scope} ({rootCount} phản hồi nóng yếu, nấu lâu); đồng thời gửi khách hướng dẫn chọn chế độ nhiệt phù hợp.'
  },
  CONTROL_FAULT: {
    id: 'L3-CONTROL-FAULT',
    kind: 'CONTACT_PARTNER',
    effortDays: 3,
    expectedReduction: 0.3,
    template: 'Gom {rootCount} phản hồi lỗi nút bấm, cảm ứng hoặc màn hình của {scope} gửi trung tâm kỹ thuật kiểm tra bo mạch điều khiển theo lô.'
  },
  MECH_PART: {
    id: 'L3-MECH-PART',
    kind: 'CONTACT_PARTNER',
    effortDays: 3,
    expectedReduction: 0.3,
    template: 'Rà soát chi tiết cơ khí (mâm xoay, khớp nối, phụ kiện chuyển động) trên lô {scope} ({rootCount} phản hồi hỏng cơ khí) và làm việc với hãng về phương án đổi linh kiện.'
  },
  NOISE: {
    id: 'L3-NOISE',
    kind: 'CONTACT_PARTNER',
    effortDays: 3,
    expectedReduction: 0.25,
    template: 'Gửi hãng {rootCount} phản hồi ồn, rung bất thường của {scope} để kiểm động cơ, quạt và linh kiện lỏng theo lô; đổi máy cho khách có tiếng kêu lạch cạch.'
  },
  SMELL: {
    id: 'L3-SMELL',
    kind: 'INTERNAL_FIX',
    effortDays: 2,
    expectedReduction: 0.3,
    template: 'Bổ sung hướng dẫn chạy khử mùi lần đầu cho {scope} ({rootCount} phản hồi mùi nhựa, mùi khét) vào hộp và tin nhắn sau giao; mùi khét kéo dài thì đổi máy và báo hãng.'
  },
  LEAK: {
    id: 'L3-LEAK',
    kind: 'CONTACT_PARTNER',
    effortDays: 2,
    expectedReduction: 0.3,
    template: 'Kiểm tra gioăng nắp, van xả hoặc đầu phun của {scope} ({rootCount} phản hồi rò nước, hơi, nhỏ giọt); gửi hướng dẫn lắp gioăng chuẩn và đổi sản phẩm lỗi cho khách.'
  },
  OTHER_DEFECT: {
    id: 'L3-OTHER-DEFECT',
    kind: 'INVESTIGATE',
    effortDays: 1,
    expectedReduction: 0.15,
    template: 'Nhắn {rootCount} khách chê lỗi {scope} mà chưa nói rõ lỗi gì để hỏi triệu chứng và ảnh; gom lại theo lô trước khi làm việc với hãng.'
  },
  FINISH_DEFECT: {
    id: 'L3-FINISH-DEFECT',
    kind: 'INTERNAL_FIX',
    effortDays: 2,
    expectedReduction: 0.28,
    template: 'Bổ sung bước kiểm ngoại quan bề mặt (xước, sơn, chống dính, gỉ) trước khi đóng gói {scope} ({rootCount} phản hồi hoàn thiện kém) và phản hồi nhà cung cấp.'
  },
  SIZE_CAPACITY: {
    id: 'L3-SIZE-CAPACITY',
    kind: 'INTERNAL_FIX',
    effortDays: 1,
    expectedReduction: 0.35,
    template: 'Cập nhật lại mô tả kích thước lòng dùng thực tế kèm ảnh so sánh trực quan trên trang bán của {scope} ({rootCount} phản hồi dung tích khác mô tả).'
  },
  USED_OPENED: {
    id: 'L3-USED-OPENED',
    kind: 'INTERNAL_FIX',
    effortDays: 1,
    expectedReduction: 0.4,
    template: 'Rà soát ngay khu vực kho hàng hoàn và quy trình niêm phong của {scope} ({rootCount} phản hồi nghi hàng đã mở) để tách riêng hàng trưng bày hoặc hàng trả.'
  },
  USABILITY: {
    id: 'L3-USABILITY',
    kind: 'INTERNAL_FIX',
    effortDays: 1,
    expectedReduction: 0.25,
    template: 'Bổ sung video ngắn và bảng gợi ý thao tác, tháo lắp, chỉnh chế độ cho {scope} ({rootCount} phản hồi khó dùng) ngay trên trang sản phẩm và tin nhắn sau mua.'
  },
  NO_MANUAL: {
    id: 'L3-NO-MANUAL',
    kind: 'INTERNAL_FIX',
    effortDays: 1,
    expectedReduction: 0.45,
    template: 'Chèn thẻ QR hướng dẫn sử dụng và lắp đặt tiếng Việt vào hộp {scope} ({rootCount} phản hồi thiếu sách hướng dẫn) và tự động gửi bản PDF sau khi giao.'
  },
  NO_WARRANTY_CARD: {
    id: 'L3-NO-WARRANTY-CARD',
    kind: 'INTERNAL_FIX',
    effortDays: 1,
    expectedReduction: 0.45,
    template: 'Chèn QR kích hoạt bảo hành điện tử và phiếu bảo hành vào quy trình kiểm hộp của {scope} ({rootCount} phản hồi thiếu phiếu bảo hành).'
  },
  MISSING_PART: {
    id: 'L3-MISSING-PART',
    kind: 'INTERNAL_FIX',
    effortDays: 1,
    expectedReduction: 0.4,
    template: 'Áp dụng bảng kiểm đủ phụ kiện theo từng mã trước khi dán niêm phong {scope} ({rootCount} phản hồi thiếu linh kiện, phụ kiện) và gửi bù ngay cho khách báo thiếu.'
  },
  WARRANTY_ACTIVATION: {
    id: 'L3-WARRANTY-ACTIVATION',
    kind: 'CUSTOMER_CONTACT',
    effortDays: 1,
    expectedReduction: 0.45,
    template: 'Gửi khách hướng dẫn kích hoạt bảo hành điện tử kèm hotline hãng cho {scope} ({rootCount} phản hồi lỗi kích hoạt); đồng thời báo hãng cập nhật dải serial lô hàng lên hệ thống.'
  },
  INSTALLATION: {
    id: 'L3-INSTALLATION',
    kind: 'CONTACT_PARTNER',
    effortDays: 2,
    expectedReduction: 0.35,
    template: 'Làm việc lại với đội lắp đặt và thống nhất phiếu thông số kỹ thuật chuẩn trước khi hẹn lắp {scope} ({rootCount} phản hồi về lắp đặt, kỹ thuật viên).'
  },
  GIFT_NOT_DELIVERED: {
    id: 'L3-GIFT-NOT-DELIVERED',
    kind: 'CUSTOMER_CONTACT',
    effortDays: 1,
    expectedReduction: 0.45,
    template: 'Rà soát luồng tách đơn quà tặng khuyến mãi trên sàn cho {scope} ({rootCount} phản hồi chưa nhận quà) và nhắn chủ động cho khách thời điểm giao quà.'
  },
  TRANSIT_DENT: {
    id: 'L3-TRANSIT-DENT',
    kind: 'INTERNAL_FIX',
    effortDays: 2,
    expectedReduction: 0.35,
    template: 'Đổi chuẩn đóng gói tăng lớp chống sốc góc hoặc rà đơn vị vận chuyển cho nhóm hàng cồng kềnh {scope} ({rootCount} phản hồi móp, vỡ khi vận chuyển).'
  }
};

/**
 * Thống kê L3 trong một tập bằng chứng và sinh hành động cụ thể từ ROOT_PLAYBOOKS.
 * Chỉ dựa trên dữ kiện thật trong `members`, không bịa số.
 */
function summarizeRoots(members) {
  const taxonomy = require('./taxonomy');
  const counts = new Map();
  let withRoot = 0;
  for (const f of members || []) {
    if (f.needsReview) continue;
    const roots = taxonomy.normalizeRootCauses(f.rootCauses).filter((key) => {
      const info = taxonomy.rootCauseInfo(key);
      return (!f.category || f.category === info.parentCategory) && (!f.subCategory || f.subCategory === info.parentCause);
    });
    if (roots.length) withRoot += 1;
    for (const k of roots) {
      if (!taxonomy.rootCauseInfo(k)) continue;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
  }
  const total = (members || []).length;
  const list = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => {
      const info = taxonomy.rootCauseInfo(key);
      return {
        key,
        label: info.label,
        parentCategory: info.parentCategory,
        parentCause: info.parentCause,
        count,
        share: total ? count / total : 0
      };
    });
  return { list, withRoot, total };
}

function rootActionsFor(members, { scopeLabel } = {}) {
  const { list } = summarizeRoots(members);
  const actions = [];
  for (const item of list.slice(0, 3)) {
    const pb = ROOT_PLAYBOOKS[item.key];
    if (!pb || (item.count < 2 && pb.kind !== 'INVESTIGATE')) continue;
    const scope = scopeLabel || 'nhóm sản phẩm liên quan';
    const text = pb.template
      .replace(/\{scope\}/g, scope)
      .replace(/\{rootCount\}/g, Number(item.count).toLocaleString('vi-VN'))
      .replace(/\{rootShare\}/g, `${Math.round(item.share * 100)}%`);
    actions.push({
      id: pb.id,
      rootKey: item.key,
      rootLabel: item.label,
      rootCount: item.count,
      rootShare: item.share,
      kind: pb.kind,
      effortDays: pb.effortDays,
      expectedReduction: pb.expectedReduction,
      text
    });
  }
  return actions;
}

/**
 * PLAYBOOK ĐƠN HÀNG (B4): chỉ điền các số có thật từ dữ liệu đơn và đánh giá cùng mã máy.
 */
const ORDER_PLAYBOOKS = {
  CANCEL_EDIT: {
    id: 'ORD-CANCEL-EDIT',
    key: 'CANCEL_EDIT',
    kind: 'INTERNAL_FIX',
    owner: 'Vận hành sàn TMĐT',
    effortDays: 1,
    expectedReduction: 0.25,
    template:
      'Sửa trang sản phẩm {model} trước ngày sale kế tiếp: tách rõ phân loại hàng, hiển thị sẵn mã giảm giá của shop trên trang và nhắc kiểm tra địa chỉ mặc định ({cancelledLines}/{totalLines} dòng bị hủy, {cancelRate}); kiểm lại tỉ lệ hủy sau ngày sale kế.'
  },
  CANCEL_UNPAID: {
    id: 'ORD-CANCEL-UNPAID',
    key: 'CANCEL_UNPAID',
    kind: 'CUSTOMER_CONTACT',
    owner: 'CSKH & Vận hành sàn',
    effortDays: 1,
    expectedReduction: 0.2,
    template:
      'Nhắn nhắc thanh toán trong 1 đến 2 giờ sau khi đặt ở khung giờ sale ({scope}: {unpaidCount}/{orderCount} đơn hủy chưa thanh toán, {unpaidRate}) và giữ hàng hợp lý cho đơn đang chờ thanh toán.'
  },
  CANCEL_LOST: {
    id: 'ORD-CANCEL-LOST',
    key: 'CANCEL_LOST',
    kind: 'INVESTIGATE',
    owner: 'Thương mại / Định giá',
    effortDays: 2,
    expectedReduction: 0.18,
    template:
      'So giá thực trả sau voucher của {model} với các kênh khác của chính shop và đối thủ cùng mã máy ({cancelledLines}/{totalLines} dòng hủy, {cancelRate}, nhóm đổi ý hoặc thấy giá rẻ hơn).'
  },
  CANCEL_SERVICE: {
    id: 'ORD-CANCEL-SERVICE',
    key: 'CANCEL_SERVICE',
    kind: 'INTERNAL_FIX',
    owner: 'Trưởng nhóm CSKH',
    effortDays: 1,
    expectedReduction: 0.3,
    template:
      'Phân người trực trả lời tin nhắn cho {model} trong khung giờ sale ({cancelledLines}/{totalLines} dòng hủy, {cancelRate}, nhóm người bán chậm phản hồi).'
  },
  RETURN_HIGH: {
    id: 'ORD-RETURN-HIGH',
    key: 'RETURN_HIGH',
    kind: 'INVESTIGATE',
    owner: 'Sản phẩm / QC',
    effortDays: 2,
    expectedReduction: 0.3,
    template:
      'Kiểm tra lô hàng xuất kho của {model} ({returnLines}/{activeLines} đơn hoàn trả, {returnRate}) và đối chiếu {complaintNote} để bóc tách nguyên nhân gốc rễ cấp 3.'
  }
};

module.exports = {
  LIBRARY,
  CATEGORY_FALLBACK,
  GENERIC_FALLBACK,
  INSTRUMENTATION_ACTIONS,
  ROOT_PLAYBOOKS,
  ORDER_PLAYBOOKS,
  summarizeRoots,
  rootActionsFor,
  SLOTS,
  ACTION_COUNT
};
