// 付款码消费限额；浏览器和 Worker 共用。单位都是分
export interface Limits {
  perPayment: number;
  perDay: number;
}

// 与学校页面的上限相同
export const MAX_PER_PAYMENT = 100000;
export const MAX_PER_DAY = 1000000;

/** 限额正确时返回空字符串，否则返回给用户看的说明 */
export function limitError(perPayment: unknown, perDay: unknown): string {
  const valid = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;
  if (!valid(perPayment) || !valid(perDay)) return '请输入大于 0 的金额，最多两位小数';
  if (perPayment > MAX_PER_PAYMENT) return '每次限额不能超过 1000 元';
  if (perDay > MAX_PER_DAY) return '每天限额不能超过 10000 元';
  if (perPayment > perDay) return '每次限额不能超过每天限额';
  return '';
}
