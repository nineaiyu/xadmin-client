import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  registerRuntimeExtensionLocale,
  transformI18n,
  unregisterRuntimeExtensionLocales
} from "@/plugins/i18n";
import { syncRuntimeExtensionLocales } from "@/plugins/runtimeExtensionLocales";
import {
  initRuntimeExtensions,
  resetRuntimeExtensionsHost
} from "@/plugins/runtimeExtensions";
import { getExtension, resetExtensions } from "@/sdk/plugin/extension";
import {
  resetRuntimeExtensions,
  unloadRuntimeExtension
} from "@/sdk/plugin/runtime";
import {
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError,
  parseRuntimeExtensionManifest
} from "@/sdk/plugin/runtimeManifest";
import type { RuntimeExtensionManifest } from "@/sdk/plugin/runtimeManifest";
import { sha256Hex } from "@/sdk/plugin/runtimeChecksum";
import { DEFAULT_RUNTIME_EXTENSION_HOST_VERSION } from "@/sdk/plugin/runtimeVersion";
import {
  createDeferredFetch,
  mockResponse
} from "../../sdk/plugin/__tests__/runtimeTestUtils";

const CODES = RUNTIME_EXTENSION_ERROR_CODES;
const INDEX_URL = "/api/xadmin/extensions/index.json";

