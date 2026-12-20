import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getExtension, resetExtensions } from "../extension";
import { loadRuntimeExtension, resetRuntimeExtensions } from "../runtime";
import { RUNTIME_EXTENSION_ERROR_CODES } from "../runtimeManifest";
import {
  ENTRY_CONTENT,
  ENTRY_URL,
  STYLE_CONTENT,
  STYLE_URL,
  buildDefinition,
  buildManifest,
  clearDomStyles,
  createFetchMock,
  manifestWithChecksums,
  sha256,
  styleLinks
} from "./runtimeTestUtils";

/**
 * 入口校验字节与执行字节同源：校验和阶段拉回并验证过的入口响应字节直接构造
 * Blob URL 交给动态导入；不再依赖「同一 URL 在缓存下取到同一份字节」。
 * 环境不支持 / CSP 禁止 blob: / 入口非自包含（相对导入）时回退入口 URL 导入。
 */

interface UrlBlobStub {
  create: ReturnType<typeof vi.fn<(blob: Blob) => string>>;
  revoke: ReturnType<typeof vi.fn<(url: string) => void>>;
  restore: () => void;
}

function stubObjectUrl(createImpl: (blob: Blob) => string): UrlBlobStub {
  const originalCreate = Object.getOwnPropertyDescriptor(
    URL,
    "createObjectURL"
  );
  const originalRevoke = Object.getOwnPropertyDescriptor(
    URL,
    "revokeObjectURL"
  );
  const create = vi.fn(createImpl);
  const revoke = vi.fn<(url: string) => void>();
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: create
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: revoke
  });
  const restoreDescriptor = (
    key: "createObjectURL" | "revokeObjectURL",
    descriptor: PropertyDescriptor | undefined
  ): void => {
    if (descriptor !== undefined) {
      Object.defineProperty(URL, key, descriptor);
      return;
    }
    Reflect.deleteProperty(URL, key);
  };
  return {
    create,
    revoke,
    restore: () => {
      restoreDescriptor("createObjectURL", originalCreate);
      restoreDescriptor("revokeObjectURL", originalRevoke);
    }
  };
}

function entryHashOf(content: string): string {
  return `${ENTRY_URL}?v=${sha256(content).slice(0, 16)}`;
}

