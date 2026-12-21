import { h } from "vue";
import type { useI18n } from "vue-i18n";
import {
  PanelProfile,
  ReActionPanel,
  openManageDrawer
} from "@/components/ReActionPanel";
import type { AiProfileItem } from "@/api/ai/ai";
import { aiProfileApi } from "@/api/ai/ai";
import { isSuccess } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import { buildAiProfileData, buildAiProfileMetaItems } from "./aiProfilePanel";
import { buildAiProfileActionGroups } from "./aiProfileActions";

import { drawerSize } from "@/components/ReDialog/size";
type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 「管理」抽屉装配（自 useAiProfiles 抽出）：档案资料 + 能力画像 + 探测/配置/
 * 删除动作（低频动作唯一入口）。探测保持抽屉打开（耗时任务 + 进度提示），
 * 编辑/删除先收起再执行（资料卡基于行快照，重开即最新，避免弹层叠加）。
 */
export function useAiProfileManage({
  t,
  flags: { canProbe, canEdit, canDestroy, canRetrieve },
  probeProfile,
  openDialog,
  removeProfile,
  busy
}: {
  t: TFunction;
  flags: {
    canProbe: boolean;
    canEdit: boolean;
    canDestroy: boolean;
    canRetrieve: boolean;
  };
  probeProfile: (row: AiProfileItem, withVision?: boolean) => Promise<void>;
  openDialog: (row: AiProfileItem | null) => void;
  removeProfile: (row: AiProfileItem) => Promise<void>;
  /** 指定档案的异步动作执行中判定（探测按钮转圈） */
  busy: (pk: string) => boolean;
}) {
  const openProfilePanel = async (row: AiProfileItem) => {
    // 消费 retrieve 权限：抽屉资料以详情为准（列表行是快照，激活/探测后会过期）
    let detail = row;
    if (canRetrieve) {
      const res = await aiProfileApi.retrieve(row.pk).catch(normalizeError);
      if (isSuccess(res) && res.data) detail = res.data as AiProfileItem;
    }
    openManageDrawer({
      title: t("aiConfig.panelTitle", { name: detail.name }),
      size: drawerSize("md"),
      render: ({ withClosed }) =>
        h(
          ReActionPanel,
          {
            metaItems: buildAiProfileMetaItems(detail, t),
            groups: buildAiProfileActionGroups({
              t,
              flags: { canProbe, canEdit, canDestroy },
              busy: () => busy(detail.pk),
              handlers: {
                // 探测耗时数十秒且结果以提示呈现：保持抽屉打开（避免用户以为操作丢失）；
                // 编辑弹窗 / 删除确认仍在收起后执行，防止弹层叠加
                probe: () => probeProfile(detail),
                probeVision: () => probeProfile(detail, true),
                edit: withClosed(() => openDialog(detail)),
                remove: withClosed(() => removeProfile(detail))
              }
            })
          },
          {
            profile: () =>
              h(PanelProfile, { profile: buildAiProfileData(detail, t) })
          }
        )
    });
  };

  return { openProfilePanel };
}
