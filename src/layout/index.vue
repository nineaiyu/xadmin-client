<script lang="ts" setup>
import "@/style/animate-subset.css";
// 引入 src/components/ReIcon/src/offlineIcon.ts 文件中所有使用addIcon添加过的本地图标
import "@/components/ReIcon/src/offlineIcon";
import { useI18n } from "vue-i18n";
import { emitter } from "@/utils/mitt";
import { useAppStoreHook } from "@/store/modules/app";
import { useSettingStoreHook } from "@/store/modules/settings";
import { useUserStoreHook } from "@/store/modules/user";
import { useDataThemeChange } from "@/layout/hooks/useDataThemeChange";
import { useSystemThemeWatch } from "@/layout/hooks/useSystemThemeWatch";
import { useHeaderAutoHide } from "@/layout/hooks/useHeaderAutoHide";
import { usePreferenceAttributes } from "@/layout/hooks/usePreferenceAttributes";
import { createTagsPreferences } from "@/layout/hooks/tagViewsConfig";
import { useLayoutChrome } from "@/layout/hooks/useLayoutChrome";
import { useLayoutShellState } from "@/layout/hooks/useLayoutShellState";
import { useResponsiveLayout } from "@/layout/hooks/useResponsiveLayout";
import { useLayoutAutoSave } from "@/layout/hooks/useLayoutAutoSave";
import { useLayoutShortcutKeys } from "@/layout/hooks/useLayoutShortcutKeys";
import { useLockScreen } from "@/layout/hooks/useLockScreen";
import { headerModeToAutoHide } from "@/layout/hooks/layoutModes";
import {
  computed,
  defineComponent,
  getCurrentInstance,
  h,
  onBeforeMount,
  onMounted,
  ref
} from "vue";

import { useGlobal } from "@pureadmin/utils";
import { useRoute } from "vue-router";
import { usePermissionStoreHook } from "@/store/modules/permission";
import { prefetchRoutesTo } from "@/utils/routePrefetch";
import LayTag from "./components/lay-tag/index.vue";
import LayNavbar from "./components/lay-navbar/index.vue";
import LayContent from "./components/lay-content/index.vue";
import LaySetting from "./components/lay-setting/index.vue";
import LayLock from "./components/lay-lock/index.vue";
import LayImpersonation from "./components/lay-impersonation/index.vue";
import NavVertical from "./components/lay-sidebar/NavVertical.vue";
import NavHorizontal from "./components/lay-sidebar/NavHorizontal.vue";
import BackTopIcon from "@/assets/svg/back_top.svg?component";
import ReBackTop from "@/components/ReBackTop";
import { setupTippy } from "./tippy";

// vue-tippy 全局注册下移到布局层（消费点全在布局树内；入口注册会把
// tippy 引擎与主题样式拖进首屏闭包，详见 ./tippy 的说明）
setupTippy(getCurrentInstance()!.appContext.app);

const { t } = useI18n();
const { $storage } = useGlobal<GlobalPropertiesApi>();
const appWrapperRef = ref();
const pureSetting = useSettingStoreHook();

// 外壳状态派生（侧栏可见性 / 顶栏模式 / 有效布局模式 / `set` 类名集合）
const {
  sidebarHidden,
  headerMode,
  fixedHeader,
  headerHiddenByConfig,
  layoutMode,
  sidebarVisible,
  fullContent,
  sidebarInert,
  set
} = useLayoutShellState();

/**
 * 固定头部总高（顶栏 + 页签条）：「内容区让位」（lay-content）与「侧栏排在
 * 顶栏下方」的偏移（混合 / 侧边导航，见 style/sidebar）共用同一口径，落到
 * `--layout-chrome-h` 变量上。组合输入的纯计算见 hooks/chromeHeight.ts（带
 * 表驱动单测）。
 * - 隐藏页签：只剩顶栏；隐藏顶栏（CSS 级）：只剩页签条；全屏内容：0。
 */
const { tagsStyle } = createTagsPreferences();
const { chromeHeight, impersonationExtra } = useLayoutChrome({
  fullContent: () => fullContent.value,
  hideTabs: () => Boolean($storage?.configure?.hideTabs),
  headerHidden: () =>
    headerHiddenByConfig.value || Boolean(pureSetting.hiddenSideBar),
  tagsStyle: () => tagsStyle.value,
  impersonating: () => Boolean(useUserStoreHook().impersonator)
});

// 顶栏滚动自动隐藏：开关与「固定顶栏」同时成立才启用（非固定头布局与全屏内容下无固定头部可隐藏）
const { hidden: headerHidden } = useHeaderAutoHide(
  () =>
    fixedHeader.value &&
    headerModeToAutoHide(headerMode.value) &&
    !fullContent.value,
  () => headerMode.value === "auto-scroll"
);

// 圆角 / 字号 / 侧栏宽度 / 灰度色弱 / 半暗侧栏同步到 <html>，随设置面板改动实时生效；
// 「跟随系统」的常驻监听同样挂在布局层（设置面板按需挂载，不承载常驻副作用）
usePreferenceAttributes();

// 布局级快捷键：锁屏 / 折叠侧栏 / 打开偏好面板 / 退出登录，
// 键位与总开关见设置面板「快捷键」页签（键位录制即改即生效）
const { lock } = useLockScreen();
useLayoutShortcutKeys({
  lock,
  toggleSidebar: () => {
    // full-content 布局不渲染侧栏；此时写持久化折叠态会让切回其他布局时侧栏意外收起
    if (fullContent.value) return;
    useAppStoreHook().toggleSideBar();
  },
  openPreferences: () => emitter.emit("openPanel" as never),
  logout: () => useUserStoreHook().logOut()
});
useSystemThemeWatch();

