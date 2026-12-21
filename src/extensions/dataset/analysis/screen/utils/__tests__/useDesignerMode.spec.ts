import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import type { ScreenItem } from "@/extensions/dataset/api/dataset/analysis";

const mocks = vi.hoisted(() => ({ hasAuth: vi.fn(() => true) }));

vi.mock("@/router/utils", () => ({ hasAuth: mocks.hasAuth }));

import { useDesignerMode } from "../useDesignerMode";

/**
 * 设计器模式 / 写权限守卫 / 编辑序号的拆分契约。
 *
 * 重点钉住三件事（都是保存链路的前置条件，出错时表现为「该拦的没拦」或
 * 「保存 RTT 内的编辑被误判已保存」）：
 * 1. 切到未保存的模式即标脏；
 * 2. 切走又切回已保存模式且期间无其它编辑时，脏标记复位；
 * 3. 期间出现过其它编辑则保持脏；只读由 `is_owner` 与写权限共同决定。
 */

const screen = (over: Partial<ScreenItem> = {}) =>
  ref<ScreenItem | null>({
    pk: "s1",
    name: "大屏",
    dashboards: [],
    interval: 10,
    refresh: 10,
    visibility: "shared",
    layout_mode: "grid",
    ...over
  } as ScreenItem);

const setup = (over: Partial<ScreenItem> = {}) => {
  const current = screen(over);
  const dirty = ref(false);
  const clearSelection = vi.fn();
  const api = useDesignerMode({ screen: current, dirty, clearSelection });
  return { ...api, current, dirty, clearSelection };
};

describe("useDesignerMode 模式切换", () => {
  it("切到未保存的模式即标脏，并清空两侧选中", () => {
    const { mode, switchMode, dirty, clearSelection, editSeq } = setup();

    switchMode("free");

    expect(mode.value).toBe("free");
    expect(dirty.value).toBe(true);
    expect(clearSelection).toHaveBeenCalledTimes(1);
    expect(editSeq()).toBe(1);
  });

  it("切走又切回已保存模式且期间无编辑：脏标记复位", () => {
    const { switchMode, dirty } = setup();

    switchMode("free");
    expect(dirty.value).toBe(true);

    switchMode("grid");

    expect(dirty.value).toBe(false);
  });

  it("期间有其它编辑时切回不清脏", () => {
    const { switchMode, markDirty, dirty } = setup();

    switchMode("free");
    markDirty();
    switchMode("grid");

    expect(dirty.value).toBe(true);
  });

  it("同一模式重复切换不产生新编辑序号", () => {
    const { switchMode, editSeq } = setup();

    switchMode("grid");

    expect(editSeq()).toBe(0);
  });
});

describe("useDesignerMode 写权限守卫", () => {
  it("有写权限且记录属于本人时可编辑", () => {
    const { readonly, locked } = setup({ is_owner: true });

    expect(readonly.value).toBe(false);
    expect(locked.value).toBe(false);
  });

  it("非创建者记录进入即只读", () => {
    const { readonly, locked } = setup({ is_owner: false });

    expect(readonly.value).toBe(true);
    expect(locked.value).toBe(true);
  });

  it("缺写权限时只读", () => {
    mocks.hasAuth.mockReturnValueOnce(false);
    const { readonly } = setup();

    expect(readonly.value).toBe(true);
  });

  it("预览态与只读同锁（写入类动作禁用）", () => {
    const { preview, locked } = setup({ is_owner: true });

    preview.value = true;

    expect(locked.value).toBe(true);
  });
});
