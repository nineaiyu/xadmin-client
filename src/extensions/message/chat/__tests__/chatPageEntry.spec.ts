import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, KeepAlive, nextTick, ref } from "vue";
import { enableAutoUnmount, mount } from "@vue/test-utils";

/** 聊天室首页进入只拉一轮会话与联系人：keep-alive 挂载会连续触发 mounted 与 activated */

const { loadRooms, loadContacts, connect } = vi.hoisted(() => ({
  loadRooms: vi.fn(),
  loadContacts: vi.fn(),
  connect: vi.fn()
}));

vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key, locale: ref("zh-CN") })
  };
});

vi.mock("@/utils/message", () => ({ message: vi.fn() }));

vi.mock("vue-router", () => ({
  useRoute: () => ({ query: {}, path: "/chat" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() })
}));

vi.mock("@/hooks/useConfirm", () => ({
  useConfirm: () => vi.fn().mockResolvedValue(true)
}));

vi.mock("@/hooks/useFullHeightPanel", () => ({
  useFullHeightPanel: () => ({
    pageRef: ref(null),
    panelHeight: ref(600),
    panelMinHeight: ref(400),
    isNarrow: ref(false),
    measure: vi.fn()
  })
}));

vi.mock("@/components/ReNavDrawer", async () => {
  const { defineComponent: define } = await import("vue");
  return {
    ReNavDrawer: define({
      name: "ReNavDrawer",
      template: "<div><slot /></div>"
    })
  };
});

vi.mock("@/extensions/message/chat/components/ChatSidebar.vue", async () => {
  const { defineComponent: define } = await import("vue");
  return { default: define({ name: "ChatSidebar", template: "<div />" }) };
});

vi.mock("@/extensions/message/chat/components/ChatWindow.vue", async () => {
  const { defineComponent: define } = await import("vue");
  return { default: define({ name: "ChatWindow", template: "<div />" }) };
});

vi.mock("../hooks/useChat", async () => {
  const { ref: createRef } = await import("vue");
  const roomState = {
    rooms: createRef([]),
    contacts: createRef([]),
    activeRoom: createRef(null),
    aiEnabled: createRef(false),
    aiHint: createRef(""),
    loadingRooms: createRef(false),
    loadingContacts: createRef(false),
    roomsError: createRef(""),
    loadRooms,
    loadContacts,
    openPrivate: vi.fn(),
    upsertRoom: vi.fn(),
    activate: vi.fn()
  };
  return {
    useChat: () => ({
      roomState,
      rooms: roomState.rooms,
      contacts: roomState.contacts,
      activeRoom: roomState.activeRoom,
      activeRoomId: createRef(0),
      messages: createRef([]),
      messageGroups: createRef([]),
      hasMore: createRef(false),
      loadingHistory: createRef(false),
      loadingMore: createRef(false),
      loadFailed: createRef(""),
      streaming: createRef(false),
      connected: createRef(false),
      denied: createRef(false),
      pendingCount: createRef(0),
      uploading: createRef(0),
      me: createRef({ pk: 1, username: "me", avatar: "" }),
      setScroller: vi.fn(),
      connect,
      disconnect: vi.fn(),
      activate: vi.fn(),
      loadHistory: vi.fn(),
      loadMore: vi.fn(),
      onScroll: vi.fn(),
      scrollToBottom: vi.fn(),
      send: vi.fn(),
      sendAttachment: vi.fn(),
      sendAi: vi.fn(),
      resend: vi.fn(),
      recall: vi.fn(),
      toggleReaction: vi.fn(),
      markRead: vi.fn(),
      isMine: () => true,
      upsertMessage: vi.fn(),
      abortStream: vi.fn()
    })
  };
});

import ChatPage from "../index.vue";

enableAutoUnmount(afterEach);

const Host = defineComponent({
  name: "ChatHost",
  components: { ChatPage, KeepAlive },
  props: { show: { type: Boolean, default: true } },
  template: '<KeepAlive><ChatPage v-if="show" /></KeepAlive>'
});

const flush = async () => {
  await nextTick();
  await Promise.resolve();
  await nextTick();
};

describe("聊天室首次进入", () => {
  beforeEach(() => {
    loadRooms.mockReset();
    loadContacts.mockReset();
    connect.mockReset();
    loadRooms.mockResolvedValue(undefined);
    loadContacts.mockResolvedValue(undefined);
  });

  it("keep-alive 首挂载只拉一轮会话与联系人", async () => {
    mount(Host, { global: { directives: { loading: {} } } });
    await flush();
    expect(loadRooms).toHaveBeenCalledTimes(1);
    expect(loadContacts).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("切走再切回时刷新在线态", async () => {
    const wrapper = mount(Host, { global: { directives: { loading: {} } } });
    await flush();
    // 离开页面后其它人进出的在线态，切回时必须重新拉取
    await wrapper.setProps({ show: false });
    await wrapper.setProps({ show: true });
    await flush();
    expect(loadRooms).toHaveBeenCalledTimes(2);
    expect(loadContacts).toHaveBeenCalledTimes(2);
  });
});
