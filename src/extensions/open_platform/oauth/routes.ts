import { $t } from "@/plugins/i18n";

/**
 * 开放平台 OAuth 授权码同意页（菜单外全屏页）。
 *
 * 由模块裁剪虚拟路由声明装配：`oauth_server` 停用时整条路由随声明文件一起裁剪，
 * 不再由 `remaining.ts` 静态引用页面。
 */
const oauthFullscreenRoutes: Array<RouteConfigsTable> = [
  {
    path: "/oauth/authorize",
    name: "OAuthAuthorize",
    component: () => import("./authorize.vue"),
    meta: {
      title: $t("oauthAuthorize.title"),
      showLink: false,
      rank: 10106
    }
  }
];

export default oauthFullscreenRoutes;
