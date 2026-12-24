/** 整数分 → 元，保留两位小数 */
export const yuan = (cents: number) =>
  (Math.abs(cents) / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
