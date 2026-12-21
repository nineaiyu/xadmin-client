import { describe, expect, it, vi } from "vitest";
import { computed, defineComponent, nextTick, ref, shallowRef } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import type { GlobalSearchGroup } from "@/api/system/search";
import { createNavController, globalItemMeta } from "../commandPaletteNav";
import type { optionsItem } from "../types";

const Blank = defineComponent({ render: () => null });

const menuItem = (path: string): optionsItem => ({
  path,
  type: "history",
  meta: { title: path }
});

const group = (key: string, pks: string[]): GlobalSearchGroup => ({
  key,
  label: key,
  route: `/${key}`,
  total: pks.length,
  items: pks.map(pk => ({ pk, text: `${key}-${pk}`, meta: {} }))
});

/** 装配导航控制器：无关键字时 2 个快捷动作 + 2 条历史；有关键字时 2 条菜单结果 + 2 个全局分组 + 问 AI */
function setup({
  askAi = true,
  commands = [
    { id: "cmd:theme", title: "主题" },
    { id: "cmd:setting", title: "设置", route: "/setting" }
  ]
}: {
  askAi?: boolean;
  commands?: { id: string; title: string; route?: string }[];
} = {}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:pathMatch(.*)*", component: Blank }]
  });
  const push = vi.spyOn(router, "push").mockResolvedValue(undefined);
  const keyword = ref("");
  const resultOptions = shallowRef<optionsItem[]>([
    menuItem("/system/user"),
    menuItem("/system/role")
  ]);
  const historyOptions = shallowRef<optionsItem[]>([
    menuItem("/welcome"),
    menuItem("/system/menu")
  ]);
  const userGroup = group("user", ["1", "2"]);
  const globalGroups = shallowRef<GlobalSearchGroup[]>([
    userGroup,
    group("role", ["9"])
  ]);
  const activePath = ref("");
  const historyPath = ref("");
  const calls = {
    scrollTo: vi.fn(),
    goGlobalResult: vi.fn(),
    runAskAi: vi.fn(),
    saveHistory: vi.fn(),
    updateHistory: vi.fn(),
    handleClose: vi.fn(),
    runQuickAction: vi.fn()
  };
  const nav = createNavController({
    router,
    commandItems: computed(() => commands),
    keyword,
    resultOptions,
    historyOptions,
    globalGroups,
    activePath,
    historyPath,
    askAiVisible: computed(() => askAi),
    ...calls
  });
  return {
    nav,
    keyword,
    resultOptions,
    historyOptions,
    globalGroups,
    activePath,
    historyPath,
    push,
    userGroup,
    ...calls
  };
}

/** 按 n 次「↓」后同步选中态 */
async function down(fixture: ReturnType<typeof setup>, times = 1) {
  for (let index = 0; index < times; index += 1) fixture.nav.handleDown();
  await nextTick();
  return fixture.nav.activeNav.value;
}

