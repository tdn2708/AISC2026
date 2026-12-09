> Lưu trữ ngày 08/12/2026. Phần triển khai mã đã hoàn tất. Đường dẫn mã và lệnh bên dưới tính từ gốc repo. Trạng thái hiện tại và việc còn mở nằm trong [CODEX.md](../../CODEX.md). Một số lệnh bàn giao cũ đã thay đổi. Xem [kế hoạch mô hình](../../KE-HOACH-MO-HINH-NGUYEN-NHAN.md) và [hướng dẫn Kaggle](../../kaggle/README.md) để dùng quy trình hiện tại.

Bạn là kỹ sư thực hiện trong repo Customer Radar (d:\03-DuAn\AISC2026).

VIỆC
Làm phần mã của kế hoạch KE-HOACH-MO-HINH-NGUYEN-NHAN.md: thêm nguyên nhân gốc rễ cấp 3 (rootCauses) cho đồ gia dụng, công cụ gán bộ nhãn người (gold), nhãn thầy L3, huấn luyện ViSoBERT v5, thứ tự gán nhãn mô hình trước LLM sau, và giao diện phân tích nguyên nhân theo L3. Trọng tâm là sản phẩm của shop BlueStone.

LÀM THEO THỨ TỰ
1. Đọc GEMINI.md, CLAUDE.md, KIEN-TRUC-CHI-TIET.md, rồi đọc HẾT KE-HOACH-MO-HINH-NGUYEN-NHAN.md, rồi nlp_service/README.md và kaggle/README.md. Việc giao diện: đọc DESIGN.md.
2. Làm giai đoạn G0, rồi G1. Sau mỗi giai đoạn chạy: cd backend && npm test && npm run verify; ở gốc repo: npx oxlint && npx vite build. Ghi kết quả thật vào BAO-CAO-MO-HINH.md.
3. Làm phần mã của G3 và G4 (prompt thầy, teacher_io.js, make_notebooks.py, export_training_data.js, train.py, visobert_model.py, service.py, visobertBrowser.js, test so khớp giải mã). Không chạy Kaggle, không tải mô hình lên Hugging Face: ghi lại lệnh để người chạy.
4. Làm phần mã của G5 (visobert_client.js, label_cascade, ai_analyzer) với dịch vụ suy luận tắt mặc định; và G6 (giao diện, playbook). Không tạo dịch vụ ngoài.
5. Dừng ở các bước ghi "Người" trong mục 4 của kế hoạch; ghi rõ người cần làm gì vào BAO-CAO-MO-HINH.md.

LUẬT KHÔNG ĐƯỢC PHÁ
- Không commit, không push, không sửa .env, không in khóa hay chuỗi kết nối.
- Chỉ chạy backend trên kho _test (MONGODB_DB=customer_radar_ui_test, MONGODB_REAL_DB=customer_radar_ui_test_real, AUTO_COLLECT=0). Không ghi vào database prod, không gọi API prod.
- Không gán nhãn hàng loạt bằng Gemini (hạn mức dùng chung với prod): thử tối đa 20 câu mỗi lần.
- Không đổi khóa nhóm (L1) và nguyên nhân (L2) đang có; trường mới đều tùy chọn.
- Chống rò rỉ: chia gold theo sản phẩm, loại câu gần trùng với gold test khỏi train, không viết dữ liệu nhắm vào câu test đang sai, không sinh dữ liệu tổng hợp từ mẫu viết tay.
- Ba chỗ giải mã (visobert_model.py decode, service.py /explain, src/lib/visobertBrowser.js decodeOne) đổi cùng lúc, có test so khớp.
- Báo số trung thực, ghi rõ câu nào nhãn người, câu nào nhãn máy.
