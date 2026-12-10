import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 顶栏未读徽标的底色令牌守护。
 *
 * 历史现场：徽标底色写 `var(--el-color-danger-dark-3)`，而 Element Plus 的色阶
 * 只派生到 dark-2 —— 变量不存在使 background-color 在计算期无效并退化为
 * transparent：亮色下白字落在白底上不可见，暗色顶栏反而能看到裸白字。
 * 徽标引用暗色调档时，必须确认该档由 ep-bridge 现场派生。
 */
describe("顶栏未读徽标底色", () => {
  const read = (path: string) =>
    readFileSync(resolve(process.cwd(), path), "utf-8");

  it("引用的 dark-3 色阶由 ep-bridge 派生（EP 自身只有 dark-2）", () => {
    const sfc = read("src/layout/components/lay-notice/index.vue");
    const bridge = read("src/style/tokens/ep-bridge.scss");
    const used = [...sfc.matchAll(/var\(--el-color-([a-z]+)-dark-3\)/g)].map(
      match => match[1]
    );

    expect(used.length).toBeGreaterThan(0);
    expect(bridge).toContain("--el-color-#{$name}-dark-3");
    for (const name of new Set(used)) {
      expect(bridge, `${name} 未在派生色阶映射中登记`).toContain(`"${name}":`);
    }
  });
});
