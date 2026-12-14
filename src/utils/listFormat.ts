/**
 * 列表文案拼接：分隔符跟随界面语言，避免英文界面渲染出中文全角顿号。
 *
 * 中文 / 日文得「a、b、c」，其余语言得 `a, b, c`——**枚举形态，不带末位连接词**。
 * 不用 `Intl.ListFormat`：窄式枚举的中文分隔符由各引擎自带 ICU 决定，同一份代码
 * 在 V8 输出「a、b」、JavaScriptCore 输出「a和b」，双浏览器同页文案不一致（E2E
 * 已在 webkit 抓到该漂移）。分隔符按语言前缀显式取值，跨引擎稳定。
 * 非 BCP47 语言标记（如 `zh_CN`）与空 locale 一律回落 ASCII 逗号。
 */
const CJK_SEPARATOR_LANGUAGES = new Set(["zh", "ja"]);
const CJK_SEPARATOR = "、";

export function formatList(
  items: readonly (string | number)[],
  locale?: string,
  fallbackSep = ", "
): string {
  // 空值项先剔除再转文本：否则 `String(null)` 会把 "null" 拼进文案
  const list = items
    .filter(item => item !== null && item !== undefined && item !== "")
    .map(item => String(item));
  if (!list.length) return "";
  const language = (locale ?? "").split("-")[0].toLowerCase();
  return list.join(
    CJK_SEPARATOR_LANGUAGES.has(language) ? CJK_SEPARATOR : fallbackSep
  );
}

/**
 * 界面语言引用（`useI18n().locale` 的只读投影）。
 * 组合式函数透传该引用、在渲染时取 `.value`，切换语言后分隔符即时跟随；
 * 单测桩未提供 locale 时按缺省处理（回落 ASCII 逗号）。
 */
export type LocaleRef = { readonly value: string } | undefined;
