<script lang="ts" setup>
// 系统设置 → 基本设置：三个面板（基本设置 / 水印设置 / 资源告警）。
// 水印字段从基本面板拆分到独立面板（fields 白名单隔离渲染与提交，同一后端接口）；
// 水印面板带实时预览（WatermarkSetting），保存后即时生效（onSaved → refreshSiteWatermark）。
import { settingsBasicApi, settingsMonitorApi } from "@/api/system/settings";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { FieldValues } from "plus-pro-components";
import { useWatermarkStoreHook } from "@/store/modules/watermark";
import type { PageColumn } from "@/components/RePlusPage";
import { type FormFieldSpan } from "@/utils/formSpan";
import Setting from "@/views/settings/components/settings-shell/index.vue";
import {
  settingItemProps,
  settingsPane
} from "@/views/settings/components/settings-shell/types";
import { settingAuth } from "@/views/settings/utils/settingAuth";
import WatermarkSetting from "./components/WatermarkSetting.vue";

defineOptions({
  name: "SettingBasic"
});

const { t } = useI18n();

// 基本 / 水印两页签共用 BasicSettingSerializer，权限位已拆分：水印页签独立判权
// （retrieve/partialUpdate:SettingWatermark，与 SettingBasic 同端点、仅授权粒度
// 拆分，见 menu-maintenance.md §6）；水印单独授权/回收不影响基本页签
const basicAuth = settingAuth("SettingBasic");
const watermarkAuth = settingAuth("SettingWatermark");

// 基本 / 水印两页签共用 BasicSettingSerializer，用 fields 白名单隔离各自的渲染与提交字段
const basicFields = [
  "SITE_URL",
  "PERMISSION_FIELD_ENABLED",
  "PERMISSION_DATA_ENABLED",
  "EXPORT_MAX_LIMIT"
];

const watermarkFields = [
  "FRONT_END_WEB_WATERMARK_ENABLED",
  "FRONT_END_WEB_WATERMARK_TEXT",
  "FRONT_END_WEB_WATERMARK_PATHS",
  "FRONT_END_WEB_WATERMARK_FONT_SIZE",
  "FRONT_END_WEB_WATERMARK_OPACITY",
  "FRONT_END_WEB_WATERMARK_ROTATE",
  "FRONT_END_WEB_WATERMARK_COLOR"
];

/** 水印配置随保存即时生效：命中水印字段时刷新当前会话的水印状态（无需重新登录/刷新页面）。
 * 命中判定复用上方白名单（同一份字段清单，避免前缀匹配与清单漂移）。 */
const onSaved = async (values: FieldValues) => {
  if (Object.keys(values ?? {}).some(key => watermarkFields.includes(key))) {
    await useWatermarkStoreHook().refreshSiteWatermark();
  }
};

/** 水印面板：独立权限位 + 实时预览，保存即时生效（自定义面板经具名插槽提供） */
const watermarkItem: settingItemProps = {
  auth: watermarkAuth,
  api: settingsBasicApi,
  localeName: "settingWatermark",
  fields: watermarkFields,
  onSaved
};

/** 资源告警面板：运维监控配置，从安全设置移入（菜单按钮同步迁移） */
const monitorItem: settingItemProps = {
  auth: settingAuth("SecurityMonitor"),
  api: settingsMonitorApi,
  localeName: "settingSecurity",
  title: "monitor"
};

/** 水印页签按独立权限位显隐：两个权限位都没有时不渲染（避免进入只读拒绝页签） */
const canReadWatermark = watermarkAuth.retrieve || watermarkAuth.partialUpdate;

/**
 * 基本面板的窄字段并排（中屏起两列，宽屏同样两列）：面板只有 4 项、其中三项是
 * 开关 / 数值短控件，单列 760px 窄栏在宽屏下右半屏留白明显。开关与导出上限给
 * 半宽列（标签 260px + 控件仍有余量），站点地址保持整行。
 */
const SPAN_HALF: FormFieldSpan = {
  xs: 24,
  sm: 24,
  md: 12,
  lg: 12,
  xl: 12
};
const HALF_WIDTH_FIELDS = new Set([
  "PERMISSION_FIELD_ENABLED",
  "PERMISSION_DATA_ENABLED",
  "EXPORT_MAX_LIMIT"
]);
const decorateBasicColumn = (column: PageColumn) => {
  if (HALF_WIDTH_FIELDS.has(String(column.prop))) {
    column["colProps"] = SPAN_HALF;
  }
};

const panes = computed<settingsPane[]>(() => [
  {
    key: "basic",
    label: t("settingBasic.title"),
    desc: t("settingBasic.desc"),
    item: {
      auth: basicAuth,
      api: settingsBasicApi,
      localeName: "settingBasic",
      fields: basicFields,
      formMaxWidth: 1040,
      columnDecorator: decorateBasicColumn
    }
  },
  ...(canReadWatermark
    ? [{ key: "watermark", label: t("settingWatermark.title") }]
    : []),
  {
    key: "monitor",
    label: t("settingSecurity.monitor"),
    item: monitorItem
  }
]);
</script>

<template>
  <setting :panes="panes">
    <template #watermark>
      <WatermarkSetting :item="watermarkItem" />
    </template>
  </setting>
</template>
