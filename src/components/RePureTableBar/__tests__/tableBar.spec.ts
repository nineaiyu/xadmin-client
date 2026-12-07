import {
  ROUTE_PATH,
  readStoredPrefs,
  resetTableBarMocks,
  seedPrefs,
  tableBarEnv
} from "./tableBarMocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { h, nextTick, reactive } from "vue";
import {
  changeHidden,
  changeLabels,
  columnLabels,
  createTableRef,
  defaultColumns,
  mountTableBar,
  scopeHidden,
  unmountTableBars
} from "./tableBarHarness";
import { SAVE_DEBOUNCE_MS } from "../src/tablePrefsStorage";

afterEach(() => {
  unmountTableBars();
  resetTableBarMocks();
});

describe("RePureTableBar 首帧契约", () => {
  it("挂载即发一次 change：列为深拷贝、密度 default、带表格时 renderClass 为空", async () => {
    const columns = defaultColumns();
    const bar = await mountTableBar({ columns });

    expect(bar.changes()).toHaveLength(1);
    const payload = bar.changes()[0][0];
    expect(payload).toMatchObject({ size: "default", renderClass: "" });
    expect(payload.dynamicColumns).toEqual(columns);
    expect(payload.dynamicColumns[0]).not.toBe(columns[0]);
  });

  it("容器类名的归属：带表格时落在本组件根容器，不带表格时经 change 交给父级", async () => {
    const withTable = await mountTableBar();
    expect(withTable.rootClassList()).toContain("w-99/100");
    expect(withTable.rootClassList()).toContain("mt-2");
    expect(withTable.lastChange()?.renderClass).toBe("");

    const bare = await mountTableBar({ table: false });
    expect(bare.rootClassList()).toEqual([]);
    expect(bare.lastChange()?.renderClass).toContain("w-99/100");
    expect(bare.lastChange()?.renderClass).toContain("mt-2");
  });

  it("标题：缺省回落词条「列表」，title prop 透传，#title 插槽优先", async () => {
    const fallback = await mountTableBar();
    expect(fallback.wrapper.find("p.font-semibold").text()).toBe("列表");

    await fallback.wrapper.setProps({ title: "用户管理" });
    expect(fallback.wrapper.find("p.font-semibold").text()).toBe("用户管理");

    const slotted = await mountTableBar({
      slots: {
        title: () => h("span", { class: "stub-title" }, "自定义标题")
      }
    });
    expect(slotted.wrapper.find(".stub-title").text()).toBe("自定义标题");
    expect(slotted.wrapper.find("p.font-semibold").exists()).toBe(false);
  });

  it("#buttons 插槽渲染在 table-bar-buttons 容器内，未提供时不渲染容器", async () => {
    const bare = await mountTableBar();
    expect(
      bare.wrapper.find('[data-testid="table-bar-buttons"]').exists()
    ).toBe(false);

    const bar = await mountTableBar({
      slots: {
        buttons: () => h("button", { class: "stub-extra" }, "导入")
      }
    });
    expect(
      bar.wrapper.find('[data-testid="table-bar-buttons"] .stub-extra').text()
    ).toBe("导入");
  });

  it("默认插槽（表格）收到 size 与 dynamicColumns，并随列变化更新", async () => {
    const bar = await mountTableBar();
    expect(bar.tableScopes.at(-1)?.size).toBe("default");
    expect(columnLabels(bar.tableScopes.at(-1)?.dynamicColumns ?? [])).toEqual([
      "名称",
      "状态",
      "备注"
    ]);

    await bar.columnCheckbox("状态").trigger("click");
    expect(scopeHidden(bar.tableScopes.at(-1))).toEqual([false, true, false]);
  });
});

