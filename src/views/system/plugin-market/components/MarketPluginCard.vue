<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import type { MarketCatalogItem } from "@/api/system/pluginMarket";
import { initialOf, installedStateOf } from "../utils/market";

/** 市场目录卡片：图标 / 首字母占位、名称、摘要、作者、版本、评分、标签与徽标 */
defineOptions({ name: "MarketPluginCard" });

defineProps<{
  item: MarketCatalogItem;
}>();

const emit = defineEmits<{
  view: [item: MarketCatalogItem];
}>();

const { t } = useI18n();

function ratingText(item: MarketCatalogItem): string {
  if (item.rating_avg == null) return t("pluginMarket.noRating");
  return `${item.rating_avg.toFixed(1)} (${t("pluginMarket.ratingCount", { count: item.rating_count })})`;
}
</script>

<template>
  <el-card
    shadow="never"
    class="cursor-pointer"
    :data-testid="`market-card-${item.id}`"
    @click="emit('view', item)"
  >
    <div class="flex flex-col gap-2">
      <div class="flex items-start gap-3">
        <el-avatar :size="48" :src="item.icon || undefined">
          {{ initialOf(item.name || item.id) }}
        </el-avatar>
        <div class="min-w-0 flex-1 flex flex-col gap-1">
          <div class="flex flex-wrap items-center gap-1">
            <span class="font-medium truncate">
              {{ item.name || item.id }}
            </span>
            <el-tag
              v-if="installedStateOf(item) === 'updatable'"
              size="small"
              type="warning"
            >
              {{ t("pluginMarket.badgeUpdatable") }}
            </el-tag>
            <el-tag
              v-else-if="installedStateOf(item) === 'builtin'"
              size="small"
              type="info"
            >
              {{ t("pluginMarket.badgeBuiltin") }}
            </el-tag>
            <el-tag
              v-else-if="installedStateOf(item) === 'installed'"
              size="small"
              type="success"
            >
              {{ t("pluginMarket.badgeInstalled") }}
            </el-tag>
          </div>
          <p class="text-xs text-fg-muted line-clamp-2">
            {{ item.summary || "-" }}
          </p>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <span>{{ t("pluginMarket.author") }}: {{ item.author || "-" }}</span>
        <span>
          {{ t("pluginMarket.latestVersion") }}:
          {{ item.latest_version || "-" }}
        </span>
        <span>{{ ratingText(item) }}</span>
      </div>
      <div
        v-if="item.categories.length || item.tags.length"
        class="flex flex-wrap gap-1"
      >
        <el-tag
          v-for="category in item.categories"
          :key="`cat-${category}`"
          size="small"
        >
          {{ category }}
        </el-tag>
        <el-tag
          v-for="tag in item.tags.slice(0, 4)"
          :key="`tag-${tag}`"
          size="small"
          type="info"
        >
          {{ tag }}
        </el-tag>
      </div>
      <div class="flex-bc gap-2">
        <span class="text-xs text-fg-muted break-all">
          {{
            item.installed_version
              ? t("pluginMarket.installedVersion", {
                  version: item.installed_version
                })
              : item.source_name || t("pluginMarket.unknownSource")
          }}
        </span>
        <el-button
          size="small"
          link
          type="primary"
          :data-testid="`market-view-${item.id}`"
          @click.stop="emit('view', item)"
        >
          {{ t("pluginMarket.view") }}
        </el-button>
      </div>
    </div>
  </el-card>
</template>
