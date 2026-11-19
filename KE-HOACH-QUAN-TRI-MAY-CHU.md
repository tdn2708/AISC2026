# Kế hoạch: tài khoản quản trị máy chủ và bàn điều khiển tài khoản

Người đọc: Gemini (Antigravity), làm việc trực tiếp trong repo `d:\03-DuAn\AISC2026`.
Người duyệt: chủ dự án. Viết ngày 20/11/2026.

Đọc hết file này trước khi sửa dòng nào. Làm đúng thứ tự giai đoạn. Hết mỗi giai đoạn chạy
đủ lệnh kiểm ở mục "Xong khi" rồi mới sang giai đoạn sau. Gặp chỗ kế hoạch không khớp code
thật thì dừng, ghi vào `BAO-CAO-QUAN-TRI.md` (mục 11), không tự đoán.

---

## 0. Luật cứng (vi phạm là hỏng việc)

1. **Không đọc, không in, không sửa, không commit `.env`** ở bất kỳ thư mục nào. Không chép
   giá trị bí mật vào code, test, log hay báo cáo: token GitHub, `PII_SALT`, token HF, khóa API,
   `WRITE_KEY`, `ZALO_BOT_TOKEN`, `ZALO_WEBHOOK_SECRET`, chuỗi `mongodb+srv`, `ADMIN_PASSWORD`.
2. **Không đụng bản đang chạy thật** (Render, Vercel, Atlas của bản thật). Không `git push`.
   Không gọi API trên `*.onrender.com` hay `*.vercel.app`.
3. **Chạy thử cục bộ luôn dùng kho thử:**
   `MONGODB_DB=customer_radar_ui_test MONGODB_REAL_DB=customer_radar_ui_test_real AUTO_COLLECT=0`.
   Tài khoản thử nằm ở `customer_radar_ui_test_auth`, không phải kho thật.
4. **Không commit, không push** (đúng `GEMINI.md`). Chỉ sửa cây làm việc. Hết mỗi giai đoạn, ghi
   vào báo cáo (mục 11) tiêu đề commit đề xuất và danh sách file đã sửa. Claude đọc diff, chạy lại
   test rồi commit; chủ dự án duyệt push.
5. Không sửa `backend/evaluation/results.json`, `handoff-customer-radar.md`, `src/vendor/**`,
   `.github/**`. Không viết bí mật vào bất kỳ file nào (kể cả báo cáo).
6. Không tắt tiến trình node theo kiểu quét hết. Chỉ dừng đúng tiến trình mình mở (theo cổng 5000
   và 5199).
7. Tìm chữ trong code bằng công cụ tìm kiếm có sẵn của agent hoặc `git grep`. Không dùng
   `findstr /s`, `grep -r`, `Select-String -Recurse`: chúng quét cả tệp bí mật bị gitignore.
8. Repo có hook gác cửa `.agents/hooks.json` + `.agents/guard.js`: nó chặn cứng các việc ở mục này
   và trả lý do. Bị chặn thì đọc lý do và đổi cách làm; không tìm cách vượt, không sửa hai tệp đó.
9. Không thêm thư viện npm mới. Mọi thứ cần đã có: React 19, react-router, axios, lucide-react,
   Tailwind v4, Express, MongoDB driver, `crypto` của Node.

---

## 1. Mục tiêu

Ta muốn **một tài khoản quản trị máy chủ**. Đăng nhập bằng tài khoản đó thì vào thẳng
**bàn điều khiển máy chủ**, nơi xem và điều khiển các tài khoản khác: ai đang dùng, đăng nhập
lần cuối khi nào, đang mở bao nhiêu phiên; khóa hoặc mở khóa, đăng xuất khỏi mọi máy, đặt lại
mật khẩu, đổi vai trò, xóa tài khoản; xem sức khỏe máy chủ; mọi thao tác được ghi nhật ký.

Tài khoản thường đăng nhập vẫn vào `/dashboard` như cũ, không thấy gì của phần quản trị.

### Ngoài phạm vi (không làm)

- "Đăng nhập thay người khác" (impersonate). Quá rủi ro cho bản thi; không làm, kể cả bản chỉ đọc.
- Sửa dữ liệu phản hồi, cảnh báo của shop từ bàn quản trị. Dữ liệu là kho chung (demo, real),
  không thuộc riêng tài khoản nào.
- Gửi email. Hệ thống không có dịch vụ email; mật khẩu tạm hiện một lần cho quản trị viên.
- Đổi giao diện các trang có sẵn ngoài những chỗ mục 6 nói rõ.

---

## 2. Hiện trạng (đã đọc code, đừng làm lại việc này)

| Thứ | Ở đâu | Điều cần biết |
|---|---|---|
| Tài khoản, phiên | `backend/services/auth.js` | `users { email, name, shop, passwordHash, createdAt, lastLoginAt }`, `auth_sessions { tokenHash, userId, createdAt, expiresAt }` có TTL. Băm scrypt. Bộ đệm phiên 5 phút (`cache`, `remember`, `forgetUser`). `publicUser(u)` là thứ duy nhất gửi về trình duyệt. `requireSession` gắn `req.user`. |
| API tài khoản | `backend/routes/auth.js` | `/signup`, `/login` (giới hạn IP + khóa email 15 phút sau 10 lần sai), `/logout`, `GET/PATCH /me`. |
| Nối vào máy chủ | `backend/server.js` dòng ~115-186 | `authDb = client.db(MONGODB_AUTH_DB \|\| <db>_auth)`; `ensureAuthIndexes`, `ensureDemoAccount`; `app.use('/api/auth', ...)` rồi `app.use('/api', auth.requireSession(authDb))`; `/api/butler` mount sau đó. |
| Sức khỏe tiến trình | `backend/services/process_health.js` | `snapshot()`, `loopDelay()`, `recentErrors(windowMs)`. |
| Quản gia, Zalo | `backend/services/butler/store.js`, `outbox.js`, `zalo.js` | Liên kết Zalo theo `userId` ở `authDb` (xem `store.getLink`, `store.unlink`, `outbox.stats`). Collection theo người: `butler_links`, `butler_messages`, `butler_outbox` (chỉ mục ở `store.js` dòng 25-40). |
| Tài khoản mẫu | `auth.DEMO_ACCOUNT` (`demo@customerradar.vn`) | Mật khẩu công khai, nhiều người dùng chung. Không được khóa, xóa, đổi mật khẩu, đổi vai trò. |
| Web: phiên | `src/lib/auth.js` | `getSession`, `currentAccount`, `login`, `logout`, `refreshAccount`, `safeNext`, sự kiện cửa sổ `cr-auth`. |
| Web: định tuyến | `src/App.jsx` | `ProtectedRoute`, `AuthGate` (đã đăng nhập thì `Navigate` tới `safeNext(next)`), `MainLayout` (thanh bên + thanh trên). |
| Web: đăng nhập | `src/components/Login.jsx`, `src/components/auth/AuthShell.jsx`, `parts.jsx` | Khung chung có khối mực bên trái, "khung ngắm" hai góc theo ô đang focus. |
| Hệ thiết kế | `DESIGN.md` (đã khóa), `src/index.css`, `src/styles/tailwind.css` | Token màu, cỡ chữ, thành phần `ui/`. **Đọc DESIGN.md mục token, thang chữ, thành phần và Danh sách cấm trước khi viết JSX.** |
| Test | `backend/test/run_tests.js` (`test(name, fn)`, `testAsync`) | Chạy `cd backend && npm test`. Thêm test vào cuối file theo đúng kiểu có sẵn. |

