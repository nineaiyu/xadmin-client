import { h } from "vue";
import { ElTag } from "element-plus";
import { choiceValue } from "@/utils/dict";
import type { PageTableColumn } from "@/components/RePlusPage";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];
type CellRenderer = NonNullable<PageTableColumn["cellRenderer"]>;

/**
 * 性别 / 邀请状态 / 岗位单元格渲染（自 useUserListColumns 抽出，控制单文件行数）。
 * 均为字典或数组形态，框架默认只做 String 化，需页面自渲染。
 *
 * 色彩口径（视觉方向规范）：性别 / 岗位是品类枚举，一律中性标签（info）；
 * 只有邀请状态这类「状态」使用语义色（待接受 warning / 已激活 success）。
 */
export function userBadgeCells({ t }: { t: TFunction }) {
  /** 性别：品类枚举，中性标签（字典色不再参与，避免「蓝男红女」的颜色噪音） */
  const gender: CellRenderer = ({ row, props }) => {
    const value = row.gender;
    return (
      <el-tag size={props.size} type="info" effect="plain">
        {value?.label ?? ""}
      </el-tag>
    );
  };

  /**
   * 邀请开户：pending = 待接受邀请；accepted = 已激活；空 = 非邀请账号
   * （choices 字段下发 {value,label} 对象，label 优先走服务端 i18n，前端键兜底）
   */
  const inviteStatus: CellRenderer = ({ row, props }) => {
    const raw = row.invite_status;
    const status = choiceValue(raw);
    if (!status) return <span>-</span>;
    return (
      <el-tag
        size={props.size}
        type={status === "pending" ? "warning" : "success"}
        effect="plain"
      >
        {raw?.label ??
          t(
            status === "pending"
              ? "systemUser.invitePending"
              : "systemUser.inviteAccepted"
          )}
      </el-tag>
    );
  };

  /** 岗位：类别型多值，中性标签平铺（多值字段框架不做 String 化） */
  const posts: CellRenderer = ({ row, props }) => {
    const list = Array.isArray(row.posts) ? row.posts : [];
    if (!list.length) return h("span", "-");
    return h(
      "div",
      { class: "flex flex-wrap items-center gap-1" },
      list.map((item: Record<string, unknown>, index: number) =>
        h(
          ElTag,
          {
            key: String(item?.pk ?? index),
            size: props.size,
            type: "info",
            effect: "plain"
          },
          () => String(item?.name ?? item?.label ?? "")
        )
      )
    );
  };

  return { gender, inviteStatus, posts };
}
