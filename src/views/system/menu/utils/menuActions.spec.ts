import { describe, expect, it, vi } from "vitest";

import { MenuChoices } from "@/views/system/constants";
import { useConfirm } from "@/hooks/useConfirm";
import {
  buildNodeActions,
  confirmMenuDelete,
  type MenuActionContext
} from "./menuActions";
import { normalizeMenuRow } from "./normalize";
import type { MenuAuths, MenuRow } from "./types";

vi.mock("@/plugins/i18n", () => ({
  transformI18n: (value: string) => value,
  // 连接符口径随界面语言：桩固定中文，断言按顿号
  currentLocale: () => "zh-CN"
}));

vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock("@/router/utils", () => ({ hasAuth: () => true }));
vi.mock("@/utils/clipboard", () => ({ copyText: vi.fn() }));

import { copyText } from "@/utils/clipboard";

// 确认框内容以 vnode 传给 useConfirm，单测捕获后断言其文本
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: vi.fn() }));

const t = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as MenuActionContext["t"];

const context = (auth: MenuAuths): MenuActionContext => ({
  t,
  auth,
  openEdit: vi.fn(),
  openCreate: vi.fn(),
  openPermission: vi.fn(),
  openRename: vi.fn(),
  openClone: vi.fn(),
  remove: vi.fn(),
  move: vi.fn(),
  toggleActive: vi.fn()
});

const row = (menuType: number, isActive = true): MenuRow =>
  ({
    ...normalizeMenuRow({
      pk: 1,
      name: "SystemUser",
      path: "/system/user/index",
      menu_type: menuType,
      is_active: isActive,
      meta: { title: "用户管理" }
    })
  }) as MenuRow;

const fullAuth: MenuAuths = {
  create: true,
  destroy: true,
  partialUpdate: true,
  rank: true,
  permissions: true
};

const codes = (auth: MenuAuths, menuType: number, isActive = true) =>
  buildNodeActions(row(menuType, isActive), context(auth)).map(
    item => item.code
  );

