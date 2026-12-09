> Lưu trữ ngày 08/12/2026. Phần triển khai mã đã hoàn tất. Đường dẫn mã và lệnh bên dưới tính từ gốc repo. Trạng thái hiện tại và việc còn mở nằm trong [CODEX.md](../../CODEX.md).

# Báo cáo thực hiện: độ tin số liệu và đơn hàng Shopee BlueStone

Ngày thực hiện: 28/11/2026.
Tuân thủ: không mở/đọc/chép `BLUESTONE_T11.xlsx`, không lưu thông tin cá nhân khách hàng, không thêm thư viện npm, không sửa `.env`, không commit/push.

---

## Bước 1: Phần A0, A1, A2, A3 (Backend)

### Các file đã thêm / sửa
- `backend/services/ingest.js`: thêm `dedupKeyRaw(review, meta)` tính khóa chống trùng ngay trên bản ghi thô trước khi gọi tầng gán nhãn; khớp tuyệt đối với `dedupKey(doc)` sau `buildFeedbackDocs`.
- `backend/services/real_collector.js`:
  - **A0**: lọc trùng với `db.collection('feedbacks')` theo `dedupKeyRaw` trước khi gọi `labelReviews`; bổ sung `skippedKnown` trong `totals`; `byLabeller` chỉ đếm câu mới; hỗ trợ truyền hàm phụ thuộc phục vụ kiểm thử.
  - **A1**: khi lượt thu hoàn tất với 0 câu mới, vẫn cập nhật ngay `lastSyncAt` và `lastSyncSource = 'collect'` trên ngữ cảnh đang phục vụ (`patchServing`) mà không phải tính lại cả kho.
- `backend/services/channels.js` (mới): hàm thuần `channelKey(name)` và `CHANNEL_LABELS` gom kênh bán (`shopee`, `tiki`, `tiktok`, `lazada`, `facebook`, `website`, `khac`). Đặt riêng ngoài `product_group.js` để giữ nguyên luật kiểm tra grep chống viết cứng tên sàn trong nhóm module điểm đau.
- `backend/services/trust_layer.js`:
  - **A1**: thêm `FRESH_FULL_H = 26`, `FRESH_ZERO_H = 72` (đọc được từ biến môi trường cùng tên); `funnel` trả thêm `lastSyncAt`, `lastSyncSource`.
  - **A2**: thêm hàm thuần `healthAt(funnel, now)` tính lại `freshness`, `ingestionLagMinutes` và `dataHealthScore` theo thời gian thực, giữ nguyên 3 thành phần còn lại.
  - **A3**: tính `channelCoverage` theo tập kênh shop thật sự đang bán (phản hồi, giao dịch, đơn hủy, phiên live không mô phỏng, bỏ `khac`); trả thêm `channelCoverage.missing`. Giữ hằng `EXPECTED_CHANNELS = 5` cho tương thích ngược.
- `backend/services/context_compute.js`: thêm `resolveLastSync` chọn mốc mới nhất trong 4 nguồn (`collect`, `import`, `live`, `feedback`), truyền `sellingChannels`, `lastSyncAt`, `lastSyncSource` vào `runTrustLayer`.
- `backend/services/analysis_context.js`: đọc các mốc đồng bộ (`meta.autocollect`, `meta.last_import`, `live_sessions.lastActiveAt`, `feedbacks.collectedAt`) và kênh bán trong `doFetch`; xuất `healthNow(ctx)`.
- `backend/routes/api.js`, `backend/services/chat_engine.js`, `backend/services/chat_tools.js`, `backend/services/butler/incidents.js`, `backend/services/ai_analyzer.js`, `backend/services/work_items.js`: chuyển sang đọc điểm độ tin qua `healthNow(ctx)` / `healthAt`; ghi `meta._id='last_import'` ở `POST /import/feedbacks` và `POST /import/orders`.
- `backend/test/run_tests.js`: thêm 4 bài kiểm thử cho A0 (khớp khóa trên 20 mẫu đa dạng; chạy `collectReal` 2 lần, lần 2 gửi 0 câu cho `labelReviews`), A1 & A2 (thu xong 0 câu mới vẫn tươi 100%, bỏ qua lần lỗi, `healthAt` ở +1h / +30h / +80h), A3 (`channelKey`, phủ kênh 2/2 rồi 2/3 với `missing = ['shopee']`).

