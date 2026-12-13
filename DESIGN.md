# Hệ thiết kế Customer Radar ("Sổ kiểm chứng", bảng màu B)

Cập nhật UI-12-12c: tối ưu thanh bên theo yêu cầu mới, thay cách trải phẳng các trang ở UI-12-11h. Chủ shop có 6 liên kết hằng ngày và nhóm Nâng cao; Đầy đủ có 4 liên kết thường dùng cùng 3 nhóm Vận hành/Phân tích/Dữ liệu. Chỉ mở một nhóm tại một thời điểm. Nhóm đóng vẫn giữ riêng trang đang xem; tên Nguyên nhân rút gọn trong thanh bên, title giữ tên đầy đủ. Cài đặt và Mô hình AI nằm trong menu tài khoản. Chế độ và điểm tin cậy gộp một hàng, ô kho dữ liệu một dòng; giữ cỡ chữ và chiều cao vùng bấm 40px. Thanh biểu tượng cho mở rộng tới đúng nhóm; menu điện thoại tự đóng sau điều hướng. Bản local chưa push.

Cập nhật UI-12-12b: theo duyệt của người dùng, khối tóm tắt Tổng quan ở light mode đổi sang xanh lam nhạt (accent pha 12% trên nền giấy), chữ navy, nút chính xanh đậm chữ trắng, nút phụ nền trắng. Dark mode giữ nền navy/chữ trắng/nút sáng. Dấu thương hiệu dùng màu chữ của theme. Không đổi kích thước hay khoảng đệm; hiệu ứng quét theme vẫn hoạt động. Ghi chú này thay thế lựa chọn nền navy chung ở UI-12-11g.

Cập nhật UI-12-12a: đổi sáng/tối bằng vệt quét ngang toàn màn hình, cạnh hơi chéo, 680ms. Sang tối quét từ phải sang trái, sang sáng theo chiều ngược lại; dùng View Transitions với clip-path trên ảnh giao diện, không dịch chuyển nội dung. Logic chung trong `useTheme`, dùng cả Topbar và Cài đặt. Bấm tiếp hoặc điều hướng thì kết thúc lượt cũ; giảm chuyển động, tab ẩn hoặc trình duyệt thiếu API thì đổi ngay. Khởi động/tải lại không phát hiệu ứng. Bản local chờ duyệt, chưa push.

Cập nhật UI-12-11h: phân biệt rõ chế độ Chủ shop và Đầy đủ ở thanh bên và Tổng quan. Chủ shop mặc định 6 trang hằng ngày, biểu đồ mở theo nhu cầu và có nút ẩn; chuyển về chế độ này luôn đóng chi tiết cũ. Đầy đủ có cả Báo cáo/Cài đặt/Phòng thí nghiệm trong nhóm Công cụ, đưa chỉ số sức khỏe lên trước danh sách việc. Thanh lọc khi ghim nối sát Topbar và có nền đặc che kín hai lề; trên điện thoại thanh lọc không ghim, không cộng chiều cao vào khoảng chừa khi cuộn tới mục. Bản local chờ duyệt, chưa push.

Cập nhật 11/12/2026, UI-12-11g (bản local chờ người dùng duyệt): làm mềm giao diện bên trong theo yêu cầu mới. Trong `.workspace-shell`, panel bo 16px (điện thoại 14px), control 9px, bóng nhẹ dùng token `--workspace-elevation`. Bảng màu theo cụm dùng token pha từ màu hệ thống: xanh lam cho tổng quan/bộ lọc, mint cho dữ liệu, tông ấm cho công việc. Tóm tắt Tổng quan có nền navy và nút tương phản; số liệu vẫn nằm trên giấy. Màu mức độ cảnh báo giữ ý nghĩa riêng, không dùng màu trang để suy ra trạng thái dữ liệu.

Chuyển động trong app: `useWorkspaceMotion` thay CSS view-timeline của `.reveal` bằng một lượt hiện 620ms (opacity, translateY 18px) cho nhóm ở dưới màn đầu; có `[data-scroll-reveal]` cho nhóm bổ sung. Không chạy lại khi cuộn ngược, không áp cho từng dòng bảng. Nội dung mặc định luôn hiện, giảm chuyển động bỏ hiệu ứng. Một dấu thương hiệu nhỏ ở tóm tắt chuyển động chu kỳ 9 giây, dừng ngoài màn hình/tab ẩn. Nút tương tác nhấc 1px trên thiết bị có hover, tắt khi giảm chuyển động. Đây là cập nhật theo yêu cầu người dùng, thay thế mô tả `.reveal` cũ trong bảng API bên dưới cho vùng app; trang công khai giữ hiệu ứng riêng. Chưa được phép push đợt này trước khi người dùng duyệt.

Cập nhật mới nhất 11/12/2026, UI-12-11c: theo yêu cầu bỏ số liệu demo ở trang công khai và đăng nhập, `SignalFlow` thay tờ sổ bằng minh họa SVG luồng Phản hồi, Phân tích, Hành động. Chu kỳ 8 giây, chỉ transform/opacity, tự dừng khi ngoài màn hình hoặc tab ẩn; giảm chuyển động hiển thị bản tĩnh. Khung auth chỉ có thông điệp ngắn, minh họa và thương hiệu. Landing bỏ sổ ghim, tỷ lệ đối soát và dòng tổng cuối trang; không gọi `/trust/health`. Ảnh chụp và ví dụ còn lại ghi rõ kho mô phỏng. Thay đổi này thay thế mô tả về sổ trên trang công khai ở các ghi chép trước; sổ trong ứng dụng vẫn giữ nguyên.

Cập nhật 11/12/2026 theo yêu cầu ở chat AISC2026: nền chuyển động được gắn một lần trong `App`, áp dụng cả trang công khai và khung đăng nhập. Ba vùng sáng, đường tín hiệu SVG và dải sáng tự chạy bằng CSS; trang giới thiệu và đăng nhập rõ hơn, trang số liệu và văn bản nhẹ hơn. Không có nút phát. Tab ẩn thì tạm dừng; giảm chuyển động giữ nền tĩnh; tắt kính, giảm trong suốt hoặc in thì ẩn lớp nền. Đây là thay đổi được người dùng yêu cầu so với quy tắc nền chỉ trôi theo cuộn bên dưới. Sổ trên trang giới thiệu đếm tăng đến số được tính và không lùi khi cuộn ngược; chỉ ghim khi toàn bộ nội dung vừa màn hình. Sổ trong app giữ cách tính cũ.

Hệ đã khóa (F1-06, 2026-11-12); đợt 2 "Sổ thật dưới lớp kính" (K1, 2026-11-13) thêm kính có kiềm chế. Mọi agent làm giao diện đọc file này trước, dùng đúng token và component ở đây, không tự đặt màu, cỡ chữ, bo góc hay thời lượng riêng. Muốn đổi thì sửa hệ (mục 10) chứ không vá tại chỗ. Nguồn sự thật là code: `src/index.css` (giá trị), `src/styles/tailwind.css` (tên lớp), `src/components/ui`, `src/components/motion`, `src/components/Logo.jsx`. File này khớp code ở commit F1-06; lệch nhau thì code đúng, sửa lại file này.

