import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  collectDisabledFiles,
  globToRegExp,
  listOwnedFiles,
  loadManifest,
  matchGlob,
  resolveEnabledModules,
  validateManifest,
  type ModuleManifest
} from "../scripts/module-manifest-lib.mjs";
import {
  buildModuleBuildReport,
  buildVirtualModuleSource,
  findForbiddenModuleUsages,
  normalizeModuleId
} from "./modulePrune.ts";

const tempDirs: string[] = [];

function makeTempRoot(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "xadmin-module-prune-"));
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
      { id: "chat", level: "optional", depends: ["core_base"] }
    ],
    ownership: {
      views: { chat: ["chat/**"] },
      api: { chat: ["chat.ts"] },
      i18n: {}
    }
  };
}

const FIXTURE_FILES = {
  "src/views/chat/index.vue": "<template><div /></template>",
  "src/views/chat/components/Panel.vue": "<template><div /></template>",
  "src/views/chat/routes.ts": "export default [];",
  "src/views/chat/__tests__/ignored.vue": "<template><div /></template>",
  "src/views/chat/ignored.spec.ts": "export {};",
  "src/views/shared/index.vue": "<template><div /></template>",
  "src/views/shared/routes.ts": "export default [];",
  "src/views/shared/utils/helper.ts": "export const helper = 1;",
  "src/api/chat.ts": "export const chatApi = 1;",
  "src/api/shared.ts": "export const sharedApi = 1;",
  "src/extensions/plugin/index.vue": "<template><div /></template>",
  "src/extensions/plugin/routes.ts": "export default [];"
};

describe("模块清单 resolveEnabledModules", () => {
  const manifest = loadManifest();

  it("仓库内清单校验通过且默认预设为 full", () => {
    const validation = validateManifest(manifest);
    expect(validation.errors).toEqual([]);
    expect(validation.ok).toBe(true);
    expect(manifest.modules).toHaveLength(24);
    const resolution = resolveEnabledModules({}, manifest);
    expect(resolution.preset).toBe("full");
    expect(resolution.enabled).toHaveLength(24);
    expect(resolution.disabled).toEqual([]);
  });

  it("preset core / standard / full 按模块等级启用", () => {
    const core = resolveEnabledModules(
      { VITE_MODULE_PRESET: "core" },
      manifest
    );
    expect(core.preset).toBe("core");
    expect(core.enabled).toEqual(
      expect.arrayContaining([
        "core_auth",
        "core_rbac",
        "core_config",
        "core_file",
        "core_notify",
        "core_log",
        "core_open_credential"
      ])
    );
    expect(core.enabled).toHaveLength(7);
    expect(core.disabled).toEqual(
      expect.arrayContaining([
        "chat",
        "ai",
        "analysis",
        "dform",
        "approval_flow",
        "devtools",
        "demo"
      ])
    );
    const standard = resolveEnabledModules(
      { VITE_MODULE_PRESET: "standard" },
      manifest
    );
    expect(core.enabled.every(id => standard.enabled.includes(id))).toBe(true);
    expect(standard.enabled).toHaveLength(13);
    expect(standard.enabled).toContain("plugin_runtime");
    expect(core.disabled).toContain("plugin_runtime");
    expect(standard.disabled).toEqual(
      expect.arrayContaining(["chat", "ai", "analysis", "dform"])
    );
    expect(standard.enabled).toContain("task_center");
    expect(standard.enabled).toContain("approval");
    expect(standard.disabled).not.toContain("approval");
  });

  it("ENABLE 追加启用满足依赖的模块，DISABLE 停用标配模块", () => {
    const enabled = resolveEnabledModules(
      {
        VITE_MODULE_PRESET: "core",
        VITE_MODULE_ENABLE: "approval,task_center"
      },
      manifest
    );
    expect(enabled.enabled).toContain("approval");
    expect(enabled.enabled).toContain("task_center");
    const disabled = resolveEnabledModules(
      { VITE_MODULE_PRESET: "standard", VITE_MODULE_DISABLE: " ops , ldap " },
      manifest
    );
    expect(disabled.disabled).toEqual(expect.arrayContaining(["ops", "ldap"]));
    expect(disabled.enabled).not.toContain("ops");
  });

  it("非法组合 fail-fast：未知预设、未知模块、停用内核、依赖未满足", () => {
    expect(() =>
      resolveEnabledModules({ VITE_MODULE_PRESET: "small" }, manifest)
    ).toThrow(/VITE_MODULE_PRESET/);
    expect(() =>
      resolveEnabledModules({ VITE_MODULE_ENABLE: "ghost" }, manifest)
    ).toThrow(/未知模块：ghost/);
    expect(() =>
      resolveEnabledModules({ VITE_MODULE_DISABLE: "ghost" }, manifest)
    ).toThrow(/未知模块：ghost/);
    expect(() =>
      resolveEnabledModules(
        { VITE_MODULE_PRESET: "core", VITE_MODULE_DISABLE: "core_rbac" },
        manifest
      )
    ).toThrow(/内核模块不可停用：core_rbac/);
    expect(() =>
      resolveEnabledModules(
        { VITE_MODULE_PRESET: "core", VITE_MODULE_ENABLE: "ai" },
        manifest
      )
    ).toThrow(/模块依赖未满足.*ai→approval/);
    expect(() =>
      resolveEnabledModules(
        {
          VITE_MODULE_PRESET: "standard",
          VITE_MODULE_DISABLE: "task_center",
          VITE_MODULE_ENABLE: "ops"
        },
        manifest
      )
    ).toThrow(/ops→task_center/);
  });
});

