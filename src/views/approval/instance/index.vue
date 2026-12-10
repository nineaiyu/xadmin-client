<script lang="ts" setup>
import RePage from "@/components/RePage";
import { approvalInstanceApi } from "@/api/approval/approvalFlow";
import ApprovalStats from "../components/ApprovalStats.vue";
import InstanceCenter from "./components/InstanceCenter.vue";

defineOptions({
  name: "SystemApprovalInstance" // 必须定义，用于菜单自动匹配组件
});
</script>
<template>
  <RePage>
    <!-- 页面边距由 layout 的 main-content 统一提供；统计条 / 页签组分别落在骨架的
         统计区与内容区，页签逻辑由 InstanceCenter 承载（审批中心页复用） -->
    <template #stats>
      <ApprovalStats
        :loader="approvalInstanceApi.stats"
        auth-code="stats:SystemApprovalInstance"
        :show-avg-duration="false"
      />
    </template>
    <InstanceCenter />
  </RePage>
</template>
