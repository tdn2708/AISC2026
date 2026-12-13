import axios from 'axios';
import { readStorage, writeStorage } from './storage';

/**
 * KHO DỮ LIỆU ĐANG XEM
 * Chỉ dùng real. Tự chuyển lựa chọn demo cũ về real và xóa bộ lọc cũ.
 * Máy chủ tách kho của từng cửa hàng theo phiên đăng nhập.
 */
export const WORKSPACES = {
  real: { label: 'Dữ liệu thật', hint: 'Chỉ đánh giá thật thu thập từ sàn, tên người mua đã được che' }
};

export const getWorkspace = () => 'real';

/**
 * Mã ghi (VITE_WRITE_KEY, đặt trên Vercel, khớp WRITE_KEY trên Render): chỉ gắn
 * vào lệnh ghi. Nó nằm trong gói JS nên không phải bí mật thật; nó chặn bot và
 * script gọi bừa vào API, xem backend/services/api_access.js.
 */
const WRITE_KEY = import.meta.env.VITE_WRITE_KEY;

export const applyWorkspaceHeader = () => {
  const url = new URL(window.location.href);
  const linked = url.searchParams.get('workspace');
  if (readStorage('workspace', 'real') !== 'real' || linked === 'demo') {
    writeStorage('sourceFilter', 'All');
    writeStorage('productFilter', 'All');
  }
  writeStorage('workspace', 'real');
  if (linked) {
    url.searchParams.delete('workspace');
    window.history.replaceState(window.history.state, '', url);
  }
  axios.defaults.headers.common['X-Workspace'] = getWorkspace();
  if (WRITE_KEY) for (const m of ['post', 'put', 'patch', 'delete']) axios.defaults.headers[m]['X-Write-Key'] = WRITE_KEY;
};

export const switchWorkspace = (ws) => {
  if (!WORKSPACES[ws] || ws === getWorkspace()) return;
  writeStorage('workspace', ws);
  // Bộ lọc của kho này (sản phẩm, nguồn) thường không tồn tại ở kho kia
  writeStorage('sourceFilter', 'All');
  writeStorage('productFilter', 'All');
  window.location.reload();
};
