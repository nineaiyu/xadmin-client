import { beforeEach, describe, expect, it, vi } from "vitest";
import { isRef } from "vue";
import EditPen from "~icons/ep/edit-pen";
import Delete from "~icons/ep/delete";
import View from "~icons/ep/view";
import FileList from "~icons/ri/file-list-3-line";
import { buildDefaultOperationButtons } from "../plusPageOperationButtons";
import type { OperationButtonsRow } from "../../components/ButtonOperation";

const mocks = vi.hoisted(() => ({
  t: vi.fn((key: string) => key),
  useRenderIcon: vi.fn((icon: unknown) => ({ icon })),
  handleShowChangeHistory: vi.fn()
}));

vi.mock("@/components/ReIcon/src/hooks", () => ({
  useRenderIcon: mocks.useRenderIcon
}));
vi.mock("../handle-history", () => ({
  handleShowChangeHistory: mocks.handleShowChangeHistory
}));

type Params = Parameters<typeof buildDefaultOperationButtons>[0];
type Row = Record<string, unknown>;

const FULL_AUTH = {
  list: true,
  retrieve: true,
  create: true,
  update: true,
  partialUpdate: true,
  destroy: true,
  changeHistory: true
};

function build(overrides: Partial<Params> = {}) {
  const actions = {
    handleAddOrEdit: vi.fn(),
    handleDelete: vi.fn(),
    handleDetail: vi.fn(),
    onRowAction: vi.fn()
  };
  const api = { baseApi: "/api/v1/post/" };
  const buttons = buildDefaultOperationButtons({
    t: mocks.t,
    api,
    auth: FULL_AUTH,
    hideEdit: false,
    hideDetail: false,
    hideChangeHistory: false,
    hasDetailFetch: false,
    ...actions,
    ...overrides
  });
  return { buttons, actions, api };
}

const byCode = (buttons: OperationButtonsRow[], code: string) =>
  buttons.find(button => button.code === code) as OperationButtonsRow;

/** show 兼容静态值与按行函数两种形态 */
const showOf = (button: OperationButtonsRow, row: Row = {}) =>
  typeof button.show === "function"
    ? (button.show as (row: Row) => unknown)(row)
    : button.show;

const click = (
  button: OperationButtonsRow,
  row: Row,
  loading: { value: boolean } = { value: false }
) =>
  button.onClick?.({
    e: new MouseEvent("click"),
    row,
    loading,
    buttonRow: button
  });

describe("buildDefaultOperationButtons 按钮清单", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("固定返回 编辑 / 删除 / 详情 / 变更历史 四个按钮，排序位依次为 -30 / -20 / -10 / -5", () => {
    const { buttons } = build();

    expect(buttons.map(button => button.code)).toEqual([
      "update",
      "delete",
      "detail",
      "changeHistory"
    ]);
    expect(buttons.map(button => button.index)).toEqual([-30, -20, -10, -5]);
  });

  it("文案：按钮文字为懒求值的计算引用，确认框 / tooltip 文案在装配时取静态字符串", () => {
    const { buttons } = build();

    // text 是 computed：装配时不求值，静态文案当场求值
    expect(mocks.t.mock.calls.map(([key]) => key)).toEqual([
      "buttons.confirmDelete",
      "buttons.detail",
      "buttons.detail",
      "buttons.changeHistory"
    ]);

    const update = byCode(buttons, "update");
    const del = byCode(buttons, "delete");
    const history = byCode(buttons, "changeHistory");
    expect(isRef(update.text)).toBe(true);
    expect(isRef(del.text)).toBe(true);
    expect(isRef(history.text)).toBe(true);
    expect(mocks.t).not.toHaveBeenCalledWith("buttons.edit");
    expect((update.text as { value: string }).value).toBe("buttons.edit");
    expect(mocks.t).toHaveBeenCalledWith("buttons.edit");
    expect((del.text as { value: string }).value).toBe("buttons.delete");
    expect((history.text as { value: string }).value).toBe(
      "buttons.changeHistory"
    );
    expect(del.confirm).toEqual({ title: "buttons.confirmDelete" });
    expect(history.tooltip).toEqual({ content: "buttons.changeHistory" });
  });

  it("详情为 icon-only 按钮：无文字，tooltip 文案兼作可访问名", () => {
    const detail = byCode(build().buttons, "detail");

    expect(detail.text).toBeUndefined();
    expect(detail.tooltip).toEqual({ content: "buttons.detail" });
    expect(detail.props).toMatchObject({ "aria-label": "buttons.detail" });
  });

  it("按钮形态：均为 link 文本按钮，颜色语义依次为 primary / danger / primary / info", () => {
    const { buttons } = build();

    expect(buttons.map(button => button.props)).toEqual([
      { type: "primary", icon: { icon: EditPen }, link: true },
      { type: "danger", icon: { icon: Delete }, link: true },
      {
        type: "primary",
        icon: { icon: View },
        link: true,
        "aria-label": "buttons.detail"
      },
      { type: "info", icon: { icon: FileList }, link: true }
    ]);
    expect(mocks.useRenderIcon.mock.calls.map(([icon]) => icon)).toEqual([
      EditPen,
      Delete,
      View,
      FileList
    ]);
  });
});