describe("RePureTableBar 偏好恢复", () => {
  it("已存偏好首帧生效：列序、隐藏列、密度；勾选态为半选", async () => {
    seedPrefs({
      hidden: ["状态"],
      order: ["备注", "名称", "状态"],
      size: "small"
    });
    const bar = await mountTableBar();

    const payload = bar.changes()[0][0];
    expect(changeLabels(payload)).toEqual(["备注", "名称", "状态"]);
    expect(changeHidden(payload)).toEqual([false, false, true]);
    expect(payload.size).toBe("small");

    const all = bar.checkboxInputs()[0];
    expect(all.element.checked).toBe(false);
    expect(all.element.indeterminate).toBe(true);
    expect(bar.columnCheckbox("名称").element.checked).toBe(true);
    expect(bar.columnCheckbox("状态").element.checked).toBe(false);
    expect(bar.columnCheckbox("备注").element.checked).toBe(true);
  });

  it("已存列序不波及无 label 的列：框架注入的选择列仍排在队首", async () => {
    seedPrefs({ order: ["备注", "名称", "状态"] });
    const bar = await mountTableBar({
      columns: [{ type: "selection", fixed: "left" }, ...defaultColumns()]
    });

    expect(
      bar.changes()[0][0].dynamicColumns.map(col => col.label ?? col.type)
    ).toEqual(["selection", "备注", "名称", "状态"]);
  });

  it("面板行序跟随元数据原始顺序，不随已存列序", async () => {
    seedPrefs({ order: ["备注", "名称", "状态"] });
    const bar = await mountTableBar();

    expect(bar.columnCheckbox("名称").exists()).toBe(true);
    expect(
      bar
        .checkboxInputs()
        .slice(1)
        .map(box => box.element.value)
    ).toEqual(["名称", "状态", "备注"]);
  });

  it("未手动切换密度的页面跟随全局界面密度，已存页面密度优先", async () => {
    const follower = await mountTableBar({ uiSize: "small" });
    expect(follower.lastChange()?.size).toBe("small");

    seedPrefs({ size: "large" });
    const own = await mountTableBar({ uiSize: "small" });
    expect(own.lastChange()?.size).toBe("large");
  });

  it("列集合就地变化（元数据重装）后按新列重置、再发 change，且不写持久化", async () => {
    seedPrefs({ hidden: ["状态"] });
    // 与列表页一致：经响应式数组就地增删
    const columns = reactive(defaultColumns());
    const bar = await mountTableBar({ columns });
    const before = bar.changes().length;

    columns.push({ label: "角色", prop: "role" });
    await nextTick();

    expect(bar.changes()).toHaveLength(before + 1);
    expect(changeLabels(bar.lastChange())).toEqual([
      "名称",
      "状态",
      "备注",
      "角色"
    ]);
    expect(changeHidden(bar.lastChange())).toEqual([false, true, false, false]);
    expect(readStoredPrefs()[ROUTE_PATH]).toEqual({ hidden: ["状态"] });
    expect(tableBarEnv().setSiteConfig).not.toHaveBeenCalled();
  });

  it("columns 被整体替换为新数组时不触发重置（列变化侦测只绑定挂载时的数组）", async () => {
    const bar = await mountTableBar();
    const before = bar.changes().length;

    await bar.wrapper.setProps({ columns: reactive([{ label: "新列" }]) });
    await nextTick();

    expect(bar.changes()).toHaveLength(before);
    expect(changeLabels(bar.lastChange())).toEqual(["名称", "状态", "备注"]);
  });
});

describe("RePureTableBar 展开 / 折叠", () => {
  it("未传 tableRef 时不渲染展开图标；传入后按其 size 决定是否渲染", async () => {
    const withoutRef = await mountTableBar();
    expect(withoutRef.byLabel("折叠").exists()).toBe(false);
    expect(withoutRef.byLabel("展开").exists()).toBe(false);

    const sizeless = await mountTableBar({
      props: {
        tableRef: { size: undefined, data: [], toggleRowExpansion: vi.fn() }
      }
    });
    expect(sizeless.byLabel("折叠").exists()).toBe(false);
  });

  it("点击在折叠 / 展开间切换，并对全部树形行递归调用 toggleRowExpansion", async () => {
    const table = createTableRef();
    const bar = await mountTableBar({ props: { tableRef: table.ref } });
    expect(bar.byLabel("折叠").exists()).toBe(true);

    await bar.byLabel("折叠").trigger("click");
    expect(table.calls).toEqual([
      ["a", false],
      ["a-1", false],
      ["a-1-1", false],
      ["b", false]
    ]);
    expect(bar.byLabel("展开").exists()).toBe(true);

    await bar.byLabel("展开").trigger("click");
    expect(table.calls.slice(4)).toEqual([
      ["a", true],
      ["a-1", true],
      ["a-1-1", true],
      ["b", true]
    ]);
    expect(bar.byLabel("折叠").exists()).toBe(true);
  });

  it("键盘 Enter / Space 与点击同路径", async () => {
    const table = createTableRef();
    const bar = await mountTableBar({ props: { tableRef: table.ref } });

    await bar.byLabel("折叠").trigger("keydown", { key: "Enter" });
    expect(table.calls).toHaveLength(4);
    await bar.byLabel("展开").trigger("keydown", { key: " " });
    expect(table.calls).toHaveLength(8);
  });

  it("isExpandAll=false：初始为展开态，首次点击折叠全部", async () => {
    const table = createTableRef();
    const bar = await mountTableBar({
      props: { tableRef: table.ref, isExpandAll: false }
    });

    expect(bar.byLabel("展开").exists()).toBe(true);
    await bar.byLabel("展开").trigger("click");
    expect(table.calls.map(([id]) => id)).toEqual(["a", "a-1", "a-1-1", "b"]);
    expect(bar.byLabel("折叠").exists()).toBe(true);
  });
});

