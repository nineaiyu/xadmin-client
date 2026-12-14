import { beforeEach, describe, expect, it } from "vitest";
import {
  clearVisitHistory,
  latestVisitedAmong,
  pushVisitHistory,
  removeVisitHistory
} from "./visitHistory";

beforeEach(() => {
  sessionStorage.clear();
});

describe("pushVisitHistory", () => {
  it("同一路径先去重再入栈（「上一个访问」语义不受重复访问污染）", () => {
    ["/a", "/b", "/a"].forEach(pushVisitHistory);
    expect(latestVisitedAmong(["/a", "/b"])).toBe("/a");
  });

  it("空路径不入栈", () => {
    pushVisitHistory("");
    expect(latestVisitedAmong([""])).toBe("");
  });
});

describe("latestVisitedAmong", () => {
  it("取候选集合中最近访问过的一条", () => {
    ["/a", "/b", "/c"].forEach(pushVisitHistory);
    expect(latestVisitedAmong(["/a", "/c"])).toBe("/c");
  });

  it("跳过不在候选集合内的历史记录（已关闭的页签不参与落点）", () => {
    ["/a", "/closed"].forEach(pushVisitHistory);
    expect(latestVisitedAmong(["/a"])).toBe("/a");
  });

  it("候选为空 / 无命中时返回空串", () => {
    pushVisitHistory("/a");
    expect(latestVisitedAmong([])).toBe("");
    expect(latestVisitedAmong(["/b"])).toBe("");
  });

  it("移除路径后不再参与落点", () => {
    ["/a", "/b"].forEach(pushVisitHistory);
    removeVisitHistory("/b");
    expect(latestVisitedAmong(["/a", "/b"])).toBe("/a");
  });

  it("清空后无历史", () => {
    pushVisitHistory("/a");
    clearVisitHistory();
    expect(latestVisitedAmong(["/a"])).toBe("");
  });
});
