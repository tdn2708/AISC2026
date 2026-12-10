/**
 * NGỮ CẢNH PHÂN TÍCH DÙNG CHUNG
 * ==================================================================
 * Mọi endpoint đều phải nhìn thấy CÙNG MỘT kết quả Trust Layer, nếu
 * không thì thẻ chỉ số, cảnh báo và phễu dữ liệu sẽ nói ba con số khác
 * nhau trên cùng một màn hình.
 *
 * Trust Layer chạy trên toàn bộ lô dữ liệu (các tín hiệu cụm trùng lặp,
 * đột biến và hành vi tài khoản đều cần nhìn cả quần thể, không thể
 * tính trên từng phản hồi rời rạc), nên kết quả được tính một lần rồi
 * dùng lại trong một khoảng ngắn.
 */

const path = require('path');
const v8 = require('v8');
const { DEFAULT_HALF_LIFE_DAYS, healthAt } = require('./trust_layer');
const { computeContext, resolveLastSync, normalizeLabels, applyHumanLabels, applyReviewLabel } = require('./context_compute');
const visobert = require('./visobert_client');
const { analysisCadence, DEFAULT_CADENCE } = require('./cadence');
const { activeOrdersOnly } = require('./order_insights');

/**
 * CHIẾN LƯỢC BỘ ĐỆM
 * Nạp lại cả kho + chạy Trust Layer tốn vài giây (đo trên 6,4 nghìn phản
 * hồi và 25,8 nghìn giao dịch trên Atlas: ~8 giây). Bản cũ làm việc đó NGAY
 * TRONG request cứ mỗi 30 giây, nên cứ nửa phút lại có người dùng chờ 8 giây.
 *
 *  - Mọi thao tác ghi trong tiến trình này đều gọi invalidate(), nên bộ đệm
 *    chỉ cần tự làm mới để bắt thay đổi từ BÊN NGOÀI (script seed chạy riêng).
 *  - Hết TTL: trả ngay bản đang có và làm mới ở nền (stale-while-revalidate).
 *    Làm mới nền chỉ tính lại khi số bản ghi đổi, hoặc khi bản đang có đã quá
 *    MAX_AGE (trọng số tin cậy suy giảm theo tuổi phản hồi nên cần tính lại định kỳ).
 *  - invalidate() tăng "thế hệ": kết quả của một lần nạp bắt đầu TRƯỚC khi
 *    invalidate không được ghi vào bộ đệm, và request sau invalidate không
 *    được nhận lời hứa cũ — nếu không, nhãn vừa gán có thể biến mất 30 giây.
 */
const CACHE_TTL_MS = 30 * 1000;
// Tính lại định kỳ chỉ để trọng số tin cậy suy giảm theo tuổi phản hồi (nửa
// chu kỳ 30 ngày: 3 giờ chỉ đổi ~0,3%). Không đặt ngắn: Trust Layer chạy đồng
// bộ, trên CPU yếu của Render một lần tính mất hơn chục giây và chặn mọi request.
const MAX_AGE_MS = 3 * 60 * 60 * 1000;
// Kho có dữ liệu phát lại (seed với --future): phản hồi "tới giờ" liên tục nên
// tính lại mỗi giờ. Độ tươi đạt tối đa khi phản hồi mới nhất trễ dưới 1 giờ.
const REPLAY_MAX_AGE_MS = 3 * 60 * 60 * 1000;
// Ngưỡng RSS để bỏ bản ngữ cảnh cũ trước khi tính bản mới (xem doFetch)
const CTX_DROP_STALE_RSS_MB = Number(process.env.CTX_DROP_STALE_RSS_MB) || 250;
// Kho từ chừng này phản hồi trở lên thì luôn bỏ bản cũ: một lượt tính cỡ 12 nghìn
// phản hồi đã tốn vài trăm MB, giữ thêm bản cũ là vượt 512 MB của Render
const CTX_DROP_STALE_ITEMS = Number(process.env.CTX_DROP_STALE_ITEMS) || 4000;
const FETCH_BATCH = 5000;

/**
 * Kho dữ liệu thật tính thời gian THEO MỐC DỮ LIỆU: đánh giá thật trên sàn thưa
 * (sản phẩm bán chạy nhất có khi cả tháng mới có một đánh giá mới), nên "7 ngày
 * tính đến hôm nay" gần như luôn trống và trọng số giảm theo tuổi về 0. Mọi cửa
 * sổ thời gian, trọng số và kiểm định của kho này lấy mốc là đánh giá mới nhất
 * trong kho (asOf), còn độ tươi đo theo lần thu thập gần nhất (ingestedAt) — để
 * độ tươi không thành số đẹp giả.
 */
const REAL_DB = process.env.MONGODB_REAL_DB || 'customer_radar_real';
// Kho thật riêng của từng shop (services/tenants.js, `cr_t_<mã tài khoản>`): cũng là dữ liệu sàn thật
const isTenantDbName = (name) => /^cr(_test)?_t_[a-f0-9]{24}$/.test(String(name || ''));
const anchorsToData = (db) => db.databaseName === REAL_DB || isTenantDbName(db.databaseName);

