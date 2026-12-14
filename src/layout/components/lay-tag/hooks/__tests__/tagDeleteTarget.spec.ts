import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouteConfigs } from "../../../../types";

const mocks = vi.hoisted(() => ({ tagsVisitHistory: true }));

vi.mock("@/utils/preferences", () => ({
  readConfigurePreferences: () => ({
    tagsVisitHistory: mocks.tagsVisitHistory
  })
}));

import { pushVisitHistory } from "@/utils/visitHistory";
import { resolveVisitTarget } from "../tagDeleteTarget";

/** 页签栏行（落点判定只读 path） */
const tagsOf = (paths: string[]) =>
  paths.map(path => ({ path, name: path })) as RouteConfigs[];

beforeEach(() => {
  mocks.tagsVisitHistory = true;
  sessionStorage.clear();
});

describe("resolveVisitTarget", () => {
  it("关闭当前页签后回到最近访问过、且仍在页签栏中的页面", () => {
    ["/home", "/a", "/b", "/c"].forEach(pushVisitHistory);
    // 关闭 /c：剩余 [/home, /a, /b]，最近访问的是 /b
    expect(
      resolveVisitTarget(tagsOf(["/home", "/a", "/b", "/c"]), "/c")?.path
    ).toBe("/b");
  });

  it("最近访问的页面已被关闭时继续向前回溯", () => {
    ["/home", "/a", "/b"].forEach(pushVisitHistory);
    // /b 已不在页签栏：落点应为 /a
    expect(resolveVisitTarget(tagsOf(["/home", "/a", "/c"]), "/c")?.path).toBe(
      "/a"
    );
  });

  it("访问历史里没有页签栏内的页面时返回 undefined（回落到调用方默认落点）", () => {
    pushVisitHistory("/login-redirect");
    expect(resolveVisitTarget(tagsOf(["/home"]), "/c")).toBeUndefined();
  });

  it("页签访问历史开关关闭时不按访问顺序回落", () => {
    mocks.tagsVisitHistory = false;
    ["/home", "/a"].forEach(pushVisitHistory);
    expect(resolveVisitTarget(tagsOf(["/home", "/a"]), "/a")).toBeUndefined();
  });
});
