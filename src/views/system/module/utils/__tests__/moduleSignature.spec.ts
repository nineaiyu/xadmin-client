import { describe, expect, it } from "vitest";

import type { SystemModulesData } from "@/api/system/modules";
import { compareModuleSignature } from "../moduleSignature";

function modules(): Pick<SystemModulesData, "module_signature" | "modules"> {
  return {
    module_signature: "aaaaaaaaaaaaaaaa",
    modules: [
      {
        id: "chat",
        label: "聊天室",
        level: "optional",
        depends: [],
        menus: 1,
        routes: 1,
        enabled: true,
        package_disabled: false,
        note: ""
      },
      {
        id: "ai",
        label: "AI",
        level: "optional",
        depends: [],
        menus: 1,
        routes: 1,
        enabled: false,
        package_disabled: false,
        note: ""
      }
    ]
  };
}

describe("模块组合签名比对", () => {
  it("签名一致时不告警", () => {
    const result = compareModuleSignature(modules(), {
      signature: "aaaaaaaaaaaaaaaa",
      moduleIds: ["chat"]
    });
    expect(result.mismatch).toBe(false);
    expect(result.missingInBuild).toEqual([]);
    expect(result.extraInBuild).toEqual([]);
  });

  it("签名不一致时列出双方签名与模块差异", () => {
    const result = compareModuleSignature(modules(), {
      signature: "bbbbbbbbbbbbbbbb",
      moduleIds: ["ai"]
    });
    expect(result.mismatch).toBe(true);
    expect(result.backendSignature).toBe("aaaaaaaaaaaaaaaa");
    expect(result.buildSignature).toBe("bbbbbbbbbbbbbbbb");
    expect(result.missingInBuild).toEqual(["chat"]);
    expect(result.extraInBuild).toEqual(["ai"]);
  });

  it("任一方缺少签名身份时不误报", () => {
    expect(
      compareModuleSignature(modules(), { signature: "", moduleIds: [] })
        .mismatch
    ).toBe(false);
    expect(
      compareModuleSignature(
        { module_signature: "", modules: [] },
        { signature: "aaaaaaaaaaaaaaaa", moduleIds: [] }
      ).mismatch
    ).toBe(false);
  });
});
