# Sổ rà soát Customer Radar

**Ngày 08/12/2026 · Nhánh `giao-dien-kinh` · HEAD lúc bắt đầu `5492f14`.** Báo cáo dựa trên cây làm việc trên máy, bao gồm các sửa đổi chưa commit. Điểm còn thiếu trước khi báo cáo chất lượng ViSoBERT v5 là kích thước bộ test do người gán nhãn.

## Kết quả ảnh hưởng trực tiếp đến shop

| Phát hiện | Đã sửa và kiểm chứng |
|---|---|
| Nạp lại một mã đơn sau khi hủy có thể khiến báo cáo tính hai đơn. Sổ giao dịch giữ bản đang xử lý, sổ hủy giữ bản đã hủy. | Áp dụng quy tắc chủ dự án chọn. Khi hai sổ cùng có mã đơn trong một kho, báo cáo tính một đơn đã hủy. Bản đang xử lý được loại khỏi mẫu số giao dịch, phân tích mua lại và thống kê live. Các bản lịch sử vẫn tra được trong nguồn. Bộ test API kiểm đúng 120 đơn, trong đó 50 đơn hủy, ngay cả khi thêm một bản đang xử lý trùng mã. [Phân tích đơn](backend/services/order_insights.js) · [Ngữ cảnh Tổng quan](backend/services/analysis_context.js) · [Báo cáo live](backend/services/live/report.js) |
| Nạp file trên 500 dòng có thể mất sản phẩm của một đơn. Giao diện cắt theo số dòng, còn API thay toàn bộ danh sách sản phẩm của mã đơn ở mỗi lần ghi. | Giao diện gom tất cả các dòng cùng mã, kể cả dòng nằm cách xa nhau, rồi mới chia lượt gửi, tối đa 500 dòng/lượt. Một đơn vượt 500 dòng hoặc file đơn vượt 20.000 dòng sẽ báo lỗi trước khi ghi. Đã kiểm file 501 dòng có cùng đơn ở dòng đầu và cuối. [Chia lô](src/lib/csv.js) · [Luồng nạp file](src/components/data/ImportCsv.jsx) |
| Dấu phẩy nằm trong tên cột có ngoặc kép có thể làm đọc sai cả file phân cách bằng dấu chấm phẩy. Ngày `31/02/2026` từng tự chuyển thành 03/03. | Trình đọc CSV đếm dấu phân cách bên ngoài ngoặc kép. Hàm đọc ngày kiểm số ngày thực tế của tháng, gồm cả năm nhuận. Ngày sai trả về `null` để luồng nhập áp dụng cách xử lý ngày thiếu. [Bộ đọc CSV](src/lib/csv.js) |

## Dữ liệu huấn luyện và Kaggle

