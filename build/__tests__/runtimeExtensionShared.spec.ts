import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  RUNTIME_EXTENSION_SHARED_ENV,
  RUNTIME_SHARED_OPTIMIZE_DEPS,
  isRuntimeExtensionSharedEnabled,
  runtimeExtensionSharedPlugin,
  runtimeSharedImportMapTag
} from "../runtimeExtensionShared";
import {
  RUNTIME_SHARED_DEV_DIR,
  RUNTIME_SHARED_MODULES,
  RUNTIME_SHARED_RUNTIME_DIR
} from "../../src/sdk/plugin/runtimeShared";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);

interface EmittedFile {
  type: string;
  id?: string;
  fileName?: string;
  preserveSignature?: string;
}

function callHook(
  hook: unknown,
  thisArg: unknown,
  ...args: unknown[]
): unknown {
  if (typeof hook === "function") return Reflect.apply(hook, thisArg, args);
  if (typeof hook === "object" && hook !== null && "handler" in hook) {
    const handler = (hook as { handler?: unknown }).handler;
    if (typeof handler === "function") {
      return Reflect.apply(handler, thisArg, args);
    }
  }
  throw new Error("插件钩子不存在");
}

function createPluginHarness(enabled: boolean) {
  const plugin = runtimeExtensionSharedPlugin({
    enabled,
    rootDir: CLIENT_ROOT
  });
  const emitted: EmittedFile[] = [];
  const context = {
    emitFile(file: EmittedFile) {
      emitted.push(file);
    }
  };
  return { plugin, emitted, context };
}

function resolveConfig(
  plugin: ReturnType<typeof runtimeExtensionSharedPlugin>,
  config: { base: string; root: string; command: string }
): void {
  callHook(plugin.configResolved, null, config);
}

