# Kế hoạch: mô hình phân tích nguyên nhân gốc rễ (ViSoBERT v5), trọng tâm BlueStone

Viết 2026-11-25. Người làm code: Gemini (luật trong [GEMINI.md](GEMINI.md)). Người kiểm diff và chạy lại test: Claude. Việc cần người thật (gán nhãn, chạy Kaggle, đưa mô hình lên Hugging Face, bật dịch vụ ngoài) ghi rõ ở từng giai đoạn; Gemini dừng ở đó và ghi vào báo cáo, không tự làm thay.

Đọc trước: [CLAUDE.md](CLAUDE.md) (kiến trúc, luật prod), [KIEN-TRUC-CHI-TIET.md](KIEN-TRUC-CHI-TIET.md), [nlp_service/README.md](nlp_service/README.md), [kaggle/README.md](kaggle/README.md), [GHI-CHEP-DO-LUONG.md](GHI-CHEP-DO-LUONG.md) (mục ViSoLIVE).

---

## 1. Vấn đề, đo thật trên prod ngày 25/11

Nhãn đã phủ gần hết, nhưng **quá thô để shop hành động**:

| Kho | Phản hồi | Ai gán nhãn | Khiếu nại có nhóm | "Lỗi kỹ thuật" | Khiếu nại thiếu nguyên nhân |
|---|---|---|---|---|---|
| Kho thật chung (Tiki) | 4.745 | LLM 96%, luật 3%, cascade 1% | 1.132 | 439 (39%) | 53 (4,7%) |
| BlueStone (`cr_t_6b063cbc5122d551a58f9737`) | 732 | Claude 467, LLM 262, cascade 3 | 236 | 79 (33%) | 28 (11,9%) |

- "Lỗi kỹ thuật" gộp các lỗi cần cách xử lý khác nhau. Ví dụ lò vi sóng MOB-7815 (207 đánh giá, 65 tiêu cực): "không nóng", "đĩa không quay", "nút ít nhạy", "kêu to sau khi giao". Gộp lại thì shop không biết sửa gì.
- Bộ nhãn hiện tại (7 nhóm, 27 nguyên nhân, [backend/services/taxonomy.js](backend/services/taxonomy.js)) viết cho TMĐT chung, thiếu hẳn lỗi riêng của đồ gia dụng: mùi nhựa, ồn, thiếu sách hướng dẫn, thiếu phiếu bảo hành, **không kích hoạt được bảo hành điện tử**, **quà tặng không giao**, sơn và chống dính bong, dung tích nhỏ hơn mô tả, lắp đặt. Các câu này đang rơi vào "nhóm có, nguyên nhân trống" hoặc bị ép vào nguyên nhân sai.
- **Chưa có bộ nhãn người nào trên dữ liệu thật** (audit_labels = 0 ở cả hai kho). Không đo được nhãn LLM đúng bao nhiêu; mọi con số độ chính xác hiện nay trên dữ liệu thật đều chưa kiểm chứng.
- Nhãn LLM phụ thuộc Gemini miễn phí (500 lượt/ngày/mô hình, dùng chung khóa với prod). Đêm 24/11 thu thập BlueStone đã làm hết hạn mức; Groq bị giới hạn 8.000 token/phút. Không có mô hình chạy tại chỗ trên máy chủ (prod không có dịch vụ ViSoBERT, chỉ có bản ONNX chạy trong trình duyệt ở trang Lab).

## 2. Mục tiêu và thước đo (tác động lớn nhất cho shop)

1. **Nguyên nhân gốc rễ cấp 3 (L3)**: mỗi khiếu nại chỉ ra "hỏng cái gì, kiểu gì" đủ cụ thể để giao việc (ví dụ: "Không kích hoạt được bảo hành điện tử ở nồi chiên AFB-5880, 4 khách").
2. **Đo được độ đúng** trên bộ nhãn người giữ riêng (gold) cho BlueStone và đồ gia dụng.
3. **Giảm phụ thuộc Gemini**: mô hình tại chỗ gán phần chắc chắn; LLM chỉ xử lý câu khó.

| Thước đo | Định nghĩa | Mức cần đạt để đưa vào dùng |
|---|---|---|
| L2 macro-F1 | 27 nguyên nhân hiện có, trên gold test | Không thấp hơn nhãn LLM hiện tại quá 0,02 |
| L3 macro-F1 | nguyên nhân gốc rễ mới, trên gold test BlueStone | ≥ 0,65 |
| Tỉ lệ hành động được | khiếu nại có L3 với độ tin ≥ ngưỡng / mọi khiếu nại | ≥ 80% (hiện nay coi như 0%) |
| Lượt gọi LLM | trên 1.000 đánh giá mới | Giảm ≥ 60% so với hiện nay (1 lượt mỗi lô 10 câu, cộng câu mỉa mai) |
| Không hỏng cái cũ | `npm test`, `npm run verify` (6/6, 0% báo nhầm), lint, build | Giữ nguyên |

