import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VNode } from "vue";
import type { DialogOptions } from "@/components/ReDialog";

/**
 * 令牌弹层交互（自 AccessToken.vue 抽出）：只断言可观察行为——载荷口径、
 * 关闭时机与列表刷新，不触达 ReDialog / Element Plus 的渲染细节。
 */

const mocks = vi.hoisted(() => ({
  addDialog: vi.fn(),
  partialUpdate: vi.fn(),
  message: vi.fn(),
  invalidateMetaCache: vi.fn()
}));

vi.mock("@/components/ReDialog", () => ({ addDialog: mocks.addDialog }));
vi.mock("@/components/ApiScopeEditor", () => ({
  default: { name: "ApiScopeEditor" }
}));
vi.mock("../components/PatCallLogs.vue", () => ({
  default: { name: "PatCallLogs" }
}));
vi.mock("@/api/user/token", () => ({
  personalAccessTokenApi: { partialUpdate: mocks.partialUpdate },
  loadPatScopeCatalog: vi.fn()
}));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/utils/metaCache", () => ({
  invalidateMetaCache: mocks.invalidateMetaCache
}));

import {
  openPatCallLogsDialog,
  openPatIpAllowlistDialog
} from "./patPolicyDialogs";
import { openPatScopeEditorDialog } from "./patScopeEditorDialog";

const t = (key: string) => key;

const lastDialog = () => mocks.addDialog.mock.calls.at(-1)![0] as DialogOptions;

const contextOf = (options: DialogOptions) => ({
  options,
  index: 0,
  closeLoading: vi.fn()
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.partialUpdate.mockResolvedValue({ code: 1000, detail: "" });
});

describe("IP 白名单弹层", () => {
  it("按行拆分、去首尾空白、丢弃空行后提交，成功刷新列表", async () => {
    const refresh = vi.fn();
    openPatIpAllowlistDialog({
      t: t as never,
      row: { pk: 7, ip_allowlist: ["1.1.1.1"] },
      refresh
    });

    const options = lastDialog();
    const content = options.contentRenderer!(contextOf(options)) as VNode;
    const textarea = (content.children as VNode[])[0];
    // 已保存条目按行回填
    expect(Reflect.get(textarea.props ?? {}, "modelValue")).toBe("1.1.1.1");
    const update = Reflect.get(textarea.props ?? {}, "onUpdate:modelValue") as (
      value: string
    ) => void;
    update("  1.1.1.1 \n\n 10.0.0.0/8  ");

    const ctx = contextOf(options);
    const done = vi.fn();
    await options.beforeSure!(done, { ...ctx });

    expect(mocks.partialUpdate).toHaveBeenCalledWith(7, {
      ip_allowlist: ["1.1.1.1", "10.0.0.0/8"]
    });
    expect(done).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });
});

describe("接口范围弹层", () => {
  it("空范围且「不限范围」关闭：不提交、不关弹窗，只提示必须打开开关", async () => {
    const refresh = vi.fn();
    openPatScopeEditorDialog({
      t: t as never,
      // 存量空范围凭证默认按「不限范围」打开；显式关闭后才是「未确认」态
      row: { pk: 3, scopes: [], unrestricted: false },
      refresh
    });

    const options = lastDialog();
    const ctx = contextOf(options);
    const done = vi.fn();
    await options.beforeSure!(done, ctx);

    expect(mocks.partialUpdate).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(ctx.closeLoading).toHaveBeenCalled();
    expect(mocks.message).toHaveBeenCalledWith(
      "accessToken.unrestrictedRequired",
      { type: "warning" }
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("已保存条目原样提交（unrestricted 复位为 false），成功后刷新列表", async () => {
    const refresh = vi.fn();
    openPatScopeEditorDialog({
      t: t as never,
      row: { pk: 3, scopes: ["GET ^/api/identity/user/?$"] },
      refresh
    });

    const options = lastDialog();
    const ctx = contextOf(options);
    const done = vi.fn();
    await options.beforeSure!(done, ctx);

    expect(mocks.partialUpdate).toHaveBeenCalledWith(3, {
      scopes: ["GET ^/api/identity/user/?$"],
      unrestricted: false
    });
    expect(done).toHaveBeenCalled();
    expect(mocks.invalidateMetaCache).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });
});

describe("调用记录弹层", () => {
  it("标题带令牌名，内容组件按令牌主键取数", () => {
    openPatCallLogsDialog({ t: t as never, row: { pk: 9, name: "ci-token" } });

    const options = lastDialog();
    expect(options.title).toBe("accessToken.callLogs - ci-token");
    const content = options.contentRenderer!(contextOf(options)) as VNode;
    expect(Reflect.get(content.props ?? {}, "pk")).toBe(9);
  });
});