describe("RePureTableBar 刷新", () => {
  it("点击发 refresh；未回传请求状态时走 500ms 兜底动画", async () => {
    vi.useFakeTimers();
    try {
      const bar = await mountTableBar();
      const refresh = bar.byLabel("刷新");

      await refresh.trigger("click");
      expect(bar.wrapper.emitted("refresh")).toHaveLength(1);
      expect(refresh.classes()).toContain("animate-spin");

      await vi.advanceTimersByTimeAsync(499);
      expect(refresh.classes()).toContain("animate-spin");
      await vi.advanceTimersByTimeAsync(1);
      expect(refresh.classes()).not.toContain("animate-spin");
    } finally {
      vi.useRealTimers();
    }
  });

  it("父级回传 refreshLoading 时动画完全跟随父级，不走兜底", async () => {
    const bar = await mountTableBar({ props: { refreshLoading: false } });
    const refresh = bar.byLabel("刷新");

    await refresh.trigger("click");
    expect(bar.wrapper.emitted("refresh")).toHaveLength(1);
    expect(refresh.classes()).not.toContain("animate-spin");

    await bar.wrapper.setProps({ refreshLoading: true });
    expect(refresh.classes()).toContain("animate-spin");
    await bar.wrapper.setProps({ refreshLoading: false });
    expect(refresh.classes()).not.toContain("animate-spin");
  });

  it("键盘 Enter / Space 与点击同路径", async () => {
    const bar = await mountTableBar();
    await bar.byLabel("刷新").trigger("keydown", { key: "Enter" });
    await bar.byLabel("刷新").trigger("keydown", { key: " " });
    expect(bar.wrapper.emitted("refresh")).toHaveLength(2);
  });
});

describe("RePureTableBar 全屏", () => {
  it("点击切换并发 fullscreen 事件，图标可访问名随之切换", async () => {
    const bar = await mountTableBar();

    await bar.byLabel("全屏").trigger("click");
    expect(bar.wrapper.emitted("fullscreen")).toEqual([[true]]);
    expect(bar.byLabel("退出全屏").exists()).toBe(true);
    expect(bar.byLabel("全屏").exists()).toBe(false);

    await bar.byLabel("退出全屏").trigger("click");
    expect(bar.wrapper.emitted("fullscreen")).toEqual([[true], [false]]);
    expect(bar.byLabel("全屏").exists()).toBe(true);
  });

  it("键盘 Enter / Space 与点击同路径", async () => {
    const bar = await mountTableBar();
    await bar.byLabel("全屏").trigger("keydown", { key: "Enter" });
    await bar.byLabel("退出全屏").trigger("keydown", { key: " " });
    expect(bar.wrapper.emitted("fullscreen")).toEqual([[true], [false]]);
  });

  it("带表格：全屏类名落在本组件根容器，change 的 renderClass 保持为空", async () => {
    const bar = await mountTableBar();
    expect(bar.rootClassList()).toContain("mt-2");

    await bar.byLabel("全屏").trigger("click");
    expect(bar.rootClassList()).toContain("re-plus-table-card--fullscreen");
    expect(bar.rootClassList()).toContain("fixed");
    expect(bar.rootClassList()).not.toContain("mt-2");
    expect(bar.lastChange()?.renderClass).toBe("");

    await bar.byLabel("退出全屏").trigger("click");
    expect(bar.rootClassList()).not.toContain("re-plus-table-card--fullscreen");
    expect(bar.rootClassList()).toContain("mt-2");
  });

  it("不带表格：全屏类名不在本组件根容器，经 change 交给父级装配", async () => {
    const bar = await mountTableBar({ table: false });
    expect(bar.rootClassList()).toEqual([]);

    await bar.byLabel("全屏").trigger("click");
    expect(bar.rootClassList()).toEqual([]);
    expect(bar.lastChange()?.renderClass).toContain(
      "re-plus-table-card--fullscreen"
    );

    await bar.byLabel("退出全屏").trigger("click");
    expect(bar.lastChange()?.renderClass).toContain("mt-2");
  });
});