| Phát hiện | Đã sửa và kiểm chứng |
|---|---|
| Lọc nhãn máy của tập mù bằng ID có tiền tố kho, trong khi trang duyệt và file đầu vào dùng ID gốc. | Giữ hai giá trị riêng. Khóa ghép dùng để nối dữ liệu, ID gốc dùng để xác định mẫu mù cho nhãn thầy và Claude. Đối chiếu 5.477 dòng đầu vào trên máy, hai cách băm cho kết quả khác nhau ở 1.394 dòng trước các bộ lọc khác. Số này chưa cho biết bao nhiêu dòng từng được huấn luyện. [Xuất tập v5](backend/scripts/export_training_data.js) |
| Nhãn thầy nhập tập trung có thể mất liên kết với phản hồi ở kho shop. Hai kho trùng ID cũng có thể ghi đè nhãn hoặc bị bỏ qua khi tiếp tục notebook. | Notebook và lệnh nhập phân biệt cặp kho nguồn và ID. Khi xuất train, mã ghép nhãn theo kho nguồn, hỗ trợ nhãn cũ thiếu tên kho bằng kho đang đọc. Đã thử hai kho giả có cùng ID, nhập cùng file hai lần và nhận đúng hai câu với hai nhãn riêng. Tệp đầu vào hiện tại có hai kho và không có ID trùng giữa kho. [Nhập nhãn](backend/scripts/teacher_io.js) · [Sinh notebook](kaggle/make_notebooks.py) |
| Một câu trả lời JSON của thầy có đúng cú pháp nhưng sai kiểu trong `issues` hoặc `root_causes` có thể làm dừng cả lượt GPU. | Bộ đọc trả kết quả không hợp lệ cho dòng sai dạng. Đã chạy trực tiếp mã trong notebook với năm đầu ra sai dạng, một đầu ra hợp lệ và một lần tiếp tục giữa hai kho. [Notebook thầy](kaggle/01_teacher_qwen3.ipynb) |
| File train từng che email ở trường `input` nhưng chép nguyên văn bản nguồn vào `text`. File gold cũng chép nguyên trường cũ. | Che thông tin cá nhân ngay khi xuất văn bản train và gold, kể cả với bản ghi cũ. Ca hồi quy dùng email giả kiểm cả hai đường xuất. Các file đã xuất trước ngày rà soát cần xuất lại trước khi chia sẻ. [Xuất train](backend/scripts/export_training_data.js) · [Xuất gold](backend/services/insights.js) |

Khi xuất v5 từ nhiều kho, truyền cùng danh sách kho nguồn vào `teacher_io.js export --dbs=...` và `export_training_data.js --dbs=...`. Nếu nhập nhãn vào một kho tập trung bằng `teacher_io.js import ... --db=...`, danh sách cho bước xuất train cũng cần chứa kho tập trung đó. Lệnh nhập tạo chỉ mục duy nhất cho cặp `sourceDb` và `feedbackId`. Nếu một cơ sở dữ liệu cũ đã trùng chính cặp này, MongoDB sẽ yêu cầu xử lý bản trùng trước khi nhập.

## Phần còn mở

- **Vận hành đơn hàng.** Bàn giao cũ còn yêu cầu kiểm dữ liệu đơn thật trên tài khoản BlueStone, xác minh tự thu thập Tiki và bổ sung đánh giá Shopee có mã đơn. Phân tích tác động live cần file đơn phủ ngày live. Dự báo dài hạn cần dữ liệu nhiều tháng. Trạng thái thực hiện trên hệ thống thật cần được xác nhận. [Bàn giao đơn hàng](docs/archive/BAO-CAO-DON-HANG.md)
- **Hoàn tất mô hình.** Cần xác nhận bộ nhãn hiện hành gồm 19 mã L3, hoàn tất kiểm độ đồng thuận trên phần hai người gán nhãn, chạy nhãn thầy, huấn luyện, hiệu chỉnh và đánh giá v5 rồi triển khai checkpoint đã kiểm chứng. Hướng dẫn và mốc dữ liệu mới nhất nằm trong [kế hoạch mô hình](KE-HOACH-MO-HINH-NGUYEN-NHAN.md) và [hướng dẫn Kaggle](kaggle/README.md).
- **Bộ test v5 còn thiếu 192 câu so với mục tiêu 200.** Đếm trực tiếp bản `gold_human.jsonl` hiện có trên máy được 667 câu người gán nhãn, chia 617 train, 42 dev và 8 test thuộc 3 sản phẩm. Cần bổ sung nhãn người cho các sản phẩm thuộc phần test theo quy tắc chia đã chốt. Sáu ca kiểm bộ giải mã trong bảng dưới chỉ đo sự nhất quán giữa các bản triển khai. [Kế hoạch và tiêu chí đánh giá](KE-HOACH-MO-HINH-NGUYEN-NHAN.md)
- **Giới hạn xác minh.** Các lần kiểm dùng dữ liệu giả, dữ liệu mô phỏng và file cục bộ. Lượt rà này chưa chạy huấn luyện GPU, nhập vào Atlas, gửi tin Zalo, kết nối live thật hoặc kiểm tra giao diện trên bản triển khai. Chưa đo ảnh hưởng của bản sửa lên điểm F1 hoặc dữ liệu vận hành.