### Kết quả kiểm tra thật
- `cd backend && npm test`: **269 đạt, 0 lỗi**.
- `cd backend && npm run verify`:
  - Sinh dữ liệu: 12.221 phản hồi, 61.810 giao dịch.
  - Đánh giá không xác thực cài vào: 69 — bắt được 69 (100,0%).
  - Nội dung rác cài vào: 404 — bắt được 404 (100,0%).
  - Phản hồi nền: 11.212 — loại nhầm 0 (0,0%).
  - Điểm Sức khỏe Dữ liệu kho mô phỏng: **90/100** (giữ nguyên).
  - Độ nhạy: **6/6 sự cố bắt buộc — ĐẠT**; Độ ồn: **0,0% — ĐẠT**.
- Gốc repo `npm run lint`: **0 lỗi** (exit code 0).
- Gốc repo `npm run build`: **thành công** (built in 20,43s).

### Việc còn tiếp theo
- Bước 3: B2, B1, B3.
- Bước 4: B4, B5, B6 + sloplint.
- Bước 5: B7, B8.

---

## Bước 2: Phần A4, A5 (Tự thu thập Tiki theo kho shop & giao diện độ tin)

### Các file đã sửa
- `backend/services/tenants.js`: xuất `listRealWorkspaces()` trả danh sách kho dữ liệu thật đã đăng ký (`real` và `t_<userId>`).
- `backend/services/real_collector.js`:
  - Lưu/đọc cấu hình `meta._id='autocollect_config'` (`validateCollectConfig`, `getCollectConfig`, `saveCollectConfig`): kiểm tối đa 5 từ khóa (2 đến 40 ký tự), `productsPerQuery` 1 đến 30, `pages` 1 đến 10.
  - Mở rộng `startAutoCollect` / `autoCollectTick`: mỗi nhịp 30 phút chạy tối đa 1 kho đến hạn (quá 24 giờ từ `finishedAt`), tuần tự không song song, hoãn khi đang có phiên live, tắt toàn bộ khi `AUTO_COLLECT=0`, giữ nguyên lịch kho chung.
- `backend/server.js`: truyền toàn bộ `workspaces` vào `startAutoCollect(workspaces)`.
- `backend/routes/api.js`: thêm `GET /api/collect/config`, `PUT /api/collect/config`, `POST /api/collect/run` (chủ shop sửa kho riêng; kho chung chỉ admin sửa; trả 409 khi đang chạy).
- `src/lib/format.js`, `src/components/TrustLayer.jsx`, `src/components/dashboard/EvidenceDrawer.jsx`, `src/lib/reportModel.js`, `src/components/report/ReportDocument.jsx`: hiển thị dòng `"Lần đồng bộ cuối: ..."` dưới thanh Độ mới và `"<Kênh> có đơn nhưng chưa có đánh giá"` kèm nút dẫn tới `/data?tab=file` dưới thanh Số kênh có dữ liệu.
- `src/components/DataSources.jsx`: thêm khối `"Tự thu thập đánh giá Tiki"` ở tab Gian hàng (ô từ khóa, công tắc bật/tắt thật gọi API, nút `"Thu ngay"`, dòng lần thu cuối và số đánh giá mới), giữ nguyên danh sách gian hàng trong `localStorage`.
- `backend/test/run_tests.js`: thêm 3 bài kiểm thử A4 (`validateCollectConfig`, `autoCollectTick`, phân quyền API & khóa 409).

### Kết quả kiểm tra thật
- `cd backend && npm test`: **272 đạt, 0 lỗi**.
- `cd backend && npm run verify`: **6/6 sự cố bắt buộc — ĐẠT**, loại nhầm nền **0,0% — ĐẠT**, điểm sức khỏe dữ liệu kho demo **90/100**.
- Gốc repo `npm run lint`: **0 lỗi** (43 cảnh báo sẵn có, 0 lỗi).
- Gốc repo `npm run build`: **thành công** (built in 3,35s).
- Chạy thật thu thập Tiki trên kho tạm `customer_radar_ui_test_a4_tiki` (cụm Atlas, đã tự dọn sạch sau khi đo) với từ khóa `bluestone`, `productsPerQuery: 2`, `pages: 1`:
  - Lần 1: tìm thấy 2 sản phẩm (`Lò Vi Sóng Điện Tử Bluestone MOB-7815`, `Máy Xay Sinh Tố BlueStone BLB-5339`), đọc 13 đánh giá có chữ, gửi `labelReviews` **13 câu** (<= 20), lưu mới **13 câu** (`byLabeller: { llm: 13 }`).
  - Lần 2 (kiểm A0 thực tế): đọc 13 đánh giá, nhận diện đã có `skippedKnown: 13`, gửi `labelReviews` **0 câu** (`sentToLabelReviews: 0`, `inserted: 0`, `byLabeller: {}`).