---

## 3. Thiết kế hệ thống

### 3.1 Mô hình dữ liệu (thêm trường, không đổi trường cũ)

`users` thêm:

| Trường | Kiểu | Mặc định khi thiếu | Ý nghĩa |
|---|---|---|---|
| `role` | `'admin' \| 'user'` | `'user'` | Vai trò. Bản ghi cũ không có trường này là `user`. |
| `status` | `'active' \| 'locked'` | `'active'` | Bị khóa thì không đăng nhập được, mọi phiên bị xóa. |
| `lockedAt`, `lockedReason`, `lockedBy` | Date, string ≤ 200, ObjectId | `null` | Ai khóa, lúc nào, vì sao. |
| `mustChangePassword` | boolean | `false` | Bật sau khi quản trị viên đặt lại mật khẩu. |
| `passwordChangedAt` | Date | `null` | |

Collection mới ở `authDb`: `admin_audit`

```
{ at: Date, adminId: ObjectId, adminEmail: string, action: string,
  targetId: ObjectId|null, targetEmail: string|null, detail: object, ok: boolean }
```

`action` thuộc tập cố định: `login`, `lock`, `unlock`, `revoke_sessions`, `revoke_session`,
`reset_password`, `set_role`, `delete_user`. Chỉ mục: `{ at: -1 }`, `{ targetId: 1, at: -1 }`.
Không bao giờ ghi mật khẩu, mật khẩu tạm, token hay `tokenHash` vào `detail`.
Giữ tối đa 180 ngày: chỉ mục TTL `{ at: 1 }, { expireAfterSeconds: 180 * 86400 }`
(gộp với chỉ mục `{ at: -1 }` được thì chỉ cần TTL trên `at`).

### 3.2 Tạo tài khoản quản trị

Không có mật khẩu quản trị nào nằm trong code.

- Hàm mới `ensureAdminAccount(authDb, env = process.env)` trong `backend/services/auth.js`:
  - Đọc `ADMIN_EMAIL`, `ADMIN_PASSWORD`. Thiếu một trong hai thì không làm gì, trả `null`.
  - `ADMIN_PASSWORD` phải qua `passwordProblems()` và dài **ít nhất 12 ký tự**; không đạt thì
    `console.warn` một câu (không in mật khẩu) và không tạo.
  - Email đã có tài khoản: chỉ `$set: { role: 'admin', status: 'active' }`, **không** đổi mật khẩu,
    trừ khi `ADMIN_PASSWORD_RESET=1` (lúc đó băm lại mật khẩu, xóa mọi phiên của tài khoản này).
  - Chưa có: tạo mới `{ name: 'Quản trị máy chủ', shop: '', role: 'admin', status: 'active', ... }`.
  - Email trùng `DEMO_ACCOUNT.email` thì từ chối.
- Gọi trong `server.js` ngay sau `ensureDemoAccount`, log `Tài khoản quản trị: sẵn sàng (<email>).`
  hoặc `Tài khoản quản trị: chưa cấu hình ADMIN_EMAIL, ADMIN_PASSWORD.`
- Script `backend/scripts/make_admin.js`: `node scripts/make_admin.js --email x@y.z [--demote]`,
  nâng hoặc hạ vai trò một tài khoản đã có. Nạp `.env` bằng cách code có sẵn đang làm
  (xem đầu `server.js`), không in biến môi trường. Hạ vai trò thì gọi `forgetUser`.
- Chạy thử cục bộ: chủ dự án tự đặt `ADMIN_EMAIL`, `ADMIN_PASSWORD` trong terminal khi chạy
  backend. Gemini dùng giá trị chỉ để thử, đặt ngay trên dòng lệnh, ví dụ
  `ADMIN_EMAIL=admin.thu@customerradar.local ADMIN_PASSWORD=ThuNghiem2026x`, không ghi vào file.

### 3.3 Thay đổi ở `services/auth.js`

1. `publicUser(u)` thêm `role` (mặc định `'user'`), `status`, `mustChangePassword`. Vẫn không bao giờ
   có `passwordHash`.
2. Hàm thuần `roleOf(u)` trả `'admin'` hoặc `'user'`; `isLocked(u)`.
3. `lookupSession`: người dùng `isLocked` thì xóa phiên đó khỏi cache, trả `null`.
4. `createSession(authDb, user, { remember, admin })`: `admin: true` thì thời hạn **8 giờ**, bỏ qua
   `remember`. Ghi thêm `kind: 'admin' | 'user'` và `ua` (chuỗi User-Agent cắt 160 ký tự, để quản trị
   viên nhận ra máy) vào phiên. Không lưu IP thô; nếu muốn lưu thì lưu
   `sha256(ip + PII_SALT)` cắt 12 ký tự, lấy muối bằng cách `services/pii_salt.js` đang làm.
5. Hàm `requireAdmin` (middleware): không có `req.user` thì 401 `{ code: 'auth_required' }`;
   `roleOf(req.user) !== 'admin'` thì 403 `{ error: 'Tài khoản này không có quyền quản trị.', code: 'admin_required' }`.
   Khi `AUTH_REQUIRED=0` vẫn **không** cho qua: phần quản trị luôn cần phiên thật.
6. Export các hàm mới.

### 3.4 Thay đổi ở `routes/auth.js`

1. `/login`: sau khi mật khẩu đúng, tài khoản `locked` thì 403
   `Tài khoản đã bị khóa. Liên hệ quản trị viên để mở lại.` (chỉ nói sau khi mật khẩu đúng, để
   không lộ trạng thái cho người đoán mật khẩu).
2. `/login` nhận thêm `scope: 'admin'` (trang `/admin/login` gửi). Có `scope: 'admin'` mà tài khoản
   không phải admin thì 403 `Tài khoản này không có quyền quản trị.`, không tạo phiên.
   Admin đăng nhập (dù từ trang nào) thì `createSession(..., { admin: true })` và ghi
   `admin_audit` action `login`.
3. `POST /api/auth/password` `{ current, next }` (cần phiên): kiểm `current` bằng `verifyPassword`,
   `next` qua `passwordProblems`, khác `current`; đặt `passwordHash`, `passwordChangedAt`,
   `mustChangePassword: false`; xóa mọi phiên khác của người này (giữ phiên hiện tại);
   `forgetUser`. Tài khoản mẫu: 403 như `PATCH /me`. Giới hạn 5 lần / 10 phút.
4. `GET /me` trả `publicUser` mới (đã có role).

### 3.5 Service mới `backend/services/admin.js`

Hàm thuần (test không cần Mongo):

- `guard(actor, target, action, { adminCount })` trả `null` khi được phép, hoặc chuỗi lý do:
  - `target` là tài khoản mẫu và `action` khác `revoke_sessions`, `revoke_session`:
    `Tài khoản mẫu dùng chung nên không đổi được.`
  - `actor._id` trùng `target._id` và `action` thuộc `lock`, `delete_user`, `set_role`:
    `Không tự khóa, tự xóa hay tự đổi vai trò của chính mình.`
  - `set_role` hạ admin cuối cùng (`adminCount <= 1`), hoặc `delete_user`, `lock` admin cuối cùng:
    `Phải còn ít nhất một quản trị viên.`
- `tempPassword()`: 14 ký tự từ `crypto.randomInt`, bảng chữ bỏ ký tự dễ nhầm (`0 O o 1 l I`),
  bảo đảm có chữ và số, luôn qua `passwordProblems`.
