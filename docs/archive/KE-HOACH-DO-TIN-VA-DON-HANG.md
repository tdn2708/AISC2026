> Lưu trữ ngày 08/12/2026. Phần triển khai mã đã hoàn tất. Đường dẫn mã và lệnh bên dưới tính từ gốc repo. Trạng thái hiện tại và việc còn mở nằm trong [CODEX.md](../../CODEX.md).

# Kế hoạch: sửa điểm độ tin số liệu và dùng dữ liệu đơn hàng Shopee của BlueStone

Viết ngày 28/11/2026 cho Gemini làm phần mã. Claude đọc diff, chạy lại test rồi commit; người dùng duyệt push.
Báo cáo tiến độ và số đo thật vào `BAO-CAO-DON-HANG.md` (file mới, không commit).

Đọc trước: [GEMINI.md](../../GEMINI.md) (luật không được phá), [CLAUDE.md](../../CLAUDE.md) (kiến trúc), [DESIGN.md](../../DESIGN.md) (giao diện).

---

## 0. Luật riêng của đợt này (thêm vào luật trong GEMINI.md)

1. **Không mở file `BLUESTONE_T11.xlsx`** (ở `C:\Users\DELL\Downloads`). File có tên, số điện thoại, địa chỉ, email, mã số thuế của khách thật. Gemini chỉ dùng danh sách cột và các số tổng hợp ở mục 3 của file này. Test dùng file giả do Gemini tự sinh, cùng tên cột, giá trị bịa (tên "Khách A", số "0900000001"...). Người dùng tự nạp file thật qua web sau khi code xong.
2. Không lưu vào database bất kỳ cột thông tin khách nào: `Tên Người nhận`, `Số điện thoại`, `Địa chỉ nhận hàng`, `TP / Quận / Huyện`, `Quận`, `Email`, `Họ & Tên`, `Mã số thuế`, `Địa chỉ`, `Nhận xét từ Người mua`. Cột `Người Mua` (tên tài khoản Shopee) chỉ được lưu dưới dạng mã băm có muối (`pseudoCustomerId` dùng `PII_SALT`, như `import/feedbacks` đang làm). Các cột này bị bỏ NGAY TRONG TRÌNH DUYỆT, trước khi gửi lên máy chủ.
3. Không đổi ý nghĩa collection `transactions` (mẫu số WCR và sổ đơn của Trust Layer). Đơn hủy để ở collection mới (mục B1).
4. Không thêm thư viện npm. Mô hình dự đoán viết bằng JS thuần.
5. Mọi số hiện cho chủ shop đi kèm cỡ mẫu; tỉ lệ có khoảng tin cậy Wilson 95% ở phần "Số liệu kiểm định" (không hiện z, p ra ngoài).
6. Không dùng chữ "dự đoán chính xác", "AI biết trước". Mô hình nào không qua ngưỡng ở mục B7 thì không hiện trên giao diện.

---

## 1. Chẩn đoán: vì sao độ tin số liệu tụt xuống 60 mấy (Claude đo 28/11)

Công thức hiện tại (`backend/services/trust_layer.js`, `buildFunnel`, dòng ~1079 đến 1151):

```
điểm = 40% x tỉ lệ qua lọc + 20% x (số kênh có phản hồi / 5) + 20% x độ tươi + 20% x tỉ lệ có chứng từ (P1, P2)
độ tươi = 1 khi trễ thu thập dưới 1 giờ, giảm thẳng về 0 khi trễ 24 giờ
trễ thu thập = Date.now() lúc TÍNH ngữ cảnh - collectedAt mới nhất trong kho
```

Số đo thật:

| Kho | Điểm | Qua lọc | Kênh | Độ tươi | Chứng từ | Ghi chú |
|---|---|---|---|---|---|---|
| Dữ liệu thật dùng chung, bản cũ đang phục vụ | 63 | 99,4% | 1/5 = 20% | 0 (trễ 38 giờ) | 97,2% | 4.745 câu, chưa có 19 câu thu lúc 06:36 28/11 |
| Cùng kho, sau khi tự tính lại | 82 | 99,4% | 20% | khoảng 94% | 97,2% | 4.764 câu, trễ 138 phút |
| BlueStone (`cr_t_6b063cbc5122d551a58f9737`) | 67 | 99,6% | 2/5 = 40% | 0 (trễ 37 giờ) | 97,1% | 735 câu, không có bộ thu thập tự động |

Kết luận: chất lượng dữ liệu KHÔNG xấu đi (qua lọc 99,5%, có chứng từ 97%). Điểm tụt vì cách tính:

