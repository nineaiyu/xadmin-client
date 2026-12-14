import type { Ref } from "vue";
import type { createColumnSettings } from "./columnSettings";
import type { TableColumnLike } from "./utils";

interface TableRefInstance {
  data?: unknown;
  toggleRowExpansion?: (row: unknown, expanded?: boolean) => void;
  size?: string;
}

interface PureTableBarProps {
  title?: string;
  tableRef?: PropType<TableRefInstance>;
  columns: Array<PropType<TableColumnList>>;
  isExpandAll?: boolean;
  tableKey?: PropType<string | number>;
  /** 父级刷新请求的真实状态；未传时刷新图标走 500ms 兜底动画 */
  refreshLoading?: boolean;
}

/** change 事件载荷 */
interface TableBarChangePayload {
  dynamicColumns: TableColumnLike[];
  size: string;
  /** 容器类名：带表格时为空（已落在本组件根容器），不带表格时交父级装配 */
  renderClass: string;
}

/** 列设置面板的展示与交互面：勾选 / 固定逻辑 + 面板持有的勾选态与重置入口 */
type ColumnSettingsController = ReturnType<typeof createColumnSettings> & {
  checkAll: Ref<boolean>;
  isIndeterminate: Ref<boolean>;
  /** 已勾选项（列 label 序列） */
  checkedColumns: Ref<string[]>;
  /** 面板行清单（label 序列；跟随元数据顺序） */
  checkColumnList: Ref<string[]>;
  dynamicColumns: Ref<TableColumnLike[]>;
  persistPrefs: () => void;
  /** 内部路径（首帧 / 列元数据变化）：按列元数据重算并套用已保存偏好；persist 为真时随后保存 */
  onReset: (persist?: boolean) => void;
  /** 用户显式重置：清空持久化偏好后按 props 默认列重建，密度回落默认；与 onReset 的区别是不再套用偏好 */
  resetToDefault: () => void;
};

export type {
  ColumnSettingsController,
  PureTableBarProps,
  TableBarChangePayload
};