- `adminUserRow(u, { sessions, zaloLinked })`: bản ghi gửi về bàn quản trị:
  `{ id, email, name, shop, role, status, isDemo, createdAt, lastLoginAt, lockedAt, lockedReason, sessions, zaloLinked, mustChangePassword }`.
- `sessionRow(s)`: `{ id: String(s._id), kind, ua, createdAt, expiresAt, current }`.
  **Không** trả `tokenHash`.
- `parseListQuery(q)`: chuẩn hóa `q` (≤ 80 ký tự), `status` thuộc `all|active|locked|admin`,
  `sort` thuộc `lastLogin|created|email`, `page` ≥ 1, `limit` 10..50 (mặc định 20).
  Tìm theo email hoặc tên: dùng regex đã thoát ký tự đặc biệt (viết hàm `escapeRe`), không ghép
  chuỗi người dùng nhập thẳng vào regex.

Hàm có Mongo: `audit(authDb, req, action, target, detail, ok)`, `countAdmins(authDb)`,
`revokeAll(authDb, userId, { exceptHash })` (xóa `auth_sessions` và `forgetUser`),
`deleteUserCascade(authDb, userId)`: xóa `users`, `auth_sessions`, và dữ liệu quản gia theo
`userId` ở `authDb`: `butler_links`, `butler_messages`, `butler_outbox` (đã kiểm: cả ba có chỉ mục
`userId`). Với `butler_link_codes` và `butler_pending`, mở `services/butler/store.js` và
`engine.js` xem bản ghi có `userId` không; có thì xóa theo `userId`, không thì bỏ qua (chúng tự hết
hạn bằng TTL). Không xóa `butler_incidents` (theo kho, không theo người).
Không xóa phản hồi, quyết định, nhật ký nghiệp vụ trong kho demo/real (chúng là của shop).

### 3.6 API mới `backend/routes/admin.js`, mount `/api/admin`

Mount trong `server.js` **sau** `app.use('/api', auth.requireSession(authDb))`:
`app.use('/api/admin', auth.requireAdmin, require('./routes/admin')({ authDb, workspaces }))`.
Mọi đường dưới đây giới hạn 60 lần / phút / IP; đường ghi giới hạn 20 lần / phút.
Bọc lỗi giống `wrap` trong `routes/butler.js`.

| Phương thức, đường | Vào | Ra | Ghi chú |
|---|---|---|---|
| `GET /overview` | | `{ server, accounts, recent }` | `server`: `uptimeSec`, `rssMb`, `rssLimitMb` (đọc `RSS_LIMIT_MB`, mặc định 512), `loopDelayMs` (p95 từ `loopDelay`), `errors5m` (`recentErrors`), `node` (`process.version`), `commit` (`RENDER_GIT_COMMIT` cắt 7 ký tự, thiếu thì `null`), `butler` (`isButlerEnabled()`, `zalo.health()` không có token), `workspaces` (số phản hồi mỗi kho bằng `countDocuments` có `maxTimeMS: 2000`, lỗi thì `null`). `accounts`: `total`, `active7d` (lastLoginAt trong 7 ngày), `locked`, `admins`, `openSessions`. `recent`: 8 dòng `admin_audit` mới nhất. Chỉ trả số thật đo được, thiếu thì `null`, không tự bịa. |
| `GET /users` | `q, status, sort, page, limit` | `{ items, total, page, pages, counts: { all, active, locked, admin } }` | `items` là `adminUserRow`. Đếm phiên bằng một `aggregate` `$group` theo `userId` chỉ trên các id của trang đang xem. |
| `GET /users/:id` | | `{ user, sessions, zalo: { linked, zaloName, linkedAt }, audit }` | `id` sai dạng thì 400. `audit`: 20 dòng gần nhất có `targetId` này. `sessions` đánh dấu `current` cho phiên của chính quản trị viên đang xem. |
| `POST /users/:id/lock` | `{ reason }` (bắt buộc, 3..200 ký tự) | `{ user }` | `guard`; đặt `status: 'locked'`, `lockedAt`, `lockedBy`, `lockedReason`; `revokeAll`; audit. |
| `POST /users/:id/unlock` | | `{ user }` | Xóa ba trường khóa; audit. |
| `POST /users/:id/sessions/revoke` | | `{ revoked }` | Xóa mọi phiên của người đó (nếu là chính mình thì giữ phiên hiện tại). |
| `DELETE /sessions/:sid` | | `{ ok }` | Xóa một phiên; không cho xóa phiên hiện tại của chính mình (409, bảo dùng nút Đăng xuất). |
| `POST /users/:id/reset-password` | | `{ tempPassword }` | `guard`; băm `tempPassword()`, `mustChangePassword: true`, `revokeAll`; audit **không** chứa mật khẩu. Trả mật khẩu tạm đúng một lần; header `Cache-Control: no-store`. |
| `POST /users/:id/role` | `{ role }` | `{ user }` | `guard` với `adminCount`; `forgetUser`; audit `{ from, to }`. |
| `DELETE /users/:id` | `{ confirmEmail }` | `{ ok }` | `confirmEmail` phải trùng email đích (không phân biệt hoa thường), sai thì 400; `guard`; `deleteUserCascade`; audit (giữ `targetEmail` để còn dấu vết). |
| `GET /audit` | `page, limit, action?` | `{ items, total, page, pages }` | Mới nhất trước. |

Mã lỗi: 400 dữ liệu sai, 403 `guard` từ chối (trả đúng câu của `guard`), 404 không thấy tài khoản,
409 xung đột. Mọi câu lỗi tiếng Việt, nói sai chỗ nào và làm gì tiếp.

---

## 4. Luồng trên web

```
Tài khoản thường:  /login ──đúng──> /dashboard            (như cũ)
Quản trị viên:     /login ──đúng──> /admin                (tự chuyển vì role = admin)
                   /admin/login ──đúng──> /admin          (trang riêng, gửi scope: 'admin')
                   /admin/login ──tài khoản thường──> báo "không có quyền quản trị", ở lại trang
Chưa đăng nhập mà mở /admin, /admin/* ──> /admin/login?next=/admin/...
Tài khoản thường mở /admin/* ──> trang "Không có quyền" có nút "Về Tổng quan"
mustChangePassword = true ──> mọi trang hiện hộp "Đặt mật khẩu mới" không đóng được tới khi đổi xong
```

Sửa cụ thể:

1. `src/lib/auth.js`: thêm `isAdmin = (u = currentAccount()) => u?.role === 'admin'`,
   `login({ ..., scope })` gửi `scope` khi có, `changePassword({ current, next })`,
   `homeFor(user)` trả `'/admin'` cho admin, `'/dashboard'` cho người thường. `safeNext(v)` giữ
   nguyên luật cũ, cộng thêm: người thường không được đi tới `/admin*`.
2. `src/App.jsx`:
   - `AuthGate`: điểm đến mặc định là `homeFor(currentAccount())` thay cho `/dashboard`.
   - Route mới, đặt **ngoài** `MainLayout` vì bàn quản trị có khung riêng:
     `/admin/login` (công khai, có gate riêng: đã là admin thì `Navigate('/admin')`),
     `/admin`, `/admin/users`, `/admin/users/:id`, `/admin/audit` bọc `AdminRoute`.
   - `AdminRoute`: chưa đăng nhập thì `/admin/login?next=...`; có phiên mà không phải admin thì
     `<AdminForbidden />`. Gọi `refreshAccount()` một lần khi vào để vai trò bị hạ có hiệu lực ngay.
   - Lazy load cả phần quản trị: `const Admin = lazy(() => import('./components/admin/AdminApp'))`
     để người thường không tải mã quản trị.
   - Trang Landing và `/auth` **không** có liên kết tới `/admin/login`. Chỉ ai biết đường mới vào.
