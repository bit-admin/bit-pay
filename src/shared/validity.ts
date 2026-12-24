// 凭证有效期（天）；上限由 Worker 强制执行
export const VALIDITY_DAYS = [7, 30, 90, 180, 365] as const;
export const DEFAULT_VALIDITY_DAYS = 30;
export const MAX_VALIDITY_DAYS = 365;
/** 用户选择不保存时使用：凭证只留在内存里，一天后也会失效 */
export const UNSAVED_VALIDITY_DAYS = 1;