describe("runtime 扩展共享运行时 Vite 插件", () => {
  it("开关默认开启，仅显式为 0 / false 时关闭", () => {
    expect(RUNTIME_EXTENSION_SHARED_ENV).toBe("VITE_RUNTIME_EXTENSIONS");
    expect(isRuntimeExtensionSharedEnabled({})).toBe(true);
    expect(
      isRuntimeExtensionSharedEnabled({ VITE_RUNTIME_EXTENSIONS: "" })
    ).toBe(true);
    expect(
      isRuntimeExtensionSharedEnabled({ VITE_RUNTIME_EXTENSIONS: "1" })
    ).toBe(true);
    expect(
      isRuntimeExtensionSharedEnabled({ VITE_RUNTIME_EXTENSIONS: "true" })
    ).toBe(true);
    expect(
      isRuntimeExtensionSharedEnabled({ VITE_RUNTIME_EXTENSIONS: " TRUE " })
    ).toBe(true);
    expect(
      isRuntimeExtensionSharedEnabled({ VITE_RUNTIME_EXTENSIONS: "0" })
    ).toBe(false);
    expect(
      isRuntimeExtensionSharedEnabled({ VITE_RUNTIME_EXTENSIONS: "false" })
    ).toBe(false);
    expect(
      isRuntimeExtensionSharedEnabled({ VITE_RUNTIME_EXTENSIONS: " FALSE " })
    ).toBe(false);
    expect(RUNTIME_SHARED_OPTIMIZE_DEPS).toContain("element-plus");
    expect(RUNTIME_SHARED_OPTIMIZE_DEPS).toContain("echarts");
  });

  it("import map 标签按 dev/build 模式注入 head 首位", () => {
    const devTag = runtimeSharedImportMapTag({ mode: "dev", base: "/" });
    expect(devTag.tag).toBe("script");
    expect(devTag.attrs).toEqual({ type: "importmap" });
    expect(devTag.injectTo).toBe("head-prepend");
    expect(JSON.parse(devTag.children)).toEqual({
      imports: {
        vue: "/src/sdk/runtimeShims/vue.ts",
        "vue-router": "/src/sdk/runtimeShims/vue-router.ts",
        pinia: "/src/sdk/runtimeShims/pinia.ts",
        "element-plus": "/src/sdk/runtimeShims/element-plus.ts",
        "@element-plus/icons-vue":
          "/src/sdk/runtimeShims/element-plus-icons-vue.ts",
        echarts: "/src/sdk/runtimeShims/echarts.ts",
        "@xadmin-io/sdk": "/src/sdk/runtimeShims/xadmin-sdk.ts"
      }
    });

    const buildTag = runtimeSharedImportMapTag({
      mode: "build",
      base: "/admin/"
    });
    expect(JSON.parse(buildTag.children).imports.vue).toBe(
      "/admin/static/runtime/vue.js"
    );
    expect(JSON.parse(buildTag.children).imports["@xadmin-io/sdk"]).toBe(
      "/admin/static/runtime/xadmin-sdk.js"
    );
  });

  it("关闭时：不注入标签、不产出 shim chunk", () => {
    const { plugin, emitted, context } = createPluginHarness(false);
    resolveConfig(plugin, { base: "/", root: CLIENT_ROOT, command: "build" });
    callHook(plugin.buildStart, context);
    expect(emitted).toEqual([]);
    const html = "<!doctype html><html><head></head></html>";
    expect(callHook(plugin.transformIndexHtml, context, html, {})).toBe(html);
    expect(
      callHook(plugin.transformIndexHtml, context, html, { server: {} })
    ).toBe(html);
  });

  it("serve 模式：注入 dev import map，且不调用 emitFile 破坏 dev 服务", () => {
    const { plugin, emitted, context } = createPluginHarness(true);
    resolveConfig(plugin, { base: "/", root: CLIENT_ROOT, command: "serve" });
    callHook(plugin.buildStart, context);
    expect(emitted).toEqual([]);

    const html = "<!doctype html><html><head></head></html>";
    const result = callHook(plugin.transformIndexHtml, context, html, {
      server: {}
    }) as { html: string; tags: Array<{ children: string; injectTo: string }> };
    expect(result.html).toBe(html);
    expect(result.tags).toHaveLength(1);
    expect(result.tags[0].injectTo).toBe("head-prepend");
    expect(JSON.parse(result.tags[0].children).imports.vue).toBe(
      "/src/sdk/runtimeShims/vue.ts"
    );
  });

  it("build 模式：产出稳定路径 shim chunk 并严格保留导出", () => {
    const { plugin, emitted, context } = createPluginHarness(true);
    resolveConfig(plugin, { base: "/", root: CLIENT_ROOT, command: "build" });
    callHook(plugin.buildStart, context);

    expect(emitted).toHaveLength(RUNTIME_SHARED_MODULES.length);
    for (const item of RUNTIME_SHARED_MODULES) {
      const file = emitted.find(
        entry =>
          entry.fileName === `${RUNTIME_SHARED_RUNTIME_DIR}/${item.buildFile}`
      );
      expect(file).toBeDefined();
      expect(file?.type).toBe("chunk");
      expect(file?.id).toBe(
        path.join(CLIENT_ROOT, RUNTIME_SHARED_DEV_DIR, item.shim)
      );
      expect(file?.preserveSignature).toBe("strict");
      expect(existsSync(file?.id ?? "")).toBe(true);
    }

    const html = "<!doctype html><html><head></head></html>";
    const result = callHook(plugin.transformIndexHtml, context, html, {}) as {
      html: string;
      tags: Array<{ children: string }>;
    };
    expect(result.html).toBe(html);
    expect(JSON.parse(result.tags[0].children).imports).toEqual({
      vue: "/static/runtime/vue.js",
      "vue-router": "/static/runtime/vue-router.js",
      pinia: "/static/runtime/pinia.js",
      "element-plus": "/static/runtime/element-plus.js",
      "@element-plus/icons-vue": "/static/runtime/element-plus-icons-vue.js",
      echarts: "/static/runtime/echarts.js",
      "@xadmin-io/sdk": "/static/runtime/xadmin-sdk.js"
    });
  });
});
