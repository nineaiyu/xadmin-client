/**
 * 版本实时更新检测：从 `src/App.vue` 的 setup 抽出。
 *
 * 仅线上环境 + 「自动检查更新」开关开启时启动轮询：轮询部署端 version.json，
 * 发现新版本时弹刷新提示。设置面板（「关于」页签）切换开关时经全局事件实时启停。
 *
 * 懒加载：version-rocket 及其主题（chartTheme）约占 130KB（rendered），
 * 不进入首屏闭包。`startAppVersionCheck` 返回退订函数，卸载顺序仍由调用方的
 * onBeforeUnmount 统一控制（与抽出前一致）。
 */
import { emitter } from "@/utils/mitt";
import { checkUpdatesEnabled } from "@/utils/autoUpdate";
import { $t, transformI18n } from "@/plugins/i18n";

/** 版本检测轮询间隔（5 分钟） */
export const VERSION_CHECK_POLLING_MS = 300_000;

/** 是否启动版本轮询：生产构建 + 用户开关开启（两个条件缺一不可） */
export function shouldStartVersionCheck(
  mode: string,
  enabled: boolean
): boolean {
  return mode === "production" && enabled;
}

/**
 * 注册版本检测：按当前环境/开关决定是否立即启动轮询，并监听开关切换事件。
 *
 * @returns 退订函数：移除 `checkUpdatesChange` 监听（不关闭已启动的轮询，
 * 与原实现的一致——轮询随开关或页面卸载停止）
 */
export function startAppVersionCheck(): () => void {
  const { version: appVersion, name: appTitle } = __APP_INFO__.pkg;
  const { VITE_PUBLIC_PATH, MODE } = import.meta.env;

  function startVersionCheck() {
    // chartTheme 仅此处用到：随版本检查按需加载，不进首屏闭包
    Promise.all([import("version-rocket"), import("@/utils/chartTheme")])
      .then(([{ checkVersion }, { epColor }]) =>
        checkVersion(
          // config
          {
            pollingTime: VERSION_CHECK_POLLING_MS,
            localPackageVersion: appVersion,
            originVersionFileUrl: `${location.origin}${VITE_PUBLIC_PATH}version.json`
          },
          // options
          {
            title: appTitle,
            description: transformI18n($t("layout.updateCheck")),
            buttonText: transformI18n($t("layout.updateNow")),
            primaryColor: epColor("primary")
          }
        )
      )
      .catch(() => {
        // 版本检测不可用（资源/网络异常）不影响主流程，静默忽略
      });
  }

  function stopVersionCheck() {
    import("version-rocket")
      .then(({ unCheckVersion }) =>
        unCheckVersion({ closeDialog: true, closeWorker: true })
      )
      .catch(() => undefined);
  }

  function applyCheckUpdates(enabled: boolean) {
    if (enabled) startVersionCheck();
    else stopVersionCheck();
  }

  if (shouldStartVersionCheck(MODE, checkUpdatesEnabled())) {
    startVersionCheck();
  }
  emitter.on("checkUpdatesChange", applyCheckUpdates);

  return () => emitter.off("checkUpdatesChange", applyCheckUpdates);
}
