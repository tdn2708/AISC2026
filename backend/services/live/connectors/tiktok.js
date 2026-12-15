/**
 * KẾT NỐI TIKTOK LIVE
 * ==================================================================
 * Dùng thư viện tiktok-live-connector (không chính thức): kết nối vào phiên
 * live đang phát của một tài khoản qua tên người dùng, nhận bình luận, số
 * người xem, lượt thích. Chỉ ĐỌC dữ liệu công khai mà bất kỳ người xem nào
 * cũng thấy; không đăng nhập, không gửi bình luận thay shop.
 *
 * Việc ký yêu cầu đi qua máy chủ ký của Euler Stream. Không có khóa thì vẫn
 * chạy với hạn mức miễn phí; đặt TIKTOK_SIGN_API_KEY để có hạn mức cao hơn.
 *
 * Mất kết nối giữa chừng (mạng chập chờn, TikTok ngắt) thì tự nối lại tối đa
 * 5 lần, giãn dần thời gian chờ. Phiên kết thúc khi chủ live tắt live.
 */

const MAX_RETRIES = 5;

function cleanTarget(target) {
  const s = String(target || '').trim();
  const m = s.match(/tiktok\.com\/@([\w.]+)/i);
  return (m ? m[1] : s.replace(/^@/, '')).trim();
}

function createTikTokConnector({ target }, { loadLibrary = () => import('tiktok-live-connector'), schedule = setTimeout, cancel = clearTimeout, now = Date.now } = {}) {
  const uniqueId = cleanTarget(target);
  let conn = null;
  let stopped = false;
  let retries = 0;
  let timer = null;
  let connectedAt = null;

  function closeConnection() {
    const old = conn;
    conn = null;
    try { Promise.resolve(old?.disconnect()).catch(() => {}); } catch { /* đã đóng */ }
  }

  function finish(emit, event) {
    stopped = true;
    cancel(timer);
    timer = null;
    closeConnection();
    emit(event);
  }

  async function open(emit) {
    const lib = await loadLibrary();
    if (stopped) return;
    const { TikTokLiveConnection, WebcastEvent, ControlEvent } = lib;
    closeConnection();
    const current = conn = new TikTokLiveConnection(uniqueId, {
      signApiKey: process.env.TIKTOK_SIGN_API_KEY || undefined,
      processInitialData: true,
      enableExtendedGiftInfo: false
    });
    let connected = false;
    let disconnected = false;
    const on = (event, handler) => current.on(event, (...args) => {
      if (!stopped && conn === current && !disconnected) handler(...args);
    });

    // Tên trường đổi theo phiên bản giao thức của TikTok (đo thực tế 11/2026,
    // proto v3): nội dung ở `content` (tài liệu cũ ghi `comment`), tên tài
    // khoản ở `displayId`, số người xem ở `total` dạng chuỗi. Đọc cả hai đời.
    on(WebcastEvent.CHAT, (d) => {
      const text = d?.content ?? d?.comment;
      if (!text) return;
      const u = d.user || {};
      const uid = u.userId ?? u.id;
      const created = Number(d.common?.createTime);
      emit({
        type: 'comment',
        platformMsgId: String(d.common?.msgId ?? d.msgId ?? `${uid}-${d.common?.createTime}-${text}`),
        author: { handle: u.uniqueId || u.displayId || null, nickname: u.nickname || null, platformUserId: uid ? String(uid) : null },
        text,
        ts: Number.isFinite(created) && created > 0 ? new Date(created) : new Date()
      });
    });
    on(WebcastEvent.ROOM_USER, (d) => {
      const n = Number(d?.viewerCount ?? d?.total ?? d?.totalUser);
      if (Number.isFinite(n) && n >= 0) emit({ type: 'viewers', count: n });
    });
    on(WebcastEvent.LIKE, (d) => {
      const n = Number(d?.totalLikeCount ?? d?.total);
      if (Number.isFinite(n) && n > 0) emit({ type: 'likes', total: n });
    });
    on(WebcastEvent.STREAM_END, () => {
      finish(emit, { type: 'end', reason: 'Chủ phiên đã tắt live' });
    });
    on(ControlEvent.DISCONNECTED, () => {
      disconnected = true;
      // connect() đang chờ sẽ tự báo lỗi cho bên gọi, tránh hai vòng thử lại.
      if (connected) scheduleReconnect(emit, 'Mất kết nối với TikTok');
    });
    on(ControlEvent.ERROR, (e) => {
      console.warn('[LIVE/TikTok]', e?.info || e?.message || e);
    });
    // Bản hiện tại phát websocketData/decodedData; rawData chỉ còn ở nhánh legacy.
    for (const event of new Set([ControlEvent.WEBSOCKET_DATA, ControlEvent.DECODED_DATA, ControlEvent.RAW_DATA].filter(Boolean))) {
      on(event, () => emit({ type: 'heartbeat' }));
    }

    const state = await current.connect();
    if (stopped || conn !== current) {
      try { await current.disconnect(); } catch { /* đã đóng */ }
      return;
    }
    if (disconnected) throw new Error('Kết nối TikTok bị ngắt trong lúc mở');
    connected = true;
    connectedAt = now();
    // Thông tin phòng nằm ở roomInfo.data (thư viện 2.x), bản cũ để thẳng ở roomInfo
    const room = state?.roomInfo?.data || state?.roomInfo || {};
    emit({ type: 'connected', info: { roomId: state?.roomId || null, title: room.title || null, channel: room.owner?.nickname || null } });
    const startViewers = Number(room.user_count ?? room.stats?.user_count);
    if (Number.isFinite(startViewers) && startViewers > 0) emit({ type: 'viewers', count: startViewers });
  }

  function scheduleReconnect(emit, failure) {
    if (stopped || timer !== null) return;
    const why = typeof failure === 'string' ? failure : failure.message;
    const details = typeof failure === 'string' ? {} : { code: failure.code, retryAt: failure.retryAt };
    // Chỉ xóa số lần lỗi sau một phút hoạt động ổn định, tránh vòng nối/ngắt vô hạn.
    if (connectedAt !== null && now() - connectedAt >= 60000) retries = 0;
    connectedAt = null;
    closeConnection();
    if (/đang không phát live/i.test(why)) {
      finish(emit, { type: 'end', reason: why });
      return;
    }
    if (/tạm chặn|giới hạn lượt/i.test(why)) {
      finish(emit, { type: 'error', message: why, ...details });
      return;
    }
    if (retries >= MAX_RETRIES) {
      finish(emit, { type: 'error', message: `${why}. Đã thử nối lại ${MAX_RETRIES} lần không được.`, ...details });
      return;
    }
    retries += 1;
    const wait = Math.min(30000, 2000 * 2 ** (retries - 1));
    emit({ type: 'reconnecting', attempt: retries, waitMs: wait });
    timer = schedule(() => {
      timer = null;
      if (stopped) return;
      open(emit).catch((e) => scheduleReconnect(emit, connectionError(e)));
    }, wait);
  }

  return {
    platform: 'tiktok',
    target: uniqueId,
    async start(emit) {
      if (!uniqueId) throw new Error('Thiếu tên tài khoản TikTok');
      try {
        await open(emit);
      } catch (e) {
        if (stopped) return;
        closeConnection();
        throw connectionError(e);
      }
    },
    stop() {
      stopped = true;
      cancel(timer);
      timer = null;
      closeConnection();
    }
  };
}

