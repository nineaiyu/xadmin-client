<script lang="ts" setup>
import { settingsLdapApi } from "@/api/system/settings";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import Setting from "@/views/settings/components/settings-shell/index.vue";
import { settingsPane } from "@/views/settings/components/settings-shell/types";
import { settingAuth } from "@/views/settings/utils/settingAuth";
import { hasAuth } from "@/router/utils";
import LdapSyncPanel from "./components/LdapSyncPanel.vue";

defineOptions({
  name: "SettingLdap"
});

const { t } = useI18n();

// LDAP/AD 目录同步：复用 SettingItem 的保存/重置/测试按钮；
// 表单列与标签由后端 search-columns + gettext 下发，前端无需逐字段翻译。
// 第二个页签是同步状态（开关 / 调度 / 最近摘要 / 立即同步），只读派生数据，
// 无 syncStatus 权限位时不进导航。
const canSyncStatus = hasAuth("syncStatus:LdapServerSetting");

const panes = computed<settingsPane[]>(() => {
  const result: settingsPane[] = [
    {
      key: "ldap",
      label: t("settingLdap.title"),
      desc: t("settingLdap.desc"),
      item: {
        auth: settingAuth("LdapServerSetting", true),
        api: settingsLdapApi,
        localeName: "settingLdap"
      }
    }
  ];
  if (canSyncStatus) {
    result.push({
      key: "sync",
      label: t("settingLdap.syncStatus"),
      desc: t("settingLdap.syncDesc")
    });
  }
  return result;
});
</script>

<template>
  <setting :panes="panes">
    <template #sync>
      <LdapSyncPanel />
    </template>
  </setting>
</template>
