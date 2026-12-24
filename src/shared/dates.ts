// 日期范围；浏览器和 Worker 共用。日期一律是北京时间的 YYYY-MM-DD
export const MAX_RANGE_DAYS = 31; // 与学校页面相同
const DAY_MS = 86400000;
const DATE_RE = /^\d{4}-\d\d-\d\d$/;

const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const isDate = (v: unknown): v is string =>
  typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(toMs(v)) && toDate(toMs(v)) === v;
export const today = (now = Date.now()) => toDate(now + 8 * 3600000);
export const addDays = (date: string, days: number) => toDate(toMs(date) + days * DAY_MS);
export const daysBetween = (from: string, to: string) => (toMs(to) - toMs(from)) / DAY_MS;

/** 某个月（YYYY-MM）的起止日期；当月截止到今天 */
export function monthRange(month: string, now = today()): { from: string; to: string } {
  const from = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  return { from, to: last > now ? now : last };
}

export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

/** 范围正确时返回空字符串，否则返回给用户看的说明 */
export function rangeError(from: unknown, to: unknown, now = today()): string {
  if (!isDate(from) || !isDate(to)) return '请选择正确的日期';
  if (from > to) return '起始日期不能晚于截止日期';
  if (to > now) return '截止日期不能晚于今天';
  if (daysBetween(from, to) > MAX_RANGE_DAYS) return '日期区间最大为一个月';
  return '';
}
