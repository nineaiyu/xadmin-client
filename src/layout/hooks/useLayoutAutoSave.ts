import { onBeforeUnmount, watch } from "vue";
import { useGlobal } from "@pureadmin/utils";
import { useSiteConfigStoreHook } from "@/store/modules/siteConfig";

/** 首屏初始化回写的吸收窗口（见下方 startupQuietUntil 的说明） */
const STARTUP_QUIET_MS = 700;

/**
 * 项目设置实时生效：layout / configure 任意设置项变更即防抖自动 PATCH
 * （不再依赖面板里的「保存配置」按钮；首次挂载不触发）。
 *
 * 两类无意义写入必须挡掉，否则每次页面加载都会整包 PATCH 一次站点配置：
 * - 启动静默窗口：首屏会把站点配置回写本地存储（主题色大小写归一、菜单布局、
 *   侧栏状态等初始化动作），窗口内的变化只重设同步基线，不发保存；
 * - 幂等跳过：窗口外的写入若与最近一次服务端同步快照深比较无差异也不发保存。
 */
export function useLayoutAutoSave() {
  const { $storage } = useGlobal<GlobalPropertiesApi>();

  let startupQuietUntil = Date.now() + STARTUP_QUIET_MS;

  /**
   * 用户一旦交互即结束静默窗口。
   *
   * 窗口只用于吸收首屏初始化回写（主题色大小写归一、菜单布局等），但「页面刚打开
   * 就点开关」是真实改动：若被窗口吞掉，本地已生效、服务端仍是旧值，刷新后回退
   * （历史缺陷：暗色模式 / 灰色模式用例在 700ms 内点击即丢保存）。
   */
  const endStartupQuiet = () => {
    startupQuietUntil = 0;
  };
  window.addEventListener("pointerdown", endStartupQuiet, {
    once: true,
    capture: true,
    passive: true
  });
  window.addEventListener("keydown", endStartupQuiet, {
    once: true,
    capture: true
  });

  // 初次交互后 once 监听自动移除；无交互即卸载（布局重挂载）时必须显式清理，避免累积
  onBeforeUnmount(() => {
    window.removeEventListener("pointerdown", endStartupQuiet, true);
    window.removeEventListener("keydown", endStartupQuiet, true);
  });

  watch(
    () => [$storage.layout, $storage.configure],
    () => {
      const siteConfigStore = useSiteConfigStoreHook();
      if (Date.now() < startupQuietUntil || !siteConfigStore.syncedSnapshot) {
        siteConfigStore.captureSyncedSnapshot();
        // 偏好比对基线（「撤销本次调整」的比对基准与回填值）同步重捕：启动期这些
        // 回写同样不是用户改动（如站点配置下发 `#006BE6`、运行时归一为 `#006be6`），
        // 不重捕会让面板一打开就带红点
        siteConfigStore.capturePreferenceBaseline();
        return;
      }
      if (siteConfigStore.shouldSkipAutoSave()) {
        return;
      }
      siteConfigStore.autoSaveSiteConfig();
    },
    { deep: true }
  );
}
