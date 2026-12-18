"""
Dự đoán nhãn cho bình luận livestream bằng mô hình đã fine-tune (ViSoBERT đa nhiệm).

Hỗ trợ cả 2 backend:
  - ONNX Runtime (`backend="onnx"`, tự động dùng nếu có `onnx/model_int8.onnx` hoặc `onnx/model.onnx`):
    không cần PyTorch / Transformers khi chạy, khởi động < 1 giây, nhanh hơn trên CPU.
  - PyTorch (`backend="torch"`): chạy trực tiếp từ `encoder/` + `heads.safetensors` / `heads.pt`.

Ví dụ CLI:
    # một câu (tự động chọn ONNX nếu đã export)
    python predict_live.py --model . --nganh quan_ao "chốt mã 5 size M"
    # ép dùng PyTorch hoặc so sánh ngưỡng raw (seed 42 gốc)
    python predict_live.py --model . --backend torch --threshold-profile raw --nganh cong_nghe "s23 ultra còn ko shop"
    # từ Hugging Face (kho riêng tư cần đăng nhập: hf auth login)
    python predict_live.py --model LDS-CustomerRadar/ViSoLIVE --nganh cong_nghe "s23 ultra còn ko shop"
    # nhiều câu: file JSONL mỗi dòng {"nganh": "...", "text": "..."}
    python predict_live.py --model . --file binh_luan.jsonl > ket_qua.jsonl

Dùng trong code:
    from predict_live import LivePredictor
    p = LivePredictor("LDS-CustomerRadar/ViSoLIVE")   # hoặc đường dẫn thư mục local
    p.predict([("quan_ao", "chốt mã 5 size M")])
"""
import argparse
import json
import re
import sys
import warnings
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

NGANH = ("gia_dung", "quan_ao", "cong_nghe")

# Bộ lọc guardrail nhẹ cho các ca biên dễ gây nhiễu trên livestream
_RE_HAS_ALNUM = re.compile(r"[^\W_]", re.UNICODE)
_RE_SPAM_KEYWORDS = re.compile(
    r"(?i)(việc\s*làm\s*tại\s*nhà|tuyển\s*(ctv|cộng\s*tác\s*viên|dụng)|"
    r"kiếm\s*tiền\s*(online|tại\s*nhà)|thu\s*nhập\s*\d|vay\s*tiền\s*nhanh|"
    r"nhận\s*lộc|tặng\s*lộc|bấm\s*vào\s*link\s*bio|tăng\s*follow|tăng\s*tương\s*tác)"
)
_RE_PHONE_ZALO = re.compile(r"(?i)(zalo|zl|tele|telegram|ib\s*zl)\D{0,8}0\d{8,9}")

_POS_PRAISE_EMOJIS = set("👍👏🔥💯🙌🎉🥳⭐🌟👌💪")
_POS_SOCIAL_EMOJIS = set("❤♥💕💖💗💘💝💞💓💟😍🥰😘😊😁😄😃😀🤩🤗🫶🫰💐🌹")
_NEG_EMOJIS = set("😭😢😡🤬👎💔😤😒😠😞😔😣😖😫😩🤮🤢")


def _softmax_np(x: np.ndarray) -> np.ndarray:
    x = x - np.max(x, axis=-1, keepdims=True)
    e = np.exp(x)
    return e / np.sum(e, axis=-1, keepdims=True)


def _sigmoid_np(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -60.0, 60.0)))


def _resolve(model) -> Path:
    p = Path(model)
    if (p / "meta.json").exists():
        return p
    from huggingface_hub import snapshot_download  # chỉ cần khi tải từ Hugging Face
    return Path(snapshot_download(repo_id=str(model)))


