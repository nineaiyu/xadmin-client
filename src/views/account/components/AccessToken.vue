<script lang="ts" setup>
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";
import { useConfirm } from "@/hooks/useConfirm";
import {
  handleOperation,
  RePlusPage,
  type OperationProps,
  type RePlusPageProps
} from "@/components/RePlusPage";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { personalAccessTokenApi } from "@/api/user/token";
import AccountPanel from "./AccountPanel.vue";
import { createPatColumnsFormat, usePatScopeIndex } from "../utils/patColumns";
import { openPatCreateDialog } from "../utils/patCreateDialog";
import { openPatScopeEditorDialog } from "../utils/patScopeEditorDialog";
import {
  openPatCallLogsDialog,
  openPatIpAllowlistDialog
} from "../utils/patPolicyDialogs";
import Lock from "~icons/ep/lock";
import Location from "~icons/ep/location";
import Document from "~icons/ep/document";
import Plus from "~icons/ep/plus";

defineOptions({ name: "AccessToken" });

const { t } = useI18n();
const confirm = useConfirm();
const plusPageRef = ref();

/**
 * PAT 是个人资源：路由挂在 PERMISSION_WHITE_URL（同 MFA 口径，无需菜单权限码），
 * auth 仅作 RePlusPage 显隐开关；内置新增/编辑/导入导出隐藏——
 * 创建走工具栏专用弹层（承载明文一次性展示），字段编辑由行内清单编辑器承载。
 * 删除同样关闭：吊销（is_active=false）已覆盖下线语义，硬删会让调用记录
 * 按 token_pk 永久失联，无法回溯历史用量。
 */
const auth: RePlusPageProps["auth"] = {
  list: true,
  create: false,
  update: false,
  partialUpdate: false,
  destroy: false,
  retrieve: false,
  exportData: false,
  importData: false
};

const refresh = () => plusPageRef.value?.handleGetData();

/** 列渲染覆盖（状态 / 接口范围 / IP 白名单 / 时间列占位）与范围目录索引 */
const scopeIndex = usePatScopeIndex();
const listColumnsFormat = createPatColumnsFormat(t, scopeIndex);

/** 创建令牌（专用弹层，成功后接着展示一次性明文） */
const openCreate = () => openPatCreateDialog({ t, refresh });

/** 吊销：不可恢复，先二次确认（凭证即时失效，所有在用脚本会 401） */
const handleRevoke = (row: RecordType) => {
  void confirm(t("accessToken.revokeConfirm", { name: row.name }), {
    title: t("accessToken.revoke"),
    danger: true
  }).then(ok => {
    if (ok)
      handleOperation({
        t,
        apiReq: personalAccessTokenApi.partialUpdate(row.pk, {
          is_active: false
        }),
        success: () => refresh()
      });
  });
};

/** 工具栏按钮：创建入口（明文的创建表单不适合走框架内建的通用表单弹窗） */
const tableBarButtonsProps: OperationProps = {
  buttons: [
    {
      text: t("accessToken.create"),
      code: "createToken",
      props: { type: "primary", icon: useRenderIcon(Plus) },
      onClick: () => openCreate(),
      show: true
    }
  ]
};

/**
 * 表格自适应高度的底部预留：框架缺省 110px 只按「列表页直铺」口径，
 * 本页表格外面包了面板卡片（卡片内边距 + 面板底部留白 + 分栏页边距），
 * 按缺省值算表格会高出视口，把页面顶出滚动条，这里按实测加到 150。
 */
const pureTableProps = { adaptiveConfig: { offsetBottom: 150 } };

/** 行内动作：吊销（仅启用态）+ 接口范围 + IP 白名单 + 调用记录 */
const operationButtonsProps: OperationProps = {
  showNumber: 6,
  buttons: [
    {
      text: t("accessToken.revoke"),
      code: "revoke",
      props: { type: "warning", link: true },
      onClick: ({ row }) => handleRevoke(row),
      show: (row: RecordType) => !!row.is_active
    },
    {
      code: "scope",
      props: {
        type: "primary",
        link: true,
        title: t("accessToken.scope"),
        icon: useRenderIcon(Lock)
      },
      onClick: ({ row }) => openPatScopeEditorDialog({ t, row, refresh }),
      index: 2,
      show: true
    },
    {
      code: "ipAllowlist",
      props: {
        type: "primary",
        link: true,
        title: t("accessToken.ipAllowlist"),
        icon: useRenderIcon(Location)
      },
      onClick: ({ row }) => openPatIpAllowlistDialog({ t, row, refresh }),
      index: 3,
      show: true
    },
    {
      code: "callLogs",
      props: {
        type: "primary",
        link: true,
        title: t("accessToken.callLogs"),
        icon: useRenderIcon(Document)
      },
      onClick: ({ row }) => openPatCallLogsDialog({ t, row }),
      index: 4,
      show: true
    }
  ]
};
</script>

<template>
  <AccountPanel
    :title="t('accessToken.title')"
    :description="t('accessToken.tip')"
  >
    <RePlusPage
      ref="plusPageRef"
      :api="personalAccessTokenApi"
      :auth="auth"
      :selection="false"
      title=""
      locale-name="accessToken"
      :list-columns-format="listColumnsFormat"
      :operation-buttons-props="operationButtonsProps"
      :table-bar-buttons-props="tableBarButtonsProps"
      :pure-table-props="pureTableProps"
    />
  </AccountPanel>
</template>
