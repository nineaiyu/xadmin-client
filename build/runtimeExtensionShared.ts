import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import {
  RUNTIME_SHARED_DEV_DIR,
  RUNTIME_SHARED_MODULES,
  RUNTIME_SHARED_RUNTIME_DIR,
  buildRuntimeSharedImportMap
} from "../src/sdk/plugin/runtimeShared.ts";

/**
 * runtime 扩展共享运行时 Vite 插件。
 *
 * 默认开启，仅当 `VITE_RUNTIME_EXTENSIONS` 显式为 "0" / "false"（忽略大小写与
 * 首尾空白）时关闭；开启时生效：
 * - 在 index.html 头部注入同源 import map，把 vue / vue-router / pinia /
 *   element-plus / echarts / @xadmin-io/sdk 映射到宿主模块入口；
 * - 构建期把宿主 shim 模块作为独立 chunk 产出到 static/runtime/<name>.js，
 *   import map 在构建产物中指向这些稳定路径；
 * - 关闭时完全不注入标签、不产出额外 chunk，首屏闭包与既有构建产物不变。
 */
const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

export const RUNTIME_EXTENSION_SHARED_ENV = "VITE_RUNTIME_EXTENSIONS";

/** 开关开启时 dev 预构建的根包（避免扩展首次加载触发依赖重优化整页刷新） */
export const RUNTIME_SHARED_OPTIMIZE_DEPS: readonly string[] = [
  "element-plus",
  "echarts"
];

/**
 * 开关归一化（与宿主运行时 `isRuntimeExtensionsEnabled` 语义一致）：
 * 默认开启，仅显式 "0" / "false" 关闭；未设置 / "" / "1" / "true" 均启用。
 */
export function isRuntimeExtensionSharedEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  const value = env[RUNTIME_EXTENSION_SHARED_ENV];
  if (typeof value !== "string") return true;
  const normalized = value.trim().toLowerCase();
  return normalized !== "0" && normalized !== "false";
}

export interface RuntimeSharedImportMapTag {
  tag: "script";
  attrs: { type: "importmap" };
  children: string;
  injectTo: "head-prepend";
}

/** 生成 index.html 注入的 import map 标签描述（供插件与单测共用） */
export function runtimeSharedImportMapTag(options: {
  mode: "dev" | "build";
  base: string;
}): RuntimeSharedImportMapTag {
  return {
    tag: "script",
    attrs: { type: "importmap" },
    children: JSON.stringify(buildRuntimeSharedImportMap(options)),
    injectTo: "head-prepend"
  };
}

export interface RuntimeExtensionSharedPluginOptions {
  /** 显式覆盖开关（单测用；缺省读取进程环境变量） */
  enabled?: boolean;
  rootDir?: string;
}

export function runtimeExtensionSharedPlugin(
  options: RuntimeExtensionSharedPluginOptions = {}
): Plugin {
  const enabled = options.enabled ?? isRuntimeExtensionSharedEnabled();
  const configuredRoot = options.rootDir ?? CLIENT_ROOT;
  let base = "/";
  let rootDir = configuredRoot;
  let isBuild = true;

  return {
    name: "xadmin:runtime-extension-shared",
    enforce: "pre",
    configResolved(config) {
      base = config.base || "/";
      rootDir = config.root || configuredRoot;
      isBuild = config.command === "build";
    },
    buildStart() {
      if (!enabled || !isBuild) return;
      for (const item of RUNTIME_SHARED_MODULES) {
        this.emitFile({
          type: "chunk",
          id: path.resolve(rootDir, RUNTIME_SHARED_DEV_DIR, item.shim),
          fileName: `${RUNTIME_SHARED_RUNTIME_DIR}/${item.buildFile}`,
          // 扩展经 import map 直接消费这些 shim 的导出；默认 exports-only 会因
          // 宿主内部无人引用而被摇树成空 chunk，必须严格保留入口导出。
          preserveSignature: "strict"
        });
      }
    },
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (!enabled) return html;
        const isDev =
          typeof ctx === "object" && ctx !== null && "server" in ctx
            ? Boolean((ctx as { server?: unknown }).server)
            : false;
        return {
          html,
          tags: [
            runtimeSharedImportMapTag({ mode: isDev ? "dev" : "build", base })
          ]
        };
      }
    }
  };
}
