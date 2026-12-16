import { onClickOutside } from "@vueuse/core";
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useSiteConfigStoreHook } from "@/store/modules/siteConfig";
import { emitter } from "@/utils/mitt";

/** 面板内打开的 EP 弹层（下拉 / 确认框 / 消息盒）是否可见：Esc 要让它先关闭 */
function hasVisiblePopup() {
  return Array.from(
    document.querySelectorAll<HTMLElement>(".el-popper, .el-message-box")
  ).some(
    el =>
      el.getBoundingClientRect().width > 0 &&
      getComputedStyle(el).display !== "none"
  );
}

/** 点击是否落在 teleport 到 body 的 EP 弹层里（弹层内的点击不算「面板之外」） */
function isInPopup(event: MouseEvent) {
  return event
    .composedPath()
    .some(
      node =>
        node instanceof HTMLElement &&
        (node.classList.contains("el-overlay") ||
          node.classList.contains("el-popper") ||
          node.classList.contains("el-message-box"))
    );
}

/**
 * 偏好面板的显隐与关闭链路（自 index.vue 抽出，行数门禁）：面板是常驻浮层
 * （v-show 语义），打开时圈定焦点并支持 Esc 关闭；另含遮罩点击、点击面板外
 * 关闭与公共事件 `openPanel` 打开（打开时兜底同步基线）。
 */
export function usePanelVisibility() {
  const target = ref<HTMLElement | null>(null);
  const show = ref(false);
  const siteConfig = useSiteConfigStoreHook();

  useFocusTrap(target, show, {
    initialFocus: ".lay-panel__header button",
    onEscape: () => {
      // 快捷键录制中：Esc 由录制控件负责取消（不能被面板关闭抢走）
      if (document.querySelector(".shortcut-input__trigger.is-recording")) {
        return;
      }
      // 面板内打开的弹层（下拉/确认框/消息盒）：Esc 先交给弹层关闭，
      // 不连带关闭整个设置面板
      if (hasVisiblePopup()) return;
      show.value = false;
    }
  });

  /**
   * 点击遮罩关闭面板：遮罩铺满视口（z-index 低于面板），点击它即「点在面板之外」。
   * 不依赖 @vueuse 的 onClickOutside 状态机——它在「面板内 pointerdown 之后的首次
   * 外部点击」会被吞掉（需要点两次才关），这里直接挂在遮罩元素上，行为确定。
   */
  function closeByMask() {
    show.value = false;
  }

  onClickOutside(target, event => {
    // Element Plus 弹层挂在 body 上：其内部的点击不是「点面板之外」——否则
    // 面板内打开的任何弹窗一被点击就会连带关闭面板
    if (isInPopup(event)) return;
    if (event.clientX > (target.value?.offsetLeft ?? 0)) return;
    show.value = false;
  });

  onMounted(() => {
    emitter.on("openPanel", () => {
      // 基线兜底：站点配置同步尚未完成（或离线）时，以打开面板时的状态为比对基准
      siteConfig.ensurePreferenceBaseline();
      show.value = true;
    });
  });

  onBeforeUnmount(() => {
    // 解绑`openPanel`公共事件，防止多次触发
    emitter.off("openPanel");
  });

  return { target, show, closeByMask };
}