KTC 95% bootstrap theo **sản phẩm** (các đánh giá cùng sản phẩm không độc lập) cho mọi hiệu số; quy tắc thắng giống luật đổi mô hình của nhóm: hiệu ≥ ngưỡng VÀ KTC không chứa 0.

## 3. Thiết kế

### 3.1 Bộ nhãn cấp 3 (L3), không phá cấp 1 và 2

Giữ nguyên `category` (L1) và `subCategory` (L2): cảnh báo, playbook, `verify`, báo cáo đều đọc hai cấp này. Thêm **`rootCauses`** (mảng, đa nhãn) trên mỗi phản hồi, mỗi khóa L3 thuộc đúng một L2 cha. L3 chia theo **gói ngành** để sau thêm ngành khác (quần áo, công nghệ) không đụng gói cũ. Gói đầu tiên: `gia_dung`.

Đề xuất gói `gia_dung` (Gemini viết vào taxonomy; nhóm duyệt lại tên và định nghĩa trước khi gán gold, có thể gộp hoặc tách):

| Khóa L3 | Nhãn hiển thị | L2 cha | Ví dụ thật (BlueStone, Tiki) |
|---|---|---|---|
| `NO_POWER` | Không lên nguồn, chết máy | ProductQuality.TechnicalDefect | "cắm thử không lên đèn" |
| `WEAK_HEAT` | Nóng yếu, nấu lâu, không chín | ProductQuality.TechnicalDefect | "nhiệt kém, nướng chỉ xém vàng" |
| `CONTROL_FAULT` | Nút bấm, cảm ứng, màn hình lỗi | ProductQuality.TechnicalDefect | "phím giảm không nhạy", "màn hình mất số" |
| `MECH_PART` | Bộ phận cơ khí hỏng | ProductQuality.TechnicalDefect | "đĩa không quay", "que đánh gãy mối hàn" |
| `NOISE_SMELL` | Ồn, rung, mùi nhựa, mùi khét | ProductQuality.TechnicalDefect | "mùi nhựa rất rõ sau 3 lần dùng" |
| `LEAK` | Rò nước, hơi, nhỏ giọt | ProductQuality.TechnicalDefect | "hơi nước nhỏ giọt khi phun" |
| `EARLY_FAIL` | Hỏng sau thời gian ngắn | ProductQuality.TechnicalDefect | "dùng 1-2 lần màn hình hư" |
| `FINISH_DEFECT` | Hoàn thiện kém: xước, bavia, sơn hoặc chống dính bong, gỉ | ProductQuality.NotAsDescribed | "đốm trắng như phun sơn", "gỉ sét" |
| `SIZE_CAPACITY` | Dung tích, kích thước khác mô tả | ProductQuality.NotAsDescribed | "5,5 lít mà ngăn nhỏ như 4 lít" |
| `USED_OPENED` | Hàng như đã qua sử dụng, đã mở | ProductQuality.NotAsDescribed | "nilon đã bị xé", "giao hàng đã qua sử dụng" |
| `USABILITY` | Khó dùng: khay khó mở, tay cầm, chế độ cài sẵn sai | ProductQuality.NotAsDescribed | "thời gian cài sẵn không chuẩn" |
| `NO_MANUAL` | Thiếu sách hướng dẫn, hướng dẫn lắp đặt | ProductQuality.MissingAccessory | "không có hướng dẫn đấu nguồn" |
| `NO_WARRANTY_CARD` | Thiếu phiếu bảo hành | ProductQuality.MissingAccessory | "không thấy phiếu bảo hành" |
| `MISSING_PART` | Thiếu linh kiện, phụ kiện | ProductQuality.MissingAccessory | "thiếu nắp cối nhỏ" |
| `WARRANTY_ACTIVATION` | Không kích hoạt được bảo hành điện tử | CustomerService.UnresolvedCase | "quét serial báo không tìm thấy" |
| `INSTALLATION` | Lắp đặt, kỹ thuật viên | CustomerService.WrongInformation | "nhân viên lắp ráp không am hiểu" |
| `GIFT_NOT_DELIVERED` | Quà tặng, khuyến mãi không giao | PricePromotion.MisleadingPromo | "treo tặng bình nước nhưng không có" |
| `TRANSIT_DENT` | Móp, vỡ do vận chuyển | Delivery.DamagedInTransit | "móp méo tùm lum" |

