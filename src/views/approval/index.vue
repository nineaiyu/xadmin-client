<script lang="ts" setup>
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import RePage from "@/components/RePage";
import { hasAuth } from "@/router/utils";
import { useApprovalBadge } from "@/utils/approvalBadge";
import ApprovalPanel from "./components/ApprovalPanel.vue";
import CombinedApprovalStats from "./components/CombinedApprovalStats.vue";
import InstanceCenter from "./instance/components/InstanceCenter.vue";

/**
 * 审批中心（统一入口）：流程审批与敏感操作审批同页。
 *
 * - 统计条 = 两轨合并口径（CombinedApprovalStats，按权限分轨累加）；
 * - 流程审批页签组复用 InstanceCenter（待办/我的/已办/抄送/在途）；
 * - 敏感操作审批保留原两页签面板；两轨都有权限时用顶部切换器，
 *   仅有其一则直接渲染可用轨（不出现空切换器）。
 */
defineOptions({
  name: "SystemApprovalRequest" // 必须定义，用于菜单自动匹配组件
});
const { t } = useI18n();

const flowAllowed = computed(() => hasAuth("list:SystemApprovalInstance"));
const opsAllowed = computed(() => hasAuth("list:SystemApprovalRequest"));
// 默认落敏感操作审批：保留既有审批中心的落地行为（流程审批一键切换）；
// 仅有流程权限时自动落流程档
const mode = ref<"flow" | "ops">("ops");
const effectiveMode = computed(() => {
  if (mode.value === "flow" && flowAllowed.value) return "flow";
  if (mode.value === "ops" && opsAllowed.value) return "ops";
  return opsAllowed.value ? "ops" : "flow";
});

const activeOpsTab = ref("pending");
/** 页签角标 = 待我审批数（与顶栏铃铛同一数据源：60s 轮询 + 服务端 10s 短缓存） */
const { pendingCount } = useApprovalBadge();
</script>

<template>
  <RePage>
    <!-- 单根 RePage：统计区与内容区由骨架提供；页面标题由面包屑与路由页签表达 -->
    <template #stats>
      <CombinedApprovalStats />
    </template>
    <div>
      <el-radio-group
        v-if="flowAllowed && opsAllowed"
        v-model="mode"
        size="small"
        class="mb-2"
      >
        <el-radio-button value="flow">
          {{ t("approval.modeFlow") }}
        </el-radio-button>
        <el-radio-button value="ops">
          {{ t("approval.modeOps") }}
        </el-radio-button>
      </el-radio-group>
      <InstanceCenter v-if="effectiveMode === 'flow'" />
      <el-tabs v-else v-model="activeOpsTab" class="mt-2">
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
    </div>
  </RePage>
</template>