1. **Độ tươi đo sai nhịp.** Bộ thu thập Tiki chạy 24 giờ một lần, nhưng độ tươi về 0 sau đúng 24 giờ. Kho chung vì thế lên xuống mỗi ngày (khoảng 83 ngay sau thu, 63 trước lần thu kế). Còn khi chạy mà không có đánh giá mới thì `collectedAt` không đổi, nên độ tươi vẫn 0 dù hệ thống chạy tốt.
2. **Kho riêng của shop không có bộ thu thập.** `real_collector.startAutoCollect` chỉ chạy cho kho chung. BlueStone nạp xong 24 đến 26/11 rồi đứng yên, nên độ tươi về 0 và nằm luôn ở đó. Điểm cao nhất kho này đạt được hiện là 68.
3. **Phủ kênh chia cho 5 cố định.** Shop chỉ bán 2 kênh vẫn bị coi là thiếu 3 kênh, mất 12 đến 16 điểm mãi mãi.
4. **Số đông cứng lúc tính.** Trễ thu thập tính bằng `Date.now()` trong worker lúc dựng ngữ cảnh, rồi ngữ cảnh được giữ tới 3 giờ (stale-while-revalidate). Người mở trang đầu tiên sau lúc máy chủ rảnh thấy số cũ (63 thay vì 82).
5. **Lỗi phụ, làm nhãn xấu đi:** `real_collector.js` (dòng ~162) gán nhãn TOÀN BỘ đánh giá vừa lấy rồi mới lọc trùng khi ghi. Lần chạy 28/11: lấy 1.119, gán LLM 1.109, chỉ lưu 19. Mỗi ngày phí khoảng 1.100 lượt gọi LLM, ăn hết hạn mức Gemini 500 lượt/ngày dùng chung với prod. Khi hết hạn mức, nhãn rơi về luật từ khóa.

---

## 2. Phần A: sửa điểm độ tin (làm trước)

### A0. Lọc trùng TRƯỚC khi gán nhãn (`services/real_collector.js`, `services/ingest.js`)

- Trước `labelReviews`, dựng `dedupKey` cho từng đánh giá thô bằng đúng hàm `ingest` đang dùng khi ghi. Đọc các khóa đã có: `db.collection('feedbacks').find({ dedupKey: { $in: keys } }, { projection: { dedupKey: 1 } })`. Chỉ gán nhãn và ghi các câu mới.
- `totals` thêm `skippedKnown` (số câu đã có, không gán lại). `byLabeller` chỉ đếm câu mới.
- `ingest.dedupKey(doc)` với đánh giá Tiki dùng `source` + `platformFacts.reviewId`, không phụ thuộc nhãn. Dựng tài liệu tạm chỉ đủ các trường đó từ dữ liệu thô (hoặc tách hàm `dedupKeyRaw`), sao cho giá trị khóa GIỐNG HỆT khóa đang lưu (test: khóa tính trước và sau khi gán nhãn trùng nhau trên 20 đánh giá mẫu).
- Test: collector chạy hai lần trên cùng dữ liệu giả, lần hai `labelReviews` được gọi với 0 câu.

### A1. Độ tươi theo lần đồng bộ cuối và theo nhịp nguồn (`trust_layer.js`, `context_compute.js`, `analysis_context.js`)

- Thay `ingestedAt` bằng `lastSyncAt` = mốc mới nhất trong:
  - `meta._id='autocollect'`.`finishedAt` khi lần chạy đó không có `lastError` (chạy xong, kể cả không có câu mới);
  - `meta._id='last_import'`.`at` (mới: `POST /import/feedbacks` và `POST /import/orders` ghi khi nạp thành công);
  - `lastActiveAt` mới nhất của `live_sessions` không phải mô phỏng;
  - `collectedAt` mới nhất của `feedbacks` (như cũ).
- `analysis_context.doFetch` đọc thêm các mốc đó (một `findOne` mỗi mốc, có projection) và đưa vào input của worker.
- Độ tươi mới: đủ điểm khi trễ dưới `FRESH_FULL_H` = 26 giờ (một chu kỳ thu 24 giờ cộng 2 giờ dư), giảm thẳng về 0 ở `FRESH_ZERO_H` = 72 giờ. Hai hằng số đặt cạnh `HEALTH_WEIGHTS`, đọc được từ biến môi trường cùng tên.
- Kho demo: dữ liệu phát lại có `collectedAt` mới liên tục nên không đổi điểm. `npm run verify` phải giữ nguyên kết quả.
- `funnel` trả thêm `lastSyncAt` và `lastSyncSource` (`collect` | `import` | `live` | `feedback`) để giao diện nói được "Lần đồng bộ cuối: thu thập Tiki, 6 giờ trước".

### A2. Tính độ tươi lúc trả lời, không đông cứng lúc dựng ngữ cảnh

