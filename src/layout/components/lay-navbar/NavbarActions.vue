<script setup lang="ts">
import { computed, shallowRef, watch } from "vue";
import { useGlobal } from "@pureadmin/utils";
import { useNav } from "@/layout/hooks/useNav";
import LayImpersonationDropdownItem from "../lay-impersonation/ImpersonationDropdownItem.vue";
import {
  applyMobileNavbarLayout,
  NAVBAR_FIXED_ORDER,
  resolveNavbarLayout
} from "./widgets/catalog";
import { isFullContent } from "@/layout/hooks/layoutModes";
import { resolvePreferencesEntry } from "@/layout/hooks/preferencesEntry";
import { ExtensionSlot } from "@/components/ExtensionSlot";
import AccountSettingsIcon from "~icons/ri/user-settings-line";
import LogoutCircleRLine from "~icons/ri/logout-circle-r-line";
import Setting from "~icons/ri/settings-3-line";
import MoreIcon from "~icons/ri/more-line";

/**
 * 顶栏右侧动作区（三种顶栏形态共用：纵向 / 混合系 / 水平）。
 *
 * 编排完全由 `resolveNavbarLayout` 决定（顺序 `navbarOrder` + 落位 `widgetPositions`）：
 * 顶栏组直挂、动作类可收进「更多」下拉、任意组件可移入头像下拉；设置入口位置由
 * `preferencesPosition` 控制（顶栏齿轮 / 头像下拉 / 悬浮球见 lay-setting）。
 */
const {
  t,
  layout,
  device,
  logout,
  onPanel,
  username,
  userAvatar,
  avatarsStyle,
  toAccountSettings
} = useNav();

const { $storage } = useGlobal<GlobalPropertiesApi>();

const configure = computed(
  () => $storage?.configure as Record<string, unknown> | undefined
);

/** 移动端顶栏收敛（390/360 级视口）：search/notice 保留、动作类收「更多」、弹层类隐藏 */
const isMobile = computed(() => device.value === "mobile");

/**
 * 用「深度监听整包 configure → 写入本地快照」而非 computed：编排同时依赖对象型偏好
 * （widgetPositions）与各组件开关，逐字段依赖在响应式存储的实现下会漏更新。
 */
const resolveLayout = (value: Record<string, unknown> | undefined) => {
  const resolved = resolveNavbarLayout(value);
  return isMobile.value ? applyMobileNavbarLayout(resolved) : resolved;
};
const widgetLayout = shallowRef(resolveLayout(configure.value));
watch(
  () => $storage?.configure,
  value => {
    widgetLayout.value = resolveLayout(
      value as Record<string, unknown> | undefined
    );
  },
  { deep: true }
);
// device 判定翻转（宽窄窗互切）时收敛策略随之重算——编排快照不监听 device 本身
watch(isMobile, () => {
  widgetLayout.value = resolveLayout(configure.value);
});

/**
 * 设置入口形态：位置五态 + 总开关的判定收敛在 `resolvePreferencesEntry`
 * （与右下角悬浮球同一份判定）。头像菜单项是兜底通道——「不显示」档与总开关
 * 关闭时仍保留，保证任何时候都能重新打开面板。
 */
const preferencesEntry = computed(() =>
  resolvePreferencesEntry({
    enablePreferences: $storage?.configure?.enablePreferences,
    preferencesPosition: $storage?.configure?.preferencesPosition,
    horizontal: layout.value === "horizontal",
    fullContent: isFullContent(layout.value),
    headerHidden: $storage?.configure?.headerHidden === true
  })
);
const preferencesInHeader = computed(() => preferencesEntry.value.header);
const preferencesInDropdown = computed(() => preferencesEntry.value.dropdown);
</script>

