import { h, ref, type Ref } from "vue";
import { addDialog } from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import CardForm from "../components/CardForm.vue";
import type { useI18n } from "vue-i18n";
import type {
  DashboardCard,
  DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";
import { DEFAULT_CARD_HEIGHT } from "@/utils/cardHeight";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 卡片弹窗（新建 / 编辑双模式）：表单确认后写入页面内存草稿（draftLayout），
 * 随「保存布局」统一提交；抽出独立 composable 控制页面体积（行数门禁）。
 */
export function useCardDialog({
  t,
  datasets,
  updateDraft
}: {
  t: TFunction;
  datasets: Ref<DatasetItem[]>;
  updateDraft: (updater: (layout: DashboardCard[]) => DashboardCard[]) => void;
}) {
  const cardFormRef = ref<InstanceType<typeof CardForm>>();

  function newCardId(): string {
    // HTTP 内网部署没有 secure context，crypto.randomUUID 不存在；保留时间戳+随机的回退。
    const uuid = globalThis.crypto?.randomUUID?.();
    return (
      uuid ?? `card-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    );
  }

  function newCard(): DashboardCard {
    return {
      // 随机 UUID 防撞：毫秒时间戳在快速连建卡片时会重复，后端布局仅要求 id 非空
      id: newCardId(),
      dataset: "",
      title: "",
      chart_type: "number",
      metric: "count",
      span: 6,
      height: DEFAULT_CARD_HEIGHT
    };
  }

  const openCardDialog = () => openCardSettings(null);

  /** 编辑既有卡片（null = 新建）：确认后原位更新内存草稿 */
  const openCardSettings = (card: DashboardCard | null) => {
    const editingId = card?.id ?? null;
    cardFormRef.value = undefined;
    addDialog({
      title: editingId ? t("dashboard.editCard") : t("dashboard.addCard"),
      width: dialogSize("sm"),
      draggable: true,
      destroyOnClose: true,
      closeOnClickModal: false,
      contentRenderer: () =>
        h(CardForm, {
          ref: cardFormRef,
          card: card ?? newCard(),
          datasets: datasets.value
        }),
      beforeSure: (done, { closeLoading }) => {
        const updated = cardFormRef.value?.getPayload();
        if (!updated) {
          closeLoading();
          return;
        }
        updateDraft(layout =>
          editingId
            ? layout.map(item =>
                item.id === editingId ? { ...updated, id: item.id } : item
              )
            : [...layout, { ...updated }]
        );
        done();
      }
    });
  };

  return { openCardSettings, openCardDialog };
}
