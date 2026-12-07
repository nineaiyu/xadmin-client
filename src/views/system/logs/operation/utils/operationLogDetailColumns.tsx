import type { Ref } from "vue";
import DataTable from "@/components/DataTable";
import type { PageColumn } from "@/components/RePlusPage";
import { parseChanges } from "./operationLogChanges";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 操作日志详情抽屉列渲染：changes 展示 old/new 对照表，request_uuid 可复制，
 * exec_time 超慢请求阈值标红（与列表列口径一致）。
 */
export function formatOperationLogDetailColumns(
  columns: PageColumn[],
  { t, slowThreshold }: { t: TFunction; slowThreshold: Ref<number> }
) {
  columns.forEach(column => {
    switch (column._column?.key) {
      case "request_uuid":
        column.render = (value: unknown) => (
          <span v-copy={value}>{value || "—"}</span>
        );
        break;
      case "exec_time":
        column.render = (value: unknown) => (
          <span
            style={{
              color:
                value != null && Number(value) > slowThreshold.value
                  ? "var(--el-color-danger)"
                  : undefined,
              fontWeight:
                value != null && Number(value) > slowThreshold.value
                  ? 600
                  : undefined
            }}
          >
            {value == null ? "—" : `${Number(value).toFixed(3)}s`}
          </span>
        );
        break;
      case "changes":
        column.descriptionsItemProps = { span: 2 };
        column.render = (value: unknown) => {
          const rows = parseChanges(value);
          if (!rows.length) return <span>—</span>;
          // el-table 的 data/size/border 属透传 attrs（DataTable 仅声明 label/desc），
          // JSX 对透传 attrs 走严格属性检查，经展开传入
          const tableAttrs = { data: rows, size: "small", border: true };
          return (
            <DataTable {...tableAttrs} label={t("logsOperation.changes")}>
              <el-table-column
                prop="field"
                label={t("logsOperation.changesField")}
                min-width="140"
                show-overflow-tooltip
              />
              <el-table-column
                prop="old"
                label={t("logsOperation.changesOld")}
                min-width="180"
                show-overflow-tooltip
              />
              <el-table-column
                prop="new"
                label={t("logsOperation.changesNew")}
                min-width="180"
                show-overflow-tooltip
              />
            </DataTable>
          );
        };
        break;
      case "method":
        // 列表把 method 合并进 path；详情保持独立列时用标签展示，避免裸串
        column.render = (value: unknown) => (
          <el-tag size="small" effect="plain">
            {String(value ?? "—")}
          </el-tag>
        );
        break;
    }
  });
  return columns;
}
