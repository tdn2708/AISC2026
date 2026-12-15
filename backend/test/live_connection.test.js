const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createTikTokConnector, connectionError } = require('../services/live/connectors/tiktok');
const { Runtime } = require('../services/live/hub');
const follow = require('../services/live/follow');

const turn = () => new Promise((resolve) => setImmediate(resolve));

test('Sức khỏe máy chủ: trả mã commit triển khai để xác nhận bản online', () => {
  const health = require('../services/process_health');
  const before = process.env.RENDER_GIT_COMMIT;
  try {
    process.env.RENDER_GIT_COMMIT = '0123456789abcdef0123456789abcdef01234567';
    assert.equal(health.snapshot().revision, '0123456');
    process.env.RENDER_GIT_COMMIT = 'not-a-commit';
    assert.equal(health.snapshot().revision, null);
  } finally {
    if (before === undefined) delete process.env.RENDER_GIT_COMMIT;
    else process.env.RENDER_GIT_COMMIT = before;
  }
});
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

// Chỉ dùng kết nối và đồng hồ giả, không gọi TikTok hay ghi vào kho thật.
function tikTokHarness(behaviors = []) {
  const connections = [], events = [], timers = new Map(), waits = [];
  let time = 1000, nextTimer = 0;
  class Connection extends EventEmitter {
    constructor() { super(); this.index = connections.length; this.closed = 0; connections.push(this); }
    async connect() { return behaviors[this.index] ? behaviors[this.index](this) : { roomId: 'room' }; }
    disconnect() { this.closed += 1; this.emit('disconnected'); }
  }
  const connector = createTikTokConnector({ target: '@shop' }, {
    loadLibrary: async () => ({
      TikTokLiveConnection: Connection,
      WebcastEvent: { CHAT: 'chat', ROOM_USER: 'roomUser', LIKE: 'like', STREAM_END: 'streamEnd' },
      ControlEvent: { DISCONNECTED: 'disconnected', ERROR: 'error', WEBSOCKET_DATA: 'websocketData', DECODED_DATA: 'decodedData', RAW_DATA: 'rawData' }
    }),
    schedule: (fn, ms) => { waits.push(ms); timers.set(++nextTimer, fn); return nextTimer; },
    cancel: (id) => timers.delete(id), now: () => time
  });
  return {
    connector, connections, events, timers, waits,
    start: () => connector.start((e) => events.push(e)),
    advance: (ms) => { time += ms; },
    async retry() {
      assert.equal(timers.size, 1);
      const [id, fn] = timers.entries().next().value;
      timers.delete(id); fn(); await turn();
    }
  };
}

test('TikTok: ngắt trùng chỉ lên lịch một lần, kết nối cũ không phát tin sang phiên mới', async (t) => {
  const h = tikTokHarness(); t.after(() => h.connector.stop());
  await h.start();
  const old = h.connections[0];
  old.emit('disconnected'); old.emit('disconnected');
  assert.equal(h.timers.size, 1);
  await h.retry();
  old.emit('chat', { content: 'tin cũ' });
  old.emit('streamEnd'); old.emit('disconnected');
  assert.equal(h.events.filter((e) => e.type === 'connected').length, 2);
  assert.equal(h.events.some((e) => e.type === 'comment' || e.type === 'end'), false);
  assert.equal(h.timers.size, 0);
  assert.ok(old.closed >= 1);
});

test('TikTok: lỗi connect kèm disconnected không tạo hai vòng thử lại', async (t) => {
  const h = tikTokHarness([null, async (c) => { c.emit('disconnected'); throw new Error('socket hang up'); }]);
  t.after(() => h.connector.stop());
  await h.start(); h.connections[0].emit('disconnected');
  await h.retry();
  assert.deepEqual(h.waits, [2000, 4000]);
  assert.equal(h.timers.size, 1);
  await h.retry();
  assert.equal(h.events.at(-1).type, 'connected');
});

test('TikTok: dừng lúc đang mở không báo connected muộn và đóng tài nguyên vừa mở', async () => {
  const gate = deferred();
  const h = tikTokHarness([() => gate.promise]);
  const started = h.start(); await turn();
  h.connector.stop(); gate.resolve({ roomId: 'room' }); await started;
  assert.equal(h.events.length, 0);
  assert.ok(h.connections[0].closed >= 2);
  assert.equal(h.timers.size, 0);
});

test('TikTok: ngắt ngay trong connect dù promise thành công vẫn báo lỗi cho bên gọi', async (t) => {
  const h = tikTokHarness([async (c) => { c.emit('disconnected'); return {}; }]);
  t.after(() => h.connector.stop());
  await assert.rejects(h.start(), /bị ngắt trong lúc mở/);
  assert.equal(h.events.some((e) => e.type === 'connected'), false);
  assert.equal(h.timers.size, 0);
});

