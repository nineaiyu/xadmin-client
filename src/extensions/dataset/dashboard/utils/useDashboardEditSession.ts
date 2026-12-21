import { computed, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { useDesignerGuard } from "@/hooks/useDesignerGuard";
import type { DashboardItem } from "@/extensions/dataset/api/dataset/datasets";
import { DASHBOARD_MAX_CARDS } from "./cardLimits";
import { useDashboardEditing } from "./useDashboardEditing";

type TFunction = ReturnType<typeof useI18n>["t"];
type SwitchGuard = () => boolean | void | Promise<boolean | void>;

/**
 * 仪表盘编辑会话：草稿编辑态（useDashboardEditing）＋未保存守卫＋切换仪表盘前的收口。
 *
 * 「退出编辑」与「切盘」共用同一 dirty 确认：取消都不静默丢草稿。
 */
export function useDashboardEditSession({
  t,
  view
}: {
  t: TFunction;
  view: {
    current: Ref<DashboardItem | null>;
    dashboards: Ref<DashboardItem[]>;
    /** 展示态注册的切盘收口钩子（守卫必须在切换前执行，不能切换后再补确认） */
    setSwitchGuard: (guard: SwitchGuard) => void;
  };
}) {
  const editing = useDashboardEditing({
    t,
    current: view.current,
    dashboards: view.dashboards
  });
  const { confirmLeave } = useDesignerGuard({
    dirty: editing.dirty,
    namespace: "dashboard",
    // 编辑态是页面内联态：路由离开/刷新同样需要守卫（dialog 模式只做弹窗合并）
    mode: "page"
  });
  /** 卡片数量上限（与后端 DASHBOARD_MAX_CARDS 同口径）：达到后禁用「添加卡片」 */
  const cardLimitReached = computed(
    () => editing.layout.value.length >= DASHBOARD_MAX_CARDS
  );

  /** 切换仪表盘前先收口编辑态：草稿有改动时确认，取消则保持当前盘 */
  view.setSwitchGuard(async () => {
    if (editing.dirty.value && !(await confirmLeave())) return false;
    editing.stopEditing();
  });

  /** 编辑 / 退出编辑：退出路径复用同一 dirty 守卫（取消不再静默丢草稿） */
  const onToggleEdit = async () => {
    if (editing.editing.value && editing.dirty.value && !(await confirmLeave()))
      return;
    editing.toggleEdit();
  };

  return { ...editing, cardLimitReached, onToggleEdit };
}
