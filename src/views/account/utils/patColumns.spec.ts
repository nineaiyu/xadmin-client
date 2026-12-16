import { shallowRef, type VNode } from "vue";
import { describe, expect, it } from "vitest";
import { ElTag, ElTooltip } from "element-plus";
import type { PageTableColumn } from "@/components/RePlusPage";
import { buildScopeIndex, type ScopeGroup } from "@/utils/scopeDisplay";
import { createPatColumnsFormat } from "./patColumns";

/**
 * 令牌列表列渲染（纯函数）：状态 / 接口范围 / IP 白名单 / 时间列的展示口径。
 * 词条直出并带参数后缀，便于断言带参文案（scopeCount / ipCount）。
 */

const t = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}|${JSON.stringify(params)}` : key;

type CellRenderer = (data: { row: Record<string, unknown> }) => VNode;
/** `h(Cmp, props, () => text)` 的插槽函数 */
type SlotFn = () => VNode | string;

const rendererOf = (key: string, groups?: ScopeGroup[]) => {
  const format = createPatColumnsFormat(
    t as never,
    shallowRef(buildScopeIndex(groups))
  );
  const [column] = format([{ _column: { key } } as PageTableColumn]);
  return column.cellRenderer as CellRenderer;
};

const slotOf = (vnode: VNode, name = "default"): SlotFn => {
  const slots = vnode.children as Record<string, SlotFn>;
  return slots[name];
};

const textOf = (vnode: VNode): unknown => slotOf(vnode)();

const scopeGroups: ScopeGroup[] = [
  {
    key: "identity",
    title: "menus.identity",
    options: [
      {
        value: "GET ^/api/identity/user/?$",
        method: "GET",
        path: "/api/identity/user",
        label: "GET /api/identity/user",
        code: "identity:user:list"
      }
    ]
  }
];

describe("访问令牌列渲染", () => {
  it("状态列：启用渲染 success 标签，停用渲染 danger 标签", () => {
    const render = rendererOf("is_active");

    const active = render({ row: { is_active: true } });
    expect(active.type).toBe(ElTag);
    expect(Reflect.get(active.props ?? {}, "type")).toBe("success");
    expect(textOf(active)).toBe("labels.enable");

    const inactive = render({ row: { is_active: false } });
    expect(Reflect.get(inactive.props ?? {}, "type")).toBe("danger");
    expect(textOf(inactive)).toBe("labels.disable");
  });

  it("范围列：空范围按「不限范围」警示标签展示", () => {
    const vnode = rendererOf("scopes")({ row: { scopes: [] } });

    expect(vnode.type).toBe(ElTag);
    expect(Reflect.get(vnode.props ?? {}, "type")).toBe("warning");
    expect(textOf(vnode)).toBe("accessToken.unrestricted");
  });

  it("范围列：后端显式 unrestricted=true 时即使有条目也按「不限范围」展示", () => {
    const vnode = rendererOf("scopes")({
      row: { scopes: ["GET ^/api/identity/user/?$"], unrestricted: true }
    });

    expect(vnode.type).toBe(ElTag);
    expect(textOf(vnode)).toBe("accessToken.unrestricted");
  });

  it("范围列：有条目时列内只显示条数，tooltip 明细还原人可读路径", () => {
    const vnode = rendererOf(
      "scopes",
      scopeGroups
    )({
      row: { scopes: ["GET ^/api/identity/user/?$", "POST ^/custom/?$"] }
    });

    expect(vnode.type).toBe(ElTooltip);
    const tag = slotOf(vnode)() as VNode;
    expect(tag.type).toBe(ElTag);
    expect(Reflect.get(tag.props ?? {}, "type")).toBe("info");
    expect(textOf(tag)).toBe('accessToken.scopeCount|{"n":2}');

    const detail = slotOf(vnode, "content")() as VNode;
    // 目录内条目还原为 METHOD /path，未命中的自定义条目原样保留
    expect(detail.children).toBe("GET /api/identity/user\nPOST ^/custom/?$");
  });

  it("IP 白名单列：有条目显示条数，空列表显示「不限」文案", () => {
    const render = rendererOf("ip_allowlist");

    const withItems = render({
      row: { ip_allowlist: ["1.1.1.1", "10.0.0.0/8"] }
    });
    expect(withItems.type).toBe(ElTag);
    expect(textOf(withItems)).toBe('accessToken.ipCount|{"n":2}');

    expect(render({ row: { ip_allowlist: [] } })).toBe(
      "accessToken.ipAllowlistUnrestricted"
    );
  });

  it("时间列：空值占位破折号，有值原样透出", () => {
    expect(rendererOf("expired_at")({ row: {} })).toBe("—");
    expect(
      rendererOf("expired_at")({ row: { expired_at: "2026-01-01 00:00:00" } })
    ).toBe("2026-01-01 00:00:00");
    expect(
      rendererOf("last_used_time")({ row: { last_used_time: null } })
    ).toBe("—");
  });

  it("未登记列不被改写，列集合原样返回", () => {
    const columns = [{ _column: { key: "name" } } as PageTableColumn];
    const result = createPatColumnsFormat(
      t as never,
      shallowRef(buildScopeIndex())
    )(columns);

    expect(result).toBe(columns);
    expect(columns[0].cellRenderer).toBeUndefined();
  });
});
