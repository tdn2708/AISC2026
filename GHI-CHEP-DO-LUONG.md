# Ghi chép đo lường

Dated measurements moved out of CLAUDE.md on 2026-11-24. CLAUDE.md keeps the rules and the architecture; this file keeps the numbers that justify them. Add new measurements here, not in CLAUDE.md.

## Livestream intent model (`linear_model.js`, 2026-11-24)

- Test set (1.345 comments, 35 sessions), reported once: 5-class macro-F1 0,748 (rules alone 0,388), accuracy 0,851, needs-reply F1 0,927, question topic 71,7% (rules 42,9%; rule topic kept when its aspect is among the model aspects); 9-class 0,576 vs the friend's ViSoBERT 0,577.
- Real chat repeats about 57% of its texts, which is why results are cached per text.
- Out-of-domain streams (games) still produce some low-confidence questions.
- Render-like load (`THROTTLE=0.1`, real texts 300/s + 1.000/s burst): 5/7 passes with the model, 2/2 without. The two failures looked like Atlas/network (one 25 s store lag, one request error); CPU per comment unchanged.

## YouTube public chat

- After a live ends, YouTube's `updated_metadata` returns the total view count; once this showed as a 28.920 viewer peak. Hence viewers are read only while `isLive === true`.
- Following YouTube's 10 s poll hint gave lag p95 10 s; with `YOUTUBE_POLL_MAX_MS` = 3 s it is about 4 s.

## Real-platform check (2026-11-23, local `_test` DB)

- YouTube ("Live bán hàng" 739 viewers, "Trầm Hương") and TikTok (live-selling rooms found on tiktok.com/live) ran 40+ min with 0 reconnects; TikTok comment lag ~0,5 to 1 s, YouTube ~2 to 3,5 s (polling); 3 sessions auto-resumed after a server kill.
- Load with real chat: 8 sessions at once (5 TikTok, 3 YouTube) for 8 min, 3.269 comments (6,8/s, one stream ~6/s), 0 dropped, 0 write errors, stored = summary = SSE, 0 duplicate message ids, RSS 213 MB, loop p99 39 ms.
- Real Zalo (local test bot, webhook mode without secret so no setWebhook/getUpdates) delivered start, "Việc gấp" ~30 s after opening, and end report.
- Scripts used are not in the repo.

## Live load and Render capacity

- `npm run live:load` locally (2026-11-17): webhook p50 ~14 to 130 ms, lag p95 ~30 to 210 ms, ~0,6 to 0,7 ms CPU per comment as measured by the harness (includes test overhead; the Render-like run is the better capacity figure).
- `REAL_TEXTS` (2026-11-23): 6.210 real TikTok/YouTube comments from 21 sessions at 300/s for 60 s then 1.000/s for 10 s, 50 viewers: 28.000/28.000 stored and delivered, 0 errors, lag p95 259 ms. With `THROTTLE=0.1` and a 256 MB heap: lag p95 626 ms, loop p99 262 ms, also passed. RSS at boot ~527 MB comes from the demo context compute, not the live path.
- Render-like run (2026-11-17, `THROTTLE=0.1` + `--max-old-space-size=256`): 100, 200, 300 and 500 comments/s (bursts to 1000) all passed with 0 errors, every comment delivered and stored, display lag p95 ~0,4 to 0,5 s, RSS ~405 MB (354 MB before the run, from the preloaded analysis context). Basis for "~300/s is the safe figure for Render free".
- Coach indexing (2026-11-17): at 35k comments a full snapshot went from 112 ms to about 60 ms, 5 ms when reused.
- Why context refreshes wait during a live: prod `/health/live` on 2026-11-17 showed a 14,4 s max block at boot, steady state p99 21 ms, max 0,7 s.
- Render free wake-up took 29,7 s on 2026-11-18 (why the live keep-awake exists).

## Context compute and memory

- Trust Layer takes about 7 s locally and tens of seconds on Render (why it runs in a worker).
- Worker input trimmed (2026-11-23): boot RSS on Linux (WSL, demo `_test` 12.8k feedbacks, 64k transactions) 575 MB before, 463 MB after (Render limit 512); inline compute is 386 MB but blocks live. Trust results identical except time-decay rounding (checked item by item); `npm run verify` 6/6, 0% false positives.
- Worker lifecycle (2026-11-18, prod demo size): process RSS 431 to 473 MB with a live worker, 144 to 168 MB after it stops. Dropping the stale copy at 4000+ items: second compute peaks at 551 MB vs 564 MB at boot (was 633).
- Memory guard (2026-11-18): after the demo reseed (12k visible, 77k transactions) Render exceeded 512 MB once during the context switch. Measured locally at that size: peak 634 MB before the guard, 467 MB after.