Các L2 còn lại (giao chậm, thanh toán, đổi trả...) chưa cần L3; để trống là hợp lệ. Câu không phải khiếu nại: `rootCauses: []`.

### 3.2 Loại hàng (`productType`)

L3 có nghĩa khác nhau theo loại hàng ("nóng yếu" của bàn ủi khác lò vi sóng), và shop muốn xem theo dòng hàng. Thêm hàm thuần `productTypeOf(productName)` (từ điển: nồi chiên, lò vi sóng, máy xay, bếp từ, nồi cơm, nồi áp suất, bàn ủi, máy sấy tóc, máy đánh trứng, máy làm sữa hạt...), dựa trên [backend/services/product_group.js](backend/services/product_group.js) nếu dùng lại được. Dùng làm tiền tố đầu vào mô hình và làm chiều phân tích.

### 3.3 Mô hình ViSoBERT v5

- Nền: `uitnlp/visobert` (đã xin phép tác giả), tiếp tục từ mã hiện có [nlp_service/visobert_model.py](nlp_service/visobert_model.py), [nlp_service/train.py](nlp_service/train.py).
- Đầu ra: giữ `sentiment`, `category`, `cause`, `spam`, `sarcasm`; thêm đầu **`root`** (sigmoid đa nhãn, các khóa L3 của gói ngành và `NONE`). Checkpoint cũ không có `root` vẫn nạp được (như `sarcasm` ở v4).
- Đầu vào: `[N sao] [loại hàng] văn bản đã che PII`, đi qua đúng `prepareInput` như lúc chạy thật (`npm run nlp:prepare`). Không thêm tiền tố khi thiếu dữ kiện.
- Giải mã phân cấp: chỉ giữ L3 có L2 cha nằm trong các nguyên nhân dự đoán (hoặc có xác suất L2 cha ≥ ngưỡng); L3 kéo theo L2 cha nếu L2 trống. Ngưỡng từng lớp chọn trên **dev** bằng [nlp_service/calibrate.py](nlp_service/calibrate.py).
- Mất mát: BCE cộng theo lớp (không lấy trung bình; ghi chú cũ: lấy trung bình làm mất mát biến mất), trọng số lớp, trọng số dòng: người 1,0; thầy LLM 0,5; Claude 0,5; nhãn luật không dùng.
- Huấn luyện trên Kaggle GPU T4 (notebook sinh bởi [kaggle/make_notebooks.py](kaggle/make_notebooks.py); sửa file sinh, không sửa `.ipynb`).
- Xuất ONNX INT8 bằng mã có sẵn trong `nlp_service/deploy/` (push_onnx.py), `meta.json` mang danh sách nhãn `root` và ngưỡng.
- **Ba chỗ giải mã phải khớp nhau** (CLAUDE.md đã ghi): `visobert_model.py::decode`, `service.py::/explain`, [src/lib/visobertBrowser.js](src/lib/visobertBrowser.js) `decodeOne`. Thêm test so khớp đầu ra ba chỗ trên cùng logit mẫu.

### 3.4 Dữ liệu

| Nguồn | Số câu | Dùng làm | Ghi chú |
|---|---|---|---|
| BlueStone Tiki (kho prod BlueStone) | 732 | gold (một phần) + train | 467 câu đang mang nhãn Claude: chỉ là nhãn thầy, không phải gold |
| Kho thật chung, nhóm gia dụng | khoảng 1.500 (lọc theo `productCategory` và `productTypeOf`) | gold (một phần) + train | nhãn LLM hiện có = nhãn thầy |
| File đánh giá Shopee, TikTok Shop, Lazada do BlueStone gửi | chưa có | train + gold đợt 2 | có mã đơn: tính được tiền đang mất |
| Bình luận live @bluestonevn | 37 (phiên 25/11), tăng dần nhờ Theo dõi kênh | chưa dùng cho mô hình này | khiếu nại trong live rất ít (0/37); để mô hình live riêng (mục 3.7) |

