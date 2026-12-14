/**
 * 菜单行操作域：动作清单 + 危险动作确认。
 *
 * 动作清单（行内「更多」下拉与右键菜单共用同一份声明）的单一来源价值：
 * 动作的可用条件（权限点 / 节点类型）只写一次，两个入口不会漂移；新增动作只需在此追加。
 * 确认对话框与动作同域收口：删除必须**始终**告知三件事——① 目录会级联带走全部后代
 * （后端软删级联，同时间戳成组恢复）；② 会被哪些角色引用（后端 impact 计算器的
 * samples）；③ 删错了能从哪里恢复（回收站）。因此不复用「无影响即直接放行」的通用实现。
 */

import { h } from "vue";
import type { useI18n } from "vue-i18n";
import { copyText } from "@/utils/clipboard";
import { useConfirm } from "@/hooks/useConfirm";
import { currentLocale } from "@/plugins/i18n";
import { formatList } from "@/utils/listFormat";
import { hasAuth } from "@/router/utils";
import { MenuChoices } from "@/views/system/constants";
import type { MenuApi } from "./menuMutationTypes";
import { rowPathText } from "./normalize";
import { displayTitle } from "./useMenuFilter";
import type {
  MenuAuths,
  MenuNodeAction,
  MenuRow,
  MoveDirection
} from "./types";

import EditPen from "~icons/ep/edit-pen";
import DocumentAdd from "~icons/ep/document-add";
import Key from "~icons/ep/key";
import CopyDocument from "~icons/ep/copy-document";
import Files from "~icons/ep/files";
import ArrowUp from "~icons/ep/arrow-up-bold";
import ArrowDown from "~icons/ep/arrow-down-bold";
import Top from "~icons/ep/top";
import SwitchButton from "~icons/ep/switch-button";
import Delete from "~icons/ep/delete";

type TFunction = ReturnType<typeof useI18n>["t"];

// ---------------------------------------------------------------- 动作清单

export interface MenuActionContext {
  t: TFunction;
  auth: MenuAuths;
  openEdit: (row: MenuRow) => void;
  openCreate: (parent: MenuRow) => void;
  openPermission: (row: MenuRow) => void;
  openRename: (row: MenuRow) => void;
  openClone: (row: MenuRow) => void;
  remove: (row: MenuRow) => void;
  move: (row: MenuRow, direction: MoveDirection) => void;
  /** 行内启停：值取反 */
  toggleActive: (row: MenuRow) => void;
}

/** 复制并提示（失败给出可读原因，不静默） */
function copy(value: string) {
  if (value) void copyText(value);
}

/** 基础动作：编辑 / 加子级 / 权限码入口 / 克隆 / 重命名（按权限与节点类型收敛） */
function buildBasicActions(
  row: MenuRow,
  ctx: MenuActionContext,
  isPermission: boolean
): MenuNodeAction[] {
  const { t, auth } = ctx;
  const actions: MenuNodeAction[] = [];

  if (auth.partialUpdate) {
    actions.push({
      code: "edit",
      label: t("buttons.edit"),
      icon: EditPen,
      run: () => ctx.openEdit(row)
    });
  }
  if (auth.create && !isPermission) {
    actions.push({
      code: "addChild",
      label: t("systemMenu.action.addChild"),
      icon: DocumentAdd,
      run: () => ctx.openCreate(row)
    });
  }
  if (auth.permissions && row.menuType === MenuChoices.MENU) {
    actions.push({
      code: "permissions",
      label: t("systemMenu.addPermissions"),
      icon: Key,
      run: () => ctx.openPermission(row)
    });
  }
  if (auth.create) {
    actions.push({
      code: "clone",
      label: t("systemMenu.action.clone"),
      icon: Files,
      run: () => ctx.openClone(row)
    });
  }
  if (auth.partialUpdate) {
    actions.push({
      code: "rename",
      label: t("systemMenu.action.rename"),
      icon: EditPen,
      run: () => ctx.openRename(row)
    });
  }
  return actions;
}

