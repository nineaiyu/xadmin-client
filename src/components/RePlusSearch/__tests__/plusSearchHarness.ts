import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, type Ref, ref } from "vue";
import { vi, type Mock } from "vitest";
import { i18n } from "@/plugins/i18n";

import { usePlusSearch } from "../src/hooks";
import type { PlusSearchProps } from "../src/types";

/**
 * usePlusSearch 挂载夹具：在宿主组件的 setup 里调用 hook（i18n 需要组件上下文）。
 *
 * 只替换 hook 之外的依赖：下拉实例（el-select）与内嵌列表实例（RePlusPage）。
 * 列表实例按 hook 的取用形态搭两层 getTableRef()，选择 API 为替身。
 */

/** 一行候选数据（label 取自 valueProps.label 指向的字段） */
export type SearchRow = { pk: number; name: string } & Record<string, unknown>;

/** 列表实例的选择 API 调用记录 */
export interface TableCalls {
  toggleRowSelection: Mock;
  clearSelection: Mock;
}

export interface MountOptions {
  /** v-model 初值（缺省空数组 = 多选形态） */
  modelValue?: unknown;
  multiple?: boolean;
  isTree?: boolean;
  pagination?: PlusSearchProps["pagination"];
  valueProps?: PlusSearchProps["valueProps"];
  /** 是否交付下拉实例（缺省交付；false 模拟 ref 尚未就位） */
  withSelect?: boolean;
}

export interface SearchFixture {
  wrapper: VueWrapper;
  hook: ReturnType<typeof usePlusSearch>;
  /** v-model 绑定值（即 el-select 的 modelValue） */
  selectValue: Ref<unknown>;
  /** 下拉实例的 blur 调用记录 */
  blur: Mock;
  table: TableCalls;
  /** 模拟内嵌列表取数完成（searchComplete 的载荷形态），并等回显勾选落地 */
  loadRows: (rows: SearchRow[]) => Promise<void>;
  /** 模拟列表的一轮勾选变化，并等合并落地 */
  select: (rows: SearchRow[]) => Promise<void>;
  settle: () => Promise<void>;
}

/** 内嵌列表实例：hook 经两级 getTableRef() 取到表格的选择 API */
function createTable() {
  const toggleRowSelection = vi.fn();
  const clearSelection = vi.fn();
  return {
    calls: { toggleRowSelection, clearSelection },
    instance: {
      getTableRef: () => ({
        getTableRef: () => ({ toggleRowSelection, clearSelection })
      })
    }
  };
}

const mounted: VueWrapper[] = [];

/** 挂载 hook；缺省多选、label 取 name、主键取 pk */
export function mountPlusSearch(options: MountOptions = {}): SearchFixture {
  const { calls, instance } = createTable();
  const blur = vi.fn();
  const selectRef = ref(options.withSelect === false ? undefined : { blur });
  const tableRef = ref(instance);
  const selectValue = ref<unknown>(
    "modelValue" in options ? options.modelValue : []
  );
  const props: PlusSearchProps = {
    api: {},
    multiple: options.multiple ?? true,
    isTree: options.isTree ?? false,
    pagination: options.pagination ?? {},
    valueProps: options.valueProps ?? { value: "pk", label: "name" }
  };

  let hook!: ReturnType<typeof usePlusSearch>;
  const wrapper = mount(
    defineComponent({
      name: "PlusSearchHost",
      setup() {
        hook = usePlusSearch(selectRef, tableRef, selectValue, props);
        return () => h("div");
      }
    }),
    { global: { plugins: [i18n] } }
  );
  mounted.push(wrapper);

  return {
    wrapper,
    hook,
    selectValue,
    blur,
    table: calls,
    loadRows: async rows => {
      hook.searchComplete({ res: { data: { results: rows } } } as never);
      await flushPromises();
    },
    select: async rows => {
      hook.handleSelectionChange(rows);
      await flushPromises();
    },
    settle: async () => {
      await flushPromises();
    }
  };
}

/** 卸载当前用例挂载的宿主组件 */
export function unmountAll() {
  while (mounted.length > 0) mounted.pop()?.unmount();
}