**Gold (người gán), 600 câu, phân tầng:**
- 300 BlueStone: mọi câu tiêu cực và trung tính có nhóm vấn đề (khoảng 240), cộng câu tích cực ngẫu nhiên cho đủ.
- 300 gia dụng khác: lấy mẫu phân tầng theo sao (1-2, 3, 4-5) và theo L2 của nhãn LLM.
- 150 câu do **hai người** gán độc lập để đo đồng thuận (Cohen kappa, mục tiêu ≥ 0,7 cho L2, ≥ 0,6 cho L3); bất đồng thì thống nhất rồi mới ghi nhãn cuối.
- Chia **theo sản phẩm**, không theo câu: hàm `goldSplit(productName)` băm SHA-1 tên sản phẩm. Sản phẩm rơi vào test thì mọi câu của nó vào test. Mục tiêu test ≥ 200 câu, có ít nhất 2 sản phẩm BlueStone nhiều đánh giá (MOB-7815 hoặc AFB-5880 phải nằm hẳn một phía). Ghi danh sách sản phẩm test vào `manifest.json`. Không đổi `insights.isBlindTest` cũ (đang được dùng ở chỗ khác).
- Người gán: bạn trong nhóm phụ trách gán nhãn (CLAUDE.md), cộng một thành viên khác cho 150 câu đôi.

**Nhãn thầy cho phần còn lại:** dùng quy trình Qwen3 có sẵn (`backend/scripts/teacher_io.js` + `kaggle/01_teacher_qwen3.ipynb`), thêm L3 vào prompt và `taxonomy.json`, chạy 2 lần với nhiệt độ khác nhau, chỉ giữ câu hai lần trùng L2. Câu bất đồng: không đưa vào train, hoặc đưa vào hàng đợi duyệt của người.

**Chống rò rỉ (bắt buộc, có test):**
- Câu trùng hoặc gần trùng (token Jaccard ≥ 0,8) với bất kỳ câu gold test nào bị loại khỏi train; mọi câu của sản phẩm test cũng bị loại khỏi train.
- Không viết thêm dữ liệu nhắm vào câu test đang sai. Không sinh dữ liệu tổng hợp từ mẫu viết tay (bài học v3: mỉa mai tổng hợp thất bại).
- Ghi rõ trong `manifest.json` và mọi báo cáo: câu nào nhãn người, câu nào nhãn LLM hay Claude.

### 3.5 Chạy trên máy chủ (gán nhãn đánh giá mới)

Prod (Render miễn phí, 512 MB, khoảng 0,1 CPU, lúc khởi động đã khoảng 463 MB) **không chạy được** ViSoBERT kèm backend: đã đo ViSoLIVE INT8 cần khoảng 290 MB RAM và 43 ms/câu trên một luồng CPU đầy đủ. Phương án:

1. **Dịch vụ suy luận riêng**: chạy `nlp_service/service.py` với ONNX INT8 trên Hugging Face Space (CPU miễn phí) hoặc máy khác. Backend trỏ `VISOBERT_URL` tới đó; [backend/services/visobert_client.js](backend/services/visobert_client.js) đã có đường gọi, thời gian chờ, và lùi về khi dịch vụ tắt. Thêm `/predict` theo lô (tối đa 32 câu), khóa truy cập qua header (biến `VISOBERT_KEY`), không ghi log văn bản.
2. **Thứ tự gán nhãn mới** trong `ai_analyzer.analyzeFeedbackBatch` / `label_cascade.labelReviews`: ViSoBERT v5 trước. Câu nào chắc (xác suất L2 ≥ ngưỡng, L3 ≥ ngưỡng hoặc không phải khiếu nại chắc chắn) thì nhận luôn, `labelledBy: 'visobert'`. Câu không chắc mới gửi LLM. Luật nghi mỉa mai giữ nguyên.
3. Space là dịch vụ ngoài: **người dùng quyết** có bật không, ai giữ khóa. Gemini chỉ viết mã và hướng dẫn, không tự tạo Space.

### 3.6 Đưa vào sản phẩm (phần tạo tác động)

