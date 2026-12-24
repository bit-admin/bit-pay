export const SHORTCUT_URL = 'https://www.icloud.com/shortcuts/103bf347daec4fa09719ea703a499b31';
export const RECHARGE_URL = 'https://dkykt.info.bit.edu.cn/cardpay/openCardRechargeLogin?temporaryopen=true';

// 只向能用快捷指令的设备显示入口；iPad 的 Safari 默认自称 Macintosh
export const isApple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);

/** 显示付款码时保持屏幕常亮；页面隐藏后系统会自动释放，回到前台再次申请。返回停止函数 */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let stopped = false;
  const request = async () => {
    if (document.hidden || stopped || !('wakeLock' in navigator)) return;
    try {
      const next = await navigator.wakeLock.request('screen');
      if (stopped) await next.release();
      else lock = next;
    } catch { /* 省电模式等情况下会被拒绝 */ }
  };
  document.addEventListener('visibilitychange', request);
  request();
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', request);
    lock?.release().catch(() => {});
  };
}
