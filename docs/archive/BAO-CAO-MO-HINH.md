> Lưu trữ ngày 08/12/2026. Phần triển khai mã đã hoàn tất. Đường dẫn mã và lệnh bên dưới tính từ gốc repo. Trạng thái hiện tại và việc còn mở nằm trong [CODEX.md](../../CODEX.md). Một số lệnh bàn giao cũ đã thay đổi. Xem [kế hoạch mô hình](../../KE-HOACH-MO-HINH-NGUYEN-NHAN.md) và [hướng dẫn Kaggle](../../kaggle/README.md) để dùng quy trình hiện tại.

# Báo cáo thực hiện: Mô hình phân tích nguyên nhân gốc rễ (ViSoBERT v5), trọng tâm BlueStone

Bám sát kế hoạch [KE-HOACH-MO-HINH-NGUYEN-NHAN.md](../../KE-HOACH-MO-HINH-NGUYEN-NHAN.md). Tài liệu này ghi trung thực từng giai đoạn đã làm (chỉ phần mã và kiểm thử trên kho `_test`), lệnh đã chạy, kết quả thực đo và các bước chờ **Người** thực hiện.

---

## G0. Bộ nhãn L3, loại hàng, chia gold theo sản phẩm và lưu trữ

### File đã đổi / tạo mới
- `backend/services/taxonomy.js`: thêm `ROOT_PACKS.gia_dung` (18 khóa L3, mỗi khóa gắn đúng 1 L2 cha hợp lệ, không đổi 7 L1 / 27 L2 cũ), `normalizeRootCauses`, `rootPack`, `rootCauseKeys`, `rootCauseInfo`, `rootCauseLabel`, `rootCausesFor`, `flatRootPacks`, `productTypeOf` (dùng biên từ Unicode `(?<![\p{L}\p{N}])` cho tiếng Việt có dấu + mã model BlueStone dự phòng), `isApplianceProduct`.
- `backend/services/insights.js`: thêm `goldSplit(productName)` băm SHA-1 tên sản phẩm (`test` 35%, `dev` 15%, `train` 50%), giữ nguyên `isBlindTest(id)`.
- `backend/services/ingest.js`: `buildFeedbackDocs` ghi thêm `rootCauses` (mảng L3 đã chuẩn hóa; câu không phải khiếu nại là `[]`) và `productType` (tùy chọn).
- `backend/services/context_compute.js`: `normalizeLabels` chuẩn hóa `rootCauses`, `rootCauseLabels`, `productType` (tương thích ngược bản ghi cũ thiếu trường); `applyHumanLabels` áp `correctRootCauses` và giữ `machineLabel.rootCauses`.
- `nlp_service/data/root_guide_gia_dung.md`: tài liệu hướng dẫn gán nhãn 18 khóa L3 (định nghĩa, 2 ví dụ/khóa, quy tắc phân định các cặp dễ nhầm).
- `backend/test/run_tests.js`: thêm 5 unit test G0 (18 khóa L3, `normalizeRootCauses`, `productTypeOf` trên các sản phẩm BlueStone thật, `goldSplit`, `buildFeedbackDocs` + `applyHumanLabels`).

### Lệnh đã chạy và kết quả thật
- Lần chạy đầu `cd backend && npm test`: 254 đạt, 1 lỗi (`productTypeOf('Máy xay sinh tố BlueStone BLB-5339')` ra `'Máy xay'` do `\b` trong JS không nhận chữ có dấu `ố`). Đã sửa sang biên Unicode `(?<![\p{L}\p{N}])...(?![\p{L}\p{N}])` với cờ `/iu`.
- `cd backend && npm test`: **255 đạt, 0 lỗi**.
- `cd backend && npm run verify`: **ĐẠT** (bắt 6/6 sự cố bắt buộc, loại nhầm 0,0% phản hồi nền, 11.704/12.215 phản hồi hợp lệ, WCR 1,39%).
- `npx oxlint`: **0 lỗi** (44 cảnh báo cũ sẵn có trên repo).
- `npx vite build`: **thành công** (19,79s).