- Hàm thuần mới `trustLayer.healthAt(funnel, now)`: tính lại `freshness`, `ingestionLagMinutes` và `dataHealthScore` từ `funnel.lastSyncAt` và `now`, giữ nguyên ba phần còn lại.
- `analysis_context.js` xuất `healthNow(ctx)` = `healthAt(ctx.funnel, new Date())`.
- Thay mọi chỗ đọc `ctx.funnel.dataHealthScore` hay `components` bằng `healthNow(ctx)`:
  - `routes/api.js` (các dòng ~270, ~501 `/trust/health`, ~595, ~1606, ~2041);
  - `services/chat_engine.js` ~573, `services/chat_tools.js` ~49 và ~215;
  - `services/butler/incidents.js` ~161, `services/ai_analyzer.js` ~640.
  - Dùng `grep -rn "dataHealthScore\|funnel.components" backend/` để không sót.
- Test: cùng một `funnel`, `healthAt` với `now` + 30 giờ cho độ tươi nhỏ hơn `now` + 1 giờ; với `now` + 80 giờ thì độ tươi bằng 0.

### A3. Phủ kênh theo kênh shop thật sự bán (`trust_layer.js`, `context_compute.js`)

- Hàm `channelKey(name)` gom tên kênh: `shopee`, `tiki`, `tiktok` (gồm TikTok Shop và TikTok Live), `lazada`, `facebook`, `website`, `khac`. Đặt ở `services/product_group.js` hoặc file mới `services/channels.js`.
- Kênh shop đang bán = hợp của: nguồn phản hồi (`feedbacks.source`), kênh đơn hàng (`transactions.channel` và `order_cancellations.channel` ở B1), nền tảng của `live_sessions` không mô phỏng. Bỏ `khac`.
- `channelCoverage` = số kênh có phản hồi / số kênh đang bán (ít nhất 1). Bỏ `EXPECTED_CHANNELS = 5` khỏi điểm, nhưng giữ tên hằng nếu test cũ cần (đọc test trước khi xóa).
- `funnel.channelCoverage` trả thêm `missing`: các kênh có đơn hoặc live nhưng chưa có phản hồi, ví dụ `['shopee']`.
- Kho demo hiện đủ 6/6 kênh nên điểm không đổi; kiểm bằng `npm run verify` và test.
- Ví dụ mong đợi: BlueStone hôm nay có Tiki và TikTok nên 2/2. Sau khi nạp đơn Shopee thì 2/3, và `missing = ['shopee']`. Đó là đúng ý: nhắc shop nạp đánh giá Shopee.

### A4. Tự thu thập Tiki cho kho riêng của từng shop (`services/real_collector.js`, `server.js`, `routes/api.js`, `src/components/DataSources.jsx`)

- Cấu hình lưu trong chính kho shop: `meta._id='autocollect_config'` = `{ enabled, queries: ['bluestone'], productsPerQuery: 25, pages: 3, minReviews: 1, updatedAt, by }`. Không có cấu hình thì không thu.
- API (đã đăng nhập, kho `real` của tài khoản; kho chung chỉ admin sửa được):
  - `GET /api/collect/config`;
  - `PUT /api/collect/config` (kiểm kiểu: tối đa 5 từ khóa, mỗi từ 2 đến 40 ký tự, `productsPerQuery` 1 đến 30, `pages` 1 đến 10);
  - `POST /api/collect/run` (chạy ngay một lần, dùng khóa `meta._id='autocollect'` như kho chung, trả 409 nếu đang chạy).
- Lịch: `startAutoCollect` mở rộng thành vòng lặp qua mọi kho đã đăng ký trong `tenants.js` có `enabled: true`. Mỗi nhịp 30 phút chạy TỐI ĐA MỘT kho đến hạn (quá 24 giờ từ `finishedAt`), lần lượt, không song song (Render 0,1 CPU, 512 MB). Đang có phiên live thì hoãn tới nhịp sau. Kho chung giữ lịch như cũ. `AUTO_COLLECT=0` tắt hết.
- Giao diện: tab "Gian hàng" của Nguồn dữ liệu thêm khối "Tự thu thập đánh giá Tiki": ô từ khóa (thương hiệu hoặc tên shop), công tắc bật/tắt THẬT (gọi API), nút "Thu ngay", dòng "Lần thu cuối: ... , thêm ... đánh giá mới". Không xóa danh sách gian hàng đang có ở localStorage.
- Kiểm: trong `npm test` thay `labelReviews` bằng hàm giả. Chạy thật một lần với kho `_test`, từ khóa `bluestone`, `productsPerQuery: 2`, `pages: 1`: gọi Tiki thật được, nhưng tổng câu gửi LLM không quá 20 (repo không có biến tắt LLM; A0 làm lần chạy thứ hai gửi 0 câu).

### A5. Giao diện nói rõ vì sao điểm thấp (`src/components/TrustLayer.jsx`, `dashboard/EvidenceDrawer.jsx`, `src/lib/reportModel.js`)

