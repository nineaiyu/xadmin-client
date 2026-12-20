import { describe, expect, it } from "vitest";

import {
  buildRoleFormSubmitPayload,
  roleFieldFormValue,
  roleFieldReadonlyFormValue,
  roleRulesPks
} from "../roleFormValues";
import { menuFieldKey } from "@/components/ReMenuPermissionTree/utils/treeKeys";

describe("roleFieldFormValue", () => {
  it("passes through array field values unchanged", () => {
    const arr = ["menu-1", menuFieldKey("menu-1", "f-1")];
    expect(roleFieldFormValue(arr)).toBe(arr);
    expect(roleFieldFormValue([])).toEqual([]);
  });

  it("flattens {menuPk: [fieldPk]} dicts into synthetic keys", () => {
    expect(
      roleFieldFormValue({ "menu-1": ["f-1", "f-2"], "menu-2": ["f-3"] })
    ).toEqual([
      menuFieldKey("menu-1", "f-1"),
      menuFieldKey("menu-1", "f-2"),
      menuFieldKey("menu-2", "f-3")
    ]);
  });

  it("tolerates empty or malformed values", () => {
    expect(roleFieldFormValue(undefined)).toEqual([]);
    expect(roleFieldFormValue(null)).toEqual([]);
    expect(roleFieldFormValue({})).toEqual([]);
    expect(roleFieldFormValue({ "menu-1": null })).toEqual([]);
  });
});

describe("roleFieldReadonlyFormValue", () => {
  it("与 field 同口径：字典归一化为合成字段键，列表行空数组原样返回", () => {
    expect(
      roleFieldReadonlyFormValue({ "menu-1": ["f-1"], "menu-2": ["f-3"] })
    ).toEqual([menuFieldKey("menu-1", "f-1"), menuFieldKey("menu-2", "f-3")]);
    expect(roleFieldReadonlyFormValue([])).toEqual([]);
  });

  it("tolerates empty or malformed values", () => {
    expect(roleFieldReadonlyFormValue(undefined)).toEqual([]);
    expect(roleFieldReadonlyFormValue({})).toEqual([]);
    expect(roleFieldReadonlyFormValue({ "menu-1": null })).toEqual([]);
  });
});

describe("roleRulesPks", () => {
  it("对象数组取 pk 并统一为字符串数组", () => {
    expect(
      roleRulesPks([
        { pk: 1, name: "本部门", label: "本部门" },
        { pk: "r-2", name: "全部" }
      ])
    ).toEqual(["1", "r-2"]);
  });

  it("字符串数组原样去空，容忍缺失与异常值", () => {
    expect(roleRulesPks(["r-1", "", null, "r-2"])).toEqual(["r-1", "r-2"]);
    expect(roleRulesPks(undefined)).toEqual([]);
    expect(roleRulesPks(null)).toEqual([]);
    expect(roleRulesPks({})).toEqual([]);
  });
});

describe("buildRoleFormSubmitPayload", () => {
  const baseFormData = {
    pk: 1,
    name: "角色",
    menu: ["menu-1"],
    fields: { "menu-1": ["f-1"] },
    rules: [{ pk: "r-1", name: "规则" }]
  };

  it("编辑态未触碰授权树：剔除授权键并保留归一化后的 rules", () => {
    const payload = buildRoleFormSubmitPayload({
      formData: {
        ...baseFormData,
        readonly_fields: { "menu-1": ["f-1"] }
      },
      permissions: { touched: false, fields: null, readonlyFields: null }
    });
    expect(payload).toEqual({
      pk: 1,
      name: "角色",
      rules: ["r-1"]
    });
  });

  it("编辑态触碰授权树：显式提交 fields 与 readonly_fields", () => {
    const payload = buildRoleFormSubmitPayload({
      formData: baseFormData,
      permissions: {
        touched: true,
        fields: { "menu-1": ["f-1", "f-2"] },
        readonlyFields: { "menu-1": ["f-1"] }
      }
    });
    expect(payload).toEqual({
      pk: 1,
      name: "角色",
      menu: ["menu-1"],
      rules: ["r-1"],
      fields: { "menu-1": ["f-1", "f-2"] },
      readonly_fields: { "menu-1": ["f-1"] }
    });
  });

  it("清空可见/只读字段：空字典照常提交（显式撤销）", () => {
    const payload = buildRoleFormSubmitPayload({
      formData: baseFormData,
      permissions: { touched: true, fields: {}, readonlyFields: {} }
    });
    expect(payload.fields).toEqual({});
    expect(payload.readonly_fields).toEqual({});
  });

  it("触碰过授权树但树状态为空时兜底为空字典", () => {
    const payload = buildRoleFormSubmitPayload({
      formData: baseFormData,
      permissions: { touched: true, fields: null, readonlyFields: null }
    });
    expect(payload.fields).toEqual({});
    expect(payload.readonly_fields).toEqual({});
  });

  it("新增态未触碰授权树：保持既有载荷并归一化 rules", () => {
    const payload = buildRoleFormSubmitPayload({
      formData: {
        pk: 1,
        name: "角色",
        menu: [],
        fields: {},
        rules: [{ pk: "r-1", name: "规则" }]
      },
      isAdd: true,
      permissions: { touched: false, fields: null, readonlyFields: null }
    });
    expect(payload).toEqual({
      pk: 1,
      name: "角色",
      menu: [],
      fields: {},
      rules: ["r-1"]
    });
  });

  it("新增态触碰授权树：同时提交 fields 与 readonly_fields", () => {
    const payload = buildRoleFormSubmitPayload({
      formData: { pk: 1, name: "角色", menu: [], fields: {} },
      isAdd: true,
      permissions: {
        touched: true,
        fields: { "menu-1": ["f-1"] },
        readonlyFields: { "menu-1": ["f-1"] }
      }
    });
    expect(payload.fields).toEqual({ "menu-1": ["f-1"] });
    expect(payload.readonly_fields).toEqual({ "menu-1": ["f-1"] });
  });
});
