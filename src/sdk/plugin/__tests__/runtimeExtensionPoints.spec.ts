import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetExtensions } from "../extension";
import {
  registerExtensionPoint,
  unregisterExtensionPoint,
  unregisterExtensionPointsByOwner
} from "../extensionPoints";
import {
  getLoadedRuntimeExtension,
  loadRuntimeExtension,
  reloadRuntimeExtension,
  resetRuntimeExtensions,
  unloadRuntimeExtension
} from "../runtime";
import {
  buildDefinition,
  buildManifest,
  createLoadModule,
  sha256
} from "./runtimeTestUtils";

/**
 * 扩展点定义的归属与 runtime 生命周期：
 * 入口模块在求值期调用 `registerExtensionPoint(def, { owner })` 注册扩展点，
 * 卸载 / 重载时由加载器清理，避免重载后入口再次注册时抛「扩展点已注册」。
 */

const EXT_ID = "acme-crm";
const POINT_ID = "acme.toolbar";
const ENTRY_URL = "/api/xadmin/extensions/acme-crm/1.0.0/entry.js";

/** 带 files 哈希的清单：入口哈希不同即入口 URL 不同（模块必然重新求值） */
function manifestOf(entryContent: string) {
  return buildManifest({
    files: { "entry.js": sha256(entryContent) }
  });
}

/** 模拟入口模块求值：注册扩展点后导出扩展定义；可指定求值期在何处抛错 */
function entryModule(options: {
  label: string;
  points?: Array<{ id: string; version?: string }>;
  failAfter?: string;
}) {
  return async () => {
    for (const point of options.points ?? [{ id: POINT_ID }]) {
      registerExtensionPoint(point, { owner: EXT_ID });
      if (options.failAfter === point.id) {
        throw new Error(`入口求值失败：${point.id}`);
      }
    }
    return {
      default: buildDefinition(EXT_ID, {
        version: "1.0.0",
        slot: options.label
      })
    };
  };
}

/** 扩展点定义是否仍存在：存在时重复注册会 fail-fast */
function pointExists(id: string): boolean {
  try {
    registerExtensionPoint({ id });
  } catch {
    return true;
  }
  unregisterExtensionPoint(id);
  return false;
}

