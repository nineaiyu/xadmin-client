<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";
import { computed, ref, unref, watch, onMounted, nextTick } from "vue";
import SafeFrame from "@/components/SafeFrame";
import { resolveFrameSandbox } from "./frameSandbox";

defineOptions({
  name: "LayFrame"
});

const props = defineProps<{
  frameInfo?: {
    frameSrc?: string;
    fullPath?: string;
  };
}>();

const { t } = useI18n();
const loading = ref(true);
const currentRoute = useRoute();
const frameSrc = ref<string>("");
const frameRef = ref<InstanceType<typeof SafeFrame> | null>(null);
const fallbackTimer = ref<number | null>(null);
// 同源 frameSrc 是第一方内容：不施加 sandbox（内部请求需要同源 Cookie 与 API 能力）
const sandbox = computed(() =>
  resolveFrameSandbox(frameSrc.value, window.location.origin)
);

if (unref(currentRoute.meta)?.frameSrc) {
  frameSrc.value = unref(currentRoute.meta)?.frameSrc as string;
}

function clearFallbackTimer() {
  if (fallbackTimer.value !== null) {
    clearTimeout(fallbackTimer.value);
    fallbackTimer.value = null;
  }
}

function hideLoading() {
  loading.value = false;
  clearFallbackTimer();
}

/** 兼容旧版 IE 的 iframe 事件挂载边界（现代浏览器走 onload 赋值分支） */
type FrameHostElement = HTMLElement & {
  attachEvent?: (_type: string, _listener: () => void) => boolean;
};

function init() {
  nextTick(() => {
    const iframe = unref(frameRef)?.frame;
    if (!iframe) return;
    const _frame = iframe as FrameHostElement;
    if (_frame.attachEvent) {
      _frame.attachEvent("onload", hideLoading);
    } else {
      iframe.onload = hideLoading;
    }
  });
}

let isRedirect = false;

watch(
  () => currentRoute.fullPath,
  path => {
    if (
      currentRoute.name === "Redirect" &&
      props.frameInfo?.fullPath &&
      path.includes(props.frameInfo.fullPath)
    ) {
      isRedirect = true;
      loading.value = true;
      return;
    }
    if (props.frameInfo?.fullPath === path && isRedirect) {
      loading.value = true;
      clearFallbackTimer();
      // 基于 URL 对象改 query：frameSrc 含 #fragment 时字符串拼接会把 t 落进片段
      // （iframe 地址不变 → 缓存击穿失效）
      const url = new URL(
        props.frameInfo.frameSrc ?? "",
        window.location.origin
      );
      url.searchParams.set("t", String(Date.now()));
      frameSrc.value = url.toString();
      fallbackTimer.value = window.setTimeout(() => {
        if (loading.value) {
          hideLoading();
        }
      }, 1500);
      isRedirect = false;
    }
  },
  { immediate: true }
);

onMounted(() => {
  init();
});
</script>

<template>
  <div
    v-loading="loading"
    :element-loading-text="t('status.hsLoad')"
    class="frame content-flush"
  >
    <SafeFrame
      ref="frameRef"
      :src="frameSrc"
      title="route-frame"
      :sandbox="sandbox"
      referrerpolicy="same-origin"
      loading="eager"
      class="frame-iframe"
    />
  </div>
</template>

<style lang="scss" scoped>
.frame {
  position: absolute;
  inset: 0;

  .frame-iframe {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border: 0;
  }
}
</style>
