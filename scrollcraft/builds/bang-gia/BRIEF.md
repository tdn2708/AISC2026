# Bảng giá (`/bang-gia`), Customer Radar

Self-authored under explicit creative delegation. Người dùng (2026-11-24) chỉ nói: "build cho ta thêm 1 trang kiểu nâng cấp các gói á, gói dùng thử, các gói nâng cấp xịn hơn sẽ mở khóa các tính năng xịn hơn như live, bot quản gia,.... yêu cầu có animation để nhìn trông nó bắt mắt và chuyên nghiệp hơn". Mọi câu trả lời dưới đây là quyết định của Claude, không phải lời người dùng.

## Tám câu hỏi

1. **Vibe:** bậc thang, mở khóa, rõ giá, không ép mua. Tham chiếu: bảng tầng của thang máy (mỗi tầng một nút), ổ khóa bấm số, bảng giá dán ở quầy cà phê.
2. **Hành trình:** thấy ba bậc giá đứng cạnh nhau, lên từng bậc thấy tính năng nào mở thêm (bằng ảnh chụp app thật), so cả bảng, đọc ba câu hỏi, chọn gói.
3. **Năng lượng:** êm ở hero, mạnh nhất ở đoạn ghim mở khóa, dịu lại ở bảng so sánh và câu hỏi, chắc chắn ở màn chọn.
4. **Cảm giác:** xem trước rồi chọn, không bị bán ép. Khoảnh khắc nhớ là đoạn ghim mở khóa.
5. **Điều chưa trang nào làm:** cuộn tới đâu, ổ khóa của tính năng ở bậc đó bật mở tới đó, và ảnh app thật của tính năng ấy lau vào khung.
6. **Mức xa premium-minimal:** ở trong hệ "Sổ kiểm chứng" đã khóa (DESIGN.md); không đổi màu, phông, token.
7. **Một thế giới hay nhiều cảnh:** nhiều cảnh, cắt theo nền.
8. **Tài liệu có sẵn:** ảnh chụp app thật (Việc hôm nay, trang Quản gia, bàn điều khiển live), giá dự kiến trong `src/lib/plans.js`. Không có khách trả tiền, không trích dẫn, không logo: trang không có số liệu khách hàng nào.

## Hành trình

1. Nhận ra: ba bậc giá, bậc cao nhất là live.
2. Hiểu: mỗi bậc mở thêm gì (ghim, ba nấc).
3. Đối chiếu: bảng so sánh đầy đủ.
4. Yên tâm: giá dự kiến, chưa thu tiền; giữ chỗ là gì.
5. Cam kết: chọn gói (dùng thử, hoặc giữ chỗ gói cao hơn khi đã đăng nhập).

## Đường cảm giác

| Nhịp | Cảm giác | Cái gây ra nó |
|---|---|---|
| Hero (flow) | tò mò | ba cột giá mọc lên lần lượt như bậc thang, bấm cột nào nhảy tới bậc đó |
| Mở khóa (pin 3,6 vh, đỉnh) | thỏa mãn, "à ra vậy" | thanh dọc đầy dần, ổ khóa từng tính năng lật mở, ảnh app thật lau vào |
| So sánh (in-stagger) | chắc chắn | từng hàng hiện nối nhau, dấu tích theo cột |
| Câu hỏi (details) | yên tâm | ba câu mở bằng tay, câu đầu nói thẳng chưa thu tiền |
| Chọn gói (tĩnh) | quyết định | ba thẻ đứng yên, thẻ live nền mực, một nút mỗi thẻ |

**Đỉnh:** "Kéo xuống tới đâu thì gói mở khóa tới đó, có ảnh app thật luôn." Nằm ở nhịp Mở khóa, nhịp dài nhất (3,6 vh).

**Câu kể lại:** "Đó là trang mà kéo xuống thì thấy từng gói mở khóa thêm cái gì trong app."

**Khoảng lặng có chủ ý:** khoảng trống lớn giữa Câu hỏi và Chọn gói, để màn chọn đứng riêng.

## Ngữ pháp và chữ ký

- Ngữ pháp mới "Bậc thang mở khóa": bậc giá tăng dần là xương sống; một cảnh ghim duy nhất; cấm video, cấm bộ đếm đếm lên, cấm số khách hay lời chứng thực.
- Chữ ký: rãnh mở khóa (`.pg-rail`) chia thanh cuộn của cảnh ghim thành ba phần, mỗi phần lật ổ khóa của ba tính năng và lau ảnh app thật vào khung; bấm một điểm trên rãnh cuộn tới đúng bậc đó.
- Giảm chuyển động: ba bậc xếp tĩnh, mọi tính năng và ảnh hiện sẵn.

## Bản 2 (2026-11-24 tối)

Người dùng: "Hoàn thiện và upgrade trang bảng giá cho nó trông xịn xò và chuyên nghiệp hơn đi, hiệu ứng chuyển cảnh cũng mượt mà hơn một tí. Trang hiện tại đang lỗi khá nhiều và nhìn nó trông quá đơn giản."

Lỗi tìm thấy ở bản 1 (chụp theo nấc cuộn): giá "199.000 đ" và "499.000 đ" tràn khỏi bậc ở 1440; bậc "0" bị tách "đ" xuống dòng; cảnh ghim đổi bậc bằng cách dựng lại khung nên ảnh và chữ nhảy cụt, kéo ngược cũng nhảy; ảnh gói Dùng thử là dải dẹt chữ quá nhỏ; neo "Mỗi gói mở gì" dừng ở mép cảnh ghim nên mọi ổ khóa còn đóng; giá trong bảng so sánh trên điện thoại rớt "đ" xuống dòng.

Đổi ở bản 2:
- Hero ba lớp sâu (tiêu chuẩn hero-depth): ảnh Tổng quan lùi phía sau (mờ dần, trôi chậm), bậc thang giá ở giữa, khối số liệu live trên kính nổi phía trước (trôi nhanh); cả cụm nghiêng tối đa 2,5 độ theo chuột; lớp không khí của hệ phía sau trang.
- Đỉnh: một giá trị tiến độ làm mượt theo thời gian (120 ms) ghi thẳng vào biến CSS. Rãnh chạy dọc ba nhóm, chạm tới đâu ổ khóa (vẽ một nét, quai bật lên) mở tới đó kèm vệt sáng quét qua dòng; bộ ba ảnh app thật xếp chồng, gói đang xem lên trước, gói đã qua chìm xuống phía sau. Kéo ngược chạy ngược lại, không có khung nào dựng lại.
- So sánh: cột Shop có live là một dải nền mực; giá không lặp ở bảng (đã nói ở hero, cảnh ghim và thẻ).
- Chọn gói: ba thẻ hiện nối nhau, mỗi thẻ hai ý (bảng so sánh ngay trên đã đủ chi tiết), để mỗi màn dưới 80 chữ.

Đường cảm giác giữ nguyên; đỉnh vẫn ở cảnh ghim (3,4 vh, dài nhất trang).