- Bốn thanh hiện có giữ nguyên. Dưới thanh "Độ tươi": "Lần đồng bộ cuối: thu thập Tiki, 6 giờ trước". Dưới thanh "Số kênh có dữ liệu": "Shopee có đơn nhưng chưa có đánh giá" khi `missing` không rỗng, kèm nút tới `/data?tab=file`.
- Không thêm chữ giải thích dài, không disclaimer. Theo DESIGN.md.

### A6. Test và kiểm cho phần A

- `npm test` thêm ít nhất: A0 (không gán lại câu đã có), A1 (thu xong mà 0 câu mới vẫn tươi), A2 (`healthAt`), A3 (2/2, rồi 2/3 khi có đơn Shopee), A4 (kiểm kiểu config, chỉ một kho mỗi nhịp, hoãn khi có live).
- Số mong đợi sau khi deploy (Claude kiểm): kho chung khoảng 99 điểm và không còn lên xuống theo giờ trong ngày; BlueStone sau khi bật tự thu và chạy một lần khoảng 99 điểm, sau khi nạp đơn Shopee khoảng 92 (kênh 2/3).

---

## 3. Dữ liệu đơn hàng BlueStone T11: Claude đã đo (không mở lại file)

File `BLUESTONE_T11.xlsx`: xuất từ Shopee Seller Centre, 1 sheet `orders`, 5.064 dòng sản phẩm, 5.000 đơn, 61 cột, đơn đặt từ 01/11 00:13 đến 19/11 11:01. Mọi ô là chuỗi: tiền dạng `"2699000.00"`, ngày dạng `"2026-11-01 00:13"`, ô trống là `""`.

Danh sách 61 cột (đúng thứ tự):
`Mã đơn hàng`, `Mã Kiện Hàng`, `Ngày đặt hàng`, `Trạng Thái Đơn Hàng`, `Sản Phẩm Bán Chạy`, `Lý do hủy`, `Nhận xét từ Người mua`, `Mã vận đơn`, `Đơn Vị Vận Chuyển`, `Phương thức giao hàng`, `Loại đơn hàng`, `Ngày xuất hàng`, `Ngày giao hàng dự kiến`, `Ngày giao hàng nội địa`, `Thời gian giao hàng`, `Thời gian hoàn thành đơn hàng`, `Trạng thái Trả hàng/Hoàn tiền`, `Ngày hủy thành công`, `Đơn hàng được xử lý bởi Shopee`, `SKU sản phẩm`, `Tên sản phẩm`, `Cân nặng sản phẩm`, `Tổng cân nặng`, `Tên kho hàng`, `SKU phân loại hàng`, `Tên phân loại hàng`, `Sở hữu bởi Shopee`, `Giá gốc`, `Người bán trợ giá`, `Được Shopee trợ giá`, `Tổng số tiền được người bán trợ giá`, `Giá ưu đãi`, `Số lượng`, `Số lượng sản phẩm được hoàn trả`, `Tổng số tiền Người mua thanh toán`, `Tổng giá trị đơn hàng (VND)`, `Mã giảm giá của Shop`, `Hoàn Xu`, `Mã giảm giá của Shopee`, `Chỉ tiêu Combo Khuyến Mãi`, `Giảm giá từ combo Shopee`, `Giảm giá từ Combo của Shop`, `Shopee Xu được hoàn`, `Số tiền được giảm khi thanh toán bằng thẻ Ghi nợ`, `Trade-in Discount`, `Trade-in Bonus`, `Người Mua`, `Tên Người nhận`, `Số điện thoại`, `Tỉnh/Thành phố`, `TP / Quận / Huyện`, `Quận`, `Địa chỉ nhận hàng`, `Quốc gia`, `Ghi chú`, `Yêu cầu hóa đơn`, `Loại hóa đơn`, `Họ & Tên`, `Mã số thuế`, `Địa chỉ`, `Email`.

