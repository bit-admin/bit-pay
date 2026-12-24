/** 整数分 → 元，保留两位小数 */
export const yuan = (cents: number) =>
  (Math.abs(cents) / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 用户输入的元 → 整数分；格式不正确时返回 null */
export function parseYuan(text: string): number | null {
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

/** 整数分 → 输入框里的文字，例如 2500 → "25"，2550 → "25.50" */
export const yuanInput = (cents: number) => (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));
