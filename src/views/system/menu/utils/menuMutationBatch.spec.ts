import { beforeEach, describe, expect, it, vi } from "vitest";

import type { useI18n } from "vue-i18n";
import { SUCCESS_CODE } from "@/api/types";
import { MenuChoices } from "@/views/system/constants";
import { normalizeMenuRow } from "./normalize";
import {
  collectActiveCascadePks,
  setMenuRowsActive
} from "./menuMutationBatch";
import type { MenuMutationApi } from "./menuMutationTypes";
import type { MenuRow } from "./types";

vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock("./menuActions", () => ({
  confirmMenuDelete: vi.fn(),
  confirmBatchActive: vi.fn().mockResolvedValue(true)
}));

import { message } from "@/utils/message";
import { confirmBatchActive } from "./menuActions";

type TFunction = ReturnType<typeof useI18n>["t"];

const t = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as TFunction;

function row(
  pk: number | string,
  menuType: number,
  children: MenuRow[] = []
): MenuRow {
  const base = normalizeMenuRow({
    pk,
    name: `menu-${pk}`,
    path: `/menu/${pk}`,
    menu_type: menuType,
    parent: null,
    is_active: true,
    meta: { title: `菜单${pk}` }
  });
  return { ...base, children };
}

function api(): MenuMutationApi {
  return {
    baseApi: "/api/system/menu",
    request: vi.fn(),
    create: vi.fn(),
    partialUpdate: vi.fn(),
    destroy: vi.fn(),
    batchDestroy: vi.fn(),
    rank: vi.fn(),
    impact: vi.fn(),
    batchUpdate: vi.fn().mockResolvedValue({
      code: SUCCESS_CODE,
      data: { success: [], failures: [] }
    })
  } as MenuMutationApi;
}

beforeEach(() => {
  vi.mocked(message).mockClear();
  vi.mocked(confirmBatchActive).mockClear();
  vi.mocked(confirmBatchActive).mockResolvedValue(true);
});

describe("collectActiveCascadePks", () => {
  it("目录级联页面但排除权限点", () => {
    const permission = row("p1", MenuChoices.PERMISSION);
    const page = row("m1", MenuChoices.MENU, [permission]);
    const directory = row("d1", MenuChoices.DIRECTORY, [page]);

    expect(collectActiveCascadePks(directory)).toEqual(["m1"]);
  });

  it("页面与权限点自身不展开后代", () => {
    const permission = row("p1", MenuChoices.PERMISSION);
    const page = row("m1", MenuChoices.MENU, [permission]);

    expect(collectActiveCascadePks(page)).toEqual([]);
    expect(collectActiveCascadePks(permission)).toEqual([]);
  });
});

describe("setMenuRowsActive", () => {
  it("停用目录只提交目录与页面，权限点保持启用", async () => {
    const permission = row("p1", MenuChoices.PERMISSION);
    const page = row("m1", MenuChoices.MENU, [permission]);
    const directory = row("d1", MenuChoices.DIRECTORY, [page]);
    const patchRows = vi.fn();
    const menuApi = api();

    await setMenuRowsActive({
      api: menuApi,
      t,
      rows: [directory],
      isActive: false,
      patchRows
    });

    expect(menuApi.batchUpdate).toHaveBeenCalledWith(["d1", "m1"], {
      is_active: false
    });
    // 确认框拿到真实级联数量（1 = 仅页面）
    expect(confirmBatchActive).toHaveBeenCalledWith([directory], false, t, 1);
  });

  it("权限点与菜单混选直接拒绝且不发请求", async () => {
    const menuApi = api();
    const result = await setMenuRowsActive({
      api: menuApi,
      t,
      rows: [row("m1", MenuChoices.MENU), row("p1", MenuChoices.PERMISSION)],
      isActive: false,
      patchRows: vi.fn()
    });

    expect(result).toBe(false);
    expect(menuApi.batchUpdate).not.toHaveBeenCalled();
    // 跨类型混选由「同类型」校验拦下（权限点与菜单不同类）
    expect(vi.mocked(message)).toHaveBeenCalledWith(
      "systemMenu.result.batchMixedTypes",
      { type: "error" }
    );
  });

  it("权限点之间可批量启停", async () => {
    const menuApi = api();
    await setMenuRowsActive({
      api: menuApi,
      t,
      rows: [
        row("p1", MenuChoices.PERMISSION),
        row("p2", MenuChoices.PERMISSION)
      ],
      isActive: true,
      patchRows: vi.fn()
    });

    expect(menuApi.batchUpdate).toHaveBeenCalledWith(["p1", "p2"], {
      is_active: true
    });
  });
});

describe("setMenuRowsActive 嵌套勾选", () => {
  it("全选目录时 checkedNodes 含后代：折叠为顶层后正常提交", async () => {
    const permission = row("p1", MenuChoices.PERMISSION);
    const page = row("m1", MenuChoices.MENU, [permission]);
    const directory = row("d1", MenuChoices.DIRECTORY, [page]);
    const menuApi = api();
    vi.mocked(menuApi.batchUpdate).mockResolvedValue({
      code: SUCCESS_CODE,
      data: { success: ["d1", "m1"], failures: [] }
    } as never);

    const result = await setMenuRowsActive({
      api: menuApi,
      t,
      // el-tree 非严格模式全选父级时的载荷：目录 + 页面 + 权限点
      rows: [directory, page, permission],
      isActive: false,
      patchRows: vi.fn()
    });

    expect(result).toBe(true);
    expect(menuApi.batchUpdate).toHaveBeenCalledWith(["d1", "m1"], {
      is_active: false
    });
    expect(vi.mocked(message)).not.toHaveBeenCalledWith(
      "systemMenu.result.batchMixedTypes",
      { type: "error" }
    );
  });
});

