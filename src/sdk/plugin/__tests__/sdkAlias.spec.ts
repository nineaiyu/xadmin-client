import { describe, expect, it } from "vitest";
import * as sdkAlias from "@xadmin-io/sdk";
import * as sdk from "@/sdk/plugin";

/**
 * `@xadmin-io/sdk` 公开说明符与兼容别名 `@/sdk/plugin` 指向同一 SDK 门面：
 * 导出名集合一致，且每个导出都是同一对象引用（共享实例，不复制实现）。
 */
describe("@xadmin-io/sdk 公开入口", () => {
  it("导出名与 @/sdk/plugin 一致", () => {
    expect(Object.keys(sdkAlias).sort()).toEqual(Object.keys(sdk).sort());
  });

  it("每个导出与 @/sdk/plugin 是同一引用", () => {
    const legacy = sdk as Record<string, unknown>;
    const alias = sdkAlias as Record<string, unknown>;
    for (const name of Object.keys(legacy)) {
      expect(alias[name], `导出 ${name} 与 @/sdk/plugin 不是同一引用`).toBe(
        legacy[name]
      );
    }
  });
});