test('TikTok: nối rồi ngắt liên tục dừng sau 5 lần, không reset bộ đếm vô hạn', async (t) => {
  const h = tikTokHarness(); t.after(() => h.connector.stop()); await h.start();
  for (let i = 0; i < 5; i += 1) { h.connections.at(-1).emit('disconnected'); await h.retry(); }
  h.connections.at(-1).emit('disconnected');
  assert.equal(h.events.at(-1).type, 'error');
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.waits, [2000, 4000, 8000, 16000, 30000]);
});

test('TikTok: hoạt động ổn định rồi ngắt thì bắt đầu lại thời gian chờ', async (t) => {
  const h = tikTokHarness(); t.after(() => h.connector.stop()); await h.start();
  h.connections.at(-1).emit('disconnected'); await h.retry();
  h.advance(60001); h.connections.at(-1).emit('disconnected');
  assert.deepEqual(h.waits, [2000, 2000]);
});

test('TikTok: gói giao thức vẫn cập nhật nhịp hoạt động, số người xem 0 vẫn được gửi', async (t) => {
  const h = tikTokHarness(); t.after(() => h.connector.stop()); await h.start();
  h.connections[0].emit('websocketData', Buffer.alloc(0));
  h.connections[0].emit('roomUser', { total: '0' });
  assert.deepEqual(h.events.slice(-2), [{ type: 'heartbeat' }, { type: 'viewers', count: 0 }]);
});

test('TikTok: đường giải mã của thư viện thật phát heartbeat cho sự kiện ngoài chat', async (t) => {
  const lib = await import('tiktok-live-connector');
  let connection;
  class LocalConnection extends lib.TikTokLiveConnection {
    constructor(...args) { super(...args); connection = this; }
    async connect() { return { roomId: 'local-test' }; }
  }
  const connector = createTikTokConnector({ target: 'shop' }, {
    loadLibrary: async () => ({ ...lib, TikTokLiveConnection: LocalConnection })
  });
  const events = [];
  t.after(() => connector.stop());
  await connector.start((e) => events.push(e));
  await connection.processProtoMessageFetchResult({ messages: [{
    method: 'WebcastMemberMessage', payload: new Uint8Array(),
    decodedData: { type: 'WebcastMemberMessage', data: {} }
  }] });
  assert.equal(events.at(-1).type, 'heartbeat');
  assert.equal(events.some((e) => e.type === 'comment'), false);
  connection.emit(lib.ControlEvent.WEBSOCKET_DATA, Buffer.alloc(0));
  assert.equal(events.filter((e) => e.type === 'heartbeat').length, 2);
});

for (const [error, type] of [['UserOffline', 'end'], ['SignAPIError DEVICE_BLOCKED', 'error'], ['SignAPIError 429', 'error']]) {
  test(`TikTok: ${error} kết thúc vòng thử lại đúng trạng thái ${type}`, async (t) => {
    const h = tikTokHarness([null, async () => { throw new Error(error); }]);
    t.after(() => h.connector.stop()); await h.start();
    h.connections[0].emit('disconnected'); await h.retry();
    assert.equal(h.events.at(-1).type, type);
    assert.equal(h.timers.size, 0);
  });
}

function matches(doc, query) {
  return Object.entries(query).every(([key, value]) => {
    if (key === '$and') return value.every((part) => matches(doc, part));
    if (key === '$or') return value.some((part) => matches(doc, part));
    if (value === null) return doc[key] == null;
    if (value?.$in) return value.$in.includes(doc[key]);
    if (value?.$lte) return doc[key] != null && doc[key] <= value.$lte;
    return doc[key] === value;
  });
}

function fakeDb() {
  const writes = [], saved = [], sessions = [], followed = { _id: 'f1', enabled: true, target: 'shop' };
  const cursor = { sort() { return this; }, batchSize() { return this; }, limit() { return this; }, async toArray() { return []; } };
  return {
    writes, saved, sessions, followed,
    collection(name) {
      if (name === 'live_follow') return {
        findOne: async () => ({ ...followed }),
        find: () => ({ limit: () => ({ toArray: async () => [{ ...followed }] }) }),
        findOneAndUpdate: async (query, update) => {
          if (!matches(followed, query)) return null;
          Object.assign(followed, update.$set); return { ...followed };
        },
        updateOne: async (_, update) => { Object.assign(followed, update.$set); }
      };
      return {
        createIndex: async () => {},
        updateOne: async (_, update) => { writes.push(update.$set); },
        insertOne: async (doc) => { const _id = `session-${sessions.length}`; sessions.push({ ...doc, _id }); return { insertedId: _id }; },
        insertMany: async (docs) => { saved.push(...docs); },
        find: (query) => name === 'live_sessions' ? { toArray: async () => sessions.filter((s) => matches(s, query)) } : cursor
      };
    }
  };
}