describe("setMenuRowsActive 拒绝与失败分支", () => {
  it("空选中直接返回 false，不确认也不发请求", async () => {
    const menuApi = api();
    const result = await setMenuRowsActive({
      api: menuApi,
      t,
      rows: [],
      isActive: true,
      patchRows: vi.fn()
    });

    expect(result).toBe(false);
    expect(confirmBatchActive).not.toHaveBeenCalled();
    expect(menuApi.batchUpdate).not.toHaveBeenCalled();
  });

  it("取消确认时不发请求", async () => {
    vi.mocked(confirmBatchActive).mockResolvedValue(false);
    const menuApi = api();
    const result = await setMenuRowsActive({
      api: menuApi,
      t,
      rows: [row("m1", MenuChoices.MENU)],
      isActive: true,
      patchRows: vi.fn()
    });

    expect(result).toBe(false);
    expect(menuApi.batchUpdate).not.toHaveBeenCalled();
  });

  it("目录与菜单混选按跨类型拒绝", async () => {
    const menuApi = api();
    const result = await setMenuRowsActive({
      api: menuApi,
      t,
      rows: [row("d1", MenuChoices.DIRECTORY), row("m1", MenuChoices.MENU)],
      isActive: true,
      patchRows: vi.fn()
    });

    expect(result).toBe(false);
    expect(menuApi.batchUpdate).not.toHaveBeenCalled();
    expect(vi.mocked(message)).toHaveBeenCalledWith(
      "systemMenu.result.batchMixedTypes",
      { type: "error" }
    );
  });

  it("接口业务失败：提示后可读错误且不写本地", async () => {
    const menuApi = api();
    vi.mocked(menuApi.batchUpdate).mockResolvedValue({
      code: 0,
      detail: "boom"
    } as never);
    const patchRows = vi.fn();
    const result = await setMenuRowsActive({
      api: menuApi,
      t,
      rows: [row("m1", MenuChoices.MENU)],
      isActive: false,
      patchRows
    });

    expect(result).toBe(false);
    expect(patchRows).not.toHaveBeenCalled();
    expect(vi.mocked(message)).toHaveBeenCalledWith(
      'results.failedWithDetail:{"detail":"boom"}',
      {
        type: "error"
      }
    );
  });

  it("无任何成功行：提示失败计数且不写本地", async () => {
    const menuApi = api();
    vi.mocked(menuApi.batchUpdate).mockResolvedValue({
      code: SUCCESS_CODE,
      data: { success: [], failures: [{ pk: "m1", reason: "no" }] }
    } as never);
    const patchRows = vi.fn();
    const result = await setMenuRowsActive({
      api: menuApi,
      t,
      rows: [row("m1", MenuChoices.MENU)],
      isActive: false,
      patchRows
    });

    expect(result).toBe(false);
    expect(patchRows).not.toHaveBeenCalled();
    expect(vi.mocked(message)).toHaveBeenCalledWith(
      'results.failedWithDetail:{"detail":"systemMenu.result.batchFailed:{\\"count\\":1}"}',
      { type: "error" }
    );
  });

  it("部分成功：只回写成功行并给出警告", async () => {
    const menuApi = api();
    vi.mocked(menuApi.batchUpdate).mockResolvedValue({
      code: SUCCESS_CODE,
      data: {
        success: ["m1"],
        failures: [{ pk: "m2", reason: "denied" }]
      }
    } as never);
    const patchRows = vi.fn();
    const result = await setMenuRowsActive({
      api: menuApi,
      t,
      rows: [row("m1", MenuChoices.MENU), row("m2", MenuChoices.MENU)],
      isActive: true,
      patchRows
    });

    expect(result).toBe(false);
    const patch = patchRows.mock.calls[0][0] as Map<
      string,
      Record<string, unknown>
    >;
    expect([...patch.keys()]).toEqual(["m1"]);
    expect(patch.get("m1")).toEqual({ is_active: true });
    expect(vi.mocked(message)).toHaveBeenCalledWith(
      'systemMenu.result.batchPartial:{"ok":1,"failed":1}',
      { type: "warning" }
    );
  });

  it("全部成功：回写全部成功行并返回 true", async () => {
    const menuApi = api();
    vi.mocked(menuApi.batchUpdate).mockResolvedValue({
      code: SUCCESS_CODE,
      data: { success: ["m1", "m2"], failures: [] }
    } as never);
    const patchRows = vi.fn();
    const result = await setMenuRowsActive({
      api: menuApi,
      t,
      rows: [row("m1", MenuChoices.MENU), row("m2", MenuChoices.MENU)],
      isActive: true,
      patchRows
    });

    expect(result).toBe(true);
    const patch = patchRows.mock.calls[0][0] as Map<
      string,
      Record<string, unknown>
    >;
    expect([...patch.entries()]).toEqual([
      ["m1", { is_active: true }],
      ["m2", { is_active: true }]
    ]);
    expect(vi.mocked(message)).toHaveBeenCalledWith(
      'systemMenu.result.batchActive:{"count":2}',
      { type: "success" }
    );
  });
});
