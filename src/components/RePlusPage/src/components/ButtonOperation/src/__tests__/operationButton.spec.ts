import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, nextTick, ref } from "vue";
import OperationButton from "../OperationButton";
import type { OperationButtonsRow } from "../types";

vi.mock("element-plus", () => {
  const ElButton = defineComponent({
    name: "ElButton",
    inheritAttrs: false,
    props: {
      size: { type: String, default: "" },
      loading: { type: Boolean, default: false },
      link: { type: Boolean, default: false },
      type: { type: String, default: "" }
    },
    setup(props, { slots, attrs }) {
      return () =>
        h(
          "button",
          {
            ...attrs,
            "data-loading": String(props.loading),
            "data-type": props.type
          },
          [slots.default?.(), slots.icon?.()]
        );
    }
  });
  const ElPopconfirm = defineComponent({
    name: "ElPopconfirm",
    inheritAttrs: false,
    setup(_, { slots, attrs }) {
      return () =>
        h("div", { class: "stub-popconfirm" }, [
          slots.reference?.(),
          h(
            "button",
            {
              class: "stub-confirm",
              onClick: (event: MouseEvent) => {
                (attrs.onConfirm as ((e: MouseEvent) => void) | undefined)?.(
                  event
                );
              }
            },
            "confirm"
          ),
          h(
            "button",
            {
              class: "stub-cancel",
              onClick: (event: MouseEvent) => {
                (attrs.onCancel as ((e: MouseEvent) => void) | undefined)?.(
                  event
                );
              }
            },
            "cancel"
          ),
          h(
            "button",
            {
              class: "stub-show",
              onClick: () => {
                (attrs.onShow as (() => void) | undefined)?.();
              }
            },
            "show"
          )
        ]);
    }
  });
  const ElTooltip = defineComponent({
    name: "ElTooltip",
    inheritAttrs: false,
    setup(_, { slots, attrs }) {
      return () =>
        h(
          "div",
          {
            class: "stub-tooltip",
            "data-content": String(attrs.content ?? "")
          },
          slots.default?.()
        );
    }
  });
  return { ElButton, ElPopconfirm, ElTooltip };
});

const row = { pk: 1, name: "Ada" };

function mountButton(
  buttonRow: Partial<OperationButtonsRow> & { code: string | number },
  props: Record<string, unknown> = {}
) {
  return mount(OperationButton, {
    props: { row, buttonRow, ...props }
  });
}

const lastAction = (wrapper: ReturnType<typeof mountButton>) => {
  const emitted = wrapper.emitted("action");
  return (emitted?.at(-1)?.[0] ?? {}) as {
    e: MouseEvent;
    row: Record<string, unknown>;
    buttonRow: OperationButtonsRow;
    loading: { value: boolean };
  };
};

describe("OperationButton 文案与按钮形态", () => {
  it("静态文案渲染为按钮文本，点击同时调用行内回调并派发 action", async () => {
    const onClick = vi.fn();
    const wrapper = mountButton({ code: "edit", text: "编辑", onClick });

    expect(wrapper.find("button").text()).toBe("编辑");
    await wrapper.find("button").trigger("click");

    expect(onClick).toHaveBeenCalledTimes(1);
    const params = onClick.mock.calls[0][0];
    expect(params.row).toEqual(row);
    expect(params.buttonRow.code).toBe("edit");
    expect(params.e).toBeInstanceOf(MouseEvent);
    expect(typeof params.loading.value).toBe("boolean");
    // 行内回调与 action 载荷是同一份（loading 可读写同一个状态）
    const action = lastAction(wrapper);
    expect(action.loading).toBe(params.loading);
    expect(action.row).toEqual(row);
    expect(action.buttonRow.code).toBe("edit");
  });

  it("文案解析：函数以 (row, buttonRow) 求值，Ref 取当前值", () => {
    const fromFunction = mountButton({
      code: "fn",
      text: (_row, button) => `code-${button.code}`
    });
    expect(fromFunction.find("button").text()).toBe("code-fn");

    const fromRef = mountButton({ code: "ref", text: ref("引用文案") });
    expect(fromRef.find("button").text()).toBe("引用文案");
  });

  it("按钮 props：函数形态按行求值，计算引用取当前值", () => {
    const fromFunction = mountButton(
      {
        code: "danger",
        text: "删除",
        props: _row => ({ type: "danger", disabled: true })
      },
      {}
    );
    expect(fromFunction.find("button").attributes("data-type")).toBe("danger");
    expect(fromFunction.find("button").element.hasAttribute("disabled")).toBe(
      true
    );

    const fromRef = mountButton({
      code: "plain",
      text: "查看",
      props: computed(() => ({ type: "primary", link: true }))
    });
    expect(fromRef.find("button").attributes("data-type")).toBe("primary");
  });

  it("loading 占位支持 .value 读写", async () => {
    const wrapper = mountButton({ code: "x", text: "执行" });
    await wrapper.find("button").trigger("click");

    lastAction(wrapper);
    const onClick = vi.fn(params => {
      params.loading.value = true;
    });
    const withHandler = mountButton({ code: "y", text: "执行", onClick });
    await withHandler.find("button").trigger("click");
    expect(withHandler.find("button").attributes("data-loading")).toBe("true");

    onClick.mock.calls[0][0].loading.value = false;
    await nextTick();
    expect(withHandler.find("button").attributes("data-loading")).toBe("false");
  });
});