/**
 * Chu kỳ bán rã của trọng số theo kho. Kho mô phỏng giữ 30 ngày (mặc định
 * của Trust Layer). Kho thật trên sàn rất thưa — đánh giá Tiki phần lớn từ
 * 2021–2023, cả năm gần nhất chỉ vài chục — nên với 30 ngày, mọi đánh giá cũ
 * hơn ~14 tháng về trọng số 0 và trang Tổng quan chỉ còn tính 62/3.783.
 * 180 ngày vẫn ưu tiên phản hồi mới mà không xoá trắng lịch sử.
 */
const REAL_HALF_LIFE_DAYS = Number(process.env.REAL_HALF_LIFE_DAYS) || 180;

/** "Bây giờ" của một ngữ cảnh: mốc dữ liệu với kho thật, giờ thật với kho mô phỏng */
const ctxNow = (ctx) => (ctx && ctx.asOf ? new Date(ctx.asOf) : new Date());
/** Nhịp phân tích của kho (services/cadence.js): cửa sổ gần đây và nền, chọn theo mật độ dữ liệu */
const cadenceOf = (ctx) => (ctx && ctx.cadence) || DEFAULT_CADENCE;
/** Phễu sức khỏe dữ liệu tính lại độ tươi tại thời điểm hiện tại (không bị đông cứng trong cache) */
const healthNow = (ctx, now = new Date()) => (ctx && ctx.funnel ? healthAt(ctx.funnel, now) : null);

/** Ghép lại danh sách phản hồi thành viên của từng điểm đau (worker chỉ gửi mã) */
function attachPainMembers(pain, items) {
  if (!pain) return null;
  const byId = new Map(items.map((f) => [String(f._id), f]));
  for (const g of [...(pain.groups || []), ...(pain.shop ? [pain.shop] : [])]) {
    for (const p of g.painPoints || []) {
      // Tính ngay trong luồng chính (CONTEXT_WORKER=0): đã có sẵn danh sách thành viên
      if (Object.getOwnPropertyDescriptor(p, 'members')) { delete p.memberIds; continue; }
      const list = (p.memberIds || []).map((id) => byId.get(id)).filter(Boolean);
      delete p.memberIds;
      Object.defineProperty(p, 'members', { value: list, enumerable: false, configurable: true });
    }
  }
  return pain;
}
// Chỉ các trường giao dịch thật sự được dùng (đối soát, doanh thu rủi ro, vùng, phủ kênh, mã máy)
const TXN_PROJECTION = { _id: 0, orderId: 1, productName: 1, region: 1, orderedAt: 1, deliveredAt: 1, amount: 1, channel: 1, modelCode: 1, sku: 1, quantity: 1 };

/**
 * Trạng thái bộ đệm RIÊNG cho từng database. Máy chủ phục vụ cùng lúc kho mô
 * phỏng và kho dữ liệu thật (người xem chuyển qua lại), nên một bộ đệm dùng
 * chung sẽ trả nhầm số liệu của kho này cho kho kia.
 *   cache     bản đang hợp lệ
 *   stale     bản vừa bị invalidate: vẫn phục vụ trong lúc bản mới đang tính
 */
const states = new Map();
/**
 * Mỗi shop một kho riêng nên RAM giữ nhiều ngữ cảnh. Render 512 MB: chỉ giữ ngữ cảnh
 * của TENANT_CTX_MAX kho riêng dùng gần nhất (mặc định 3); kho ít dùng nhất bị bỏ bản
 * tính sẵn, lần sau mở thì tính lại. Hai kho chung (demo, real) không bao giờ bị bỏ.
 */
const TENANT_CTX_MAX = Math.max(1, Number(process.env.TENANT_CTX_MAX) || 3);
function evictTenantStates(keepName) {
  const tenantNames = [...states.keys()].filter((n) => isTenantDbName(n) && n !== keepName);
  const over = tenantNames.length + (isTenantDbName(keepName) ? 1 : 0) - TENANT_CTX_MAX;
  if (over <= 0) return;
  tenantNames
    .map((n) => ({ n, st: states.get(n) }))
    .filter(({ st }) => !st.ongoing)
    .sort((a, b) => (a.st.usedAt || 0) - (b.st.usedAt || 0))
    .slice(0, over)
    .forEach(({ n }) => states.delete(n));
}
function stateFor(db) {
  const name = db.databaseName;
  if (!states.has(name)) {
    states.set(name, { cache: { key: null, at: 0, computedAt: 0, value: null, generation: 0 }, generation: 0, ongoing: null, stale: null });
    if (isTenantDbName(name)) evictTenantStates(name);
  }
  const st = states.get(name);
  st.usedAt = Date.now();
  return st;
}

// ==================================================================
// LUỒNG TÍNH RIÊNG
// ==================================================================

let worker = null;
let seq = 0;
const pending = new Map();

