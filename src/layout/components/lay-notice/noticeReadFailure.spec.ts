import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";

const mocks = vi.hoisted(() => ({
  unread: vi.fn(),
  batchRead: vi.fn(),
  message: vi.fn(),
  openDetail: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/api/user/notice", () => ({
  userNoticeReadApi: { unread: mocks.unread, batchRead: mocks.batchRead }
}));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/components/ReNoticeShow/noticeDetailDialog", () => ({
  openNoticeDetailDialog: mocks.openDetail
}));
vi.mock("@/router/utils", () => ({ hasAuth: () => true }));
vi.mock("@/store/modules/notice", () => ({
  useNoticeStoreHook: () => ({ noticeCount: 3 })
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
// 列表项点击就地透传：本用例只关心铃铛标记已读的失败分支
vi.mock("./components/NoticeList.vue", () => ({
  default: defineComponent({
    name: "NoticeListStub",
    props: ["list", "emptyText"],
    emits: ["itemClick"],
    template: "<div class='notice-list-stub' />"
  })
}));

import LayNotice from "./index.vue";

/** el-dropdown 需要暴露 handleClose（组件点击后会先收起弹层） */
const DropdownStub = defineComponent({
  name: "ElDropdown",
  setup(_, { slots, expose }) {
    expose({ handleClose: vi.fn() });
    return () => h("div", [slots.default?.(), slots.dropdown?.()]);
  }
});

const unreadPayload = {
  code: 1000,
  data: {
    total: 1,
    results: [{ key: "1", name: "layout.notice", list: [] }]
  }
};

const clickUnread = async () => {
  mocks.unread.mockResolvedValue(unreadPayload);
  const wrapper = mount(LayNotice, {
    global: {
      components: { "el-dropdown": DropdownStub },
      stubs: { IconifyIconOffline: true }
    }
  });
  await flushPromises();
  wrapper.findComponent({ name: "NoticeListStub" }).vm.$emit("itemClick", {
    pk: 7,
    unread: true
  });
  await flushPromises();
};

describe("顶栏铃铛：点击未读消息标记已读", () => {
  it("业务码失败：给出可读提示并刷新角标", async () => {
    mocks.batchRead.mockResolvedValue({ code: 1001, detail: "无权操作" });
    await clickUnread();

    expect(mocks.batchRead).toHaveBeenCalledWith({ pks: [7] });
    expect(mocks.message).toHaveBeenCalledWith("无权操作", { type: "warning" });
    // 首次拉取 + 失败后刷新各一次
    expect(mocks.unread).toHaveBeenCalledTimes(2);
    expect(mocks.openDetail).toHaveBeenCalled();
  });

  it("请求异常：提示失败且不产生未处理拒绝，角标照常刷新", async () => {
    mocks.batchRead.mockRejectedValue(new Error("network"));
    await clickUnread();

    expect(mocks.message).toHaveBeenCalledWith("userNotice.readFailed", {
      type: "warning"
    });
    expect(mocks.unread).toHaveBeenCalledTimes(2);
  });
});