describe("OperationButton 确认框", () => {
  it("带确认文案的按钮不直接触发动作，确认后才触发并延时收起下拉", async () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    const closeDropdown = vi.fn();
    const wrapper = mountButton(
      {
        code: "delete",
        text: "删除",
        confirm: { title: "确定删除？" },
        onClick
      },
      { isSubButton: true, closeDropdown }
    );

    // 引用按钮点击不会直接触发动作
    await wrapper.find("button").trigger("click");
    expect(onClick).not.toHaveBeenCalled();
    expect(closeDropdown).not.toHaveBeenCalled();

    await wrapper.find(".stub-confirm").trigger("click");
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(lastAction(wrapper).buttonRow.code).toBe("delete");
    // 确认框淡出后再收起下拉（无 popper 时回落 260ms）
    expect(closeDropdown).not.toHaveBeenCalled();
    vi.advanceTimersByTime(260);
    expect(closeDropdown).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("确认框的取消：下拉面板内的取消不收下拉，面板外取消延时收起", async () => {
    vi.useFakeTimers();
    const closeDropdown = vi.fn();
    const parent = document.createElement("div");
    parent.className = "el-dropdown__popper";
    document.body.append(parent);
    const wrapper = mount(OperationButton, {
      attachTo: parent,
      props: {
        row,
        buttonRow: {
          code: "delete",
          text: "删除",
          confirm: { title: "确定？" }
        },
        isSubButton: true,
        closeDropdown
      }
    });

    // 下拉面板内的取消（点击「更多」内其他项导致本确认框关闭）：保持下拉打开
    await wrapper.find(".stub-cancel").trigger("click");
    vi.advanceTimersByTime(300);
    expect(closeDropdown).not.toHaveBeenCalled();

    wrapper.unmount();
    parent.remove();

    const outside = mountButton(
      { code: "delete", text: "删除", confirm: { title: "确定？" } },
      { isSubButton: true, closeDropdown }
    );
    await outside.find(".stub-cancel").trigger("click");
    expect(closeDropdown).not.toHaveBeenCalled();
    vi.advanceTimersByTime(260);
    expect(closeDropdown).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("非下拉内按钮：确认后不触碰 closeDropdown", async () => {
    vi.useFakeTimers();
    const closeDropdown = vi.fn();
    const wrapper = mountButton(
      { code: "delete", text: "删除", confirm: { title: "确定？" } },
      { closeDropdown }
    );

    await wrapper.find(".stub-confirm").trigger("click");
    vi.advanceTimersByTime(300);

    expect(closeDropdown).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("确认框按需打开时，为确认框 popper 挂上阻止冒泡守卫", async () => {
    const wrapper = mountButton(
      { code: "delete", text: "删除", confirm: { title: "确定？" } },
      { isSubButton: true, closeDropdown: vi.fn() }
    );
    const popper = document.createElement("div");
    popper.className = "el-popper";
    popper.getBoundingClientRect = () =>
      ({ width: 120, height: 40 }) as DOMRect;
    const confirmBox = document.createElement("div");
    confirmBox.className = "el-popconfirm";
    popper.append(confirmBox);
    document.body.append(popper);
    const documentHandler = vi.fn();
    document.addEventListener("mousedown", documentHandler);

    await wrapper.find(".stub-show").trigger("click");
    await nextTick();
    await nextTick();

    expect(popper.dataset.confirmGuard).toBe("1");
    confirmBox.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(documentHandler).not.toHaveBeenCalled();

    document.removeEventListener("mousedown", documentHandler);
    popper.remove();
  });
});

describe("OperationButton tooltip 与下拉形态", () => {
  it("icon-only 按钮由 tooltip 文案补可访问名，显式 aria-label 优先", () => {
    const fromTooltip = mountButton({
      code: "detail",
      tooltip: { content: "详情" }
    });
    expect(fromTooltip.findComponent({ name: "ElTooltip" }).exists()).toBe(
      true
    );
    expect(fromTooltip.find("button").attributes("aria-label")).toBe("详情");

    const explicit = mountButton({
      code: "detail",
      tooltip: { content: "详情" },
      props: { "aria-label": "查看详情" }
    });
    expect(explicit.find("button").attributes("aria-label")).toBe("查看详情");
  });

  it("tooltip props 透传给 tooltip，文案经函数形态求值", () => {
    const wrapper = mountButton({
      code: "detail",
      tooltip: { content: () => "行详情", props: { placement: "bottom" } }
    });

    expect(wrapper.find(".stub-tooltip").attributes("data-content")).toBe(
      "行详情"
    );
  });

  it("下拉内按钮：挂动作类，危险动作另挂语义类，无图标补等宽占位", () => {
    const withIcon = mountButton(
      {
        code: "delete",
        text: "删除",
        props: { type: "danger", icon: { name: "Icon" } }
      },
      { isSubButton: true }
    );
    const classes = withIcon.find("button").classes();
    expect(classes).toContain("re-plus-more-action");
    expect(classes).toContain("is-danger");
    expect(
      withIcon.find(".re-plus-more-action__icon-placeholder").exists()
    ).toBe(false);

    const withoutIcon = mountButton(
      { code: "copy", text: "复制", props: { icon: undefined } },
      { isSubButton: true }
    );
    expect(
      withoutIcon.find(".re-plus-more-action__icon-placeholder").exists()
    ).toBe(true);
    expect(withoutIcon.find("button").classes()).not.toContain("is-danger");
  });

  it("普通按钮（非下拉内）不挂动作类", () => {
    const wrapper = mountButton({ code: "edit", text: "编辑" });

    expect(wrapper.find("button").classes()).not.toContain(
      "re-plus-more-action"
    );
  });
});