def _check_guardrail(nganh: str, raw_text, aspect_names: list[str]):
    """Trả về dict kết quả nếu rơi vào guardrail (empty / emoji_only / spam), ngược lại trả None."""
    text = "" if raw_text is None else str(raw_text).strip()
    zero_aspects = {a: 0.0 for a in aspect_names}

    if not text:
        return {
            "nganh": nganh, "text": text,
            "intent": "OTHER", "p_intent": 1.0,
            "aspects": [], "p_aspects": zero_aspects,
            "sentiment": "NEU", "p_sentiment": 1.0,
            "needs_reply": 0, "p_needs_reply": 0.0,
            "guardrail": "empty",
        }

    # Bình luận chỉ gồm emoji / dấu câu (không có chữ cái hay chữ số)
    # Ngăn lỗi mô hình nhận nhầm chuỗi emoji như "❤️❤️❤️" thành ORDER (p=0.996)
    if not _RE_HAS_ALNUM.search(text):
        chars = set(text)
        if chars & _NEG_EMOJIS:
            intent, sent = "OTHER", "NEG"
        elif chars & _POS_PRAISE_EMOJIS:
            intent, sent = "PRAISE", "POS"
        elif chars & _POS_SOCIAL_EMOJIS:
            intent, sent = "SOCIAL", "POS"
        else:
            intent, sent = "OTHER", "NEU"
        return {
            "nganh": nganh, "text": text,
            "intent": intent, "p_intent": 1.0,
            "aspects": [], "p_aspects": zero_aspects,
            "sentiment": sent, "p_sentiment": 1.0,
            "needs_reply": 0, "p_needs_reply": 0.0,
            "guardrail": "emoji_only",
        }

    # Chặn spam tuyển dụng / lôi kéo Zalo kèm SĐT bị nhầm thành ORDER + ORDER_PROCESS
    if _RE_SPAM_KEYWORDS.search(text) or (
        _RE_PHONE_ZALO.search(text) and not re.search(r"(?i)(chốt|lấy|đặt|mã|size|ship)", text)
    ):
        return {
            "nganh": nganh, "text": text,
            "intent": "OTHER", "p_intent": 1.0,
            "aspects": [], "p_aspects": zero_aspects,
            "sentiment": "NEU", "p_sentiment": 1.0,
            "needs_reply": 0, "p_needs_reply": 0.0,
            "guardrail": "spam",
        }

    return None


def _pick_onnx_path(root: Path, onnx_file: str | None = None) -> Path | None:
    if onnx_file:
        p = Path(onnx_file)
        if not p.is_absolute():
            p = root / p
        return p if p.exists() else None
    for rel in ("onnx/model_int8.onnx", "onnx/model.onnx", "model_int8.onnx", "model.onnx"):
        cand = root / rel
        if cand.exists():
            return cand
    return None


