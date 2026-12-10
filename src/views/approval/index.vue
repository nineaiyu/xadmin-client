<script lang="ts" setup>
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import RePage from "@/components/RePage";
import { useApprovalBadge } from "@/utils/approvalBadge";
import ApprovalPanel from "./components/ApprovalPanel.vue";
import ApprovalStats from "./components/ApprovalStats.vue";

/**
 * 操作审批（敏感操作审批）页面。
 *
 * 流程审批走独立菜单（/approval/instance/index），本页不再内嵌流程模式切换，
 * 避免同一资源在侧栏与页面内出现两个入口；统计口径也只保留敏感操作审批。
 */
defineOptions({
  name: "SystemApprovalRequest" // 必须定义，用于菜单自动匹配组件
});
const { t } = useI18n();
const activeTab = ref("pending");

/** 页签角标 = 待我审批数（与顶栏铃铛同一数据源：60s 轮询 + 服务端 10s 短缓存） */
const { pendingCount } = useApprovalBadge();
</script>

<template>
  <RePage>
    <!-- 页面标题由面包屑与路由页签表达 -->
    <template #stats>
      <ApprovalStats />
    </template>
    <el-tabs v-model="activeTab">
      <el-tab-pane name="pending">
        <template #label>
          <el-badge
            :value="pendingCount"
            :max="99"
            :hidden="pendingCount === 0"
            class="mr-1"
          >
            {{ t("approval.pendingTab") }}
          </el-badge>
        </template>
        <ApprovalPanel scope="pending" />
      </el-tab-pane>
      <el-tab-pane :label="t('approval.mineTab')" name="mine" lazy>
        <ApprovalPanel scope="mine" />
      </el-tab-pane>
    </el-tabs>
  </RePage>
</template>
