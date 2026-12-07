// 必须位于首行：先登记环境替身，再加载夹具与组件
import "./cropperMocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ERR_SRC, SRC, mountCropper, unmountCropper } from "./cropperHarness";
import { defaultOptions } from "../src/utils";

afterEach(() => {
  unmountCropper();
});

describe("ReCropper 根容器与图片", () => {
  it("根容器：合并透传 class 与圆形态标记，高度归一为像素行高", async () => {
    const bar = await mountCropper({
      attrs: { class: "extra" },
      props: { height: 480, circled: true }
    });
    const root = bar.root();

    expect(root.classes()).toEqual(["extra", "re-circled"]);
    expect(root.element.style.height).toBe("480px");
  });

  it("缺省非圆形；高度带 px 单位时原样归一", async () => {
    const bar = await mountCropper();
    expect(bar.root().classes()).not.toContain("re-circled");
    expect(bar.root().element.style.height).toBe("360px");
  });

  it("图片：未就绪时隐藏，源 / 兜底图 / alt / 跨域取自 props", async () => {
    const bar = await mountCropper({
      props: { alt: "头像", crossorigin: "use-credentials" }
    });
    const img = bar.img();

    expect(img.attributes("src")).toBe(SRC);
    expect(img.attributes("alt")).toBe("头像");
    expect(img.attributes("crossorigin")).toBe("use-credentials");
    expect(img.isVisible()).toBe(false);
    expect(bar.props().errSrc).toBe(ERR_SRC);
  });

  it("图片样式：高度 + 最大宽度，叠加调用方的 imageStyle", async () => {
    const bar = await mountCropper({
      props: {
        height: "200px",
        imageStyle: { maxWidth: "50%", objectFit: "cover" }
      }
    });
    const style = bar.img().element.style;

    expect(style.height).toBe("200px");
    expect(style.maxWidth).toBe("50%");
    expect(style.objectFit).toBe("cover");
    // 调用方覆盖优先：maxWidth 不再是缺省的 100%
    expect(bar.root().element.style.height).toBe("200px");
  });
});

describe("ReCropper 裁剪引擎生命周期", () => {
  it("挂载即以图片元素初始化：默认参数 + 组件 options 浅覆盖，四个事件回调就位", async () => {
    const bar = await mountCropper({
      props: { options: { viewMode: 2, dragMode: "move" } }
    });
    const engine = bar.engine();

    expect(bar.engines()).toHaveLength(1);
    expect(engine.element).toBe(bar.img().element);
    expect(engine.options).toMatchObject({
      ...defaultOptions,
      viewMode: 2,
      dragMode: "move"
    });
    for (const name of ["ready", "crop", "zoom", "cropmove"]) {
      expect(engine.options[name]).toBeTypeOf("function");
    }
  });

  it("就绪：图片显示、立即产出首帧，400ms 后发出 readied（载荷为引擎实例）", async () => {
    const bar = await mountCropper();
    await bar.ready();

    expect(bar.img().isVisible()).toBe(true);
    expect(bar.cropEvents()).toHaveLength(1);
    expect(bar.wrapper.emitted("readied")).toBeUndefined();

    await bar.tick(399);
    expect(bar.wrapper.emitted("readied")).toBeUndefined();

    await bar.tick(1);
    expect(bar.wrapper.emitted("readied")).toEqual([[bar.engine()]]);
  });

  it("组件 options 里的同名回调覆盖内建回调（浅覆盖，options 排在最后）", async () => {
    const ready = vi.fn();
    const bar = await mountCropper({ props: { options: { ready } } });

    bar.engine().emit("ready");
    await bar.tick(400);

    expect(ready).toHaveBeenCalledOnce();
    // 内建的 ready 已被替换：不置就绪、不产出首帧、不发 readied
    expect(bar.img().isVisible()).toBe(false);
    expect(bar.cropEvents()).toEqual([]);
    expect(bar.wrapper.emitted("readied")).toBeUndefined();
  });

  it("挂载后变更 src / circled 不生效（一次性取值，换图走上传或加载失败兜底）", async () => {
    const bar = await mountCropper({ props: { circled: false } });

    await bar.wrapper.setProps({ src: "another.png", circled: true });

    expect(bar.img().attributes("src")).toBe(SRC);
    expect(bar.root().classes()).not.toContain("re-circled");
  });

  it("容器尺寸变化：引擎 reset（尺寸观察绑定根容器）", async () => {
    const bar = await mountCropper();
    await bar.resize();

    expect(bar.engine().argsOf("reset")).toHaveLength(1);
  });

  it("图片加载失败：换兜底图、销毁引擎、400ms 后重建；连续失败最多重建两次", async () => {
    const bar = await mountCropper();

    await bar.img().trigger("error");
    expect(bar.img().attributes("src")).toBe(ERR_SRC);
    expect(bar.engine().argsOf("destroy")).toHaveLength(1);
    expect(bar.engines()).toHaveLength(1);

    await bar.tick(400);
    expect(bar.engines()).toHaveLength(2);

    await bar.img().trigger("error");
    await bar.tick(400);
    expect(bar.engines()).toHaveLength(3);

    await bar.img().trigger("error");
    await bar.tick(400);
    expect(bar.engines()).toHaveLength(3);
  });

  it("重建前销毁旧实例（旧容器与全局监听不残留）", async () => {
    const bar = await mountCropper();

    await bar.img().trigger("error");
    await bar.tick(400);

    expect(bar.engines()[0].argsOf("destroy")).toHaveLength(2);
    expect(bar.engine().element).toBe(bar.img().element);
  });

  it("卸载：销毁引擎与菜单、清空裁剪结果", async () => {
    const bar = await mountCropper();
    await bar.ready();
    await bar.openMenu();

    bar.wrapper.unmount();

    expect(bar.engine().argsOf("destroy")).toHaveLength(1);
    expect(bar.menus()[0].destroy).toHaveBeenCalledOnce();
  });
});
