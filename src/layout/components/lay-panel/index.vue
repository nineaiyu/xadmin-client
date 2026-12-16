<script lang="ts" setup>
import { Z_INDEX } from "@/utils/zIndex";
import { ref } from "vue";
import { useDataThemeChange } from "@/layout/hooks/useDataThemeChange";
import { usePanelActions } from "./usePanelActions";
import { usePanelVisibility } from "./usePanelVisibility";
import { usePanelPreferenceState } from "./usePanelPreferenceState";
import { useSiteWideEdit } from "../lay-setting/hooks/useSiteWideEdit";
import CloseIcon from "~icons/ep/close";
import ArrowDownIcon from "~icons/ri/arrow-down-s-line";
import PinOffIcon from "~icons/ri/pushpin-2-fill";
import PinIcon from "~icons/ri/pushpin-2-line";
import { useI18n } from "vue-i18n";

const { t } = useI18n();
const {
  pkg: { version }
} = __APP_INFO__;

// 显隐与关闭链路见 usePanelVisibility，偏好派生状态见 usePanelPreferenceState
const { target, show, closeByMask } = usePanelVisibility();
const { stickyNav, copyPreferencesEnabled, preferenceDirty } =
  usePanelPreferenceState();

/**
 * 内容重挂载键（透传给面板内容）：批量回退（撤销本次调整 / 恢复站点默认）后
 * 让持有本地快照的设置组件（页签条 / 页脚 / 通用）重新按存储渲染，
 * 避免「存储已回退、面板控件仍显示旧值」。
 */
const contentKey = ref(0);

const { onReset } = useDataThemeChange();
const { siteWideEditable } = useSiteWideEdit();

const { revertChanges, resetConfig, onMoreCommand } = usePanelActions({
  contentKey,
  onClearCache: onReset
});
</script>

<template>
  <div :class="{ show }" class="lay-panel">
    <div class="right-panel-background" @click="closeByMask" />
    <div
      ref="target"
      class="right-panel flex flex-col bg-bg-card"
      :role="show ? 'dialog' : undefined"
      :aria-modal="show ? 'true' : undefined"
      :aria-hidden="show ? undefined : 'true'"
      :inert="!show"
      :aria-label="t('layout.settings')"
      tabindex="-1"
    >
      <!-- 头部：标题 + 版本 + 关闭 -->
      <header class="lay-panel__header">
        <div class="lay-panel__heading">
          <h4 class="lay-panel__title">{{ t("layout.settings") }}</h4>
          <span class="lay-panel__version">v{{ version }}</span>
        </div>
        <div class="lay-panel__actions">
          <button
            type="button"
            class="lay-panel__icon-btn"
            :class="{ 'is-active': stickyNav }"
            :title="
              stickyNav
                ? t('layout.preferencesStickyNavDisable')
                : t('layout.preferencesStickyNavEnable')
            "
            :aria-label="
              stickyNav
                ? t('layout.preferencesStickyNavDisable')
                : t('layout.preferencesStickyNavEnable')
            "
            :aria-pressed="stickyNav"
            @click="stickyNav = !stickyNav"
          >
            <IconifyIconOffline
              :icon="stickyNav ? PinOffIcon : PinIcon"
              height="15px"
              width="15px"
            />
          </button>
          <button
            type="button"
            class="lay-panel__icon-btn"
            :aria-label="t('buttons.close')"
            @click="show = !show"
          >
            <IconifyIconOffline :icon="CloseIcon" height="16px" width="16px" />
          </button>
        </div>
      </header>

      <!-- 内容区：面板按需挂载，`show` 透传给内容决定是否渲染；
           `content-key` 供内容重挂载本地快照型设置组件（批量回退后同步显示） -->
      <el-scrollbar class="lay-panel__body">
        <slot :show="show" :content-key="contentKey" />
      </el-scrollbar>

      <!-- 底部操作：常用回退动作常显（左对齐紧凑），低频与危险动作收进「更多」——
           面板宽度 440px，五个按钮在中文/英文下都会换行成参差两排，收进菜单可保持单行 -->
      <footer class="lay-panel__footer">
        <el-button
          v-tippy="{
            content: t('layout.revertChangesTip'),
            placement: 'top-start',
            zIndex: Z_INDEX.tippy
          }"
          bg
          text
          type="primary"
          :disabled="!preferenceDirty"
          @click="revertChanges"
        >
          <span
            v-if="preferenceDirty"
            class="lay-panel__dirty-dot"
            aria-hidden="true"
          />
          {{ t("layout.revertChanges") }}
        </el-button>
        <el-button
          v-tippy="{
            content: t('layout.resetConfigTip'),
            placement: 'top-start',
            zIndex: Z_INDEX.tippy
          }"
          bg
          text
          type="primary"
          @click="resetConfig"
        >
          {{ t("layout.resetConfig") }}
        </el-button>
        <el-dropdown
          trigger="click"
          placement="top-end"
          @command="onMoreCommand"
        >
          <el-button
            v-tippy="{
              content: t('layout.panelMoreTip'),
              placement: 'top-start',
              zIndex: Z_INDEX.tippy
            }"
            bg
            text
            class="lay-panel__footer-more"
            :aria-label="t('layout.panelMoreTip')"
          >
            {{ t("layout.more") }}
            <IconifyIconOffline
              :icon="ArrowDownIcon"
              height="12px"
              width="12px"
            />
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-if="siteWideEditable" command="resetSiteWide">
                {{ t("layout.resetSiteWide") }}
              </el-dropdown-item>
              <el-dropdown-item
                v-if="copyPreferencesEnabled"
                command="copyPreferences"
              >
                {{ t("layout.copyPreferences") }}
              </el-dropdown-item>
              <el-dropdown-item
                v-if="copyPreferencesEnabled"
                command="exportAppearancePack"
              >
                {{ t("layout.exportAppearancePack") }}
              </el-dropdown-item>
              <el-dropdown-item
                v-if="siteWideEditable"
                command="importAppearancePack"
              >
                {{ t("layout.importAppearancePack") }}
              </el-dropdown-item>
              <el-dropdown-item
                command="clearCache"
                divided
                class="lay-panel__more-danger"
              >
                {{ t("layout.cleanOut") }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </footer>
    </div>
  </div>
</template>

<style lang="scss" scoped>
/* 面板骨架样式见同目录 panel.scss（与 lay-tag/index.scss 同一拆分口径） */
@import url("./panel.scss");
</style>

<!--
  「更多」菜单项：清空缓存是终态操作（断会话并回登录页），用危险色与其它项区分。
  下拉菜单 teleport 到 body，scoped 样式命不中，只能写在非 scoped 块里；
  双类选择器（0-2-0）压过 EP 默认项样式（0-1-0）。
-->
<style lang="scss">
.lay-panel__more-danger.el-dropdown-menu__item {
  color: var(--el-color-danger);

  &:hover,
  &:focus {
    color: var(--el-color-danger);
    background: var(--el-color-danger-light-9);
  }
}
</style>