Giá trị gặp trong các cột ít giá trị (để viết bộ đọc và file giả):
- `Trạng Thái Đơn Hàng`: `Đã hủy`; `Hoàn thành`; `Người mua xác nhận đã nhận được hàng, tuy nhiên Người mua vẫn có thể gửi yêu cầu ...` (đuôi câu đổi theo ngày); `Đã nhận được hàng`; `Đã giao`; `Đang giao`.
- `Lý do hủy`: `Hủy bởi người mua  lí do là: <lý do>` (hai dấu cách) hoặc `Tự động hủy bởi hệ thống Shopee  lí do là: <lý do>`. Các lý do gặp: Thay đổi đơn hàng; Chưa được Thanh Toán; Lý do khác; Muốn nhập/thay đổi mã Voucher; Muốn thay đổi sản phẩm trong đơn hàng; Đổi ý, không muốn mua nữa; Need to change delivery address; Muốn thay đổi địa chỉ giao hàng; Giao hàng thất bại; Tìm thấy giá rẻ hơn ở chỗ khác; Thủ tục thanh toán quá rắc rối; Người bán không trả lời thắc mắc / yêu cầu của người mua; Lí do khác.
- `Trạng thái Trả hàng/Hoàn tiền`: `Đã Chấp Thuận Yêu Cầu`, `Đã giải quyết khiếu nại`, `Hoàn tất trả hàng`, `Yêu cầu chờ xử lý`.
- `Loại đơn hàng`: `Hàng đặt trước` hoặc trống. `Đơn hàng được xử lý bởi Shopee`: `Yes`/`No`.
- `Đơn Vị Vận Chuyển`: ví dụ `Nhanh-SPX Express`, `Hàng Cồng Kềnh-GHN - Hàng Cồng Kềnh`, `Nhanh - Shopee Xử Lý-SPX Express`, `Trong Ngày-SPX Express NDD - Trong Ngày`, `Nhanh` (đơn hủy trước khi gán hãng).
- `SKU sản phẩm`: ví dụ `BLUSAYHDB1975`. Tên sản phẩm có mã máy dạng `AFB-5851`, `HMB-6333S`; một số tên có tiền tố `[Võ Hà Linh x BlueStone]` (KOL) hoặc `[LIVE]`.
- `Số điện thoại` bị Shopee che (chỉ 100 giá trị khác nhau trên 5.000 đơn): không dùng làm khóa.

Số tổng hợp (để Claude và Gemini đối chiếu sau khi nạp file thật qua web):

| Chỉ số | Giá trị |
|---|---|
| Đơn | 5.000 (2.741 xong, 2.238 hủy = 44,8%, 21 đang giao hoặc đã giao) |
| Doanh thu đơn xong (`Tổng giá trị đơn hàng (VND)`) | 2.509.764.515 đ; giá trị đơn trung bình 915.638 đ, trung vị 665.640 đ |
| Giá trị đơn hủy | 3.244.909.930 đ (lớn hơn doanh thu đơn xong) |
| Ngày 11/11 | 2.897 đơn (58%); riêng khung 20 giờ 11/11: 1.403 dòng, hủy 781 |
| Tỉ lệ hủy theo ngày | 11/11: 51%; 10/11: 42%; ngày thường: 34% |
| Lý do hủy, nhóm "khách sửa đơn" (đổi đơn, voucher, sản phẩm, địa chỉ) | khoảng 1.100 dòng, gần một nửa số hủy; 29% đến 33% trong số đó mua lại đúng mã hàng sau khi hủy |
| Chưa thanh toán (Shopee tự hủy) | 410 dòng, chỉ 6% mua lại |
| Đổi ý; tìm thấy giá rẻ hơn | 157; 78 |
| Giao thất bại; người bán không trả lời | 78; 13 |
| Hủy rồi mua lại đúng mã hàng | 443 trên 2.267 dòng hủy (20%) |
| Hủy theo nhãn trong tên | KOL `[Võ Hà Linh x BlueStone]`: 1.049/1.847 (57%); `[LIVE]`: 190/485 (39%); còn lại 1.028/2.732 (38%) |
| Hủy theo sản phẩm (ví dụ) | Bếp từ đôi ICB-6920 78% (118/152); Nồi áp suất PCB-5648 67%; Máy xay BLB-5323 61%; Máy sấy tóc HDB-1827 25%; Máy đánh trứng HMB-6333S 28% |
| Hàng đặt trước | 730 đơn, hủy 50% (đơn thường 44%) |
| Trả hàng hoặc hoàn tiền | 82 đơn; theo mã: HDB-1846 5/24 (cỡ mẫu nhỏ), PCB-5760 4/50, BLB-5323 7/102, HMB-6333S [LIVE] 15/444 |
| Thời gian từ đặt tới bàn giao vận chuyển (`Thời gian giao hàng`) | trung vị 15,2 giờ, p90 40,5 giờ |
| Người mua (băm) | 4.050; 697 người có từ 2 đơn (phần lớn là hủy rồi đặt lại) |
| Mã máy | 5.046/5.064 dòng có mã máy, 91 mã; 15/17 sản phẩm trong kho đánh giá BlueStone (731 đánh giá Tiki) trùng mã máy |

