import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  listModuleLocaleFiles,
  validateManifest,
  validateOfficialModules,
  validateOfficialModulesAt,
  type ModuleManifest
} from "../scripts/module-manifest-lib.mjs";
import { checkModuleManifest } from "../scripts/check-module-manifest.mjs";

const tempDirs: string[] = [];

function makeTempRoot(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "xadmin-module-gate-"));
  tempDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, ...rel.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content, "utf8");
  }
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function fixtureManifest(): ModuleManifest {
  return {
    schemaVersion: 1,
    modules: [
      { id: "core_base", level: "core", depends: [] },
      { id: "chat", level: "optional", depends: ["core_base"] },
      { id: "other", level: "standard", depends: ["core_base"] }
    ],
    ownership: {
      views: { chat: ["chat/**"] },
      api: {},
      i18n: { chat: ["chat"] }
    }
  };
}

const LOCALE_FILES = {
  "src/views/chat/index.vue": "<template><div /></template>",
  "src/modules/chat/locales/zh-CN.yaml": "chat:\n  title: 聊天\n",
  "src/modules/chat/locales/en.yaml": "chat:\n  title: Chat\n"
};

const OFFICIAL_MANIFEST = {
  schemaVersion: 2,
  id: "demo",
  kind: "official",
  modules: [
    { id: "core_base", level: "core", depends: [] },
    { id: "chat", level: "optional", depends: ["core_base"] },
    { id: "other", level: "standard", depends: ["core_base"] }
  ]
};

describe("模块清单 i18n 语言包校验", () => {
  it("仓库清单结构、语言包与命名空间一致，统计口径正确", () => {
    const result = checkModuleManifest();
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.summary.modules).toBe(23);
    expect(result.summary.i18nNamespaces).toBe(25);
    expect(result.summary.localeFiles).toBe(24);
  });

  it("合法临时仓库通过（语言包成对且顶层键等于 ownership.i18n）", () => {
    const root = makeTempRoot(LOCALE_FILES);
    const manifest = fixtureManifest();
    expect(validateManifest(manifest, { rootDir: root })).toEqual({
      ok: true,
      errors: []
    });
    expect(listModuleLocaleFiles(manifest, root).map(row => row.path)).toEqual([
      "/src/modules/chat/locales/zh-CN.yaml",
      "/src/modules/chat/locales/en.yaml"
    ]);
  });

  it("缺少语言包、顶层键不一致或未声明目录均报错", () => {
    const missingRoot = makeTempRoot({
      "src/views/chat/index.vue": LOCALE_FILES["src/views/chat/index.vue"],
      "src/modules/chat/locales/zh-CN.yaml":
        LOCALE_FILES["src/modules/chat/locales/zh-CN.yaml"]
    });
    const missing = validateManifest(fixtureManifest(), {
      rootDir: missingRoot
    });
    expect(missing.ok).toBe(false);
    expect(missing.errors.join("\n")).toMatch(
      /缺少模块语言包 src\/modules\/chat\/locales\/en\.yaml/
    );

    const mismatchRoot = makeTempRoot({
      ...LOCALE_FILES,
      "src/modules/chat/locales/en.yaml":
        "chat:\n  title: Chat\nother:\n  x: X\n"
    });
    const mismatch = validateManifest(fixtureManifest(), {
      rootDir: mismatchRoot
    });
    expect(mismatch.errors.join("\n")).toMatch(
      /顶层键与 ownership\.i18n\.chat 不一致.*多出 \[other\]/
    );

    const undeclaredRoot = makeTempRoot({
      ...LOCALE_FILES,
      "src/modules/other/locales/zh-CN.yaml": "other:\n  title: 其他\n",
      "src/modules/other/locales/en.yaml": "other:\n  title: Other\n"
    });
    const undeclared = validateManifest(fixtureManifest(), {
      rootDir: undeclaredRoot
    });
    expect(undeclared.errors.join("\n")).toMatch(
      /src\/modules\/other\/locales: 存在语言包目录但 ownership\.i18n 未声明命名空间/
    );
  });

  it("命名空间跨模块重复、同模块重复与非法命名均报错", () => {
    const cross = fixtureManifest();
    cross.ownership.i18n = { chat: ["chat"], other: ["chat"] };
    expect(
      validateManifest(cross, { checkFiles: false }).errors.join("\n")
    ).toMatch(/i18n 命名空间 "chat" 同时归属 chat 与 other/);

    const duplicate = fixtureManifest();
    duplicate.ownership.i18n = { chat: ["chat", "chat"] };
    expect(
      validateManifest(duplicate, { checkFiles: false }).errors.join("\n")
    ).toMatch(/重复声明命名空间/);

    const illegal = fixtureManifest();
    illegal.ownership.i18n = { chat: ["-bad"] };
    expect(
      validateManifest(illegal, { checkFiles: false }).errors.join("\n")
    ).toMatch(/命名空间非法/);
  });
});

describe("跨仓官方清单核对", () => {
  it("与官方清单一致时通过；level / depends / 模块集合不一致时报错", () => {
    const serverRoot = makeTempRoot({
      "demo/xadmin.json": JSON.stringify(OFFICIAL_MANIFEST)
    });
    const manifest = fixtureManifest();
    const ok = validateOfficialModulesAt(manifest, serverRoot);
    expect(ok.skipped).toBe(false);
    expect(ok.errors).toEqual([]);
    expect(ok.moduleCount).toBe(3);

    const changed = fixtureManifest();
    changed.modules[1].level = "standard";
    changed.modules[2].depends = [];
    changed.modules.push({ id: "ghost", level: "optional", depends: [] });
    const errors = validateOfficialModulesAt(changed, serverRoot).errors.join(
      "\n"
    );
    expect(errors).toMatch(/模块 chat: level 不一致/);
    expect(errors).toMatch(/模块 other: depends 不一致/);
    expect(errors).toMatch(/模块 ghost: 官方清单中没有对应模块/);

    const missingOfficial = fixtureManifest();
    missingOfficial.modules.push({
      id: "not_in_official",
      level: "optional",
      depends: []
    });
    const officialErrors = validateOfficialModules(missingOfficial, {
      serverDir: serverRoot
    }).errors.join("\n");
    expect(officialErrors).toMatch(/模块 not_in_official/);
  });

  it("服务端目录或官方清单缺失时跳过（含 checkModuleManifest 自动 skip）", () => {
    const root = makeTempRoot({
      ...LOCALE_FILES,
      "src/modules/manifest.json": JSON.stringify(fixtureManifest())
    });
    const skipped = validateOfficialModulesAt(
      fixtureManifest(),
      path.join(root, "missing-server")
    );
    expect(skipped.skipped).toBe(true);
    expect(skipped.errors).toEqual([]);
    expect(skipped.reason).toMatch(/未找到服务端目录/);

    const emptyServer = makeTempRoot({ "README.md": "no manifest" });
    const noManifest = validateOfficialModulesAt(
      fixtureManifest(),
      emptyServer
    );
    expect(noManifest.skipped).toBe(true);
    expect(noManifest.reason).toMatch(/未找到官方清单/);

    const result = checkModuleManifest({ rootDir: root });
    expect(result.ok).toBe(true);
    expect(result.official.skipped).toBe(true);
  });
});
