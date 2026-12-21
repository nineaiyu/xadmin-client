import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { nextTick, ref, type Ref } from "vue";
import { ElButton, ElOption, ElSelect } from "element-plus";
import type { WebhookEvent } from "@/extensions/open_platform/api/task/webhook";

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

import SubscriptionEventsField from "../SubscriptionEventsField.vue";

const mountField = (options: {
  events: Ref<WebhookEvent[]>;
  failed: Ref<boolean>;
  modelValue?: string[];
}) =>
  mount(SubscriptionEventsField, {
    props: {
      modelValue: options.modelValue ?? [],
      events: options.events,
      failed: options.failed
    },
    global: { components: { ElButton, ElOption, ElSelect } }
  });

describe("SubscriptionEventsField", () => {
  it("目录失败：渲染失败说明与重试入口，已选值保留", async () => {
    const events = ref<WebhookEvent[]>([]);
    const failed = ref(true);
    const wrapper = mountField({
      events,
      failed,
      modelValue: ["email.sent"]
    });
    await nextTick();

    expect(wrapper.text()).toContain("webhook.eventsLoadFailed");
    expect(wrapper.findComponent(ElSelect).props("modelValue")).toEqual([
      "email.sent"
    ]);

    await wrapper.findComponent(ElButton).trigger("click");
    expect(wrapper.emitted("retry")).toHaveLength(1);
    wrapper.unmount();
  });

  it("重试成功：失败提示消失且候选项随之刷新", async () => {
    const events = ref<WebhookEvent[]>([]);
    const failed = ref(true);
    const wrapper = mountField({ events, failed });
    await nextTick();

    events.value = [{ key: "user.created", label: "用户创建" }] as never;
    failed.value = false;
    await nextTick();

    expect(wrapper.text()).not.toContain("webhook.eventsLoadFailed");
    const option = wrapper.findComponent(ElOption);
    expect(option.props("label")).toBe("用户创建");
    expect(option.props("value")).toBe("user.created");
    wrapper.unmount();
  });

  it("选择变更：以新数组回写父级", async () => {
    const events = ref<WebhookEvent[]>([
      { key: "user.created", label: "用户创建" }
    ]);
    const failed = ref(false);
    const wrapper = mountField({ events, failed });
    await nextTick();

    wrapper.findComponent(ElSelect).vm.$emit("update:modelValue", ["a", "b"]);
    expect(wrapper.emitted("update:modelValue")?.[0]).toEqual([["a", "b"]]);
    wrapper.unmount();
  });
});