3. Thanh bên và bảng lệnh của app thường: nếu `isAdmin()` thì thêm một mục "Bàn điều khiển máy chủ"
   (biểu tượng `ServerCog`) ở cuối nhóm, đi tới `/admin`. Người thường không thấy.
4. Hộp đổi mật khẩu bắt buộc: `src/components/auth/ForcePasswordChange.jsx`, dùng `Modal`
   (`tone="accent"`, không có nút đóng, `Esc` không đóng), ba ô: mật khẩu tạm, mật khẩu mới, nhập lại.
   Gắn ở `MainLayout` và `AdminLayout` khi `currentAccount()?.mustChangePassword`.
   Trang Cài đặt có thêm mục "Đổi mật khẩu" dùng cùng component ở dạng thường.

---

## 5. Thiết kế giao diện

Ba skill đã dùng để ra phần này: frontend-design (bám chủ đề, kế hoạch token, rà lại cho khỏi
na ná mẫu đại trà), Hallmark (màn hình ứng dụng: bám hệ thiết kế đã khóa, mật độ, bốn trạng thái,
trạng thái nằm trên URL), scroll-craft (chỉ lấy luật cứng và kỹ thuật tách lớp có chiều sâu cho
khối mực; không có câu chuyện cuộn vì đây là công cụ làm việc, không phải trang giới thiệu).

### 5.1 Chủ đề, người dùng, việc chính

- Chủ đề: phòng máy của một dịch vụ phân tích phản hồi. Người dùng là một hoặc hai người vận hành
  (chủ dự án, thành viên nhóm) mở trên máy tính, đôi khi trên điện thoại lúc demo.
- Việc chính của màn hình: **nhìn sổ tài khoản, chọn một người, ra một quyết định có ghi lại.**
- Vật chữ ký (thứ người ta nhớ): **Sổ tài khoản**. Cùng tinh thần với "sổ đối chiếu" của app:
  mỗi dòng là một tài khoản, đọc từ trái sang phải như một dòng sổ (ai, vai trò, trạng thái, lần
  cuối thấy mặt, đang mở mấy phiên). Thao tác nằm ở ngăn kéo bên phải, mỗi thao tác viết một dòng
  vào cột nhật ký ngay khi xong, nên quản trị viên thấy hành động của mình thành dấu vết.

### 5.2 Token (chỉ dùng token có sẵn trong `src/index.css`, không thêm màu)

| Vai trò | Token có sẵn | Dùng cho |
|---|---|---|
| Nền trang | `bg-canvas` | nền bàn điều khiển |
| Bề mặt bảng, ngăn kéo | `GlassPanel`, `paper`, `bg-(--surface)` | bảng sổ tài khoản (đặt trong `paper` vì chữ nhỏ dày) |
| Nền phụ (thanh trên, hàng lọc) | `bg-raised` | |
| Chữ | `text-ink-hi`, `text-ink-mid`, `text-ink-lo` | |
| Nhấn | `accent`, `accent-dim`, `accent-hi` | nút chính, dòng đang chọn, tab đang chọn. Không dùng cho trang trí |
| Trạng thái | `ok` (đang dùng), `crit` (đã khóa, thao tác phá hủy), `high` (RAM 70-85%, phải đổi mật khẩu), `med` | |
| Khối mực trang `/admin/login` | cùng token khối mực ở `AuthShell.jsx` | |

Chữ: Be Vietnam Pro như cả app (DESIGN.md: một họ chữ). Thang có sẵn: `text-xs` 13, `text-sm` 14,
`text-base` 16, `text-heading` 20 (đậm 700 kèm `TitleIcon`), `text-display` 26, `text-metric` 32.
Số luôn `tabular-nums`. Email trong bảng dùng chữ thường của app, **không** dùng font đơn cách.

### 5.3 Trang `/admin/login`

Dựng `src/components/admin/AdminLogin.jsx`. Không dùng lại `AuthShell` (nó gắn với ba trang tài
khoản và sổ đối chiếu), nhưng lấy cùng bố cục hai cột và cùng thành phần biểu mẫu
(`TextField`, `Button`, `Checkbox` không có; admin không có "Giữ đăng nhập").

```
┌─────────────────────────────────┬──────────────────────────────┐
│ KHỐI MỰC (3 lớp, mục 5.3.1)     │  [LogoMark] Customer Radar    │
│                                 │                              │
│  Bàn điều khiển máy chủ         │  Đăng nhập quản trị          │
│  (text-cover, 2 dòng)           │  Email           [_________] │
│                                 │  Mật khẩu        [_______][👁]│
│  Chỉ dành cho quản trị viên.    │                              │
│  Mọi thao tác đều được ghi lại. │  [ Vào bàn điều khiển ]      │
│                                 │                              │
│                                 │  Phiên quản trị tự hết sau   │
│                                 │  8 giờ.                      │
│                                 │  Không phải quản trị viên?   │
│                                 │  Về trang đăng nhập thường   │
└─────────────────────────────────┴──────────────────────────────┘
 Điện thoại: khối mực thu còn một dải cao 160px ở trên, biểu mẫu bên dưới.
```

(Ký hiệu 👁 trong khung chỉ là chỗ nút hiện mật khẩu; trong code dùng biểu tượng `Eye`/`EyeOff`
như `Login.jsx`, không dùng emoji.)

Chữ trên trang (đúng nguyên văn, không thêm):
- Tiêu đề khối mực: `Bàn điều khiển máy chủ`
- Câu dưới: `Chỉ dành cho quản trị viên. Mọi thao tác đều được ghi lại.`
- Tiêu đề biểu mẫu: `Đăng nhập quản trị`
- Nút: `Vào bàn điều khiển` (đang gửi: nút `loading`)
- Ghi chú: `Phiên quản trị tự hết sau 8 giờ.`
- Liên kết: `Về trang đăng nhập thường` tới `/login`
- Lỗi: dùng đúng câu máy chủ trả. Sai mật khẩu: câu chung có sẵn.

#### 5.3.1 Khối mực có chiều sâu (phần lấy từ scroll-craft, đã thu nhỏ cho một trang tĩnh)

Ba lớp chồng nhau trong khối mực, mỗi lớp là một phần tử riêng `position: absolute`:

1. **Lớp sau:** lưới kẻ mảnh như giấy sổ (đường ngang cách 28px) bằng
   `repeating-linear-gradient` trên token `--sheet-rule` pha mờ; không ảnh, không gradient màu.
2. **Lớp giữa:** hai góc "khung ngắm" cỡ lớn (đúng nét góc của logo A2, lấy lại SVG/CSS của
   `.auth-corner` trong `index.css`), đặt ôm khối chữ tiêu đề, cách mép chữ 24px.
3. **Lớp trước:** tiêu đề và câu dưới (chữ thật, không vẽ vào ảnh).

