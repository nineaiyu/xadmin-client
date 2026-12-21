import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  collectExtensionLocaleEntries,
  extensionIdFromRepoPath,
  renderExtensionLocaleLoaderCode
} from "./moduleLocales.ts";
import { buildVirtualModuleSource } from "./modulePrune.ts";
import type { ModuleManifest } from "../scripts/module-manifest-lib.mjs";

const tempDirs: string[] = [];

function makeTempRoot(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "xadmin-ext-locale-"));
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
    modules: [{ id: "core_base", level: "core", depends: [] }],
    ownership: { views: {}, api: {}, i18n: {} }
  };
}

const FIXTURE_FILES = {
  "src/extensions/demo/index.vue": "<template><div /></template>",
  "src/extensions/demo/routes.ts": "export default [];",
  "src/extensions/demo/locales/zh-CN.yaml":
    "pluginNote:\n  title: 标题\nzeta:\n  ok: 好\n",
  "src/extensions/demo/locales/en.yaml":
    "pluginNote:\n  title: Title\nzeta:\n  ok: OK\n",
  "src/extensions/with-yml/index.vue": "<template><div /></template>",
  "src/extensions/with-yml/locales/zh-CN.yml": "ymlPack:\n  title: 词条\n",
  "src/extensions/with-yml/locales/en.yml": "ymlPack:\n  title: Yml\n",
  "src/extensions/partial/locales/zh-CN.yaml": "partial:\n  title: 仅中文\n",
  "src/views/shared/index.vue": "<template><div /></template>"
};

describe("源码扩展语言包懒加载映射", () => {
  it("按扩展收集成对语言包、解析命名空间并兼容 yml，缺对扩展跳过", () => {
    const root = makeTempRoot(FIXTURE_FILES);
    const entries = collectExtensionLocaleEntries(root);
    expect(entries.map(item => item.extension)).toEqual(["demo", "with-yml"]);
    expect(entries[0]).toEqual({
      extension: "demo",
      zh: "/src/extensions/demo/locales/zh-CN.yaml",
      en: "/src/extensions/demo/locales/en.yaml",
      namespaces: ["pluginNote", "zeta"]
    });
    expect(entries[1]).toEqual({
      extension: "with-yml",
      zh: "/src/extensions/with-yml/locales/zh-CN.yml",
      en: "/src/extensions/with-yml/locales/en.yml",
      namespaces: ["ymlPack"]
    });

    const code = renderExtensionLocaleLoaderCode(entries);
    expect(code).toContain(
      '"demo": {\n    zh: () => import("/src/extensions/demo/locales/zh-CN.yaml"),\n    en: () => import("/src/extensions/demo/locales/en.yaml")\n  },'
    );
    expect(code).toContain("export const extensionLocaleNamespaces = {");
    expect(code).toContain('"demo": ["pluginNote","zeta"],');
    expect(code).not.toContain("partial");
  });

  it("扩展视图加载前确保扩展词条就绪，路由声明组件加载器同步包装", () => {
    const root = makeTempRoot(FIXTURE_FILES);
    const source = buildVirtualModuleSource({
      rootDir: root,
      manifest: fixtureManifest(),
      enabled: ["core_base"]
    });
    expect(source.extensionLocaleIds).toEqual(["demo", "with-yml"]);
    expect(source.viewLoaderCode).toContain(
      'import { ensureExtensionLocale } from "@/plugins/i18n";'
    );
    expect(source.viewLoaderCode).toMatch(
      /"\/src\/extensions\/demo\/index\.vue": async \(\) => \{\s+await ensureExtensionLocale\("demo"\);\s+return import\("\/src\/extensions\/demo\/index\.vue"\);/
    );
    expect(source.viewLoaderCode).toContain(
      '"/src/views/shared/index.vue": () => import("/src/views/shared/index.vue")'
    );
    expect(source.routeDeclarationCode).toContain(
      'import { wrapExtensionRouteDeclarations } from "@/plugins/extensionRouteLocales";'
    );
    expect(source.routeDeclarationCode).toContain(
      '"/src/extensions/demo/routes.ts": wrapExtensionRouteDeclarations(routeDeclaration0, "demo"),'
    );
    expect(source.localeLoaderCode).toContain(
      "export const extensionLocaleLoaders = {"
    );
    expect(source.localeLoaderCode).toContain(
      "export const extensionLocaleNamespaces = {"
    );
  });

  it("扩展路径解析兼容虚拟模块键与仓库相对路径", () => {
    expect(
      extensionIdFromRepoPath("/src/extensions/ai/integration/ai/index.vue")
    ).toBe("ai");
    expect(
      extensionIdFromRepoPath("src/extensions/ops_monitor/system/monitor.ts")
    ).toBe("ops_monitor");
    expect(
      extensionIdFromRepoPath("src/views/system/user/index.vue")
    ).toBeNull();
  });
});
