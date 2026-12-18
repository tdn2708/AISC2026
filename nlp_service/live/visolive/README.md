---
language: vi
library_name: transformers
base_model: uitnlp/visobert
tags: [vietnamese, livestream, intent-classification, aspect-based-sentiment, multi-task, onnx]
---

# Customer Radar — bình luận livestream bán hàng (ViSoBERT đa nhiệm)

Đọc một bình luận trong livestream bán hàng tiếng Việt và dự đoán 4 đầu ra:

| Đầu ra | Giá trị |
|---|---|
| `intent` | `ORDER`, `QUESTION`, `REQUEST`, `NEGOTIATE`, `COMPLAINT`, `PRAISE`, `GIVEAWAY`, `SOCIAL`, `OTHER` |
| `aspects` (đa nhãn) | `PRICE`, `PROMOTION`, `SIZE_FIT`, `VARIANT`, `SPEC_MATERIAL`, `USAGE`, `STOCK`, `SHIPPING`, `ORDER_PROCESS`, `QUALITY_TRUST`, `HOST_STREAM` |
| `sentiment` | `POS` / `NEU` / `NEG` |
| `needs_reply` | `1` nếu người bán nên trả lời, `0` nếu không |

Đầu vào: `[nganh] bình luận`, với `nganh` ∈ `gia_dung`, `quan_ao`, `cong_nghe` (chỉ 3 ngành này).

## Kết quả (tập test giữ riêng, chia theo phiên live, trung bình 3 seed)

Kết quả lần chạy Kaggle 18/11/2026 (ViSoBERT, trung bình 3 seed; test 1.345 câu / 35 phiên, không phiên nào trùng train/dev).

| Chỉ số | ViSoBERT fine-tune | Luật từ khoá cũ |
|---|---|---|
| Intent macro-F1 | **0,577** | 0,228 |
| Intent accuracy | 0,839 | |
| Aspects micro-F1 / macro-F1 | 0,690 / 0,391 | |
| Sentiment macro-F1 | 0,743 | |
| Needs_reply F1 | 0,946 | |

F1 theo intent: `ORDER` 0,92 · `QUESTION` 0,89 · `SOCIAL` 0,80 · `PRAISE` 0,76 · `REQUEST` 0,74 · `OTHER` 0,51 · `COMPLAINT` 0,47 · `NEGOTIATE` 0,11 · `GIVEAWAY` 0,00 (`NEGOTIATE`/`GIVEAWAY` chỉ 8 và 4 câu test).

Checkpoint bàn giao là **seed 42**: intent macro-F1 0,577 (KTC 95% theo phiên 0,524–0,660), accuracy 0,838, aspects 0,679 / 0,384, sentiment 0,734, needs_reply 0,947.

## Hiệu năng ONNX & Lượng tử hoá INT8 (CPU)

Kho đã bao gồm bản export gộp toàn bộ encoder + 4 heads vào 1 graph duy nhất tại `onnx/model.onnx` (FP32) và `onnx/model_int8.onnx` (Dynamic INT8 trên encoder, giữ 4 heads ở FP32):

| Phiên bản | Kích thước | Thời gian load | 1 câu (CPU) | Batch-32 (CPU) | Đồng thuận nhãn vs PyTorch (30 câu) |
|---|---:|---:|---:|---:|---|
| PyTorch FP32 | 370,0 MB | ~11,0 s | 84,0 ms (11,9/s) | 516,1 ms (62,0/s) | Tham chiếu |
| ONNX FP32 (`onnx/model.onnx`) | 370,2 MB | 1,19 s | 28,8 ms (34,7/s) | 399,2 ms (80,2/s) | 100% cả 4 đầu (sai số logit ≤ 5e-6) |
| **ONNX INT8 (`onnx/model_int8.onnx`)** | **127,4 MB** | **0,64 s** | **15,9 ms (62,8/s)** | **275,0 ms (116,3/s)** | **100% Intent / Sentiment / Needs_reply · 99,4% Aspects** |

## Cách dùng

### 1. Chạy siêu nhẹ bằng ONNX Runtime (khuyên dùng cho Production CPU — không cần PyTorch)

```bash
pip install onnxruntime tokenizers numpy huggingface_hub
```

```python
from predict_live import LivePredictor

# Tự động chọn onnx/model_int8.onnx nếu có, fallback sang PyTorch nếu không
p = LivePredictor("LDS-CustomerRadar/ViSoLIVE")  # hoặc đường dẫn thư mục local
res = p.predict([
    ("quan_ao", "chốt mã 5 size M"),
    ("cong_nghe", "s23 ultra còn ko shop"),
])
print(res)
```

Mỗi phần tử trả về gồm:
- `nganh`, `text`
- `intent`, `p_intent`
- `aspects`, `p_aspects` (xác suất đầy đủ cả 11 aspect)
- `sentiment`, `p_sentiment`
- `needs_reply`, `p_needs_reply`
- `guardrail` (`None`, `"empty"`, `"emoji_only"`, hoặc `"spam"`)

### 2. Chạy bằng PyTorch / Tái lập đúng ngưỡng benchmark gốc (seed 42)

```bash
pip install torch "transformers>=5" huggingface_hub safetensors sentencepiece protobuf
```

```python
from predict_live import LivePredictor

# Dùng threshold_profile="raw" và use_guardrails=False để khớp 100% số đo seed 42 gốc
p = LivePredictor(
    "LDS-CustomerRadar/ViSoLIVE",
    backend="torch",
    threshold_profile="raw",
    use_guardrails=False,
)
```

### 3. Chạy qua CLI & Export lại ONNX

```bash
# Dự đoán 1 câu (mặc định auto -> ONNX INT8 + guardrail + ngưỡng prod)
python predict_live.py --model . --nganh quan_ao "chốt mã 5 size M"

# Dự đoán file JSONL
python predict_live.py --model . --file binh_luan.jsonl > ket_qua.jsonl

# Export lại ONNX FP32 + INT8 + heads.safetensors và chạy benchmark kiểm chứng
python export_onnx.py --model .
```

## Dữ liệu và giới hạn

- Huấn luyện trên 15.000 bình luận livestream YouTube/TikTok đã gán nhãn (2 người gán độc lập + kiểm chứng).
  Người gán là mô hình ngôn ngữ, đã có người thật kiểm toàn bộ.
- Lớp hiếm (`NEGOTIATE`, `GIVEAWAY`) và aspect `PROMOTION`, `USAGE`, `SHIPPING`, `QUALITY_TRUST` gần như chưa học được.
- `meta.json` giữ nguyên `nguong_aspects` gốc (cho `threshold_profile="raw"`) và bổ sung `nguong_aspects_prod` (hiệu chỉnh cho `threshold_profile="prod"`, mặc định) nhằm giảm dương tính giả ở các ngưỡng chạm sàn `0.15` và tránh cắt sót `SIZE_FIT` ở ngưỡng `0.80`.

## Giấy phép

Mô hình nền ViSoBERT (`uitnlp/visobert`, Nguyen và cs., EMNLP 2023) mặc định chỉ cấp cho nghiên cứu;
nhóm đã xin phép tác giả. Khi dùng phải trích dẫn bài báo ViSoBERT.
