import { watch, type Ref } from "vue";
import type {
  DashboardCard,
  DashboardItem,
  DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";
import { useCardDrill } from "./useCardDrill";
import { useDashboardLinkage } from "./useDashboardLinkage";

/**
 * 仪表盘卡片浏览态交互：点维度值 → 打开下钻抽屉 + 联动同盘其他卡（来源卡除外）。
 *
 * 联动复位三条路径：chip 清除、进入编辑态、切换仪表盘——前两者必须连带重拉
 * （否则会留下「提示条已消失但数据仍是过滤结果」的错位现场），切盘由切盘自身重取。
 */
export function useDashboardCardActions({
  view,
  edit
}: {
  view: {
    datasets: Ref<DatasetItem[]>;
    current: Ref<DashboardItem | null>;
    refreshCards: () => void;
  };
  edit: { editing: Ref<boolean> };
}) {
  const { drillVisible, drillCard, openDrill, drillFilter } = useCardDrill();
  const {
    linkage,
    applyFromPoint,
    clear: clearLinkage,
    payloadFor
  } = useDashboardLinkage({ datasets: view.datasets });

  /** 卡片点击：下钻抽屉 + 同步联动（带维度原值时）；联动变化即整盘刷新 */
  const onCardPoint = (
    card: DashboardCard,
    point: { name: string; raw?: unknown } | null
  ) => {
    openDrill(card, point);
    if (applyFromPoint(card, point)) view.refreshCards();
  };

  /** 清除联动并复位到全量视图（chip 关闭按钮） */
  const onClearLinkage = () => {
    clearLinkage();
    view.refreshCards();
  };

  // 编辑态预览不受浏览态过滤影响；切换仪表盘联动复位（卡片属于另一份布局）
  watch(edit.editing, value => {
    if (!value || !linkage.value) return;
    // 清联动必须同时重拉：卡片不监听 linkageFilter，只清不刷会留下「联动提示条已消失、
    // 数据仍是过滤结果」的错位现场（编辑预览与实际布局对不上）
    clearLinkage();
    view.refreshCards();
  });
  watch(
    () => view.current.value?.pk,
    () => clearLinkage()
  );

  return {
    drillVisible,
    drillCard,
    drillFilter,
    openDrill,
    linkage,
    payloadFor,
    onCardPoint,
    onClearLinkage
  };
}
