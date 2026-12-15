import { mount } from "@vue/test-utils";
import type { ComponentPublicInstance } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ElAlert,
  ElForm,
  ElFormItem,
  ElInput,
  ElOption,
  ElSelect,
  ElSwitch,
  ElTag,
  ElTooltip
} from "element-plus";

const state = vi.hoisted(() => ({
  permissions: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock("@/api/system/menu", () => ({
  menuApi: { permissions: state.permissions }
}));
vi.mock("../../utils/useMenuFilter", () => ({
  displayTitle: (row: { name: string }) => row.name
}));

import MenuPermissionDialog from "../MenuPermissionDialog.vue";

const row = {
  pk: 1,
  name: "SystemUser",
  menuType: 1,
  meta: { title: "" }
} as never;

function mountDialog() {
  return mount(MenuPermissionDialog, {
    props: { row, menuUrlList: [] },
    global: {
      components: {
        ElAlert,
        ElForm,
        ElFormItem,
        ElInput,
        ElOption,
        ElSelect,
        ElSwitch,
        ElTag,
        ElTooltip
      },
      stubs: { ReReadonlyTable: true },
      directives: { loading: {} }
    }
  });
}

describe("权限码生成弹窗的预览竞态", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.permissions.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("清空视图后，上一个视图的慢响应不得回填成当前预览", async () => {
    let resolveRequest!: (value: unknown) => void;
    state.permissions.mockReturnValue(
      new Promise(resolve => {
        resolveRequest = resolve;
      })
    );

    const wrapper = mountDialog();
    const vm = wrapper.vm as ComponentPublicInstance & {
      views?: string[];
      preview?: unknown;
      loading?: boolean;
    };

    vm.views = ["demo.BookViewSet"];
    await wrapper.vm.$nextTick();
    await vi.advanceTimersByTimeAsync(300);
    expect(state.permissions).toHaveBeenCalledTimes(1);
    expect(vm.loading).toBe(true);

    // 清空视图：预览与加载态立刻收口
    vm.views = [];
    await wrapper.vm.$nextTick();
    expect(vm.preview).toBeNull();
    expect(vm.loading).toBe(false);

    resolveRequest({
      code: 1000,
      data: {
        results: [{ name: "list:Book" }],
        create_count: 1,
        update_count: 0
      }
    });
    await vi.advanceTimersByTimeAsync(0);
    await wrapper.vm.$nextTick();
    expect(vm.preview).toBeNull();
    expect(vm.loading).toBe(false);
  });
});
