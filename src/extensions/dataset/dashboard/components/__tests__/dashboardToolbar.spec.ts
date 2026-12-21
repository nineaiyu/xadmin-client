import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import type { DashboardItem } from "@/extensions/dataset/api/dataset/datasets";
import DashboardToolbar from "../DashboardToolbar.vue";

/**
 * 仪表盘工具栏：删除入口与编辑 / 设置同口径——非 owner 即使有 destroy 权限也不露出
 * （后端对非 owner 的删除恒回 1003 拒绝，露出入口只会点出一次失败提示）。
 */

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const dashboard = (is_owner?: boolean): DashboardItem => ({
  pk: "d1",
  name: "看板",
  visibility: "shared",
  layout: [],
  is_owner
});

const mountToolbar = (props: Record<string, unknown> = {}) =>
  mount(DashboardToolbar, {
    props: {
      canEdit: true,
      canCreate: true,
      canDestroy: true,
      current: dashboard(true),
      dashboards: [],
      editing: true,
      saving: false,
      exportingSnapshot: false,
      ...props
    },
    global: {
      stubs: {
        "el-card": { template: "<div><slot /></div>" },
        "el-button": { template: "<button><slot /></button>" },
        "el-select": { template: "<div><slot /></div>" },
        "el-option": true,
        "el-divider": true
      }
    }
  });

const hasRemove = (wrapper: ReturnType<typeof mountToolbar>) =>
  wrapper.text().includes("dashboard.remove");

describe("DashboardToolbar 删除入口归属判定", () => {
  it("owner + 编辑态 + destroy 权限：露出删除", () => {
    expect(hasRemove(mountToolbar())).toBe(true);
  });

  it("非 owner：即使有 destroy 权限也不露出删除", () => {
    expect(hasRemove(mountToolbar({ current: dashboard(false) }))).toBe(false);
  });

  it("无 destroy 权限：不露出删除", () => {
    expect(hasRemove(mountToolbar({ canDestroy: false }))).toBe(false);
  });

  it("浏览态（非编辑）：不露出删除", () => {
    expect(hasRemove(mountToolbar({ editing: false }))).toBe(false);
  });
});
