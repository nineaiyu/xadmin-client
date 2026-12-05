import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { getApiSearchComponents } from "./apiSearch";
import { createGetColumnData } from "./columnAssembly";
import type { PageColumn } from "./types";

/**
 * @description 用与通过api接口，获取对应的column, 进行前端渲染。
 * 纯函数段（展示名兜底 / choices 截断降级 / 校验规则 / 默认值形态 / 详情类型映射）
 * 见同目录 columnRules.ts；装配流程（搜索 / 表单 / 详情 / 列表四类列与取数入口）
 * 见同目录 columnAssembly.tsx；本 hook 只持列集合并接线。
 */
export function useBaseColumns(localeName: string) {
  /**
   * @description 自定义搜索模板（`api-search-*`）
   *
   * 组件由业务侧在应用启动时注册（见 `@/views/system/apiSearch`），
   * 框架层不再反向 import 业务页面组件。
   */
  const apiSearchComponents = getApiSearchComponents();

  const addOrEditRules = ref<Record<string, unknown>>({});
  const addOrEditColumns = ref<PageColumn[]>([]);
  const addOrEditDefaultValue = ref<Record<string, unknown>>({});
  const searchColumns = ref<PageColumn[]>([]);
  const searchDefaultValue = ref<Record<string, unknown>>({});
  const listColumns = ref<PageColumn[]>([]);
  const detailColumns = ref<PageColumn[]>([]);
  const { t, te } = useI18n();

  /**
   * 该方法用于页面onMount内调用，用于第一次渲染页面
   */
  const getColumnData = createGetColumnData({
    t,
    te,
    localeName,
    apiSearchComponents,
    addOrEditRules,
    addOrEditColumns,
    addOrEditDefaultValue,
    searchColumns,
    searchDefaultValue,
    listColumns,
    detailColumns
  });

  return {
    listColumns,
    detailColumns,
    searchColumns,
    getColumnData,
    addOrEditRules,
    addOrEditColumns,
    searchDefaultValue,
    addOrEditDefaultValue
  };
}
