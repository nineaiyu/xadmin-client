import { $t, ensureModuleLocale } from "@/plugins/i18n";

/** 模块全屏页组件加载前先就绪模块词条（与虚拟视图加载表同口径） */
const loadScreenPage = async <T>(loader: () => Promise<T>): Promise<T> => {
  await ensureModuleLocale("analysis");
  return loader();
};

/**
 * 大屏「菜单外全屏页」声明（投屏页 / 画布设计器）。
 *
 * 由 `src/router/modules/remaining.ts` 以 glob 自动装配：模块新增同类全屏页面时
 * 只在本文件追加一条，无需改动框架路由表。
 */
const screenFullscreenRoutes: Array<RouteConfigsTable> = [
  {
    path: "/analysis/screen/display",
    name: "DataScreenDisplay",
    component: () => loadScreenPage(() => import("./display.vue")),
    meta: {
      title: $t("menus.dataScreen"),
      showLink: false,
      rank: 10105,
      // 展板态：全屏投屏不弹站点级通知/公告浮层（会直接盖住大屏内容）
      kiosk: true
    }
  },
  {
    path: "/analysis/screen/designer",
    name: "DataScreenDesigner",
    component: () => loadScreenPage(() => import("./designer.vue")),
    meta: {
      title: $t("menus.dataScreen"),
      showLink: false,
      rank: 10106
    }
  }
];

export default screenFullscreenRoutes;