describe("runtime 扩展入口校验字节经 blob URL 执行", () => {
  let urlStub: UrlBlobStub | null = null;

  beforeEach(() => {
    clearDomStyles();
    resetExtensions();
    resetRuntimeExtensions();
  });

  afterEach(() => {
    urlStub?.restore();
    urlStub = null;
    resetRuntimeExtensions();
    resetExtensions();
    clearDomStyles();
    vi.restoreAllMocks();
  });

  it("用校验通过的入口响应字节构造 blob URL 执行并 revoke，入口只拉取一次", async () => {
    const stub = stubObjectUrl(() => "blob:http://localhost/verified-entry");
    urlStub = stub;
    const { manifest, routes } = manifestWithChecksums();
    const fetchMock = createFetchMock(routes);
    const loadedUrls: string[] = [];
    const loadModule = async (url: string) => {
      loadedUrls.push(url);
      return { default: buildDefinition("acme-crm", { version: "1.0.0" }) };
    };

    const result = await loadRuntimeExtension(manifest, {
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });

    expect(result.ok, result.error).toBe(true);
    // 校验和阶段只拉取一次入口；执行复用同响应字节，不发第二次网络请求
    expect(fetchMock.calls.filter(url => url.includes("/entry.js"))).toEqual([
      entryHashOf(ENTRY_CONTENT)
    ]);
    expect(loadedUrls).toEqual(["blob:http://localhost/verified-entry"]);
    expect(stub.create).toHaveBeenCalledTimes(1);
    const blob = stub.create.mock.calls[0]![0];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe("text/javascript");
    expect(await blob.text()).toBe(ENTRY_CONTENT);
    expect(stub.revoke).toHaveBeenCalledTimes(1);
    expect(stub.revoke).toHaveBeenCalledWith(
      "blob:http://localhost/verified-entry"
    );
    expect(getExtension("acme-crm")?.version).toBe("1.0.0");
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([`${STYLE_URL}?v=${sha256(STYLE_CONTENT).slice(0, 16)}`]);
  });

  it("同一入口 URL 重复加载复用已校验模块，不再创建新 blob URL 或重复求值", async () => {
    const stub = stubObjectUrl(() => "blob:http://localhost/reused-entry");
    urlStub = stub;
    const { manifest, routes } = manifestWithChecksums();
    const fetchMock = createFetchMock(routes);
    const loadedUrls: string[] = [];
    const loadModule = async (url: string) => {
      loadedUrls.push(url);
      return { default: buildDefinition("acme-crm", { version: "1.0.0" }) };
    };
    const options = { fetchImpl: fetchMock.fetchImpl, loadModule };

    expect((await loadRuntimeExtension(manifest, options)).ok).toBe(true);
    expect((await loadRuntimeExtension(manifest, options)).ok).toBe(true);

    expect(stub.create).toHaveBeenCalledTimes(1);
    expect(loadedUrls).toEqual(["blob:http://localhost/reused-entry"]);
    expect(fetchMock.calls.filter(url => url.includes("/entry.js"))).toEqual([
      entryHashOf(ENTRY_CONTENT),
      entryHashOf(ENTRY_CONTENT)
    ]);
  });

  it("环境无 URL.createObjectURL 时回退入口 URL import，并只告警一次", async () => {
    const originalCreate = Object.getOwnPropertyDescriptor(
      URL,
      "createObjectURL"
    );
    const originalRevoke = Object.getOwnPropertyDescriptor(
      URL,
      "revokeObjectURL"
    );
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: undefined
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: undefined
    });
    expect(typeof URL.createObjectURL).toBe("undefined");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const loadedUrls: string[] = [];
    const loadModule = async (url: string) => {
      loadedUrls.push(url);
      const id = url.includes("/acme-one/") ? "acme-one" : "acme-two";
      return { default: buildDefinition(id, { version: "1.0.0" }) };
    };
    try {
      for (const id of ["acme-one", "acme-two"]) {
        const manifest = buildManifest({
          id,
          styles: ["style.css"],
          files: {
            "entry.js": sha256(ENTRY_CONTENT),
            "style.css": sha256(STYLE_CONTENT)
          }
        });
        const base = `/api/xadmin/extensions/${id}/1.0.0`;
        const fetchMock = createFetchMock({
          [`${base}/entry.js`]: ENTRY_CONTENT,
          [`${base}/style.css`]: STYLE_CONTENT
        });
        const result = await loadRuntimeExtension(manifest, {
          fetchImpl: fetchMock.fetchImpl,
          loadModule
        });
        expect(result.ok, result.error).toBe(true);
      }

      expect(loadedUrls).toEqual([
        `/api/xadmin/extensions/acme-one/1.0.0/entry.js?v=${sha256(ENTRY_CONTENT).slice(0, 16)}`,
        `/api/xadmin/extensions/acme-two/1.0.0/entry.js?v=${sha256(ENTRY_CONTENT).slice(0, 16)}`
      ]);
      const warnings = warnSpy.mock.calls.map(call => String(call[0]));
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/URL\.createObjectURL|回退.*入口 URL/);
    } finally {
      if (originalCreate !== undefined) {
        Object.defineProperty(URL, "createObjectURL", originalCreate);
      } else {
        Reflect.deleteProperty(URL, "createObjectURL");
      }
      if (originalRevoke !== undefined) {
        Object.defineProperty(URL, "revokeObjectURL", originalRevoke);
      } else {
        Reflect.deleteProperty(URL, "revokeObjectURL");
      }
    }
  });

  it("blob URL 导入失败（如 CSP 禁止 blob:）时 revoke 并回退入口 URL import", async () => {
    const stub = stubObjectUrl(() => "blob:http://localhost/blocked-entry");
    urlStub = stub;
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const { manifest, routes } = manifestWithChecksums();
    const fetchMock = createFetchMock(routes);
    const loadedModules: string[] = [];
    const loadModule = async (url: string) => {
      loadedModules.push(url);
      if (url.startsWith("blob:")) {
        throw new Error("CSP 禁止 blob: 脚本执行");
      }
      return { default: buildDefinition("acme-crm", { version: "1.0.0" }) };
    };

    const result = await loadRuntimeExtension(manifest, {
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });

    expect(result.ok, result.error).toBe(true);
    expect(loadedModules).toEqual([
      "blob:http://localhost/blocked-entry",
      entryHashOf(ENTRY_CONTENT)
    ]);
    expect(stub.revoke).toHaveBeenCalledWith(
      "blob:http://localhost/blocked-entry"
    );
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0]![0])).toMatch(/回退.*入口 URL/);
    expect(fetchMock.calls.filter(url => url.includes("/entry.js"))).toEqual([
      entryHashOf(ENTRY_CONTENT)
    ]);
  });

  it("入口含相对导入（非自包含单文件）时回退入口 URL import，不创建 blob URL", async () => {
    const stub = stubObjectUrl(() => "blob:http://localhost/unused-entry");
    urlStub = stub;
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const relativeEntry = [
      'import { helper } from "./helper.js";',
      'export default { id: "acme-crm", name: String(helper) };'
    ].join("\n");
    const manifest = buildManifest({
      styles: ["style.css"],
      files: {
        "entry.js": sha256(relativeEntry),
        "style.css": sha256(STYLE_CONTENT)
      }
    });
    const fetchMock = createFetchMock({
      [ENTRY_URL]: relativeEntry,
      [STYLE_URL]: STYLE_CONTENT
    });
    const loadedUrls: string[] = [];
    const result = await loadRuntimeExtension(manifest, {
      fetchImpl: fetchMock.fetchImpl,
      loadModule: async url => {
        loadedUrls.push(url);
        return { default: buildDefinition("acme-crm", { version: "1.0.0" }) };
      }
    });

    expect(result.ok, result.error).toBe(true);
    expect(stub.create).not.toHaveBeenCalled();
    expect(stub.revoke).not.toHaveBeenCalled();
    expect(loadedUrls).toEqual([
      `${ENTRY_URL}?v=${sha256(relativeEntry).slice(0, 16)}`
    ]);
    expect(String(warnSpy.mock.calls[0]![0])).toMatch(/相对导入/);
  });

  it("blob URL 导入超时不回退入口 URL，返回 008 并 revoke", async () => {
    const stub = stubObjectUrl(() => "blob:http://localhost/slow-entry");
    urlStub = stub;
    const { manifest, routes } = manifestWithChecksums();
    const fetchMock = createFetchMock(routes);
    const loadedUrls: string[] = [];
    const result = await loadRuntimeExtension(manifest, {
      fetchImpl: fetchMock.fetchImpl,
      timeoutMs: 10,
      loadModule: url => {
        loadedUrls.push(url);
        return new Promise<{ default?: unknown }>(() => undefined);
      }
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe(RUNTIME_EXTENSION_ERROR_CODES.timeout);
    expect(loadedUrls).toEqual(["blob:http://localhost/slow-entry"]);
    expect(stub.revoke).toHaveBeenCalledWith(
      "blob:http://localhost/slow-entry"
    );
  });
});