describe("模块清单 validateManifest", () => {
  it("拒绝结构、id、level、依赖与环错误", () => {
    const invalidLevel = fixtureManifest();
    (invalidLevel.modules[0] as { level: string }).level = "bogus";
    const cases: Array<[ModuleManifest, RegExp]> = [
      [{ ...fixtureManifest(), schemaVersion: 2 }, /schemaVersion/],
      [
        {
          ...fixtureManifest(),
          modules: [
            { id: "core_base", level: "core", depends: [] },
            { id: "core_base", level: "optional", depends: [] }
          ]
        },
        /模块 id 重复/
      ],
      [invalidLevel, /level 非法/],
      [
        {
          ...fixtureManifest(),
          modules: [{ id: "core_base", level: "core", depends: ["ghost"] }]
        },
        /未声明的模块：ghost/
      ],
      [
        {
          ...fixtureManifest(),
          modules: [
            { id: "core_base", level: "core", depends: ["chat"] },
            { id: "chat", level: "optional", depends: ["core_base"] }
          ]
        },
        /模块依赖存在环/
      ]
    ];
    for (const [manifest, pattern] of cases) {
      const result = validateManifest(manifest, { checkFiles: false });
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(pattern);
    }
  });

  it("拒绝 ownership 未知模块、非法 glob、未命中与重叠", () => {
    const unknown = fixtureManifest();
    unknown.ownership.views = { ghost: ["chat/**"] };
    expect(
      validateManifest(unknown, { checkFiles: false }).errors.join("\n")
    ).toMatch(/引用了未声明模块：ghost/);

    const invalidGlob = fixtureManifest();
    invalidGlob.ownership.views = { chat: ["../outside/**"] };
    expect(
      validateManifest(invalidGlob, { checkFiles: false }).errors.join("\n")
    ).toMatch(/非法/);

    const root = makeTempRoot(FIXTURE_FILES);
    const missing = fixtureManifest();
    missing.ownership.views = { chat: ["missing/**"] };
    expect(
      validateManifest(missing, { rootDir: root }).errors.join("\n")
    ).toMatch(/未命中任何文件/);

    const overlap = fixtureManifest();
    overlap.modules.push({ id: "other", level: "optional", depends: [] });
    overlap.ownership.views = { chat: ["chat/**"], other: ["chat/index.vue"] };
    expect(
      validateManifest(overlap, { rootDir: root }).errors.join("\n")
    ).toMatch(/同时命中模块 chat 与 other/);

    const ok = fixtureManifest();
    expect(validateManifest(ok, { rootDir: root })).toEqual({
      ok: true,
      errors: []
    });
  });

  it("glob 匹配支持目录子树与通配", () => {
    expect(matchGlob("chat/index.vue", "chat/**")).toBe(true);
    expect(matchGlob("chat/a/b/c.tsx", "chat/**")).toBe(true);
    expect(matchGlob("chatx/index.vue", "chat/**")).toBe(false);
    expect(matchGlob("system/codegen.ts", "system/codegen.ts")).toBe(true);
    expect(matchGlob("a/b/c.ts", "a/**/c.ts")).toBe(true);
    expect(matchGlob("a/c.ts", "a/**/c.ts")).toBe(true);
    expect(globToRegExp("a/*.vue").test("a/x/y.vue")).toBe(false);
  });
});

