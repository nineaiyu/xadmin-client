/**
 * 站点水印的状态计算（自 `useSiteWatermark` 下沉，hook 只留定时器与挂载 watch 接线）：
 * 可见性判定、文案与渲染样式的响应式派生。纯映射复用 `@/utils/watermark`，
 * 依赖全部由调用方注入，便于单测。
 */
import { computed, ref } from "vue";
import {
  buildWatermarkRenderOptions,
  defaultSiteWatermark,
  formatWatermarkTime,
  isSiteWatermarkVisible,
  renderWatermarkText,
  type SiteWatermarkConfig,
  type WatermarkRenderOptions
} from "@/utils/watermark";

/** 水印路由的最小读取面（登录页判定 + 路径范围 + 菜单级强制开关） */
export interface SiteWatermarkRoute {
  name?: string | symbol | null;
  path: string;
  meta?: { watermark?: unknown };
}

/** 水印文案模板占位符的取值来源（当前登录用户） */
export interface SiteWatermarkUser {
  username?: string;
  nickname?: string;
  phone?: string;
  email?: string;
  pk?: string | number;
}

/** 水印配置的读取面（站点水印 store 的响应式字段；store 态里为可选） */
export interface SiteWatermarkStore {
  siteWatermark?: SiteWatermarkConfig;
}

export interface SiteWatermarkDeps {
  route: SiteWatermarkRoute;
  user: SiteWatermarkUser;
  store: SiteWatermarkStore;
  setWatermark: (text: string, options: WatermarkRenderOptions) => unknown;
  clear: () => unknown;
}

/** 水印状态：可见性 / 文案 / 渲染样式 / 时间戳源（定时器刷新由调用方驱动） */
export function createSiteWatermarkState(deps: SiteWatermarkDeps) {
  const { route, user, store } = deps;
  const siteWatermark = computed(() => store.siteWatermark);
  const onLoginPage = computed(() => route.name === "Login");
  const siteWatermarkVisible = computed(() =>
    isSiteWatermarkVisible({
      enabled: !!siteWatermark.value?.enabled,
      paths: siteWatermark.value?.paths,
      path: route.path,
      onLoginPage: onLoginPage.value,
      // 菜单级开关（菜单管理 → 页面水印）置顶强制挂载
      menuWatermark: route.meta?.watermark === true
    })
  );
  const watermarkVisible = computed(() => siteWatermarkVisible.value);
  // 时间戳按分钟刷新（文案末尾带时间，便于定位泄露时点）
  const watermarkTime = ref(formatWatermarkTime());
  const watermarkContent = computed(() =>
    renderWatermarkText(siteWatermark.value?.template ?? "", {
      username: user.username,
      nickname: user.nickname,
      phone: user.phone,
      email: user.email,
      pk: user.pk,
      time: watermarkTime.value
    })
  );
  // 渲染样式随站点配置（字号/透明度/旋转角）；样式变化同样触发重挂载
  const watermarkOptions = computed(() =>
    buildWatermarkRenderOptions(siteWatermark.value ?? defaultSiteWatermark)
  );

  return {
    siteWatermarkVisible,
    watermarkVisible,
    watermarkTime,
    watermarkContent,
    watermarkOptions,
    onLoginPage
  };
}