## 1. Nguyên tắc

| # | Nguyên tắc |
|---|---|
| 1 | Bản sắc nhóm: mực navy, nhấn xanh polo, đúng **một** điểm san hô mỗi màn (chấm logo). Còn lại là trắng, xám lam, viền 1px. |
| 2 | Số liệu nằm trên giấy đặc, kính là ống ngắm. Kính có kiềm chế ở lớp vỏ và lớp nổi (thanh trên, thanh bên, thanh lọc dính, popover, Ctrl+K, hộp thoại, ngăn kéo, trợ lý, toast); panel số liệu mờ một phần nhưng không làm mờ nền; bảng, danh sách, sổ, bảng nhiệt trên nền đặc (`paper`). Viền 1px; bóng luôn có lệch, không glow. Phía sau kính là lớp không khí rất nhẹ (navy, xanh polo; không san hô, không tím). Người dùng tắt "Hiệu ứng kính" hoặc máy bật giảm trong suốt thì về nền đặc. |
| 3 | Chữ ký duy nhất là **"phép trừ chạy"** (`LedgerRun`): thu thập trừ rác, nghi ảo, chờ duyệt, quá cũ, dừng đúng ở số được tính. Mọi thứ khác im lặng. |
| 4 | Chuyển động chỉ để kéo mắt vào chỗ vừa đổi hoặc con số quan trọng; tắt sạch khi giảm chuyển động. |
| 5 | Màu không bao giờ là tín hiệu duy nhất: mức độ luôn có chữ và biểu tượng đi kèm. |

## 2. Màu

### 2.1 Ba tầng token (`src/index.css`)

| Tầng | Ví dụ | Ai đọc |
|---|---|---|
| 1. Tham chiếu (không đổi theo chế độ) | `--navy-26 #13233F`, `--polo-52 #1F6FA8`, `--coral-68 #E66A78`, `--red-49`, `--amber-*`, `--green-*`, `--teal-*`, `--plum-*`, `--white`. Tên = họ màu + độ sáng OKLCH. | Chỉ tầng 2. Component KHÔNG đọc tầng này (grep `var(--navy` trong `src/components` phải rỗng). |
| 2. Ngữ nghĩa (một khối sáng `:root, [data-theme='light']`, một khối tối `[data-theme='dark']`) | `--canvas`, `--surface`, `--text-hi`, `--accent`, `--sev-crit`, `--viz-1` | Component và Tailwind. |
| 3. Component và bí danh (`:root, [data-theme]`) | `--logo-dot`, `--sidebar-bg`, `--glass-bg/strong/shade/blur`; vai trò Hallmark `--color-paper`, `--color-ink`... | `--glass-*` do các lớp `.glass`, `.glass-strong`, `.glass-panel`, `glass-chrome`, `glass-float` đọc. Khối `--color-paper...--font-body` chỉ cho công cụ hallmark (sloplint, theme.mjs) đo tương phản; app không đọc, nhưng giữ. |

Chế độ: `document.documentElement` mang `data-theme="light|dark"` (`hooks/useTheme.js`, lưu `localStorage['cr-theme']`). Một khối con đặt `data-theme='light'` thì hiện màu sáng giữa app tối (ô xem trước ở Cài đặt).

### 2.2 Bảng ngữ nghĩa sáng và tối (giá trị thật trong `index.css`)

| Token | Lớp Tailwind | Sáng | Tối | Dùng cho |
|---|---|---|---|---|
| `--canvas` | `bg-canvas` | `#F4F6F9` | `#0D1524` | nền trang |
| `--surface`, `--surface-solid` | `bg-surface` | `#FFFFFF` | `#142036` | panel, ô nhập, lớp nổi |
| `--surface-side` | (qua `--sidebar-bg`) | `#FFFFFF` | `#111C30` | thanh bên |
| `--raised` | `bg-raised` | navy 5% | trắng 6% | rê chuột, nền nhạt trong panel |
| `--sheet`, `--sheet-rule` | `bg-(--sheet)` | `#F7F8FB`, `#D7DDE7` | `#18263E`, trắng 10% | tờ sổ đối chiếu |
| `--border` | `border-line` | `#D7DDE7` | trắng 13% | viền bề mặt |
| `--border-soft` | `border-line-soft` | `#E6EAF1` | trắng 8% | kẻ dòng trong panel |
| `--border-field` | `border-field` | `#76839A` (3,83:1) | `#7E8CA3` | viền ô nhập, rãnh công tắc tắt |
| `--scrim` | `bg-(--scrim)` | navy 32% | `rgb(4 8 16 / 0.60)` | lớp phủ sau hộp thoại |
| `--text-hi` | `text-ink-hi` | `#13233F` (15,67:1) | `#E8EDF5` | chữ chính, nét logo |
| `--text-mid` | `text-ink-mid` | `#36465F` (9,55:1) | `#BAC5D4` | chữ phụ |
| `--text-lo` | `text-ink-lo` | `#56647A` (6:1) | `#97A5B9` | chú thích, trục biểu đồ |
| `--accent` | `bg-accent`, `text-accent` | `#1F6FA8` (5,39:1) | `#8CCBEB` | nút chính, liên kết, focus |
| `--accent-hi` | `text-accent-hi`, `bg-accent-hi` | `#185A8A` | `#B6DFF3` | chữ nhấn trên nền nhấn nhạt, nút chính khi rê |
| `--accent-dim` | `bg-accent-dim` | polo 10% | polo-81 14% | trạng thái đang chọn |
| `--on-accent` | `text-on-accent` | `#FFFFFF` | `#0B1F33` | chữ trên nền nhấn |
| `--strip-bg` | `bg-strip` | `#13233F` | `#1C2E4D` | khối mực duy nhất (đăng nhập, câu tóm tắt) |
| `--on-strip`, `-mid`, `-lo` | `text-on-strip`, `-mid`, `-lo` | trắng, trắng 75%, trắng 62% | như sáng | chữ trên khối mực |
| `--accent-on-strip` | đổi token cục bộ: `style={{ '--accent': 'var(--accent-on-strip)' }}` | `#8CCBEB` | `#8CCBEB` | nhấn trên khối mực (khối mực cũng đặt `'--text-hi': 'var(--on-strip)'`, xem `Login.jsx`) |
| `--coral` | `bg-coral` (chưa ai dùng) | `#E66A78` | `#E66A78` | chỉ đồ họa thương hiệu, xem 2.3 |
| `--blush`, `--sky` | `bg-blush/45`, `bg-sky/45` | `#F2C6CC`, `#A9D3EC` | `#8A3F52`, `#3A6F96` | nền huy hiệu nguồn dữ liệu (chữ `text-ink-hi`) |
| `--shadow-knob` | `shadow-(--shadow-knob)` | `0 1px 3px` navy 25% | nền đen 45% | núm công tắc |
| `--shadow-overlay` | `shadow-(--shadow-overlay)` | `0 6px 16px -6px` navy 22% | nền đen 65% | lớp nổi không phải kính (hiện chưa ai dùng; giữ làm dự phòng) |
| `--shadow-float` | `shadow-(--shadow-float)` | `0 10px 30px -14px` navy 28% | `0 12px 32px -14px` đen 60% | lớp kính nổi (đã nằm trong `glass-float`); có lệch xuống, không glow |
| `--glass-tint` | (qua `glass-chrome`) | trắng 78% (K1-08 chỉnh, đo lại sau khi tăng lớp không khí; 12.3 ghi 66%) | `rgb(20 32 54)` 62% | nền thanh trên, thanh bên, thanh lọc dính |
| `--glass-tint-strong` | (qua `glass-float`) | trắng 82% | `rgb(20 32 54)` 80% | nền lớp nổi có chữ dày |
| `--glass-panel` | (qua `glass`, `glass-strong`, `.glass-panel`, `GlassPanel`) | trắng 78% | `rgb(20 32 54)` 76% | nền panel số liệu, không backdrop-filter |
| `--glass-line` | `border-(--glass-line)` | navy 10% | trắng 12% | viền 1px của mọi bề mặt kính |
| `--glass-edge` | (trong `box-shadow` của lớp kính) | `inset 0 1px 0` trắng 70% | `inset 0 1px 0` trắng 8% | vệt sáng mép trên, như cạnh kính |
| `--glass-blur` | (qua `glass-chrome`, `glass-float`) | 16px | 16px | điện thoại (dưới 768px) 8px; luôn kèm `saturate(140%)` |
| `--atmos-a`, `-b`, `-c` | (qua `.atmos`) | polo-52 30%, polo-81 40%, navy-26 10% | polo-52 38%, polo-81 14%, navy-17 50% (K1-08 chỉnh, mức tối đa được duyệt; 12.3 ghi 10, 6, 14 và 16, 8, 40) | ba vùng sáng của lớp không khí |