// BỘ NHỚ (Render miễn phí giới hạn 512 MB cho cả tiến trình). Đo 04/12 trên Linux với kho demo
// 14,2 nghìn phản hồi: dữ liệu thật sự giữ chỉ khoảng 120 MB ở luồng chính và dưới 128 MB trong
// lúc tính, nhưng V8 đặt trần heap theo RAM của máy vật lý (khoảng 2 GB) nên để rác dồn lại, và
// glibc giữ vùng nhớ đã trả của từng luồng: đỉnh 634 MB lúc khởi động, 662 MB khi tính lại,
// Render khởi động lại máy chủ. Có đủ các biện pháp dưới (và `npm start`) thì đỉnh 407 MB.
//  - Trần heap luồng chính và hai biến glibc (MALLOC_ARENA_MAX, MALLOC_TRIM_THRESHOLD_) chỉ có tác
//    dụng nếu đặt lúc khởi động: `npm start`. Có cờ --max-old-space-size thì luồng tính THỪA HƯỞNG
//    trần đó (268 MB) và bỏ qua resourceLimits bên dưới; đo 04/12 lúc tính xong luồng tính giữ 118 MB.
//  - Thiếu cờ (chạy `node server.js`): luồng tính dùng trần riêng ở đây; hết heap thì tính lại bằng
//    luồng trần lớn hơn (64 -> 96 -> 144 MB đã thử), không tính tại luồng chính.
//  - Luồng chính dọn rác chủ động quanh lúc thay ngữ cảnh (chạy được cả khi thiếu cờ).
// CONTEXT_WORKER_HEAP_MB=0 bỏ trần luồng tính.
const WORKER_HEAP_MB = process.env.CONTEXT_WORKER_HEAP_MB === '0' ? 0 : (Number(process.env.CONTEXT_WORKER_HEAP_MB) || 144);
const WORKER_YOUNG_MB = Number(process.env.CONTEXT_WORKER_YOUNG_MB) || 8;
const WORKER_HEAP_MAX_MB = 512;
let workerHeapMb = WORKER_HEAP_MB;
const isWorkerOom = (e) => Boolean(e) && (e.code === 'ERR_WORKER_OUT_OF_MEMORY' || /out of memory/i.test(e.message || ''));

// Dọn rác chủ động: bật cờ expose-gc lúc chạy rồi lấy hàm gc từ một vm context mới
// (cờ dòng lệnh --expose-gc không bắt buộc). Không lấy được thì bỏ qua.
let forceGc = null;
try {
  v8.setFlagsFromString('--expose-gc');
  forceGc = require('vm').runInNewContext('gc');
} catch {
  forceGc = null;
}
/** Dọn rác luồng chính khi heap đang dùng vượt ngưỡng (một lần dọn đầy đủ: vài trăm ms) */
function collectGarbage(minHeapMb = 0) {
  if (!forceGc) return;
  if (minHeapMb && process.memoryUsage().heapUsed / 1048576 < minHeapMb) return;
  try { forceGc(); } catch { /* bỏ qua */ }
}
// Luồng tính xong thì nghỉ sau WORKER_IDLE_MS: V8 không trả vùng nhớ đã dùng
// lúc tính về cho hệ điều hành, nên luồng sống mãi giữ thêm vài trăm MB (đo
// 18/11: dữ liệu JS luồng chính 94 MB, cả tiến trình 473 MB). Đóng hẳn thì
// trả lại hết; lần tính sau mở luồng mới (tốn chưa tới 1 giây).
const WORKER_IDLE_MS = Number(process.env.CONTEXT_WORKER_IDLE_MS) || 15000;
let idleTimer = null;
function scheduleIdleStop() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (worker && pending.size === 0) {
      const w = worker;
      worker = null;
      w.terminate().catch(() => {});
    }
  }, WORKER_IDLE_MS);
  if (idleTimer.unref) idleTimer.unref();
}

function getWorker() {
  if (worker) return worker;
  const { Worker } = require('worker_threads');
  // Trần heap cho luồng tính: V8 trên máy nhiều RAM để heap phình rất lớn rồi mới
  // dọn, cộng với luồng chính là vượt 512 MB của Render. Có trần thì dọn sớm hơn.
  worker = new Worker(
    path.join(__dirname, 'context_worker.js'),
    workerHeapMb ? { resourceLimits: { maxOldGenerationSizeMb: workerHeapMb, maxYoungGenerationSizeMb: WORKER_YOUNG_MB } } : undefined
  );
  worker.unref(); // không giữ tiến trình sống (script chạy một lần vẫn thoát được)
  console.log(`[CONTEXT] Mở luồng tính, trần heap ${workerHeapMb ? `${workerHeapMb} MB` : 'không đặt'}`);
  const fail = (err) => {
    for (const { reject } of pending.values()) reject(err);
    pending.clear();
    worker = null;
  };
  const self = worker;
  worker.on('message', (msg) => {
    const job = pending.get(msg.id);
    if (!job) return;
    pending.delete(msg.id);
    if (msg.ok) job.resolve(msg);
    else job.reject(new Error(msg.error));
    if (pending.size === 0) scheduleIdleStop();
  });
  worker.on('error', fail);
  worker.on('exit', (code) => {
    // Luồng tự nghỉ (scheduleIdleStop) thì không có việc nào dở dang
    if (worker === self) fail(new Error(`Luồng tính dừng (mã ${code})`));
  });
  return worker;
}