## Frontend bundle (2026-11-16)

- Lazy pages: main JS went from 1,2 MB (353 KB gzip) to about 700 KB (210 KB gzip).

## Session cache (2026-11-16, local + Atlas)

- 12 parallel calls with a cold token: 1.860 ms before the cache, 181 ms after, 26 ms right after login.

## ViSoLIVE (ViSoBERT live của bạn trong nhóm) so với hệ đang chạy (2026-11-24)

Cùng tập `nlp_service/live/data` (dev 1.345 câu/39 phiên, test 1.345 câu/35 phiên), ONNX INT8 ngưỡng prod, KTC 95% bootstrap theo phiên cho hiệu số. Script ở scratchpad (compare_live.js, viso_probs.py), không đưa vào repo.

| Test | Ý định 5 lớp macro-F1 | Cần trả lời F1 | Chủ đề câu hỏi đúng |
|---|---|---|---|
| Hệ đang chạy (luật + tuyến tính) | 0,748 | 0,927 | 70,2% |
| Luật + ViSoLIVE (ngành mặc định) | 0,771 (+0,023, KTC −0,039 đến 0,079) | 0,943 (+0,016, KTC 0,004 đến 0,029) | 64,0% |
| Luật + ý định ViSoLIVE, chủ đề tuyến tính | 0,771 | 0,943 | 67,5% (−2,7, KTC −4,4 đến −0,9) |
| ViSoLIVE một mình | 0,763 | 0,945 | 62,2% |

- Dev cùng chiều: ý định +0,034 (KTC chứa 0), cần trả lời +0,02 (chắc chắn), chủ đề −0,9 đến −3 điểm.
- Cảm xúc (app suy từ ý định, ViSoLIVE có đầu riêng): dev 0,688 so với 0,668, test 0,659 so với 0,710, không rõ bên nào hơn.
- Biết ngành hay để mặc định "gia_dung" gần như không đổi kết quả.
- Chi phí: 1 luồng CPU 43 ms/câu, RSS tiến trình Python 291 MB (nạp mô hình 214 MB); hệ đang chạy 1.345 câu trong 0,3 s trong Node, không thêm RAM đáng kể. Render free (~0,1 CPU, 512 MB, khởi động đã ~463 MB) không chạy kèm được.
- Kết luận: chưa ghép vào luồng live. Theo luật đổi mô hình (hiệu ≥ 0,02 VÀ KTC không chứa 0) ý định chưa đạt; chỉ "cần trả lời" tốt hơn chắc chắn (+1,6 đến 2 điểm) nhưng chủ đề câu hỏi tệ đi và chi phí gấp hàng trăm lần.


## Mô hình hồi quy logistic nguy cơ hủy đơn (`cancel_model.js`, 2026-11-28)

- Kiến trúc: hồi quy logistic chuẩn hóa L2 ($\lambda = 5,0$, Nesterov GD thuần JS, 44 đặc trưng tiền đặt đơn: one-hot top 20 mã máy + khác, nhãn KOL / `[LIVE]`, 6 khung giờ đặt, cờ ngày sale ngưỡng 3x trung vị ngày của tập học, hàng đặt trước, mã giảm giá shop, $\log(1+\text{amount})$, one-hot top 10 tỉnh + khác). Loại bỏ hoàn toàn các trường phát sinh sau đặt đơn (`cancelReason`, `cancelledAt`, `carrier`, `shippedAt`, `deliveredAt`, `returnStatus`).
- Kiểm chống rò rỉ hậu kỳ (900 đơn nhiễu ngẫu nhiên có gán `carrier = "Nhanh"` và `cancelReason` phân tách 100% ở hậu kỳ): AUC kiểm = 0,49 đến 0,53 (< 0,58), `passedThreshold = false`.
- Đo trên tập giả lập 5.000 đơn mô phỏng phân phối tháng 11 (tách thời gian tại `2026-11-12T00:00:00+07:00`, học 4.130 đơn trước 12/11 gồm ngày sale 11/11, kiểm 870 đơn từ 12/11 đến 19/11):
  - AUC kiểm: **0,697**; Brier: **0,2142** (so với mức nền tỉ lệ hủy tập học **0,2614**, mức trung bình tập kiểm **0,2448**); thời gian khớp + chấm: **~342 ms** trong Node (không thêm RAM hay thư viện ngoài).
  - Lưu ý trung thực: đây là số trên tập giả lập (do quy định bảo mật không đọc trực tiếp file đơn khách thật ngoài trình duyệt). Khi người dùng nạp file đơn thật qua trình duyệt, máy chủ tự tính lại AUC và Brier thật trên mốc `12/11 00:00` và chỉ mở khối yếu tố trên giao diện nếu đồng thời đạt `AUC >= 0,65` và `n_test >= 300`.