Chuyển động: chỉ khi có chuột (`@media (hover: hover) and (pointer: fine)`) và **không**
`prefers-reduced-motion`: theo con trỏ, lớp sau dịch tối đa 4px, lớp giữa 8px, lớp trước đứng yên,
bằng `transform: translate3d` cập nhật trong `requestAnimationFrame`, nội suy (lerp 0,12).
Rời chuột thì về 0 trong 240ms. Giảm chuyển động hoặc màn cảm ứng: ba lớp đứng yên, vẫn thấy rõ
chiều sâu vì lớp giữa đè lên lưới. Không bao giờ animate `width`, `height`, `top`, `left`.
Khi ô nhập ở cột phải đang focus, khung ngắm của biểu mẫu chạy như `Login.jsx`: dùng lại
`useFocusFrame` nếu tách được khỏi `AuthShell`, không tách được thì bỏ qua hiệu ứng này (ghi báo cáo).

### 5.4 Khung bàn điều khiển `AdminLayout`

Chỉ ba nơi đến nên dùng **thanh trên**, không dùng thanh bên (Hallmark: thanh bên chỉ khi hơn
khoảng bảy nơi đến).

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [LogoMark] Máy chủ Customer Radar   Tổng quan  Tài khoản  Nhật ký        │
│                                     ‾‾‾‾‾‾‾‾‾                            │
│                         [Mở ứng dụng]  [☾]  Quản trị máy chủ ▾ (Đăng xuất)│
└──────────────────────────────────────────────────────────────────────────┘
```

- Tab dùng `Tabs` có sẵn, đồng bộ với đường dẫn (`/admin`, `/admin/users`, `/admin/audit`).
- `Mở ứng dụng`: `Button variant="secondary"` tới `/dashboard` (quản trị viên vẫn xem được app).
- Nút đổi giao diện sáng tối: dùng lại cái của `Topbar` nếu tách được.
- Menu tài khoản: tên, email, `Đăng xuất`.
- Nội dung tối đa `max-w-[1200px]`, căn giữa, đệm `px-4 sm:px-6`. Màn 1920px thì lề hai bên rộng ra,
  bảng không giãn thêm.
- Dưới 60rem: tab cuộn ngang (Tabs đã tự làm), nút `Mở ứng dụng` thu thành `IconButton`.
- Tiêu đề tab trình duyệt: `Máy chủ | Customer Radar`, `Tài khoản | Customer Radar`, `Nhật ký | Customer Radar`.

### 5.5 Màn "Tổng quan" (`/admin`)

```
┌ Máy chủ ──────────────────────────────────────────────────────────────┐
│ Chạy liên tục      Bộ nhớ                     Độ trễ xử lý   Lỗi 5 phút │
│ 3 giờ 12 phút      214 / 512 MB  [████░░░░]   18 ms          0          │
│ Node v22.x  Bản 07b6de6                       Quản gia: bật, Zalo poll  │
└───────────────────────────────────────────────────────────────────────┘
┌ Tài khoản ───────────────────────┐ ┌ Việc quản trị gần đây ─────────────┐
│ 14 tài khoản                      │ │ 10:42  Khóa  lan@shop.vn           │
│ 9 đăng nhập trong 7 ngày          │ │        "spam đăng ký"              │
│ 1 đang khóa   2 quản trị viên     │ │ 10:40  Đặt lại mật khẩu  an@...    │
│ 11 phiên đang mở                  │ │ ...                                │
│ [Xem sổ tài khoản]                │ │ [Xem toàn bộ nhật ký]              │
└───────────────────────────────────┘ └────────────────────────────────────┘
┌ Kho dữ liệu ──────────────────────────────────────────────────────────┐
│ Mô phỏng  12.362 phản hồi        Thật  1.204 phản hồi                   │
└───────────────────────────────────────────────────────────────────────┘
```

(Số trong khung chỉ là chỗ đặt để thấy bố cục. Code chỉ hiện số API trả về; API trả `null` thì
hiện `Chưa đo được`, không hiện số giả.)

- Panel dùng `GlassPanel` + `PanelHeader` có `icon` (`Server`, `Users`, `ScrollText`, `Database`),
  đúng DESIGN.md mục tiêu đề khu vực. **Ô số liệu không có ô biểu tượng** (luật Hallmark cho số liệu).
- Bộ nhớ: `ProgressBar` có sẵn; dưới 70% màu `ok`, 70-85% `high`, trên 85% `crit`, kèm chữ
  `Ổn`, `Gần đầy`, `Sắp tràn` (không chỉ dựa vào màu).
- Chạy liên tục: viết bằng lời (`3 giờ 12 phút`, `2 ngày 4 giờ`), hàm `fmtUptime` thêm vào
  `src/lib/format.js`.
- Tự làm mới 30 giây một lần khi tab đang hiện (`document.visibilityState === 'visible'`), có nút
  `Làm mới` (`RotateCcw`). Không làm mới khi đang mở hộp thoại.
- Bốn trạng thái mỗi panel: đang tải (khung xương đúng hình số), lỗi (`EmptyState variant="error"`
  kèm `Thử lại`), trống (vd. nhật ký: `Chưa có thao tác quản trị nào.`), đủ.

### 5.6 Màn "Tài khoản" (`/admin/users`), vật chữ ký

```
[Tìm theo email hoặc tên______]   Tất cả 14  Đang dùng 13  Đã khóa 1  Quản trị 2   Sắp xếp: [Đăng nhập gần nhất ▾]
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ Tài khoản                    Vai trò     Trạng thái    Đăng nhập gần nhất   Phiên  Zalo │
├──────────────────────────────────────────────────────────────────────────────────────┤
│ Nguyễn Lan                   Người dùng  Đang dùng     Hôm nay 10:21        2      Đã nối│
│ lan@shop.vn                                                                           │
│ Tài khoản mẫu                Người dùng  Đang dùng     Hôm nay 09:02        5      —    │
│ demo@customerradar.vn  [Dùng chung]                                                   │
│ Trần An                      Người dùng  Đã khóa       12/11 14:00          0      —    │
└──────────────────────────────────────────────────────────────────────────────────────┘
                                                             Trang 1 / 1   [Pager]
