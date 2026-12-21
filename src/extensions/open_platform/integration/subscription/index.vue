<script lang="ts" setup>
import WebhookListPage from "@/extensions/open_platform/integration/webhook/components/WebhookListPage.vue";

defineOptions({
  name: "WebhookSubscription"
});
</script>

<template>
  <WebhookListPage mode="subscription" />
</template>