// 项目设置实时生效（layout/configure 变更即防抖 PATCH，首次挂载与初始化回写不触发）
useLayoutAutoSave();

// 窗口尺寸自适应：断点切换设备档 / 侧栏折叠态，并把有效布局模式同步到 body[layout]
useResponsiveLayout({ appWrapperRef, layoutMode });

onMounted(() => {
  // 空闲时段预取高频页面 chunk（菜单顺序近似常用度）：缩短二次导航等待，
  // 上限 4 个、跳过当前页、失败静默，见 utils/routePrefetch.ts
  const route = useRoute();
  const paths = usePermissionStoreHook()
    .flatteningRoutes.filter(item => item.path && !item.meta?.frameSrc)
    .map(item => item.path);
  prefetchRoutesTo(paths, { limit: 4, current: route.path });
});

onBeforeMount(() => {
  // 初始化应用主题：不播圆形揭示（动画只服务用户主动切换）
  useDataThemeChange().dataThemeChange($storage.layout?.themeMode, {
    animate: false
  });
});

/** 顶栏（含设置入口）的隐藏只跟随「内容全屏」内存态：设置面板的「隐藏侧栏」只隐藏侧栏 */
const headerHiddenByStore = computed(() => pureSetting.hiddenSideBar);
const LayHeader = defineComponent({
  name: "LayHeader",
  render() {
    return h(
      "div",
      {
        class: {
          "fixed-header": set.fixedHeader,
          "header-hidden": headerHidden.value
        },
        style: [
          set.hideTabs && layoutMode.value === "horizontal"
            ? "box-shadow: var(--shadow-navbar)"
            : ""
        ]
      },
      {
        default: () => [
          !headerHiddenByStore.value && !headerHiddenByConfig.value
            ? layoutMode.value === "horizontal"
              ? h(NavHorizontal)
              : h(LayNavbar, { sidebarHidden: sidebarHidden.value })
            : null,
          // 用户模拟横幅：模拟态全局常驻（置于导航栏与页签之间，三种布局均可见）
          h(LayImpersonation),
          h(LayTag)
        ]
      }
    );
  }
});
</script>

<template>
  <div
    ref="appWrapperRef"
    :class="[
      'app-wrapper',
      set.classes,
      {
        'no-sidebar': !sidebarVisible,
        'header-auto-hidden': headerHidden
      }
    ]"
    :style="{
      '--layout-chrome-h': chromeHeight,
      '--layout-banner-h': `${impersonationExtra}px`
    }"
  >
    <div
      v-show="
        set.device === 'mobile' &&
        set.sidebar.opened &&
        sidebarVisible &&
        !sidebarHidden
      "
      class="app-mask"
      @click="useAppStoreHook().toggleSideBar()"
    />
    <NavVertical
      v-show="!sidebarHidden && sidebarVisible"
      :inert="sidebarInert"
    />
    <div :class="['main-container', sidebarHidden ? 'main-hidden' : '']">
      <div v-if="set.fixedHeader">
        <!-- 全屏内容模式不渲染顶栏（含页签条）；用户模拟横幅保持常驻（安全提示） -->
        <LayHeader v-if="!fullContent" />
        <LayImpersonation v-else />
        <!-- 主体内容 -->
        <LayContent
          :fixed-header="set.fixedHeader"
          :header-hidden="headerHidden"
          :chrome-height="chromeHeight"
        />
      </div>
      <el-scrollbar v-else>
        <ReBackTop
          :title="t('layout.backTop')"
          target=".main-container .el-scrollbar__wrap"
        >
          <BackTopIcon />
        </ReBackTop>
        <LayHeader v-if="!fullContent" />
        <LayImpersonation v-else />
        <!-- 主体内容 -->
        <LayContent
          :fixed-header="set.fixedHeader"
          :header-hidden="headerHidden"
          :chrome-height="chromeHeight"
        />
      </el-scrollbar>
    </div>
    <!-- 系统设置 -->
    <LaySetting />
    <!-- 锁屏遮罩：覆盖整个应用外壳（含设置面板与已打开的弹窗） -->
    <LayLock />
  </div>
</template>

<style lang="scss" scoped>
.app-wrapper {
  position: relative;
  width: 100%;
  height: 100%;

  /* 外壳不参与文档滚动：布局内的滚动一律由内容区/侧栏自己的 el-scrollbar 承担。
     任何一处溢出（菜单展开、卡片高度误差）都会被计入 html/body 的 scrollHeight，
     从而给每个页面加上一条常驻纵向滚动条；这里裁剪溢出可一次性消除该类问题。
     注：overflow: clip 不裁剪 fixed 定位后代（设置面板/顶栏等 teleport 或 fixed 层不受影响） */
  overflow: clip;

  &::after {
    clear: both;
    display: table;
    content: "";
  }

  &.mobile.openSidebar {
    position: fixed;
    top: 0;
  }
}

.app-mask {
  position: absolute;
  top: 0;
  z-index: var(--z-index-app-mask);
  width: 100%;
  height: 100%;
  background: hsl(var(--overlay-soft));
}
</style>
