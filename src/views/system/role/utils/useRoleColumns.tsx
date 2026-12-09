import { h } from "vue";
import { ElLink, ElTag } from "element-plus";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { hasAuth } from "@/router/utils";
import {
  formatPageColumns,
  type PageTableColumn
} from "@/components/RePlusPage";

/**
 * 角色列表列宽（px）：「时间列被固定操作列遮半截」的修复配套。
 *
 * 列宽合计（含多选列 48 与操作列实测内容宽约 238）在 1440 视口
 * （内容区约 1122px）下收敛到容器之内，首屏不再出现 1/4 列宽的贴边滚动；
 * 窄屏仍按既有对齐机制回退滚动。识别列（名称 / 标识 / 启用状态）保宽度，
 * 描述为次要信息适当收窄，时间列按 19 字符串取一行完整宽度。
 */
const ROLE_COLUMN_WIDTHS: Record<
  string,
  { minWidth?: number; width?: number }
> = {
  pk: { minWidth: 70 },
  name: { minWidth: 130 },
  code: { minWidth: 126 },
  // 布尔列渲染器写固定 width=120（renderers-form 的 radio 档），覆盖 width 才生效
  is_active: { width: 90 },
  description: { minWidth: 86 },
  updated_time: { width: 168 }
};

/**
 * 角色列表列渲染（自 hook.tsx 抽出）：
 * 「用户数」列（后端关联计数）可点击，跳转到按该角色筛选的用户列表
 * （用户页读取 ?role=<pk> 注入搜索条件，见 system/user/utils/hook.tsx）。
 */
export function useRoleColumns() {
  const router = useRouter();
  const { t } = useI18n();

  const listColumnsFormat = (columns: PageTableColumn[]) =>
    formatPageColumns(columns, {
      ...Object.fromEntries(
        Object.entries(ROLE_COLUMN_WIDTHS).map(([key, size]) => [
          key,
          (column: PageTableColumn) => {
            if (size.minWidth !== undefined) column["minWidth"] = size.minWidth;
            if (size.width !== undefined) column["width"] = size.width;
          }
        ])
      ),
      // 内置角色标记：布尔列默认会被框架渲染成可切换开关（内置角色不可停用），
      // 这里改为只读标签，避免「点了没反应/报错」的误导性交互。
      builtin: column => {
        column["width"] = 72;
        column["cellRenderer"] = ({ row }) =>
          row.builtin
            ? h(ElTag, { type: "info", size: "small" }, () =>
                t("systemRole.builtin")
              )
            : "-";
      },
      user_count: column => {
        column["minWidth"] = 90;
        // 跳转需用户列表权限：无权限时退化为纯文本（此前恒渲染链接，点击被 403 拦，
        // 与 dept 页 user_count 跳转的判定口径对齐）
        if (!hasAuth("list:SystemUser")) {
          column["cellRenderer"] = ({ row }) => String(row.user_count ?? 0);
          return;
        }
        column["cellRenderer"] = ({ row }) =>
          h(
            ElLink,
            {
              type: "primary",
              underline: "never",
              onClick: () =>
                router.push({
                  path: "/system/user/index",
                  query: { role: String(row.pk) }
                })
            },
            () => String(row.user_count ?? 0)
          );
      }
    });

  return { listColumnsFormat };
}
