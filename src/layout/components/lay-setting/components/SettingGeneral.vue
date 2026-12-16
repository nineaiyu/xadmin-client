<script lang="ts" setup>
// 系统设置面板「通用」：界面语言、顶栏自动隐藏、内容区（紧凑模式）、
// 页面（动态标题）、偏好入口与「检查更新」；快捷键见 SettingShortcut.vue，
// 切换动画见 SettingAnimation.vue。
// 数据与变更处理见 utils/useGeneralSettings.ts（外观 / 偏好入口 / 检查更新三域拆分）
import PrefBlock from "./PrefBlock.vue";
import PrefRow from "./PrefRow.vue";
import PrefChoice from "./PrefChoice.vue";
import { useGeneralSettings } from "../utils/useGeneralSettings";

import SettingLine from "~icons/ri/settings-3-line";
import InfoLine from "~icons/ri/information-line";
import RefreshLine from "~icons/ri/refresh-line";

const {
  pkg: { version }
} = __APP_INFO__;

const {
  t,
  siteWideEditable,
  settings,
  titleChange,
  headerFixed,
  language,
  languageOptions,
  timezone,
  timezoneOptions,
  uiSize,
  uiSizeOptions,
  headerAutoHideChange,
  compactModeChange,
  dynamicTitleChange,
  authPageLayout,
  authPageLayoutOptions,
  siteWideTip,
  prefsEnabled,
  onPrefsEnabledChange,
  preferencesPosition,
  preferencesPositionOptions,
  copyPreferencesEnabled,
  onCopyPreferencesChange,
  autoCheckUpdates,
  onAutoCheckUpdatesChange,
  checking,
  checkUpdate
} = useGeneralSettings(version);
</script>

<template>
  <PrefBlock :title="t('layout.general')" :icon="SettingLine" list flush>
    <PrefRow
      :label="t('layout.siteTitle')"
      :tip="siteWideTip('layout.siteTitleTip')"
      :disabled="!siteWideEditable"
    >
      <template #control>
        <el-input
          v-model="settings.title"
          size="small"
          class="w-36"
          maxlength="24"
          :disabled="!siteWideEditable"
          :placeholder="t('layout.siteTitlePlaceholder')"
          @change="titleChange"
        />
      </template>
    </PrefRow>
    <PrefRow :label="t('layout.language')" :tip="t('layout.languageTip')">
      <template #control>
        <el-select
          v-model="language"
          size="small"
          class="w-(--setting-field-width-sm)"
        >
          <el-option
            v-for="item in languageOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </template>
    </PrefRow>
    <PrefRow :label="t('layout.timezone')" :tip="t('layout.timezoneTip')">
      <template #control>
        <el-select
          v-model="timezone"
          size="small"
          class="w-(--setting-field-width-md)"
          filterable
          :placeholder="t('layout.timezoneFollowBrowser')"
        >
          <el-option :label="t('layout.timezoneFollowBrowser')" value="" />
          <el-option
            v-for="item in timezoneOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </template>
    </PrefRow>
    <PrefRow
      :label="t('layout.headerAutoHide')"
      :tip="t('layout.headerAutoHideTip')"
      :disabled="!headerFixed"
    >
      <template #control>
        <el-switch
          v-model="settings.headerAutoHide"
          :active-text="t('labels.active')"
          :inactive-text="t('labels.inactive')"
          :disabled="!headerFixed"
          inline-prompt
          @change="headerAutoHideChange"
        />
      </template>
    </PrefRow>
    <PrefRow :label="t('layout.compactMode')" :tip="t('layout.compactModeTip')">
      <template #control>
        <el-switch
          v-model="settings.compactMode"
          :active-text="t('labels.active')"
          :inactive-text="t('labels.inactive')"
          inline-prompt
          @change="compactModeChange"
        />
      </template>
    </PrefRow>
    <PrefRow :label="t('layout.uiSize')" :tip="t('layout.uiSizeTip')">
      <template #control>
        <PrefChoice
          :options="uiSizeOptions"
          :model-value="uiSize"
          @change="value => (uiSize = value)"
        />
      </template>
    </PrefRow>
    <PrefRow
      :label="t('layout.dynamicTitle')"
      :tip="t('layout.dynamicTitleTip')"
    >
      <template #control>
        <el-switch
          v-model="settings.dynamicTitle"
          :active-text="t('labels.active')"
          :inactive-text="t('labels.inactive')"
          inline-prompt
          @change="dynamicTitleChange"
        />
      </template>
    </PrefRow>
  </PrefBlock>

  <PrefBlock :title="t('layout.authPage')" :icon="SettingLine" list flush>
    <PrefRow
      :label="t('layout.authPageLayout')"
      :tip="siteWideTip('layout.authPageLayoutTip')"
      :disabled="!siteWideEditable"
      stack
    >
      <template #control>
        <PrefChoice
          :options="authPageLayoutOptions"
          :model-value="authPageLayout"
          :disabled="!siteWideEditable"
          @change="value => (authPageLayout = value)"
        />
      </template>
    </PrefRow>
  </PrefBlock>

  <PrefBlock :title="t('layout.about')" :icon="InfoLine" list flush>
    <PrefRow :label="t('layout.currentVersion')">
      <template #control>
        <span class="pref-about__version">{{ version }}</span>
      </template>
    </PrefRow>
    <PrefRow
      :label="t('layout.enableCopyPreferences')"
      :tip="t('layout.enableCopyPreferencesTip')"
    >
      <template #control>
        <el-switch
          :model-value="copyPreferencesEnabled"
          :active-text="t('labels.active')"
          :inactive-text="t('labels.inactive')"
          inline-prompt
          @change="onCopyPreferencesChange"
        />
      </template>
    </PrefRow>
    <PrefRow
      :label="t('layout.autoCheckUpdates')"
      :tip="t('layout.autoCheckUpdatesTip')"
    >
      <template #control>
        <el-switch
          :model-value="autoCheckUpdates"
          :active-text="t('labels.active')"
          :inactive-text="t('labels.inactive')"
          inline-prompt
          @change="onAutoCheckUpdatesChange"
        />
      </template>
    </PrefRow>
    <PrefRow :label="t('layout.checkUpdate')" :tip="t('layout.checkUpdateTip')">
      <template #control>
        <el-button
          :loading="checking"
          size="small"
          type="primary"
          plain
          @click="checkUpdate"
        >
          <IconifyIconOffline :icon="RefreshLine" class="mr-1" />
          {{ t("layout.checkUpdate") }}
        </el-button>
      </template>
    </PrefRow>
  </PrefBlock>

  <PrefBlock
    :title="t('layout.preferencesEntry')"
    :icon="SettingLine"
    list
    flush
  >
    <PrefRow
      :label="t('layout.enablePreferences')"
      :tip="t('layout.enablePreferencesTip')"
    >
      <template #control>
        <el-switch
          :model-value="prefsEnabled"
          :active-text="t('labels.active')"
          :inactive-text="t('labels.inactive')"
          inline-prompt
          @change="onPrefsEnabledChange"
        />
      </template>
    </PrefRow>
    <PrefRow
      :label="t('layout.preferencesPosition')"
      :tip="t('layout.preferencesPositionTip')"
      stack
    >
      <template #control>
        <PrefChoice
          :options="preferencesPositionOptions"
          :model-value="preferencesPosition"
          @change="value => (preferencesPosition = value)"
        />
      </template>
    </PrefRow>
  </PrefBlock>
</template>

<style lang="scss" scoped>
.pref-about__version {
  font-family: var(--font-family-mono);
  font-size: var(--font-size-xs);
  color: var(--el-text-color-secondary);
}
</style>