Giới hạn đã biết (ghi vào giao diện và báo cáo, không giấu):
- `Thời gian hoàn thành đơn hàng` là lúc người mua xác nhận hoặc Shopee tự hoàn tất, không phải lúc giao tới tay. `Ngày giao hàng dự kiến` là hạn bàn giao. Vì vậy KHÔNG tính "giao trễ" từ file này.
- File kết thúc 19/11, trước hai phiên live BlueStone đã ghi (25/11), nên chưa đo được live kéo đơn.
- Đánh giá đang có là Tiki và TikTok, đơn là Shopee: khác kênh, không đối soát mã đơn được. Nối bằng mã máy chỉ là nối theo sản phẩm, không phải theo người mua.
- 19 ngày, có một ngày sale chiếm 58%: chưa đủ để dự báo nhu cầu theo ngày.

---

## 4. Phần B: dùng dữ liệu đơn hàng

### B1. Nạp đơn Shopee đầy đủ hơn (`src/lib/csv.js`, `src/components/data/ImportCsv.jsx`, `routes/api.js` `POST /import/orders`)

Hiện tại: `guessOrderMapping` đã nhận đúng 8 cột (`orderId`, `orderedAt`, `deliveredAt` = `Ngày giao hàng nội địa`, `amount`, `quantity`, `product`, `region`, `status`), và máy chủ BỎ đơn hủy.

Làm:
1. `ORDER_GUESS` thêm (cột Shopee trong ngoặc):
   - `sku` (`SKU sản phẩm`);
   - `cancelReason` (`Lý do hủy`);
   - `cancelledAt` (`Ngày hủy thành công`);
   - `returnStatus` (`Trạng thái Trả hàng/Hoàn tiền`);
   - `returnQty` (`Số lượng sản phẩm được hoàn trả`);
   - `carrier` (`Đơn Vị Vận Chuyển`);
   - `orderType` (`Loại đơn hàng`);
   - `shippedAt` (`Thời gian giao hàng`);
   - `completedAt` (`Thời gian hoàn thành đơn hàng`);
   - `unitPrice` (`Giá ưu đãi`, dự phòng `Giá gốc`);
   - `shopVoucher` (`Mã giảm giá của Shop`);
   - `buyer` (`Người Mua`).
   Thêm loại trừ để `deliveredAt` không ăn nhầm `Thời gian giao hàng`, và `amount` không ăn nhầm `Tổng số tiền được người bán trợ giá`. Viết test cho `guessOrderMapping` với đủ 61 cột ở mục 3: mỗi trường ra đúng một cột.
2. Trong trình duyệt: danh sách cột cấm (luật 0.2) bị bỏ khỏi từng dòng trước khi gửi, kể cả khi người dùng tự chọn nhầm cột. `buyer` gửi lên dạng chuỗi gốc, máy chủ băm ngay bằng `pseudoCustomerId('shopee', buyer)` và không lưu chuỗi gốc. Test: payload gửi đi không chứa khóa nào trong danh sách cấm.
3. Máy chủ:
   - Đơn không hủy: vào `transactions` như cũ, thêm các trường `sku`, `modelCode` (B2), `carrier`, `orderType`, `shippedAt`, `completedAt`, `returnStatus`, `returnQty`, `unitPrice`, `shopVoucher`, `buyerKey`, `listingTag` (`kol` khi tên có `[... x BlueStone]` dạng `[<tên> x <thương hiệu>]`, `live` khi có `[LIVE]`, còn lại null). Không đổi trường cũ.
   - Đơn hủy: vào collection mới `order_cancellations`, upsert theo `orderId`, cùng các trường trên cộng `cancelReason` (chuỗi gốc đã cắt tiền tố), `cancelGroup` (B3), `cancelledBy` (`buyer` | `system`), `cancelledAt`. Index `{ orderedAt: 1 }`, `{ modelCode: 1 }`.
   - Ghi `meta._id='last_import'` (A1). `invalidate(db)` như cũ.
   - Kết quả trả thêm `cancelled` (số đơn hủy đã lưu).
   - 5.064 dòng gửi 11 lượt 500 dòng (giới hạn đang có), thanh tiến độ đang có.
4. Kiểm sau khi người dùng nạp file thật (Claude làm): tổng đơn, số hủy, doanh thu khớp bảng ở mục 3.

### B2. Mã máy nối đơn với đánh giá (`services/product_group.js`)

- `modelCodeOf(name)`: tìm `[A-Z]{3}-?\d{4}[A-Z]?` (không phân biệt hoa thường) trong tên sản phẩm, trả dạng không gạch, viết hoa (`AFB5851`, `HMB6333S`); không thấy thì null. Test với 10 tên thật trong mục 3 và 5 tên không có mã.
- Gắn `modelCode` cho đánh giá lúc đọc (`context_compute.normalizeLabels`) và lúc ingest; không cần chạy lại dữ liệu cũ.
- Chỉ dùng cho shop có mã máy; không hard-code tên hay mã BlueStone (test grep như `pain_points`).

### B3. Phân tích hủy và trả hàng (`services/order_insights.js`, mới, hàm thuần)

