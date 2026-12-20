import { ref, type VNode } from "vue";
import { describe, expect, it } from "vitest";
import { useRoleFormOptions } from "../useRoleFormOptions";

type RenderField = (
  value: unknown,
  onChange: (value: unknown) => void
) => VNode;

function setup() {
  const { addOrEditOptions } = useRoleFormOptions({
    api: {},
    auth: {},
    menuTreeData: ref([])
  });
  return addOrEditOptions.value!.props!;
}

function formOptions(isAdd: boolean) {
  return { isAdd, t: (key: string) => key, title: "", rawRow: {} };
}

async function submit({
  touch = false,
  isAdd = false,
  treeFields = {},
  treeReadonlyFields = {},
  formDataExtra = {}
}: {
  touch?: boolean;
  isAdd?: boolean;
  treeFields?: Record<string, Array<string | number>>;
  treeReadonlyFields?: Record<string, Array<string | number>>;
  formDataExtra?: Record<string, unknown>;
} = {}) {
  const props = setup();
  const row = props.row!;
  if (typeof row.field === "function") {
    row.field({ rawRow: { field: [] } });
  }
  if (touch) {
    const handler = props.columns!.menu;
    if (typeof handler === "function") {
      const column = handler({
        column: { prop: "menu" },
        formValue: ref({})
      });
      const render = column?.renderField as RenderField | undefined;
      const vnode = render?.([], () => undefined);
      const change = vnode?.props?.onChange as
        | ((payload: {
            fields: object;
            menu: Array<string | number>;
            readonly_fields?: object;
          }) => void)
        | undefined;
      change?.({
        fields: treeFields,
        menu: [],
        readonly_fields: treeReadonlyFields
      });
    }
  }
  return props.beforeSubmit!({
    formData: { pk: 1, name: "角色", menu: [], fields: {}, ...formDataExtra },
    formRef: ref(),
    formOptions: formOptions(isAdd)
  });
}

describe("角色表单授权载荷", () => {
  it("编辑态未触碰授权树：menu/fields/readonly_fields 不提交（后端保留原授权）", async () => {
    const payload = await submit();
    expect(payload).toEqual({ pk: 1, name: "角色" });
  });

  it("编辑态触碰授权树：提交树的最新字段字典与只读字典", async () => {
    const payload = await submit({
      touch: true,
      treeFields: { "9": ["11"] },
      treeReadonlyFields: { "9": ["11"] }
    });
    expect(payload).toEqual({
      pk: 1,
      name: "角色",
      menu: [],
      fields: { "9": ["11"] },
      readonly_fields: { "9": ["11"] }
    });
  });

  it("触碰授权树但无只读字段：readonly_fields 显式提交空字典", async () => {
    const payload = await submit({ touch: true, treeFields: { "9": ["11"] } });
    expect(payload).toEqual({
      pk: 1,
      name: "角色",
      menu: [],
      fields: { "9": ["11"] },
      readonly_fields: {}
    });
  });

  it("编辑态清空全部字段：空字典照常提交（显式撤销白名单与只读）", async () => {
    const payload = await submit({ touch: true });
    expect(payload).toEqual({
      pk: 1,
      name: "角色",
      menu: [],
      fields: {},
      readonly_fields: {}
    });
  });

  it("新增态即使未触碰授权树也提交空字典（后端 create 必填）", async () => {
    const payload = await submit({ isAdd: true });
    expect(payload).toEqual({ pk: 1, name: "角色", menu: [], fields: {} });
  });

  it("rules 对象数组提交时归一化为 pk 字符串数组", async () => {
    const payload = await submit({
      formDataExtra: {
        rules: [
          { pk: "r1", name: "本部门" },
          { pk: "r2", name: "全部" }
        ]
      }
    });
    expect(payload).toEqual({
      pk: 1,
      name: "角色",
      rules: ["r1", "r2"]
    });
  });
});

describe("角色表单数据权限列", () => {
  it("回显取对象数组里的 pk，缺失时不注入空数组覆盖原值", () => {
    const props = setup();
    const row = props.row!.rules as (ctx: {
      rawRow?: Record<string, unknown>;
    }) => unknown;
    expect(
      row({
        rawRow: {
          rules: [
            { pk: "r1", name: "本部门" },
            { pk: "r2", name: "全部" }
          ]
        }
      })
    ).toEqual(["r1", "r2"]);
    expect(row({ rawRow: {} })).toBeUndefined();
  });

  it("隐藏内部字段读写列（fields / readonly_fields）", () => {
    const props = setup();
    (["fields", "readonly_fields"] as const).forEach(key => {
      const handler = props.columns![key] as (ctx: {
        column: Record<string, unknown>;
      }) => Record<string, unknown>;
      const column = handler({ column: { prop: key } });
      expect(column.hideInForm).toBe(true);
    });
  });

  it("复用权限选项渲染：可搜索多选且值为主键字符串", () => {
    const props = setup();
    const handler = props.columns!.rules as (ctx: {
      column: Record<string, unknown>;
    }) => Record<string, unknown>;
    const column = handler({
      column: {
        valueType: "select",
        fieldProps: { multiple: false, valueKey: "pk" },
        _column: {
          key: "rules",
          choices: [
            { pk: "r1", name: "本部门", get_mode_type_display: "或模式" },
            { pk: "r2", name: "全部", code: "ALL" }
          ]
        }
      }
    });
    expect(column.valueType).toBe("select");
    expect(column.fieldProps).toMatchObject({
      multiple: true,
      filterable: true
    });
    expect(column.fieldProps).not.toHaveProperty("valueKey");
    const options = column.options as Array<{
      label?: string;
      value?: unknown;
      fieldSlot?: unknown;
    }>;
    expect(options.map(option => option.value)).toEqual(["r1", "r2"]);
    expect(options.map(option => option.label)).toEqual(["本部门", "全部"]);
    expect(typeof options[0].fieldSlot).toBe("function");
  });
});
