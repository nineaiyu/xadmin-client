import { h, type Ref, type VNode } from "vue";
import {
  ElButton,
  ElDivider,
  ElDropdown,
  ElDropdownItem,
  ElDropdownMenu
} from "element-plus";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import More from "~icons/ep/more-filled";
import OperationButton from "@/components/RePlusPage/src/components/ButtonOperation/src/OperationButton";
import type { OperationButtonsRow } from "@/components/RePlusPage/src/components/ButtonOperation/src/types";
import type { ActionItem, TableActionProps } from "./types";

/** 两段渲染共用的上下文：行数据、按钮尺寸与「操作项 → 操作按钮行模型」的转换 */
export interface ActionRenderContext {
  row: Record<string, unknown>;
  size: TableActionProps["size"];
  buildRow: (item: ActionItem, index: number) => OperationButtonsRow;
}

/**
 * 主操作：行内按钮，相邻按钮之间按需插入竖向分割线（末尾不留线）。
 * 单个按钮复用操作按钮渲染器（OperationButton），沿用图标与确认框约定。
 */
export function renderPrimaryActions(
  actions: ActionItem[],
  ctx: ActionRenderContext,
  divider: boolean
): VNode[] {
  return actions.flatMap((item, index) => {
    const button = h(OperationButton, {
      row: ctx.row,
      buttonRow: ctx.buildRow(item, index),
      size: ctx.size
    });
    return divider && index < actions.length - 1
      ? [button, h(ElDivider, { direction: "vertical" })]
      : [button];
  });
}

/** 「更多」下拉的装配参数 */
export interface MoreDropdownParams {
  /** 下拉中的操作项（已过权限与 ifShow 过滤） */
  actions: ActionItem[];
  ctx: ActionRenderContext;
  /** 下拉实例：hide-on-click=false 后由子按钮在手势完成后回调收起 */
  dropdownRef: Ref<{ handleClose?: () => void } | undefined>;
  /** 「更多」按钮文案（空串 = 仅图标） */
  moreText: string;
  /** 未给 moreText 时触发器的可访问名（通用「更多」文案） */
  fallbackLabel: string;
  closeDropdown: () => void;
}

/**
 * 「更多」下拉：点击触发、选中后不自动收起；子项同样是操作按钮渲染器，
 * 以 isSubButton 身份在下拉内渲染，交互结束后经 closeDropdown 收起下拉。
 */
export function renderMoreDropdown({
  actions,
  ctx,
  dropdownRef,
  moreText,
  fallbackLabel,
  closeDropdown
}: MoreDropdownParams): VNode {
  const label = moreText || fallbackLabel;
  return h(
    ElDropdown,
    {
      ref: dropdownRef,
      trigger: "click",
      hideOnClick: false,
      popperClass: "re-table-action-more",
      class: "re-table-action__more"
    },
    {
      default: () =>
        h(
          ElButton,
          {
            icon: useRenderIcon(More),
            size: ctx.size,
            link: true,
            type: "primary",
            "aria-label": label
          },
          moreText ? () => moreText : undefined
        ),
      dropdown: () =>
        h(ElDropdownMenu, {}, () =>
          actions.map((item, index) =>
            h(ElDropdownItem, { key: item.key ?? index }, () =>
              h(OperationButton, {
                row: ctx.row,
                buttonRow: ctx.buildRow(item, index),
                size: ctx.size,
                isSubButton: true,
                closeDropdown
              })
            )
          )
        )
    }
  );
}