Đầu vào: `transactions` và `order_cancellations` của kho, cùng `ctx.items` (đánh giá). Đầu ra cho `GET /api/orders/insights` (memo theo phiên bản dữ liệu như `/stats`):

1. `summary`: số đơn, xong, hủy, tỉ lệ hủy (Wilson 95%), doanh thu đơn xong, giá trị đơn trung bình và trung vị, giá trị đơn hủy, khoảng ngày.
2. `cancelGroups`: gom lý do thành 5 nhóm, mỗi nhóm có số dòng, tỉ lệ, và tỉ lệ "mua lại đúng mã hàng sau khi hủy" (cùng `buyerKey`, cùng `sku`, có đơn không hủy đặt sau):
   - `edit`: Thay đổi đơn hàng; voucher; sản phẩm; địa chỉ (cả câu tiếng Anh);
   - `unpaid`: Chưa được Thanh Toán; Thủ tục thanh toán quá rắc rối;
   - `lost`: Đổi ý; Tìm thấy giá rẻ hơn;
   - `delivery`: Giao hàng thất bại;
   - `service`: Người bán không trả lời;
   - `other`: còn lại.
   Bảng ánh xạ để trong code, test đủ 13 lý do ở mục 3.
3. `byModel`: theo `modelCode` (không có thì theo tên):
   - số dòng, tỉ lệ hủy (Wilson), nhóm lý do chính, tỉ lệ trả (Wilson), giá trị trung bình;
   - số đánh giá chê ở kho cùng mã máy, và "số lời chê trên 1.000 sản phẩm bán ra". Hai kênh khác nhau, nên đặt tên "ước lượng chéo kênh" và chỉ hiện khi đơn từ 50 và đánh giá từ 20.
   - Cờ `flag` khi tỉ lệ hủy (hay trả) của mã đó cao hơn phần còn lại của shop: dùng `statistics.js` (z hai tỉ lệ), p < 0,01 và cỡ mẫu từ 30, có hiệu chỉnh Benjamini–Hochberg trên mọi mã.
4. `byTag`: KOL, LIVE, thường (như bảng ở mục 3).
5. `saleDays`: ngày có số đơn gấp 3 lần trung vị các ngày; cho ngày đó: đơn theo giờ, hủy theo giờ, hủy chưa thanh toán theo giờ.
6. `handover`: thời gian từ đặt tới bàn giao vận chuyển (trung vị, p90) theo ngày thường và ngày sale. Không có "giao trễ" (giới hạn ở mục 3).

Test với file giả: biết trước đáp số, so từng con số.

### B4. Cảnh báo, kế hoạch xử lý, Quản gia (`alert_engine.js` hoặc mới `order_alerts.js`, `playbook_library.js`, `work_items.js`)

- Cảnh báo mới loại `orders` (id dạng `Orders|<nhóm>|<mã máy>|<ngày>`, theo quy ước id đang có):
  - mã máy có `flag` hủy cao;
  - mã máy có `flag` trả cao;
  - ngày sale có hủy chưa thanh toán từ 15% số đơn.
- Playbook mới, chỉ dùng số có trong dữ liệu:
  - `CANCEL_EDIT`: sửa trang sản phẩm trước ngày sale (phân loại rõ, voucher hiện sẵn trên trang, địa chỉ mặc định), kiểm lại sau ngày sale kế;
  - `CANCEL_UNPAID`: nhắn nhắc thanh toán trong 1 đến 2 giờ sau khi đặt ở khung giờ sale; giữ hàng cho đơn chờ thanh toán;
  - `CANCEL_LOST`: so giá với các kênh khác của chính shop và đối thủ cùng mã máy;
  - `CANCEL_SERVICE`: phân người trả lời tin nhắn trong giờ sale;
  - `RETURN_HIGH`: kiểm lô hàng và đối chiếu lời chê cùng mã máy (dẫn tới phân tích nguyên nhân L3).
- Đưa vào Việc hôm nay (`/inbox`) tối đa 2 mục đơn hàng. Bản tin sáng Zalo thêm 1 dòng khi có cảnh báo đơn mới.
- `value_summary.js`: khi kho có đơn, dùng giá trị đơn trung bình THEO MÃ MÁY thay cho trung bình chung khi tính tiền rủi ro.

### B5. Giao diện (`src/components/Analytics.jsx` thêm `?tab=orders`, hoặc trang con, theo DESIGN.md)

- Tab "Đơn hàng" trong Phân tích (chỉ hiện khi kho có đơn):
  - một câu tóm tắt, ví dụ "Tháng 11: 5.000 đơn Shopee, 45% bị hủy; gần một nửa số hủy là khách sửa đơn";
  - bảng theo mã máy: đơn, hủy, lý do chính, trả, lời chê cùng mã;
  - thanh ngang 5 nhóm lý do hủy;
  - biểu đồ đơn theo giờ của ngày sale lớn nhất;
  - phần "Số liệu kiểm định" giữ khoảng tin cậy và cỡ mẫu.