describe("buildNodeActions", () => {
  it("全权限菜单节点：编辑/加子级/权限码/克隆/重命名/复制/排序/停用/删除", () => {
    expect(codes(fullAuth, MenuChoices.MENU)).toEqual([
      "edit",
      "addChild",
      "permissions",
      "clone",
      "rename",
      "copyPath",
      "moveUp",
      "moveDown",
      "moveTop",
      "toggleActive",
      "delete"
    ]);
  });

  it("权限点节点不提供加子级与权限码，但提供复制权限标识", () => {
    const list = codes(fullAuth, MenuChoices.PERMISSION);
    expect(list).not.toContain("addChild");
    expect(list).not.toContain("permissions");
    expect(list).toContain("copyCode");
  });

  it("无权限时动作整体收敛（只读账号保留复制）", () => {
    const list = codes({}, MenuChoices.MENU);
    expect(list).toEqual(["copyPath"]);
  });

  it("无排序权限时不出现上移/下移/置顶", () => {
    const list = codes({ rank: false, partialUpdate: true }, MenuChoices.MENU);
    expect(list).not.toContain("moveUp");
    expect(list).toContain("toggleActive");
    expect(list).not.toContain("delete");
  });

  it("停用节点给出「启用」动作（文案随状态切换）", () => {
    const actions = buildNodeActions(
      row(MenuChoices.MENU, false),
      context(fullAuth)
    );
    const toggle = actions.find(item => item.code === "toggleActive");
    expect(toggle?.label).toBe("systemMenu.action.enable");
  });

  it("删除为危险动作且与上方动作分组", () => {
    const actions = buildNodeActions(row(MenuChoices.MENU), context(fullAuth));
    const remove = actions.find(item => item.code === "delete");
    expect(remove?.danger).toBe(true);
    expect(actions.find(item => item.code === "toggleActive")?.divided).toBe(
      true
    );
  });

  it("动作执行器绑定当前行（闭包不串行）", () => {
    const ctx = context(fullAuth);
    const target = row(MenuChoices.MENU);
    const actions = buildNodeActions(target, ctx);
    actions.find(item => item.code === "edit")?.run();
    expect(ctx.openEdit).toHaveBeenCalledWith(target);
    actions.find(item => item.code === "moveUp")?.run();
    expect(ctx.move).toHaveBeenCalledWith(target, "up");
    actions.find(item => item.code === "delete")?.run();
    expect(ctx.remove).toHaveBeenCalledWith(target);
  });

  it("目录节点：不提供权限码动作，动作顺序保持稳定", () => {
    expect(codes(fullAuth, MenuChoices.DIRECTORY)).toEqual([
      "edit",
      "addChild",
      "clone",
      "rename",
      "copyPath",
      "moveUp",
      "moveDown",
      "moveTop",
      "toggleActive",
      "delete"
    ]);
  });

  it("仅有 create 权限时保留加子级/克隆，编辑与重命名缺席", () => {
    expect(codes({ create: true }, MenuChoices.MENU)).toEqual([
      "addChild",
      "clone",
      "copyPath"
    ]);
  });

  it("复制动作按节点类型取载荷：权限点复制 path 与 code", () => {
    vi.mocked(copyText).mockClear();
    const menuTarget = row(MenuChoices.MENU);
    buildNodeActions(menuTarget, context(fullAuth))
      .find(item => item.code === "copyPath")
      ?.run();
    expect(copyText).toHaveBeenCalledWith(menuTarget.path);

    const permission = {
      ...row(MenuChoices.PERMISSION),
      method: "post",
      path: "/api/system/user"
    } as MenuRow;
    const actions = buildNodeActions(permission, context(fullAuth));
    actions.find(item => item.code === "copyPath")?.run();
    // 权限点的复制路径只取 path，不拼 method（与行展示的 rowPathText 口径不同）
    expect(copyText).toHaveBeenLastCalledWith("/api/system/user");
    actions.find(item => item.code === "copyCode")?.run();
    expect(copyText).toHaveBeenLastCalledWith(permission.name);
  });

  it("启用中的节点给出「停用」动作", () => {
    const actions = buildNodeActions(
      row(MenuChoices.MENU, true),
      context(fullAuth)
    );
    expect(actions.find(item => item.code === "toggleActive")?.label).toBe(
      "systemMenu.action.disable"
    );
  });
});

// ---------------------------------------------------------------- 删除确认

type VNodeLike = {
  children?: unknown;
  type?: unknown;
};

/** 递归提取 vnode 树的文本（本处内容只含普通元素与字符串） */
function vnodeText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(vnodeText).join("");
  const vnode = node as VNodeLike;
  return vnodeText(vnode.children);
}

describe("confirmMenuDelete", () => {
  it("影响面明细走 i18n 模板（label/count 与 samples 各自成词条）", async () => {
    const captured: unknown[] = [];
    vi.mocked(useConfirm).mockImplementation(() => async content => {
      captured.push(content);
      return true;
    });
    const api = {
      impact: vi.fn().mockResolvedValue({
        data: {
          results: [
            {
              pk: "r-1",
              name: "角色A",
              has_impact: true,
              items: [
                {
                  key: "role",
                  label: "角色",
                  count: 2,
                  samples: ["管理员", "审计员"]
                },
                { key: "user", label: "用户", count: 0 }
              ]
            }
          ],
          totals: [],
          has_impact: true
        }
      })
    };
    const confirmed = await confirmMenuDelete(api, [row(MenuChoices.MENU)], t);
    expect(confirmed).toBe(true);
    const text = vnodeText(captured[0]);
    expect(text).toContain(
      'systemMenu.confirm.impactItem:{"label":"角色","count":2}'
    );
    expect(text).toContain(
      'systemMenu.confirm.impactSamples:{"samples":"管理员、审计员"}'
    );
    // 计数为 0 的影响项照常渲染（节点级显隐由后端 has_impact 控制）
    expect(text).toContain(
      'systemMenu.confirm.impactItem:{"label":"用户","count":0}'
    );
  });
});
