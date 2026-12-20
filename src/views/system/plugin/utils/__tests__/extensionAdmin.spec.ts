import { describe, expect, it } from "vitest";
import {
  extensionRowKey,
  isExtensionArchive,
  mergeExtensionProblems
} from "../extensionAdmin";

describe("extensionAdmin 纯逻辑", () => {
  it("isExtensionArchive 仅接受 .zip（忽略大小写）", () => {
    expect(isExtensionArchive(new File(["x"], "acme.zip"))).toBe(true);
    expect(isExtensionArchive(new File(["x"], "ACME.ZIP"))).toBe(true);
    expect(isExtensionArchive(new File(["x"], "acme.xadminpkg"))).toBe(false);
  });

  it("mergeExtensionProblems 合并去重并保留顺序", () => {
    const first = { code: "XADM-PKG-101", message: "bad", path: "/a" };
    const second = { code: "XADM-PKG-102", message: "worse" };
    const merged = mergeExtensionProblems([first], undefined, [first, second]);
    expect(merged).toEqual([first, second]);
  });

  it("extensionRowKey 按 id 与版本拼接", () => {
    expect(extensionRowKey("acme_ext", "1.0.0")).toBe("acme_ext:1.0.0");
  });
});
