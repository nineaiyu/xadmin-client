/** 大屏/设计器时钟文本：跟随当前界面语言（24 小时制） */
export function formatScreenClock(locale: string): string {
  try {
    return new Date().toLocaleTimeString(locale, { hour12: false });
  } catch {
    // 非 BCP47 语言标记（如 `zh_CN`）会被 Intl 拒绝并抛 RangeError：
    // 回落浏览器默认 locale，保证时钟继续走而不是整块面板报错
    return new Date().toLocaleTimeString(undefined, { hour12: false });
  }
}
