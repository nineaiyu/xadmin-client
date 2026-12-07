import { h, type Ref } from "vue";
import {
  formatPageColumns,
  type PageTableColumn
} from "@/components/RePlusPage";

/** 行内 `creator` 嵌套字段（点击跳转 SystemUser 详情） */
export type OperationLogCreatorRow = {
  creator?: { username?: string; pk?: number | string };
};

/**
 * 操作日志列表列渲染：创建人跳转 / 方法+路径合并 / 慢请求标红。
 *
 * 纯装配：处理器在每次调用时新建，列顺序与命中 key 的改写行为保持不变。
 */
export function formatOperationLogListColumns(
  columns: PageTableColumn[],
  {
    onGoDetail,
    slowThreshold
  }: {
    onGoDetail: (row: OperationLogCreatorRow) => void;
    slowThreshold: Ref<number>;
  }
) {
  return formatPageColumns(columns, {
    creator: column => {
      column["cellRenderer"] = ({ row }) => (
        <el-link onClick={() => onGoDetail(row)}>
          {row.creator?.username ? row.creator?.username : "/"}
        </el-link>
      );
    },
    path: column => {
      column["cellRenderer"] = ({ row }) => (
        <span>
          {row.method}: {row.path}
        </span>
      );
    },
    method: column => {
      column.hide = true;
    },
    status_code: column => {
      column["minWidth"] = 100;
    },
    module: column => {
      column["minWidth"] = 200;
    },
    exec_time: column => {
      // 慢请求（超阈值）标红；详情/导出含 changes 字段级 diff
      column["cellRenderer"] = ({ row }) =>
        h(
          "span",
          {
            style:
              row.exec_time != null &&
              Number(row.exec_time) > slowThreshold.value
                ? "color:var(--el-color-danger);font-weight:var(--font-weight-semibold)"
                : ""
          },
          row.exec_time == null ? "—" : `${Number(row.exec_time).toFixed(3)}s`
        );
    }
  });
}
