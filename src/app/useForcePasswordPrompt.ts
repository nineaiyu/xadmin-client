/**
 * 巡检处置联动：管理员要求改密时引导到个人配置页。
 *
 * 从 `src/App.vue` 的 setup 抽出：每会话提示一次（`forcePasswordNotified` 闭包内），
 * 改密成功或已是个人配置页时不再打扰。依赖由调用方注入，便于单测钉住时机。
 */
import { watch } from "vue";
import { $t, transformI18n } from "@/plugins/i18n";
import type { ConfirmOptions } from "@/hooks/useConfirm";

export interface ForcePasswordRoute {
  path: string;
}

export interface ForcePasswordRouter {
  push: (path: string) => unknown;
}

/** 当前用户的改密标记 */
export interface ForcePasswordUser {
  mustChangePassword?: boolean;
}

export interface ForcePasswordDeps {
  route: ForcePasswordRoute;
  router: ForcePasswordRouter;
  user: ForcePasswordUser;
  confirm: (message: string, options?: ConfirmOptions) => Promise<boolean>;
}

export function useForcePasswordPrompt(deps: ForcePasswordDeps) {
  const { route, router, user, confirm } = deps;
  let forcePasswordNotified = false;
  watch(
    () => user.mustChangePassword,
    value => {
      if (!value || forcePasswordNotified) return;
      if (route.path === "/settings/basic") return;
      forcePasswordNotified = true;
      confirm(transformI18n($t("forcePassword.tip")), {
        title: transformI18n($t("forcePassword.title")),
        confirmButtonText: transformI18n($t("forcePassword.submit")),
        cancelButtonText: transformI18n($t("forcePassword.later"))
      }).then(ok => {
        if (ok) router.push("/settings/basic");
      });
    },
    { immediate: true }
  );
}