/** 复制动作：复制路径（权限点复制接口 path），权限点另提供复制权限标识 */
function buildCopyActions(
  row: MenuRow,
  isPermission: boolean,
  t: TFunction
): MenuNodeAction[] {
  const actions: MenuNodeAction[] = [
    {
      code: "copyPath",
      label: isPermission
        ? t("systemMenu.action.copyPermissionPath")
        : t("systemMenu.action.copyPath"),
      icon: CopyDocument,
      run: () => copy(isPermission ? row.path : rowPathText(row))
    }
  ];
  if (isPermission) {
    actions.push({
      code: "copyCode",
      label: t("systemMenu.action.copyCode"),
      icon: CopyDocument,
      run: () => copy(row.name)
    });
  }
  return actions;
}

/** 同层排序动作：上移 / 下移 / 置顶 */
function buildRankActions(
  row: MenuRow,
  ctx: MenuActionContext
): MenuNodeAction[] {
  const { t, auth } = ctx;
  if (!auth.rank) return [];
  return [
    {
      code: "moveUp",
      label: t("systemMenu.action.moveUp"),
      icon: ArrowUp,
      run: () => ctx.move(row, "up")
    },
    {
      code: "moveDown",
      label: t("systemMenu.action.moveDown"),
      icon: ArrowDown,
      run: () => ctx.move(row, "down")
    },
    {
      code: "moveTop",
      label: t("systemMenu.action.moveTop"),
      icon: Top,
      run: () => ctx.move(row, "top")
    }
  ];
}

/** 状态动作：启停（与上方分组）+ 删除（危险动作） */
function buildStateActions(
  row: MenuRow,
  ctx: MenuActionContext
): MenuNodeAction[] {
  const { t, auth } = ctx;
  const actions: MenuNodeAction[] = [];
  if (auth.partialUpdate) {
    actions.push({
      code: "toggleActive",
      label: row.isActive
        ? t("systemMenu.action.disable")
        : t("systemMenu.action.enable"),
      icon: SwitchButton,
      divided: true,
      run: () => ctx.toggleActive(row)
    });
  }
  if (auth.destroy) {
    actions.push({
      code: "delete",
      label: t("buttons.delete"),
      icon: Delete,
      danger: true,
      run: () => ctx.remove(row)
    });
  }
  return actions;
}

/** 组装某个菜单节点的可用动作（无权限的动作不进入清单） */
export function buildNodeActions(
  row: MenuRow,
  ctx: MenuActionContext
): MenuNodeAction[] {
  const isPermission = row.menuType === MenuChoices.PERMISSION;
  return [
    ...buildBasicActions(row, ctx, isPermission),
    ...buildCopyActions(row, isPermission, ctx.t),
    ...buildRankActions(row, ctx),
    ...buildStateActions(row, ctx)
  ];
}

// ---------------------------------------------------------------- 危险动作确认

/** 只依赖影响面预检能力：调用方传 reactive 包装后的菜单 API 实例也能通过类型检查 */
type ImpactApi = Pick<MenuApi, "impact">;

interface ImpactItem {
  key: string;
  label: string;
  count: number;
  hint?: string;
  samples?: string[];
}

interface ImpactResult {
  pk: string;
  name: string;
  has_impact: boolean;
  items: ImpactItem[];
}

interface ImpactPayload {
  results: ImpactResult[];
  totals: ImpactItem[];
  has_impact: boolean;
}

/** 拉取影响面（失败返回空：预检不可用不阻断删除，与列表页口径一致） */
async function fetchImpact(
  api: ImpactApi,
  pks: Array<string | number>
): Promise<ImpactPayload | null> {
  // 无 impact 权限时后端必 403：不发起必失败的请求，直接按「不可用」降级
  if (!hasAuth("impact:SystemMenu")) return null;
  const res = await api.impact(pks).catch(() => null);
  return (res?.data as ImpactPayload | undefined) ?? null;
}