/** Giữ thời điểm mở lại hạn mức từ thư viện, không làm mất khi dịch lỗi sang tiếng Việt. */
function connectionError(original, now = Date.now()) {
  const error = new Error(explain(original));
  if (/giới hạn lượt/i.test(error.message)) {
    error.code = 'TIKTOK_RATE_LIMIT';
    const candidates = [Number(original?.resetTime), now + Number(original?.retryAfter)]
      .filter((value) => Number.isFinite(value) && value > now && value < 8640000000000000);
    const known = candidates.length > 0;
    error.retryAt = new Date(known ? Math.max(...candidates) : now + 3600000);
    const when = error.retryAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    error.message = known
      ? `Máy chủ ký TikTok đang giới hạn lượt kết nối. Thời điểm thử lại theo dịch vụ: ${when} (giờ Việt Nam).`
      : `Máy chủ ký TikTok đang giới hạn lượt kết nối. Dịch vụ chưa báo lúc mở lại hạn mức; hệ thống tạm nghỉ đến ${when} (giờ Việt Nam).`;
  }
  return error;
}

/** Lỗi thư viện ra tiếng Việt cho người dùng */
function explain(e) {
  const name = e?.constructor?.name || e?.name || '';
  const msg = String(e?.message || e || '');
  if (/UserOffline|offline|isn't online|not.*live/i.test(name + msg)) return 'Tài khoản này đang không phát live';
  if (/DEVICE_BLOCKED/i.test(msg)) return 'TikTok đang tạm chặn máy chủ này vì kết nối quá nhiều lần; đợi 15-30 phút hoặc đặt TIKTOK_SIGN_API_KEY';
  if (/rate.?limit|429/i.test(name + msg)) return 'Máy chủ ký TikTok đang giới hạn lượt kết nối';
  // Máy chủ ký (Euler Stream) lỗi phía họ: tạm thời, hub sẽ tự thử lại
  if (/Sign Error|sign server|SignAPIError/i.test(name + msg)) {
    const code = msg.match(/status (\d{3})/)?.[1];
    return `Máy chủ ký kết nối TikTok đang lỗi tạm thời${code ? ` (mã ${code})` : ''}`;
  }
  if (/not found|404|user.*not.*exist/i.test(msg)) return 'Không tìm thấy tài khoản TikTok này';
  return `Không kết nối được TikTok: ${msg.slice(0, 160)}`;
}

module.exports = { createTikTokConnector, cleanTarget, connectionError };