function runtime(t, db = fakeDb(), extra = {}) {
  const r = new Runtime({ _id: 'session', platform: 'tiktok', target: 'shop', products: [], ...extra }, db, 'test');
  t.after(() => r.dispose()); return r;
}

test('Runtime: dừng giữa lúc nối lại không hồi sinh phiên hay nhận bình luận muộn', async (t) => {
  const db = fakeDb(), r = runtime(t, db), gate = deferred();
  let emit;
  r.connectorFor = () => ({ start: async (cb) => { emit = cb; await gate.promise; cb({ type: 'connected' }); }, stop() {} });
  const opening = r.reopen(0);
  await r.stop('người dùng dừng');
  gate.resolve(); await opening;
  emit({ type: 'comment', text: 'tin muộn' });
  assert.equal(r.status, 'ended');
  assert.equal(db.writes.at(-1).status, 'ended');
  assert.equal(r.agg.total, 0);
});

test('Runtime: lỗi trả muộn từ kết nối cũ không được đóng kết nối thay thế', async (t) => {
  const r = runtime(t), gate = deferred();
  let opened = 0, replacementStops = 0;
  r.connectorFor = () => ++opened === 1
    ? { start: () => gate.promise, stop() {} }
    : { start: async (emit) => emit({ type: 'connected' }), stop() { replacementStops += 1; } };
  const first = r.start();
  await r.reopen(0);
  gate.reject(new Error('socket hang up')); await first;
  assert.equal(r.status, 'live'); assert.equal(replacementStops, 0);
});

test('Runtime: lỗi cuối đóng connector, ghi nốt bình luận và lưu thời gian nghỉ cho kênh', async (t) => {
  const db = fakeDb(), r = runtime(t, db, { followId: 'f1' });
  let closed = 0; r.connector = { stop() { closed += 1; } };
  r.ingest({ text: 'còn hàng không', platformMsgId: '1' });
  r.onEvent({ type: 'error', message: 'Máy chủ ký kết nối TikTok đang lỗi tạm thời' });
  await turn();
  assert.equal(r.status, 'error'); assert.equal(r.disposed, true);
  assert.ok(closed > 0); assert.equal(db.saved.length, 1);
  assert.equal(db.followed.failureStreak, 1);
  assert.ok(db.followed.backoffUntil > new Date());
  r.onEvent({ type: 'connected' });
  assert.equal(r.status, 'error');
});

test('Runtime: heartbeat ngăn báo treo nhầm nhưng vẫn phát hiện khi thật sự không còn dữ liệu', async (t) => {
  const r = runtime(t); r.status = 'live'; r.connector = { stop() {} };
  r.lastEventAt = Date.now() - 5 * 60000;
  r.onEvent({ type: 'heartbeat' });
  assert.equal(r.checkStall(), false);
  let reopened = 0; r.reopen = async () => { reopened += 1; };
  assert.equal(r.checkStall(Date.now() + 4 * 60000), true);
  assert.equal(reopened, 1);
});

test('Runtime: 429 từ máy ký không thử thêm ngay; lưu lỗi và nghỉ 60 phút', async (t) => {
  const db = fakeDb(), r = runtime(t, db, { followId: 'f1' });
  let attempts = 0;
  r.connectorFor = () => ({ start: async () => { attempts += 1; throw new Error('Máy chủ ký của TikTok đang giới hạn lượt'); }, stop() {} });
  await r.start();
  assert.equal(attempts, 1); assert.equal(r.status, 'error');
  assert.ok(db.followed.backoffUntil.getTime() - Date.now() > 59 * 60000);
});

test('Runtime: dừng trong thời gian chờ giải phóng promise và không mở kết nối mới', async (t) => {
  const r = runtime(t); let attempts = 0;
  r.connectorFor = () => ({ start: async () => { attempts += 1; throw new Error('socket hang up'); }, stop() {} });
  const starting = r.start(); await turn();
  assert.equal(r.status, 'reconnecting');
  await r.stop('dừng');
  await starting;
  assert.equal(attempts, 1); assert.equal(r.status, 'ended');
});