/** Chạy phần tính trong worker; worker hỏng thì tính ngay tại luồng chính như trước */
function computeInWorker(input, reload) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    try {
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
      getWorker().postMessage({ id, input });
      // postMessage đã chép dữ liệu sang luồng tính: nhả bản ở luồng chính (đọc lại nếu phải tính dự phòng)
      if (reload) input.rawFeedbacks = null;
    } catch (e) {
      pending.delete(id);
      reject(e);
    }
  });
}

async function compute(input, { reload } = {}) {
  if (process.env.CONTEXT_WORKER === '0') return computeContext(input);
  try {
    for (;;) {
      try {
        return (await computeInWorker(input, reload)).value;
      } catch (e) {
        // Luồng tính hết heap (dữ liệu lớn lên): tính lại bằng luồng có trần lớn hơn, KHÔNG tính
        // tại luồng chính (luồng chính đang giữ các ngữ cảnh khác, thêm một lần tính là vượt RAM)
        if (!isWorkerOom(e) || !workerHeapMb || workerHeapMb >= WORKER_HEAP_MAX_MB) throw e;
        workerHeapMb = Math.min(WORKER_HEAP_MAX_MB, Math.round(workerHeapMb * 1.5));
        console.warn(`[CONTEXT] Luồng tính hết heap, tính lại với trần ${workerHeapMb} MB`);
        if (!input.rawFeedbacks && reload) input.rawFeedbacks = await reload();
      }
    }
  } catch (e) {
    console.warn('[CONTEXT] Luồng tính riêng lỗi, tính tại luồng chính:', e.message);
    if (!input.rawFeedbacks && reload) input.rawFeedbacks = await reload();
    return computeContext(input);
  }
}

// ==================================================================
// BỘ ĐỆM
// ==================================================================

/**
 * Ngữ cảnh phân tích của một kho.
 *  - Bản hợp lệ: trả ngay; quá TTL thì làm mới ở nền.
 *  - Vừa bị invalidate (có thao tác ghi): trả ngay BẢN CŨ kèm cờ `refreshing`,
 *    bản mới tính ở nền. Trước đây request kế tiếp phải chờ cả lần tính lại
 *    (hàng chục giây trên Render) — duyệt nhãn liên tục là mỗi lần bấm một lần chờ.
 *  - Chưa có bản nào (vừa khởi động): chờ.
 * @param {import('mongodb').Db} db
 * @param {{ force?: boolean, fresh?: boolean }} opts  fresh: chờ bản mới nhất
 */
async function getContext(db, opts = {}) {
  const st = stateFor(db);
  const valid = st.cache.value && st.cache.generation === st.generation;

  if (!opts.force && valid) {
    if (Date.now() - st.cache.at >= CACHE_TTL_MS) {
      // Hết hạn: trả bản đang có ngay, làm mới ở nền
      backgroundRefresh(db, { onlyIfChanged: true });
    }
    return st.cache.value;
  }

  if (!opts.force && !opts.fresh && st.stale) {
    backgroundRefresh(db, { onlyIfChanged: false });
    return st.stale;
  }

  return refresh(db, { onlyIfChanged: false });
}

/** Kho này có đang tính lại số liệu không (để giao diện báo cho người dùng) */
function isRefreshing(db) {
  const st = stateFor(db);
  return !(st.cache.value && st.cache.generation === st.generation);
}

/**
 * Làm mới ở nền, nhường CPU cho livestream. Trên Render (~0,1 CPU) luồng phụ
 * tính lại ngữ cảnh mất hàng chục giây và giành hết CPU của luồng chính, nên
 * bình luận live đứng hình (đo 17/11: khựng 14 giây lúc khởi động). Đang có
 * phiên live thì hoãn, kiểm lại mỗi phút, tối đa LIVE_DEFER_MAX_MS; trong lúc
 * đó các trang vẫn dùng bản đang có (cờ `refreshing` nếu vừa có thao tác ghi).
 */
const LIVE_DEFER_MAX_MS = Number(process.env.LIVE_DEFER_MAX_MS) || 30 * 60 * 1000;
function liveBusy() {
  try { return require('./live/hub').activeCount() > 0; } catch { return false; }
}
// Kho nhỏ tính lại chỉ mất vài chục mili giây: hoãn không giúp gì cho phiên live mà
// làm khiếu nại vừa đưa từ live sang không hiện tới 30 phút (đo 23/11 ở kho thật 4 phản hồi)
const LIVE_DEFER_MIN_ITEMS = Number(process.env.LIVE_DEFER_MIN_ITEMS) || 2000;
const LIVE_DEFER_MIN_MS = 1500;
function cheapToRefresh(st) {
  return Boolean(st.lastCost) && st.lastCost.items < LIVE_DEFER_MIN_ITEMS && st.lastCost.ms < LIVE_DEFER_MIN_MS;
}
function backgroundRefresh(db, opts) {
  const st = stateFor(db);
  if (liveBusy() && !cheapToRefresh(st)) {
    if (!st.deferredSince) st.deferredSince = Date.now();
    if (Date.now() - st.deferredSince < LIVE_DEFER_MAX_MS) {
      if (!st.deferTimer) {
        st.deferTimer = setTimeout(() => {
          st.deferTimer = null;
          backgroundRefresh(db, opts);
        }, 60 * 1000);
        if (st.deferTimer.unref) st.deferTimer.unref();
      }
      return;
    }
  }
  st.deferredSince = null;
  refresh(db, opts).catch((e) => console.warn('[CONTEXT] Làm mới nền thất bại, giữ bản cũ:', e.message));
}