<template>
  <div class="navbar-actions">
    <!-- 宿主扩展槽位：扩展经 shellSlots 贡献 { slot: "navbar-actions", component }
         注入；默认无贡献时不产生任何元素/文本节点，不影响现有顶栏布局与视觉 -->
    <ExtensionSlot name="navbar-actions" />
    <component
      :is="entry.item.component"
      v-for="entry in widgetLayout.header"
      :key="entry.item.key"
      :style="{ order: entry.order }"
    />
    <!-- 更多：收进下拉的动作类组件（弹层类组件固定顶栏，见 catalog.more） -->
    <!-- id 落在 el-dropdown 上：EP 会把 id 透传到触发器，直接写在 span 上会被其内部 id 覆盖 -->
    <el-dropdown
      v-if="widgetLayout.more.length"
      id="header-more"
      trigger="click"
      :style="{ order: NAVBAR_FIXED_ORDER.more }"
    >
      <span
        class="navbar-action navbar-bg-hover hover:[&>svg]:animate-scale-bounce"
        role="button"
        tabindex="0"
        :title="t('layout.moreWidgets')"
        :aria-label="t('layout.moreWidgets')"
      >
        <IconifyIconOffline :icon="MoreIcon" />
      </span>
      <template #dropdown>
        <el-dropdown-menu class="more-widgets">
          <!-- 落位到「更多」的组件复用顶栏组件本体：样式在 sidebar/_common.scss
               收敛为菜单项内联形态（图标 + 名称），此处补名称标签 -->
          <el-dropdown-item
            v-for="entry in widgetLayout.more"
            :key="entry.item.key"
          >
            <component :is="entry.item.component" />
            <span class="widget-menu__label">{{ t(entry.item.labelKey) }}</span>
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
    <!-- 设置入口（顶栏齿轮形态） -->
    <span
      v-if="preferencesInHeader"
      class="navbar-action set-icon navbar-bg-hover hover:[&>svg]:animate-scale-bounce"
      :style="{ order: NAVBAR_FIXED_ORDER.preferences }"
      :title="t('buttons.systemSet')"
      role="button"
      tabindex="0"
      :aria-label="t('buttons.systemSet')"
      @click="onPanel"
      @keydown.enter.prevent="onPanel"
      @keydown.space.prevent="onPanel"
    >
      <IconifyIconOffline :icon="Setting" />
    </span>
    <!-- 用户下拉（可内嵌落位为 user-dropdown 的组件） -->
    <el-dropdown
      trigger="click"
      :style="{ order: NAVBAR_FIXED_ORDER.userDropdown }"
    >
      <span
        class="el-dropdown-link navbar-bg-hover select-none"
        role="button"
        :aria-label="t('buttons.userMenu')"
      >
        <img :src="userAvatar" :alt="username" :style="avatarsStyle" />
        <!-- 移动端不渲染用户名文字：390/360 下它是最宽的挤压源，头像+可访问名已足够 -->
        <p v-if="username && !isMobile" class="dark:text-(--el-color-white)">
          {{ username }}
        </p>
      </span>
      <template #dropdown>
        <el-dropdown-menu class="logout">
          <el-dropdown-item @click="toAccountSettings">
            <IconifyIconOffline :icon="AccountSettingsIcon" class="m-1" />
            {{ t("menus.accountSettings") }}
          </el-dropdown-item>
          <!-- 模拟态专属：退出模拟（恢复原身份），与退出登录语义不同 -->
          <LayImpersonationDropdownItem />
          <el-dropdown-item
            v-for="entry in widgetLayout.userDropdown"
            :key="entry.item.key"
          >
            <component :is="entry.item.component" />
            <span class="widget-menu__label">{{ t(entry.item.labelKey) }}</span>
          </el-dropdown-item>
          <el-dropdown-item v-if="preferencesInDropdown" @click="onPanel">
            <IconifyIconOffline :icon="Setting" class="m-1" />
            {{ t("buttons.systemSet") }}
          </el-dropdown-item>
          <el-dropdown-item @click="logout">
            <IconifyIconOffline :icon="LogoutCircleRLine" class="m-1" />
            {{ t("buttons.loginOut") }}
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>
</template>

<style lang="scss" scoped>
.navbar-actions {
  display: flex;
  gap: var(--navbar-action-gap);
  align-items: center;
  justify-content: flex-end;
  height: 100%;

  /* 右侧留白：动作区不贴浏览器边缘（与内容区的 16px 节奏呼应） */
  padding-right: var(--navbar-action-pad-right);
  color: hsl(var(--fg));
}

.el-dropdown-link {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  justify-content: center;
  height: var(--navbar-action-size);
  padding: 0 var(--space-2-5);
  color: hsl(var(--fg));
  cursor: pointer;
  border-radius: var(--navbar-action-radius);
  transition: background var(--duration-fast) var(--ease-standard);

  &:hover {
    background: hsl(var(--fill-muted));
  }

  p {
    font-size: var(--font-size-base);
  }

  img {
    width: 24px;
    height: 24px;
    border-radius: 50%;
  }
}

/* 菜单宽度按最长项自适应（固定宽度会把「打开项目配置」挤成图标一行、文字一行） */
.logout {
  min-width: 120px;

  :deep(.el-dropdown-menu__item) {
    display: flex;
    align-items: center;
    white-space: nowrap;
  }
}
</style>