---

## Bước 3: Phần B2, B1, B3 (Mã máy, nạp đơn Shopee chống lộ PII, phân tích hủy & trả)

### Các file đã thêm / sửa
- `backend/services/product_group.js`, `backend/services/ingest.js`, `backend/services/context_compute.js`:
  - **B2**: thêm `modelCodeOf(name)` rút mã máy `[A-Z]{3}-?\d{4}[A-Z]?` (viết hoa, bỏ gạch nối) và `listingTagOf(name)` (`kol` cho `[<tên> x <thương hiệu>]`, `live` cho `[LIVE]`); tự động gắn `modelCode` khi đọc (`normalizeLabels`) và khi ghi (`buildFeedbackDocs`), không viết cứng tên hãng hay mã máy.
- `src/lib/csv.js`, `src/components/data/ImportCsv.jsx`:
  - **B1**: mở rộng `ORDER_GUESS` & `ORDER_FIELDS` nhận đủ 20 trường trên 61 cột Shopee Seller Centre (thêm loại trừ để `deliveredAt` không ăn nhầm `Thời gian giao hàng` và `amount` không ăn nhầm trợ giá; `parseVnDate` hiểu giờ Việt Nam `+07:00`).
  - Loại bỏ toàn bộ 11 cột thông tin cá nhân cấm (`FORBIDDEN_ORDER_COLUMNS`, `stripForbiddenOrderColumns`, `buildOrderPayloadRow`) ngay trong trình duyệt trước khi gửi, kể cả khi người dùng chọn nhầm cột. Nâng lô gửi đơn lên 500 dòng/lượt mà không cắt đôi cùng một `orderId`.
- `backend/services/order_insights.js` (mới):
  - **B3**: hàm thuần `analyzeOrders` tính `summary` (Wilson 95%, doanh thu đơn xong, trung bình, trung vị, giá trị đơn hủy, đặt trước, khách lặp), `cancelGroups` (5 nhóm + khác, kèm tỉ lệ mua lại đúng mã hàng sau hủy theo `buyerKey` + `sku`), `byModel` (Wilson 95%, kiểm định z hai tỉ lệ p < 0,01 cỡ mẫu >= 30 có hiệu chỉnh Benjamini–Hochberg, ước lượng lời chê chéo kênh trên 1.000 sản phẩm bán khi đơn >= 50 và đánh giá >= 20), `byTag` (KOL, LIVE, thường), `saleDays` (đơn >= 3x trung vị ngày), `handover` (trung vị, p90 giờ bàn giao vận chuyển, không suy đoán giao trễ), kèm sẵn dữ liệu `nextSalePlan` (B6) và `liveUplift` (B8).
- `backend/routes/api.js`, `backend/server.js`:
  - `POST /api/import/orders`: băm `buyer` thành `buyerKey` qua `pseudoCustomerId`, lưu đơn thường vào `transactions` (giữ nguyên ý nghĩa mẫu số WCR) và đơn hủy vào `order_cancellations` (kèm chỉ mục `{ orderId: 1 }`, `{ orderedAt: 1 }`, `{ modelCode: 1 }`), trả thêm `cancelled`, ghi `meta._id='last_import'`.
  - Thêm `GET /api/orders/insights` có bộ nhớ đệm theo phiên bản ngữ cảnh và số bản ghi đơn.
- `backend/test/run_tests.js`: thêm 3 bài kiểm thử lớn cho B2 (10 tên thật + 5 tên không mã + grep chống viết cứng), B1 (ánh xạ 61 cột Shopee + chặn cột cấm PII kể cả khi cấu hình nhầm), B3 (13 lý do hủy + đối chiếu toàn bộ đáp số biết trước trên tập đơn giả).

### Kết quả kiểm tra thật
- `cd backend && npm test`: **275 đạt, 0 lỗi**.
- `cd backend && npm run verify`: **6/6 sự cố bắt buộc — ĐẠT**, loại nhầm nền **0,0% — ĐẠT**, điểm sức khỏe dữ liệu kho demo **90/100**.
- Gốc repo `npm run lint`: **0 lỗi**.
- Gốc repo `npm run build`: **thành công** (built in 3,50s).


