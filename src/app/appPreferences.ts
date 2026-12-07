/**
 * App 外壳的界面偏好映射：语言包与 Element Plus 全局尺寸。
 *
 * 从 `src/App.vue` 的 setup 抽出为纯函数 + 轻量组合式：
 * - 语言包合并口径（zh 中文包 / 其余回落英文包）可单测；
 * - 界面密度仅识别 `small`，其余一律 `default`（与历史行为一致）；
 * - `$storage` 本身是响应式对象，computed 保持实时跟随。
 */
import { computed } from "vue";
import en from "element-plus/es/locale/lang/en";
import zhCn from "element-plus/es/locale/lang/zh-cn";
import plusEn from "plus-pro-components/es/locale/lang/en";
import plusZhCn from "plus-pro-components/es/locale/lang/zh-cn";

/** ElConfigProvider 的全局尺寸取值（未显式设置 small 时保持 default） */
export type GlobalUiSize = "default" | "small";

/** 语言代码 → element-plus 与 plus-pro-components 合并语言包（仅 zh 走中文） */
export function resolveElementLocale(locale?: string) {
  return locale === "zh" ? { ...zhCn, ...plusZhCn } : { ...en, ...plusEn };
}

/** 界面密度偏好 → ElConfigProvider size（只有显式 small 才切换） */
export function resolveGlobalUiSize(uiSize?: string): GlobalUiSize {
  return uiSize === "small" ? "small" : "default";
}

/** 响应式 storage 的读取面（只依赖 App 外壳实际使用的两个命名空间） */
export interface AppPreferencesStorage {
  locale?: { locale?: string };
  configure?: { uiSize?: string };
}

/** 响应式 storage → App 外壳的 ElConfigProvider 入参 */
export function useAppPreferences(storage: AppPreferencesStorage) {
  const currentLocale = computed(() =>
    resolveElementLocale(storage.locale?.locale)
  );
  const globalUiSize = computed(() =>
    resolveGlobalUiSize(storage.configure?.uiSize)
  );
  return { currentLocale, globalUiSize };
}