## Bản đồ repo và phạm vi đọc

Ngày 08/12/2026 đã gom bốn tài liệu triển khai cũ vào `docs/archive/`, gồm kế hoạch độ tin và đơn hàng, hai báo cáo thực hiện, cùng prompt giao việc mô hình. Các bước vận hành còn mở được ghi ở mục trên. Kế hoạch giao diện tiếp tục theo dõi các mục demo và kiểm mù đang chờ. `DESIGN.md`, tài liệu kiến trúc, số đo và kịch bản demo phục vụ công việc hiện tại.

| Khu vực | Luồng chính |
|---|---|
| `src/`, `public/`, `scrollcraft/` | React và Vite. Tuyến trang bắt đầu ở `src/App.jsx`. Hook lấy dữ liệu, `src/lib` xử lý kho đang chọn, nhập file, báo cáo và suy luận trên trình duyệt. |
| `backend/server.js`, `backend/routes/` | Express khởi tạo MongoDB, xác định phiên và kho của shop, rồi chuyển yêu cầu đến API dữ liệu, quản trị, thanh toán, live và quản gia. |
| `backend/services/` | Chuẩn hóa và che dữ liệu, gán nhãn, tính trọng số tin cậy, lập ngữ cảnh theo kho, tạo cảnh báo và khuyến nghị. Các thư mục `live/` và `butler/` phụ trách luồng thời gian thực và theo dõi công việc. |
| `backend/data/`, `evaluation/`, `scripts/`, `test/` trong backend | Sinh dữ liệu mô phỏng, đối chiếu mô hình, nhập và xuất dữ liệu, chạy hồi quy. Lệnh `npm run eval` của backend ghi vào `backend/evaluation/results.json`, file này đã có sửa đổi trước lượt rà soát. |
| `nlp_service/`, `kaggle/`, `livestream_labeling/` | Dịch vụ ViSoBERT, huấn luyện, hiệu chỉnh, xuất ONNX, notebook mô hình thầy và bộ gán nhãn ý định live. |

Đã kiểm kê 763 tệp do Git quản lý hoặc chưa bị bỏ qua khi bắt đầu. Kiểm tra tĩnh bao phủ 284 tệp JavaScript/JSX, 26 tệp Python, 25 ô mã trong 4 notebook, cấu hình JSON, tham chiếu import tương đối và liên kết Markdown nội bộ. Đã rà các tuyến HTTP khai báo trực tiếp, đối chiếu các điểm gọi phía web và đọc sâu các luồng có phát hiện trong hai bảng trên. Thư viện cài sẵn, bản build, môi trường ảo, trọng số mô hình và dữ liệu thô được tách khỏi số tệp mã. Đây là phạm vi quét toàn cây kết hợp đọc sâu theo luồng.

## Kiểm chứng trên máy

| Phép kiểm | Kết quả |
|---|---|
| Trong `backend/`, chạy `npm test` | 290 đạt, 0 lỗi |
| Trong `backend/`, chạy `npm run check` | 33 yêu cầu đạt |
| Trong `backend/`, chạy `npm run verify` | Bắt 6/6 sự cố bắt buộc, tỉ lệ loại nhầm nền 0,0% trên bộ mô phỏng của lần chạy |
| Tại gốc, chạy `node --test src/lib/ledgerRun.test.mjs` | 14/14 đạt |
| Chạy `nlp_service/test_decode_parity.py` bằng Python của dự án | 6/6 ca khớp giữa mô hình Python, API giải thích và JavaScript |
| Tại gốc, chạy `npm run lint` và build Vite vào thư mục tạm | Lint qua với 43 cảnh báo. Build thành công, Vite cảnh báo có gói sau thu gọn vượt 500 kB. |
