import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  setCheckedKeys: vi.fn(),
  setReadonlyKeys: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock("@/components/ReMenuPermissionTree", async () => {
  const { pruneReadonlySelection } =
    await import("@/components/ReMenuPermissionTree/utils/permissionTree");
  const { h } = await import("vue");
  return {
    pruneReadonlySelection,
    default: {
      name: "MenuPermissionTreeStub",
      props: ["data", "loading"],
      emits: ["change"],
      setup(_props: unknown, { expose }: { expose: (v: object) => void }) {
        expose({
          setCheckedKeys: mocks.setCheckedKeys,
          setReadonlyKeys: mocks.setReadonlyKeys
        });
        return () => h("div");
      }
    }
  };
});

import RoleForm from "../../components/RoleForm.vue";

beforeEach(() => {
  mocks.setCheckedKeys.mockReset();
  mocks.setReadonlyKeys.mockReset();
});

describe("RoleForm 授权树回显（field / field_readonly）", () => {
  it("详情返回的 field 与 field_readonly 一起初始化授权树与只读标记", async () => {
    const retrieve = vi.fn().mockResolvedValue({
      code: 1000,
      data: {
        menu: [{ pk: "menu-1" }, { pk: "menu-2" }],
        field: { "menu-1": ["f-1", "f-2"] },
        field_readonly: { "menu-1": ["f-2"] }
      }
    });
    mount(RoleForm, {
      props: {
        pk: "role-1",
        api: { retrieve },
        auth: { retrieve: true },
        menuTreeData: []
      }
    });
    await flushPromises();

    expect(retrieve).toHaveBeenCalledWith("role-1");
    expect(mocks.setCheckedKeys).toHaveBeenCalledWith([
      "menu-1",
      "menu-2",
      "menu-1+f-1",
      "menu-1+f-2"
    ]);
    expect(mocks.setReadonlyKeys).toHaveBeenCalledWith(["menu-1+f-2"]);
  });

  it("只读集合按可见字段裁剪：不在 field 内的只读键不回显", async () => {
    const retrieve = vi.fn().mockResolvedValue({
      code: 1000,
      data: {
        menu: [{ pk: "menu-1" }],
        field: { "menu-1": ["f-1"] },
        field_readonly: { "menu-1": ["f-1", "f-2"] }
      }
    });
    mount(RoleForm, {
      props: {
        pk: "role-1",
        api: { retrieve },
        auth: { retrieve: true },
        menuTreeData: []
      }
    });
    await flushPromises();

    expect(mocks.setReadonlyKeys).toHaveBeenCalledWith(["menu-1+f-1"]);
  });

  it("授权树变化上抛 menu / fields / readonly_fields", async () => {
    const retrieve = vi.fn().mockResolvedValue({
      code: 1000,
      data: { menu: [], field: {}, field_readonly: {} }
    });
    const wrapper = mount(RoleForm, {
      props: {
        pk: "role-1",
        api: { retrieve },
        auth: { retrieve: true },
        menuTreeData: []
      }
    });
    await flushPromises();

    const tree = wrapper.findComponent({ name: "MenuPermissionTreeStub" });
    tree.vm.$emit("change", {
      menu: ["menu-1"],
      fields: { "menu-1": ["f-1"] },
      readonly_fields: { "menu-1": ["f-1"] }
    });
    const emitted = wrapper.emitted("change");
    expect(emitted).toHaveLength(1);
    expect(emitted?.[0]?.[0]).toEqual({
      menu: ["menu-1"],
      fields: { "menu-1": ["f-1"] },
      readonly_fields: { "menu-1": ["f-1"] }
    });
  });
});