describe("模块虚拟加载表与构建报告", () => {
  it("full 包含全部视图，core 排除禁用模块的视图 / 路由声明 / 菜单键", () => {
    const root = makeTempRoot(FIXTURE_FILES);
    const manifest = fixtureManifest();
    const full = buildVirtualModuleSource({
      rootDir: root,
      manifest,
      enabled: resolveEnabledModules({}, manifest).enabled
    });
    expect(full.viewLoaderFiles).toEqual([
      "/src/extensions/plugin/index.vue",
      "/src/views/chat/components/Panel.vue",
      "/src/views/chat/index.vue",
      "/src/views/shared/index.vue"
    ]);
    expect(full.menuViewKeys).toEqual(full.viewLoaderFiles);
    expect(full.routeDeclarationFiles).toEqual([
      "/src/extensions/plugin/routes.ts",
      "/src/views/chat/routes.ts",
      "/src/views/shared/routes.ts"
    ]);
    expect(full.viewLoaderCode).toContain(
      '"/src/views/shared/index.vue": () => import("/src/views/shared/index.vue")'
    );
    expect(full.viewLoaderCode).not.toContain("ignored");
    expect(full.viewLoaderCode).not.toContain("helper.ts");

    const core = buildVirtualModuleSource({
      rootDir: root,
      manifest,
      enabled: resolveEnabledModules({ VITE_MODULE_PRESET: "core" }, manifest)
        .enabled
    });
    expect(core.viewLoaderFiles).toEqual([
      "/src/extensions/plugin/index.vue",
      "/src/views/shared/index.vue"
    ]);
    expect(core.menuViewKeys).toEqual(core.viewLoaderFiles);
    expect(core.routeDeclarationFiles).toEqual([
      "/src/extensions/plugin/routes.ts",
      "/src/views/shared/routes.ts"
    ]);
    expect(core.viewLoaderCode).not.toContain("chat/");
    expect(core.routeDeclarationCode).not.toContain("chat/");
    expect(core.routeDeclarationCode).toMatch(
      /"\/src\/views\/shared\/routes\.ts": routeDeclaration\d+/
    );
  });

  it("构建报告分类禁用模块文件，core 不含任何禁用模块路径", () => {
    const root = makeTempRoot(FIXTURE_FILES);
    const manifest = fixtureManifest();
    const coreResolution = resolveEnabledModules(
      { VITE_MODULE_PRESET: "core" },
      manifest
    );
    const source = buildVirtualModuleSource({
      rootDir: root,
      manifest,
      enabled: coreResolution.enabled
    });
    const report = buildModuleBuildReport({
      manifest,
      rootDir: root,
      resolution: coreResolution,
      viewLoaderFiles: source.viewLoaderFiles,
      routeDeclarationFiles: source.routeDeclarationFiles
    });
    expect(report.preset).toBe("core");
    expect(report.enabled).toEqual(["core_base"]);
    expect(report.disabled).toEqual(["chat"]);
    expect(report.excluded).toEqual([
      "/src/api/chat.ts",
      "/src/views/chat/components/Panel.vue",
      "/src/views/chat/index.vue",
      "/src/views/chat/routes.ts"
    ]);
    expect(report.included).toEqual(
      expect.arrayContaining([
        "/src/extensions/plugin/index.vue",
        "/src/extensions/plugin/routes.ts",
        "/src/views/shared/index.vue",
        "/src/views/shared/routes.ts"
      ])
    );
    expect(report.included.some(item => item.includes("/chat/"))).toBe(false);
    expect(report.included.some(item => item.endsWith("/chat.ts"))).toBe(false);

    const fullResolution = resolveEnabledModules({}, manifest);
    const fullReport = buildModuleBuildReport({
      manifest,
      rootDir: root,
      resolution: fullResolution,
      viewLoaderFiles: fullReportSource(root, manifest, fullResolution.enabled),
      routeDeclarationFiles: ["/src/views/chat/routes.ts"]
    });
    expect(fullReport.excluded).toEqual([]);
    expect(fullReport.included).toEqual(
      expect.arrayContaining(["/src/api/chat.ts", "/src/views/chat/index.vue"])
    );
  });
});

