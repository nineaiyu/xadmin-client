<template>
  <el-config-provider :locale="currentLocale" :size="globalUiSize">
    <router-view />
    <ReDialog />
    <ReDrawer />
  </el-config-provider>
</template>

<script lang="ts">
import { ElConfigProvider } from "element-plus/es/components/config-provider/index.mjs";
import { useRouter, useRoute } from "vue-router";
import { useGlobal, useWatermark } from "@pureadmin/utils";
import { defineComponent, onMounted, onBeforeUnmount } from "vue";
import { useUserStoreHook } from "@/store/modules/user";
import { useWatermarkStoreHook } from "@/store/modules/watermark";
import { ReDialog } from "@/components/ReDialog";
import { ReDrawer } from "@/components/ReDrawer";
import { useConfirm } from "@/hooks/useConfirm";
import { useAppPreferences } from "@/app/appPreferences";
import { useSiteWatermark } from "@/app/useSiteWatermark";
import { useForcePasswordPrompt } from "@/app/useForcePasswordPrompt";
import { startAppVersionCheck } from "@/app/useVersionCheck";

// wangeditor 附件插件注册已迁移至懒加载路径（src/utils/wangEditorBoot.ts），
// 由编辑器异步组件在挂载前调用，避免约 1MB 的编辑器栈进入首屏闭包。

export default defineComponent({
  name: "App",
  components: {
    // 组件名由 ElConfigProvider.name 动态给出（运行时必然为字符串）
    [ElConfigProvider.name as string]: ElConfigProvider,
    ReDialog,
    ReDrawer
  },
  setup() {
    const route = useRoute();
    const router = useRouter();
    const confirm = useConfirm();
    const { setWatermark, clear } = useWatermark();
    const { $storage } = useGlobal<GlobalPropertiesApi>();
    const userStore = useUserStoreHook();

    // 站点水印（服务端「水印设置」下发，样式含字号/透明度/旋转角/颜色）
    const watermarkStore = useWatermarkStoreHook();
    const watermark = useSiteWatermark({
      route,
      user: userStore,
      store: watermarkStore,
      setWatermark,
      clear
    });

    // 界面密度偏好（default / small）：全部未显式指定 size 的 EP 组件继承
    // （表格侧 RePlusPage 显式传 size，由 useTablePrefs 的缺省值跟随本偏好）
    const { currentLocale, globalUiSize } = useAppPreferences($storage);
    // 路由切换关弹层已迁至 router/index.ts 的 beforeEach（与其它导航守卫集中管理）

    // 巡检处置联动：管理员要求改密时引导到个人配置页（每会话提示一次，改密即清除标记）
    useForcePasswordPrompt({ route, router, user: userStore, confirm });

    // 时间戳按分钟刷新（文案末尾带时间，便于定位泄露时点）
    onMounted(watermark.startMinuteTimer);

    /**
     * 版本实时更新检测（仅线上环境 + 「自动检查更新」开关开启）：轮询部署端
     * version.json，发现新版本时弹刷新提示。
     *
     * 懒加载：version-rocket 及其主题约占 130KB（rendered），不进入首屏闭包；
     * 开关在设置面板（「关于」页签）切换时经全局事件实时启停轮询。
     */
    const stopVersionCheck = startAppVersionCheck();

    onBeforeUnmount(() => {
      watermark.stopMinuteTimer();
      stopVersionCheck();
    });

    // 渲染样式随站点配置（字号/透明度/旋转角）；样式变化同样触发重挂载
    watermark.syncWatermark();

    return {
      currentLocale,
      globalUiSize
    };
  }
});
</script>
