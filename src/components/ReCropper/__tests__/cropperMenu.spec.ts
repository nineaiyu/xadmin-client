// 必须位于首行：先登记环境替身，再加载夹具与组件
import "./cropperMocks";
import { afterEach, describe, expect, it } from "vitest";
import { anchorOf, mountCropper, unmountCropper } from "./cropperHarness";
import { cropperEnv } from "./cropperMocks";

afterEach(() => {
  unmountCropper();
});

describe("ReCropper 右键菜单", () => {
  it("右键：阻止默认菜单，以根容器为锚点创建工具栏浮层并立即展示", async () => {
    const bar = await mountCropper();
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true
    });
    bar.root().element.dispatchEvent(event);
    await bar.tick();

    expect(event.defaultPrevented).toBe(true);
    expect(bar.menus()).toHaveLength(1);
    expect(anchorOf(bar.menus()[0])).toBe(bar.root().element);
    expect(bar.menus()[0].props.content).toBeTypeOf("object");
    expect(bar.menus()[0].show).toHaveBeenCalledOnce();
  });

  it("浮层口径：手动触发、可交互、无箭头、浅色主题、挂到父节点、右下对齐", async () => {
    const bar = await mountCropper();
    await bar.openMenu();

    expect(bar.menus()[0].props).toMatchObject({
      arrow: false,
      theme: "light",
      trigger: "manual",
      interactive: true,
      appendTo: "parent",
      placement: "bottom-end"
    });
  });

  it("浮层定位跟随鼠标点：以点击坐标为零尺寸矩形的参考区域", async () => {
    const bar = await mountCropper();
    await bar.openMenu(120, 240);
    const handle = bar.menus()[0];
    const rect = (handle.props.getReferenceClientRect as () => DOMRect)();

    expect(handle.setProps).toHaveBeenCalledWith({
      getReferenceClientRect: expect.any(Function)
    });
    expect(rect).toEqual({
      width: 0,
      height: 0,
      top: 240,
      bottom: 240,
      left: 120,
      right: 120
    });
  });

  it("点击裁剪区关闭菜单（缺省开启）：根容器的 click 销毁当前菜单", async () => {
    const bar = await mountCropper();
    await bar.openMenu();

    await bar.root().trigger("click");

    expect(bar.menus()[0].destroy).toHaveBeenCalledOnce();
  });

  it("再次右键：先回收上一份菜单再新建；关闭监听只注册一次并持有首份菜单的销毁器", async () => {
    const bar = await mountCropper();
    await bar.openMenu();
    await bar.openMenu();
    const [first, second] = bar.menus();

    // 监听在首次右键时注册，持有的销毁器不会随菜单更换：后续菜单的收起由
    // 浮层自身的「点击外部隐藏」承担（hideOnClick 缺省开启）
    expect(first.destroy).toHaveBeenCalledOnce();
    await bar.root().trigger("click");
    expect(first.destroy).toHaveBeenCalledTimes(2);
    expect(second.destroy).not.toHaveBeenCalled();
  });

  it("isClose=false：不注册点击关闭", async () => {
    const bar = await mountCropper({ props: { isClose: false } });
    await bar.openMenu();

    await bar.root().trigger("click");

    expect(bar.menus()[0].destroy).not.toHaveBeenCalled();
  });

  it("浮层 show 后仍不可见：不注册点击关闭", async () => {
    cropperEnv().tippy.visibleOnShow = false;
    const bar = await mountCropper();
    await bar.openMenu();

    await bar.root().trigger("click");

    expect(bar.menus()[0].destroy).not.toHaveBeenCalled();
  });

  it("卸载：销毁当前菜单", async () => {
    const bar = await mountCropper();
    await bar.openMenu();

    bar.wrapper.unmount();

    expect(bar.menus()[0].destroy).toHaveBeenCalledOnce();
  });
});