describe("buildDefaultOperationButtons 显隐", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("编辑：update 权限位单独命中即显示", () => {
    const { buttons } = build({ auth: { update: true } });

    expect(showOf(byCode(buttons, "update"))).toBe(true);
    expect(showOf(byCode(buttons, "delete"))).toBe(false);
    expect(showOf(byCode(buttons, "detail"))).toBe(false);
  });

  it("编辑：无更新权限位时不显示，且不调用行级准入", () => {
    const editAllowed = vi.fn(() => true);
    const { buttons } = build({ auth: { list: true }, editAllowed });

    expect(showOf(byCode(buttons, "update"))).toBe(false);
    expect(editAllowed).not.toHaveBeenCalled();
  });

  it("编辑：hideEdit 收敛时不调用行级准入", () => {
    const editAllowed = vi.fn(() => true);
    const { buttons } = build({ hideEdit: true, editAllowed });

    expect(showOf(byCode(buttons, "update"))).toBe(false);
    expect(editAllowed).not.toHaveBeenCalled();
  });

  it("编辑：行级准入返回 false 的行不显示编辑", () => {
    const editAllowed = vi.fn((row: Row) => row.status !== "locked");
    const { buttons } = build({ editAllowed });

    expect(showOf(byCode(buttons, "update"), { status: "open" })).toBe(true);
    expect(showOf(byCode(buttons, "update"), { status: "locked" })).toBe(false);
    expect(editAllowed).toHaveBeenCalledTimes(2);
  });

  it("删除：按 destroy 权限位显隐", () => {
    const allowed = build({ auth: { destroy: true } }).buttons;
    const denied = build({ auth: { list: true } }).buttons;

    expect(showOf(byCode(allowed, "delete"))).toBe(true);
    expect(showOf(byCode(denied, "delete"))).toBe(false);
  });

  it("详情：list 或 retrieve 任一命中即显示", () => {
    expect(
      showOf(byCode(build({ auth: { list: true } }).buttons, "detail"))
    ).toBe(true);
    expect(
      showOf(byCode(build({ auth: { retrieve: true } }).buttons, "detail"))
    ).toBe(true);
    expect(
      showOf(byCode(build({ auth: { destroy: true } }).buttons, "detail"))
    ).toBe(false);
  });

  it("详情：hideDetail 收敛为静态 false（不再看权限位）", () => {
    const hidden = byCode(build({ hideDetail: true }).buttons, "detail");

    expect(hidden.show).toBe(false);
  });

  it("变更历史：按 changeHistory 权限位显隐，hideChangeHistory 收敛为静态 false", () => {
    expect(showOf(byCode(build().buttons, "changeHistory"))).toBe(true);
    expect(
      showOf(byCode(build({ auth: { list: true } }).buttons, "changeHistory"))
    ).toBe(false);
    expect(
      byCode(build({ hideChangeHistory: true }).buttons, "changeHistory").show
    ).toBe(false);
  });
});

describe("buildDefaultOperationButtons 点击", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("编辑：先标记行操作，再以编辑态打开弹层", () => {
    const calls: string[] = [];
    const onRowAction = vi.fn(() => calls.push("mark"));
    const handleAddOrEdit = vi.fn(() => calls.push("edit"));
    const row = { pk: 1 };
    const { buttons } = build({ onRowAction, handleAddOrEdit });

    click(byCode(buttons, "update"), row);

    expect(calls).toEqual(["mark", "edit"]);
    expect(onRowAction).toHaveBeenCalledWith(row);
    expect(handleAddOrEdit).toHaveBeenCalledWith(false, row);
  });

  it("编辑：未提供行操作回调时直接打开弹层", () => {
    const { buttons, actions } = build({ onRowAction: undefined });

    click(byCode(buttons, "update"), { pk: 1 });

    expect(actions.handleAddOrEdit).toHaveBeenCalledWith(false, { pk: 1 });
  });

  it("删除：点击即进入 loading，删除流程的收尾回调复位 loading", () => {
    const { buttons, actions } = build();
    const row = { pk: 1 };
    const loading = { value: false };

    click(byCode(buttons, "delete"), row, loading);

    expect(loading.value).toBe(true);
    expect(actions.handleDelete).toHaveBeenCalledTimes(1);
    expect(actions.handleDelete.mock.calls[0][0]).toBe(row);
    const requestEnd = actions.handleDelete.mock.calls[0][1] as () => void;

    requestEnd();

    expect(loading.value).toBe(false);
  });

  it("详情（无兜底拉取）：标记行操作后直接打开详情，loading 不介入", async () => {
    const { buttons, actions } = build();
    const row = { pk: 1 };
    const loading = { value: false };

    click(byCode(buttons, "detail"), row, loading);
    await Promise.resolve();

    expect(actions.onRowAction).toHaveBeenCalledWith(row);
    expect(actions.handleDetail).toHaveBeenCalledWith(row);
    expect(actions.handleDetail).toHaveBeenCalledTimes(1);
    expect(loading.value).toBe(false);
  });

  it("变更历史：以当前页 api 与行打开行级变更历史", () => {
    const { buttons, api } = build();
    const row = { pk: 1 };

    click(byCode(buttons, "changeHistory"), row);

    expect(mocks.handleShowChangeHistory).toHaveBeenCalledWith({
      t: mocks.t,
      api,
      row
    });
  });
});