/** 确认内容：级联范围 + 影响面明细 + 恢复路径 */
function renderContent(
  rows: MenuRow[],
  payload: ImpactPayload | null,
  t: TFunction
) {
  const cascade = rows.filter(
    row => row.menuType === MenuChoices.DIRECTORY && row.descendantCount > 0
  );
  const blocks = [
    h(
      "div",
      { class: "mb-2" },
      t("systemMenu.confirm.removeCount", { count: rows.length })
    )
  ];

  cascade.slice(0, 5).forEach(row => {
    blocks.push(
      h(
        "div",
        { class: "pl-2 text-sm text-[var(--el-color-warning)]" },
        t("systemMenu.confirm.cascade", {
          title: displayTitle(row),
          count: row.descendantCount
        })
      )
    );
  });

  const impacted = (payload?.results ?? []).filter(item => item.has_impact);
  impacted.slice(0, 5).forEach(item => {
    blocks.push(
      h("div", { class: "mt-2" }, [
        h("div", { class: "font-medium" }, item.name || item.pk),
        ...item.items.map(child =>
          h(
            "div",
            { class: "pl-2 text-sm text-[var(--el-text-color-secondary)]" },
            [
              t("systemMenu.confirm.impactItem", {
                label: child.label,
                count: child.count
              }),
              child.samples?.length
                ? t("systemMenu.confirm.impactSamples", {
                    samples: formatList(child.samples, currentLocale())
                  })
                : ""
            ]
          )
        )
      ])
    );
  });

  if (!payload) {
    blocks.push(
      h(
        "div",
        { class: "mt-2 text-sm text-[var(--el-text-color-secondary)]" },
        t("systemMenu.confirm.impactUnavailable")
      )
    );
  }

  blocks.push(
    h(
      "div",
      { class: "mt-3 text-sm text-[var(--el-text-color-secondary)]" },
      t("systemMenu.confirm.recycleHint")
    )
  );
  return h("div", blocks);
}

/** 删除前确认：返回 true = 继续删除 */
export async function confirmMenuDelete(
  api: ImpactApi,
  rows: MenuRow[],
  t: TFunction
): Promise<boolean> {
  if (!rows.length) return false;
  const confirm = useConfirm();
  const payload = await fetchImpact(
    api,
    rows.map(row => row.pk)
  );
  return confirm(renderContent(rows, payload, t), {
    title: t("systemMenu.confirm.removeTitle"),
    confirmButtonText: t("buttons.delete"),
    danger: true,
    customClass: "menu-confirm-box"
  });
}

/** 批量启停前的后果说明（目录会级联页面，权限点不受影响） */
export async function confirmBatchActive(
  rows: MenuRow[],
  isActive: boolean,
  t: TFunction,
  cascadeCount = 0
): Promise<boolean> {
  if (!rows.length) return false;
  const confirm = useConfirm();
  const directories = rows.filter(
    row => row.menuType === MenuChoices.DIRECTORY && row.descendantCount > 0
  );
  const blocks = [
    h(
      "div",
      { class: "mb-2" },
      isActive
        ? t("systemMenu.confirm.activeCount", { count: rows.length })
        : t("systemMenu.confirm.inactiveCount", { count: rows.length })
    )
  ];
  if (cascadeCount > 0) {
    blocks.push(
      h(
        "div",
        { class: "text-sm text-[var(--el-text-color-secondary)]" },
        t(
          isActive
            ? "systemMenu.confirm.cascadeActiveHint"
            : "systemMenu.confirm.cascadeInactiveHint",
          { count: cascadeCount }
        )
      )
    );
  }
  if (!isActive && directories.length) {
    blocks.push(
      h(
        "div",
        { class: "text-sm text-[var(--el-color-warning)]" },
        t("systemMenu.confirm.inactiveDirectoryHint")
      )
    );
  }
  return confirm(h("div", blocks), {
    title: isActive
      ? t("systemMenu.confirm.activeTitle")
      : t("systemMenu.confirm.inactiveTitle")
  });
}
