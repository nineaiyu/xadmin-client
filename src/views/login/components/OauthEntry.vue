<script lang="ts" setup>
import { isSuccess } from "@/api/types";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import {
  oauthApi,
  OAUTH_BIND_FLAG,
  type OAuthProvider
} from "@/api/identity/oauth";
import { useLoginPageStoreHook } from "@/store/modules/loginPage";
import { message } from "@/utils/message";

/**
 * 第三方登录入口：**无 provider 配置时不渲染**（后端 OAUTH_PROVIDERS 默认空 = 整体休眠）。
 *
 * provider 列表来自登录页能力清单（外壳统一拉取,清单失败有整页重试,
 * 不再各自静默吞错）;点击后取一次性 state 的授权地址再整体跳转。
 */

defineOptions({ name: "OAuthEntry" });

const { t } = useI18n();
const providers = computed<OAuthProvider[]>(
  () =>
    (useLoginPageStoreHook().capabilities?.oauth as
      OAuthProvider[] | undefined) ?? []
);

const goAuthorize = (key: string) => {
  oauthApi
    .authorize(key)
    .then(res => {
      if (isSuccess(res) && res.data?.url) {
        // 登录发起即宣告本次回跳非绑定：清掉可能残留的绑定意图标记，
        // 避免回调失败页被旧标记误导出「返回账户设置」出口
        sessionStorage.removeItem(OAUTH_BIND_FLAG);
        window.location.href = String(res.data.url);
      } else {
        message(String(res.detail || t("results.failed")), {
          type: "warning"
        });
      }
    })
    .catch(() => undefined);
};
</script>

<template>
  <div v-if="providers.length > 0" class="oauth-entry mb-4">
    <!-- mb-4 由组件自带：两个消费方（账号登录 Basic / 验证码登录 Login 子页）
         后续块是不同结构（入口行 / 返回按钮），统一在此收口下边距（16px 刻度） -->
    <el-divider>{{ t("login.thirdPartyLogin") }}</el-divider>
    <!-- 与下方「验证码登录 / 注册」行同构：整行等分（单个 provider 占满整行、
         多个均分），避免单个 provider 渲染成居中孤块的小按钮；相邻按钮间距
         沿用 EP 默认 sibling margin，与底部入口行一致 -->
    <div class="flex w-full">
      <el-button
        v-for="item in providers"
        :key="item.key"
        class="flex-1"
        plain
        @click="goAuthorize(item.key)"
      >
        {{ item.name }}
      </el-button>
    </div>
  </div>
</template>