### 2.3 Luật san hô

`--coral #E66A78` chỉ là **đồ họa**: chấm logo (`--logo-dot`) và tối đa một điểm nhấn mỗi màn. Không cho chữ (3,14:1 trên trắng), không cho trạng thái hay cảnh báo, không cho chuỗi biểu đồ, không cho nút, và **không mang nghĩa "xấu"**. Màu xấu ở tối lệch về cam đỏ (`#FF9A80`) để xa san hô.

### 2.4 Màu trạng thái (chỉ cho mức độ)

| Vai | Token | Lớp | Sáng | Tối |
|---|---|---|---|---|
| Xấu, nghiêm trọng | `--sev-crit` (+ `--sev-crit-dim`) | `text-crit`, `bg-crit/12`, `border-crit` | `#A3303D` (6,89:1) | `#FF9A80` |
| Cao | `--sev-high` (+ `-dim`) | `text-high`, `bg-high/12` | `#A84D06` | `#F0A860` |
| Chú ý | `--sev-med` | `text-med`, `bg-med/12` | `#875200` (6,49:1) | `#E6D27E` |
| Thấp | `--sev-low` | qua `lib/format.js` `severityOf` | `#56647A` | `#97A5B9` |
| Tốt | `--sev-ok` (+ `-dim`) | `text-ok`, `bg-ok/12` | `#1D6A46` (6,56:1) | `#7FCB9E` |
| Chữ trên huy hiệu đỏ đặc | `--on-crit` | `text-on-crit` | `#FFFFFF` | `#0B1F33` |

Nền nhạt trạng thái viết `bg-crit/12` (đúng 12%); viền báo động của panel là `GlassPanel glow="crit|high"` (đổi màu viền /35, không bóng).

### 2.5 Biểu đồ

| Token | Sáng | Tối | Dùng cho |
|---|---|---|---|
| `--viz-neg`, `--viz-neu`, `--viz-pos` | `#A3303D`, `#6B7A90`, `#2B7FB8` | `#FF9A80`, `#AEB8C6`, `#7DB8E8` | cảm xúc tiêu cực, trung tính, tích cực (lớp `bg-neg`, `bg-neu`, `bg-pos`, `text-neg`...) |
| `--viz-grid` | navy 8% | trắng 8% | lưới |
| `--viz-1` đến `--viz-6` | `#1F6FA8`, `#A3303D`, `#0F8A7A`, `#C26E12`, `#733160`, `#6B7A90` | `#7DB8E8`, `#FF9A80`, `#4FD1B8`, `#E8B84A`, `#B0679A`, `#AEB8C6` | chuỗi phân loại theo thứ tự; `viz-2` chỉ cho chuỗi mang nghĩa xấu; `viz-6` xám cho nhóm "Khác". Lớp `bg-viz-1..6`. |
| `--viz-support`, `--viz-oppose` | bộ ba số `240 166 75`, `43 163 199` | như sáng | dùng `rgb(var(--viz-support) / a)` ở phần giải thích mô hình |

Mọi màu chuỗi đạt 3:1 trên bề mặt và nền trang ở cả hai chế độ. `viz-2, 3, 5, 6` hiện chưa trang nào dùng nhưng được giữ cho F6.

### 2.6 Đọc token trong JS và bản in

| Chỗ | Cách |
|---|---|
| Recharts, SVG trong app | truyền thẳng chuỗi `'var(--viz-1)'`, `'var(--text-lo)'`; tắt hiệu ứng Recharts (`isAnimationActive={false}`) khi bọc `ChartReveal` |
| Trục biểu đồ | `AXIS_TICK` (`{ fontSize: 13, fill: 'var(--text-lo)' }`) và `CHART_FONT = 13` ở `src/lib/tokens.js` |
| Chỗ bắt buộc chuỗi màu (meta theme-color, thư viện đòi hex) | `readToken('--canvas')` ở `src/lib/tokens.js` |
| Bản in PDF (html2canvas không đọc biến CSS trong SVG) | hằng `REPORT` và `REPORT_VARS` (`--r-paper`, `--r-ink`, `--r-ink2`, `--r-ink3`, `--r-rule`, `--r-rule-soft`, `--r-tint`, `--r-brand`, `--r-brand-soft`, `--r-brand-ink`, `--r-on-ink`, `--r-on-ink-muted`, `--r-bad`, `--r-good`, `--r-warn`, `--r-desk`) ở `src/components/report_kit.jsx`, đọc bởi `components/report/report.css`. Giá trị phải trùng tầng tham chiếu; đổi màu ở `index.css` thì đổi cả đây. Bản in luôn nền sáng. |
| Đo tương phản | `node .hallmark/contrast-F1.mjs` (app, sáng và tối, 134 cặp) và `--print` (bản in, 19 cặp). Thư mục `.hallmark/` bị gitignore, chỉ có trên máy này. Chuẩn: chữ 4,5:1, chữ lớn và đồ họa 3:1. |