/** Một lần nạp duy nhất cho mỗi thế hệ dữ liệu; các request đồng thời dùng chung */
function refresh(db, { onlyIfChanged }) {
  const st = stateFor(db);
  if (st.ongoing && st.ongoing.generation === st.generation) return st.ongoing.promise;
  if (st.ongoing) {
    // Finish the old read before allocating the next generation's order book.
    const retry = () => getContext(db, { fresh: true });
    return st.ongoing.promise.then(retry, retry);
  }

  const gen = st.generation;
  const promise = doFetch(db, gen, onlyIfChanged).finally(() => {
    if (st.ongoing && st.ongoing.promise === promise) st.ongoing = null;
    // Có thao tác ghi xảy ra trong lúc đang tính: tính tiếp bản mới hơn ở nền,
    // nếu không cờ `refreshing` treo tới tận request kế tiếp
    if (st.generation !== gen && st.stale) {
      backgroundRefresh(db, { onlyIfChanged: false });
    }
  });
  st.ongoing = { generation: gen, promise };
  return promise;
}

async function distinctField(db, collName, field, filter = {}) {
  try {
    const col = db.collection(collName);
    if (typeof col.distinct === 'function') return await col.distinct(field, filter);
    const docs = await col.find(filter, { projection: { [field]: 1 } }).toArray();
    return [...new Set(docs.map((d) => d?.[field]).filter(Boolean))];
  } catch {
    return [];
  }
}

