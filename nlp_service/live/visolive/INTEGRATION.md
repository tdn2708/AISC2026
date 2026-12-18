# ViSoLIVE trong AISC2026

Thư mục này lưu bộ bàn giao ViSoLIVE được gom vào dự án ngày 18/12/2026. Mã huấn luyện tại thư mục cha vẫn dùng cấu trúc checkpoint hiện có. Backend livestream tiếp tục dùng luật và mô hình tuyến tính.

## Đối chiếu

- `labels_live.json` có cùng nội dung và thứ tự nhãn với bản ở thư mục cha. Khác biệt tệp chỉ ở định dạng.
- `predict_live.py` bổ sung ONNX, lựa chọn ngưỡng raw/prod và bộ lọc bình luận rỗng, emoji, spam.
- `live_model.py` bổ sung đọc/ghi safetensors và xử lý encoder không có pooler.
- `export_onnx.py` cung cấp bước xuất FP32, INT8 và đối chiếu đầu ra.

Các số đo ngày 24/11/2026 nằm trong [ghi chép đo lường](../../../GHI-CHEP-DO-LUONG.md). Chênh lệch macro-F1 ý định có khoảng tin cậy chứa 0, còn chủ đề câu hỏi giảm trong phép so sánh đó. Việc gom thư mục không kích hoạt mô hình trong backend production.

## Chạy bản cục bộ

Từ gốc repo, cài `onnxruntime`, `tokenizers`, `numpy` và `huggingface_hub`, sau đó chạy

```powershell
python nlp_service/live/visolive/predict_live.py --model nlp_service/live/visolive --backend onnx --nganh quan_ao "chốt mã 5 size M"
```

Git lưu mã, metadata, tokenizer và bảng SHA-256 trong `model-manifest.json`. Trọng số `.onnx`, `.pt`, `.safetensors` được giữ cục bộ và bỏ qua bởi Git theo cách quản lý mô hình của dự án. Bộ bàn giao ghi nguồn `LDS-CustomerRadar/ViSoLIVE`. Metadata tải encoder ghi revision `1d96eb91aeb34b17ea05323f18ec917010dcb689`.

Khi clone trên máy khác, tải checkpoint từ kho Hugging Face với quyền truy cập phù hợp. Đối chiếu hash trước khi sử dụng. Nếu kho không có các tệp ONNX khớp bảng hash, chạy `export_onnx.py` để tạo lại từ checkpoint và đánh giá lại bản xuất. Lần gom thư mục này không kiểm tra lại nội dung kho Hugging Face từ xa.

## Kiểm tra khi di chuyển

Toàn bộ tệp được đối chiếu SHA-256 trước và sau khi chuyển. Sáu đầu vào thử bao gồm đặt hàng, hỏi tồn kho, phàn nàn, chuỗi rỗng, emoji và spam được chạy với ONNX INT8 trước và sau khi chuyển.

Đây là kiểm tra hoạt động và tính nhất quán khi chuyển thư mục. Điểm F1 lịch sử chưa được chạy lại. Câu thử “giao hàng chậm quá” được nhận diện COMPLAINT nhưng aspect trả HOST_STREAM, cho thấy vẫn có lỗi phân loại chủ đề.