describe("RePureTableBar 密度", () => {
  it("下拉为点击触发，三项依次为宽松 / 默认 / 紧凑，当前密度项高亮", async () => {
    const bar = await mountTableBar();
    expect(bar.wrapper.find(".stub-dropdown").attributes("data-trigger")).toBe(
      "click"
    );
    expect(bar.densityItems().map(item => item.text())).toEqual([
      "宽松",
      "默认",
      "紧凑"
    ]);
    expect(bar.densityItems()[1].attributes("style")).toContain("background");
    expect(bar.densityItems()[0].attributes("style")).not.toContain(
      "background"
    );
  });

  it("选中后写 size、经 change 与默认插槽通知父级，并持久化", async () => {
    const bar = await mountTableBar();

    await bar.densityItems()[2].trigger("click");
    expect(bar.lastChange()?.size).toBe("small");
    expect(bar.tableScopes.at(-1)?.size).toBe("small");
    expect(readStoredPrefs()[ROUTE_PATH]).toEqual({
      size: "small",
      hidden: [],
      order: ["名称", "状态", "备注"]
    });
    expect(bar.densityItems()[2].attributes("style")).toContain("background");
  });

  it("已存密度的对应项高亮", async () => {
    seedPrefs({ size: "large" });
    const bar = await mountTableBar();
    expect(bar.densityItems()[0].attributes("style")).toContain("background");
    expect(bar.densityItems()[1].attributes("style")).not.toContain(
      "background"
    );
  });
});

describe("RePureTableBar 持久化时机", () => {
  it("挂载不写本地存储、不发远端 PATCH", async () => {
    await mountTableBar();
    expect(readStoredPrefs()).toEqual({});
    expect(tableBarEnv().setSiteConfig).not.toHaveBeenCalled();
  });

  it("用户操作后本地即写；远端按防抖窗口合并为一次 PATCH", async () => {
    vi.useFakeTimers();
    try {
      const bar = await mountTableBar();
      const setSiteConfig = tableBarEnv().setSiteConfig;

      await bar.columnCheckbox("状态").trigger("click");
      expect(readStoredPrefs()[ROUTE_PATH].hidden).toEqual(["状态"]);
      expect(setSiteConfig).not.toHaveBeenCalled();

      await bar.columnCheckbox("备注").trigger("click");
      await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS - 1);
      expect(setSiteConfig).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(setSiteConfig).toHaveBeenCalledTimes(1);
      expect(setSiteConfig).toHaveBeenCalledWith({
        TablePrefs: {
          [ROUTE_PATH]: {
            size: "default",
            hidden: ["状态", "备注"],
            order: ["名称", "状态", "备注"]
          }
        }
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("写入后同步站点配置 store（主题保存不会用旧值回滚表格偏好）", async () => {
    const bar = await mountTableBar();
    await bar.columnCheckbox("状态").trigger("click");

    expect(tableBarEnv().siteConfig.config).toEqual({
      TablePrefs: {
        [ROUTE_PATH]: {
          size: "default",
          hidden: ["状态"],
          order: ["名称", "状态", "备注"]
        }
      }
    });
  });

  it("卸载时补发尚未到期的远端 PATCH", async () => {
    vi.useFakeTimers();
    try {
      const bar = await mountTableBar();
      await bar.columnCheckbox("状态").trigger("click");
      expect(tableBarEnv().setSiteConfig).not.toHaveBeenCalled();

      bar.wrapper.unmount();
      expect(tableBarEnv().setSiteConfig).toHaveBeenCalledTimes(1);
      await nextTick();
    } finally {
      vi.useRealTimers();
    }
  });
});