---

## Bước 4: Phần B4, B5, B6 (Cảnh báo đơn, Playbook, Thẻ Đơn hàng & Kế hoạch ngày sale)

### Các file đã thêm / sửa
- `backend/services/playbook_library.js`: thêm 5 mẫu hành động đơn hàng (`ORDER_PLAYBOOKS`: `CANCEL_EDIT`, `CANCEL_UNPAID`, `CANCEL_LOST`, `CANCEL_SERVICE`, `RETURN_HIGH`).
- `backend/services/order_alerts.js` (mới):
  - `buildOrderAlerts`: sinh cảnh báo mã `Orders|<nhóm>|<mã máy hoặc ngày sale>|<ngày>` cho 3 điều kiện (mã máy hủy cao sau hiệu chỉnh BH, mã máy hoàn trả cao sau hiệu chỉnh BH, ngày sale có hủy chưa thanh toán từ 15% tổng đơn).
  - `pendingOrderAlerts`: đọc đơn của shop và lọc qua `decision_match.findDecision` (chấp nhận hoặc bỏ qua thì nghỉ 7 ngày đúng phạm vi như mọi cảnh báo khác).
- `backend/services/work_items.js`: đưa tối đa 2 cảnh báo đơn chưa quyết vào `buildInboxItems` (`source: 'orders'`, chỉ kho dữ liệu thật).
- `backend/services/butler/incidents.js`, `backend/services/butler/engine.js`: nối cảnh báo đơn `Orders|...` vào danh sách việc đánh số của Quản gia để duyệt trực tiếp bằng lệnh `"duyệt <số>"` -> `"có"`, và thêm đúng 1 dòng tóm tắt vào bản tin sáng Zalo khi có cảnh báo đơn mới.
- `backend/services/value_summary.js`: thêm `avgOrderValueByModel(transactions)` và cập nhật `computeValue` để định giá tiền rủi ro (`atRisk`) và tiền giữ lại (`saved`) theo đơn giá trung bình đúng mã máy khi kho có đơn hàng, thay vì lấy bình quân cả shop.
- `src/components/analytics/OrdersTab.jsx` (mới), `src/components/Analytics.jsx`:
  - **B5**: thêm thẻ `"Đơn hàng"` tại `/analytics?tab=orders` (chỉ hiện trên thanh thẻ khi kho có đơn `hasOrders === true`), gồm 4 khối: câu tóm tắt + 4 chỉ số chính + mua lại/đặt trước/bàn giao vận chuyển, 5 nhóm lý do hủy kèm tỉ lệ mua lại + biểu đồ đơn theo giờ ngày sale lớn nhất, bảng theo mã máy (gắn nhãn Hủy cao / Trả cao và ước lượng lời chê chéo kênh trên 1.000 sản phẩm bán), khối giới hạn dữ liệu công khai trung thực và khối `"Số liệu kiểm định"` ẩn sau nút bấm.
  - **B6**: khối `"Kế hoạch chuẩn bị ngày sale kế tiếp (12/12)"` chỉ nêu tỉ trọng phần trăm theo giờ, 10 mã chiếm tỉ trọng cao nhất, khung hủy chưa thanh toán cao nhất, nhãn `"Dựa trên một ngày sale (11/11)"` và 3 việc chuẩn bị (trực tin nhắn/nhắc thanh toán, chuẩn bị tồn kho, sửa trang sản phẩm mã hủy cao), không dự báo số đơn cụ thể.
  - Chuẩn bị sẵn điều kiện hiển thị khối B7 (`passedThreshold === true && auc >= 0.65 && testCount >= 300`).
- `backend/test/run_tests.js`: thêm kiểm thử B6 và bài kiểm thử tích hợp B4 (`buildOrderAlerts`, giới hạn 2 mục hộp việc, bản tin sáng Zalo, duyệt qua Quản gia `butlerEngine.handle`, định giá rủi ro theo mã máy `avgOrderValueByModel`).