function fullReportSource(
  root: string,
  manifest: ModuleManifest,
  enabled: string[]
): string[] {
  return buildVirtualModuleSource({ rootDir: root, manifest, enabled })
    .viewLoaderFiles;
}

describe("构建断言与模块 id 规范化", () => {
  it("normalizeModuleId 去掉虚拟前缀 / query / 仓库根前缀", () => {
    const root = "/repo/client";
    expect(
      normalizeModuleId(
        `${root}/src/views/chat/index.vue?vue&type=script`,
        root
      )
    ).toBe("src/views/chat/index.vue");
    expect(normalizeModuleId("/src/api/chat.ts", root)).toBe("src/api/chat.ts");
    expect(normalizeModuleId("src/api/chat.ts", root)).toBe("src/api/chat.ts");
    expect(
      normalizeModuleId("\0virtual:xadmin-module-view-loaders", root)
    ).toBe("virtual:xadmin-module-view-loaders");
  });

  it("在 chunk modules 与 moduleGraph 中命中禁用模块文件", () => {
    const root = makeTempRoot(FIXTURE_FILES);
    const manifest = fixtureManifest();
    const forbidden = collectDisabledFiles(
      manifest,
      root,
      new Set(["core_base"])
    );
    expect(forbidden.map(item => item.path)).toContain(
      "/src/views/chat/index.vue"
    );
    const bundle = {
      "static/js/index.js": {
        type: "chunk",
        modules: {
          [`${root}/src/views/shared/index.vue`]: {},
          [`${root}/src/views/chat/index.vue?vue&type=script`]: {},
          "\0virtual:xadmin-module-view-loaders": {}
        }
      }
    };
    const usages = findForbiddenModuleUsages({
      bundle,
      moduleIds: [`${root}/src/api/chat.ts`, `${root}/src/api/shared.ts`],
      forbiddenFiles: forbidden,
      rootDir: root
    });
    expect(usages.map(item => item.file)).toEqual([
      "/src/api/chat.ts",
      "/src/views/chat/index.vue"
    ]);
    expect(usages[0].module).toBe("chat");
    expect(usages[1].chunk).toBe("static/js/index.js");
  });

  it("产物不含禁用模块文件时断言通过，共享文件列表由 listOwnedFiles 提供", () => {
    const root = makeTempRoot(FIXTURE_FILES);
    const manifest = fixtureManifest();
    const forbidden = collectDisabledFiles(
      manifest,
      root,
      new Set(["core_base"])
    );
    expect(listOwnedFiles(manifest, root).map(item => item.path)).toEqual([
      "/src/api/chat.ts",
      "/src/views/chat/components/Panel.vue",
      "/src/views/chat/index.vue",
      "/src/views/chat/routes.ts"
    ]);
    const clean = findForbiddenModuleUsages({
      bundle: {
        "static/js/index.js": {
          type: "chunk",
          modules: { [`${root}/src/views/shared/index.vue`]: {} }
        }
      },
      forbiddenFiles: forbidden,
      rootDir: root
    });
    expect(clean).toEqual([]);
  });
});