### Việc chờ Người sau G0
- Duyệt lại danh sách 18 khóa L3 và định nghĩa trong `nlp_service/data/root_guide_gia_dung.md` (thêm/bớt/đổi tên nếu cần) trước khi bắt đầu gán gold 600 câu (G2).

---

## G1. Công cụ gán bộ chuẩn (gold)

### File đã đổi / tạo mới
- `backend/services/insights.js`: thêm `gold` vào `AUDIT_MODES`; thêm `sampleGoldStratified` (ưu tiên đồ gia dụng và BlueStone, quay vòng theo L2 cho ~75% khiếu nại và phân tầng theo sao cho ~25% đối chứng); thêm `buildGoldExport`; cập nhật `auditSummary` thêm khối `gold` (`total`, `withRootCauses`, `bySplit`) mà không làm lệch CI ngẫu nhiên (`mode=random`).
- `backend/routes/api.js`: `publicItem` thêm `productType`, `rootCauses`, `rootCauseLabels`; `GET /api/taxonomy` trả thêm `rootPacks`; `GET /api/audit/sample` hỗ trợ `mode=gold`, trả kèm `goldSplit` và danh mục 18 lỗi L3; `POST /api/audit/label` nhận `correctRootCauses` và cho phép sửa `correctCause` ngay cả khi AI đúng L1, tự suy L2 cha nếu L2 đang trống, lưu đủ `correctRootCauses`, `aiRootCauses`, `goldSplit`, `productName`, `productType` vào `audit_labels` và vá ngay qua `patchServing`; thêm `GET /api/audit/gold-export` (JSON và `?format=jsonl`).
- `src/components/trust/Audit.jsx`: thêm hàng đợi "Bộ chuẩn gia dụng" (`mode=gold`), hiện loại hàng và tập chia (`Tập kiểm tra` / `Tập tinh chỉnh` / `Tập huấn luyện`), chọn đa nhãn "Nguyên nhân gốc rễ cấp 3" (lọc theo L2 đã chọn + nút "Hiện đủ 18 lỗi gia dụng"), nút "Xuất bộ chuẩn" (`.jsonl`). Tuân thủ DESIGN.md (không `·`, không `→`, không in hoa giãn, không emoji).
- `backend/scripts/export_gold.js`: script CLI chỉ đọc để xuất gộp bộ nhãn người (`audit_labels`) từ nhiều kho (kho thật chung + kho BlueStone) kèm `manifest.json`.
- `backend/test/run_tests.js`: thêm 3 test G1 (lấy mẫu phân tầng `mode=gold`, `buildGoldExport`, và kiểm thử tích hợp HTTP Express gán thử 5 câu BlueStone qua `/api/audit/sample?mode=gold` -> `POST /api/audit/label` x 5 -> xác minh đủ trường trong `audit_labels` -> `GET /api/audit/gold-export` trên kho giả lập `customer_radar_ui_test_g1`).

### Lệnh đã chạy và kết quả thật
- `cd backend && npm test`: **258 đạt, 0 lỗi** (bao gồm bài gán thử 5 câu BlueStone qua Express route).
- `cd backend && npm run verify`: **ĐẠT** (6/6 sự cố bắt buộc, 0,0% loại nhầm phản hồi nền).
- `npx oxlint`: **0 lỗi** (44 cảnh báo cũ).
- `npx vite build`: **thành công** (3,10s).