- Không donut, không đồng hồ đo, số kiểu Việt, ô trống "—".
- Chạy sloplint theo CLAUDE.md trước khi báo xong.

### B6. Kế hoạch ngày sale kế tiếp (12/12) (`order_insights.js` + một khối trong tab Đơn hàng)

- Từ ngày sale lớn nhất đã có:
  - phân bố đơn theo giờ (phần trăm, không phải số tuyệt đối);
  - 10 mã máy bán nhiều nhất và tỉ lệ hủy của chúng;
  - khung giờ hủy chưa thanh toán cao nhất.
- Hiện thành 3 việc chuẩn bị: người trực tin nhắn khung 20 đến 22 giờ, tồn kho 10 mã đầu, sửa trang các mã hủy cao. Ghi rõ "dựa trên một ngày sale (11/11)". Không đưa số đơn dự kiến tuyệt đối.

### B7. Mô hình nguy cơ hủy (tùy chọn, chỉ hiện nếu qua ngưỡng)

- Hồi quy logistic JS thuần (`services/cancel_model.js`), đặc trưng biết được lúc đặt đơn:
  - mã máy (one-hot cho 20 mã nhiều nhất, còn lại gộp), nhãn KOL/LIVE;
  - giờ đặt (6 khung), ngày sale hay không, hàng đặt trước;
  - có mã giảm giá shop, giá trị đơn (log), tỉnh (top 10 cộng khác).
  - Không dùng lý do hủy, ngày hủy, hãng vận chuyển (rò rỉ: hãng `Nhanh` trống hãng chỉ có ở đơn hủy).
- Chia theo thời gian: học trên đơn trước 12/11 00:00, kiểm trên đơn từ 12/11. Báo AUC, Brier, so với mức nền (tỉ lệ hủy trung bình). Ghi vào `GHI-CHEP-DO-LUONG.md` qua báo cáo.
- Chỉ hiện trên giao diện khi AUC kiểm từ 0,65 VÀ đơn kiểm từ 300. Khi hiện, chỉ hiện "yếu tố làm tăng nguy cơ hủy" (hệ số đã chuẩn hóa, 5 yếu tố lớn nhất, bằng chữ), không chấm điểm từng khách.

### B8. Live kéo đơn (chuẩn bị, chưa có dữ liệu)

- Khi kho có cả đơn và phiên live trùng khoảng ngày: so đơn trong giờ live với cùng giờ các ngày không live (cùng thứ trong tuần nếu đủ), và đơn của mã `[LIVE]`. Trả `liveUplift` trong `/orders/insights`, hiện ở báo cáo phiên live.
- Test bằng dữ liệu giả. Dữ liệu thật hiện chưa khớp ngày (file tới 19/11, live 25/11).

---

## 5. Việc của người (không phải Gemini)

1. Sau khi code xong và Claude kiểm, người dùng đăng nhập tài khoản BlueStone, vào Nguồn dữ liệu, tab Nạp file, chọn Đơn hàng, nguồn Shopee, nạp `BLUESTONE_T11.xlsx`. Claude đối chiếu số với mục 3.
2. Bật tự thu thập Tiki cho BlueStone với từ khóa `bluestone` (A4).
3. Xin BlueStone (theo thứ tự lợi ích):
   - file đánh giá Shopee từ Seller Centre (có mã đơn): nối được đánh giá với đơn, đánh giá thành "Đã mua thật", có mẫu số khiếu nại đúng kênh;
   - file đơn Shopee từ 20/11 tới nay (gồm ngày live 25/11): đo live kéo đơn;
   - file đơn tháng 8 đến 10: đủ dữ liệu để dự báo nhu cầu theo ngày;
   - đơn TikTok Shop, Lazada, Tiki nếu có.

---

## 6. Thứ tự làm và kiểm

1. A0, A1, A2, A3 (backend), test. Chạy `cd backend && npm test && npm run verify`.
2. A4, A5, test, `npm run lint`, `npm run build`.
3. B2, B1 (gồm test cột cấm), B3, test.
4. B4, B5, B6, test, sloplint.
5. B7 (nếu kịp), B8.
6. Mỗi bước ghi vào `BAO-CAO-DON-HANG.md`: file đã sửa, test thêm, kết quả lệnh (dán số thật), việc còn dở.

Claude sẽ kiểm khi nhận lại: diff từng file, không có cột thông tin khách nào trong payload, database hay log; `npm test`, `npm run verify`, lint, build; chạy lại số trên kho `_test` với file giả; sau khi nạp file thật thì đối chiếu mục 3.
