import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildModuleManifestFromOfficialAt,
  listModuleLocaleFiles,
  validateManifest,
  validateOfficialModules,
  validateOfficialModulesAt,
  writeModuleManifestFromOfficial,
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

function fixtureManifest(): ModuleManifest & {
  packages: Record<string, { assembly: string; modules: string[] }>;
} {
  return {
    schemaVersion: 1,
    packages: {
      demo: { assembly: "optional", modules: ["chat", "core_base", "other"] }
    },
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

const CHAT_FRONTEND = {
  views: ["chat/**"],
  api: [],
  i18n: ["chat"]
};

const OFFICIAL_MANIFEST = {
  schemaVersion: 2,
  id: "demo",
  kind: "official",
  backend: { assembly: "optional" },
  frontend: {
    package: "@xadmin-io/demo-ui",
    mode: "bundled",
    i18n: "",
    contributions: "",
    extensions: ""
  },
  modules: [
    { id: "core_base", level: "core", depends: [] },
    {
      id: "chat",
      level: "optional",
      depends: ["core_base"],
      frontend: CHAT_FRONTEND
    },
    { id: "other", level: "standard", depends: ["core_base"] }
  ]
};

describe("模块清单 i18n 语言包校验", () => {
  it("仓库清单结构、语言包与命名空间一致，统计口径正确", () => {
    const result = checkModuleManifest();
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.summary.modules).toBe(26);
    expect(result.summary.i18nNamespaces).toBe(26);
    expect(result.summary.localeFiles).toBe(26);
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
    expect(ok.packageCount).toBe(1);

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

  it("官方包 frontend 声明非法、包名重复或模块前端字段非法时报错", () => {
    const missingFrontend = { ...OFFICIAL_MANIFEST } as Record<string, unknown>;
    delete missingFrontend.frontend;
    const badPackage = makeTempRoot({
      "demo/xadmin.json": JSON.stringify(missingFrontend)
    });
    expect(
      validateOfficialModulesAt(fixtureManifest(), badPackage).errors.join("\n")
    ).toMatch(/缺少 frontend 声明对象/);

    const badMode = makeTempRoot({
      "demo/xadmin.json": JSON.stringify({
        ...OFFICIAL_MANIFEST,
        frontend: { ...OFFICIAL_MANIFEST.frontend, mode: "cdn" }
      })
    });
    expect(
      validateOfficialModulesAt(fixtureManifest(), badMode).errors.join("\n")
    ).toMatch(/frontend\.mode 非法/);

    const frontendWithoutPackage = { ...OFFICIAL_MANIFEST.frontend };
    delete (frontendWithoutPackage as { package?: string }).package;
    const omittedPackage = {
      ...OFFICIAL_MANIFEST,
      frontend: frontendWithoutPackage
    };
    const optionalRoot = makeTempRoot({
      "demo/xadmin.json": JSON.stringify(omittedPackage)
    });
    expect(
      validateOfficialModulesAt(fixtureManifest(), optionalRoot).errors
    ).toEqual([]);

    const badPackageName = makeTempRoot({
      "demo/xadmin.json": JSON.stringify({
        ...OFFICIAL_MANIFEST,
        frontend: { ...OFFICIAL_MANIFEST.frontend, package: "@Bad/Name" }
      })
    });
    expect(
      validateOfficialModulesAt(fixtureManifest(), badPackageName).errors.join(
        "\n"
      )
    ).toMatch(/frontend\.package 不合法/);

    const duplicated = makeTempRoot({
      "demo/xadmin.json": JSON.stringify(OFFICIAL_MANIFEST),
      "other/xadmin.json": JSON.stringify(OFFICIAL_MANIFEST)
    });
    expect(
      validateOfficialModulesAt(fixtureManifest(), duplicated).errors.join("\n")
    ).toMatch(/官方包前端包名重复：@xadmin-io\/demo-ui/);

    const badModuleFrontend = makeTempRoot({
      "demo/xadmin.json": JSON.stringify({
        ...OFFICIAL_MANIFEST,
        modules: [
          {
            id: "core_base",
            level: "core",
            depends: [],
            frontend: {
              views: ["../escape/**"],
              i18n: ["bad-ns"],
              extra: 1
            }
          },
          {
            id: "chat",
            level: "optional",
            depends: ["core_base"],
            frontend: CHAT_FRONTEND
          },
          { id: "other", level: "standard", depends: ["core_base"] }
        ]
      })
    });
    const errors = validateOfficialModulesAt(
      fixtureManifest(),
      badModuleFrontend
    ).errors.join("\n");
    expect(errors).toMatch(/frontend 包含未知字段：extra/);
    expect(errors).toMatch(/frontend\.views glob 非法/);
    expect(errors).toMatch(/frontend\.i18n 命名空间非法/);
  });

  it("ownership 前后端归属漂移时报错", () => {
    const serverRoot = makeTempRoot({
      "demo/xadmin.json": JSON.stringify(OFFICIAL_MANIFEST)
    });
    const changedGlob = fixtureManifest();
    changedGlob.ownership.views = { chat: ["other/**"] };
    expect(
      validateOfficialModulesAt(changedGlob, serverRoot).errors.join("\n")
    ).toMatch(/ownership\.views\.chat 与官方清单不一致/);

    const missingI18n = fixtureManifest();
    missingI18n.ownership.i18n = {};
    expect(
      validateOfficialModulesAt(missingI18n, serverRoot).errors.join("\n")
    ).toMatch(/ownership\.i18n\.chat: 前端清单缺少官方声明的归属 \[chat\]/);

    const extraApi = fixtureManifest();
    extraApi.ownership.api = { chat: ["chat.ts"] };
    expect(
      validateOfficialModulesAt(extraApi, serverRoot).errors.join("\n")
    ).toMatch(/ownership\.api\.chat: 官方清单未声明该模块前端归属/);
  });

  it("packages 包归属映射结构校验与跨仓对账", () => {
    const serverRoot = makeTempRoot({
      "demo/xadmin.json": JSON.stringify(OFFICIAL_MANIFEST)
    });
    const wrongAssembly = fixtureManifest();
    wrongAssembly.packages.demo.assembly = "core";
    expect(
      validateOfficialModulesAt(wrongAssembly, serverRoot).errors.join("\n")
    ).toMatch(/packages\.demo: assembly 不一致/);

    const wrongModules = fixtureManifest();
    wrongModules.packages.demo.modules = ["chat"];
    expect(
      validateOfficialModulesAt(wrongModules, serverRoot).errors.join("\n")
    ).toMatch(/packages\.demo: modules 不一致/);

    const extraPackage = fixtureManifest();
    extraPackage.packages.ghost = { assembly: "core", modules: [] };
    expect(
      validateOfficialModulesAt(extraPackage, serverRoot).errors.join("\n")
    ).toMatch(/packages\.ghost: 官方清单中没有对应包/);

    const { packages: _removed, ...missingPackages } = fixtureManifest();
    expect(
      validateOfficialModulesAt(missingPackages, serverRoot).errors.join("\n")
    ).toMatch(/packages: 前端清单缺少官方包归属映射/);

    const badPackages = fixtureManifest();
    // 故意构造非法结构（packages 不是对象）以验证运行时校验；Reflect 写入绕过静态类型而不做双重断言
    Reflect.set(badPackages, "packages", []);
    expect(
      validateManifest(badPackages, { checkFiles: false }).errors.join("\n")
    ).toMatch(/packages 必须是对象/);

    const badAssembly = fixtureManifest();
    badAssembly.packages.demo.assembly = "bogus";
    expect(
      validateManifest(badAssembly, { checkFiles: false }).errors.join("\n")
    ).toMatch(/packages\.demo\.assembly 非法/);

    const unknownModule = fixtureManifest();
    unknownModule.packages.demo.modules = ["ghost"];
    expect(
      validateManifest(unknownModule, { checkFiles: false }).errors.join("\n")
    ).toMatch(/packages\.demo\.modules 引用了未声明模块：ghost/);

    const duplicateModule = fixtureManifest();
    duplicateModule.packages.other = { assembly: "core", modules: ["chat"] };
    expect(
      validateManifest(duplicateModule, { checkFiles: false }).errors.join("\n")
    ).toMatch(/模块 chat 同时归属多个官方包/);

    const unassigned = fixtureManifest();
    unassigned.packages.demo.modules = ["core_base", "other"];
    expect(
      validateManifest(unassigned, { checkFiles: false }).errors.join("\n")
    ).toMatch(/模块 chat 未归属任何官方包/);

    const badBackend = makeTempRoot({
      "demo/xadmin.json": JSON.stringify({ ...OFFICIAL_MANIFEST, backend: {} })
    });
    expect(
      buildModuleManifestFromOfficialAt(badBackend).errors.join("\n")
    ).toMatch(/backend\.assembly 非法/);
  });

  it("从官方清单生成前端模块清单并写盘，缺少服务端目录时明确失败", async () => {
    const serverRoot = makeTempRoot({
      "demo/xadmin.json": JSON.stringify(OFFICIAL_MANIFEST)
    });
    const built = buildModuleManifestFromOfficialAt(serverRoot);
    expect(built.skipped).toBe(false);
    expect(built.errors).toEqual([]);
    expect(built.moduleCount).toBe(3);
    expect(built.manifest?.modules.map(item => item.id)).toEqual([
      "chat",
      "core_base",
      "other"
    ]);
    expect(built.manifest?.ownership).toEqual({
      views: { chat: ["chat/**"] },
      api: {},
      i18n: { chat: ["chat"] }
    });
    expect(
      (
        built.manifest as
          | (ModuleManifest & {
              packages: Record<string, { assembly: string; modules: string[] }>;
            })
          | null
      )?.packages
    ).toEqual({
      demo: { assembly: "optional", modules: ["chat", "core_base", "other"] }
    });

    const root = makeTempRoot(LOCALE_FILES);
    const written = await writeModuleManifestFromOfficial({
      rootDir: root,
      serverDir: serverRoot
    });
    expect(written.ok).toBe(true);
    expect(written.skipped).toBe(false);
    expect(written.target).toBe(
      path.join(root, "src", "modules", "manifest.json")
    );
    const result = checkModuleManifest({
      rootDir: root,
      serverDir: serverRoot
    });
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);

    const missing = await writeModuleManifestFromOfficial({
      rootDir: root,
      serverDir: path.join(root, "missing-server")
    });
    expect(missing.ok).toBe(false);
    expect(missing.skipped).toBe(true);
    expect(missing.errors.join("\n")).toMatch(/未找到服务端目录/);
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
