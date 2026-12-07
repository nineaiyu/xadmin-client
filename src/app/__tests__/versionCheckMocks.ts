import { vi } from "vitest";

/**
 * 版本检测的懒加载依赖替身（version-rocket / chartTheme）。
 *
 * 使用方 spec 必须把本模块放在第一条 import，确保替身先于被测模块登记。
 */
const rocket = vi.hoisted(() => ({
  checkVersion: vi.fn(),
  unCheckVersion: vi.fn()
}));

const theme = vi.hoisted(() => ({
  epColor: vi.fn(() => "#409eff")
}));

vi.mock("version-rocket", () => rocket);
vi.mock("@/utils/chartTheme", () => theme);

export const versionRocket = rocket;
export const chartTheme = theme;
