import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { defineComponent, h, nextTick } from "vue";

import ExtensionSlot from "../src/index.vue";
import { registerExtension, resetExtensions } from "@/sdk/plugin/extension";

const slotComponent = (label: string) =>
  defineComponent({
    name: `Slot${label}`,
    render: () => h("span", { class: "slot-span" }, label)
  });

/** 以宿主容器挂载：验证贡献直接平铺、无额外包裹层 */
const mountHost = (name: string) =>
  mount(
    defineComponent({
      components: { ExtensionSlot },
      props: { slotName: { type: String, required: true } },
      setup(props) {
        return () =>
          h("div", { class: "host" }, [
            h(ExtensionSlot, { name: props.slotName })
          ]);
      }
    }),
    { props: { slotName: name } }
  );

afterEach(() => {
  resetExtensions();
});

describe("ExtensionSlot 宿主槽位", () => {
  it("无贡献时不渲染任何元素 / 文本 / 注释节点", () => {
    const wrapper = mount(ExtensionSlot, {
      props: { name: "navbar-actions" }
    });
    expect(wrapper.html()).toBe("");
    expect(wrapper.text()).toBe("");
    expect(wrapper.find("div").exists()).toBe(false);

    const host = mountHost("navbar-actions");
    expect(host.html()).toBe('<div class="host"></div>');
    expect(host.findAll(".slot-span")).toHaveLength(0);
  });

  it("多个贡献按 order 升序稳定渲染，且不额外包裹", async () => {
    const late = slotComponent("late");
    const first = slotComponent("first");
    const second = slotComponent("second");
    registerExtension({
      id: "slot-order-late",
      contributions: {
        shellSlots: [{ slot: "navbar-actions", component: late, order: 2 }]
      }
    });
    registerExtension({
      id: "slot-order-default",
      contributions: {
        shellSlots: [{ slot: "navbar-actions", component: second }]
      }
    });
    registerExtension({
      id: "slot-order-first",
      contributions: {
        shellSlots: [
          { slot: "navbar-actions", component: first, order: -1 },
          { slot: "other", component: late }
        ]
      }
    });

    const host = mountHost("navbar-actions");
    await nextTick();
    const spans = host.findAll(".slot-span");
    expect(spans.map(item => item.text())).toEqual(["first", "second", "late"]);
    // 贡献直接作为宿主容器子元素（无额外包裹层）
    const hostEl = host.find(".host").element;
    expect(hostEl.children).toHaveLength(3);
    expect(hostEl.children[0].tagName).toBe("SPAN");
  });

  it("挂载后注册扩展自动更新，reset 后恢复空 DOM", async () => {
    const host = mountHost("navbar-actions");
    expect(host.html()).toBe('<div class="host"></div>');

    registerExtension({
      id: "slot-reactive",
      contributions: {
        shellSlots: [
          { slot: "navbar-actions", component: slotComponent("added") }
        ]
      }
    });
    await nextTick();
    expect(host.findAll(".slot-span").map(item => item.text())).toEqual([
      "added"
    ]);

    resetExtensions();
    await nextTick();
    expect(host.html()).toBe('<div class="host"></div>');
    expect(host.findAll(".slot-span")).toHaveLength(0);
  });

  it("name props 变化后切换到对应槽位贡献", async () => {
    registerExtension({
      id: "slot-a",
      contributions: {
        shellSlots: [{ slot: "slot-a", component: slotComponent("A") }]
      }
    });
    registerExtension({
      id: "slot-b",
      contributions: {
        shellSlots: [{ slot: "slot-b", component: slotComponent("B") }]
      }
    });

    const wrapper = mount(ExtensionSlot, { props: { name: "slot-a" } });
    expect(wrapper.find(".slot-span").text()).toBe("A");

    await wrapper.setProps({ name: "slot-b" });
    expect(wrapper.find(".slot-span").text()).toBe("B");

    await wrapper.setProps({ name: "missing" });
    expect(wrapper.html()).toBe("");
  });
});
