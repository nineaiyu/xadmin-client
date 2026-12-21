import { computed, ref, type Ref } from "vue";
import { hasAuth } from "@/router/utils";
import { choiceValue } from "@/utils/dict";
import type {
  ScreenItem,
  ScreenLayoutMode
} from "@/extensions/dataset/api/dataset/analysis";

/**
 * 设计器的模式、写权限守卫与编辑序号（自 designer.vue 抽出，行数门禁）。
 *
 * - 只读态：非创建者记录后端会拒绝写入（1003），前端进入即置只读，属 UX 层守卫——
 *   写权威始终在后端，详情接口未返回 `is_owner` 时按可编辑放行；
 * - 编辑序号：`markDirty` 单调递增；保存发起时快照，成功回调只在序号未前进时清
 *   `dirty`（防保存 RTT 内的新编辑被误判「已保存」，见 useScreenPersistence）；
 * - 模式切换只写 `layout_mode` 语义（坐标不互转，另一模式载荷原样保留）。
 */
export function useDesignerMode(deps: {
  screen: Ref<ScreenItem | null>;
  dirty: Ref<boolean>;
  /** 切换模式时清空两侧选中（各模式的选择互不影响） */
  clearSelection: () => void;
}) {
  const mode = ref<ScreenLayoutMode>("grid");
  const preview = ref(false);

  const readonly = computed(
    () =>
      !hasAuth("partialUpdate:DataScreen") ||
      deps.screen.value?.is_owner === false
  );
  const locked = computed(() => preview.value || readonly.value);
  const isFree = computed(() => mode.value === "free");

  let editSeq = 0;
  const markDirty = () => {
    deps.dirty.value = true;
    editSeq += 1;
  };
  /** 编辑序号快照（只读；保存链路用它判断往返期间是否有新编辑） */
  const currentEditSeq = () => editSeq;

  /** 切走时记下的编辑序号：切回已保存模式且期间无编辑可复位脏标记 */
  let modeDirtySeq = -1;
  function switchMode(next: ScreenLayoutMode) {
    if (next === mode.value) return;
    const saved = choiceValue(deps.screen.value?.layout_mode);
    mode.value = next;
    deps.clearSelection();
    if (saved !== next) {
      markDirty();
      modeDirtySeq = editSeq;
    } else if (modeDirtySeq === editSeq) {
      // 切走又切回已保存模式且期间没有其它编辑：草稿与已保存一致，复位脏标记
      deps.dirty.value = false;
      modeDirtySeq = -1;
    }
  }

  return {
    mode,
    preview,
    readonly,
    locked,
    isFree,
    markDirty,
    editSeq: currentEditSeq,
    switchMode
  };
}