```

- Bảng thật (`<table>`, `<th scope="col">`), đặt trong khối `paper`. Tiêu đề cột chữ thường cỡ
  `text-xs`, đậm vừa, không in hoa, không giãn chữ.
- Dòng cao 56px, cả dòng là một nút mở ngăn kéo (dùng `<tr>` có `tabIndex=0`, `Enter`/`Space` mở,
  hoặc một `<button>` phủ ô đầu; chọn cách nào thì phải đọc được bằng trình đọc màn hình).
- Dòng đang mở ngăn kéo: nền `accent-dim`. Dòng bị khóa: nền `crit/8` và huy hiệu
  `Badge tone="crit" icon={Lock}` "Đã khóa". Đang dùng: `Badge tone="ok"`. Quản trị viên:
  `Badge tone="accent" icon={ShieldCheck}` "Quản trị". Phải đổi mật khẩu: `Badge tone="high"`
  "Chờ đổi mật khẩu". Tài khoản mẫu: `Badge tone="neutral"` "Dùng chung".
- Ô trống hiện một gạch ngang ngắn `—` màu `ink-lo` có `aria-label="Không có"`.
  (Đây là ký hiệu ô trống trong bảng, không phải dấu gạch trong câu.)
- Lọc bằng `ChipGroup` (đã có `tone` từ commit 07b6de6: `Đã khóa` dùng `crit`, `Quản trị` không tone).
- Toàn bộ trạng thái lọc nằm trên URL: `?q=&status=&sort=&page=`. Ô tìm đợi 300ms sau phím cuối.
- Điện thoại (dưới 640px): bảng thành danh sách dòng kẻ (không thành thẻ lồng thẻ): dòng 1 tên +
  huy hiệu trạng thái, dòng 2 email, dòng 3 `Đăng nhập gần nhất ...` và số phiên.
- Bốn trạng thái: tải (6 dòng khung xương cao 56px), lỗi, trống theo bộ lọc
  (`Không có tài khoản nào khớp. Xóa bộ lọc`), đủ.

### 5.7 Ngăn kéo chi tiết tài khoản (`/admin/users/:id`)

Dùng `Drawer` có sẵn (`width=560`). Mở bằng URL nên tải lại trang vẫn mở đúng người; đóng thì về
`/admin/users` giữ nguyên query.

Thứ tự từ trên xuống (mỗi khối cách nhau bằng kẻ ngang `border-line-soft`, không thẻ lồng thẻ):

1. Tên (`text-heading`), email, huy hiệu vai trò và trạng thái. Bị khóa thì một dòng
   `Khóa lúc 12/11 14:00 bởi admin@...: "lý do"`.
2. **Thao tác** (hàng nút, chỉ hiện nút được phép theo `guard` phía web, phía máy chủ vẫn kiểm lại):
   - `Đăng xuất khỏi mọi máy` (`secondary`, biểu tượng `LogOut`)
   - `Đặt lại mật khẩu` (`secondary`, `KeyRound`)
   - `Khóa tài khoản` (`danger`, `Lock`) hoặc `Mở khóa` (`secondary`, `LockOpen`)
   - `Cấp quyền quản trị` / `Bỏ quyền quản trị` (`ghost`, `ShieldCheck`)
   - `Xóa tài khoản` (`danger` dạng `link` ở cuối, `Trash2`)
   Nút bị `guard` chặn thì không ẩn mà `disabled`, có dòng giải thích ngay dưới (chính câu của `guard`).
3. **Phiên đang mở**: danh sách dòng: loại (`Quản trị` hoặc `Ứng dụng`), máy (rút từ `ua`: trình duyệt
   + hệ điều hành, hàm `describeUa` trong `src/lib/format.js`, đọc không ra thì `Máy không rõ`),
   mở lúc, hết hạn lúc, nút `Đăng xuất phiên này` (`ghost`, `sm`). Phiên của chính mình ghi
   `Phiên này` và không có nút.
4. **Zalo**: `Đã nối với <tên Zalo> từ <ngày>` hoặc `Chưa nối Zalo`.
5. **Nhật ký về tài khoản này**: 20 dòng gần nhất, cùng kiểu dòng với màn Nhật ký.

Hộp thoại (dùng `Modal` có sẵn):

| Thao tác | Hộp thoại | Nút xác nhận |
|---|---|---|
| Khóa | `tone="crit"`, tiêu đề `Khóa tài khoản <email>?`, mô tả `Người này bị đăng xuất khỏi mọi máy và không đăng nhập lại được tới khi mở khóa.`, ô `Lý do` bắt buộc | `Khóa tài khoản` |
| Mở khóa | không cần hộp thoại; xong thì `Toast tone="ok"` `Đã mở khóa <email>` | |
| Đăng xuất mọi máy | `tone="accent"`, `Đăng xuất <email> khỏi <n> phiên?` | `Đăng xuất` |
| Đặt lại mật khẩu | bước 1 xác nhận (`tone="crit"`, `Mật khẩu cũ ngừng dùng được ngay. Người này phải đổi mật khẩu ở lần đăng nhập tới.`). Bước 2 hiện mật khẩu tạm cỡ `text-metric`, `tabular-nums`, nút `Chép mật khẩu` (`navigator.clipboard`, xong đổi chữ thành `Đã chép`), câu `Mật khẩu này chỉ hiện một lần. Gửi riêng cho người dùng.` Đóng hộp thoại thì xóa mật khẩu khỏi state. | `Đặt lại mật khẩu`, rồi `Xong` |
| Đổi vai trò | `tone="accent"`, nói rõ quyền mới làm được gì | `Cấp quyền` / `Bỏ quyền` |
| Xóa | `tone="crit"`, liệt kê sẽ xóa gì (tài khoản, phiên, liên kết Zalo và tin nhắn quản gia) và không xóa gì (dữ liệu phản hồi của cửa hàng), ô `Nhập email để xác nhận`; nút chỉ bật khi gõ đúng | `Xóa vĩnh viễn` |

Mỗi thao tác xong: `Toast` một câu theo đúng tên thao tác (`Đã khóa ...`, `Đã đăng xuất 3 phiên`,
`Đã cấp quyền quản trị cho ...`), dòng bảng và ngăn kéo cập nhật tại chỗ (không tải lại cả trang),
dòng nhật ký mới hiện ở đầu khối Nhật ký với một nhịp `Pulse` có sẵn. Lỗi: `Toast tone="crit"`
bằng câu máy chủ trả.

### 5.8 Màn "Nhật ký" (`/admin/audit`)

Danh sách dòng kẻ trong `paper`, mới nhất trên cùng, mỗi dòng: thời điểm (`fmtDateTime`), người làm,
thao tác bằng lời (`Khóa`, `Mở khóa`, `Đăng xuất mọi máy`, `Đăng xuất một phiên`,
`Đặt lại mật khẩu`, `Đổi vai trò từ Người dùng sang Quản trị`, `Xóa tài khoản`, `Đăng nhập quản trị`),
tài khoản đích (bấm được, mở ngăn kéo; tài khoản đã xóa thì chữ thường không bấm được), lý do nếu có.
Lọc theo thao tác bằng `ChipGroup`, phân trang `Pager`, trạng thái lọc trên URL `?action=&page=`.

### 5.9 Trang "Không có quyền"

`EmptyState` giữa trang: tiêu đề `Tài khoản này không có quyền quản trị`, mô tả
`Bàn điều khiển máy chủ chỉ mở cho quản trị viên.`, nút `Về Tổng quan` tới `/dashboard`.

### 5.10 Rà lại cho khỏi giống mẫu đại trà (bước của frontend-design)

Đã rà và đổi:
- Bỏ ý "bốn ô số to có biểu tượng và mũi tên xu hướng" ở đầu Tổng quan (mẫu SaaS ai cũng làm).
  Thay bằng một dải "Máy chủ" đọc như bảng thông số, số thật kèm lời.
- Bỏ ý thanh bên tối màu kiểu bảng quản trị có sẵn. Ba nơi đến thì thanh trên là đủ.
- Bỏ ý trang đăng nhập quản trị nền đen chữ xanh lá kiểu "terminal". Dùng khối mực của chính
  Customer Radar với lưới sổ và khung ngắm, để nhìn biết là cùng một sản phẩm.
- Chữ ký là "sổ tài khoản + dấu vết nhật ký", không phải câu chào trên mấy thẻ số.

### 5.11 Danh sách cấm (DESIGN.md + Hallmark + scroll-craft)

Không: dấu `·` nối chuỗi; `→` dán vào chữ hay nút; nhãn IN HOA hay giãn chữ; chữ "tuyệt đối";
emoji; chấm tròn trạng thái trang trí; vòng tròn, đồng hồ đo, donut; thẻ lồng thẻ; sọc màu bên trái
thẻ; gradient tím sang xanh; chữ gradient; bóng phát sáng; dấu gạch dài em dash trong câu hiển thị;
nhãn nhỏ phía trên tiêu đề (eyebrow); `transition-all`; animate `width/height/top/left`; số liệu bịa;
màu viết thẳng mã hex trong JSX (chỉ dùng token). Mọi phần tử bấm được có `focus-visible` hiện ngay.
Mọi chuyển động có nhánh `prefers-reduced-motion`.

---

## 6. Danh sách file

Tạo mới:

| File | Nội dung |
|---|---|
| `backend/services/admin.js` | mục 3.5 |
| `backend/routes/admin.js` | mục 3.6 |
| `backend/scripts/make_admin.js` | mục 3.2 |
| `backend/scripts/admin_check.js` | kiểm API, mục 8.2 |
| `src/lib/admin.js` | gọi API quản trị bằng `axios` (header phiên đã có từ `applyAuthHeader`) |
| `src/components/admin/AdminApp.jsx` | `Routes` con của phần quản trị, `AdminRoute`, `AdminLayout` |
| `src/components/admin/AdminLogin.jsx` | mục 5.3 |
| `src/components/admin/AdminInk.jsx` | khối mực ba lớp, mục 5.3.1 |
| `src/components/admin/Overview.jsx` | mục 5.5 |
| `src/components/admin/Accounts.jsx` | mục 5.6 |
| `src/components/admin/AccountDrawer.jsx` | mục 5.7 |
| `src/components/admin/AccountActions.jsx` | các hộp thoại mục 5.7 |
| `src/components/admin/AuditLog.jsx` | mục 5.8, dùng lại dòng nhật ký cho ngăn kéo |
| `src/components/admin/AdminForbidden.jsx` | mục 5.9 |
| `src/components/auth/ForcePasswordChange.jsx` | mục 4 điểm 4 |

Sửa:

| File | Sửa gì |
|---|---|
| `backend/services/auth.js` | mục 3.3 |
| `backend/routes/auth.js` | mục 3.4 |
| `backend/server.js` | gọi `ensureAdminAccount`, chỉ mục `admin_audit`, mount `/api/admin` |
| `backend/test/run_tests.js` | test mục 8.1 |
| `src/lib/auth.js`, `src/App.jsx` | mục 4 |
| `src/components/Sidebar.jsx`, `src/components/shell/CommandPalette.jsx`, `src/lib/nav.js` | mục "Bàn điều khiển máy chủ" chỉ cho admin |
| `src/components/Settings.jsx` | mục "Đổi mật khẩu" |
| `src/lib/format.js` | `fmtUptime`, `describeUa` |
| `DESIGN.md` | thêm một đoạn "Bàn điều khiển máy chủ (20/11)" mô tả khung, sổ tài khoản, hộp thoại |
| `CLAUDE.md` | thêm biến `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_PASSWORD_RESET`, đường `/admin`, script `make_admin.js` |
| `backend/.env.example` | thêm `ADMIN_EMAIL=`, `ADMIN_PASSWORD=`, `ADMIN_PASSWORD_RESET=` giá trị để trống, kèm một dòng chú thích. **Không** tạo hay sửa `.env` |

---

## 7. Các giai đoạn

### Giai đoạn 1: Máy chủ, vai trò và tài khoản quản trị

Làm: mục 3.1 đến 3.4, phần `ensureAdminAccount`, `make_admin.js`.

Xong khi:
- `cd backend && npm test` qua hết, có test mới của mục 8.1 (phần auth).
- Chạy backend với kho thử và biến admin thử (mục 3.2) thấy dòng log `Tài khoản quản trị: sẵn sàng`.
- Bằng `node` (không dùng curl của Git Bash vì nó gửi chữ Việt sai mã), gọi `POST /api/auth/login`
  bằng admin thử: trả `user.role === 'admin'`, phiên hết hạn sau khoảng 8 giờ.
- Tài khoản mẫu đăng nhập vẫn chạy, `role: 'user'`.
- Tiêu đề commit đề xuất (ghi vào báo cáo): `Quản trị: vai trò, tài khoản quản trị từ biến môi trường, khóa tài khoản, đổi mật khẩu`.

### Giai đoạn 2: API quản trị và nhật ký

Làm: mục 3.5, 3.6, mount trong `server.js`.

Xong khi:
- Test mục 8.1 (phần admin) qua.
- `node backend/scripts/admin_check.js` (mục 8.2) in `TẤT CẢ ĐẠT` với backend cục bộ đang chạy.
- Tài khoản thường gọi `/api/admin/users` nhận 403; không phiên nhận 401.
- Tiêu đề commit đề xuất (ghi vào báo cáo): `Quản trị: API sổ tài khoản, thao tác có kiểm quyền và nhật ký`.

### Giai đoạn 3: Đăng nhập quản trị và khung bàn điều khiển

Làm: mục 4 (trừ hộp đổi mật khẩu), 5.3, 5.4, 5.9.

Xong khi:
- `npm run lint` không có lỗi mới (cảnh báo cũ giữ nguyên), `npm run build` qua.
- Ảnh chụp mục 8.3: `/admin/login` 1440x900 và 390x844, sáng và tối; khối mực đứng yên với giảm
  chuyển động.
- Đăng nhập admin ở `/login` về `/admin`; ở `/admin/login` về `/admin`; tài khoản mẫu ở
  `/admin/login` thấy câu báo không có quyền; tài khoản mẫu mở `/admin` thấy trang không có quyền.
- Tiêu đề commit đề xuất (ghi vào báo cáo): `Quản trị: trang đăng nhập quản trị và khung bàn điều khiển`.

### Giai đoạn 4: Tổng quan, Sổ tài khoản, Ngăn kéo, Nhật ký

Làm: mục 5.5 đến 5.8.

Xong khi:
- Lint, build qua.
- Ảnh chụp mục 8.3 cho ba màn và ngăn kéo, có cả trạng thái tải (chặn mạng), lỗi (tắt backend), trống
  (lọc không khớp).
- Làm tay trên bản cục bộ đủ: khóa một tài khoản thử, tài khoản đó đăng nhập bị chặn; mở khóa;
  đặt lại mật khẩu, đăng nhập bằng mật khẩu tạm, bị buộc đổi; đổi vai trò; xóa; mỗi việc có dòng
  nhật ký. Chỉ thao tác trên tài khoản do chính mình tạo để thử (email đuôi `@customerradar.local`).
- Tiêu đề commit đề xuất (ghi vào báo cáo): `Quản trị: tổng quan máy chủ, sổ tài khoản, chi tiết và nhật ký`.

### Giai đoạn 5: Đổi mật khẩu bắt buộc, mục điều hướng, tài liệu

Làm: hộp `ForcePasswordChange`, mục Cài đặt, mục điều hướng cho admin, cập nhật `DESIGN.md`,
`CLAUDE.md`.

Xong khi: lint, build, `npm test`, `admin_check.js` đều qua; ảnh chụp hộp đổi mật khẩu; viết xong
`BAO-CAO-QUAN-TRI.md`. Tiêu đề commit đề xuất: `Quản trị: buộc đổi mật khẩu tạm, lối vào cho quản trị viên, tài liệu`.

---

## 8. Kiểm tra

### 8.1 Test thuần trong `backend/test/run_tests.js`

- `publicUser` có `role`, mặc định `'user'`, không có `passwordHash`.
- `guard`: tự khóa bị chặn; tự xóa bị chặn; hạ admin cuối cùng bị chặn; khóa, xóa, đổi mật khẩu
  tài khoản mẫu bị chặn; đăng xuất phiên tài khoản mẫu được phép; admin khóa người thường được phép.
- `tempPassword()` chạy 200 lần: luôn 14 ký tự, luôn qua `passwordProblems`, không có ký tự dễ nhầm,
  không trùng nhau.
- `sessionRow` không có `tokenHash`; `adminUserRow` không có `passwordHash`.
- `parseListQuery`: `page=-3` thành 1, `limit=999` thành 50, `status=xyz` thành `all`,
  `q` có `.*(` không làm hỏng regex (kết quả là chuỗi đã thoát).
- `requireAdmin` với `req` giả: không user 401, user thường 403, admin gọi `next()`;
  `AUTH_REQUIRED=0` vẫn chặn.
- `ensureAdminAccount` với `env` thiếu biến trả `null`; mật khẩu 9 ký tự bị từ chối (dùng
  collection giả nhỏ trong test nếu file test đã có mẫu, không thì chỉ test phần kiểm biến).

### 8.2 `backend/scripts/admin_check.js`

Chạy với backend cục bộ cổng 5000, kho thử, biến admin thử. Dùng `http` của Node. Các bước, mỗi bước
in `ĐẠT` hoặc `HỎNG <lý do>`:

1. Đăng nhập admin thử, lấy token.
2. Tạo hai tài khoản thử bằng `/api/auth/signup` (email `kiemtra.<thời điểm>.a@customerradar.local`, `.b`).
3. `GET /api/admin/users?q=kiemtra` thấy cả hai.
4. Khóa `a` không có lý do: 400. Khóa có lý do: 200; `a` đăng nhập: 403 câu bị khóa; phiên cũ của `a`
   gọi `/api/auth/me`: 401.
5. Mở khóa `a`, `a` đăng nhập lại được.
6. Đặt lại mật khẩu `b`: nhận `tempPassword`; mật khẩu cũ của `b` hết dùng được; mật khẩu tạm đăng
   nhập được và `mustChangePassword: true`; `b` đổi mật khẩu qua `/api/auth/password`, cờ về `false`.
7. Admin tự khóa mình: 403. Tự xóa: 403.
8. Khóa tài khoản mẫu: 403. Đăng xuất mọi phiên của tài khoản mẫu: **không chạy bước này** (người
   khác có thể đang dùng bản cục bộ), chỉ kiểm `guard` ở test thuần.
9. Tài khoản `a` gọi `/api/admin/overview`: 403.
10. `GET /api/admin/audit` có đủ dòng `lock`, `unlock`, `reset_password` vừa làm, không dòng nào chứa
    chuỗi mật khẩu tạm (tìm chuỗi đó trong JSON trả về).
11. Xóa `a` với `confirmEmail` sai: 400; đúng: 200; `a` đăng nhập: 401. Xóa `b`.
12. In `TẤT CẢ ĐẠT` nếu không bước nào hỏng, thoát mã 0; có hỏng thì thoát mã 1.

### 8.3 Ảnh chụp giao diện

Chạy cục bộ: backend (lệnh mục 0 điểm 3, cộng biến admin thử) ở cổng 5000, `npx vite --port 5199 --strictPort`.
Chụp bằng trình duyệt của Antigravity, lưu **ngoài repo** vào `d:-DuAnnh-quan-tri\` (đúng `GEMINI.md`: không để trình duyệt ghi file vào repo, Vite sẽ sập):
`admin-login-{desktop,mobile}-{light,dark}.png`, `admin-overview-*.png`, `admin-users-*.png`,
`admin-drawer-*.png`, `admin-reset-modal.png`, `admin-delete-modal.png`, `admin-audit-*.png`,
`admin-forbidden.png`, `force-password.png`, cộng trạng thái tải, lỗi, trống của Sổ tài khoản.
Đổi sáng tối bằng `document.documentElement.setAttribute('data-theme', 'dark' | 'light')`.
Kiểm ở 390px: `document.documentElement.scrollWidth <= window.innerWidth` (không tràn ngang).
Kiểm bàn phím: Tab qua hết trang đăng nhập và sổ tài khoản, vòng focus thấy rõ, `Esc` đóng ngăn kéo,
focus trở về dòng vừa mở.
Mở từng ảnh ra xem. Chỗ nào chữ đè chữ, tràn, sai màu trạng thái thì sửa rồi chụp lại.
Xong thì tắt đúng hai tiến trình mình mở.

---

## 9. Đưa lên bản thật (chủ dự án tự làm, Gemini không làm)

1. Claude đọc diff và `BAO-CAO-QUAN-TRI.md`, chạy lại test, commit. Chủ dự án xem ảnh rồi mới cho push.
2. Trên Render, Environment của dịch vụ backend: thêm `ADMIN_EMAIL`, `ADMIN_PASSWORD` (ít nhất 12 ký
   tự, có chữ và số, không dùng lại mật khẩu khác). Lưu thì Render tự triển khai lại.
3. Xem log Render có dòng `Tài khoản quản trị: sẵn sàng`.
4. Mở `<địa chỉ Vercel>/admin/login`, đăng nhập, kiểm Tổng quan có số bộ nhớ thật.
5. Muốn đổi mật khẩu quản trị: đổi trong trang Cài đặt, hoặc đặt `ADMIN_PASSWORD` mới cùng
   `ADMIN_PASSWORD_RESET=1`, triển khai, rồi **xóa** `ADMIN_PASSWORD_RESET` để lần khởi động sau
   không đặt lại nữa.
6. Không triển khai trong lúc đang có phiên livestream.

---

## 10. Rủi ro và cách chặn

| Rủi ro | Chặn bằng |
|---|---|
| Lộ mật khẩu quản trị | Chỉ ở biến môi trường; không log; không trả về API; test quét audit không chứa mật khẩu tạm |
| Người thường vào được API quản trị | `requireAdmin` ở router; test 403; `AUTH_REQUIRED=0` không mở phần quản trị |
| Vai trò bị hạ nhưng phiên cũ còn quyền 5 phút do bộ đệm | `forgetUser` khi đổi vai trò, khóa, xóa |
| Tự khóa mình ra ngoài, mất hết admin | `guard` chặn tự khóa, chặn hạ hoặc khóa admin cuối cùng; còn `make_admin.js` để cứu |
| Dò mật khẩu ở `/admin/login` | Dùng chung giới hạn IP và khóa email của `/login` |
| Hỏng tài khoản mẫu đang dùng cho demo chấm thi | `guard` chặn mọi thao tác trừ đăng xuất phiên |
| Bộ nhớ Render 512 MB | Overview chỉ đếm (`countDocuments`, `aggregate` theo trang), không tải cả collection; mã quản trị lazy load ở web |
| Regex do người nhập làm treo máy chủ | `escapeRe` + giới hạn 80 ký tự + `maxTimeMS` |

---

## 11. Báo cáo khi xong: `BAO-CAO-QUAN-TRI.md`

Viết ở gốc repo (không commit file này, để chủ dự án đọc trước), gồm:
1. Theo từng giai đoạn: tiêu đề commit đề xuất và danh sách file đã sửa.
2. Kết quả từng lệnh kiểm: `npm test` (số test qua), `npm run lint` (số lỗi), `npm run build`,
   `admin_check.js` (dán phần in ra).
3. Danh sách ảnh đã chụp và một câu nhận xét mỗi ảnh.
4. Chỗ nào làm khác kế hoạch và vì sao.
5. Chỗ nào chưa làm được, chưa kiểm được.
6. Việc chủ dự án cần tự làm (mục 9).
