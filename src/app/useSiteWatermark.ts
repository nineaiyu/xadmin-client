/**
 * 站点水印的应用侧接线：从 `src/App.vue` 的 setup 抽出。
 *
 * 职责边界：状态派生（可见性 / 文案 / 样式）见 siteWatermarkState.ts；本 hook 只提供
 * 每分钟时间戳刷新的启停（由调用方在原有 onMounted / onBeforeUnmount 时机注册）与
 * `syncWatermark` 的原 immediate watch（先 clear 再挂载，避免节点叠加）。
 *
 * 依赖全部由调用方注入（路由 / 当前用户 / 水印 store / useWatermark 的 clear+setWatermark），
 * 便于单测且不把 pinia 与组件上下文拖进模块。
 */
import { nextTick, watch } from "vue";
import { formatWatermarkTime } from "@/utils/watermark";
import {
  createSiteWatermarkState,
  type SiteWatermarkDeps
} from "./siteWatermarkState";

export type {
  SiteWatermarkRoute,
  SiteWatermarkStore,
  SiteWatermarkUser
} from "./siteWatermarkState";

export function useSiteWatermark(deps: SiteWatermarkDeps) {
  const { setWatermark, clear } = deps;
  const {
    siteWatermarkVisible,
    watermarkVisible,
    watermarkTime,
    watermarkContent,
    watermarkOptions,
    onLoginPage
  } = createSiteWatermarkState(deps);
  let timer: number | undefined;

  /** 每分钟刷新一次时间戳：仅在水印可见时更新（与 setup 内原实现一致） */
  function startMinuteTimer() {
    timer = window.setInterval(() => {
      if (siteWatermarkVisible.value)
        watermarkTime.value = formatWatermarkTime();
    }, 60_000);
  }

  /** 停止时间戳刷新（组件卸载时调用） */
  function stopMinuteTimer() {
    if (timer) window.clearInterval(timer);
  }

  /** 注册水印挂载 watch（immediate）：可见时先清后挂，否则仅清除 */
  function syncWatermark() {
    watch(
      [watermarkVisible, watermarkContent, watermarkOptions, onLoginPage],
      async ([visible]) => {
        await nextTick();
        if (visible && !onLoginPage.value) {
          // 先清除再挂载：文案/样式刷新时避免水印节点叠加
          clear();
          setWatermark(watermarkContent.value, watermarkOptions.value);
        } else {
          clear();
        }
      },
      {
        immediate: true
      }
    );
  }

  return {
    watermarkVisible,
    watermarkTime,
    watermarkContent,
    watermarkOptions,
    startMinuteTimer,
    stopMinuteTimer,
    syncWatermark
  };
}
