import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";

/** 顶栏铃铛的加载态：首屏与每次重拉都要有反馈（角标 / 列表语义不变） */

const mocks = vi.hoisted(() => ({
  unread: vi.fn(),
  batchRead: vi.fn(),
  setNoticeCount: vi.fn(),
  message: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/api/user/notice", () => ({
  userNoticeReadApi: { unread: mocks.unread, batchRead: mocks.batchRead }
}));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/components/ReNoticeShow/noticeDetailDialog", () => ({
  openNoticeDetailDialog: vi.fn()
}));
vi.mock("@/router/utils", () => ({ hasAuth: () => true }));
vi.mock("@/store/modules/notice", () => ({
  useNoticeStoreHook: () => ({
    noticeCount: 0,
    SET_NOTICECOUNT: mocks.setNoticeCount
  })
}));
vi.mock("@/utils/approvalBadge", () => ({
  useApprovalBadge: () => ({ totalPendingCount: ref(0) }),
  refreshApprovalBadge: vi.fn()
}));
vi.mock("@/utils/taskCenter", () => ({
  useTaskCenter: () => ({ runningCount: ref(0) }),
  refreshTaskCenter: vi.fn()
}));
vi.mock("@/components/ReTaskCenterDrawer/taskCenterDrawer", () => ({
  openTaskCenterDrawer: vi.fn()
}));
vi.mock("@/components/ReEmpty", () => ({
  default: defineComponent({ name: "ReEmpty", template: "<div />" })
}));
vi.mock("./components/NoticeList.vue", () => ({
  default: defineComponent({
    name: "NoticeListStub",
    props: ["list", "emptyText"],
    template: "<div />"
  })
}));

import LayNotice from "./index.vue";

/** el-dropdown 需要暴露 handleClose，并允许测试触发 visibleChange（展开即重拉） */
const DropdownStub = defineComponent({
  name: "ElDropdown",
  emits: ["visibleChange"],
  setup(_, { slots, expose }) {
    expose({ handleClose: vi.fn() });
    return () => h("div", [slots.default?.(), slots.dropdown?.()]);
  }
});

const payload = (total: number) => ({
  code: 1000,
  data: { total, results: [{ key: "1", name: "layout.notice", list: [] }] }
});

/** 记录 v-loading 的每次取值（true = 显示加载态） */
const loadingStates: boolean[] = [];
const loadingDirective = {
  mounted(_el: HTMLElement, binding: { value: unknown }) {
    loadingStates.push(Boolean(binding.value));
  },
  updated(_el: HTMLElement, binding: { value: unknown }) {
    loadingStates.push(Boolean(binding.value));
  }
};

const mountNotice = () =>
  mount(LayNotice, {
    global: {
      components: { "el-dropdown": DropdownStub },
      stubs: {
        IconifyIconOffline: true,
        "el-tabs": { template: "<div><slot /></div>" },
        "el-tab-pane": { template: "<div><slot /></div>" }
      },
      directives: { loading: loadingDirective }
    }
  });

describe("顶栏铃铛加载态", () => {
  it("首屏与展开重拉都点亮 loading，落地后熄灭", async () => {
    loadingStates.length = 0;
    let resolveFirst!: (value: unknown) => void;
    mocks.unread.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveFirst = resolve;
        })
    );
    const wrapper = mountNotice();
    await flushPromises();
    expect(loadingStates.at(-1)).toBe(true);

    resolveFirst(payload(2));
    await flushPromises();
    expect(loadingStates.at(-1)).toBe(false);
    expect(mocks.setNoticeCount).toHaveBeenLastCalledWith(2);

    // 展开弹层触发重拉：必须再次看到加载态，落地后熄灭
    let resolveSecond!: (value: unknown) => void;
    mocks.unread.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveSecond = resolve;
        })
    );
    wrapper.findComponent(DropdownStub).vm.$emit("visibleChange", true);
    await flushPromises();
    expect(loadingStates.at(-1)).toBe(true);

    resolveSecond(payload(5));
    await flushPromises();
    expect(loadingStates.at(-1)).toBe(false);
    expect(mocks.setNoticeCount).toHaveBeenLastCalledWith(5);
  });
});
