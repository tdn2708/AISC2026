import { useSyncExternalStore } from 'react';
import { currentAccount } from './auth';
import { readStorage, writeStorage } from './storage';

export const TOUR_STEPS = [
  {
    title: 'Dữ liệu của cửa hàng',
    body: 'Các trang sử dụng phản hồi thật trong kho của bạn. Thêm nguồn hoặc nạp file tại trang Nguồn dữ liệu.',
    route: '/dashboard', page: 'Tổng quan', target: 'workspace', side: 'right',
  },
  {
    title: 'Đưa phản hồi của cửa hàng vào',
    body: 'Chọn Liên kết để nhập đường dẫn sản phẩm, hoặc Nạp file để đưa file phản hồi vào. Gian hàng và Lịch sử giúp bạn theo dõi các nguồn đã thêm.',
    route: '/data', page: 'Nguồn dữ liệu', target: 'data-methods', side: 'bottom',
  },
  {
    title: 'Tìm phản hồi ngay trong ô này',
    body: 'Nhập nội dung, tên khách hoặc sản phẩm cần tìm; gõ không dấu cũng được. Sau đó bấm một dòng kết quả để đọc câu gốc.',
    route: '/feedbacks', page: 'Phản hồi', target: 'feedback-search', side: 'bottom',
  },
  {
    title: 'Ưu tiên vấn đề cần xử lý',
    body: 'Danh sách hiển thị các cảnh báo cần xem xét. Chuyển sang Nhật ký quyết định để xem những quyết định xử lý đã được ghi lại.',
    route: '/risk', page: 'Cảnh báo', target: 'risk-tabs', side: 'bottom',
  },
  {
    title: 'Trao đổi với Quản gia tại đây',
    body: 'Nhập câu hỏi hoặc yêu cầu vào ô này, chẳng hạn “việc hôm nay”. Đọc nội dung trước khi bấm gửi.',
    route: '/butler', page: 'Quản gia', target: 'butler-composer', side: 'top',
  },
  {
    title: 'Cần hỗ trợ? Bấm Hỏi dữ liệu',
    body: 'Nút này mở trợ lý ngay trên trang bạn đang xem. Khi đã quen, chọn Bỏ qua tất cả để đóng hướng dẫn; biểu tượng sách bên cạnh giúp bạn mở lại bất cứ lúc nào.',
    route: '/dashboard', page: 'Tổng quan', target: 'assistant', side: 'bottom',
  },
];

const EVENT = 'cr-product-tour';
const PREFIX = 'cr-product-tour:v1:';
// Bộ nhớ dự phòng giữ tiến độ qua chuyển trang nếu trình duyệt chặn lưu trữ.
const memory = new Map();
const accountKey = () => {
  const account = currentAccount();
  const id = account?.id || account?._id || account?.email;
  return id ? `${PREFIX}${id}` : null;
};

function snapshot() {
  const key = accountKey();
  let progress = {};
  try { progress = JSON.parse(memory.get(key) ?? readStorage(key, '{}')) || {}; } catch { /* Tiến độ hỏng: bắt đầu lại. */ }
  const step = Number.isInteger(progress.step) ? Math.max(0, Math.min(TOUR_STEPS.length - 1, progress.step)) : 0;
  return JSON.stringify({ key, step, dismissed: progress.dismissed === true, blocked: Boolean(currentAccount()?.mustChangePassword) });
}

function subscribe(notify) {
  const onStorage = (event) => {
    if (event.key === null || event.key.startsWith(PREFIX)) {
      if (event.key === null) memory.clear();
      else memory.delete(event.key);
      notify();
    }
  };
  window.addEventListener(EVENT, notify);
  window.addEventListener('cr-auth', notify);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, notify);
    window.removeEventListener('cr-auth', notify);
    window.removeEventListener('storage', onStorage);
  };
}

export function saveTourProgress(step, dismissed = false) {
  const key = accountKey();
  if (!key) return;
  const value = JSON.stringify({ step, dismissed });
  memory.set(key, value);
  writeStorage(key, value);
  window.dispatchEvent(new Event(EVENT));
}

export function useProductTour() {
  return JSON.parse(useSyncExternalStore(subscribe, snapshot, snapshot));
}