test('Theo dõi: lỗi liên tiếp nghỉ 10/20/40/60 phút, không đếm trùng cùng phiên; nối thành công mới reset', async () => {
  const db = fakeDb(), now = new Date('2026-12-15T00:00:00Z');
  for (const [i, minutes] of [10, 20, 40, 60, 60].entries()) {
    const session = { _id: `s${i}`, followId: 'f1' };
    await follow.recordConnectionFailure(db, session, 'sign server error', now);
    await follow.recordConnectionFailure(db, session, 'sign server error', now);
    assert.equal(db.followed.failureStreak, i + 1);
    assert.equal(db.followed.backoffUntil.getTime() - now.getTime(), minutes * 60000);
  }
  await follow.recordConnectionSuccess(db, { followId: 'f1' });
  assert.equal(db.followed.failureStreak, 0); assert.equal(db.followed.lastError, null);
  assert.equal(db.followed.backoffUntil, null);
});

test('Theo dõi: thời gian nghỉ ngăn dò kênh; dò thành công không xóa lỗi kết nối cũ', async () => {
  const db = fakeDb(), now = new Date('2026-12-15T00:00:00Z');
  await follow.recordConnectionFailure(db, { _id: 's', followId: 'f1' }, 'sign error', now);
  let probes = 0;
  const isLive = async () => { probes += 1; return false; };
  await follow.tick({ real: db }, { now: new Date(+now + 60000), isLive });
  assert.equal(probes, 0);
  await follow.tick({ real: db }, { now: new Date(+now + 11 * 60000), isLive });
  assert.equal(probes, 1); assert.equal(db.followed.lastError, 'sign error');
  assert.equal(db.followed.failureStreak, 1);
});

test('Theo dõi: hai lịch chạy đồng thời chỉ một lịch được dò kênh và mở phiên', async (t) => {
  const hub = require('../services/live/hub');
  const original = hub.startSession; let opened = 0, probes = 0;
  hub.startSession = async () => { opened += 1; return {}; };
  t.after(() => { hub.startSession = original; });
  const db = fakeDb(), now = new Date();
  const run = () => follow.tick({ real: db }, { now, isLive: async () => { probes += 1; await turn(); return true; }, log() {} });
  const results = await Promise.all([run(), run()]);
  assert.equal(probes, 1); assert.equal(opened, 1); assert.equal(db.sessions.length, 1);
  assert.equal(results.flat().length, 1);
});

test('Theo dõi: máy khác còn heartbeat khi đang nối lại thì không mở phiên mới', async () => {
  const db = fakeDb(), now = new Date();
  db.sessions.push({ _id: 'elsewhere', platform: 'tiktok', target: 'shop', status: 'reconnecting',
    createdAt: new Date(+now - 3600000), lastActiveAt: new Date(+now - 600000), runtimeHeartbeatAt: new Date(+now - 20000) });
  let probes = 0;
  await follow.tick({ real: db }, { now, isLive: async () => { probes += 1; return true; } });
  assert.equal(probes, 0);
});

test('Theo dõi: lịch giữ chỗ hết hạn cho máy khác tiếp quản nhưng vẫn tôn trọng thời gian nghỉ', async () => {
  const db = fakeDb(), now = new Date();
  assert.ok(await follow.claimCheck(db, 'f1', now));
  assert.equal(await follow.claimCheck(db, 'f1', new Date(+now + 1000)), null);
  const next = new Date(+db.followed.nextCheckAt + 1);
  assert.ok(await follow.claimCheck(db, 'f1', next));
  db.followed.backoffUntil = new Date(+next + 3600000);
  assert.equal(await follow.claimCheck(db, 'f1', new Date(+db.followed.nextCheckAt + 1)), null);
  db.followed.backoffUntil = null; db.followed.enabled = false;
  assert.equal(await follow.claimCheck(db, 'f1', new Date(+next + 7200000)), null);
});

test('Runtime: heartbeat khi nối lại không cộng thời gian chờ thành thời lượng live', async (t) => {
  const db = fakeDb(), r = runtime(t, db);
  r.status = 'reconnecting'; r.lastTouchAt = 0;
  await r.touch();
  assert.ok(db.writes.at(-1).runtimeHeartbeatAt instanceof Date);
  assert.equal(Object.hasOwn(db.writes.at(-1), 'lastActiveAt'), false);
});