## Bộ nhớ Render, đo 04/12/2026 (WSL Ubuntu 22.04, Node 22.12, bản sao kho prod: demo 14.185 phản hồi hiện ra, 69.704 giao dịch; kho thật 4.862)

Tải: khởi động, mở 27 trang ở hai kho, xuất CSV, hỏi trợ lý, ghi một nhãn để buộc tính lại, mở lại trang. Prod lúc đo: RSS 293 MB khi nghỉ, uptime 27,5 giờ; vượt 512 MB xảy ra lúc tính lại ngữ cảnh.

| Cấu hình | Đỉnh RSS | Nghỉ |
|---|---|---|
| Bản đang chạy (`node server.js`) | 662 MB | 280 đến 490 MB |
| Trần luồng tính 160 MB | 595 MB | 290 đến 445 MB |
| `MALLOC_ARENA_MAX=2` không trần heap | 695 MB | 374 đến 536 MB |
| Trần chính 256 + luồng tính 160 | 482 MB | 268 đến 342 MB |
| Code mới, không cờ khởi động | 554 MB (luồng tính 192) / 531 MB (144) | 284 đến 405 MB |
| Code mới + cờ heap + `MALLOC_ARENA_MAX=2` | 431 MB | 237 đến 294 MB |
| `npm start` mới (thêm `MALLOC_TRIM_THRESHOLD_=131072`) | 394 MB | 189 đến 230 MB |
| `npm start` mới, đủ 15.825 phản hồi demo (mức 18/12) | 418 MB | 204 đến 227 MB |

- Dữ liệu thật sự giữ nhỏ: heap luồng chính 105 đến 147 MB; luồng tính lúc xong 118 MB (15.825 câu); bản sao gửi sang luồng tính 7 đến 8 MB, kết quả trả về 19 MB. Tính riêng lẻ: Trust Layer +99 MB đỉnh, điểm đau +68 MB.
- Nguyên nhân: (1) V8 lấy trần heap theo RAM máy vật lý (2.096 MB trên WSL 7,6 GB), dọn rác lười; `v8.setFlagsFromString` lúc chạy KHÔNG đổi được trần. (2) glibc giữ vùng nhớ đã trả của các luồng (RSS lúc nghỉ hơn heap đã cấp + ngoài heap khoảng 120 MB).
- Có cờ `--max-old-space-size` thì luồng tính thừa hưởng trần đó và bỏ qua `resourceLimits`. Không cờ: luồng tính hết heap ở 64 và 96 MB, chạy được ở 144 MB; code tự tăng trần 64 -> 96 -> 144.

## Livestream ngắt kết nối, kiểm tra ngày 15/12/2026

