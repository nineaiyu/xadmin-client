<script lang="ts" setup>
import { ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { hasAuth } from "@/router/utils";
import { refreshApprovalBadge, useApprovalBadge } from "@/utils/approvalBadge";
import { refreshApprovalStats } from "@/utils/approvalStats";
import InstancePanel from "./InstancePanel.vue";

/**
 * 流程审批中心页签组（待办 / 我的 / 已办 / 抄送 / 在途）。
 *
 * 审批中心与审批实例页共用：页面各自组合统计条与骨架，本组件只承载页签、
 * 懒加载重拉与「发起申请」后的角标/统计/列表联动。
 */
defineOptions({ name: "ApprovalInstanceCenter" });

const { t } = useI18n();
const activeTab = ref("pending");

const pendingPanel = ref();
const minePanel = ref();
const donePanel = ref();
const ccPanel = ref();
const ongoingPanel = ref();

const panelByName: Record<string, typeof pendingPanel> = {
  pending: pendingPanel,
  mine: minePanel,
  done: donePanel,
  cc: ccPanel,
  ongoing: ongoingPanel
};
/** 已挂载过的页签（pending 首屏即挂载）：首次激活由面板挂载自行拉取 */
const mountedTabs = new Set(["pending"]);

watch(activeTab, name => {
  const panel = panelByName[name];
  if (!panel) return;
  if (mountedTabs.has(name)) {
    panel.value?.refresh();
  } else {
    mountedTabs.add(name);
  }
});

/** 管理视角（全部在途）：按 ongoing 权限点显示（后端 scope=ongoing 同口径校验） */
const ongoingVisible = hasAuth("ongoing:SystemApprovalInstance");

/** 页签角标 = 待我审批数（共享单例：顶栏铃铛与本页签共用同一计数） */
const { flowPendingCount: pendingCount } = useApprovalBadge();

/** 任一页签工具条的「发起申请」成功：刷新角标/统计、切到「我的申请」并同步页签数据 */
function handleStarted() {
  refreshApprovalBadge();
  refreshApprovalStats();
  if (activeTab.value === "mine") {
    minePanel.value?.refresh();
  } else {
    activeTab.value = "mine";
  }
  pendingPanel.value?.refresh();
}

defineExpose({
  refresh: () => panelByName[activeTab.value]?.value?.refresh()
});
</script>

<template>
  <el-tabs v-model="activeTab">
    <el-tab-pane name="pending">
      <template #label>
        <el-badge
          :value="pendingCount"
          :max="99"
          :hidden="pendingCount === 0"
          class="mr-1"
        >
          {{ t("systemApprovalInstance.pendingTab") }}
        </el-badge>
      </template>
      <InstancePanel
        ref="pendingPanel"
        scope="pending"
        :on-start="handleStarted"
      />
    </el-tab-pane>
    <el-tab-pane :label="t('systemApprovalInstance.mineTab')" name="mine" lazy>
      <InstancePanel ref="minePanel" scope="mine" :on-start="handleStarted" />
    </el-tab-pane>
    <el-tab-pane :label="t('systemApprovalInstance.doneTab')" name="done" lazy>
      <InstancePanel ref="donePanel" scope="done" :on-start="handleStarted" />
    </el-tab-pane>
    <el-tab-pane :label="t('systemApprovalInstance.ccTab')" name="cc" lazy>
      <InstancePanel ref="ccPanel" scope="cc" :on-start="handleStarted" />
    </el-tab-pane>
    <!-- 管理视角：全部审批中的申请（巡看 / 催办），按 ongoing 权限点显示 -->
    <el-tab-pane
      v-if="ongoingVisible"
      :label="t('systemApprovalInstance.ongoingTab')"
      name="ongoing"
      lazy
    >
      <InstancePanel
        ref="ongoingPanel"
        scope="ongoing"
        :on-start="handleStarted"
      />
    </el-tab-pane>
  </el-tabs>
</template>
