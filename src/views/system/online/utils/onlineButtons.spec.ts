import { describe, expect, it, vi } from "vitest";
import { createOnlineButtons } from "./onlineButtons";

/**
 * 在线会话页按钮装配守护：
 * - 工具栏只保留页面自建的「批量强制下线」（框架默认「批量删除」由 hook 关闭，
 *   两条同效入口并存会让操作者看到「删除」口径的确认文案）；
 * - 行内「退出登录」用单会话口径的确认文案，而不是默认的「确定删除？」；
 * - 强制下线按用户主键踢全部会话，creator 缺失时明确告警而不是回退会话行主键；
 * - 批量下线按勾选行会话 pk 提交（后端按用户去重），未勾选时不发请求。
 */

const mocks = vi.hoisted(() => ({
  handleOperation: vi.fn(),
  message: vi.fn(),
  useRenderIcon: vi.fn((icon: unknown) => ({ renderedIcon: icon }))
}));

vi.mock("@/components/RePlusPage", () => ({
  handleOperation: mocks.handleOperation
}));
vi.mock("@/components/ReIcon/src/hooks", () => ({
  useRenderIcon: mocks.useRenderIcon
}));
vi.mock("@/utils/message", () => ({ message: mocks.message }));

const ALL_AUTH = {
  destroy: true,
  forceLogout: true,
  batchForceLogout: true
};

type ButtonLike = {
  /** 生产类型为 string | number */
  code?: string | number;
  confirm?: { title?: unknown };
  props?: unknown;
  onClick?: unknown;
  show?: unknown;
  index?: number;
  /** 生产类型可能是字符串 / ref / 取值函数 */
  text?: unknown;
  update?: boolean;
  /** 测试专用：props 工厂调用时传入的按钮形状 */
  _?: unknown;
};

type OperationPropsLike = {
  width?: number;
  buttons?: ButtonLike[];
};

type ButtonsRef = { value: OperationPropsLike };

type LoadingRef = { value: boolean };

type ClickHandler = (params: {
  e: MouseEvent;
  row: Record<string, unknown>;
  loading: LoadingRef;
  buttonRow: ButtonLike;
}) => void;

function build(
  auth: {
    destroy?: boolean;
    forceLogout?: boolean;
    batchForceLogout?: boolean;
  } = ALL_AUTH
) {
  const api = {
    forceLogout: vi.fn(() => Promise.resolve({ code: 1000 })),
    batchForceLogout: vi.fn(() => Promise.resolve({ code: 1000 }))
  };
  const tableRef = {
    value: {
      getSelectPks: vi.fn(() => [] as Array<string | number>),
      handleGetData: vi.fn()
    }
  };
  const result = createOnlineButtons({
    t: ((key: string) => key) as never,
    api: api as never,
    tableRef: tableRef as never,
    auth
  });
  return { ...result, api, tableRef };
}

function buttonOf(props: ButtonsRef, code: string): ButtonLike {
  const button = props.value.buttons?.find(item => item.code === code);
  if (!button) throw new Error(`缺少按钮：${code}`);
  return button;
}

const clickOf = (button: ButtonLike) => button.onClick as ClickHandler;

describe("createOnlineButtons 行内按钮", () => {
  it("操作列宽度与按钮顺序固定：退出登录在前、强制下线在后", () => {
    const { operationButtonsProps } = build();
    expect(operationButtonsProps.value.width).toBe(240);
    const buttons = operationButtonsProps.value.buttons ?? [];
    expect(buttons.map(item => item.code)).toEqual(["delete", "forceLogout"]);
  });

  it("退出登录：保留内置删除按钮的排序位，按 destroy 权限显隐", () => {
    const { operationButtonsProps } = build();
    const deleteButton = buttonOf(operationButtonsProps, "delete");
    expect(deleteButton.text).toBe("systemUser.logout");
    expect(deleteButton.update).toBe(true);
    expect(deleteButton.index).toBe(-20);
    expect(deleteButton.show).toBe(true);

    const noPerm = build({});
    expect(buttonOf(noPerm.operationButtonsProps, "delete").show).toBe(
      undefined
    );
  });

  it("退出登录的确认文案走「退出当前会话」口径，名称回退主键再回退空串", () => {
    const { operationButtonsProps } = build();
    const title = buttonOf(operationButtonsProps, "delete").confirm?.title as (
      row: Record<string, unknown>
    ) => string;

    expect(title({ creator: { username: "alice", pk: 1 } })).toBe(
      "systemOnline.logoutConfirm"
    );
    expect(title({ creator: { pk: 2 } })).toBe("systemOnline.logoutConfirm");
    expect(title({ creator: {} })).toBe("systemOnline.logoutConfirm");
  });

  it("退出登录的 props 工厂合并内置按钮 props 并补图标", () => {
    const { operationButtonsProps } = build();
    const propsFactory = buttonOf(operationButtonsProps, "delete").props as (
      row: Record<string, unknown>,
      button: ButtonLike
    ) => Record<string, unknown>;

    const merged = propsFactory(
      {},
      {
        _: { props: { size: "small", link: true } }
      }
    );
    expect(merged.size).toBe("small");
    expect(merged.link).toBe(true);
    expect(merged.icon).toEqual({ renderedIcon: expect.anything() });

    const plain = propsFactory({}, {});
    expect(Object.keys(plain)).toEqual(["icon"]);
  });

  it("强制下线：危险链接样式、固定排序位与权限位", () => {
    const { operationButtonsProps } = build();
    const forceLogout = buttonOf(operationButtonsProps, "forceLogout");
    expect(forceLogout.text).toBe("systemOnline.forceLogout");
    expect(forceLogout.index).toBe(5);
    expect(forceLogout.show).toBe(true);
    expect(forceLogout.props).toMatchObject({
      type: "danger",
      link: true,
      icon: { renderedIcon: expect.anything() }
    });

    const noPerm = build({ destroy: true });
    expect(buttonOf(noPerm.operationButtonsProps, "forceLogout").show).toBe(
      undefined
    );
  });

  it("强制下线的确认文案取用户名，缺用户名时回退用户主键", () => {
    const { operationButtonsProps } = build();
    const title = buttonOf(operationButtonsProps, "forceLogout").confirm
      ?.title as (row: Record<string, unknown>) => string;
    expect(title({ creator: { username: "bob", pk: 3 } })).toBe(
      "systemOnline.forceLogoutConfirm"
    );
    expect(title({ creator: { pk: 4 } })).toBe(
      "systemOnline.forceLogoutConfirm"
    );
    expect(title({})).toBe("systemOnline.forceLogoutConfirm");
  });
});

