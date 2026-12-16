import extensionSlot from "./src/index.vue";

/** 宿主扩展槽位：按槽位名渲染已注册的 `shellSlots` 贡献（空贡献无 DOM） */
export const ExtensionSlot = extensionSlot;

export default ExtensionSlot;
export type { ExtensionSlotProps } from "./types";