- **Lưu và chuẩn hóa:** `taxonomy.js` thêm `ROOT_PACKS.gia_dung` (khóa, nhãn, L2 cha, mô tả) và `normalizeRootCauses()`; [backend/services/ingest.js](backend/services/ingest.js) `buildFeedbackDocs` ghi `rootCauses` và `productType`; `analysis_context.applyHumanLabels` áp nhãn L3 của người như L2.
- **Duyệt nhãn trên web** (tab Tin cậy dữ liệu → Duyệt nhãn): thêm chọn L3 (lọc theo L2 đã chọn), lưu vào `audit_labels` qua `POST /api/audit/label` (thêm trường `correctRootCauses`). Thêm hàng đợi `mode=gold` lấy đúng mẫu phân tầng mục 3.4. Đây là công cụ để người gán gold.
- **Phân tích nguyên nhân** (`/analytics`): L2 bấm vào thì mở L3, mỗi L3 có số khách, phân theo sản phẩm hoặc loại hàng, kèm 2-3 câu thật làm bằng chứng. API: thêm L3 vào `/api/root-causes` (giữ khóa cũ cho giao diện cũ).
- **Việc hôm nay và Hồ sơ xử lý** ([backend/services/case_file.js](backend/services/case_file.js), `playbook_library.js`): mỗi L3 gắn một hành động cụ thể. Ví dụ:
  - `WARRANTY_ACTIVATION` → gửi khách hướng dẫn kích hoạt và hotline hãng; báo hãng cập nhật serial lô hàng.
  - `GIFT_NOT_DELIVERED` → rà luồng tách đơn quà trên sàn; nhắn khách thời điểm giao quà.
  - `NO_MANUAL` / `NO_WARRANTY_CARD` → chèn QR hướng dẫn và phiếu bảo hành điện tử vào hộp.
  - `WEAK_HEAT` ở một mã máy → kiểm lô và nhiệt độ thực tế; gửi khách hướng dẫn chọn chế độ.
  - `TRANSIT_DENT` → đổi chuẩn đóng gói hoặc đơn vị vận chuyển cho hàng cồng kềnh.

  Chỉ dùng dữ kiện có trong dữ liệu, không bịa số (giống quy tắc hiện có của đề xuất).
- **Trợ lý:** `chat_engine.productFocus` liệt kê L3 cùng L2.
- **Cảnh báo:** giữ kiểm định trên L2 (không đổi `verify`); thêm L3 vào `dataProfile.facts` của đề xuất ("80% khiếu nại lỗi kỹ thuật lần này là nóng yếu").

### 3.7 Mô hình livestream (ViSoLIVE hay mô hình tuyến tính)

Đã đo 24/11 trên cùng tập test 1.345 câu: ViSoLIVE hơn hệ đang chạy 0,02 macro-F1 5 lớp (KTC chứa 0), hơn chắc chắn ở "cần trả lời" (+1,6 điểm), nhưng kém ở chủ đề câu hỏi và nặng hơn hàng trăm lần (GHI-CHEP-DO-LUONG.md). **Chưa đổi.** Kế hoạch cho live:
- Gom bình luận BlueStone bằng Theo dõi kênh (đã chạy trên prod từ 25/11).
- Đủ khoảng 1.000 bình luận BlueStone thì gán 400 câu (cùng 9 ý định và 11 khía cạnh của `livestream_labeling`), thêm vào train của [nlp_service/live/train_linear.py](nlp_service/live/train_linear.py), đo lại bằng script so sánh (Claude giữ trong scratchpad, có thể đưa vào repo thành `nlp_service/live/compare_systems.py`).
- Chỉ cân nhắc ViSoLIVE khi có dịch vụ suy luận riêng (mục 3.5) và nó thắng theo luật đổi mô hình.

## 4. Giai đoạn và tiêu chí xong

Hạn chung kết 10/12. Đóng băng mã ngày 08/12. Mỗi giai đoạn Gemini làm xong thì ghi vào báo cáo (mục 6) và dừng chờ Claude kiểm.

| Giai đoạn | Ai | Việc | Xong khi |
|---|---|---|---|
| G0. Bộ nhãn L3 và lưu trữ | Gemini | 3.1, 3.2, phần lưu và chuẩn hóa của 3.6; test thuần cho `normalizeRootCauses`, `productTypeOf`, `goldSplit` | `npm test` đạt, test mới có ca BlueStone thật; tài liệu nhãn L3 (định nghĩa và 2 ví dụ mỗi khóa) ở `nlp_service/data/root_guide_gia_dung.md` |
| G1. Công cụ gán gold | Gemini | Hàng đợi `mode=gold`, chọn L3 trong Duyệt nhãn, xuất gold | Gán thử 5 câu trên kho `_test` thấy đủ trường trong `audit_labels`; lint và build đạt |
| G2. Gán gold 600 câu | **Người** | Theo `root_guide_gia_dung.md`; 150 câu hai người | Có kappa; báo số câu theo nhóm |
| G3. Nhãn thầy L3 | Gemini sửa prompt và `teacher_io.js`, `make_notebooks.py`; **người** chạy Kaggle | Mục 3.4 | `teacher_labels` có L3; báo tỉ lệ hai lần trùng nhau |
| G4. Huấn luyện v5 | Gemini sửa `train.py`, `visobert_model.py`, `export_training_data.js`, notebook; **người** chạy Kaggle | Mục 3.3 | Checkpoint và ONNX INT8; bảng điểm trên gold test (mục 5) |
| G5. Dịch vụ suy luận và thứ tự gán nhãn | Gemini viết mã; **người** bật Space nếu đồng ý | Mục 3.5 | Đo trên 200 câu mới: lượt gọi LLM giảm, nhãn không tệ hơn theo gold |
| G6. Giao diện và playbook | Gemini | Phần còn lại của 3.6 | Ảnh 1440 và 390, sáng và tối, theo DESIGN.md; kho BlueStone hiện L3 có bằng chứng |