async function doFetch(db, gen, onlyIfChanged) {
  const st = stateFor(db);
  const { cache } = st;
  const t0 = Date.now();
  const lastId = (name) =>
    db.collection(name).find({}, { projection: { _id: 1 } }).sort({ _id: -1 }).limit(1).next();
  const [
    feedbackCount,
    txnCount,
    cancelCount,
    lastFeedback,
    lastTxn,
    labelsMeta,
    autocollectMeta,
    lastImportMeta,
    lastLiveSession,
    newestCollectedFb
  ] = await Promise.all([
    db.collection('feedbacks').estimatedDocumentCount(),
    db.collection('transactions').estimatedDocumentCount(),
    db.collection('order_cancellations').estimatedDocumentCount().catch(() => 0),
    lastId('feedbacks'),
    lastId('transactions'),
    db.collection('meta').findOne({ _id: 'labels' }),
    db.collection('meta').findOne({ _id: 'autocollect' }, { projection: { finishedAt: 1, lastError: 1 } }),
    db.collection('meta').findOne({ _id: 'last_import' }, { projection: { at: 1 } }),
    db.collection('live_sessions').findOne(
      { platform: { $ne: 'simulator' }, simulated: { $ne: true }, lastActiveAt: { $ne: null } },
      { projection: { lastActiveAt: 1 }, sort: { lastActiveAt: -1 } }
    ),
    db.collection('feedbacks').findOne(
      { collectedAt: { $ne: null } },
      { projection: { collectedAt: 1 }, sort: { collectedAt: -1 } }
    )
  ]);

  const syncMeta = {
    autocollect: autocollectMeta || null,
    lastImportAt: lastImportMeta?.at || null,
    lastLiveAt: lastLiveSession?.lastActiveAt || null,
    lastFeedbackCollectedAt: newestCollectedFb?.collectedAt || null
  };

  // Khóa cache: số bản ghi + _id mới nhất của mỗi bảng. Chỉ đếm thì không
  // nhận ra khi kho bị nạp lại bằng script bên ngoài với ĐÚNG số lượng cũ
  // (seed lại cùng tham số) — _id mới thì luôn đổi. Truy vấn _id dùng chỉ
  // mục mặc định nên gần như không tốn gì.
  // Script sửa nhãn tại chỗ (không thêm bản ghi) tăng meta.labels.version
  // để mọi máy chủ đang chạy biết mà nạp lại.
  const key = `${feedbackCount}:${txnCount}:${cancelCount}:${lastFeedback?._id ?? ''}:${lastTxn?._id ?? ''}:${labelsMeta?.version ?? 0}`;
  const maxAge = cache.value?.replay ? REPLAY_MAX_AGE_MS : MAX_AGE_MS;
  if (
    onlyIfChanged && cache.value && cache.generation === gen &&
    cache.key === key && Date.now() - cache.computedAt < maxAge
  ) {
    if (anchorsToData(db)) {
      const sync = resolveLastSync(syncMeta, []);
      if (sync.lastSyncAt) {
        cache.value.lastSyncAt = sync.lastSyncAt;
        cache.value.lastSyncSource = sync.lastSyncSource;
        cache.value.ingestedAt = sync.lastSyncAt;
        if (cache.value.funnel) {
          cache.value.funnel.lastSyncAt = sync.lastSyncAt;
          cache.value.funnel.lastSyncSource = sync.lastSyncSource;
        }
      }
    }
    cache.at = Date.now();
    return cache.value;
  }

  // Bộ nhớ chật (Render miễn phí 512 MB): dựng bản mới trong khi còn giữ bản cũ
  // để phục vụ là hai bản cùng lúc, cộng bản sao khi chuyển giữa hai luồng. Sau
  // khi nạp lại kho demo 18/11 (15,8 nghìn phản hồi) đúng lúc đó máy chủ vượt
  // 512 MB và bị Render khởi động lại; kho đang phát lại thì việc này lặp mỗi
  // giờ. Quá ngưỡng thì bỏ bản cũ trước: các trang chờ bản mới vài chục giây,
  // nhưng máy chủ (và phiên live đang chạy) không sập.
  const rssMb = process.memoryUsage().rss / 1048576;
  const prevItems = (cache.value || st.stale)?.items?.length || 0;
  if ((cache.value || st.stale) && (rssMb > CTX_DROP_STALE_RSS_MB || prevItems >= CTX_DROP_STALE_ITEMS)) {
    console.warn(`[CONTEXT] ${db.databaseName}: bộ nhớ ${Math.round(rssMb)} MB, ${prevItems} phản hồi; bỏ bản cũ trước khi tính lại để không vượt giới hạn`);
    cache.value = null;
    cache.key = null;
    st.stale = null;
    // Thả bản cũ ra khỏi heap TRƯỚC khi luồng tính bắt đầu phình, không đợi V8 tự dọn
    collectGarbage();
  }

  // batchSize lớn: mặc định driver kéo 101 tài liệu mỗi lượt, mỗi lượt là
  // một vòng mạng tới Atlas — riêng bước này đã tốn vài giây
  // Chỉ đọc những gì ĐÃ xảy ra. Dữ liệu seed có thể kéo sang các ngày sắp tới
  // (phát lại theo thời gian thực); bản ghi không có mốc thời gian vẫn được đọc
  // ($not $gt khớp cả trường thiếu hoặc null).
  const asOf = new Date();
  const readFeedbacks = async () => {
    const list = await db.collection('feedbacks').find({ timestamp: { $not: { $gt: asOf } } }).sort({ timestamp: -1 }).batchSize(FETCH_BATCH).toArray();
    // Mã dạng chuỗi: đi qua được luồng tính riêng, và mọi nơi vốn so mã bằng String()
    for (const f of list) f._id = String(f._id);
    return list;
  };
  // eslint-disable-next-line prefer-const -- rawFeedbacks được nhả (gán null) sau khi gửi sang luồng tính
  let [rawFeedbacks, transactions, upcoming, auditLabels, reviewLabels, cancellations, livePlatforms] = await Promise.all([
    readFeedbacks(),
    db.collection('transactions').find({ deliveredAt: { $not: { $gt: asOf } } }, { projection: TXN_PROJECTION }).batchSize(FETCH_BATCH).toArray(),
    db.collection('feedbacks').findOne({ timestamp: { $gt: asOf } }, { projection: { _id: 1 } }),
    db.collection('audit_labels').find({}).toArray(),
    db.collection('review_labels').find({}).toArray(),
    db.collection('order_cancellations').find({}, { projection: { _id: 0, orderId: 1, channel: 1 } }).toArray(),
    distinctField(db, 'live_sessions', 'platform', { platform: { $ne: 'simulator' }, simulated: { $ne: true } })
  ]);
  transactions = activeOrdersOnly(transactions, cancellations);
  const cancelChannels = [...new Set(cancellations.map((c) => c.channel).filter(Boolean))];
  for (const l of auditLabels) l._id = String(l._id);
  for (const l of reviewLabels) l._id = String(l._id);
  const fetchMs = Date.now() - t0;

  // Tín hiệu ViSoBERT (vector nhúng cho T2, xác suất rác cho T1) nếu
  // được bật và dịch vụ đang chạy. Lỗi ở đây không được chặn Trust
  // Layer: không có tín hiệu mô hình thì chạy đúng như trước.
  let nlp = null;
  try {
    nlp = await visobert.trustSignals(rawFeedbacks);
  } catch (e) {
    console.warn('[VISOBERT] Bỏ qua tín hiệu mô hình cho Trust Layer:', e.message);
  }

  const halfLifeDays = anchorsToData(db) ? REAL_HALF_LIFE_DAYS : DEFAULT_HALF_LIFE_DAYS;
  const t1 = Date.now();
  // Trust Layer chỉ tra các đơn có phản hồi trỏ tới: gửi sang luồng tính đúng các đơn đó cùng
  // tổng số đơn, không chép cả sổ 77 nghìn đơn (đo 23/11 trên Linux: đỉnh khởi động 575 MB, Render cho 512)
  const fbOrderIds = new Set();
  for (const f of rawFeedbacks) if (f.orderId) fbOrderIds.add(f.orderId);
  const txnChannels = new Set();
  for (const t of transactions) if (t.channel) txnChannels.add(t.channel);
  const sellingChannels = [...txnChannels, ...cancelChannels, ...livePlatforms];
  const isAnchored = anchorsToData(db);
  const input = {
    rawFeedbacks,
    transactions: transactions.filter((t) => fbOrderIds.has(t.orderId)),
    sellingChannels,
    syncMeta: isAnchored ? syncMeta : null,
    orderBookSize: transactions.length,
    auditLabels,
    reviewLabels,
    anchorToData: isAnchored,
    halfLifeDays,
    modelSignals: nlp ? nlp.signals : null
  };
  // Luồng tính có bản sao riêng: luồng chính nhả bản thô ngay, không giữ hai bản trong lúc
  // tính (đo 23/11 kho demo 12,8 nghìn phản hồi: đỉnh RSS lúc khởi động 642 MB, Render cho 512)
  rawFeedbacks = null;
  const computed = await compute(input, { reload: readFeedbacks });

  const value = {
    items: computed.items,
    clusters: computed.clusters,
    bursts: computed.bursts,
    accountProfiles: computed.accountProfiles,
    funnel: computed.funnel,
    transactions,
    transactionCount: transactions.length,
    humanLabelCount: reviewLabels.length,
    modelSignals: { ...computed.modelSignals, source: nlp ? 'visobert' : null, ...(nlp ? nlp.meta : {}) },
    computedAt: new Date().toISOString(),
    dbName: db.databaseName,
    asOf: computed.asOf,
    halfLifeDays,
    lastSyncAt: computed.lastSyncAt,
    lastSyncSource: computed.lastSyncSource,
    ingestedAt: computed.ingestedAt,
    // Một cửa sổ chung cho cảnh báo, so sánh kỳ, tốc độ tiêu cực, xu hướng
    cadence: computed.cadence || analysisCadence(computed.items, computed.asOf ? new Date(computed.asOf) : new Date()),
    // Điểm đau cả kho, không lọc (tính trong worker); có bộ lọc thì routes tự tính
    painDefault: attachPainMembers(computed.pain, computed.items),
    replay: Boolean(upcoming)
  };
  const computeMs = Date.now() - t1;
  console.log(`[CONTEXT] ${db.databaseName}: ${computed.items.length} phản hồi, đọc ${fetchMs} ms, tính ${computeMs} ms`);
  // Chỉ tính phần CPU: thời gian đọc Atlas là chờ mạng, không giành CPU của phiên live
  st.lastCost = { items: computed.items.length, ms: computeMs };

  // Dữ liệu đã bị invalidate trong lúc nạp: không ghi đè bộ đệm bằng bản cũ
  if (gen === st.generation) {
    const now = Date.now();
    st.cache = { key, at: now, computedAt: now, value, generation: gen };
    st.stale = null;
  } else if (!st.stale) {
    // Bản này đã cũ so với thao tác ghi vừa xảy ra, nhưng vẫn hơn là không có gì
    // để phục vụ trong lúc bản mới hơn đang tính
    st.stale = { ...value, refreshing: true };
  }
  // Rác của lần đọc và lần chép kết quả từ luồng tính (vài chục MB) dọn ngay
  collectGarbage(96);
  return value;
}