describe("命令面板导航：无关键字（快捷动作 + 历史）", () => {
  it("↓ 依次走过快捷动作与历史，到底后回到首项", async () => {
    const fixture = setup();

    expect(await down(fixture)).toBe("cmd:theme");
    expect(await down(fixture)).toBe("cmd:setting");
    expect(await down(fixture)).toBe("/welcome");
    expect(await down(fixture)).toBe("/system/menu");
    expect(await down(fixture)).toBe("cmd:theme");
  });

  it("↑ 从空指针落到末项", async () => {
    const fixture = setup();

    fixture.nav.handleUp();
    await nextTick();

    expect(fixture.nav.activeNav.value).toBe("/system/menu");
  });

  it("选中态同步到对应子列表：快捷动作进 commandActive，历史进 historyPath", async () => {
    const fixture = setup();

    await down(fixture);
    expect(fixture.nav.commandActive.value).toBe("cmd:theme");
    expect(fixture.nav.globalActive.value).toBe("");
    expect(fixture.nav.askAiActive.value).toBe("");
    expect(fixture.historyPath.value).toBe("");

    await down(fixture, 2);
    expect(fixture.nav.commandActive.value).toBe("");
    expect(fixture.historyPath.value).toBe("/welcome");
  });

  it("Enter 命中快捷动作：只执行动作，不跳路由、不关闭", async () => {
    const fixture = setup();
    await down(fixture);

    fixture.nav.handleEnter();

    expect(fixture.runQuickAction).toHaveBeenCalledWith("cmd:theme");
    expect(fixture.push).not.toHaveBeenCalled();
    expect(fixture.handleClose).not.toHaveBeenCalled();
  });

  it("Enter 命中历史：先刷新历史再跳路由并关闭面板", async () => {
    const fixture = setup();
    await down(fixture, 3);

    fixture.nav.handleEnter();

    expect(fixture.updateHistory).toHaveBeenCalledTimes(1);
    expect(fixture.saveHistory).not.toHaveBeenCalled();
    expect(fixture.push).toHaveBeenCalledWith("/welcome");
    expect(fixture.handleClose).toHaveBeenCalledTimes(1);
  });

  it("历史自动定位首项（仅设置 historyPath）后 Enter 命中当前高亮历史", async () => {
    const fixture = setup();
    fixture.historyPath.value = "/welcome";
    await nextTick();

    expect(fixture.nav.activeNav.value).toBe("/welcome");
    fixture.nav.handleEnter();

    expect(fixture.updateHistory).toHaveBeenCalledTimes(1);
    expect(fixture.push).toHaveBeenCalledWith("/welcome");
    expect(fixture.handleClose).toHaveBeenCalledTimes(1);
  });

  it("历史命中时按其在历史列表中的下标滚动；快捷动作不滚动", async () => {
    const fixture = setup();

    await down(fixture, 2);
    expect(fixture.scrollTo).not.toHaveBeenCalled();

    await down(fixture, 2);
    expect(fixture.scrollTo.mock.calls).toEqual([[0], [1]]);
  });
});

describe("命令面板导航：有关键字（菜单结果 + 全局搜索 + 问 AI）", () => {
  it("↓ 依次走过菜单结果、各组命中与问 AI，到底后回到首项", async () => {
    const fixture = setup();
    fixture.keyword.value = "张";

    expect(await down(fixture)).toBe("/system/user");
    expect(await down(fixture)).toBe("/system/role");
    expect(await down(fixture)).toBe("global:user:1");
    expect(await down(fixture, 2)).toBe("global:role:9");
    expect(await down(fixture)).toBe("ask:ai");
    expect(await down(fixture)).toBe("/system/user");
  });

  it("问 AI 不可见时不参与导航", async () => {
    const fixture = setup({ askAi: false });
    fixture.keyword.value = "张";

    expect(await down(fixture, 5)).toBe("global:role:9");
    expect(await down(fixture)).toBe("/system/user");
  });

  it("选中态同步：菜单结果进 activePath，全局命中进 globalActive，问 AI 进 askAiActive", async () => {
    const fixture = setup();
    fixture.keyword.value = "张";

    await down(fixture);
    expect(fixture.activePath.value).toBe("/system/user");
    expect(fixture.nav.globalActive.value).toBe("");
    expect(fixture.nav.askAiActive.value).toBe("");
    expect(fixture.historyPath.value).toBe("");

    await down(fixture, 2);
    expect(fixture.nav.globalActive.value).toBe("global:user:1");
    expect(fixture.nav.askAiActive.value).toBe("");

    await down(fixture, 3);
    expect(fixture.nav.globalActive.value).toBe("");
    expect(fixture.nav.askAiActive.value).toBe("ask:ai");
  });

  it("菜单结果按其在结果列表中的下标滚动；全局命中与问 AI 不滚动", async () => {
    const fixture = setup();
    fixture.keyword.value = "张";

    await down(fixture, 2);
    expect(fixture.scrollTo.mock.calls).toEqual([[0], [1]]);

    await down(fixture, 4);
    expect(fixture.scrollTo.mock.calls).toEqual([[0], [1]]);
  });

  it("Enter 命中全局命中：只交给分组承接，不跳路由、不关闭", async () => {
    const fixture = setup();
    fixture.keyword.value = "张";
    await down(fixture, 3);

    fixture.nav.handleEnter();

    expect(fixture.goGlobalResult).toHaveBeenCalledWith(fixture.userGroup);
    expect(fixture.push).not.toHaveBeenCalled();
    expect(fixture.handleClose).not.toHaveBeenCalled();
  });

  it("Enter 命中问 AI：只触发问 AI", async () => {
    const fixture = setup();
    fixture.keyword.value = "张";
    await down(fixture, 6);

    fixture.nav.handleEnter();

    expect(fixture.runAskAi).toHaveBeenCalledTimes(1);
    expect(fixture.push).not.toHaveBeenCalled();
    expect(fixture.handleClose).not.toHaveBeenCalled();
  });

  it("Enter 命中菜单结果：先保存历史再跳路由并关闭面板", async () => {
    const fixture = setup();
    fixture.keyword.value = "张";
    await down(fixture, 2);

    fixture.nav.handleEnter();

    expect(fixture.saveHistory).toHaveBeenCalledTimes(1);
    expect(fixture.updateHistory).not.toHaveBeenCalled();
    expect(fixture.push).toHaveBeenCalledWith("/system/role");
    expect(fixture.handleClose).toHaveBeenCalledTimes(1);
  });

  it("检索自动定位首项（仅设置 activePath）后 Enter 命中该菜单结果", async () => {
    const fixture = setup();
    fixture.keyword.value = "模块";
    fixture.resultOptions.value = [menuItem("/system/module")];
    // useMenuSearch.search() 只写 activePath，未写 activeNav
    fixture.activePath.value = "/system/module";
    await nextTick();

    expect(fixture.nav.activeNav.value).toBe("/system/module");
    fixture.nav.handleEnter();

    expect(fixture.saveHistory).toHaveBeenCalledTimes(1);
    expect(fixture.push).toHaveBeenCalledWith("/system/module");
    expect(fixture.handleClose).toHaveBeenCalledTimes(1);
  });

  it("鼠标移入切换结果（仅改 activePath）后 Enter 命中新项", async () => {
    const fixture = setup();
    fixture.keyword.value = "张";
    await down(fixture);
    expect(fixture.nav.activeNav.value).toBe("/system/user");

    fixture.activePath.value = "/system/role";
    fixture.nav.handleEnter();

    expect(fixture.push).toHaveBeenCalledWith("/system/role");
    expect(fixture.handleClose).toHaveBeenCalledTimes(1);
  });
});