Có thể làm song song: G0 → G1 → (G2 người làm) song song với G3 phần mã và G4 phần mã. G5 và G6 làm sau khi có số G4.

## 5. Đánh giá

- So bốn hệ trên **cùng** gold test: luật, nhãn LLM hiện có (Gemini/Groq qua cascade), ViSoBERT v4 hiện có (L2 thôi), ViSoBERT v5.
- Báo: L2 macro-F1, L3 macro-F1, F1 từng L3, ma trận nhầm L3, tỉ lệ hành động được, độ trễ và RAM của dịch vụ, lượt gọi LLM trên 1.000 câu.
- KTC 95% bootstrap lấy mẫu lại **theo sản phẩm**.
- Quyết định:
  - v5 đạt các mức ở mục 2 → v5 đứng đầu thứ tự gán nhãn.
  - Chỉ đạt L3 mà L2 kém → v5 chỉ thêm L3, L2 vẫn theo LLM.
  - Không đạt → giữ LLM, đưa L3 vào prompt LLM (vẫn có giá trị cho shop), báo đúng số.
- Báo số trung thực, ghi rõ nhãn người và nhãn máy; không làm tròn có lợi; không báo số trên tập đã dùng để chọn ngưỡng như số độc lập.

## 6. Luật cho Gemini (ngoài GEMINI.md)

- Không commit, không push, không sửa `.env`, không in khóa (Gemini, Groq, Hugging Face, MongoDB, PII_SALT).
- Chỉ chạy backend trên kho `_test` (`MONGODB_DB=customer_radar_ui_test`, `MONGODB_REAL_DB=customer_radar_ui_test_real`, `AUTO_COLLECT=0`). Kho BlueStone thử có sẵn: `cr_test_t_6b05bebc2bdb916b47e9da25` (tài khoản `bluestone.thu@customerradar.local`). Không ghi vào database prod, không gọi API prod để thử.
- Không chạy thu thập hay gán nhãn hàng loạt bằng Gemini: hạn mức dùng chung với prod. Thử tối đa 20 câu mỗi lần.
- Giữ chữ giao diện theo DESIGN.md và luật chữ trong CLAUDE.md (không dấu "·", không mũi tên dán chữ, số kiểu Việt, không chữ in hoa giãn).
- Không đổi khóa L1 và L2 đang có; mọi trường mới là tùy chọn, dữ liệu cũ thiếu trường vẫn chạy.
- Ba chỗ giải mã (mục 3.3) đổi cùng lúc, có test so khớp.
- Khi có thay đổi mã, chạy `cd backend && npm test`, `npm run verify`, `npx oxlint`, `npx vite build`. Ghi kết quả kiểm mới vào [CODEX.md](CODEX.md), số đo mô hình vào [GHI-CHEP-DO-LUONG.md](GHI-CHEP-DO-LUONG.md). Báo cáo triển khai ban đầu nằm tại [BAO-CAO-MO-HINH.md](docs/archive/BAO-CAO-MO-HINH.md).

## 7. Việc người dùng và nhóm cần làm

1. Duyệt bộ nhãn L3 ở mục 3.1 (thêm, bớt, đổi tên) trước G1.
2. Gán gold 600 câu (G2): bạn phụ trách gán nhãn và một người nữa cho 150 câu đôi.
3. Chạy hai notebook Kaggle (G3, G4), tải kết quả về.
4. Quyết có bật dịch vụ suy luận riêng (G5) không; nếu có, tạo Space và giữ khóa.
5. Xin BlueStone file đánh giá và đơn hàng từ Shopee, TikTok Shop, Lazada (có mã đơn): đây là nguồn dữ liệu lớn nhất và cho phép tính tiền đang mất.

## 8. Trạng thái và việc còn lại (cập nhật 25/11 tối)

Đã xong: Gemini làm phần mã G0, G1, G3, G4, G5, G6; Claude kiểm, sửa 3 chỗ (truyền tên sản phẩm vào gán nhãn ở 4 chỗ gọi, `start-demo.ps1` tự đặt `VISOBERT_URL`, khôi phục chú thích tiền xử lý), commit `76fffa0`. Push chờ phiên live BlueStone 18:19 kết thúc (script tự push khi mọi kho hết phiên live).