test('TikTok: giữ Retry-After và giờ reset của lỗi hạn mức thật từ thư viện', async () => {
  const lib = await import('tiktok-live-connector');
  const now = Date.now();
  const reset = Math.ceil(now / 1000) + 7200;
  const original = new lib.SignatureRateLimitError('', 'Retry after %s ms', {
    headers: { 'retry-after': '7200', 'x-ratelimit-reset': String(reset) }
  });
  const error = connectionError(original, now);
  assert.equal(error.code, 'TIKTOK_RATE_LIMIT');
  assert.equal(+error.retryAt, reset * 1000);
  assert.match(error.message, /theo dịch vụ/);
  assert.doesNotMatch(error.message, /ít phút/);
});

test('TikTok: không có thời điểm reset thì nói rõ thời gian nghỉ là do app chọn', () => {
  const now = Date.now(), error = connectionError(new Error('Sign Error 429'), now);
  assert.equal(+error.retryAt, now + 3600000);
  assert.match(error.message, /Dịch vụ chưa báo/);
});

test('TikTok: lỗi lúc mở giữ metadata hạn mức tới Runtime và thời gian nghỉ của kênh', async (t) => {
  const original = Object.assign(new Error('429 Rate Limited'), { retryAfter: 7200000 });
  const h = tikTokHarness([async () => { throw original; }]);
  const db = fakeDb(), r = runtime(t, db, { followId: 'f1' });
  r.connectorFor = () => h.connector;
  await r.start();
  assert.equal(r.status, 'error');
  assert.equal(r.session.errorCode, 'TIKTOK_RATE_LIMIT');
  assert.ok(+r.session.retryAt - Date.now() > 7190000);
  assert.equal(+db.followed.backoffUntil, +r.session.retryAt);
});

test('TikTok: lỗi hạn mức lúc nối lại vẫn giữ metadata trong sự kiện error', async (t) => {
  const h = tikTokHarness([null, async () => { throw Object.assign(new Error('429'), { retryAfter: 7200000 }); }]);
  t.after(() => h.connector.stop());
  await h.start(); h.connections[0].emit('disconnected'); await h.retry();
  assert.equal(h.events.at(-1).code, 'TIKTOK_RATE_LIMIT');
  assert.ok(+h.events.at(-1).retryAt - Date.now() > 7190000);
  assert.equal(h.timers.size, 0);
});

test('YouTube public: phản hồi chat rỗng vẫn phát heartbeat', async (t) => {
  const { createYouTubePublicConnector } = require('../services/live/connectors/youtube_public');
  const continuation = [{ timedContinuationData: { continuation: 'next', timeoutMs: 1000 } }];
  const page = `<script>window["ytInitialData"] = ${JSON.stringify({ contents: { liveChatRenderer: { continuations: continuation, actions: [] } } })};</script>`;
  const http = {
    get: async (url) => ({ data: url.includes('/live_chat?') ? page : { title: 'test' } }),
    post: async () => ({ data: { continuationContents: { liveChatContinuation: { actions: [], continuations: continuation } } } })
  };
  const connector = createYouTubePublicConnector({ videoId: 'abcdefghijk', http });
  t.after(() => connector.stop());
  const heartbeat = deferred(), events = [];
  await connector.start((e) => { events.push(e); if (e.type === 'heartbeat') heartbeat.resolve(); });
  await heartbeat.promise;
  assert.equal(events.some((e) => e.type === 'comment'), false);
  assert.equal(events.at(-1).type, 'heartbeat');
});

test('YouTube API: chat rỗng vẫn có heartbeat và dừng khi request chưa xong không phát dữ liệu muộn', async (t) => {
  const { createYouTubeConnector } = require('../services/live/connectors/youtube');
  const key = process.env.YOUTUBE_API_KEY, mode = process.env.YOUTUBE_CHAT_MODE;
  process.env.YOUTUBE_API_KEY = 'test'; process.env.YOUTUBE_CHAT_MODE = 'api';
  t.after(() => {
    if (key === undefined) delete process.env.YOUTUBE_API_KEY; else process.env.YOUTUBE_API_KEY = key;
    if (mode === undefined) delete process.env.YOUTUBE_CHAT_MODE; else process.env.YOUTUBE_CHAT_MODE = mode;
  });
  for (const stopEarly of [false, true]) {
    const chat = deferred(), events = [];
    const http = { get: async (url) => url.endsWith('/videos')
      ? { data: { items: [{ liveStreamingDetails: { activeLiveChatId: 'chat' } }] } } : chat.promise };
    const connector = createYouTubeConnector({ target: 'abcdefghijk', http });
    t.after(() => connector.stop());
    await connector.start((e) => events.push(e));
    if (stopEarly) connector.stop();
    chat.resolve({ data: { items: [], pollingIntervalMillis: 60000 } }); await turn();
    assert.equal(events.some((e) => e.type === 'heartbeat'), !stopEarly);
    connector.stop();
  }
});
