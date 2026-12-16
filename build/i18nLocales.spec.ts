import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadLocale, loadScopedLocales } from "../scripts/i18n-locale-lib.mjs";

const tempDirs: string[] = [];

function makeScopeDir(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "xadmin-i18n-scope-"));
  tempDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, ...rel.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content, "utf8");
  }
  return root;
}

const SCOPE = { label: "模块", relPrefix: "src/modules" };

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("i18n 词条门禁作用域扫描", () => {
  it("loadLocale 递归展开叶子并保留类型", () => {
    const dir = makeScopeDir({
      "zh-CN.yaml": "demo:\n  title: 标题\n  list: [a, b]\n"
    });
    const result = loadLocale(path.join(dir, "zh-CN.yaml"));
    expect(result.error).toBeUndefined();
    expect([...result.topKeys]).toEqual(["demo"]);
    expect([...result.leaves.keys()].sort()).toEqual([
      "demo.list",
      "demo.title"
    ]);
    expect(result.leaves.get("demo.title")).toEqual({
      type: "string",
      value: "标题"
    });
    expect(result.leaves.get("demo.list")).toEqual({
      type: "array",
      value: ["a", "b"]
    });
  });

  it("成对且对称的语言包通过，叶子合并入总表", () => {
    const dir = makeScopeDir({
      "chat/locales/zh-CN.yaml": "chat:\n  title: 聊天\n",
      "chat/locales/en.yaml": "chat:\n  title: Chat\n"
    });
    const owners = new Map([["menus", "locales/zh-CN.yaml"]]);
    const result = loadScopedLocales({ dir, ...SCOPE }, owners);
    expect(result.count).toBe(1);
    expect(result.violations).toEqual([]);
    expect(result.zhLeaves.has("chat.title")).toBe(true);
    expect(result.enLeaves.has("chat.title")).toBe(true);
    expect(owners.get("chat")).toBe("src/modules/chat/locales");
  });

  it("缺语言对、顶层键不对称与叶子键不对称均报错", () => {
    const missing = loadScopedLocales(
      {
        dir: makeScopeDir({
          "chat/locales/zh-CN.yaml": "chat:\n  title: 聊天\n"
        }),
        ...SCOPE
      },
      new Map()
    );
    expect(missing.violations.join("\n")).toMatch(/模块词条必须成对.*缺 en/);

    const topAsym = loadScopedLocales(
      {
        dir: makeScopeDir({
          "chat/locales/zh-CN.yaml": "chat:\n  title: 聊天\n",
          "chat/locales/en.yaml": "chat:\n  title: Chat\nother:\n  x: X\n"
        }),
        ...SCOPE
      },
      new Map()
    );
    expect(topAsym.violations.join("\n")).toMatch(
      /模块词条顶层键不对称.*仅 en \[other\]/
    );

    const leafAsym = loadScopedLocales(
      {
        dir: makeScopeDir({
          "chat/locales/zh-CN.yaml": "chat:\n  title: 聊天\n  onlyZh: 仅中文\n",
          "chat/locales/en.yaml": "chat:\n  title: Chat\n  onlyEn: only\n"
        }),
        ...SCOPE
      },
      new Map()
    );
    const messages = leafAsym.violations.join("\n");
    expect(messages).toMatch(/仅 zh 存在: chat\.onlyZh/);
    expect(messages).toMatch(/仅 en 存在: chat\.onlyEn/);
  });

  it("顶层命名空间与宿主或其它作用域冲突时报错，解析失败可定位", () => {
    const owners = new Map([["menus", "locales/zh-CN.yaml"]]);
    const hostConflict = loadScopedLocales(
      {
        dir: makeScopeDir({
          "chat/locales/zh-CN.yaml": "menus:\n  title: 冲突\n",
          "chat/locales/en.yaml": "menus:\n  title: Conflict\n"
        }),
        ...SCOPE
      },
      owners
    );
    expect(hostConflict.violations.join("\n")).toMatch(
      /模块词条顶层键冲突: menus.*与 locales\/zh-CN\.yaml 重名/
    );

    const secondScope = loadScopedLocales(
      {
        dir: makeScopeDir({
          "chat/locales/zh-CN.yaml": "chat:\n  title: 聊天\n",
          "chat/locales/en.yaml": "chat:\n  title: Chat\n"
        }),
        ...SCOPE
      },
      owners
    );
    expect(secondScope.violations).toEqual([]);
    const thirdScope = loadScopedLocales(
      {
        dir: makeScopeDir({
          "other/locales/zh-CN.yaml": "chat:\n  title: 冲突\n",
          "other/locales/en.yaml": "chat:\n  title: Conflict\n"
        }),
        ...SCOPE
      },
      owners
    );
    expect(thirdScope.violations.join("\n")).toMatch(
      /模块词条顶层键冲突: chat.*与 src\/modules\/chat\/locales 重名/
    );

    const invalid = loadScopedLocales(
      {
        dir: makeScopeDir({
          "chat/locales/zh-CN.yaml": "chat:\n  title: [unclosed\n",
          "chat/locales/en.yaml": "chat:\n  title: Chat\n"
        }),
        ...SCOPE
      },
      new Map()
    );
    expect(invalid.violations.join("\n")).toMatch(
      /模块词条 YAML 解析失败.*zh-CN\.yaml/
    );
  });
});
