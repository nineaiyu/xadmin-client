import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import {
  ElButton,
  ElEmpty,
  ElIcon,
  ElInput,
  ElTag,
  ElTooltip
} from "element-plus";

import type { ChatPeer, ChatRoomItem } from "@/extensions/message/api/chat";

const mocks = vi.hoisted(() => ({
  message: vi.fn(),
  addDialog: vi.fn(),
  closeDialog: vi.fn(),
  membersAuth: true
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
// http 传输层错误文案依赖 plugins/i18n（顶层创建 i18n 实例）：组件测试桩掉取词
vi.mock("@/plugins/i18n", () => ({
  transformI18n: (key: string) => key
}));
// AiMessageBlock 引入剪贴板/引用溯源模块（内部耦合 plugins/i18n），组件测试不触真实实现
vi.mock("@/utils/clipboard", () => ({ copyText: vi.fn() }));
// 附件入口按权限点显隐：真实实现依赖路由/权限 store，这里直接放行
vi.mock("@/router/utils", () => ({
  hasAuth: (code: string) =>
    code === "members:ChatRoom" ? mocks.membersAuth : true
}));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/utils/desktopNotify", () => ({
  desktopNotifyEnabled: () => false,
  disableDesktopNotify: vi.fn(),
  enableDesktopNotify: vi.fn(async () => true),
  isDesktopNotifySupported: () => true
}));
vi.mock("@/components/ReDialog", () => ({
  addDialog: mocks.addDialog,
  closeDialog: mocks.closeDialog
}));

// 重依赖子组件以轻量替身替换（各分支在其专属 spec 内覆盖）
vi.mock("./MessageBubble.vue", () => ({
  default: { name: "MessageBubble", template: "<div class='bubble-stub' />" }
}));
vi.mock("./ChatEmojiPanel.vue", () => ({
  default: { name: "ChatEmojiPanel", template: "<div />" }
}));
vi.mock("./ChatGroupMembersPanel.vue", () => ({
  default: { name: "ChatGroupMembersPanel", template: "<div />" }
}));

import ChatWindow from "./ChatWindow.vue";

const room = (overrides: Partial<ChatRoomItem>): ChatRoomItem =>
  ({
    id: 5,
    room_type: "public",
    room_key: "public",
    name: "公共聊天室",
    peer: null,
    last_message: "",
    last_message_time: "",
    unread_count: 0,
    ...overrides
  }) as ChatRoomItem;

const baseProps = () => ({
  room: room({}),
  groups: [] as never,
  mine: () => false,
  contacts: [] as never,
  aiEnabled: true,
  aiHint: "",
  loading: false,
  hasMore: false,
  loadingMore: false,
  streaming: null,
  connected: true,
  pendingCount: 0,
  isNarrow: false,
  uploading: false,
  mePk: 1
});

const mountWindow = (
  overrides: {
    room?: ChatRoomItem | null;
    aiHint?: string;
    pendingCount?: number;
    contacts?: ChatPeer[];
  } = {}
) =>
  mount(ChatWindow, {
    props: { ...baseProps(), ...overrides },
    global: {
      components: { ElButton, ElEmpty, ElIcon, ElInput, ElTag, ElTooltip },
      stubs: { AiStreamingBubble: true }
    }
  });