/**
 * Báo dữ liệu của một kho vừa đổi (sau khi ghi); không truyền db thì mọi kho.
 * Bản đang có được giữ làm bản tạm, gắn cờ `refreshing`, tới khi bản mới tính xong.
 */
function invalidate(db) {
  const targets = db ? [stateFor(db)] : [...states.values()];
  for (const st of targets) {
    const previous = st.cache.value || st.stale;
    st.generation += 1;
    st.cache = { key: null, at: 0, computedAt: 0, value: null, generation: st.generation };
    st.stale = previous ? (previous.refreshing ? previous : { ...previous, refreshing: true }) : null;
  }
}

/**
 * Vá ngay bản đang phục vụ sau một thao tác nhỏ của người dùng (duyệt một
 * nhãn), để màn hình thấy kết quả tức thì; bản tính lại đầy đủ vẫn chạy ở nền.
 * @param {(ctx: object) => void} fn
 */
function patchServing(db, fn) {
  const st = stateFor(db);
  const ctx = st.cache.value || st.stale;
  if (!ctx) return;
  try {
    fn(ctx);
  } catch (e) {
    console.warn('[CONTEXT] Không vá được bản đang phục vụ:', e.message);
  }
}

/** `?time=a&time=b` cho ra mảng; `time.startsWith` trên mảng từng ném TypeError */
const oneParam = (v) => {
  const x = Array.isArray(v) ? v[0] : v;
  return x == null ? undefined : String(x);
};

