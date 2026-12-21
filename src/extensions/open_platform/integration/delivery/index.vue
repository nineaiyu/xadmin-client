<script lang="ts" setup>
import WebhookListPage from "@/extensions/open_platform/integration/webhook/components/WebhookListPage.vue";

defineOptions({
  name: "WebhookDelivery"
});
</script>

<template>
  <WebhookListPage mode="delivery" />
</template>
