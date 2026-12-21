import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  collectDisabledFiles,
  globToRegExp,
  listOwnedFiles,
  loadManifest,
  matchGlob,
  resolveEnabledModules,
  validateManifest,
  type ModuleManifest,
  type ModuleResolution
} from "../scripts/module-manifest-lib.mjs";
import {
  buildModuleBuildReport,
  buildVirtualModuleSource,
  findForbiddenModuleUsages,
  modulePrunePlugin,
  normalizeModuleId
} from "./modulePrune.ts";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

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

type ManifestWithPackages = ModuleManifest & {
  packages: Record<string, { assembly: string; modules: string[] }>;
};

type ResolutionWithWarnings = ModuleResolution & { warnings: string[] };

function resolveWithWarnings(
  env: Record<string, string | undefined>,
  manifest: ModuleManifest = loadManifest()
): ResolutionWithWarnings {
  return resolveEnabledModules(env, manifest) as ResolutionWithWarnings;
}

function fixtureManifest(): ManifestWithPackages {
  return {
    schemaVersion: 1,
    packages: {
      core_pkg: { assembly: "core", modules: ["core_base"] },
      chat_pkg: { assembly: "optional", modules: ["chat"] },
      empty_pkg: { assembly: "optional", modules: [] }
    },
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
    expect(manifest.modules).toHaveLength(26);
    const packages = (manifest as ManifestWithPackages).packages;
    expect(Object.keys(packages)).toHaveLength(22);
    expect(packages.open_platform).toEqual({
      assembly: "optional",
      modules: ["oauth_server", "open_platform", "webhook"]
    });
    expect(packages.integrations).toEqual({
      assembly: "optional",
      modules: []
    });
    const resolution = resolveEnabledModules({}, manifest);
    expect(resolution.preset).toBe("full");
    expect(resolution.enabled).toHaveLength(26);
    expect(resolution.disabled).toEqual([]);
  });

  it("停用 oauth_server 不裁剪 src/extensions 扩展文件，停用 devtools 仍裁剪归属视图", () => {
    const oauth = resolveWithWarnings(
      { VITE_MODULE_DISABLE: "oauth_server" },
      manifest
    );
    expect(oauth.disabled).toEqual(["oauth_server"]);
    expect(oauth.enabled).toContain("open_platform");
    expect(oauth.enabled).toContain("webhook");
    const oauthSource = buildVirtualModuleSource({
      rootDir: CLIENT_ROOT,
      manifest,
      enabled: oauth.enabled
    });
    // 扩展目录（src/extensions/**）不归属模块归属裁剪，始终保留
    expect(oauthSource.viewLoaderFiles).toContain(
      "/src/extensions/open_platform/oauth/authorize.vue"
    );
    expect(oauthSource.routeDeclarationFiles).toContain(
      "/src/extensions/open_platform/oauth/routes.ts"
    );
    expect(oauthSource.routeDeclarationFiles).toContain(
      "/src/extensions/dataset/analysis/screen/routes.ts"
    );
    // 第三方登录回调页属核心登录链路（共享页面），不随 oauth_server 裁剪
    expect(oauthSource.viewLoaderFiles).toContain(
      "/src/views/oauth/callback.vue"
    );

    const ops = resolveWithWarnings({ VITE_MODULE_DISABLE: "ops" }, manifest);
    expect(ops.disabled).toEqual(["ops"]);
    const opsSource = buildVirtualModuleSource({
      rootDir: CLIENT_ROOT,
      manifest,
      enabled: ops.enabled
    });
    // ops_monitor 扩展源码不归属模块裁剪，停用 ops 仍保留
    expect(opsSource.viewLoaderFiles).toContain(
      "/src/extensions/ops_monitor/system/monitor/index.vue"
    );
    const devtools = resolveWithWarnings(
      { VITE_MODULE_DISABLE: "devtools" },
      manifest
    );
    expect(devtools.disabled).toContain("devtools");
    const devtoolsSource = buildVirtualModuleSource({
      rootDir: CLIENT_ROOT,
      manifest,
      enabled: devtools.enabled
    });
    expect(devtoolsSource.viewLoaderFiles).not.toContain(
      "/src/views/system/codegen/index.vue"
    );
  });

  it("VITE_PACKAGE_DISABLE 单包 / 多包停用归属模块并支持与 MODULE_* 合并", () => {
    const single = resolveWithWarnings(
      { VITE_PACKAGE_DISABLE: "open_platform" },
      manifest
    );
    expect(single.disabled).toEqual(
      expect.arrayContaining(["oauth_server", "open_platform", "webhook"])
    );
    expect(single.enabled).not.toContain("open_platform");
    expect(single.enabled).not.toContain("webhook");
    expect(single.enabled).not.toContain("oauth_server");
    expect(single.warnings).toEqual([]);

    const multi = resolveWithWarnings(
      { VITE_PACKAGE_DISABLE: " open_platform, message " },
      manifest
    );
    expect(multi.disabled).toEqual(
      expect.arrayContaining([
        "oauth_server",
        "open_platform",
        "webhook",
        "chat"
      ])
    );
    expect(multi.enabled).not.toContain("chat");

    const combined = resolveWithWarnings(
      {
        VITE_MODULE_PRESET: "standard",
        VITE_MODULE_ENABLE: "chat",
        VITE_MODULE_DISABLE: "ops",
        VITE_PACKAGE_DISABLE: "open_platform"
      },
      manifest
    );
    expect(combined.enabled).toContain("chat");
    expect(combined.disabled).toEqual(
      expect.arrayContaining([
        "ops",
        "oauth_server",
        "open_platform",
        "webhook"
      ])
    );
  });

  it("VITE_PACKAGE_DISABLE 无模块包只告警不失败，未知包 / 内核模块 / 强制启用冲突报错", () => {
    const emptyPackage = resolveWithWarnings(
      { VITE_PACKAGE_DISABLE: "integrations" },
      manifest
    );
    expect(emptyPackage.enabled).toHaveLength(26);
    expect(emptyPackage.warnings).toHaveLength(1);
    expect(emptyPackage.warnings[0]).toContain("integrations");
    expect(emptyPackage.warnings[0]).toContain(
      "该包无前端模块归属，无法构建期裁剪（后端摘除即可）"
    );

    expect(() =>
      resolveEnabledModules({ VITE_PACKAGE_DISABLE: "ghost" }, manifest)
    ).toThrow(/未知官方包：ghost/);
    expect(() =>
      resolveEnabledModules({ VITE_PACKAGE_DISABLE: "ghost" }, manifest)
    ).toThrow(/可用包：.*open_platform/);
    expect(() =>
      resolveEnabledModules({ VITE_PACKAGE_DISABLE: "system" }, manifest)
    ).toThrow(/内核模块不可停用：core_config/);
    expect(() =>
      resolveEnabledModules(
        {
          VITE_MODULE_ENABLE: "webhook",
          VITE_PACKAGE_DISABLE: "open_platform"
        },
        manifest
      )
    ).toThrow(/所属官方包已被 VITE_PACKAGE_DISABLE 停用，不能显式启用/);
    expect(() =>
      resolveEnabledModules({ VITE_PACKAGE_DISABLE: "approval" }, manifest)
    ).toThrow(/模块依赖未满足.*ai→approval/);
    const standardApproval = resolveWithWarnings(
      { VITE_MODULE_PRESET: "standard", VITE_PACKAGE_DISABLE: "approval" },
      manifest
    );
    expect(standardApproval.disabled).toEqual(
      expect.arrayContaining(["approval", "approval_flow"])
    );
  });

  it("VITE_PACKAGE_DISABLE 在自定义清单中驱动虚拟加载表与构建报告过滤", () => {
    const root = makeTempRoot(FIXTURE_FILES);
    const fixture = fixtureManifest();
    const resolution = resolveWithWarnings(
      { VITE_PACKAGE_DISABLE: "chat_pkg" },
      fixture
    );
    expect(resolution.disabled).toContain("chat");
    expect(resolution.warnings).toEqual([]);
    const source = buildVirtualModuleSource({
      rootDir: root,
      manifest: fixture,
      enabled: resolution.enabled
    });
    expect(source.viewLoaderFiles).toEqual([
      "/src/extensions/plugin/index.vue",
      "/src/views/shared/index.vue"
    ]);
    expect(source.viewLoaderCode).not.toContain("chat/");
    const report = buildModuleBuildReport({
      manifest: fixture,
      rootDir: root,
      resolution,
      viewLoaderFiles: source.viewLoaderFiles,
      routeDeclarationFiles: source.routeDeclarationFiles
    });
    expect(report.excluded).toContain("/src/views/chat/index.vue");
    expect(report.excluded).toContain("/src/api/chat.ts");
  });

  it("VITE_PACKAGE_DISABLE 无模块包告警经插件 buildStart 发出", () => {
    const plugin = modulePrunePlugin({
      env: { VITE_PACKAGE_DISABLE: "integrations" }
    });
    const buildStart = plugin.buildStart;
    expect(typeof buildStart).toBe("function");
    const warn = vi.fn();
    if (typeof buildStart === "function") {
      Reflect.apply(buildStart, { warn }, []);
    }
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("integrations"));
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