/**
 * "Ngày" của cửa hàng tính theo giờ Việt Nam (UTC+7, không có giờ mùa hè),
 * không theo múi giờ của máy chủ: Render chạy UTC nên "Hôm nay" từng bắt đầu
 * lúc 07:00 sáng giờ Việt Nam.
 */
const VN_OFFSET_MS = 7 * 3600000;
const DAY_MS = 86400000;
/** 00:00 giờ Việt Nam của ngày chứa mốc `ms`, tính bằng mili giây UTC */
const vnDayStart = (ms) => Math.floor((ms + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;

/** Một ngày do người dùng chọn (YYYY-MM-DD hoặc chuỗi ngày bất kỳ) thành mốc 00:00 giờ Việt Nam */
function vnDayFromInput(text) {
  const m = /^(d{4})-(d{2})-(d{2})$/.exec(String(text).trim());
  if (m) {
    const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(utc) ? NaN : utc - VN_OFFSET_MS;
  }
  const ms = new Date(text).getTime();
  return Number.isNaN(ms) ? NaN : vnDayStart(ms);
}

/** Mốc bắt đầu/kết thúc của bộ lọc thời gian (mili giây); null nếu không giới hạn */
function timeBounds(time, nowRef = null) {
  if (!time || time === 'All') return null;
  const now = nowRef ? new Date(nowRef) : new Date();
  let start = null;
  let end = null;

  if (time.startsWith('Custom:')) {
    const parts = time.split(':');
    if (parts.length === 3) {
      start = vnDayFromInput(parts[1]);
      const endDay = vnDayFromInput(parts[2]);
      end = endDay + DAY_MS - 1;
      // Người dùng chọn ngày ngược (đến trước từ): đổi chỗ thay vì lặng lẽ ra 0 phản hồi
      if (!Number.isNaN(start) && !Number.isNaN(end) && start > end) {
        const from = vnDayFromInput(parts[2]);
        end = start + DAY_MS - 1;
        start = from;
      }
      // Ngày sai định dạng: bỏ qua bộ lọc thay vì so sánh với NaN
      if (Number.isNaN(start) || Number.isNaN(end)) {
        start = null;
        end = null;
      }
    }
  } else if (time === 'Today') {
    start = vnDayStart(now.getTime());
  } else if (time === 'This Week') {
    start = now.getTime() - 7 * DAY_MS;
  } else if (time === 'This Month') {
    start = now.getTime() - 30 * DAY_MS;
  } else if (/^Days:\d+$/.test(time)) {
    // Trợ lý hiểu "6 tháng qua" thành Days:180 (chat_engine.inferFilters)
    start = now.getTime() - Number(time.slice(5)) * DAY_MS;
  }
  return start != null ? { start, end: end != null ? end : null } : null;
}

/** Bộ lọc dùng chung cho mọi endpoint (thời gian / nguồn / sản phẩm) */
function applyFilters(items, query = {}, nowRef = null) {
  const q = query || {};
  const source = oneParam(q.source);
  const product = oneParam(q.product);
  const region = oneParam(q.region);
  let out = items;

  if (source && source !== 'All') out = out.filter((f) => f.source === source);
  if (product && product !== 'All') out = out.filter((f) => f.productName === product);
  if (region && region !== 'All') out = out.filter((f) => f.region === region);

  const b = timeBounds(oneParam(q.time), nowRef);
  if (b) {
    out = out.filter((f) => {
      // Dòng nạp không có ngày không thuộc khoảng thời gian nào
      if (f.timeInferred) return false;
      const t = new Date(f.timestamp).getTime();
      if (t < b.start) return false;
      if (b.end != null && t > b.end) return false;
      return true;
    });
  }

  return out;
}

/**
 * Giao dịch CÙNG PHẠM VI LỌC với phản hồi: làm mẫu số của tỉ lệ khiếu nại trên
 * đơn hàng. Cùng khoảng thời gian (theo ngày giao, không có thì ngày đặt), cùng
 * sản phẩm, cùng vùng. Giao dịch không có trường kênh nên bộ lọc kênh không
 * thu hẹp mẫu số (WCR vốn chỉ tính trên kênh đối soát được).
 */
function scopeTransactions(transactions, query = {}, nowRef = null) {
  const q = query || {};
  const product = oneParam(q.product);
  const region = oneParam(q.region);
  let out = transactions || [];
  if (product && product !== 'All') out = out.filter((t) => t.productName === product);
  if (region && region !== 'All') out = out.filter((t) => t.region === region);
  const b = timeBounds(oneParam(q.time), nowRef);
  if (b) {
    out = out.filter((t) => {
      const ms = new Date(t.deliveredAt || t.orderedAt).getTime();
      if (!Number.isFinite(ms) || ms < b.start) return false;
      return b.end == null || ms <= b.end;
    });
  }
  return out;
}

module.exports = { getContext, invalidate, isRefreshing, patchServing, applyFilters, scopeTransactions, timeBounds, normalizeLabels, ctxNow, cadenceOf, healthNow, applyHumanLabels, applyReviewLabel };