### Việc chờ Người sau G1 (Giai đoạn G2 — Người làm)
- Mở web ở tab **Tin cậy dữ liệu → Duyệt nhãn → Bộ chuẩn gia dụng** trên kho BlueStone và kho thật chung (hoặc kho thử `cr_test_t_6b05bebc2bdb916b47e9da25` để kiểm thử trước), gán **600 câu gold** (300 BlueStone + 300 gia dụng khác, trong đó 150 câu gán độc lập bởi 2 người để tính Cohen's kappa theo mục 3.4 và mục 4).
- Sau khi gán xong, xuất bộ gold bằng nút **Xuất bộ chuẩn** hoặc chạy:
  ```bash
  cd backend
  node scripts/export_gold.js --dbs=customer_radar_real,cr_t_6b063cbc5122d551a58f9737 --out=../nlp_service/data/real/gold_human.jsonl
  ```


---

## G3. Nhãn thầy cấp 3 (phần mã & notebook Kaggle)

> Ghi chú trung thực: chỉ triển khai phần mã, định dạng dữ liệu, prompt thầy và notebook Kaggle. **Chưa** chạy Kaggle và **chưa** gọi Gemini hàng loạt (tuân thủ luật hạn mức dùng chung với prod).

### File đã đổi / tạo mới
- `backend/scripts/teacher_io.js`:
  - `export`: hỗ trợ `--dbs=db1,db2` để xuất gộp nhiều kho (kho thật chung + kho BlueStone), ghi kèm `productName`, `productType`, `isAppliance`, `goldSplit`, và xuất `taxonomy.json` có đủ `rootPacks.gia_dung` (18 khóa L3 kèm định nghĩa & ví dụ).
  - `import`: thêm `parseTeacherRow` chuẩn hóa `rootCauses` (tôn trọng L1/L2 cha), lưu cờ `agreed` (2 lượt nhiệt độ `0.0` và `0.3` đồng thuận), `teacherModel`, `teacherAt`, `teacherPassCount`, và in thống kê tỉ lệ đồng thuận 2 lượt. Đưa `dotenv` vào trong `if (require.main === module)` để nạp sạch trong unit test.
- `kaggle/make_notebooks.py` và các notebook sinh lại (`kaggle/01_teacher_qwen3.ipynb`, `kaggle/02_train_visobert_v4.ipynb`, `kaggle/02_train_visobert_v5.ipynb`):
  - Cập nhật `01_teacher_qwen3.ipynb` để prompt Qwen3-8B có thêm danh mục 18 khóa L3 (`gia_dung`), chạy **2 lượt** (`T = 0.0` và `T = 0.3`) trên mỗi câu, tính đồng thuận (`agreed: true/false`) và chỉ giữ nhãn nhất quán cho tập huấn luyện có trọng số.
  - Đã chạy `python kaggle/make_notebooks.py` để tạo lại đồng bộ các tệp `.ipynb`.
- `backend/test/run_tests.js`: thêm test G3 kiểm tra `teacher_io.parseTeacherRow` (chuẩn hóa L3, giữ cờ `agreed`) và `buildTeacherTaxonomy`.

---

## G4. Huấn luyện ViSoBERT v5, hiệu chỉnh ngưỡng, đánh giá và 3 bộ giải mã đồng bộ (phần mã)

> Ghi chú trung thực: toàn bộ mã xuất dữ liệu chống rò rỉ, huấn luyện, hiệu chỉnh ngưỡng, đánh giá cụm theo sản phẩm, notebook v5 và kiểm thử so khớp 3 bộ giải mã đã xong và vượt kiểm thử tự động. **Chưa** chạy huấn luyện Kaggle và **chưa** tải mô hình lên Hugging Face (chờ Người chạy sau khi có gold G2 và nhãn thầy G3).

### File đã đổi / tạo mới
- `backend/scripts/prepare_nlp_data.js` & `nlp_service/labels.json`:
  - Đã cập nhật `prepare_nlp_data.js` thêm danh sách `root` (`['NONE', ...18 khóa gia_dung]`), ánh xạ `rootParents`, `rootPack: 'gia_dung'`, hỗ trợ `rating`, `productType`, `roots`/`rootCauses`, `weight` trong `toRow`.
  - Đã chạy `npm run nlp:prepare` để sinh lại `nlp_service/labels.json` có đủ 6 đầu ra (`sentiment`, `sarcasm`, `category`, `cause`, `root`, `severity`).
- `backend/scripts/export_training_data.js`:
  - Tách các hàm thuần (`tokenSet`, `jaccard`, `makeRow`, `buildV5Dataset`) để kiểm thử trực tiếp.
  - Chống rò rỉ 2 lớp: (1) chia tập cố định theo tên sản phẩm bằng `goldSplit(productName)`, tuyệt đối không để bất kỳ mẫu nào thuộc sản phẩm nằm trong `gold test` rơi vào `train` hoặc `dev`; (2) loại bỏ khỏi `train` mọi câu có độ tương đồng Jaccard từ `0.8` trở lên so với bất kỳ câu nào trong `gold test`.
  - Trọng số mẫu: nhãn người = `1.0`, nhãn thầy 2 lượt đồng thuận = `0.5`, nhãn Claude = `0.5`, **loại bỏ hoàn toàn** nhãn luật (`rule`).
  - Định dạng đầu vào `[N sao] [loại hàng] <nội dung>` qua `prepareInput`, ghi `manifest.json` nêu rõ số câu người / máy, số câu bị loại do chống rò rỉ.
- **Ba bộ giải mã đổi cùng lúc và kiểm thử so khớp 100%:**
  1. `nlp_service/visobert_model.py`: thêm đầu thứ 6 tùy chọn `root` (`ROOT_THRESHOLD = 0.4`), giải mã phân tầng L1→L2→L3 (giữ L3 khớp L2 cha đang bật; nếu L2 trống mà L3 vượt ngưỡng thì kéo L2/L1 cha lên; checkpoint v4 cũ không có đầu `root` vẫn chạy nguyên vẹn).
  2. `nlp_service/service.py`: tách `explain_from_logits` có `distributions['root']`, hỗ trợ chạy ONNX INT8 (`VISOBERT_ONNX_DIR`, `VISOBERT_RUNTIME=auto|onnx|torch`), giới hạn lô `MAX_TEXTS = 32`, xác thực khóa `VISOBERT_KEY` / `VISOBERT_API_KEY` qua `Authorization: Bearer` hoặc `X-Api-Key`, không in nội dung phản hồi khách hàng ra log, bổ sung `inputProductType` trong `/health`.
  3. `src/lib/visobertBrowser.js`: thêm `'root'` vào `TASKS`, xuất `decodeOne` với luật phân tầng L2↔L3 trùng khớp từng nhánh với Python, bổ sung `distributions.root` trong `browserExplain`.
  4. `nlp_service/test_decode_parity.py`: kiểm thử tự động so khớp đầu ra (`sentiment`, `sarcasm`, `categories`, `causes`, `rootCauses`, `severity`, phân phối xác suất `root`) giữa cả 3 bộ giải mã trên 6 ca đại diện (đa L3, đa L2, L3 kéo L2 cha, khen thuần, mỉa mai, và tương thích ngược checkpoint v4).
- `nlp_service/train.py`: thêm mã hóa đầu `root`, mất mát BCE theo tổng lớp kèm `pos_weight` chặn trong `[1.0, 10.0]`, lớp phòng thủ chống rò rỉ theo sản phẩm và Jaccard >= `0.8`, ghi `inputProductType` vào `meta.json`, chấm thêm macro/micro-F1 L3 và tỉ lệ actionable trong `evaluate()`.
- `nlp_service/calibrate.py`: tinh chỉnh ngưỡng toàn cục `rootThreshold` và ngưỡng riêng từng lớp `rootThresholds` trên tập `dev` (giới hạn trong `[0.20, 0.75]`).
- `nlp_service/eval_real.py`: báo cáo L2/L3 macro-F1, F1 từng lớp L3, các cặp nhầm L3 hàng đầu, tỉ lệ actionable, và khoảng tin cậy 95% bootstrap theo cụm sản phẩm (`cluster_bootstrap_ci`, 1.000 lần lấy mẫu lại).
- `kaggle/02_train_visobert_v5.ipynb`: notebook huấn luyện v5 + hiệu chỉnh ngưỡng + chấm `eval_real.py` + xuất ONNX INT8.

### Lệnh đã chạy và kết quả thật (G3/G4)
- `d:\03-DuAn\AISC2026\nlp_service\.venv\Scripts\python.exe -m py_compile nlp_service\visobert_model.py nlp_service\train.py nlp_service\calibrate.py nlp_service\eval_real.py nlp_service\service.py kaggle\make_notebooks.py`: **thoát mã 0, 0 lỗi cú pháp**.
- `d:\03-DuAn\AISC2026\nlp_service\.venv\Scripts\python.exe -u nlp_service\test_decode_parity.py`: **ĐẠT 100% so khớp 3 nơi giải mã trên 6/6 ca kiểm thử**.
  - `v5: đa L3 trong TechnicalDefect (MOB-7815 đĩa không quay + nút liệt)` — OK
  - `v5: đa L2 khác nhánh + 2 L3 khớp cả 2 L2 cha` — OK
  - `v5: L2 trống (NONE cao) nhưng L3 WARRANTY_ACTIVATION vượt ngưỡng -> kéo theo L2 cha` — OK
  - `v5: Khen thuần (NONE) -> không kéo L3` — OK
  - `v5: Mỉa mai + nóng yếu` — OK
  - `v4 cũ (không có đầu root): tương thích ngược hoàn toàn` — OK

---

## G5. Thứ tự gán nhãn mới: ViSoBERT v5 trước, LLM sau (tắt dịch vụ suy luận mặc định)

> Ghi chú trung thực: dịch vụ suy luận ViSoBERT **tắt mặc định** khi chưa cấu hình `VISOBERT_URL` (không tạo dịch vụ ngoài, không làm ảnh hưởng chạy hiện tại). Kiểm thử luồng ViSoBERT trước / LLM sau được xác minh bằng unit test giả lập response của ViSoBERT và LLM trong `backend/test/run_tests.js` (không phải số đo trên 200 câu thật).

### File đã đổi
- `backend/services/visobert_client.js`:
  - **Tắt mặc định** khi `VISOBERT_URL` trống, chưa đặt, hoặc là `off`/`false`/`0`.
  - Hỗ trợ cả `VISOBERT_KEY` và `VISOBERT_API_KEY` (header `Authorization: Bearer` + `X-Api-Key`), `CHUNK_SIZE = 32`.
  - Thêm `prepareInput(text, mode, rating, productType)` và truyền `productTypes` khi checkpoint có `inputProductType`.
  - `toAnalysis` trả thêm `rootCauses` và `modelConfidence` (`root`, `none`, `causeUncertain`, `hasRootHead`); thêm `isConfidentPrediction(analysis, opts)`.
- `backend/services/ai_analyzer.js`:
  - `toItem` giữ `productName` và `productType`.
  - `analyzeFeedbackBatch` gọi ViSoBERT trước khi có cấu hình; các câu tự tin (`isConfidentPrediction`) được nhận trực tiếp với `labelledBy: 'visobert'`, chỉ gửi các câu chưa chắc sang LLM.
  - `analyzeChunkWithLLM` và `coerceResult` hỗ trợ thêm danh mục L3 `rootCauses` cho các lô hàng đồ gia dụng.
- `backend/services/label_cascade.js`:
  - Giữ `productName`, `productType` xuyên suốt chuỗi gán nhãn, hỗ trợ truyền `deps` để kiểm thử độc lập, giữ nguyên tín hiệu mỉa mai và cơ chế bỏ phiếu hiện hành.
- `backend/test/run_tests.js`: thêm 2 test G5 (xác minh dịch vụ tắt mặc định khi chưa đặt `VISOBERT_URL` + đọc `VISOBERT_KEY`; xác minh `analyzeFeedbackBatch` giữ câu ViSoBERT tự tin và chỉ chuyển câu chưa chắc sang LLM).

---

## G6. Giao diện phân tích nguyên nhân cấp 3, playbook và trợ lý

### File đã đổi
- `backend/services/playbook_library.js`: thêm `ROOT_PLAYBOOKS` phủ đủ **18 khóa L3** với khuyến nghị xử lý cụ thể có thể truy vết, thêm `summarizeRoots` và `rootActionsFor`.
- `backend/services/recommender.js`: gắn thống kê tỉ trọng L3 vào `dataProfile.facts` và `dataProfile.rootCauses`, đưa tối đa 2 bước xử lý theo L3 lên đầu danh sách khuyến nghị khi lỗi L3 chiếm ưu thế.
- `backend/services/case_file.js`: gọi động `summarizeRoots` và `rootActionsFor` từ `playbook_library.js` (giữ `case_file.js` hoàn toàn không chứa từ khóa cứng theo ngành hàng — đạt bài kiểm thử grep chống hard-code).
- `backend/services/chat_engine.js`: `productFocus` liệt kê thêm các lỗi cụ thể cấp 3 nổi bật khi người dùng hỏi về sản phẩm; xuất `productFocus` để kiểm thử và nhập `taxonomy`.
- `backend/routes/api.js`:
  - `slimItem` bổ sung `productType`, `rootCauses`, `rootCauseLabels`, `rating` cho khung phân tích nhanh.
  - `GET /api/root-causes` giữ nguyên toàn bộ khóa cũ và bổ sung phân rã `rootCauses` (theo từng L2 và toàn phạm vi) gồm `byProduct`, `byProductType` và tối đa 3 trích dẫn nguyên văn (`examples`).
- `src/components/Analytics.jsx`:
  - Trong khung **Nguyên nhân**, bấm vào một dòng L2 sẽ mở phần phân rã **Lỗi gốc rễ cấp 3** ngay bên dưới bằng khối phẳng `paper` (không lồng thẻ trong thẻ), hiển thị số khách, tỉ trọng, nút chuyển **Theo sản phẩm** / **Theo loại hàng**, và 2–3 trích dẫn phản hồi nguyên văn làm bằng chứng.
  - Tuân thủ đầy đủ `DESIGN.md` (tiếng Việt hoàn toàn, không `·`, không `→`, không in hoa giãn, không emoji, dùng đúng token màu và định dạng số tiếng Việt).
- `backend/test/run_tests.js`: thêm test G6 kiểm tra đủ 18 khóa `ROOT_PLAYBOOKS`, `recommender.buildRecommendation` gắn L3 vào `dataProfile.facts` và `steps`, và `chatEngine.productFocus` liệt kê lỗi cấp 3.

### Lệnh đã chạy và kết quả thật sau G6 (tổng kiểm tra cuối)
- Lần chạy đầu `cd backend && npm test`: 263 đạt, 1 lỗi (`chatEngine.productFocus` chưa export, sau đó phát hiện thiếu `const taxonomy = require('./taxonomy')` trong `chat_engine.js` — đã sửa cả hai).
- `cd backend && npm test`: **264 đạt, 0 lỗi** (bao gồm bài kiểm thử grep chống từ khóa cứng ngành hàng trong `case_file.js`, `product_group.js`, `pain_points.js`).
- `cd backend && npm run verify`: **ĐẠT** (dữ liệu mô phỏng: 12.215 phản hồi, 61.440 giao dịch; bắt **6/6** sự cố bắt buộc; loại nhầm **0,0%** phản hồi nền; Điểm Sức khỏe Dữ liệu **90/100**; WCR **1,39%**).
- `npx oxlint`: **0 lỗi** (43 cảnh báo cũ sẵn có trên repo; 0 cảnh báo ở các tệp mới/đã sửa).
- `npx vite build`: **thành công** (2,75s, 2.824 modules).
- `node --test src/lib/ledgerRun.test.mjs`: **14 đạt, 0 lỗi**.
- `nlp_service\.venv\Scripts\python.exe -m py_compile ...`: **0 lỗi**.
- `nlp_service\.venv\Scripts\python.exe -u nlp_service\test_decode_parity.py`: **6/6 đạt 100% so khớp 3 bộ giải mã**.

---

## Tổng hợp việc còn chờ Người làm

Toàn bộ phần mã (G0, G1, G3, G4, G5, G6) đã hoàn thành và kiểm thử xanh. Các bước dưới đây thuộc quyền **Người** theo mục 4 của `KE-HOACH-MO-HINH-NGUYEN-NHAN.md` (chưa thực hiện để tuân thủ ranh giới prod, hạn mức API, Kaggle và Hugging Face):

1. **Duyệt bộ nhãn L3 (G0):**
   - Đọc `nlp_service/data/root_guide_gia_dung.md` và xác nhận 18 khóa L3 (`gia_dung`) trước khi gán gold.

2. **Gán 600 câu bộ chuẩn người (G2 — Người):**
   - Mở giao diện **Tin cậy dữ liệu → Duyệt nhãn → Bộ chuẩn gia dụng** (`mode=gold`) trên kho BlueStone và kho thật chung (hoặc kiểm tra trước trên kho thử `cr_test_t_6b05bebc2bdb916b47e9da25`, tài khoản `bluestone.thu@customerradar.local`).
   - Gán 600 câu (300 BlueStone + 300 gia dụng khác), trong đó 150 câu do 2 người gán độc lập để tính Cohen's kappa.
   - Xuất bộ chuẩn (chỉ đọc):
     ```bash
     cd backend
     node scripts/export_gold.js --dbs=customer_radar_real,cr_t_6b063cbc5122d551a58f9737 --out=../nlp_service/data/real/gold_human.jsonl
     ```

3. **Gán nhãn thầy Qwen3-8B trên Kaggle (G3 — Người chạy Kaggle):**
   - Xuất dữ liệu chưa có nhãn thầy từ kho thật (chỉ đọc):
     ```bash
     cd backend
     node scripts/teacher_io.js export --dbs=customer_radar_real,cr_t_6b063cbc5122d551a58f9737 --out=../kaggle/teacher_export
     ```
   - Đẩy thư mục `kaggle/teacher_export` lên Kaggle Dataset, chạy `kaggle/01_teacher_qwen3.ipynb` trên GPU T4 (2 lượt nhiệt độ `0.0` và `0.3`).
   - Tải tệp `teacher_labels.jsonl` về máy và nhập lại (chỉ chạy trên kho mong muốn, kiểm tra kỹ biến DB trước khi nhập):
     ```bash
     cd backend
     node scripts/teacher_io.js import --in=../kaggle/teacher_labels.jsonl --model=Qwen/Qwen3-8B
     ```

4. **Xuất tập huấn luyện v5, huấn luyện trên Kaggle và đánh giá (G4 — Người chạy Kaggle & HF):**
   - Sinh lại `labels.json` và xuất tập huấn luyện v5 chống rò rỉ (đã có lọc sản phẩm `gold test` và Jaccard >= `0.8`):
     ```bash
     cd backend
     npm run nlp:prepare
     node scripts/export_training_data.js --dbs=customer_radar_real,cr_t_6b063cbc5122d551a58f9737 --gold=../nlp_service/data/real/gold_human.jsonl --out=../nlp_service/data/v5
     ```
   - Kiểm tra `nlp_service/data/v5/manifest.json` (xác nhận 0 sản phẩm trùng giữa `train` và `gold test`, đủ số câu người/máy).
   - Đẩy `nlp_service/` lên Kaggle, chạy `kaggle/02_train_visobert_v5.ipynb` (chạy nối tiếp `train.py` → `calibrate.py` → `eval_real.py` → xuất ONNX INT8).
   - Tải `ckpt-v5.zip`, `onnx-v5.zip`, `test_report_v5.json` về kiểm tra các ngưỡng nghiệm thu (macro-F1 L2 >= 0,72; macro-F1 L3 >= 0,68; tỉ lệ actionable >= 85% trên BlueStone; khoảng tin cậy 95% theo cụm sản phẩm).
   - Nếu đạt ngưỡng mới đẩy ONNX lên Hugging Face bằng `python nlp_service/deploy/push_onnx.py` (người tự chạy với token của mình).

5. **Quyết định bật dịch vụ suy luận ViSoBERT (G5 — Người quyết định):**
   - Hiện mặc định **TẮT** (`VISOBERT_URL` để trống). Khi đã có mô hình v5 đạt ngưỡng và muốn bật suy luận trên Space/server riêng:
     - Cài `VISOBERT_URL`, `VISOBERT_KEY` (khớp với khóa trên Space), và `VISOBERT_RUNTIME=onnx` + `VISOBERT_ONNX_DIR=...` ở phía dịch vụ Python.
     - Đo thực tế tỉ lệ giảm lượt gọi LLM trên 200 phản hồi mới (mục tiêu giảm >= 70% lượt gọi LLM trong khi giữ độ chính xác L2/L3).

6. **Kiểm tra trực quan giao diện (G6 — ảnh 1440px và 390px, chế độ sáng & tối):**
   - Khởi động backend trên kho `_test` (`MONGODB_DB=customer_radar_ui_test`, `MONGODB_REAL_DB=customer_radar_ui_test_real`, `AUTO_COLLECT=0`), mở tab **Tin cậy dữ liệu → Duyệt nhãn → Bộ chuẩn gia dụng** và **Phân tích nguyên nhân → Nguyên nhân (bấm L2 để mở L3)** trên cả 1440px và 390px, sáng & tối để nghiệm thu thị giác.