### Kết quả kiểm tra thật
- `cd backend && npm test`: **276 đạt, 0 lỗi**.
- `cd backend && npm run verify`: **6/6 sự cố bắt buộc — ĐẠT**, loại nhầm nền **0,0% — ĐẠT**, điểm sức khỏe dữ liệu kho demo **90/100** (giữ nguyên).
- Gốc repo `npm run lint`: **0 lỗi** (43 cảnh báo sẵn có, 0 lỗi).
- Gốc repo `npm run build`: **thành công** (built in 3,77s).
- `node --test src/lib/ledgerRun.test.mjs`: **14/14 đạt**.
- `sloplint` (`node C:/Users/DELL/.claude/skills/hallmark/scripts/sloplint.mjs src --genre modern-minimal --scope app`): **0 FAIL, 0 REFLEX, 0 WARN** trên toàn bộ các file thêm mới hoặc chỉnh sửa (`OrdersTab.jsx`, `Analytics.jsx`, `DataSources.jsx`, `ImportCsv.jsx`, `TrustLayer.jsx`, `EvidenceDrawer.jsx`, `ReportDocument.jsx`).

---

## Bước 5: Phần B7, B8 (Mô hình nguy cơ hủy đơn & Live kéo đơn)

### Các file đã thêm / sửa
- `backend/services/cancel_model.js` (mới):
  - **B7**: hồi quy logistic chuẩn hóa L2 ($\lambda = 5,0$, Nesterov GD thuần JS, không thêm thư viện) trên 44 đặc trưng biết được lúc đặt đơn: one-hot top 20 mã máy trên tập học + nhóm khác, nhãn KOL / `[LIVE]`, 6 khung giờ đặt (giờ VN), cờ ngày sale (ngưỡng 3x trung vị đơn/ngày rút từ tập học), hàng đặt trước, mã giảm giá shop, $\log(1 + \text{amount})$ chuẩn hóa theo tập học, one-hot top 10 tỉnh trên tập học + khác.
  - Chống rò rỉ hậu kỳ: loại bỏ tuyệt đối `cancelReason`, `cancelGroup`, `cancelledBy`, `cancelledAt`, `carrier`, `shippedAt`, `deliveredAt`, `completedAt`, `returnStatus`, `returnQty`.
  - Tách kiểm định theo thời gian tại mốc `2026-11-12T00:00:00+07:00` (`2026-11-11T17:00:00.000Z`). Chỉ bật `passedThreshold = true` và trả tối đa 5 yếu tố dương lớn nhất (`topFactors`) khi đồng thời đạt `testCount >= 300` VÀ `auc >= 0,65`; không chấm điểm từng khách.
- `backend/services/order_insights.js`: gắn `cancelModel` vào kết quả `analyzeOrders` (`/api/orders/insights`) và xuất thêm `computeSessionOrderUplift` dùng chung cho báo cáo sau phiên live.
- `backend/services/live/report.js`, `src/components/live/Report.jsx`:
  - **B8**: tính `orderUplift` cho phiên live thật khi kho có đơn hàng, so đơn đặt trên sàn trong giờ live với cùng khung giờ các ngày cùng thứ không live (hoặc các ngày không live khi dưới 2 ngày cùng thứ) và đếm riêng sản phẩm nhãn `[LIVE]`. Hiển thị khối `"Đơn đặt trên sàn trong giờ live"` khi khớp ngày, hoặc câu ghi chú gọn khi dữ liệu đơn kết thúc trước ngày live.
- `GHI-CHEP-DO-LUONG.md`: ghi số liệu thực nghiệm B7 (kiểm chống rò rỉ và đo trên tập 5.000 đơn giả lập khớp phân phối mục 3).
- `backend/test/run_tests.js`: thêm 2 bài kiểm thử B7 (chống rò rỉ hậu kỳ AUC ~0,50, đạt ngưỡng AUC >= 0,72 và Brier < nền, chặn dưới 300 đơn kiểm) và B8 (lệch ngày 19/11 vs 25/11, trùng ngày thứ tư so đúng `same_weekday`, tích hợp `buildReport`).

