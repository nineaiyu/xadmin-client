import { h, shallowRef, type Ref } from "vue";
import { ElTag, ElTooltip } from "element-plus";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { loadPatScopeCatalog } from "@/api/user/token";
import type { PageTableColumn } from "@/components/RePlusPage";
import {
  buildScopeIndex,
  formatScopeLines,
  type ScopeOption
} from "@/utils/scopeDisplay";

/**
 * 访问令牌列表的列渲染（自 AccessToken.vue 抽出）。
 *
 * 接口范围目录：只用于把条目（锚定正则）还原成人可读路径；目录拉取失败仅退回
 * 条目原文展示，列表与编辑不受影响。
 */

type TFunction = ReturnType<typeof useI18n>["t"];

/** scope 条目索引（条目值 → 目录条目），供 tooltip 还原人可读路径 */
export type PatScopeIndex = Ref<Map<string, ScopeOption>>;

/** 范围目录索引：挂载时拉取一次，失败保持空索引（条目原样展示） */
export function usePatScopeIndex(): PatScopeIndex {
  const scopeIndex = shallowRef(buildScopeIndex());
  loadPatScopeCatalog()
    .then(res => {
      if (!isSuccess(res)) return;
      scopeIndex.value = buildScopeIndex(res.data?.groups);
    })
    .catch(() => undefined);
  return scopeIndex;
}

/** 列渲染覆盖：状态/接口范围/IP 白名单与时间列空值占位（保持迁移前展示口径） */
export function createPatColumnsFormat(
  t: TFunction,
  scopeIndex: PatScopeIndex
) {
  return (columns: PageTableColumn[]) => {
    columns.forEach(column => {
      switch (column._column?.key) {
        case "is_active":
          column.cellRenderer = ({ row }) =>
            h(
              ElTag,
              { type: row.is_active ? "success" : "danger", size: "small" },
              () => (row.is_active ? t("labels.enable") : t("labels.disable"))
            );
          break;
        case "scopes":
          // 明细走 tooltip：条目本体是锚定正则，列内只显示条数，hover 看到可读路径。
          // 不限范围用醒目的警示标签区分（空范围 = 不限是运行时既定语义；后端
          // 下发显式 unrestricted 字段时以它为准）
          column.cellRenderer = ({ row }) => {
            const items: string[] = row.scopes ?? [];
            const unrestricted =
              row.unrestricted === undefined
                ? !items.length
                : Boolean(row.unrestricted);
            if (unrestricted) {
              return h(ElTag, { type: "warning", size: "small" }, () =>
                t("accessToken.unrestricted")
              );
            }
            return h(
              ElTooltip,
              { placement: "top" },
              {
                default: () =>
                  h(ElTag, { type: "info", size: "small" }, () =>
                    t("accessToken.scopeCount", { n: items.length })
                  ),
                content: () =>
                  h(
                    "div",
                    {
                      class: "text-xs",
                      style: { maxWidth: "420px", whiteSpace: "pre-line" }
                    },
                    formatScopeLines(items, scopeIndex.value)
                  )
              }
            );
          };
          break;
        case "ip_allowlist":
          column.cellRenderer = ({ row }) =>
            (row.ip_allowlist ?? []).length
              ? h(ElTag, { type: "info", size: "small" }, () =>
                  t("accessToken.ipCount", { n: row.ip_allowlist.length })
                )
              : t("accessToken.ipAllowlistUnrestricted");
          break;
        case "expired_at":
        case "last_used_time":
          column.cellRenderer = ({ row }) =>
            row[column._column?.key as string] ?? "—";
          break;
      }
    });
    return columns;
  };
}
