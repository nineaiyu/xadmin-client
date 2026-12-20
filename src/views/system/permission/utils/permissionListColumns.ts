import { h } from "vue";
import { ElTag } from "element-plus";
import { ModeChoices } from "@/views/system/constants";
import {
  formatPageColumns,
  type PageColumn,
  type PageTableColumn
} from "@/components/RePlusPage";
import { parseFormMode } from "../components/utils/trial";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

type BoundRole = { pk?: unknown; name?: unknown; code?: unknown };

/** 绑定角色单元格：角色名为中性 tag 平铺；无绑定显示占位 `-` */
function renderRoleTags(value: unknown, size?: "default" | "small" | "large") {
  const roles = Array.isArray(value) ? (value as BoundRole[]) : [];
  if (!roles.length) return h("span", "-");
  return h(
    "div",
    { class: "flex flex-wrap items-center gap-1" },
    roles.map((item, index) =>
      h(
        ElTag,
        {
          key: String(item?.pk ?? index),
          size,
          effect: "plain",
          type: "info"
        },
        () => String(item?.name ?? item?.code ?? "")
      )
    )
  );
}

/**
 * 数据权限列表列格式化（自 useDataPermission 拆出）：模式标签 / 生效范围标签 /
 * 统计列与绑定角色统一口径。只做显示层改写，返回入参数组（与 formatPageColumns 契约一致）。
 */
export function formatPermissionListColumns(
  t: TFunction,
  columns: PageTableColumn[]
): PageTableColumn[] {
  // 统计列共用渲染（user_count / dept_count 同口径；取值键随列而定）
  const formatCountColumn = (column: PageTableColumn) => {
    column["width"] = 100;
    column["cellRenderer"] = ({ row }) =>
      String(row[column._column?.key as string] ?? 0);
  };

  /** 「且/或」模式标签（单条规则时服务端统一按或模式保存，标注避免误读） */
  const modeTag = (modeType: unknown, ruleCount: number) => {
    if (ruleCount < 2) {
      return h(ElTag, { effect: "plain", size: "small", type: "info" }, () =>
        t("systemPermission.list.modeSingle")
      );
    }
    const mode = parseFormMode(modeType);
    const isAnd = mode === ModeChoices.AND;
    return h(
      ElTag,
      {
        effect: "plain",
        size: "small",
        type: isAnd ? "warning" : "primary"
      },
      () =>
        isAnd
          ? t("systemPermission.modeAndShort")
          : t("systemPermission.modeOrShort")
    );
  };

  /** 生效范围标签：未绑定菜单 = 通用（全部接口生效） */
  const scopeTag = (menuCount: unknown) => {
    const count = Number(menuCount ?? 0);
    if (!count) {
      return h(ElTag, { effect: "plain", size: "small", type: "info" }, () =>
        t("systemPermission.list.scopeAll")
      );
    }
    return h(ElTag, { effect: "plain", size: "small", type: "info" }, () =>
      t("systemPermission.list.scopeApis", { count })
    );
  };

  return formatPageColumns(columns, {
    name: column => {
      column["minWidth"] = 180;
    },
    mode_type: column => {
      column["width"] = 110;
      column["cellRenderer"] = ({ row }) =>
        modeTag(row.mode_type, Number(row.rule_count ?? 0));
    },
    // 统计列的表头文案走 `systemPermission.<字段名>` 词条（rule_count / menu_count /
    // user_count / dept_count），与框架 formatPublicLabels 的口径一致
    rule_count: column => {
      column["width"] = 90;
      column["cellRenderer"] = ({ row }) => String(row.rule_count ?? 0);
    },
    menu_count: column => {
      column["minWidth"] = 150;
      column["cellRenderer"] = ({ row }) => scopeTag(row.menu_count);
    },
    user_count: formatCountColumn,
    dept_count: formatCountColumn,
    roles: column => {
      column["minWidth"] = 160;
      column["cellRenderer"] = ({ row, props }) =>
        renderRoleTags(row.roles, props?.size);
    },
    created_time: column => {
      column["width"] = 170;
    }
  });
}

/** 数据权限详情列：绑定角色与列表同口径渲染（避免对象数组 JSON 兜底） */
export function formatPermissionDetailColumns(
  columns: PageColumn[]
): PageColumn[] {
  columns.forEach(column => {
    if (column._column?.key !== "roles") return;
    column["render"] = (value: unknown) => renderRoleTags(value);
  });
  return columns;
}