describe("ChatWindow 右栏挂载冒烟", () => {
  it("关键 testid 就位：chat-input 挂在外层 div 并包住 textarea（e2e 用后代选择器取输入框）", () => {
    const wrapper = mountWindow();

    expect(wrapper.find('[data-testid="chat-messages"]').exists()).toBe(true);
    const inputWrap = wrapper.find('[data-testid="chat-input"]');
    // 挂点形态契约：data-testid 挂原生 div（Element Plus 的 textarea 形态
    // el-input 不保证属性透传到内部 textarea），textarea 是其后代元素
    expect(inputWrap.element.tagName).toBe("DIV");
    expect(inputWrap.find("textarea").exists()).toBe(true);
    expect(wrapper.find('[data-testid="chat-send"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="chat-room-title"]').text()).toBe(
      "chat.publicRoom"
    );
  });

  it("Enter 发送：emit 去除空白后的内容并清空草稿", async () => {
    const wrapper = mountWindow();
    const textarea = wrapper.find('[data-testid="chat-input"] textarea');
    await textarea.setValue("  hello ");
    await textarea.trigger("keydown", { key: "Enter" });

    expect(wrapper.emitted("send")).toEqual([["hello"]]);
    expect(
      (
        wrapper.find('[data-testid="chat-input"] textarea')
          .element as HTMLTextAreaElement
      ).value
    ).toBe("");
  });

  it("发送按钮：草稿非空可点击 emit send；空草稿时按钮禁用", async () => {
    const wrapper = mountWindow();
    expect(
      wrapper.find('[data-testid="chat-send"]').attributes("disabled")
    ).toBeDefined();

    await wrapper.find('[data-testid="chat-input"] textarea').setValue("hi");
    expect(
      wrapper.find('[data-testid="chat-send"]').attributes("disabled")
    ).toBeUndefined();
    await wrapper.find('[data-testid="chat-send"]').trigger("click");
    expect(wrapper.emitted("send")).toEqual([["hi"]]);
  });

  it("未选中会话：输入区禁用（textarea 不可编辑）", () => {
    const wrapper = mountWindow({ room: null });
    expect(
      wrapper.find('[data-testid="chat-input"] textarea').attributes("disabled")
    ).toBeDefined();
  });

  it("AI 会话：占位文案优先使用后端下发的 aiHint", () => {
    const wrapper = mountWindow({
      room: room({ room_type: "ai" }),
      aiHint: "/kb 知识库问答"
    });
    expect(wrapper.find("textarea").attributes("placeholder")).toBe(
      "/kb 知识库问答"
    );
  });

  it("无 members:ChatRoom 权限：群成员入口不渲染", () => {
    mocks.membersAuth = false;
    const wrapper = mountWindow({ room: room({ room_type: "group" }) });
    expect(wrapper.find('[data-testid="chat-group-members"]').exists()).toBe(
      false
    );
    mocks.membersAuth = true;
  });

  it("群成员弹窗：面板「关闭」事件经 closeDialog 收起弹窗", async () => {
    const wrapper = mountWindow({ room: room({ room_type: "group" }) });
    await wrapper.find('[data-testid="chat-group-members"]').trigger("click");

    const options = mocks.addDialog.mock.calls[0][0];
    const vnode = options.contentRenderer();
    expect(typeof vnode.props.onClose).toBe("function");
    vnode.props.onClose();
    expect(mocks.closeDialog).toHaveBeenCalledWith(options, 0);
  });

  it("列表滚动事件透传给父级；离底悬浮条出现并可点击回底", async () => {
    const wrapper = mountWindow({ pendingCount: 2 });
    await wrapper.find('[data-testid="chat-messages"]').trigger("scroll");
    expect(wrapper.emitted("scroll")).toHaveLength(1);

    expect(wrapper.text()).toContain("chat.newMessages");
    await wrapper.find(".absolute.bottom-full").trigger("click");
    expect(wrapper.emitted("scrollToBottom")).toHaveLength(1);
  });
});

describe("@ 提及键盘导航", () => {
  const peer = {
    pk: 2,
    username: "alice",
    nickname: "Alice",
    online: true
  } as ChatPeer;

  it("输入法组词确认的 Enter 不发送", async () => {
    const wrapper = mountWindow();
    const textarea = wrapper.find('[data-testid="chat-input"] textarea');
    await textarea.setValue("拼音");
    await textarea.trigger("keydown", { key: "Enter", isComposing: true });

    expect(wrapper.emitted("send")).toBeUndefined();
    expect((textarea.element as HTMLTextAreaElement).value).toBe("拼音");
  });

  it("候选打开时 Enter 选中成员而不是发送，随后 Enter 才发送", async () => {
    const wrapper = mountWindow({ contacts: [peer] });
    const textarea = wrapper.find('[data-testid="chat-input"] textarea');
    await textarea.setValue("@");
    expect(wrapper.text()).toContain("Alice");

    await textarea.trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("send")).toBeUndefined();
    expect((textarea.element as HTMLTextAreaElement).value).toBe("@alice ");

    await textarea.trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("send")).toEqual([["@alice"]]);
  });

  it("上下键循环高亮候选，Esc 关闭候选后 Enter 正常发送", async () => {
    const second = {
      ...peer,
      pk: 3,
      username: "bob",
      nickname: "Bob"
    } as ChatPeer;
    const wrapper = mountWindow({ contacts: [peer, second] });
    const textarea = wrapper.find('[data-testid="chat-input"] textarea');
    await textarea.setValue("@");
    expect(
      wrapper.findAll('[role="option"]')[0].attributes("aria-selected")
    ).toBe("true");

    await textarea.trigger("keydown", { key: "ArrowDown" });
    expect(
      wrapper.findAll('[role="option"]')[1].attributes("aria-selected")
    ).toBe("true");

    await textarea.trigger("keydown", { key: "Escape" });
    expect(wrapper.findAll('[role="option"]')).toHaveLength(0);
    await textarea.trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("send")).toEqual([["@"]]);
  });
});
