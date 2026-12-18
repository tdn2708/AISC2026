"""
Export checkpoint ViSoLIVE (PyTorch) sang:
  1. heads.safetensors        (loại bỏ rủi ro pickle của heads.pt, vẫn giữ heads.pt tương thích ngược)
  2. onnx/model.onnx          (ONNX FP32 gộp cả encoder + 4 heads vào 1 graph duy nhất)
  3. onnx/model_int8.onnx     (ONNX Dynamic INT8 trên lớp MatMul/Gemm của encoder, giữ nguyên 4 heads FP32)

Chạy kiểm chứng toàn diện ngay sau khi export:
  - So khớp 100% token IDs giữa `tokenizers.Tokenizer` (ONNX) và `transformers.AutoTokenizer` (PyTorch)
  - Đo sai số logit/xác suất và độ đồng thuận nhãn giữa PyTorch FP32 vs ONNX FP32 vs ONNX INT8
  - Benchmark thời gian load (cold start) và tốc độ suy luận CPU (single & batch-32)

Cách chạy:
    python export_onnx.py --model .
"""
import argparse
import sys
import time
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from safetensors.torch import save_file
from tokenizers import Tokenizer
from torch import nn

sys.path.insert(0, str(Path(__file__).resolve().parent))
from live_model import load_checkpoint  # noqa: E402


class LiveMultiTaskOnnxWrapper(nn.Module):
    """Trả về tuple 4 tensor cố định thay vì dict để ONNX đặt tên output rõ ràng."""

    def __init__(self, model: nn.Module):
        super().__init__()
        self.model = model

    def forward(self, input_ids: torch.Tensor, attention_mask: torch.Tensor):
        o = self.model(input_ids=input_ids, attention_mask=attention_mask)
        return o["intent"], o["aspects"], o["sentiment"], o["needs_reply"]


def _find_head_linear_nodes(onnx_model: onnx.ModelProto) -> list[str]:
    """
    Tìm các node MatMul/Gemm thuộc 4 đầu phân loại cuối (shape 768->9, 768->11, 768->3, 768->1)
    để giữ nguyên FP32 khi lượng tử hóa INT8 — bảo toàn ranh giới xác suất với chi phí ~0 KB.
    """
    init_shapes = {init.name: tuple(init.dims) for init in onnx_model.graph.initializer}
    head_out_dims = {1, 3, 9, 11}
    excluded = []
    for node in onnx_model.graph.node:
        if node.op_type not in ("MatMul", "Gemm"):
            continue
        is_head_name = any("heads." in inp or "heads/" in inp for inp in node.input) or "heads" in node.name
        is_head_shape = False
        for inp in node.input:
            shape = init_shapes.get(inp)
            if shape and len(shape) == 2 and 768 in shape and (set(shape) & head_out_dims):
                is_head_shape = True
                break
        if is_head_name or is_head_shape:
            excluded.append(node.name)
    return excluded