### Số đo thực nghiệm B7 (trung thực)
- Trên tập 900 đơn nhiễu ngẫu nhiên nhưng gán rò rỉ hoàn hảo 100% ở `carrier = "Nhanh"` và `cancelReason`: **AUC = 0,49 đến 0,53 (< 0,58)**, `passedThreshold = false` -> chứng minh mô hình không rò rỉ trường hậu kỳ.
- Trên tập giả lập 5.000 đơn mô phỏng phân phối mục 3 (`4.130` đơn học trước `12/11 00:00`, `870` đơn kiểm từ `12/11 00:00`, thời gian chạy **341,9 ms**):
  - **AUC kiểm = 0,6972** (>= 0,65), **Brier = 0,2142** (tốt hơn mức nền tỉ lệ hủy tập học **0,2614** và mức trung bình tập kiểm **0,2448**), `passedThreshold = true`.
  - Lưu ý trung thực: chưa đọc `BLUESTONE_T11.xlsx` nên chưa có AUC trên dữ liệu khách thật; khi người dùng nạp file thật ở Mục 5 bên dưới, `/api/orders/insights` sẽ tự đo lại trên mốc `12/11 00:00` và tự động ẩn khối B7 nếu `AUC < 0,65` hoặc `testCount < 300`.

### Kết quả kiểm tra thật cuối cùng
- `cd backend && npm test`: **278 đạt, 0 lỗi**.
- `cd backend && npm run verify`: **6/6 sự cố bắt buộc — ĐẠT**, loại nhầm nền **0,0% — ĐẠT**, điểm sức khỏe dữ liệu kho demo **90/100** (giữ nguyên).
- Gốc repo `npm run lint`: **0 lỗi** (43 cảnh báo sẵn có, 0 lỗi).
- Gốc repo `npm run build`: **thành công** (built in 4,34s).
- `node --test src/lib/ledgerRun.test.mjs`: **14/14 đạt**.
- `sloplint`: **0 FAIL, 0 REFLEX, 0 WARN** trên toàn bộ các file thêm mới hoặc chỉnh sửa.

---

## Mục 5 — Việc của người cần làm tiếp theo (dừng bàn giao đúng quy định)

Phần mã từ **A0 đến A6** và **B1 đến B8** đã hoàn tất. Các bước dưới đây thuộc mục 5 của kế hoạch dành cho người vận hành thực hiện:

1. **Nạp file đơn hàng thật qua trình duyệt (không lộ thông tin khách)**:
   - Sau khi kiểm tra mã và cập nhật lên môi trường chạy, đăng nhập tài khoản shop **BlueStone**, chọn kho **Dữ liệu thật**.
   - Mở **Nguồn dữ liệu** (`/data?tab=file`), chọn loại dữ liệu **Đơn hàng**, chọn sàn **Shopee**, kéo thả file `BLUESTONE_T11.xlsx` từ máy cá nhân.
   - Trình duyệt sẽ tự động gạt bỏ 11 cột thông tin cá nhân (`Tên Người nhận`, `Số điện thoại`, `Địa chỉ nhận hàng`, `TP / Quận / Huyện`, `Quận`, `Email`, `Họ & Tên`, `Mã số thuế`, `Địa chỉ`, `Nhận xét từ Người mua`, `Ghi chú`), máy chủ băm `Người Mua` có muối rồi đối chiếu các con số ở mục 3 tại `/analytics?tab=orders`.
2. **Bật tự thu thập đánh giá Tiki hàng ngày cho kho BlueStone**:
   - Tại **Nguồn dữ liệu** -> thẻ **Gian hàng** (`/data?tab=shops`), ở khối **Tự thu thập đánh giá Tiki**, nhập từ khóa `bluestone`, bật công tắc **Tự thu mỗi ngày** (và có thể bấm **Thu ngay** để cập nhật lần đầu).
   - Sau khi thu xong và nạp đơn Shopee, điểm độ tin số liệu dự kiến đạt khoảng **92/100** và báo rõ `"Shopee có đơn nhưng chưa có đánh giá"`.
3. **Xin bổ sung dữ liệu từ BlueStone (theo thứ tự lợi ích)**:
   - **File đánh giá Shopee từ Seller Centre (có mã đơn)**: để nối trực tiếp đánh giá với đơn Shopee (nâng lên `"Đã mua thật"`, phủ đủ 3/3 kênh và tính đúng tỉ lệ khiếu nại trên đơn cùng sàn).
   - **File đơn Shopee từ 20/11 tới nay (phủ ngày live 25/11)**: để báo cáo sau phiên live hiện số đo thật `"Đơn đặt trên sàn trong giờ live"` (B8).
   - **File đơn tháng 8 đến tháng 10**: đủ chuỗi thời gian nhiều tháng để dự báo nhu cầu theo ngày.
   - **File đơn TikTok Shop, Lazada, Tiki** (nếu shop có xuất từ Seller Centre các sàn đó).
