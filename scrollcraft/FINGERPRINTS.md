# Fingerprints

Every site you build with **scroll-craft** gets one row here, appended after it
ships. The registry exists so your next build can prove it is a different page
rather than a re-skin of one you already made.

This file is **yours**. It starts empty on purpose: the gate is about not
repeating *yourself*, so it has nothing to say until you have built something.

The rules and the gate live in the skill's
`references/uniqueness.md`. Short version:

**A new build must differ from EVERY row below on at least 4 of the 6
dimensions.** Four against each row individually, not four on average across the
table. If a planned build fails, change the plan. Never edit a row to make room
for it.

The six dimensions are: **grammar**, **nav treatment**, **hero device**,
**act-sequence shape**, **close pattern**, **signature move**.

Dimension 6 is free, because a signature move is unique by definition. So the
gate really asks for three more out of the remaining five, and a build that
changes only grammar and world will fail it.

---

## The registry

| Build | Grammar | Nav treatment | Hero device | Act-sequence shape | Close pattern | Signature move | World | Port |
|---|---|---|---|---|---|---|---|---|
| gioi-thieu (Customer Radar, `/`, 2026-11-12) | Sổ đối chiếu (mới: một phép trừ là xương sống, cảnh cắt cứng theo nền, một cảnh ghim dài + tối đa một rãnh, cấm video/drift/pointer devices/bộ đếm đếm lên) | tối giản, không cố định: logo + một liên kết "Đăng nhập" (đã đăng nhập: "Vào ứng dụng"), cuộn đi cùng trang | split: chữ trái, ba lớp ảnh chụp app thật bên phải (Bảng số liệu lùi xa, Tổng quan giữa, tờ sổ cắt ra nhấc lên trước), parallax lệch nhịp | parallax(flow) > in(flow, im lặng) > pin 3,8 vh (đỉnh) > reveal(flow) > pan 2,4 vh > in(flow) > tĩnh; 7 nhịp, khoảng 10,3 vh | chốt sổ: gạch đôi, dòng tổng "Được tính vào chỉ số" bằng đúng số đỉnh dừng, một câu, một nút; đứng yên | phép trừ chạy theo thanh cuộn bằng số thật từ API: sổ đối chiếu ghim, mỗi nấc cuộn trừ một dòng, cột chữ số trượt như công tơ, dừng đúng số được tính, kéo ngược thì cộng lại | ảnh chụp app thật + ảnh nhóm, hệ token "Sổ kiểm chứng" màu B, sáng và tối | Vite :5299 (route `/` của app React) |
| gioi-thieu v2 (Customer Radar, `/`, đợt 2 K5, 2026-11-13) | Sổ đối chiếu (giữ; cùng ngữ pháp với hàng trên, là bản nâng cấp của cùng một trang) | tối giản, không cố định (giữ) | split: chữ trái, ba lớp ảnh app đặt quanh một tấm kính `glass-float` (ảnh lùi xa lọt sau kính nên mờ), lớp không khí tĩnh phía sau, tờ sổ lớp trước nghiêng tối đa 3 độ theo chuột | parallax(flow) > quét(flow, khung ngắm) > pin 3,8 vh (đỉnh) > reveal(flow) > pan 2,4 vh > in(flow) > tĩnh; 7 nhịp, khoảng 10,6 vh | chốt sổ (giữ) | khung ngắm: hai góc chữ L của logo A2 trôi theo `--sc-p` qua danh sách bình luận thật, gắn nhãn Rác, Nghi ảo, Khách thật; rồi phép trừ chạy theo cuộn trên tờ giấy sáng to, mỗi dòng trừ một bình luận thật bị gạch, chốt bằng chấm san hô | ảnh chụp app thật + ảnh nhóm + bình luận thật chép tĩnh từ kho Mô phỏng; tối suốt, chỉ sổ là giấy sáng | Vite :5199 (route `/`) |
| bang-gia (Customer Radar, `/bang-gia`, 2026-11-24) | Bậc thang mở khóa (mới: bậc giá tăng dần là xương sống, một cảnh ghim duy nhất, cấm video, bộ đếm, số khách, lời chứng thực) | kính dính trên cùng (`glass-chrome`): logo, hai liên kết neo (Mỗi gói mở gì, So sánh), một nút Đăng nhập hoặc Vào ứng dụng | split: chữ trái, ba cột giá mọc lên lần lượt thành bậc thang bên phải, bấm cột nhảy tới bậc đó trong cảnh ghim | flow > pin 3,6 vh (đỉnh) > in-stagger (bảng) > details (câu hỏi) > tĩnh; 5 nhịp, khoảng 7 vh | ba thẻ chọn gói đứng yên, thẻ live nền mực; đã đăng nhập thì giữ chỗ gói (lưu `planWanted`) | rãnh mở khóa: thanh cuộn của cảnh ghim chia ba, mỗi phần lật ổ khóa ba tính năng và lau ảnh app thật vào khung; bấm điểm trên rãnh cuộn tới bậc | ảnh chụp app thật (Việc hôm nay, Quản gia, bàn điều khiển live), hệ token Sổ kiểm chứng, sáng và tối | Vite :5173 (route `/bang-gia`) |
| bang-gia v2 (Customer Radar, `/bang-gia`, 2026-11-24 tối) | Bậc thang mở khóa (giữ; bản nâng cấp của cùng trang) | kính dính trên cùng (giữ) | split: chữ trái; ba lớp sâu bên phải: ảnh Tổng quan lùi phía sau, bậc thang giá ở giữa, khối số liệu live trên kính nổi phía trước, mỗi lớp trôi một nhịp, cả cụm nghiêng theo chuột | flow > pin 3,4 vh (đỉnh) > in-stagger (bảng) > details > in-stagger (thẻ); 5 nhịp, khoảng 7 vh | ba thẻ chọn gói hiện nối nhau, thẻ live nền mực; giữ chỗ gói (giữ) | rãnh mở khóa liên tục: một tiến độ làm mượt theo thời gian chạy dọc ba nhóm, ổ khóa một nét bật quai kèm vệt sáng; bộ ba ảnh app xếp chồng, gói đang xem lên trước, gói đã qua chìm xuống | ảnh chụp app thật (Tổng quan, Quản gia, bàn điều khiển live, khối số liệu live), lớp không khí của hệ, sáng và tối | Vite :5173 (route `/bang-gia`) |