function flushTasks(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function localeManifest(
  id: string,
  version = "1.0.0"
): RuntimeExtensionManifest {
  return parseRuntimeExtensionManifest({
    schemaVersion: 1,
    id,
    name: "Locale Sync Extension",
    version,
    host: `^${DEFAULT_RUNTIME_EXTENSION_HOST_VERSION}`,
    sdk: "^1",
    entry: "entry.js",
    locales: { "zh-CN": "locales/zh-CN.json" }
  });
}

function localeUrl(id: string, version = "1.0.0"): string {
  return `/api/xadmin/extensions/${id}/${version}/locales/zh-CN.json`;
}

function clearDomStyles(): void {
  for (const link of Array.from(
    document.querySelectorAll("link[data-xadmin-runtime-ext]")
  )) {
    link.remove();
  }
}

describe("runtime 扩展词条同步：取消与超时", () => {
  const cleanupIds: string[] = [];

  beforeEach(() => {
    clearDomStyles();
    resetRuntimeExtensionsHost();
    resetRuntimeExtensions();
    resetExtensions();
  });

  afterEach(() => {
    for (const id of cleanupIds.splice(0)) {
      unregisterRuntimeExtensionLocales(`runtime:${id}`);
    }
    resetRuntimeExtensionsHost();
    resetRuntimeExtensions();
    resetExtensions();
    clearDomStyles();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("词条地址按清单 files 中该语言的 SHA-256 追加 ?v=<前16位>", async () => {
    const id = "locale-hash";
    cleanupIds.push(id);
    const content = JSON.stringify({
      runtimeLocaleHashPack: { title: "哈希词条" }
    });
    const digest = sha256Hex(content).slice(0, 16);
    const manifest = parseRuntimeExtensionManifest({
      schemaVersion: 1,
      id,
      name: "Locale Hash Extension",
      version: "1.0.0",
      host: `^${DEFAULT_RUNTIME_EXTENSION_HOST_VERSION}`,
      sdk: "^1",
      entry: "entry.js",
      locales: { "zh-CN": "locales/zh-CN.json" },
      files: {
        "entry.js": sha256Hex("entry-bytes"),
        "locales/zh-CN.json": sha256Hex(content)
      }
    });
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async input => {
      calls.push(String(input));
      return mockResponse(content);
    };

    const ok = await syncRuntimeExtensionLocales(manifest, { fetchImpl });

    expect(ok).toBe(true);
    expect(calls).toEqual([`${localeUrl(id)}?v=${digest}`]);
    expect(transformI18n("runtimeLocaleHashPack.title")).toBe("哈希词条");
  });

  it("词条拉取超时中止请求、返回 false 并保留旧词条（XADM-EXT-008）", async () => {
    const id = "locale-timeout";
    cleanupIds.push(id);
    registerRuntimeExtensionLocale(`runtime:${id}`, "zh-CN", {
      runtimeLocaleTimeoutPack: { title: "旧标题" }
    });
    expect(transformI18n("runtimeLocaleTimeoutPack.title")).toBe("旧标题");

    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const deferred = createDeferredFetch();
    const result = await syncRuntimeExtensionLocales(localeManifest(id), {
      fetchImpl: deferred.fetchImpl,
      timeoutMs: 10
    });

    expect(result).toBe(false);
    expect(deferred.calls).toEqual([localeUrl(id)]);
    expect(deferred.signals[0]?.aborted).toBe(true);
    expect(transformI18n("runtimeLocaleTimeoutPack.title")).toBe("旧标题");
    const warned = warnSpy.mock.calls.map(call => String(call[0])).join("\n");
    expect(warned).toContain(id);
    const timeoutError = warnSpy.mock.calls
      .map(call => call[1])
      .find(
        error =>
          error instanceof RuntimeExtensionError && error.code === CODES.timeout
      );
    expect(timeoutError).toBeInstanceOf(RuntimeExtensionError);
  });

  it("外部 signal 中止词条拉取时静默返回 false 且保留旧词条", async () => {
    const id = "locale-abort";
    cleanupIds.push(id);
    registerRuntimeExtensionLocale(`runtime:${id}`, "zh-CN", {
      runtimeLocaleAbortPack: { title: "旧词条" }
    });
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const controller = new AbortController();
    const deferred = createDeferredFetch();
    const pending = syncRuntimeExtensionLocales(localeManifest(id), {
      fetchImpl: deferred.fetchImpl,
      signal: controller.signal
    });
    await flushTasks();
    expect(deferred.calls).toEqual([localeUrl(id)]);

    controller.abort();
    expect(deferred.signals[0]?.aborted).toBe(true);
    const result = await pending;

    expect(result).toBe(false);
    expect(transformI18n("runtimeLocaleAbortPack.title")).toBe("旧词条");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("宿主接入：reset 中止索引请求且不打印错误", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const deferred = createDeferredFetch();
    const pending = initRuntimeExtensions({ fetchImpl: deferred.fetchImpl });
    await flushTasks();
    expect(deferred.calls).toEqual([INDEX_URL]);

    resetRuntimeExtensions();
    expect(deferred.signals[0]?.aborted).toBe(true);
    await expect(pending).resolves.toBeUndefined();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("宿主接入：unload 中止词条拉取并跳过词条写入，不打印告警", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const id = "locale-host-abort";
    cleanupIds.push(id);
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const manifest = {
      schemaVersion: 1,
      id,
      name: "Host Locale",
      version: "1.0.0",
      host: `^${DEFAULT_RUNTIME_EXTENSION_HOST_VERSION}`,
      sdk: "^1",
      entry: "entry.js",
      locales: { "zh-CN": "locales/zh-CN.json" }
    };
    const deferred = createDeferredFetch();
    const pending = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl: deferred.fetchImpl,
      loadModule: async () => ({ default: { id, version: "1.0.0" } })
    });
    await flushTasks();
    expect(deferred.calls).toEqual([INDEX_URL]);
    deferred.pending[0].resolve({ extensions: [manifest] });
    await flushTasks();
    await flushTasks();
    expect(deferred.calls).toEqual([INDEX_URL, localeUrl(id)]);
    expect(deferred.pending).toHaveLength(2);

    unloadRuntimeExtension(id);
    expect(deferred.signals[1]?.aborted).toBe(true);
    await expect(pending).resolves.toBeUndefined();
    expect(getExtension(id)).toBeUndefined();
    expect(transformI18n("runtimeLocaleHostPack.title")).toBe(
      "runtimeLocaleHostPack.title"
    );
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