def export_all(root: Path, opset: int = 18):
    print(f"=== 1. Loading PyTorch checkpoint from {root} ===")
    t0 = time.perf_counter()
    model, hf_tok, meta = load_checkpoint(root, device="cpu")
    t_torch_load = time.perf_counter() - t0
    max_len = int(meta.get("max_len", 64))
    print(f"Loaded PyTorch model in {t_torch_load:.2f}s (max_len={max_len})")

    # 1b. Save heads.safetensors
    heads_sf = root / "heads.safetensors"
    save_file({k: v.cpu().contiguous() for k, v in model.heads.state_dict().items()}, str(heads_sf))
    print(f"Saved {heads_sf} ({heads_sf.stat().st_size / 1024:.1f} KB)")

    # 2. Export ONNX FP32 (single self-contained file)
    onnx_dir = root / "onnx"
    onnx_dir.mkdir(parents=True, exist_ok=True)
    fp32_path = onnx_dir / "model.onnx"
    int8_path = onnx_dir / "model_int8.onnx"

    wrapper = LiveMultiTaskOnnxWrapper(model).eval()
    sample = hf_tok(
        ["[quan_ao] chốt mã 5 size M", "[cong_nghe] s23 ultra còn ko shop"],
        padding=True,
        truncation=True,
        max_length=max_len,
        return_tensors="pt",
    )
    dummy_ids = sample["input_ids"]
    dummy_mask = sample["attention_mask"]

    print(f"\n=== 2. Exporting ONNX FP32 -> {fp32_path} ===")
    t0 = time.perf_counter()
    # Dùng legacy exporter (dynamo=False) với opset 17 để đảm bảo tương thích cao nhất với quantize_dynamic
    torch.onnx.export(
        wrapper,
        (dummy_ids, dummy_mask),
        str(fp32_path),
        input_names=["input_ids", "attention_mask"],
        output_names=["intent", "aspects", "sentiment", "needs_reply"],
        dynamic_axes={
            "input_ids": {0: "batch_size", 1: "seq_len"},
            "attention_mask": {0: "batch_size", 1: "seq_len"},
            "intent": {0: "batch_size"},
            "aspects": {0: "batch_size"},
            "sentiment": {0: "batch_size"},
            "needs_reply": {0: "batch_size"},
        },
        opset_version=17,
        do_constant_folding=True,
        dynamo=False,
    )
    print(f"Exported FP32 ONNX in {time.perf_counter() - t0:.2f}s ({fp32_path.stat().st_size / (1024**2):.2f} MB)")

    onnx_proto = onnx.load(str(fp32_path))
    onnx.checker.check_model(onnx_proto)
    excluded_heads = _find_head_linear_nodes(onnx_proto)
    print(f"ONNX graph verified OK. Excluding {len(excluded_heads)} final head nodes from INT8: {excluded_heads}")

    # 3. Dynamic INT8 quantization (MatMul + Gemm weights -> QUInt8, keeping 4 heads in FP32)
    print(f"\n=== 3. Quantizing Dynamic INT8 -> {int8_path} ===")
    t0 = time.perf_counter()
    quantize_dynamic(
        model_input=str(fp32_path),
        model_output=str(int8_path),
        op_types_to_quantize=["MatMul", "Gemm"],
        weight_type=QuantType.QUInt8,
        nodes_to_exclude=excluded_heads,
    )
    print(f"Quantized INT8 ONNX in {time.perf_counter() - t0:.2f}s ({int8_path.stat().st_size / (1024**2):.2f} MB)")

    # 4. Verify Tokenizer Parity + Numerical Parity + Latency Benchmark
    verify_and_benchmark(root, model, hf_tok, meta, fp32_path, int8_path)