describe("runtime 扩展入口注册的扩展点随卸载 / 重载清理", () => {
  beforeEach(() => {
    resetExtensions();
    resetRuntimeExtensions();
  });

  afterEach(() => {
    resetRuntimeExtensions();
    resetExtensions();
    vi.restoreAllMocks();
  });

  it("卸载 runtime 扩展会清理其入口注册的扩展点；卸载后重载同一入口不再报「扩展点已注册」", async () => {
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition(EXT_ID, { version: "1.0.0" }) }
    });
    // 每次调用都重新执行入口求值期的注册副作用
    const entry = async (url: string) => {
      const loaded = await loadModule(url);
      registerExtensionPoint({ id: POINT_ID, version: "1" }, { owner: EXT_ID });
      return loaded;
    };

    expect(
      (
        await loadRuntimeExtension(buildManifest(), {
          verifyChecksums: false,
          loadModule: entry
        })
      ).ok
    ).toBe(true);
    expect(pointExists(POINT_ID)).toBe(true);

    unloadRuntimeExtension(EXT_ID);

    expect(pointExists(POINT_ID)).toBe(false);

    const reloaded = await loadRuntimeExtension(buildManifest(), {
      verifyChecksums: false,
      loadModule: entry
    });

    expect(reloaded.ok, reloaded.error).toBe(true);
    expect(reloaded.code).not.toBe("XADM-EXT-005");
    expect(pointExists(POINT_ID)).toBe(true);
    expect(
      warnSpy.mock.calls.some(call => String(call[0]).includes("扩展点已注册"))
    ).toBe(false);
  });

  it("不卸载直接重载（入口内容变化）：先摘除旧扩展点再求值新入口，入口重新注册不报错", async () => {
    const first = manifestOf("export default 1;");
    const second = manifestOf("export default 2;");
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition(EXT_ID, { version: "1.0.0" }) }
    });
    const registered: string[] = [];
    const entry = async (url: string) => {
      const loaded = await loadModule(url);
      registerExtensionPoint({ id: POINT_ID, version: "2" }, { owner: EXT_ID });
      registered.push(url);
      return loaded;
    };

    expect(
      (
        await loadRuntimeExtension(first, {
          verifyChecksums: false,
          loadModule: entry
        })
      ).ok
    ).toBe(true);
    const firstUrl = registered[0]!;

    const reload = await reloadRuntimeExtension(EXT_ID, {
      manifest: second,
      verifyChecksums: false,
      loadModule: entry
    });

    expect(reload.ok, reload.error).toBe(true);
    // 入口 URL 随内容哈希变化，入口被重新求值并重新注册扩展点
    expect(registered).toHaveLength(2);
    expect(registered[1]).not.toBe(firstUrl);
    expect(pointExists(POINT_ID)).toBe(true);
  });

  it("重载的新入口求值失败：旧扩展与旧扩展点保持，半注册的扩展点不残留", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const first = manifestOf("export default 1;");
    const second = manifestOf("export default 2;");
    expect(
      (
        await loadRuntimeExtension(first, {
          verifyChecksums: false,
          loadModule: entryModule({ label: "first" })
        })
      ).ok
    ).toBe(true);
    expect(pointExists(POINT_ID)).toBe(true);

    const reload = await reloadRuntimeExtension(EXT_ID, {
      manifest: second,
      verifyChecksums: false,
      loadModule: entryModule({
        label: "second",
        points: [{ id: "acme.extra" }, { id: POINT_ID }],
        failAfter: "acme.extra"
      })
    });

    expect(reload.ok).toBe(false);
    expect(reload.code).toBe("XADM-EXT-005");
    // 旧扩展保持 loaded
    expect(
      getLoadedRuntimeExtension(EXT_ID)?.definition.contributions
        ?.shellSlots?.[0]?.slot
    ).toBe("first");
    // 旧扩展点恢复、求值中途注册的扩展点被清理
    expect(pointExists(POINT_ID)).toBe(true);
    expect(pointExists("acme.extra")).toBe(false);
    expect(unregisterExtensionPointsByOwner(EXT_ID).map(def => def.id)).toEqual(
      [POINT_ID]
    );
  });

  it("入口 URL 未变（同版本同内容）的重载不摘除扩展点，也不依赖入口重新求值", async () => {
    const manifest = manifestOf("export default 1;");
    expect(
      (
        await loadRuntimeExtension(manifest, {
          verifyChecksums: false,
          loadModule: entryModule({ label: "same" })
        })
      ).ok
    ).toBe(true);

    // 同 URL 在浏览器模块映射中命中缓存：入口不会重新求值，也就不会重新注册
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: {
        default: buildDefinition(EXT_ID, { version: "1.0.0", slot: "same" })
      }
    });
    const reload = await reloadRuntimeExtension(EXT_ID, {
      manifest,
      verifyChecksums: false,
      loadModule
    });

    expect(reload.ok, reload.error).toBe(true);
    expect(pointExists(POINT_ID)).toBe(true);
  });

  it("未声明归属的扩展点不随扩展卸载清理（宿主 / 静态注册的扩展点不受影响）", async () => {
    registerExtensionPoint({ id: "host.static.point" });
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition(EXT_ID, { version: "1.0.0" }) }
    });
    expect(
      (
        await loadRuntimeExtension(buildManifest(), {
          verifyChecksums: false,
          loadModule
        })
      ).ok
    ).toBe(true);

    unloadRuntimeExtension(EXT_ID);

    expect(pointExists("host.static.point")).toBe(true);
    unregisterExtensionPoint("host.static.point");
  });
});
