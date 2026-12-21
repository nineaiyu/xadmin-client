import { ref } from "vue";
import { describe, expect, it } from "vitest";
import { loadMenuViewList } from "../menuViewList";

describe("loadMenuViewList 组件候选清单", () => {
  it("包含源码扩展页面，并把扩展组件路径的菜单名回填到对应键", () => {
    const viewList = ref<Record<string, string>>({});
    loadMenuViewList(viewList, [
      {
        component: "extensions/ai/integration/ai/index",
        name: "AiAssistant"
      }
    ]);
    expect(viewList.value["extensions/ai/integration/ai/config"]).toBe("");
    expect(viewList.value["extensions/ai/integration/ai/index"]).toBe(
      "AiAssistant"
    );
  });

  it("兼容 /src/extensions、src/extensions 与 @/ 前缀的组件写法", () => {
    const viewList = ref<Record<string, string>>({});
    loadMenuViewList(viewList, [
      {
        component: "/src/extensions/ai/integration/ai/index.vue",
        name: "AiAssistant"
      },
      {
        component: "src/extensions/dataset/dashboard/index.vue",
        name: "DataDashboard"
      },
      {
        component: "@/extensions/message/chat/index.vue",
        name: "Chat"
      }
    ]);
    expect(viewList.value["extensions/ai/integration/ai/index"]).toBe(
      "AiAssistant"
    );
    expect(viewList.value["extensions/dataset/dashboard/index"]).toBe(
      "DataDashboard"
    );
    expect(viewList.value["extensions/message/chat/index"]).toBe("Chat");
  });
});
