import { describe, expect, it } from "vitest";
import {
  DEFAULT_RUNTIME_EXTENSION_HOST_VERSION,
  satisfiesVersionRange
} from "../runtimeVersion";

describe("satisfiesVersionRange", () => {
  it("默认宿主版本与协议一致", () => {
    expect(DEFAULT_RUNTIME_EXTENSION_HOST_VERSION).toBe("5.1.1");
  });

  it("空范围表示不约束", () => {
    expect(satisfiesVersionRange("5.1.1", undefined)).toBe(true);
    expect(satisfiesVersionRange("5.1.1", "")).toBe(true);
    expect(satisfiesVersionRange("5.1.1", "   ")).toBe(true);
  });

  it("caret 范围：^x / ^x.y / ^x.y.z 与 0.x 特例", () => {
    expect(satisfiesVersionRange("5.1.1", "^5.1")).toBe(true);
    expect(satisfiesVersionRange("5.1.1", "^5")).toBe(true);
    expect(satisfiesVersionRange("5.9.9", "^5.1")).toBe(true);
    expect(satisfiesVersionRange("6.0.0", "^5.1")).toBe(false);
    expect(satisfiesVersionRange("5.0.9", "^5.1")).toBe(false);
    expect(satisfiesVersionRange("0.2.5", "^0.2.3")).toBe(true);
    expect(satisfiesVersionRange("0.3.0", "^0.2.3")).toBe(false);
    expect(satisfiesVersionRange("0.0.3", "^0.0.3")).toBe(true);
    expect(satisfiesVersionRange("0.0.4", "^0.0.3")).toBe(false);
    expect(satisfiesVersionRange("0.9.0", "^0")).toBe(true);
    expect(satisfiesVersionRange("1.0.0", "^0")).toBe(false);
  });

  it("tilde 范围：~x / ~x.y / ~x.y.z", () => {
    expect(satisfiesVersionRange("1.2.3", "~1.2.3")).toBe(true);
    expect(satisfiesVersionRange("1.2.9", "~1.2.3")).toBe(true);
    expect(satisfiesVersionRange("1.3.0", "~1.2.3")).toBe(false);
    expect(satisfiesVersionRange("1.2.5", "~1.2")).toBe(true);
    expect(satisfiesVersionRange("1.3.0", "~1.2")).toBe(false);
    expect(satisfiesVersionRange("1.9.0", "~1")).toBe(true);
    expect(satisfiesVersionRange("2.0.0", "~1")).toBe(false);
  });

  it("比较器组合：>=,< 与空白分隔", () => {
    expect(satisfiesVersionRange("5.1.1", ">=5.1,<6")).toBe(true);
    expect(satisfiesVersionRange("6.0.0", ">=5.1,<6")).toBe(false);
    expect(satisfiesVersionRange("5.0.9", ">=5.1,<6")).toBe(false);
    expect(satisfiesVersionRange("5.1.1", ">=5.1 <6")).toBe(true);
    expect(satisfiesVersionRange("5.1.1", ">5.1.0 <=5.1.1")).toBe(true);
    expect(satisfiesVersionRange("5.1.1", ">5.1.1")).toBe(false);
    expect(satisfiesVersionRange("5.1.1", ">=5.1 || <4")).toBe(true);
    expect(satisfiesVersionRange("3.9.9", ">=5.1 || <4")).toBe(true);
    expect(satisfiesVersionRange("4.5.0", ">=5.1 || <4")).toBe(false);
  });

  it("精确版本与 SDK 版本形态", () => {
    expect(satisfiesVersionRange("5.1.1", "5.1.1")).toBe(true);
    expect(satisfiesVersionRange("5.1.2", "5.1.1")).toBe(false);
    expect(satisfiesVersionRange("5.1.1", "=5.1.1")).toBe(true);
    expect(satisfiesVersionRange("1", "^1")).toBe(true);
    expect(satisfiesVersionRange("1", "1")).toBe(true);
    expect(satisfiesVersionRange("1", "^2")).toBe(false);
    expect(satisfiesVersionRange("1", ">=1.0.0")).toBe(true);
  });

  it("无法解析的范围或版本按不满足处理", () => {
    expect(satisfiesVersionRange("5.1.1", "abc")).toBe(false);
    expect(satisfiesVersionRange("5.1.1", "^")).toBe(false);
    expect(satisfiesVersionRange("5.1.1", ">=")).toBe(false);
    expect(satisfiesVersionRange("5.1.1", ">=5.x")).toBe(false);
    expect(satisfiesVersionRange("not-a-version", "^1")).toBe(false);
    expect(satisfiesVersionRange("5.1.1", "^1.0.0 ||")).toBe(false);
  });
});