describe("命令面板导航：边界", () => {
  it("无任何候选（有无关键字都为空）：↑↓ 与 Enter 均无动作", async () => {
    const fixture = setup({ askAi: false, commands: [] });
    fixture.resultOptions.value = [];
    fixture.globalGroups.value = [];
    fixture.historyOptions.value = [];

    for (const keyword of ["", "无匹配"]) {
      fixture.keyword.value = keyword;
      fixture.nav.handleDown();
      fixture.nav.handleUp();
      await nextTick();
      fixture.nav.handleEnter();
    }

    expect(fixture.nav.activeNav.value).toBe("");
    expect(fixture.push).not.toHaveBeenCalled();
    expect(fixture.handleClose).not.toHaveBeenCalled();
    expect(fixture.scrollTo).not.toHaveBeenCalled();
  });

  it("候选列表变化后指针失效：Enter 无动作", async () => {
    const fixture = setup();
    fixture.keyword.value = "张";
    await down(fixture);

    fixture.resultOptions.value = [menuItem("/other")];
    fixture.nav.handleEnter();

    expect(fixture.push).not.toHaveBeenCalled();
    expect(fixture.saveHistory).not.toHaveBeenCalled();
    expect(fixture.handleClose).not.toHaveBeenCalled();
  });
});

describe("globalItemMeta 全局命中次要信息", () => {
  it("meta 各值以「 · 」拼接（用户组展示昵称，审批组展示模块与状态）", () => {
    expect(globalItemMeta({ meta: { nickname: "张三" } })).toBe("张三");
    expect(
      globalItemMeta({ meta: { module: "入职审批", status: "已完成" } })
    ).toBe("入职审批 · 已完成");
  });

  it("空值 / 空白值不占位，缺失 meta 返回空串", () => {
    expect(globalItemMeta({ meta: { nickname: null } })).toBe("");
    expect(globalItemMeta({ meta: { a: "", b: "  " } })).toBe("");
    expect(globalItemMeta({ meta: {} })).toBe("");
    expect(globalItemMeta(null)).toBe("");
  });

  it("数字值转字符串保留", () => {
    expect(globalItemMeta({ meta: { status_code: 500 } })).toBe("500");
  });
});
