import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listDirectory: vi.fn(),
  message: vi.fn(),
  addDrawer: vi.fn(),
  /** search-fields 元数据（标签下拉候选的来源） */
  fields: vi.fn()
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: { value: "zh-CN" } })
}));
vi.mock("@pureadmin/utils", () => ({ deviceDetection: () => false }));
vi.mock("@/api/identity/directory", () => ({
  // 标签候选为可选能力：默认返回空 choices，页面降级为不显示标签筛选
  directoryApi: {
    fields: mocks.fields
  },
  listDirectory: mocks.listDirectory
}));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
// 详情抽屉不在本用例范围：其依赖的剪贴板出口会引入真实 i18n 装配
vi.mock("@/utils/clipboard", () => ({
  copyText: vi.fn(),
  writeClipboardText: vi.fn()
}));
vi.mock("@/components/ReDrawer", () => ({ addDrawer: mocks.addDrawer }));
vi.mock("@/components/ReDialog/size", () => ({
  drawerSize: () => "60%",
  DRAWER_NARROW_WIDTH: 460
}));
vi.mock("@/components/ReEmpty", () => ({
  default: {
    name: "ReEmpty",
    props: ["description"],
    template: "<div class='re-empty'>{{ description }}</div>"
  }
}));

import DirectoryMembers from "./DirectoryMembers.vue";
import MemberListTable from "./MemberListTable.vue";
import type { DirectoryMember } from "@/api/identity/directory";

const member: DirectoryMember = {
  pk: 1,
  avatar: null,
  username: "e2e_user",
  nickname: "E2E普通用户",
  gender: null,
  dept: { pk: 10, name: "研发部" },
  posts: [
    { pk: "p1", name: "前端岗", code: "fe", label: "前端岗" },
    { pk: "p2", name: "后端岗", code: "be", label: "后端岗" }
  ],
  email: "u@example.com",
  phone: "13800000000",
  is_active: true,
  last_login: null,
  date_joined: "2024-01-01"
};

const stubs = {
  "el-input": { template: "<div><slot name='prefix' /></div>" },
  "el-button": { template: "<button><slot /></button>" },
  "el-select": { template: "<div class='el-select-stub'><slot /></div>" },
  "el-option": { template: "<div />" },
  "el-radio-group": { template: "<div><slot /></div>" },
  "el-radio-button": { template: "<div><slot /></div>" },
  "el-icon": { template: "<span><slot /></span>" },
  "el-divider": { template: "<div />" },
  "el-scrollbar": { template: "<div><slot /></div>" },
  "el-pagination": {
    // 真实分页器内部会渲染「每页条数」下拉，按同一结构给断言用
    template:
      "<div class='el-pagination'><input class='el-select__input' /></div>"
  },
  "el-avatar": { template: "<span><slot /></span>" },
  "el-tag": { template: "<span><slot /></span>" },
  IconifyIconOffline: { template: "<i />" }
};

const mountMembers = () =>
  mount(DirectoryMembers, {
    props: { mode: "dept", dept: "", post: "" },
    global: { stubs, directives: { loading: {} } }
  });

const okEnvelope = {
  code: 1000,
  detail: "",
  data: { results: [member], total: 1 }
};

beforeEach(() => {
  mocks.fields.mockResolvedValue({ code: 1000, data: [] });
});

describe("通讯录成员名录的空态与失败态", () => {
  it("加载成功：渲染成员卡片，不出现空态", async () => {
    mocks.listDirectory.mockResolvedValue(okEnvelope);

    const wrapper = mountMembers();
    await flushPromises();

    expect(wrapper.findAll(".member-card")).toHaveLength(1);
    expect(wrapper.find(".re-empty").exists()).toBe(false);
  });

  it("首次加载失败且无成员：失败空态带重试，不伪装成「暂无成员」", async () => {
    mocks.listDirectory.mockRejectedValue(new Error("network down"));

    const wrapper = mountMembers();
    await flushPromises();

    expect(mocks.message).toHaveBeenCalled();
    expect(wrapper.find(".re-empty").text()).toBe(
      "directory.membersLoadFailed"
    );
  });

  it("已有成员时刷新失败：保留已有行，不在列表下方再堆一份失败空态", async () => {
    mocks.listDirectory.mockResolvedValue(okEnvelope);
    const wrapper = mountMembers();
    await flushPromises();

    mocks.listDirectory.mockRejectedValue(new Error("network down"));
    // 复用页内搜索入口触发一次刷新（与用户操作同路径）
    const searchButton = wrapper
      .findAll("button")
      .find(button => button.text() === "directory.search");
    await searchButton?.trigger("click");
    await flushPromises();

    expect(wrapper.findAll(".member-card")).toHaveLength(1);
    expect(wrapper.find(".re-empty").exists()).toBe(false);
  });
});

describe("成员名录筛选控件的可访问名", () => {
  it("标签筛选下拉带业务字段名（非「请选择」类泛称）", async () => {
    mocks.listDirectory.mockResolvedValue(okEnvelope);
    mocks.fields.mockResolvedValue({
      code: 1000,
      data: [{ key: "tag", choices: [{ value: "vip", label: "VIP" }] }]
    });

    const wrapper = mountMembers();
    await flushPromises();

    expect(wrapper.find(".el-select-stub").attributes("aria-label")).toBe(
      "directory.filterByTag"
    );
  });

  it("分页「每页条数」下拉带可访问名（EP 内部渲染，无 props 入口）", async () => {
    mocks.listDirectory.mockResolvedValue(okEnvelope);

    const wrapper = mountMembers();
    await flushPromises();

    expect(
      wrapper.find(".el-pagination .el-select__input").attributes("aria-label")
    ).toBe("tableA11y.pageSize");
  });
});

describe("成员列表视图", () => {
  it("岗位标签按截断展示，全名落在 title 上", () => {
    const wrapper = mount(MemberListTable, {
      props: { members: [member] },
      global: { stubs }
    });

    const postCell = wrapper.find('[data-testid="member-post"]');
    expect(postCell.text()).toContain("前端岗");
    expect(postCell.text()).toContain("+1");
    expect(postCell.find("[title]").attributes("title")).toBe("前端岗、后端岗");
  });
});
