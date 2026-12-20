import { describe, expect, it } from "vitest";

import {
  buildModuleIdentity,
  moduleCombinationSignature
} from "./moduleSignature.ts";
import type { ModuleManifest } from "../scripts/module-manifest-lib.mjs";

const FIXTURE: ModuleManifest = {
  schemaVersion: 1,
  modules: [
    { id: "core_base", level: "core", depends: [] },
    { id: "alpha", level: "core", depends: [] },
    { id: "beta", level: "optional", depends: ["core_base"] }
  ],
  ownership: { views: {}, api: {}, i18n: {} }
};

describe("模块组合签名", () => {
  it("与后端同一测试向量一致", () => {
    // 后端 tests/unit/common/test_modules.py::test_module_signature_vector_matches_frontend 同值
    expect(moduleCombinationSignature(FIXTURE, ["alpha", "beta"])).toBe(
      "d71042cc4365e186"
    );
  });

  it("按 id 排序且忽略未在清单中的 id；集合变化签名变化", () => {
    const a = moduleCombinationSignature(FIXTURE, ["beta", "alpha"]);
    const b = moduleCombinationSignature(FIXTURE, ["alpha"]);
    expect(a).toBe("d71042cc4365e186");
    expect(b).not.toBe(a);
    expect(moduleCombinationSignature(FIXTURE, ["alpha", "ghost"])).toBe(b);
    expect(b).toHaveLength(16);
  });

  it("buildModuleIdentity 输出签名与排序后的启用 id 列表", () => {
    const identity = buildModuleIdentity(FIXTURE, {
      preset: "core",
      enabled: ["beta", "alpha"],
      disabled: ["core_base"]
    });
    expect(identity).toEqual({
      signature: "d71042cc4365e186",
      moduleIds: ["alpha", "beta"]
    });
  });
});
