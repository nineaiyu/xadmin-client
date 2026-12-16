import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  resolveEnabledModules,
  validateManifest,
  type ModuleManifest
} from "../scripts/module-manifest-lib.mjs";
import {
  buildModuleBuildReport,
  buildVirtualModuleSource
} from "./modulePrune.ts";

const tempDirs: string[] = [];

function makeTempRoot(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "xadmin-module-locale-"));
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

const FIXTURE_FILES = {
  "src/views/chat/index.vue": "<template><div /></template>",
  "src/views/chat/routes.ts": "export default [];",
  "src/views/shared/index.vue": "<template><div /></template>",
  "src/modules/chat/locales/zh-CN.yaml": "chat:\n  title: 聊天\n",
  "src/modules/chat/locales/en.yaml": "chat:\n  title: Chat\n"
};

function fixtureManifest(): ModuleManifest {
  return {
    schemaVersion: 1,
    modules: [
      { id: "core_base", level: "core", depends: [] },
      { id: "chat", level: "optional", depends: ["core_base"] }
    ],
    ownership: {
      views: { chat: ["chat/**"] },
      api: {},
      i18n: { chat: ["chat"] }
    }
  };
}

describe("模块语言包虚拟映射与裁剪", () => {
  it("启用模块的语言包进入虚拟映射，归属视图加载前先确保模块词条就绪", () => {
    const root = makeTempRoot(FIXTURE_FILES);
    const manifest = fixtureManifest();
    expect(validateManifest(manifest, { rootDir: root })).toEqual({
      ok: true,
      errors: []
    });
    const full = buildVirtualModuleSource({
      rootDir: root,
      manifest,
      enabled: resolveEnabledModules({}, manifest).enabled
    });
    expect(full.localeModuleIds).toEqual(["chat"]);
    expect(full.localeLoaderCode).toContain(
      '"chat": {\n    zh: () => import("/src/modules/chat/locales/zh-CN.yaml"),\n    en: () => import("/src/modules/chat/locales/en.yaml")\n  },'
    );
    expect(full.viewLoaderCode).toContain(
      'import { ensureModuleLocale } from "@/plugins/i18n";'
    );
    expect(full.viewLoaderCode).toMatch(
      /"\/src\/views\/chat\/index\.vue": async \(\) => \{\s+await ensureModuleLocale\("chat"\);\s+return import\("\/src\/views\/chat\/index\.vue"\);/
    );
    expect(full.viewLoaderCode).toContain(
      '"/src/views/shared/index.vue": () => import("/src/views/shared/index.vue")'
    );
  });

  it("禁用模块的语言包与视图均被排除出虚拟映射和构建报告", () => {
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
    expect(source.localeModuleIds).toEqual([]);
    expect(source.localeLoaderCode).not.toContain("chat");
    expect(source.viewLoaderCode).not.toContain("ensureModuleLocale");
    expect(source.viewLoaderCode).not.toContain("chat/");
    expect(source.routeDeclarationCode).not.toContain("chat/");

    const report = buildModuleBuildReport({
      manifest,
      rootDir: root,
      resolution: coreResolution,
      viewLoaderFiles: source.viewLoaderFiles,
      routeDeclarationFiles: source.routeDeclarationFiles
    });
    expect(report.excluded).toEqual(
      expect.arrayContaining([
        "/src/modules/chat/locales/en.yaml",
        "/src/modules/chat/locales/zh-CN.yaml",
        "/src/views/chat/index.vue",
        "/src/views/chat/routes.ts"
      ])
    );
    expect(report.included).toContain("/src/views/shared/index.vue");
    expect(report.included.some(item => item.includes("/chat/"))).toBe(false);
  });
});