---

## What is taken

Add a bullet here whenever a build claims something a later build should avoid
reusing: a grammar, a nav treatment, a close pattern, a signature move, an
act-count-and-length band. The shared columns are what the next build inherits
as a constraint, so writing them down is the whole point.

- Ngữ pháp "Sổ đối chiếu" (một phép trừ làm xương sống, cảnh cắt cứng theo nền, chỉ một cảnh ghim dài).
- Màn chốt "chốt sổ": gạch đôi kế toán + dòng tổng nhắc lại số đỉnh dừng + một nút.
- Chữ ký: sổ trừ theo thanh cuộn bằng số thật (`LedgerRun mode="scroll"`).
- Hero split với ba lớp ảnh chụp app, lớp trước là một phần tử cắt ra từ chính màn giữa.
- Dải 7 nhịp, khoảng 10,3 vh.
- Đợt 2 (K5): khung ngắm (hai góc chữ L của logo quét danh sách bình luận thật, gắn nhãn theo Trust Layer), sổ giấy sáng to trên nền tối có bình luận thật bị gạch ở từng dòng trừ, hero có tấm kính giữa các lớp ảnh.
- Bảng giá (2026-11-24): ngữ pháp "Bậc thang mở khóa", hero ba cột giá mọc thành bậc thang, rãnh mở khóa chia ba (ổ khóa lật + ảnh lau vào), màn chốt ba thẻ có giữ chỗ gói, dải 5 nhịp khoảng 7 vh.
- Bảng giá v2: hero ba lớp sâu (ảnh app lùi sau, bậc giá giữa, khối số liệu trên kính nổi trước), bộ ba ảnh xếp chồng đổi theo tiến độ làm mượt, ổ khóa một nét bật quai.

---

## Appending a row

After shipping, add one line to the table and one bullet to **What is taken** if
the build claimed something new. Fill every column. Say what the build shares
with existing rows.

Rows are append-only. A build that has been superseded stays in the table,
because the space it occupies is still occupied.

---

## Worked example

The skill's author kept a registry of twelve builds across eight page grammars.
If you want to see what a filled-in table looks like, and which shapes tend to
collide, read `EXAMPLES.md` in the scroll-craft repository. Treat it as
illustration only: those rows are somebody else's builds and they do **not**
constrain yours.