def verify_and_benchmark(root: Path, pt_model, hf_tok, meta: dict, fp32_path: Path, int8_path: Path):
    max_len = int(meta.get("max_len", 64))
    L = meta["labels"]
    th_asp = np.asarray(meta.get("nguong_aspects_prod", meta["nguong_aspects"]), dtype=np.float32)
    th_nr = float(meta["nguong_needs_reply"])

    test_samples = [
        ("quan_ao", "chốt mã 5 size M"),
        ("quan_ao", "cho e 2 cái màu đen 55kg"),
        ("gia_dung", "lấy e 1 bộ nồi inox mã 12 nhé shop"),
        ("cong_nghe", "chốt đơn tai nghe pro 2 màu trắng"),
        ("cong_nghe", "s23 ultra còn ko shop"),
        ("gia_dung", "nồi này bao nhiêu tiền vậy ạ"),
        ("quan_ao", "1m60 52kg mặc size nào vừa shop"),
        ("quan_ao", "chất vải cotton hay polyester vậy"),
        ("gia_dung", "cái này dùng sao vậy shop có dễ vệ sinh ko"),
        ("cong_nghe", "có bảo hành chính hãng ko hay hàng fake"),
        ("quan_ao", "ship về Đà Nẵng mấy ngày có freeship ko"),
        ("gia_dung", "áp mã voucher giảm giá sao vậy shop"),
        ("quan_ao", "đặt hàng bấm giỏ hàng góc trái hả shop"),
        ("quan_ao", "mặc thử màu be đi chị ơi"),
        ("cong_nghe", "quay cận camera test zoom đi anh"),
        ("gia_dung", "ghim lại mã số 3 giúp e với"),
        ("quan_ao", "cho xem bảng size đi shop"),
        ("quan_ao", "bớt 50k đi shop em lấy 2 cái"),
        ("cong_nghe", "giảm giá nữa đi shop ơi đắt quá"),
        ("quan_ao", "hôm trước đặt giao nhầm size nhắn tin ko rep"),
        ("cong_nghe", "live mờ quá nói nhỏ chả nghe gì"),
        ("quan_ao", "áo đẹp quá chị mẫu mặc xinh xỉu"),
        ("cong_nghe", "shop tư vấn có tâm quá"),
        ("cong_nghe", "chào anh nha chúc live đông khách"),
        ("gia_dung", "hihi chào shop"),
        ("quan_ao", "ao nay bnhieu vay s, 50kg mac vua k"),
        ("gia_dung", "chot 1 cai nha s"),
        ("quan_ao", "đã chốt"),
        ("quan_ao", "mã 5"),
        ("quan_ao", "shop ơi cho em hỏi mẫu áo này chất vải gì có co giãn không mặc mùa hè có nóng không em cao 1m65 nặng 58kg mặc size M hay L vừa ạ có freeship về Hà Nội không em muốn đặt 2 cái màu đen và trắng mã số 12 nhé ạ"),
    ]
    texts = [f"[{n}] {t}" for n, t in test_samples]

    print("\n=== 4. TOKENIZER PARITY CHECK (`tokenizers` vs `transformers`) ===")
    fast_tok = Tokenizer.from_file(str(root / "encoder" / "tokenizer.json"))
    fast_tok.enable_truncation(max_length=max_len)
    fast_tok.enable_padding(pad_id=1, pad_token="<pad>")

    hf_enc = hf_tok(texts, padding=True, truncation=True, max_length=max_len, return_tensors="np")
    rt_encs = fast_tok.encode_batch(texts)
    rt_ids = np.asarray([e.ids for e in rt_encs], dtype=np.int64)
    rt_mask = np.asarray([e.attention_mask for e in rt_encs], dtype=np.int64)

    ids_equal = np.array_equal(hf_enc["input_ids"], rt_ids)
    mask_equal = np.array_equal(hf_enc["attention_mask"], rt_mask)
    print(f"input_ids exact match     : {ids_equal} (shape={rt_ids.shape})")
    print(f"attention_mask exact match: {mask_equal}")
    assert ids_equal and mask_equal, "Tokenizer mismatch between `tokenizers` and `transformers`!"

    print("\n=== 5. NUMERICAL & LABEL PARITY (PyTorch FP32 vs ONNX FP32 vs ONNX INT8) ===")
    with torch.no_grad():
        o_pt = pt_model(torch.from_numpy(rt_ids), torch.from_numpy(rt_mask))
        pt_out = [o_pt[k].float().numpy() for k in ("intent", "aspects", "sentiment", "needs_reply")]

    opts = ort.SessionOptions()
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

    t0 = time.perf_counter()
    sess_fp32 = ort.InferenceSession(str(fp32_path), sess_options=opts, providers=["CPUExecutionProvider"])
    t_load_fp32 = time.perf_counter() - t0

    t0 = time.perf_counter()
    sess_int8 = ort.InferenceSession(str(int8_path), sess_options=opts, providers=["CPUExecutionProvider"])
    t_load_int8 = time.perf_counter() - t0

    fp32_out = sess_fp32.run(["intent", "aspects", "sentiment", "needs_reply"], {"input_ids": rt_ids, "attention_mask": rt_mask})
    int8_out = sess_int8.run(["intent", "aspects", "sentiment", "needs_reply"], {"input_ids": rt_ids, "attention_mask": rt_mask})

    def _softmax(x):
        x = x - np.max(x, axis=-1, keepdims=True)
        e = np.exp(x)
        return e / np.sum(e, axis=-1, keepdims=True)

    def _sigmoid(x):
        return 1.0 / (1.0 + np.exp(-np.clip(x, -60.0, 60.0)))

    def _compare(name, ref, cand):
        print(f"\n--- {name} vs PyTorch FP32 ({len(texts)} samples) ---")
        for h_name, r, c in zip(("intent", "aspects", "sentiment", "needs_reply"), ref, cand):
            max_diff = float(np.max(np.abs(r - c)))
            mean_diff = float(np.mean(np.abs(r - c)))
            print(f"  logit {h_name:11s}: max_abs_diff={max_diff:.6f}  mean_abs_diff={mean_diff:.6f}")

        i_match = float(np.mean(np.argmax(ref[0], -1) == np.argmax(cand[0], -1))) * 100
        a_ref = _sigmoid(ref[1]) >= th_asp
        a_cnd = _sigmoid(cand[1]) >= th_asp
        a_exact = float(np.mean(np.all(a_ref == a_cnd, axis=-1))) * 100
        a_elem = float(np.mean(a_ref == a_cnd)) * 100
        s_match = float(np.mean(np.argmax(ref[2], -1) == np.argmax(cand[2], -1))) * 100
        n_match = float(np.mean((_sigmoid(ref[3]) >= th_nr) == (_sigmoid(cand[3]) >= th_nr))) * 100
        print(f"  Label agreement: intent={i_match:.1f}% | aspects(elem/exact)={a_elem:.1f}%/{a_exact:.1f}% | sentiment={s_match:.1f}% | needs_reply={n_match:.1f}%")

    _compare("ONNX FP32", pt_out, fp32_out)
    _compare("ONNX INT8", pt_out, int8_out)

    print("\n=== 6. CPU LATENCY & SIZE BENCHMARK ===")
    single_enc = fast_tok.encode("[quan_ao] chốt mã 5 size M")
    s_ids = np.asarray([single_enc.ids], dtype=np.int64)
    s_msk = np.asarray([single_enc.attention_mask], dtype=np.int64)
    b32_ids = np.repeat(s_ids, 32, axis=0)
    b32_msk = np.repeat(s_msk, 32, axis=0)

    def _bench(fn, n_runs):
        fn()  # warmup
        t0 = time.perf_counter()
        for _ in range(n_runs):
            fn()
        return (time.perf_counter() - t0) / n_runs * 1000.0

    pt_s_ids, pt_s_msk = torch.from_numpy(s_ids), torch.from_numpy(s_msk)
    pt_b_ids, pt_b_msk = torch.from_numpy(b32_ids), torch.from_numpy(b32_msk)

    pt_1 = _bench(lambda: pt_model(pt_s_ids, pt_s_msk), 20)
    pt_32 = _bench(lambda: pt_model(pt_b_ids, pt_b_msk), 5)

    fp_1 = _bench(lambda: sess_fp32.run(None, {"input_ids": s_ids, "attention_mask": s_msk}), 30)
    fp_32 = _bench(lambda: sess_fp32.run(None, {"input_ids": b32_ids, "attention_mask": b32_msk}), 10)

    q_1 = _bench(lambda: sess_int8.run(None, {"input_ids": s_ids, "attention_mask": s_msk}), 30)
    q_32 = _bench(lambda: sess_int8.run(None, {"input_ids": b32_ids, "attention_mask": b32_msk}), 10)

    pt_mb = ((root / "encoder" / "model.safetensors").stat().st_size + (root / "heads.pt").stat().st_size) / (1024**2)
    fp_mb = fp32_path.stat().st_size / (1024**2)
    q_mb = int8_path.stat().st_size / (1024**2)

    print(f"  PyTorch FP32 : size={pt_mb:6.1f} MB | single={pt_1:6.2f} ms ({1000/pt_1:5.1f}/s) | batch32={pt_32:6.2f} ms ({32000/pt_32:5.1f}/s)")
    print(f"  ONNX FP32    : size={fp_mb:6.1f} MB | load={t_load_fp32:.2f}s | single={fp_1:6.2f} ms ({1000/fp_1:5.1f}/s) | batch32={fp_32:6.2f} ms ({32000/fp_32:5.1f}/s)")
    print(f"  ONNX INT8    : size={q_mb:6.1f} MB | load={t_load_int8:.2f}s | single={q_1:6.2f} ms ({1000/q_1:5.1f}/s) | batch32={q_32:6.2f} ms ({32000/q_32:5.1f}/s)")
    print(f"  INT8 speedup vs PyTorch: single={pt_1/q_1:.2f}x | batch32={pt_32/q_32:.2f}x | size_reduction={pt_mb/q_mb:.2f}x")


def main():
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=".", help="Thư mục checkpoint ViSoLIVE")
    a = ap.parse_args()
    export_all(Path(a.model).resolve())


if __name__ == "__main__":
    main()
