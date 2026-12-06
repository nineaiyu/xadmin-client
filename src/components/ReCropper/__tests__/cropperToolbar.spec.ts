// 必须位于首行：先登记环境替身，再加载夹具与组件
import "./cropperMocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import {
  icon,
  iconNames,
  mountCropper,
  unmountCropper
} from "./cropperHarness";
import { cropperEnv } from "./cropperMocks";
import { StubUpload } from "./cropperStubs";

afterEach(() => {
  unmountCropper();
});

/** 工具栏图标顺序 → 可访问名（即悬浮提示文案） */
const TOOLBAR: Array<[name: string, label: string]> = [
  ["upload", "上传"],
  ["download", "下载"],
  ["change", "圆形矩形裁剪"],
  ["reload", "重置"],
  ["arrow-up", "上移（可长按）"],
  ["arrow-down", "下移（可长按）"],
  ["arrow-left", "左移（可长按）"],
  ["arrow-right", "右移（可长按）"],
  ["arrow-h", "水平翻转"],
  ["arrow-v", "垂直翻转"],
  ["rotate-left", "逆时针旋转"],
  ["rotate-right", "顺时针旋转"],
  ["search-plus", "放大（可长按）"],
  ["search-minus", "缩小（可长按）"]
];

describe("ReCropper 工具栏", () => {
  it("容器：定宽换行、两端对齐；十四个图标按固定顺序排列", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();
    const container = menu.find("div");

    expect(container.classes()).toEqual(
      expect.arrayContaining(["flex", "flex-wrap", "w-15", "justify-between"])
    );
    expect(iconNames(menu)).toEqual(TOOLBAR.map(([name]) => name));
  });

  it("每个图标：统一尺寸与手型、可聚焦的按钮语义、可访问名与提示一致", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();
    const nodes = menu.findAll("[data-icon]");

    for (const node of nodes) {
      expect(node.classes()).toContain("size-7.5");
      expect(node.classes()).toContain("cursor-pointer");
      expect(node.attributes("role")).toBe("button");
      expect(node.attributes("tabindex")).toBe("0");
      expect(node.attributes("aria-label")).toBe(node.attributes("data-tippy"));
    }
    expect(nodes.map(node => node.attributes("aria-label"))).toEqual(
      TOOLBAR.map(([, label]) => label)
    );
  });

  it("提示左右交替对齐", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();

    expect(
      menu.findAll("[data-icon]").map(node => node.attributes("data-placement"))
    ).toEqual(
      TOOLBAR.map((_, index) =>
        index % 2 === 0 ? "left-start" : "right-start"
      )
    );
  });

  it("重置 → 引擎 reset", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();

    await icon(menu, "reload").trigger("click");

    expect(bar.engine().argsOf("reset")).toEqual([[]]);
  });

  it("四向移动各 10px", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();

    for (const name of [
      "arrow-up",
      "arrow-down",
      "arrow-left",
      "arrow-right"
    ]) {
      await icon(menu, name).trigger("pointerdown");
      await bar.tick();
      await icon(menu, name).trigger("pointerup");
    }

    expect(bar.engine().argsOf("move")).toEqual([
      [0, -10],
      [0, 10],
      [-10, 0],
      [10, 0]
    ]);
  });

  it("长按：按下即触发一次，此后每 100ms 重复，抬起即停", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();
    const up = icon(menu, "arrow-up");
    const moves = () => bar.engine().argsOf("move").length;

    await up.trigger("pointerdown");
    expect(moves()).toBe(0);
    await bar.tick();
    expect(moves()).toBe(1);
    await bar.tick(100);
    expect(moves()).toBe(2);
    await bar.tick(200);
    expect(moves()).toBe(4);

    await up.trigger("pointerup");
    await bar.tick(500);
    expect(moves()).toBe(4);
  });

  it("离开图标即停止长按（拖出后不再重复）", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();
    const down = icon(menu, "arrow-down");
    const moves = () => bar.engine().argsOf("move").length;

    await down.trigger("pointerdown");
    await bar.tick();
    await down.trigger("pointerleave");
    await bar.tick(300);

    expect(moves()).toBe(1);
  });

  it("缩放：放大 +0.1、缩小 -0.1，均可长按", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();

    await icon(menu, "search-plus").trigger("pointerdown");
    await bar.tick();
    await icon(menu, "search-plus").trigger("pointerup");
    await icon(menu, "search-minus").trigger("pointerdown");
    await bar.tick();
    await bar.tick(100);
    await icon(menu, "search-minus").trigger("pointerup");

    expect(bar.engine().argsOf("zoom")).toEqual([[0.1], [-0.1], [-0.1]]);
  });

  it("水平翻转在 -1 / 1 间切换，与垂直翻转互不影响", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();

    await icon(menu, "arrow-h").trigger("click");
    await icon(menu, "arrow-h").trigger("click");
    await icon(menu, "arrow-v").trigger("click");
    await icon(menu, "arrow-h").trigger("click");

    expect(bar.engine().argsOf("scaleX")).toEqual([[-1], [1], [-1]]);
    expect(bar.engine().argsOf("scaleY")).toEqual([[-1]]);
  });

  it("旋转：逆时针 -45°、顺时针 +45°", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();

    await icon(menu, "rotate-left").trigger("click");
    await icon(menu, "rotate-right").trigger("click");

    expect(bar.engine().argsOf("rotate")).toEqual([[-45], [45]]);
  });

  it("圆形切换：根容器标记同步，并立即按新形态重新产出", async () => {
    const bar = await mountCropper();
    await bar.ready();
    const menu = await bar.openMenu();
    const sizes = () => bar.cropEvents().map(([payload]) => payload.blob.size);
    const RECT = "crop".length;
    const ROUND = "rounded".length;

    await icon(menu, "change").trigger("click");
    await bar.tick();
    expect(bar.root().classes()).toContain("re-circled");
    expect(sizes()).toEqual([RECT, ROUND]);

    await icon(menu, "change").trigger("click");
    await bar.tick();
    expect(bar.root().classes()).not.toContain("re-circled");
    expect(sizes()).toEqual([RECT, ROUND, RECT]);
  });

  it("初始即为圆形时，首次切换即切回矩形", async () => {
    const bar = await mountCropper({ props: { circled: true } });
    const menu = await bar.openMenu();

    await icon(menu, "change").trigger("click");

    expect(bar.root().classes()).not.toContain("re-circled");
  });

  it("下载：以最新一帧裁剪结果导出 cropping.png", async () => {
    const bar = await mountCropper();
    await bar.ready();
    bar.engine().emit("crop");
    await bar.tick(80);
    const menu = await bar.openMenu();

    await icon(menu, "download").trigger("click");

    expect(cropperEnv().downloadByBase64).toHaveBeenCalledOnce();
    expect(cropperEnv().downloadByBase64).toHaveBeenCalledWith(
      bar.lastCrop()?.base64,
      "cropping.png"
    );
  });

  it("键盘 Enter / Space 与点击同路径；其它按键不触发", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();
    const flip = icon(menu, "arrow-h");

    await flip.trigger("keydown", { key: "Enter" });
    await flip.trigger("keydown", { key: " " });
    await flip.trigger("keydown", { key: "a" });

    expect(bar.engine().argsOf("scaleX")).toEqual([[-1], [1]]);
  });

  it("上传：限定图片、不展示文件列表、before-upload 返回 false 阻止自动上传", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();
    const upload = menu.findComponent(StubUpload);

    expect(upload.attributes("data-accept")).toBe("image/*");
    expect(upload.attributes("data-show-file-list")).toBe("false");
    expect(
      upload.props("beforeUpload")(
        new File(["img"], "a.png", { type: "image/png" })
      )
    ).toBe(false);
  });

  it("上传入口的键盘激活：向外层上传触发区派发点击以打开文件选择", async () => {
    const bar = await mountCropper();
    const menu = await bar.openMenu();
    const onClick = vi.fn();
    menu.find(".el-upload").element.addEventListener("click", onClick);

    await icon(menu, "upload").trigger("keydown", { key: "Enter" });
    await icon(menu, "upload").trigger("keydown", { key: " " });
    await icon(menu, "upload").trigger("keydown", { key: "a" });

    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("上传换图：读图期间整块卸载，读成 data URL 后换源并在新图片元素上重建裁剪器", async () => {
    const bar = await mountCropper();
    await bar.ready();
    const menu = await bar.openMenu();
    const beforeUpload = menu.findComponent(StubUpload).props("beforeUpload");
    const file = new File(["img"], "new.png", { type: "image/png" });

    expect(beforeUpload(file)).toBe(false);
    await nextTick();
    expect(bar.root().exists()).toBe(false);

    await bar.tick();
    expect(bar.img().attributes("src")).toMatch(/^data:image\/png;base64,/);
    expect(bar.engines()).toHaveLength(2);
    expect(bar.engines()[0].argsOf("destroy")).toHaveLength(1);
    expect(bar.engine().element).toBe(bar.img().element);
  });

  it("换图后新引擎就绪：再次产出并发出 readied（载荷为新实例）", async () => {
    const bar = await mountCropper();
    await bar.ready();
    await bar.tick(400);
    const menu = await bar.openMenu();
    menu.findComponent(StubUpload).props("beforeUpload")(
      new File(["img"], "new.png", { type: "image/png" })
    );
    await bar.tick();

    await bar.ready();
    await bar.tick(400);

    expect(bar.cropEvents()).toHaveLength(2);
    expect(bar.wrapper.emitted("readied")).toEqual([
      [bar.engines()[0]],
      [bar.engines()[1]]
    ]);
  });
});