- Đọc metadata 12 phiên TikTok gần nhất trong kho BlueStone. Có 11 phiên báo lỗi máy chủ ký kết nối, chưa có `startedAt`, được tạo cách nhau khoảng 10 phút. Phiên còn lại kết thúc vì tài khoản không phát live. Đây là bằng chứng nhiều lần mở kết nối thất bại, chưa đủ kết luận về tỉ lệ ngắt giữa một phiên đang phát.
- Sửa vòng nối lại TikTok để mỗi lần ngắt chỉ có một lịch thử, đóng kết nối cũ, bỏ sự kiện trả muộn và dừng sau 5 lần nối/ngắt liên tục. Chỉ reset bộ đếm sau ít nhất 60 giây hoạt động. Không thử tiếp ngay khi bị chặn hoặc giới hạn lượt.
- Theo dõi hoạt động bằng `websocketData` và `decodedData` của thư viện TikTok hiện tại, giữ `rawData` cho nhánh cũ. YouTube phát heartbeat khi nhận phản hồi chat hợp lệ dù không có bình luận mới. Mất toàn bộ dữ liệu quá ngưỡng vẫn kích hoạt phát hiện treo.
- Runtime không hồi sinh phiên đã dừng, không để lỗi trả muộn đóng kết nối thay thế, ghi nốt bình luận khi kết nối lỗi dứt điểm. Kênh tự theo dõi lưu cả lỗi mở kết nối, nghỉ tăng dần 10/20/40/60 phút, tránh các nhịp dò chồng nhau trong cùng tiến trình.
- Kiểm thử bằng kết nối giả, đồng hồ giả và database trong bộ nhớ ở `backend/test/live_connection.test.js`. Một bài chạy đường giải mã của thư viện TikTok đã cài với kết nối mạng được thay bằng stub. Không mở live hay ghi vào dữ liệu thật khi kiểm thử.
- Kết quả `cd backend && npm test` đạt 325/325, gồm 302 bài cũ, 2 bài áp dụng nhãn và 21 bài hồi quy kết nối. `npm run check` đạt 33/33 mục. Nhật ký chạy local ở `../live-disconnect-tests.log` và `../live-disconnect-check.log`.
- Chưa đo lại trên phiên đang phát thật và chưa triển khai bản sửa lên máy chủ. Lỗi dịch vụ ký bên ngoài vẫn có thể khiến TikTok không kết nối được. Bản sửa xử lý vòng đời, thời gian chờ và trạng thái của app.

### Kiểm tra tiếp sau phản hồi website online vẫn lỗi, chiều 15/12/2026

- Vercel báo deploy thành công cho commit `0830a4a`; backend online trả HTTP 200 ở `/health/live`. Hai phiên BlueStone mới được tạo lúc 18:27:24 giờ Việt Nam, cách nhau 279 ms, cùng báo giới hạn lượt của máy ký TikTok. Trường `failureStreak` và `backoffUntil` mới đã được ghi, chứng tỏ logic nghỉ của bản sửa trước đang chạy. Chưa có bằng chứng kết nối TikTok đã phục hồi.
- Điểm bỏ sót ở bản trước là chốt trong từng tiến trình không chặn được nhiều tiến trình tự dò cùng kho. Thêm `findOneAndUpdate` có điều kiện để đặt `nextCheckAt` trên document theo dõi trong MongoDB, mỗi nhịp chỉ một tiến trình nhận lượt. Nhịp `runtimeHeartbeatAt` riêng giúp nhận biết phiên đang chạy ở tiến trình khác, kể cả lúc reconnect, không cộng thời gian chờ thành thời lượng live. Đây là chốt cho lịch tự theo dõi, không phải hệ thống phân phối SSE giữa nhiều máy.
- Giữ `retryAfter` và `resetTime` của `SignatureRateLimitError` qua connector, Runtime và lịch theo dõi. Thông báo phân biệt giờ thử lại do dịch vụ trả với thời gian nghỉ 60 phút dự phòng do app chọn khi thiếu thông tin. Không khẳng định hết lỗi sau một khoảng chờ cố định.
- Thêm `revision` ở dữ liệu sức khỏe tiến trình để kiểm chứng đúng commit trên backend online sau deploy.
- Kiểm thử `npm test` đạt 334/334, gồm 302 bài chính, 2 bài áp dụng nhãn và 30 bài kết nối/sức khỏe. `npm run check` đạt 33/33. Các bài mới kiểm cạnh tranh hai lịch dò, giữ chỗ hết hạn, phiên trên máy khác còn nhịp, nhịp reconnect không tăng thời lượng, thời điểm reset hạn mức từ lớp lỗi thật của thư viện. Không gửi yêu cầu ký mới để cố vượt giới hạn.
- Tài liệu Euler Stream xác nhận vượt hạn mức trả HTTP 429 và cung cấp thời điểm thử lại trong header: https://www.eulerstream.com/docs/api/rate-limits . Chưa xác minh được hạn mức/khóa đang cấu hình trên Render; không kết luận thiếu khóa chỉ từ mã lỗi 429.