Bộ nhãn L3 bản 2 (25/11 tối, người dùng giao Claude chia trường để phân tích được gốc rễ và gán ổn định):
- Trường 1 kiểu lỗi `rootCauses`: 19 mã, mỗi mã có `notThis` (ranh giới với mã dễ nhầm), `owner`, `component`, ví dụ thật BlueStone. Bỏ `EARLY_FAIL` (đó là LÚC NÀO hỏng, chồng lên mọi mã), tách `NOISE_SMELL` thành `NOISE` và `SMELL`, thêm `OTHER_DEFECT` cho câu chê lỗi máy không nói triệu chứng.
- Trường 2 lúc phát hiện `failureTiming`: ON_ARRIVAL, EARLY, LATER, UNKNOWN; chỉ có khi có ít nhất 1 mã L3. Đã nối: prompt LLM và coerce, ingest, context (nhãn người `correctTiming`), `/audit/label`, chip trên tab Duyệt nhãn, xuất gold, notebook thầy (`failure_timing`, hai lượt khác nhau thì UNKNOWN), `teacher_io` import.
- Trường 3 khâu chịu trách nhiệm `owner` (manufacturer, logistics, seller, after_sales): suy từ mã, không gán tay; xuất gold có `owners`.
- CHƯA làm: đầu `timing` trong ViSoBERT v5 (để Gemini sau khi có nhãn thầy); hiện owner và timing trên trang Phân tích.
- Hướng dẫn người gán sinh từ taxonomy: `node backend/scripts/make_root_guide.js` ghi `nlp_service/data/root_guide_gia_dung.md`.

Người dùng chọn chạy Kaggle trước. Dữ liệu nhãn thầy XUẤT LẠI với bộ nhãn bản 2: `nlp_service/data/real/teacher_input.jsonl` (5.477 câu: 4.745 Tiki + 732 BlueStone, đã che PII, kiểm 0 số điện thoại) và `taxonomy.json` (19 mã, 4 mốc thời gian). File xuất trước đó dùng bộ cũ, không dùng.

Việc còn lại, làm dần:
1. [Người] Kaggle nhãn thầy: tải 2 file trên lên dataset, chạy `kaggle/01_teacher_qwen3.ipynb` (GPU T4 x2, Internet On), tải `teacher_output.jsonl` về `kaggle/`. Sau đó Claude chạy `teacher_io.js import`.
2. [Người] Duyệt 19 nhãn L3 và 4 mốc lúc phát hiện trong `nlp_service/data/root_guide_gia_dung.md` (thư mục này bị git bỏ qua: gửi tay cho người gán, hoặc bảo Claude đưa vào repo).
3. [Người] Gán bộ chuẩn 600 câu: 300 BlueStone (tài khoản BlueStone, kho Dữ liệu thật), 300 gia dụng khác (tài khoản demo hoặc quản trị, kho Dữ liệu thật), tab Duyệt nhãn → Bộ chuẩn gia dụng.
4. [Thiếu tính năng] Web chỉ lưu MỘT nhãn người mỗi câu (`audit_labels` khóa duy nhất theo `feedbackId`): người thứ hai ghi đè người thứ nhất. 150 câu hai người gán làm qua bảng tính do Claude xuất; Claude tính Cohen kappa cho L2, từng mã L3 và lúc phát hiện. Nếu cần làm trên web: thêm collection `audit_labels_second` cho hàng đợi gold.
5. [Claude] Xuất bộ chuẩn (`export_gold.js`), dựng bộ huấn luyện v5 (`export_training_data.js`), đọc `test_report_v5.json` và quyết đạt hay không theo mục 2 và 5.
6. [Người] Kaggle huấn luyện v5 (`kaggle/02_train_visobert_v5.ipynb`) SAU khi có bộ chuẩn (không có gold thì không có dev/test người để chọn ngưỡng và báo số).
7. [Người quyết] Đưa ONNX lên Hugging Face (token của người dùng), bật dịch vụ suy luận riêng.
8. [Người] Xin BlueStone file đơn hàng và đánh giá Shopee, TikTok Shop, Lazada (có mã đơn), lịch live, giá live, chính sách bảo hành; kiểm UptimeRobot còn ping Render.

### Cập nhật 29/11: nhãn người kho BlueStone đã gán xong (số đo chỉ đọc)

