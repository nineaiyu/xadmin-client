import { computed, h } from "vue";
import { formatAddOrEditOptions } from "./renders";
import { getApiSearchComponent } from "./apiSearch";
import { formatPublicLabels, getPickerShortcuts } from "./index";
import type {
  PageColumn,
  PlusColumnHandler,
  PlusColumnRegistry
} from "./types";

/**
 * 搜索列内置渲染器：input_type -> 对 PageColumn 就地配置
 * 迁移自 columns.tsx formatSearchColumns 的 switch-case
 */
/**
 * 搜索区下拉补可访问名（与表单侧 renderers-form 的 withFieldA11yLabel 同因同法）。
 *
 * plus-pro-components 的 `el-form-item` 标签按 `for`/`id` 关联输入控件，filterable 的
 * `el-select` 内层 combobox（`input.el-select__input`）拿不到该关联 → axe `label`（critical）。
 * 用列的 label（界面上同名的筛选项）作 `aria-label`，只加无障碍属性、不改视觉。
 */
function withSearchA11yLabel(item: PageColumn, label: unknown) {
  const text = typeof label === "string" ? label.trim() : "";
  if (!text) return;
  item.fieldProps = { ...(item.fieldProps ?? {}), "aria-label": text };
}

export const builtinSearchRenderers: PlusColumnRegistry = {
  text: item => {
    item.valueType = "input";
  },
  datetime: item => {
    item.valueType = "date-picker";
    item.fieldProps = {
      valueFormat: "YYYY-MM-DD HH:mm:ss"
    };
  },
  // 日期型过滤（django_filters.DateFilter 的 DateInput 下发 input_type="date"）：
  // 未登记会走回退分支把 valueType 透传成 "date"，plus-pro 无该控件→退化为文本框
  date: item => {
    item.valueType = "date-picker";
    item.fieldProps = {
      valueFormat: "YYYY-MM-DD"
    };
  },
  // 时间型过滤（TimeFilter 的 TimeInput）：值格式与后端 TimeField 同口径
  time: item => {
    item.valueType = "time-picker";
    item.fieldProps = {
      format: "HH:mm:ss",
      valueFormat: "HH:mm:ss"
    };
  },
  datetimerange: item => {
    item.valueType = "date-picker";
    item.fieldProps = {
      shortcuts: getPickerShortcuts(),
      valueFormat: "YYYY-MM-DD HH:mm:ss",
      type: "datetimerange"
    };
    // 栅格与其它筛选项一致（继承表单列默认断点）：半宽覆盖会在三列网格里
    // 占 1.5 列、挤掉同行第三个位置
  },
  number: item => {
    item.valueType = "input";
    item.fieldProps = {
      type: "number"
    };
  },
  select: (item, { column }) => {
    item.valueType = column.input_type as PageColumn["valueType"];
    item.fieldProps = {
      teleported: false,
      filterable: true
    };
    withSearchA11yLabel(item, column.label);
  },
  "select-multiple": (item, { column }) => {
    item.valueType = "select";
    item.fieldProps = {
      multiple: true,
      teleported: false,
      filterable: true
    };
    withSearchA11yLabel(item, column.label);
  },
  "select-ordering": (item, { column, t, te, localeName }) => {
    item.valueType = "select";
    item.fieldProps = {
      teleported: false,
      filterable: true
    };
    withSearchA11yLabel(item, column.label);
    item.options = computed(() => {
      const options = formatAddOrEditOptions(column.choices ?? []);
      options?.forEach(option => {
        // 后端 label = "<verbose_name> ascending|descending"；verbose_name 可能含空格，
        // 只能从末尾匹配方向词，不能按空格切分（多词字段会把方向词拆坏）
        const text = String(option.label ?? "");
        const matched = text.match(/^(.*?)\s+(ascending|descending)$/i);
        if (!matched) {
          option.label = formatPublicLabels(t, te, text, localeName) ?? text;
          return;
        }
        const fieldLabel = matched[1].trim();
        const direction = matched[2].toLowerCase();
        option.label = `${formatPublicLabels(t, te, fieldLabel, localeName) ?? fieldLabel} ${formatPublicLabels(t, te, direction, localeName) ?? direction}`;
      });
      return options;
    });
  }
};

/** 搜索列回退渲染器：对应原 default 分支（含 api-* 自定义搜索组件） */
export const searchFallbackRenderer: PlusColumnHandler = (item, ctx) => {
  const { column } = ctx;
  if (column.input_type.startsWith("api-")) {
    item.renderField = (value, onChange) => {
      return h(getApiSearchComponent(column.input_type), {
        modelValue: value,
        onChange
      });
    };
    // 实体选择器为单控件，栅格与普通筛选项一致（继承表单列默认断点，
    // 不覆盖宽度——覆盖旧半宽档会在三列网格里留下空位）
    // 搜索的时候，如果是api接口返回，则默认值为[]
    if (column?.default === "") {
      column.default = [];
    }
  }
  item.valueType = column.input_type as PageColumn["valueType"];
};