## 3. Chữ

| Mục | Luật |
|---|---|
| Họ chữ | Be Vietnam Pro 400, 500, 600, 700 (`--font-sans`, nạp từ Google Fonts ở đầu `index.css`). Một họ cho cả tiêu đề và thân. |
| Số | `tabular-nums` cho mọi cột số, số đếm. `.font-mono` và `.data-num` cũ = chữ chính + tabular-nums, không phải font đơn cách. |
| Font đơn cách | Chỉ `.font-code` (`--font-code`, 1em để không dưới 13 px, K7-02) cho chuỗi thống kê z, p, n trong "Số liệu kiểm định". |
| Dòng | thân 1,6; tiêu đề h1 đến h5 1,3, giãn chữ -0,015em, `text-wrap: balance`. |
| Nhãn | viết thường, chỉ hoa chữ đầu câu, không giãn chữ (lớp `eyebrow`: 13px, 500, `--text-mid`). |
| Cấm | `text-[...rem]`, `text-[...px]`, chữ dưới 13px. CSS thuần dùng `--fs-xs` 13, `--fs-sm` 14, `--fs-base` 16 (phải khớp thang dưới). |

Thang 6 bậc (`@theme` trong `tailwind.css`):

| Lớp | Cỡ | Dòng | Dùng cho |
|---|---|---|---|
| `text-xs` | 13px | 18px | chú thích, nhãn, huy hiệu, trục biểu đồ |
| `text-sm` | 14px | 20px | thân trong bảng, thẻ, mô tả |
| `text-base` | 16px | 24px | tiêu đề một dòng việc, đoạn đọc chính |
| `text-heading` | 20px | 1,4 | tiêu đề panel, section (đậm 700, kèm `TitleIcon` ô biểu tượng 36 px, từ 19/11) |
| `text-display` | 26px | 1,25 | tiêu đề trang, câu tóm tắt, số trong `Stat` |
| `text-metric` | 32px | 1 | con số chính của một chỉ số |
| `text-cover` | 2,6rem | 1,12 | **chỉ** tiêu đề khối mực ở đăng nhập (trang giới thiệu có thang riêng trong `landing.css`) |

## 4. Bo góc, bóng, khoảng cách, lớp

| Token | Giá trị | Lớp | Dùng cho |
|---|---|---|---|
| `--r-ctrl` | 6px | `rounded-ctrl` (cũ: `rounded`, `-sm`, `-md`, `-lg` ra cùng 6px) | nút, ô nhập, chip, huy hiệu, khối bên trong panel |
| `--r-surf` | 10px | `rounded-surf` (cũ: `rounded-xl`, `-2xl` ra 10px) | panel, hộp thoại, ngăn kéo, popover, toast |
| tròn | | `rounded-full` | công tắc, ảnh đại diện, thanh tiến độ |
| `--r-mark` | 2px | `rounded-xs` | dấu dữ liệu: ô màu chú giải, vạch thanh bằng chứng |

Lồng nhau thì trong nhỏ hơn ngoài: nút trong `Segmented` dùng `rounded-[calc(var(--r-ctrl)-2px)]` (4px).

Bóng: ba bậc, `--shadow-knob`, `--shadow-overlay` và `--shadow-float` (bảng 2.2); bóng nào cũng có lệch, không glow. Panel số liệu không bóng ngoài, chỉ vệt sáng mép trên `--glass-edge`.

Khoảng cách: component dùng thang Tailwind gốc 4px. Thực tế đang dùng: đệm panel `p-5` hoặc `p-6` (điện thoại `p-4 sm:p-5`), khoảng giữa phần tử `gap-1.5`, `gap-2`, `gap-3`, giữa khối `gap-4`, `gap-6`. CSS thuần trong `index.css` dùng `--space-3xs` 2, `--space-2xs` 4, `--space-xs` 8, `--space-sm` 12, `--space-md` 16, `--space-lg` 24, `--space-xl` 40 (px).

Khung: `--sidebar-w` 240px, `--sidebar-w-collapsed` 72px, `--shell-gap` 0. Vùng cuộn của app là `main.main-content`, không phải document. Điểm gãy: 640, 768, 1024px (Tailwind `sm`, `md`, `lg`).

### Kính (K1, 2026-11-13)

| Lớp (`tailwind.css`, `@utility`) | Nền | Backdrop-filter | Dùng cho |
|---|---|---|---|
| `glass-chrome` | `--glass-tint`, viền `--glass-line`, mép `--glass-edge` | `blur(var(--glass-blur)) saturate(140%)` | thanh trên, thanh bên, thanh lọc dính |
| `glass-float` | `--glass-tint-strong`, viền, mép, `--shadow-float` | như trên | Popover, Modal, Drawer, Toast, Ctrl+K, trợ lý, ChartTooltip |
| `glass`, `glass-strong`, `.glass-panel`, `GlassPanel` | `--glass-panel`, viền, mép | KHÔNG | panel số liệu (nhiều panel cuộn cùng lúc: blur tốn GPU, mà lớp không khí vốn đã mềm) |
| `paper` | `--surface-solid` đặc 100%, bo `--r-ctrl`, không viền, không bóng | không | vùng chữ dày trong panel kính: bảng, danh sách phản hồi, sổ đối chiếu, bảng nhiệt, "Số liệu kiểm định". Chữ 13 đến 14px luôn nằm trên nền đặc. Chỉ là nền, không thành thẻ lồng thẻ. |

Ba nhánh dự phòng cho mọi lớp kính: trình duyệt không có `backdrop-filter` (`@supports not`) thì `glass-chrome`, `glass-float` nền `--surface-solid`; `prefers-reduced-transparency: reduce` thì mọi lớp kính về `--surface-solid` và lớp không khí ẩn; `[data-glass='off']` (Cài đặt, `applyGlass` trong `hooks/useTheme.js`) làm đúng như vậy. Thanh bên cũng về nền đặc khi tắt kính. Vì `utilities.css` được import không qua `@layer`, các khối dự phòng phải đứng sau khối `@utility` trong `tailwind.css`.

Lớp không khí: `AppAtmosphere` (`components/shell/AppAtmosphere.jsx`), gắn trong `MainLayout` của `App.jsx` (vùng app, không ở `/`). Một `div.atmos` `position: fixed`, `z-index: -1`, `pointer-events: none`, ba vùng tròn 48 đến 60vw `radial-gradient` rất nhẹ. Bố cục `data-atmos="dashboard|data|work|quiet"` lấy theo route trong bảng `ATMOS_BY_ROUTE` của component (dashboard; insights, analytics, risk là data; feedbacks, live, data là work; trust, reports, settings, lab là quiet). Trôi chậm theo cuộn của `main.main-content` (tối đa 6vh) bằng timeline có tên `--app-scroll` (`html { timeline-scope }` và `main.main-content { scroll-timeline }`), không phải `scroll(nearest)`, vì phần tử `fixed` không coi `main` là tổ tiên cuộn. Trình duyệt không hỗ trợ hoặc giảm chuyển động thì đứng yên.