- Kho BlueStone: 667 nhãn người (648 hàng gold, 16 cần duyệt, 3 mỉa mai), một người gán. 68 câu còn lại không có chữ. Gồm 664 đánh giá và 3 bình luận live (loại 3 câu này khỏi bộ chuẩn). Có vấn đề 241 câu, có mã L3 195 câu, 244 lượt mã; 10 mã có từ 10 câu (201 lượt).
- Kho thật chung: 0 nhãn. 300 câu gia dụng khác CHƯA gán (còn 25 câu Cần duyệt, 372 câu Nghi mỉa mai).
- Đã xuất `nlp_service/data/real/gold_human.jsonl` (667 dòng, git bỏ qua). Chia theo `goldSplit` hiện tại: train 617, dev 42, test 8. KHÔNG đạt mục tiêu test từ 200 câu ở mục 3.4, vì MOB-7815 và AFB-5880 cùng rơi vào train. Chưa huấn luyện hay chấm mô hình nào trên bộ này.
- Đề xuất, CHỜ người dùng duyệt: kiểm tra chéo theo mã máy (`modelCodeOf`, không theo tên, vì SIB-3819 có 2 tên). Mỗi máy được chấm bởi mô hình không học máy đó. L3 chỉ báo macro-F1 trên 10 mã có từ 10 câu, các mã còn lại chỉ báo số câu. Chốt luật này trước khi chấm.
- 6 câu gold (đều có L3) chứa nguyên ví dụ L3 trong `taxonomy.json`: loại khỏi phần chấm của nhãn thầy và LLM.
- Nhãn người gán sau khi thấy nhãn máy ở cảm xúc và nhóm (giữ như máy 94,0% và 92,8%), không được báo là độ chính xác độc lập. L3 thì máy để trống cả 667 câu.
- Cần xem lại: lúc phát hiện lỗi. Trước 29/11 có 50 câu EARLY, phần lớn không nêu thời điểm (theo định nghĩa là UNKNOWN); ngày 29/11 UNKNOWN là 27/35 câu có L3, trước đó 22/160. Trường này chưa vào v5. Vài mã L3 lệch định nghĩa. Claude không tự sửa nhãn người.
- Chưa có: nhãn thầy (chưa chạy Kaggle), người gán thứ hai (chưa tính được kappa).

### Cập nhật 29/11 (chiều): nhãn thầy Kaggle

- Version 4 chạy 12 giờ bị ngắt, được 5.192/5.477 câu (thiếu 285 câu BlueStone cuối tệp), không dòng nào hỏng. Nhưng lượt này dùng notebook CŨ (trước `5f21f2b`: không có ranh giới notThis, luật OTHER_DEFECT, lúc phát hiện lỗi) với taxonomy 19 mã. Lưu ở `nlp_service/data/real/teacher_output_prompt_cu.jsonl` (git bỏ qua), CHƯA import.
- Đo bản prompt cũ với nhãn người trên 410 câu BlueStone (9 máy, đã bỏ bình luận live và câu chứa nguyên ví dụ taxonomy): cảm xúc 346/410; tìm câu có vấn đề đúng 138, báo thừa 14, bỏ sót 7; cấp 1 khớp 132/145, cấp 2 khớp 94/142 (nhãn người nằm trong các nhãn thầy); L3 micro-F1 0,605 (KTC 95% bootstrap theo máy 0,539 đến 0,633), macro-F1 trên 10 mã 0,659, OTHER_DEFECT 0/16. Đây là số của prompt cũ và một phần bộ chuẩn, không phải kết quả v5 và không dùng để kết luận đạt mốc 0,65.
- Lỗi thấy trong kết quả cũ: 695 câu KHÔNG phải gia dụng bị gán L3; 187/1.559 lượt vấn đề trống cấp 2 (167 lượt có L3 cùng nhóm, nghi mô hình ghi mã L3 vào ô cấp 2).
- Notebook mới: chỉ 1.995 câu gia dụng (BlueStone 732 câu trước), tự dừng 11 giờ, chạy tiếp được (nhận cả .txt), đóng dấu `run` (mã đúng hiện tại `276d0ae4837e`), lưu `raw`, đổi mã L3 ghi nhầm về cấp 2 cha, dừng sớm nếu dataset cũ. Prompt và cách sinh giữ nguyên như bản 25/11, KHÔNG sửa theo kết quả đo trên bộ chuẩn. Thử bằng mô hình giả: đạt; chưa chạy trên Kaggle.
- Khi có kết quả mới: câu gia dụng lấy từ lượt mới. Câu ngoài gia dụng có thể dùng lượt cũ cho cảm xúc, cấp 1, cấp 2, nhưng phải BỎ L3 (để thiếu trường, không ghi []). `export_training_data.js` hiện chưa chặn L3 ngoài gia dụng: sửa và thêm test trước khi xuất bộ huấn luyện.
