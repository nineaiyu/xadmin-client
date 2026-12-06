import { mount, type VueWrapper } from "@vue/test-utils";
import { ElButton, ElDropdown } from "element-plus";
import { h } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";

import OperationButton from "@/components/RePlusPage/src/components/ButtonOperation/src/OperationButton";

const { hasAuthMock } = vi.hoisted(() => ({
  hasAuthMock: vi.fn((_code: string) => true)
}));

vi.mock("@/router/utils", () => ({
  hasAuth: (code: string) => hasAuthMock(code)
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));

import ReTableAction from "../src/index";

/**
 * ReTableAction 布局守护：主操作与分割线的排布、「更多」下拉的装配与收起接线。
 * 权限 / ifShow / popConfirm 的取舍见 reTableAction.spec.ts。
 */

const mounted: VueWrapper[] = [];

/** 挂载操作列（挂到文档上：下拉的浮层定位依赖文档） */
const mountAction = (props: Record<string, unknown> = {}) => {
  const wrapper = mount(ReTableAction, { props, attachTo: document.body });
  mounted.push(wrapper);
  return wrapper;
};

/** 根节点的直接子节点序列：分割线记作 `|`，其余（按钮）记作 `btn` */
const outline = (wrapper: VueWrapper) =>
  [...wrapper.element.children].map(node =>
    node.classList.contains("el-divider") ? "|" : "btn"
  );

/** 「更多」下拉内的操作按钮 */
const subButtons = (wrapper: VueWrapper) =>
  wrapper
    .findAllComponents(OperationButton)
    .filter(button => button.props("isSubButton"));

describe("ReTableAction 主操作排布", () => {
  afterEach(() => {
    while (mounted.length > 0) mounted.pop()?.unmount();
    hasAuthMock.mockReset().mockReturnValue(true);
  });

  it("分割线只画在相邻主操作之间：末尾不留线", () => {
    const three = mountAction({
      divider: true,
      actions: [{ text: "编辑" }, { text: "复制" }, { text: "查看" }]
    });
    expect(outline(three)).toEqual(["btn", "|", "btn", "|", "btn"]);
    expect(three.findAll(".el-divider")).toHaveLength(2);
    expect(
      three
        .findAll(".el-divider")
        .every(divider => divider.classes("el-divider--vertical"))
    ).toBe(true);
  });

  it("只有一个主操作时不画分割线；未开启时两个主操作之间也不画", () => {
    expect(
      outline(mountAction({ divider: true, actions: [{ text: "编辑" }] }))
    ).toEqual(["btn"]);
    expect(
      outline(mountAction({ actions: [{ text: "编辑" }, { text: "复制" }] }))
    ).toEqual(["btn", "btn"]);
  });

  it("主操作被权限过滤后，分割线跟着可见项走", () => {
    hasAuthMock.mockImplementation(code => code !== "denied:Demo");
    const wrapper = mountAction({
      divider: true,
      actions: [
        { text: "放行", auth: "list:Demo" },
        { text: "拦截", auth: "denied:Demo" },
        { text: "查看" }
      ]
    });
    expect(outline(wrapper)).toEqual(["btn", "|", "btn"]);
  });

  it("根节点类名反映对齐方式与分割线开关", () => {
    expect(mountAction().classes()).toEqual([
      "re-table-action",
      "re-table-action--end"
    ]);
    expect(mountAction({ align: "start", divider: true }).classes()).toEqual([
      "re-table-action",
      "re-table-action--start",
      "re-table-action--divider"
    ]);
    expect(mountAction({ align: "center" }).classes()).toContain(
      "re-table-action--center"
    );
  });

  it("尺寸透传给主操作、「更多」触发器与下拉项", () => {
    const wrapper = mountAction({
      size: "small",
      actions: [{ text: "编辑" }],
      dropdownActions: [{ text: "复制" }]
    });
    expect(
      wrapper
        .findAllComponents(OperationButton)
        .map(button => button.props("size"))
    ).toEqual(["small", "small"]);
    expect(
      wrapper
        .get(".re-table-action__more")
        .findComponent(ElButton)
        .props("size")
    ).toBe("small");
  });
});

describe("ReTableAction「更多」下拉", () => {
  afterEach(() => {
    while (mounted.length > 0) mounted.pop()?.unmount();
    hasAuthMock.mockReset().mockReturnValue(true);
  });

  it("下拉项全部被权限过滤时不渲染「更多」", () => {
    hasAuthMock.mockReturnValue(false);
    const wrapper = mountAction({
      actions: [{ text: "编辑" }],
      dropdownActions: [{ text: "复制", auth: "list:Demo" }]
    });
    expect(wrapper.find(".re-table-action__more").exists()).toBe(false);
  });

  it("下拉装配：点击触发、选中后不自动收起、独立浮层类名", () => {
    const wrapper = mountAction({ dropdownActions: [{ text: "复制" }] });
    const dropdown = wrapper.findComponent(ElDropdown);
    expect(dropdown.props("trigger")).toBe("click");
    expect(dropdown.props("hideOnClick")).toBe(false);
    expect(dropdown.props("popperClass")).toBe("re-table-action-more");
  });

  it("触发器是图标链接按钮；未给 moreText 时没有文字，可访问名回落通用文案", () => {
    const wrapper = mountAction({ dropdownActions: [{ text: "复制" }] });
    const trigger = wrapper.get(".re-table-action__more button");
    expect(trigger.find("svg").exists()).toBe(true);
    expect(trigger.text()).toBe("");
    expect(trigger.attributes("aria-label")).toBe("layout.more");
    expect(trigger.classes()).toContain("el-button--primary");
    expect(trigger.classes()).toContain("is-link");
  });

  it("下拉项逐个渲染为下拉内按钮，标识取 key（缺省按下标）", () => {
    const wrapper = mountAction({
      dropdownActions: [{ text: "复制", key: "copy" }, { text: "导出" }]
    });
    const items = subButtons(wrapper);
    expect(items.map(item => item.props("buttonRow").code)).toEqual([
      "copy",
      "action-1"
    ]);
    expect(
      items.every(item => typeof item.props("closeDropdown") === "function")
    ).toBe(true);
  });

  it("点击下拉项：先执行动作，再收起下拉", async () => {
    const onClick = vi.fn();
    const wrapper = mountAction({
      row: { pk: 7 },
      dropdownActions: [{ text: "复制", onClick }]
    });
    const handleClose = vi.spyOn(
      wrapper.findComponent(ElDropdown).vm as { handleClose: () => void },
      "handleClose"
    );

    await subButtons(wrapper)[0].trigger("click");

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0].row).toEqual({ pk: 7 });
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it("点击主操作不触碰下拉", async () => {
    const onClick = vi.fn();
    const wrapper = mountAction({
      actions: [{ text: "编辑", onClick }],
      dropdownActions: [{ text: "复制" }]
    });
    const handleClose = vi.spyOn(
      wrapper.findComponent(ElDropdown).vm as { handleClose: () => void },
      "handleClose"
    );

    await wrapper.find("button").trigger("click");

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(handleClose).not.toHaveBeenCalled();
  });

  it("图标类操作项：主操作与下拉项都把图标渲染进按钮", () => {
    const wrapper = mountAction({
      actions: [{ icon: h("i", { class: "primary-icon" }), tooltip: "编辑" }],
      dropdownActions: [
        { icon: h("i", { class: "more-icon" }), tooltip: "复制" }
      ]
    });

    expect(
      wrapper.find(".primary-icon").element.closest("button")
    ).not.toBeNull();
    expect(subButtons(wrapper)[0].find(".more-icon").exists()).toBe(true);
  });
});