Chữ trên kính đo ở `node .hallmark/contrast-K1.mjs`: chữ `--text-hi/mid/lo`, `--accent`, `--sev-*` trên `--glass-panel`, `--glass-tint`, `--glass-tint-strong` chồng lên điểm sáng nhất và tối nhất của lớp không khí và lên `--surface`, có và không có ô `bg-crit/12` bên dưới, cả sáng và tối: 208 cặp, 0 trượt 4,5:1 (thấp nhất 4,56:1, `--accent` trên `--glass-panel` và `--glass-tint` sáng ở chỗ tối nhất có ô đỏ). Đổi một độ đặc kính thì chạy lại; trượt thì tăng độ đặc theo bước 0,04.

Lớp chồng (giá trị thật): thanh trên `z-[120]`, popover `z-[150]`, phủ thanh bên 990, thanh bên 1000, Modal và Drawer `z-[2000]`, Toast `z-[2100]`.

## 5. Chuyển động

Token (`index.css`; bản JS cùng số `MOTION`, `EASE`, `STAGGER_STEP` ở `components/motion/tokens.js`, đổi một bên thì đổi bên kia):

| Token | Giá trị | Lớp Tailwind | Dùng cho |
|---|---|---|---|
| `--motion-instant` | 0ms | `duration-instant` | giảm chuyển động |
| `--motion-micro` | 120ms | `duration-micro`, `delay-micro` | đổi màu nút, tick ô chọn |
| `--motion-short` | 220ms | `duration-short`, `delay-short` | mở menu, chip lọc, tooltip |
| `--motion-medium` | 420ms | `duration-medium` | ngăn kéo, đổi tab, chuyển trang |
| `--motion-long` | 900ms | `duration-long` | vẽ biểu đồ, đếm số lớn, `BarGrow`, `Pulse` |
| `--motion-story` | 1600ms | `duration-story` | phép trừ chạy (cả chuỗi) |
| `--ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | `ease-out` | vào |
| `--ease-in` | `cubic-bezier(0.7, 0, 0.84, 0)` | `ease-in` | ra (ra chạy bằng 60 đến 75% vào) |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | `ease-in-out` | đổi trạng thái |
| `--ease-spring` | `linear()` lò xo vượt khoảng 4% (trình duyệt cũ: `cubic-bezier(0.34, 1.4, 0.64, 1)`) | `ease-spring` | số "chốt" vào vị trí |

Lớp có sẵn: `reveal` (M2) và `lift` (M4), khối `/* K3 */` cuối `styles/tailwind.css`; `animate-pop-in` (lớp nổi mở), `animate-fade-up` (lớp phủ), `animate-fade-in` (vùng nội dung khi không có View Transitions), `animate-settle` và `.motion-settle` (nhịp chốt), `animate-grow-x` (cũ, thay bằng `BarGrow`), `animate-skeleton` (khung xương đang tải thở bằng opacity 1 xuống 0,45, `--motion-story`, lặp qua lại; keyframe `skeleton` ở `tailwind.css`, giảm chuyển động thì `animation: none`, đứng yên), `keep-motion` (vòng xoay đang tải vẫn quay khi giảm chuyển động).

API (import từ `src/components/motion`, `AnimatedNumber` từ `src/components/ui`; demo ở `/ui-kit`). Dùng, không viết lại:

| Thành phần | Prop | Ghi chú |
|---|---|---|
| `LedgerRun` | `ledger, evidence?, mode='auto'\|'scroll', progress=0..1, duration=1600, title, showLink=true, play=true, onDone, className` | chữ ký. `ledger` nhận nguyên `/trust/health` hoặc dạng phẳng `{raw, spam, inauthentic, pendingNotCounted, pendingCounted, aged, counted}`; số cuối luôn bằng `countedForMetrics`. `play={false}` hiện ngay số cuối như giảm chuyển động. Chỉ `/dashboard` chạy, và chỉ lần đầu mỗi phiên trình duyệt (`sessionStorage` khóa `cr-ledger-run`); `/login` và `/trust` luôn `play={false}`. Hàm thuần `src/lib/ledgerRun.js`. |
| `AnimatedNumber` | `value, from=0, decimals=0, signed, unit, unitClassName, className, duration=700, settle=true` | đếm khi vào khung nhìn, chốt nhẹ ở cuối; đếm bằng ghi textContent qua ref, không setState mỗi khung |
| `.scroll-hint-x` (lớp CSS) | gắn cùng `overflow-x-auto` | khung cuộn ngang mờ 24 px ở mép còn nội dung, theo `scroll()` timeline, không JS; đã gắn cho `Tabs`, `Segmented` và các bảng |
| `ChartReveal` | `as='div', threshold=0.3, className` | mở biểu đồ bằng `clip-path` từ trái, một lần, `--motion-long` |
| `BarGrow` | `value 0..1, grow=true, start?, className` | chỉ phần tô, `scaleX`; rãnh do trang vẽ (`overflow-hidden`) |
| `Pulse` | `trigger, as='div', className` | một nhịp nền `--accent-dim` mỗi khi `trigger` đổi; thay chấm trạng thái |
| `Stagger` | `as='div', active=false, runKey, step=40` | lệch nhịp chỉ sau thao tác, không khi tải trang; tối đa 12 dòng |
| `PageEnter` (M1) | `as='div', max=4, local=false, onDone, className` | màn vào trang: 4 con trực tiếp đầu đi từ `opacity 0, translateY(12px)` về 0, `--motion-medium` `--ease-out`, lệch 60ms. Chỉ chạy lúc gắn (route đổi thì gắn mới, vì `RouteTransition` đặt key theo `pathname`); lọc, đổi `?tab=`, dữ liệu về không chạy lại. Là thẻ bọc thay cho thẻ gốc của trang: `<PageEnter className="cx pt-2">…</PageEnter>`. Web Animations với `fill: backwards`, không có lớp CSS chờ, nên tắt JS vẫn thấy đủ. Giảm chuyển động: không chạy, `onDone` gọi ngay. `local` chỉ cho bản dựng thử trong trang (`/ui-kit`). Hằng `ENTER_RISE`, `ENTER_STEP`, `ENTER_MAX` trong `motion/tokens.js`. |
| `usePageEntered()` | trả `[entered, onEntered]` | cổng "M1 đã xong": nối `onEntered` vào `onDone` của `PageEnter`, dùng `entered` để mở số đếm. Giảm chuyển động thì `entered` đúng ngay; có chốt 1500ms phòng animation bị chặn. |
| `RouteTransition` | | View Transitions khi bấm liên kết nội bộ; `navigate()` từ code rơi về `animate-fade-in`. Trang có `PageEnter` thì hai lớp mờ vào của khung (`vt-in` của View Transitions, `animate-fade-in`) nhường cho `PageEnter`, không chồng hai hiệu ứng; `PageEnter` tạm dừng ở khung đầu cho tới khi View Transition sẵn sàng (`motion/routeGate.js`). Trang chưa có `PageEnter` giữ mờ vào cũ. |
| `.reveal` (M2) | lớp CSS, không prop | hiện theo cuộn, thuần CSS: `animation-timeline: view()`, `animation-range: entry 0% entry 35%`, từ `opacity 0, translateY(16px), scale(0.985)`. `view()` lấy vùng cuộn tổ tiên gần nhất, tức `main.main-content`. Trình duyệt không có `animation-timeline` hoặc giảm chuyển động thì không có quy tắc nào chạy, khối hiện đủ. Chỉ cho khối nằm dưới màn đầu; không cho từng dòng của bảng hay luồng bình luận. |
| `.lift` (M4) | lớp CSS, không prop | cho thẻ bấm được (có `href` hoặc mở chi tiết). `@media (hover: hover) and (pointer: fine)`: rê thì `translateY(-2px)` kèm `--shadow-float`, `--motion-short`. Bóng ở `::after` chỉ đổi `opacity` (luật 1), nên phần tử đã dùng `::after` thì bọc thêm lớp ngoài mang `.lift`. `:focus-visible` và `:active` không nhấc (chỉ vòng focus chung). Giảm chuyển động: có bóng, không dịch chuyển. Điện thoại: không có gì. |
| Khung ngắm tài khoản (`components/auth/AuthShell.jsx`, CSS `.auth-corner`, `.auth-pane` trong `index.css`) | `useAuthFlow()` trả `go(to, {state})`, `frame(el)`, `setHome(el)`; mảnh dùng chung ở `auth/parts.jsx` (`AuthLink`, `BackLink`, `Pane`, `useFocusFrame`) | chữ ký riêng của `/auth`, `/login`, `/signup`: hai góc cùng nét logo A2 (14px, màu `--accent`, không san hô) ôm thứ đang được chọn (rê, focus), chỉ dịch bằng transform `--motion-short`. Đổi trang: View Transitions, ô cũ ra `--motion-micro` lùi 20px, ô mới vào `--motion-medium` trễ một nhịp micro, tiến 24px theo hướng (`--auth-dir`); hai góc là hai lớp riêng nên bay sang chỗ mới. Không có API hoặc nút Back: Web Animations cho ô mới. Lần mở đầu dùng `PageEnter`. Giảm chuyển động: không mở View Transition, không animation. |
| `useReducedMotion()`, `prefersReducedMotion()` | | nơi duy nhất đọc media query bằng JS |
| `useInView(ref, { threshold=0.25, rootMargin, enabled })` | | trả true một lần; không có IntersectionObserver thì coi như đã thấy |
| `Skeleton`, `SkeletonLines`, `SkeletonBlock` (`src/components/ui/Skeleton.jsx`) | `className, as` / `lines, lineClassName` / `label, as` | khung xương theo đúng hình nội dung sắp về, thay chữ "Đang tải"; `SkeletonBlock` đặt `role="status"`, `aria-busy` và câu ẩn cho trình đọc màn hình. Mỗi khối dữ liệu có đủ: đang tải (khung xương), rỗng (`EmptyState`), lỗi (`EmptyState variant="error"` + nút thử lại), đủ. |

Luật:

| # | Luật |
|---|---|
| 1 | Chỉ animate `transform`, `opacity`, `clip-path`. Transition màu (`background-color`, `color`, `border-color`) trong `duration-micro` cho trạng thái nút là được. Không `transition: all`, không animate width, height, top, left. |
| 2 | Luôn có nhánh `prefers-reduced-motion: reduce`: khối cuối `index.css` đưa mọi `--motion-*` về 0 và kết thúc mọi animation ngay. Trạng thái mặc định của mọi lớp chuyển động là "đã hiện đủ"; JS chỉ thêm trạng thái chờ khi sắp chạy, nên tắt JS vẫn thấy nội dung. |
| 3 | Tối đa **một** màn vào trang có dàn dựng mỗi trang (M1). Được thêm (đã duyệt, kế hoạch 12.2): **một kiểu duy nhất** hiện theo cuộn cho khối nằm dưới màn đầu (M2, `reveal`); thẻ bấm được nhấc 2px khi rê, chỉ thiết bị có chuột (M4, `lift`). Không được: mỗi khối một kiểu riêng, nảy, xoay, phóng to quá 2%, hover nhún trên thẻ không bấm được. Ba thứ này do K3 viết (`PageEnter`, `.reveal`, `.lift`, bảng API trên); lớp không khí trôi theo cuộn của K1 thuộc cùng luật. M6: số trong khối đầu trang (phép trừ chạy, ba số của "Cửa hàng đang thế nào") chỉ bắt đầu đếm sau khi `PageEnter` báo xong; ở `/dashboard` nối bằng `usePageEntered`. |
| 4 | Chuyển động do người thao tác (mở, gập, lọc, xác nhận) thì khuyến khích. |
| 5 | Không thư viện animation lớn (framer-motion, GSAP). CSS, hook tự viết, Web Animations API, View Transitions. Riêng trang giới thiệu dùng engine `src/vendor/scrollcraft` chép nguyên, không sửa. |

## 6. Component (`src/components/ui`)

| Thành phần | API | Luật |
|---|---|---|
| `Button` | `variant: primary\|secondary\|ghost\|danger\|link`, `size: sm 32\|md 40\|lg 48`, `icon`, `iconRight`, `loading`, `block`, `pressed`, `as` | một nút chính mỗi vùng thao tác; `lg` chỉ ở trang giới thiệu; `outline`, `soft` cũ ra `secondary`; đang tải giữ chữ, thay biểu tượng bằng vòng xoay `keep-motion` |
| `IconButton` | `icon`, `label` (bắt buộc), `variant: glass\|ghost\|danger\|primary`, `size: 'sm' 32\|'md' 40\|số px`, `pressed`, `loading`, `badge` | luôn có `label` cho trình đọc màn hình |
| `Popover` | `as`, `className` | bề mặt chung `OVERLAY_SURFACE` (`glass-float rounded-surf`: kính nổi, `--shadow-float`), `z-[150]`, `animate-pop-in`; chỗ đặt và cách đóng do nơi gọi giữ |
| `MenuItem` | `active`, `icon`, `hint` | đang chọn: nền `accent-dim` + dấu tích |
| `ChartTooltip` | `title`, `children` | truyền vào `content` của Recharts Tooltip; số tabular-nums |
| `Modal` | `open, onClose, title, description, icon, tone: accent\|crit\|ok, children, footer, size: sm\|md\|lg` | `glass-float` trên `Backdrop` (`--scrim` và `blur(3px)`); câu hỏi ngắn, xác nhận; `tone="crit"` cho thao tác không hoàn tác. Thay `window.confirm/alert`. |
| `Drawer` | `open, onClose, title, subtitle, children, footer, width=520` | `glass-float`; xem chi tiết bên phải |
| `Backdrop` | `onClose` | lớp phủ `--scrim` dùng chung của Modal, Drawer |
| `Toast` | `show`, `tone: ok\|crit`, `children` | `glass-float`; báo kết quả; lỗi dùng `tone="crit"` (không mở hộp thoại) |
| `Chip`, `ChipGroup` | `active, onClick, icon, count` / `options, value, onChange, label` | lọc nhanh, 32px |
| `Segmented` | `options, value, onChange, label, size: sm\|md` | đổi chế độ xem trong một panel |
| `Tabs` | `tabs, value, onChange` | đổi khu vực trang, gạch chân; đồng bộ `?tab=` |
| `SELECTED` | `'border-accent bg-accent-dim text-accent-hi'` | một ngôn ngữ "đang chọn" cho Chip, Segmented, MenuItem, nút `pressed`. Tô đặc nhấn chỉ cho nút chính. |
| `fieldClass({ size: sm\|md, error, multiline })` | | diện mạo ô nhập cho ô tự dựng; `TextField`, `TextArea`, `Select` dùng sẵn. Lỗi luôn có chữ, không chỉ đổi viền. |
| `Switch`, `Checkbox`, `RadioCards` | | `Switch` là role switch thật |
| `Badge` | `tone: neutral\|accent\|crit\|high\|med\|ok\|blush\|sky`, `icon`, `mono` | huy hiệu chữ nhỏ; mức độ dùng `SeverityBadge level` (màu + biểu tượng + chữ) |
| `GlassPanel` | `as, tone: soft\|strong, glow: null\|crit\|high` | bề mặt duy nhất cho panel số liệu: nền `--glass-panel` mờ một phần, viền 1px, mép sáng, `rounded-surf`, không backdrop-filter. Chữ nhỏ dày đặc đặt trong khối `paper` đặc. Không thẻ lồng thẻ: bên trong panel chia bằng hàng kẻ (`border-line-soft`), `Stat` (kẻ trên, không khung) |
| `paper` (lớp CSS) | `className="paper p-3"` | nền đặc cho vùng chữ dày trong panel kính (mục 4, Kính); demo ở `/ui-kit`, mục Kính |
| Khác | `PageHeader`, `PanelHeader`, `SectionLabel`, `Stat`, `ProgressBar`, `Stepper`, `EmptyState`, `Pager`, `EvidenceBar` | trạng thái rỗng dùng `EmptyState` |

**Vùng chạm trên màn cảm ứng (16/11):** trên máy có chuột, control giữ cỡ ở bảng trên. Trên màn cảm ứng (`pointer-coarse:`), mọi control cao tối thiểu 40px: `Button sm`, nút link, `Chip`, `Segmented`, `Tabs`, nút lọc ở `FilterBar`, ô số trang của `Pager`, nút sắp xếp cột tự cao lên 40px; `IconButton` dưới 40px giữ nguyên hình nhưng có lớp `::before` trong suốt nới vùng chạm ra 40px; `Switch` nới lớp `::after`. Control tự dựng mới có `h-8` thì thêm `pointer-coarse:h-10`.

**Kho chưa có dữ liệu (16/11):** Tổng quan thay bằng `shell/StartGuide.jsx` (ba cách có dữ liệu, mỗi cách một nút tới đúng chỗ), các trang số liệu khác có một dòng `NoDataNotice` ở đầu nói số 0 là vì chưa có dữ liệu. Không bao giờ để trạng thái "không có việc, mọi chỉ số bình thường" hiện trên 0 dữ liệu. Biết kho trống bằng `useWorkspaceEmpty()` (`lib/workspaceEmpty.js`).

**Lịch live (16/11):** Trang `/live` có một `GlassPanel` "Lịch live" (`live/Schedule.jsx`) dưới danh sách phiên: nhóm theo ngày ("Hôm nay", "Ngày mai", "Thứ năm, 20/11"), mỗi dòng mở đầu bằng giờ `tabular-nums` rồi tên và `Badge` trạng thái, các nút thao tác nằm cùng hàng ở màn rộng và xuống dòng ở 390 px; thêm và sửa trong `Modal` với ô `datetime-local` sẵn có của trình duyệt, không thêm thư viện chọn ngày.

**Quản gia (16/11):** Trang `/butler` dùng hai thành phần đặc thù trong luồng trò chuyện: (1) **Phiếu việc có số (`butler/TaskTickets.jsx`)** dựng bằng `<ol>` thật vì số thứ tự (`1`, `2`, `3`, đặt `text-heading font-semibold tabular-nums text-ink-hi` bên trái) là tay cầm lệnh để chủ shop nhắn `"xem 2"`, `"duyệt 2"` trên Zalo hoặc bấm nút tương ứng trên web; mỗi dòng có `SeverityBadge`, tiêu đề, lý do tối đa 2 dòng và các nút thao tác chia bằng kẻ ngang `border-line-soft`, không thẻ lồng thẻ. (2) **Thanh xác nhận (`butler/ConfirmBar.jsx`)** đặt trên nền đặc `paper p-3 rounded-ctrl` ở tin cuối khi có lệnh ghi hai bước đang chờ (`duyệt`, `bỏ qua`, `thu thập`), gồm câu hỏi xác nhận, nút chính theo tên hành động và nút `ghost` "Thôi".

**Bàn điều khiển máy chủ (20/11):** Phần quản trị (`/admin`, `/admin/users`, `/admin/users/:id`, `/admin/audit`) tách riêng thành gói lazy ngoài `MainLayout` với khung thanh trên `AdminLayout` (`glass-chrome`, tối đa `1200px` căn giữa, ba tab đồng bộ URL, nút `Mở ứng dụng` thu thành `IconButton` dưới 60rem, đổi sáng tối và menu tài khoản). Trang `/admin/login` giữ bố cục hai cột với khối mực ba lớp (`admin/AdminInk.jsx`: lưới ngang 28px trên `--sheet-rule`, hai góc khung ngắm A2 ôm tiêu đề cách 24px, chữ thật đứng yên; dịch tối đa 4px/8px theo con trỏ mịn, tắt khi giảm chuyển động; thu thành dải 160px trên điện thoại). Vật chữ ký là **Sổ tài khoản** (`admin/Accounts.jsx`): bảng thật trong khối `paper`, dòng cao 56px mở `Drawer` 560px qua URL (`/admin/users/:id`) và trả focus về đúng dòng khi bấm `Esc`; điện thoại chuyển thành danh sách dòng kẻ; mọi lọc (`q`, `status`, `sort`, `page`) nằm trên URL. Hộp thoại thao tác (`admin/AccountActions.jsx`) và hộp buộc đổi mật khẩu tạm (`auth/ForcePasswordChange.jsx`) dùng chung `Modal` (bổ sung `dismissible={false}` để chặn đóng khi `mustChangePassword = true`); mọi thao tác ghi dòng mới vào `admin_audit` và chạy một nhịp `Pulse`.

Trạng thái mọi control (xem `/ui-kit`, 8 trạng thái): mặc định, rê (đổi một bước màu, chỉ trên thiết bị có chuột), nhấn (lún 1px, tức thì), focus-visible (viền ngoài 2px `--accent`, cách 2px, hiện ngay; ô nhập lõm vào trong), tắt (mờ 55%, con trỏ cấm, `disabled` thật), đang tải (`aria-busy`), lỗi (chữ), đã chọn (`SELECTED`, `aria-pressed`).

## 7. Logo A2 "khung ngắm" (`src/components/Logo.jsx`)

| Mục | Giá trị |
|---|---|
| SVG | `viewBox="0 0 16 16"`; `path d="M2.5 6.5V13.5H6.5 M13.5 9.5V2.5H9.5"`, `fill="none"`, `stroke-width="3"`, `stroke-linecap="round"`, `stroke-linejoin="miter"`; `circle cx="8" cy="8" r="2"` |
| Màu | nét `var(--text-hi)` của nền đang đứng (navy trên sáng, trắng trên tối và khối mực); chấm `var(--logo-dot)` = san hô. Không nền, không vòng tròn, không gradient. |
| API | `LogoMark({ size=28, title, colors={ ink, dot } })`; `Logo({ size: sm\|md\|lg, showTagline, tagline, markSize })`; `LogoWordmark`. Chữ "Customer Radar" một màu `text-ink-hi`. |
| Cỡ | `Logo` sm 24, md 30, lg 44; thanh bên gập `LogoMark size={28}`; thanh bên mở `Logo size="sm"`; đăng nhập `Logo size="md"`; trang giới thiệu 26; bìa PDF 24 với `colors={{ ink: REPORT.logoInk, dot: REPORT.logoDot }}` (hex vì html2canvas); `/ui-kit` 56; favicon `public/favicon.svg`. |

## 8. Chữ và số trong giao diện

| Mục | Luật |
|---|---|
| Số | kiểu Việt: 2,45%; 14.128; tỉ lệ dưới 1% giữ 2 chữ số (0,04%) |
| Khoảng | viết "20 đến 30" |
| Ô trống | hiện "—" |
| Thuật ngữ | không z, p, EWMA trong chữ cho quản lý; chỉ trong "Số liệu kiểm định" (`font-code`) |
| Từ cho chủ shop | "Có chứng từ", "AI đoán", "Đã mua thật", "Khách không hài lòng", "Độ tin số liệu" |
| Ngôn ngữ | giao diện, comment, commit tiếng Việt |
| Số khớp | số trên sổ đối chiếu bằng số "được tính" ở mọi trang; không bịa số, lời khen, logo khách hàng |

**Danh sách cấm** (chép đúng mục 2 kế hoạch): không dùng dấu "·" nối chuỗi, mũi tên "→" dán vào chữ hay nút, nhãn IN HOA hay giãn chữ, chữ "tuyệt đối", emoji, chấm tròn trạng thái trang trí, **vòng tròn, đồng hồ đo, biểu đồ donut, vòng radar quét**, thẻ lồng thẻ, sọc màu bên trái thẻ, gradient tím sang xanh, chữ gradient, bóng phát sáng.

## 9. Thêm token hay component mới thì sao

| Bước | Việc |
|---|---|
| 1 | Tìm trong file này trước; gần đúng thì dùng cái có sẵn. Không mã màu trần, không `text-[..]`, không bo góc hay thời lượng tự đặt trong component. |
| 2 | Màu mới: thêm giá trị thô ở tầng 1 (`--họ-độsáng`), vai ở tầng 2 **cả khối sáng và khối tối**, rồi ánh xạ lớp trong `@theme inline` của `tailwind.css` (`--color-ten: var(--vai)`). Token riêng một thành phần ở tầng 3. |
| 3 | Đo tương phản: thêm cặp vào `.hallmark/contrast-F1.mjs` (sáng và tối; bản in thì `--print` và `REPORT`), đạt 4,5:1 chữ, 3:1 đồ họa; ghi số vào khối chú thích đầu `index.css`. |
| 4 | Chuyển động mới: dùng `--motion-*`, `--ease-*`; có nhánh giảm chuyển động; cập nhật `components/motion/tokens.js` nếu đổi số. |
| 5 | Component mới: đặt ở `src/components/ui` hoặc `motion`, xuất qua `index.js`, thêm đủ 8 trạng thái vào `/ui-kit`. |
| 6 | Cập nhật file này trong cùng commit. Token không còn ai dùng thì xóa (cách đếm và danh sách đã xóa ở F1-06: `.hallmark/F1-06-token-xoa.md`). |
| 7 | Kiểm: `npm run lint`, `npm run build`, `node C:/Users/DELL/.claude/skills/hallmark/scripts/sloplint.mjs src --genre modern-minimal --scope app` (bỏ kết quả `src/vendor`), ảnh sáng, tối, 390px. |

**Góp ý nhóm 19/11 (bớt chữ, nhìn là hiểu):** (1) Việc gấp nhất và Việc hôm nay dùng chung `dashboard/TaskCard.jsx`: thẻ gập chỉ còn nhãn mức độ (biểu tượng + chữ), tên vấn đề và mũi tên `ChevronDown` (mở ra xoay 180 độ thành mũi tên lên); bấm cả đầu thẻ mới hiện số liệu, đề xuất, nút Chấp nhận / Bỏ qua. Nền cả thẻ nhuộm theo mức độ (Khẩn `bg-crit/12`, Gấp `bg-high/12`, Nên làm `bg-raised`), không sọc trái, không bóng. Việc hôm nay chia nhóm theo nguồn, mỗi nhóm một tiêu đề dạng nhãn nền `bg-raised` có biểu tượng và số đếm, thẻ xếp lưới 1, 2, 3 cột. (2) Sổ đối chiếu có thanh xếp chồng ngang (phần được tính, rác, nghi ảo, chờ duyệt, quá cũ) với ô màu làm chú giải ở từng dòng; vẫn không dùng biểu đồ tròn. (3) Danh sách cảnh báo ở /risk nhuộm theo trạng thái: chờ xử lý theo mức độ (Nghiêm trọng đỏ, Cao cam, Trung bình viền vàng), đã chấp nhận xanh, đã bỏ qua xám mờ; dòng đang chọn có viền ngoài `outline-accent`. Nút lọc mức độ và trạng thái dùng `Chip tone` (crit, high, med, ok): chưa chọn viền và chữ theo màu trên nền rất nhạt, chọn thì nền màu đậm hơn và chữ đậm; luôn kèm biểu tượng. (4) Tiêu đề khu vực tách khỏi nội dung bằng ba tín hiệu cùng lúc: cỡ 20 px so với thân 14 px, đậm 700 so với 400, và ô biểu tượng màu đứng trước.