class LivePredictor:
    def __init__(
        self,
        model,
        device=None,
        backend: str = "auto",
        onnx_file: str | None = None,
        threshold_profile: str = "prod",
        use_guardrails: bool = True,
        strict_nganh: bool = True,
        num_threads: int | None = None,
    ):
        """
        Args:
            model: Thư mục checkpoint cục bộ hoặc repo_id Hugging Face.
            device: 'cpu' hoặc 'cuda' (chỉ áp dụng cho backend='torch').
            backend: 'auto' (ưu tiên ONNX INT8 -> ONNX FP32 -> PyTorch), 'onnx', hoặc 'torch'.
            onnx_file: Đường dẫn file .onnx cụ thể (tương đối theo thư mục model hoặc tuyệt đối).
            threshold_profile: 'prod' (ngưỡng hiệu chỉnh sản phẩm) hoặc 'raw' (ngưỡng gốc seed 42).
            use_guardrails: Bật/tắt bộ lọc empty, emoji-only và spam.
            strict_nganh: Nếu True, báo lỗi ValueError khi ngành không nằm trong NGANH.
            num_threads: Số luồng CPU cho ONNX Runtime (None = mặc định tối ưu của ORT).
        """
        self.root = _resolve(model)
        self.meta = json.loads((self.root / "meta.json").read_text(encoding="utf-8"))
        self.L = self.meta["labels"]
        self.max_len = int(self.meta.get("max_len", 64))
        self.use_guardrails = bool(use_guardrails)
        self.strict_nganh = bool(strict_nganh)
        self.threshold_profile = threshold_profile

        if threshold_profile == "prod" and "nguong_aspects_prod" in self.meta:
            th_asp = self.meta["nguong_aspects_prod"]
        else:
            th_asp = self.meta["nguong_aspects"]
        if isinstance(th_asp, dict):  # bản cũ lưu dạng {nhãn: ngưỡng}
            th_asp = [th_asp[a] for a in self.L["aspects"]]
        self.th_asp = [float(x) for x in th_asp]
        self.th_nr = float(self.meta["nguong_needs_reply"])

        chosen = self._select_backend(backend, onnx_file)
        self.backend = chosen
        self.onnx_path = None
        self.device = "cpu"

        if chosen == "onnx":
            self._init_onnx(onnx_file, num_threads)
        else:
            self._init_torch(device)

    def _select_backend(self, backend: str, onnx_file: str | None) -> str:
        if backend not in ("auto", "onnx", "torch"):
            raise ValueError(f"backend không hợp lệ: {backend!r} (chọn 'auto', 'onnx', hoặc 'torch')")
        if backend == "torch":
            return "torch"
        onnx_path = _pick_onnx_path(self.root, onnx_file)
        if onnx_path is not None:
            try:
                import onnxruntime  # noqa: F401
                import tokenizers  # noqa: F401
                return "onnx"
            except ImportError:
                if backend == "onnx":
                    raise ImportError("Cần cài `onnxruntime` và `tokenizers` để chạy backend='onnx'.")
        elif backend == "onnx":
            raise FileNotFoundError(
                f"Không tìm thấy file ONNX trong {self.root}. Hãy chạy `python export_onnx.py` trước."
            )
        return "torch"

    def _init_onnx(self, onnx_file: str | None, num_threads: int | None):
        import onnxruntime as ort
        from tokenizers import Tokenizer

        self.onnx_path = _pick_onnx_path(self.root, onnx_file)
        tok_path = self.root / "encoder" / "tokenizer.json"
        if not tok_path.exists():
            raise FileNotFoundError(f"Thiếu {tok_path} cho ONNX tokenizer.")

        self.tok = Tokenizer.from_file(str(tok_path))
        self.tok.enable_truncation(max_length=self.max_len)
        self.tok.enable_padding(pad_id=1, pad_token="<pad>")

        sess_opts = ort.SessionOptions()
        sess_opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        if num_threads is not None:
            sess_opts.intra_op_num_threads = int(num_threads)

        self.session = ort.InferenceSession(
            str(self.onnx_path),
            sess_options=sess_opts,
            providers=["CPUExecutionProvider"],
        )
        self.model = None
        self.device = "cpu"

    def _init_torch(self, device):
        import torch
        from live_model import load_checkpoint

        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.model, self.tok, _ = load_checkpoint(self.root, self.device)
        self.session = None

    def _validate_nganh(self, nganh) -> str:
        n = "" if nganh is None else str(nganh).strip()
        if n in NGANH:
            return n
        if self.strict_nganh:
            raise ValueError(f"Ngành không hợp lệ: {nganh!r}. Chỉ hỗ trợ: {', '.join(NGANH)}.")
        warnings.warn(
            f"Ngành {nganh!r} không thuộc {NGANH}; dùng fallback 'gia_dung' để tránh lỗi prefix rỗng.",
            RuntimeWarning,
            stacklevel=3,
        )
        return n if n else "gia_dung"

    def _forward_logits(self, texts: list[str]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        if self.backend == "onnx":
            encs = self.tok.encode_batch(texts)
            input_ids = np.asarray([e.ids for e in encs], dtype=np.int64)
            attention_mask = np.asarray([e.attention_mask for e in encs], dtype=np.int64)
            out = self.session.run(
                ["intent", "aspects", "sentiment", "needs_reply"],
                {"input_ids": input_ids, "attention_mask": attention_mask},
            )
            return out[0], out[1], out[2], out[3]

        import torch

        with torch.no_grad():
            enc = self.tok(
                texts,
                padding=True,
                truncation=True,
                max_length=self.max_len,
                return_tensors="pt",
            ).to(self.device)
            o = self.model(enc["input_ids"], enc["attention_mask"])
            return (
                o["intent"].float().cpu().numpy(),
                o["aspects"].float().cpu().numpy(),
                o["sentiment"].float().cpu().numpy(),
                o["needs_reply"].float().cpu().numpy(),
            )

    def predict(self, items, batch_size: int = 64):
        """items: danh sách (nganh, text). Trả về danh sách dict nhãn + xác suất đầy đủ."""
        if not items:
            return []

        results: list[dict | None] = [None] * len(items)
        model_indices: list[int] = []
        model_pairs: list[tuple[str, str]] = []

        for idx, (raw_n, raw_t) in enumerate(items):
            n = self._validate_nganh(raw_n)
            t = "" if raw_t is None else str(raw_t).strip()
            if self.use_guardrails:
                gr = _check_guardrail(n, t, self.L["aspects"])
                if gr is not None:
                    results[idx] = gr
                    continue
            model_indices.append(idx)
            model_pairs.append((n, t))

        for start in range(0, len(model_pairs), batch_size):
            chunk_pairs = model_pairs[start:start + batch_size]
            chunk_idxs = model_indices[start:start + batch_size]
            # cùng định dạng đầu vào lúc huấn luyện (prepare_data.model_input): "[nganh] câu"
            texts = [f"[{n}] {t}" for n, t in chunk_pairs]
            li, la, ls, ln = self._forward_logits(texts)
            pi = _softmax_np(li)
            pa = _sigmoid_np(la)
            ps = _softmax_np(ls)
            pn = _sigmoid_np(ln)

            for k, (orig_idx, (n, t)) in enumerate(zip(chunk_idxs, chunk_pairs)):
                ii = int(np.argmax(pi[k]))
                si = int(np.argmax(ps[k]))
                p_aspects = {
                    a: round(float(pa[k][j]), 4)
                    for j, a in enumerate(self.L["aspects"])
                }
                pred_aspects = [
                    a for j, a in enumerate(self.L["aspects"])
                    if float(pa[k][j]) >= self.th_asp[j]
                ]
                results[orig_idx] = {
                    "nganh": n,
                    "text": t,
                    "intent": self.L["intent"][ii],
                    "p_intent": round(float(pi[k][ii]), 4),
                    "aspects": pred_aspects,
                    "p_aspects": p_aspects,
                    "sentiment": self.L["sentiment"][si],
                    "p_sentiment": round(float(ps[k][si]), 4),
                    "needs_reply": int(float(pn[k]) >= self.th_nr),
                    "p_needs_reply": round(float(pn[k]), 4),
                    "guardrail": None,
                }

        return results


def main():
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    ap = argparse.ArgumentParser(description="Dự đoán bình luận livestream (ViSoLIVE)")
    ap.add_argument("--model", required=True, help="thư mục checkpoint hoặc mã kho Hugging Face")
    ap.add_argument("--nganh", choices=NGANH, default="gia_dung")
    ap.add_argument("--file", help="JSONL mỗi dòng {nganh, text}")
    ap.add_argument("--backend", choices=("auto", "onnx", "torch"), default="auto")
    ap.add_argument("--onnx-file", help="đường dẫn file .onnx cụ thể")
    ap.add_argument("--threshold-profile", choices=("prod", "raw"), default="prod")
    ap.add_argument("--no-guardrails", action="store_true", help="tắt bộ lọc empty/emoji/spam")
    ap.add_argument("text", nargs="*")
    a = ap.parse_args()

    if a.file:
        with open(a.file, encoding="utf-8") as f:
            rows = [json.loads(line) for line in f if line.strip()]
        items = [(r.get("nganh", a.nganh), r.get("text", "")) for r in rows]
    elif a.text:
        items = [(a.nganh, " ".join(a.text))]
    else:
        ap.error("Cần truyền câu bình luận hoặc --file <duong_dan.jsonl>.")

    predictor = LivePredictor(
        a.model,
        backend=a.backend,
        onnx_file=a.onnx_file,
        threshold_profile=a.threshold_profile,
        use_guardrails=not a.no_guardrails,
    )
    for r in predictor.predict(items):
        print(json.dumps(r, ensure_ascii=False))


if __name__ == "__main__":
    main()
