import { useState, useCallback } from 'react';
import axios from 'axios';
import { alertTitle } from '../lib/format';
import { currentAccount } from '../lib/auth';

/** Tên mặc định khi chưa đặt tên ở Cài đặt. Nhật ký cũ đã ghi "Admin User" thì vẫn hiện nguyên chuỗi đó. */
export const DEFAULT_USER = 'Chủ shop';
const LEGACY_USER = 'Admin User';

/** Tên người đang dùng để nhật ký quyết định ghi đúng người: tên tài khoản đang đăng nhập, không có thì tên ở Cài đặt */
export const currentUser = () => {
  const account = currentAccount();
  if (account?.name) return account.name;
  try {
    const name = JSON.parse(localStorage.getItem('crSettings') || '{}').name;
    return !name || name === LEGACY_USER ? DEFAULT_USER : name;
  } catch {
    return DEFAULT_USER;
  }
};

/**
 * Ghi quyết định cho một khuyến nghị: Chấp nhận / Bỏ qua.
 * Dùng chung cho Trung tâm hành động trên Tổng quan và trang Cảnh báo, để
 * hai nơi gửi cùng một dạng dữ liệu — ở mức HÀNH ĐỘNG (actionIds, scopeKey),
 * không chỉ mức cảnh báo, vì vòng lặp học của recommender cần đúng hai
 * trường đó để quy quyết định về mẫu hành động.
 *
 * Trạng thái mỗi cảnh báo: undefined | 'saving' | 'ACCEPTED' | 'DISMISSED' | 'error'
 */
export const useDecisions = (initial = {}) => {
  const [states, setStates] = useState(initial);

  const decide = useCallback(async (alert, decision, reason) => {
    const rec = alert.recommendation;
    setStates((s) => ({ ...s, [alert.id]: 'saving' }));
    try {
      await axios.post('/recommendations/decision', {
        alertId: alert.id,
        decision,
        reason: reason || undefined,
        actionIds: rec?.steps?.map((st) => st.actionId) ?? [],
        scopeKey: rec?.scopeKey,
        by: currentUser(),
        snapshot: { title: alert.title || alertTitle(alert), step: rec?.steps?.[0]?.text, productName: alert.productName || null, severity: alert.severity }
      });
      setStates((s) => ({ ...s, [alert.id]: decision }));
      return true;
    } catch (err) {
      console.error('Không lưu được quyết định:', err);
      setStates((s) => ({ ...s, [alert.id]: 'error' }));
      return false;
    }
  }, []);

  return {
    states,
    setStates,
    accept: (alert) => decide(alert, 'ACCEPTED'),
    dismiss: (alert, reason) => decide(alert, 'DISMISSED', reason)
  };
};
