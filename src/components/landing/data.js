/** Minh họa từ kho thật đã che thông tin, đối chiếu snapshot ngày 13/12/2026. */
export const SNAPSHOT_DATE = '13/12/2026';
export const SAMPLE_NOTE = 'Phản hồi thật từ Tiki, đã ẩn thông tin người mua';
// Nhãn mô tả nội dung; không kết luận tính xác thực chỉ từ một câu bình luận.
export const SCAN_LABELS = {
  delivery: 'Trải nghiệm giao hàng',
  short: 'Phản hồi ngắn',
  defect: 'Lỗi được mô tả'
};
export const SCAN_SAMPLES = [
  { id: '6aeb0bd986271a7d8ac78179', kind: 'delivery', source: 'Tiki', rating: 5, date: '25/11/2025', text: 'Mọi thứ đều ổn. Giao hàng hơi chậm' },
  { id: '6aeb0a3a86271a7d8ac77edb', kind: 'short', source: 'Tiki', rating: 5, date: '02/07/2026', text: 'Ok' },
  { id: '6aeb0d4b86271a7d8ac7836e', kind: 'defect', source: 'Tiki', rating: 1, date: '09/10/2026', text: 'Không lên nguồn, không vào điện' }
];