describe("createOnlineButtons 强制下线点击", () => {
  it("creator 缺失：告警且不发请求、不进入 loading", () => {
    const { operationButtonsProps, api, tableRef } = build();
    const loading = { value: false };

    clickOf(buttonOf(operationButtonsProps, "forceLogout"))({
      e: {} as MouseEvent,
      row: { pk: "session-uuid" },
      loading,
      buttonRow: {}
    });

    expect(mocks.message).toHaveBeenCalledWith(
      "systemOnline.forceLogoutNoUser",
      { type: "warning" }
    );
    expect(api.forceLogout).not.toHaveBeenCalled();
    expect(mocks.handleOperation).not.toHaveBeenCalled();
    expect(loading.value).toBe(false);
    expect(tableRef.value.handleGetData).not.toHaveBeenCalled();
  });

  it("按 creator.pk 踢用户全部会话：成功刷新列表，请求结束复位 loading", () => {
    const { operationButtonsProps, api, tableRef } = build();
    const loading = { value: false };
    const apiReq = Promise.resolve({ code: 1000 });
    api.forceLogout.mockReturnValue(apiReq);

    clickOf(buttonOf(operationButtonsProps, "forceLogout"))({
      e: {} as MouseEvent,
      row: { pk: "session-uuid", creator: { pk: 7, username: "carol" } },
      loading,
      buttonRow: {}
    });

    expect(api.forceLogout).toHaveBeenCalledWith(7);
    expect(loading.value).toBe(true);
    expect(mocks.handleOperation).toHaveBeenCalledTimes(1);

    const options = mocks.handleOperation.mock.calls[0][0] as {
      t: unknown;
      apiReq: unknown;
      success: () => void;
      requestEnd: () => void;
    };
    expect(options.t).toBeTypeOf("function");
    expect(options.apiReq).toBe(apiReq);

    options.success();
    expect(tableRef.value.handleGetData).toHaveBeenCalledTimes(1);
    expect(loading.value).toBe(true);

    options.requestEnd();
    expect(loading.value).toBe(false);
  });
});

describe("createOnlineButtons 工具栏批量下线", () => {
  it("工具栏只有页面自建的批量强制下线，危险朴素样式", () => {
    const { tableBarButtonsProps } = build();
    const buttons = tableBarButtonsProps.value.buttons ?? [];
    expect(buttons.map(item => item.code)).toEqual(["batchForceLogout"]);

    const batch = buttonOf(tableBarButtonsProps, "batchForceLogout");
    expect(batch.text).toBe("systemOnline.batchForceLogout");
    expect(batch.confirm?.title).toBe("systemOnline.batchForceLogoutConfirm");
    expect(batch.props).toMatchObject({
      type: "danger",
      plain: true,
      icon: { renderedIcon: expect.anything() }
    });
    expect(batch.index).toBeUndefined();
    expect(batch.show).toBe(true);

    const noPerm = build({});
    expect(buttonOf(noPerm.tableBarButtonsProps, "batchForceLogout").show).toBe(
      undefined
    );
  });

  it("未勾选任何行：错误提示且不发请求、不进入 loading", () => {
    const { tableBarButtonsProps, api, tableRef } = build();
    const loading = { value: false };

    clickOf(buttonOf(tableBarButtonsProps, "batchForceLogout"))({
      e: {} as MouseEvent,
      row: {},
      loading,
      buttonRow: {}
    });

    expect(tableRef.value.getSelectPks).toHaveBeenCalledWith("pk");
    expect(mocks.message).toHaveBeenCalledWith("results.noSelectedData", {
      type: "error"
    });
    expect(api.batchForceLogout).not.toHaveBeenCalled();
    expect(mocks.handleOperation).not.toHaveBeenCalled();
    expect(loading.value).toBe(false);
  });

  it("按勾选行 pk 提交（统一转字符串）：成功刷新列表，请求结束复位 loading", () => {
    const { tableBarButtonsProps, api, tableRef } = build();
    tableRef.value.getSelectPks.mockReturnValue([1, "2"]);
    const loading = { value: false };
    const apiReq = Promise.resolve({ code: 1000 });
    api.batchForceLogout.mockReturnValue(apiReq);

    clickOf(buttonOf(tableBarButtonsProps, "batchForceLogout"))({
      e: {} as MouseEvent,
      row: {},
      loading,
      buttonRow: {}
    });

    expect(api.batchForceLogout).toHaveBeenCalledWith(["1", "2"]);
    expect(loading.value).toBe(true);

    const options = mocks.handleOperation.mock.calls[0][0] as {
      apiReq: unknown;
      success: () => void;
      requestEnd: () => void;
    };
    expect(options.apiReq).toBe(apiReq);

    options.success();
    expect(tableRef.value.handleGetData).toHaveBeenCalledTimes(1);
    options.requestEnd();
    expect(loading.value).toBe(false);
  });
});
