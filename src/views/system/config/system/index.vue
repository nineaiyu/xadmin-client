<script lang="ts" setup>
import { useSystemConfig } from "./utils/hook";

defineOptions({
  name: "SystemConfig"
});

const {
  api,
  auth,
  tableRef,
  baseColumnsFormat,
  tableBarButtonsProps,
  operationButtonsProps
} = useSystemConfig();
</script>

<template>
  <RePlusPage
    ref="tableRef"
    :api="api"
    :auth="auth"
    :selection="false"
    locale-name="configSystem"
    :baseColumnsFormat="baseColumnsFormat"
    :tableBarButtonsProps="tableBarButtonsProps"
    :operationButtonsProps="operationButtonsProps"
  />
</template>
