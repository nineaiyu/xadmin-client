import { describe, expect, it } from "vitest";
import {
  RUNTIME_SHARED_MODULES,
  RUNTIME_SHARED_SPECIFIERS
} from "../../src/sdk/plugin/runtimeShared";
import { SHARED_RUNTIME_EXTERNALS } from "../../packages/xadmin-cli/src/build-runtime-extension.mjs";
import {
  ALLOWED_EXTENSION_PACKAGES,
  SHARED_RUNTIME_SPECIFIERS as BOUNDARY_RUNTIME_SPECIFIERS
} from "../../scripts/lib/extension-boundary-allowlist.mjs";
import runtimeSharedManifest from "../../packages/xadmin-cli/src/runtime-shared.json";
import sdkPackage from "../../packages/xadmin-sdk/package.json";

/**
 * 共享运行时唯一清单的一致性守护：宿主 import map、CLI 外置白名单、
 * 扩展边界门禁必须都从 runtime-shared.json 派生，避免再出现
 * “文档/门禁放行、真实宿主 import map 没有”的漂移。
 */
describe("runtime 共享运行时唯一清单", () => {
  it("宿主 / CLI / 边界门禁与 runtime-shared.json 完全一致", () => {
    expect(RUNTIME_SHARED_MODULES).toEqual(runtimeSharedManifest.modules);
    expect(RUNTIME_SHARED_SPECIFIERS).toEqual(
      runtimeSharedManifest.modules.map(item => item.specifier)
    );
    expect(SHARED_RUNTIME_EXTERNALS).toEqual([...RUNTIME_SHARED_SPECIFIERS]);
    expect(BOUNDARY_RUNTIME_SPECIFIERS).toEqual([...RUNTIME_SHARED_SPECIFIERS]);
    expect(ALLOWED_EXTENSION_PACKAGES).toEqual(
      RUNTIME_SHARED_SPECIFIERS.filter(
        specifier => specifier !== "@xadmin-io/sdk"
      )
    );
  });

  it("清单包含宿主共享图标，且说明符 / shim / 产物文件名无重复", () => {
    expect(RUNTIME_SHARED_SPECIFIERS).toContain("@element-plus/icons-vue");
    expect(RUNTIME_SHARED_SPECIFIERS).toContain("echarts");
    expect(new Set(RUNTIME_SHARED_SPECIFIERS).size).toBe(
      RUNTIME_SHARED_SPECIFIERS.length
    );
    expect(new Set(RUNTIME_SHARED_MODULES.map(item => item.shim)).size).toBe(
      RUNTIME_SHARED_MODULES.length
    );
    expect(
      new Set(RUNTIME_SHARED_MODULES.map(item => item.buildFile)).size
    ).toBe(RUNTIME_SHARED_MODULES.length);
    expect(
      RUNTIME_SHARED_MODULES.find(
        item => item.specifier === "@element-plus/icons-vue"
      )
    ).toEqual({
      specifier: "@element-plus/icons-vue",
      shim: "element-plus-icons-vue.ts",
      buildFile: "element-plus-icons-vue.js"
    });
  });

  it("SDK peerDependencies 恰好是宿主共享运行时（不含自身）且全部 optional", () => {
    const expectedPeers = RUNTIME_SHARED_SPECIFIERS.filter(
      specifier => specifier !== "@xadmin-io/sdk"
    ).sort();
    const peers = sdkPackage.peerDependencies as Record<string, string>;
    const peerMeta = sdkPackage.peerDependenciesMeta as Record<
      string,
      { optional?: boolean }
    >;
    expect(Object.keys(peers).sort()).toEqual(expectedPeers);
    for (const peer of expectedPeers) {
      expect(peerMeta[peer]?.optional).toBe(true);
    }
  });
});
