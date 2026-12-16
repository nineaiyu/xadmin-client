<script lang="ts" setup>
import { useRouter } from "vue-router";
import type { Component } from "vue";
import { goBackOrHome } from "@/router/utils";
import { ReText } from "@/components/ReText";
import { useUserStoreHook } from "@/store/modules/user";
import { useI18n } from "vue-i18n";
import avatar from "@/assets/avatar.png";
import leftLine from "~icons/ri/arrow-left-s-line";

/**
 * 账户设置侧栏内容（返回入口 + 用户名片 + 页签导航）。
 * 桌面端作为分栏容器 paneL 的内容、移动端作为 el-aside 的内容复用。
 *
 * 返回入口 / 名片 / 页签的行高与左侧内边距同源（48px + 菜单级 padding），
 * 三段内容左右对齐成同一列。
 */
defineProps<{
  /** 当前激活页签 key */
  currentPane: string;
  /** 页签清单（key/label/icon/auth 由父级按权限计算） */
  panes: Array<{ key: string; label: string; icon: Component; auth: boolean }>;
}>();

const emit = defineEmits<{
  switchPane: [key: string];
}>();

const router = useRouter();
const userinfoStore = useUserStoreHook();
const { t } = useI18n();
</script>

<template>
  <div class="pure-account-settings-sidebar">
    <!--
      返回入口 / 用户名片 / 动作按钮**不能**放进 el-menu 里：EP 的菜单根是 `ul[role=menubar]`，
      这些 div / button / img 会成为 menubar 的直接子项，命中 aria-required-children（critical）。
      这里把它们放到菜单外的同级容器，视觉顺序与宽度不变（块级、同宽、纵向流），
      菜单只保留真正的页签项。
    -->
    <div class="account-sidebar__back" @click="goBackOrHome(router)">
      <IconifyIconOffline :icon="leftLine" />
      <span class="ml-2">{{ t("account.back") }}</span>
    </div>
    <div class="account-sidebar__profile">
      <!-- 装饰性头像：昵称紧随其后已可供读屏朗读，无需重复播报 -->
      <el-avatar :size="48" :src="userinfoStore.avatar ?? avatar" alt="" />
      <div class="account-sidebar__identity">
        <ReText class="font-bold self-baseline!">
          {{ userinfoStore.nickname }}
        </ReText>
        <ReText class="self-baseline!" type="info">
          {{ userinfoStore.username }}
        </ReText>
      </div>
    </div>
    <div class="account-sidebar__actions">
      <el-button link type="primary" @click="router.push('/welcome')">
        {{ t("menus.home") }}
      </el-button>
      <el-button link type="danger" @click="userinfoStore.logOut()">
        {{ t("account.logout") }}
      </el-button>
    </div>
    <el-menu :default-active="currentPane" class="pure-account-settings-menu">
      <el-menu-item
        v-for="item in panes.filter(item => item.auth)"
        :key="item.key"
        :index="item.key"
        @click="emit('switchPane', item.key)"
      >
        <div class="flex items-center z-10">
          <el-icon>
            <IconifyIconOffline :icon="item.icon" />
          </el-icon>
          <span>{{ item.label }}</span>
        </div>
      </el-menu-item>
    </el-menu>
  </div>
</template>

<style lang="scss" scoped>
.account-sidebar__back {
  display: flex;
  gap: var(--space-1);
  align-items: center;
  height: 48px;
  padding: 0 var(--el-menu-base-level-padding);
  font-size: var(--font-size-base);
  color: var(--pure-theme-menu-text);
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-standard);
}

.account-sidebar__back:hover {
  color: var(--pure-theme-menu-title-hover);
}

.account-sidebar__actions {
  display: flex;
  gap: var(--space-2);
  padding: 0 var(--el-menu-base-level-padding) var(--space-2);
}

.account-sidebar__profile {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-3) var(--el-menu-base-level-padding) var(--space-4);
}

.account-sidebar__identity {
  display: flex;
  flex-direction: column;
  min-width: 0;
  max-width: 100px;
}
</style>
