import type { Component } from "vue";
import type { AiConsoleFeature } from "@/api/ai/ai";

/** 左栏功能入口：由页面按权限点组装，组件只负责渲染与收集意图。 */
export type AiFeatureEntry = {
  key: AiConsoleFeature;
  title: string;
  description: string;
  icon: Component;
};
