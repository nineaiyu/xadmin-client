import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ message: vi.fn() }));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/utils/message", () => ({ message: mocks.message }));

import { useAiConversationActions } from "./useAiConversationActions";

const build = (results: {
  created?: boolean;
  renamed?: boolean;
  removed?: boolean;
}) => {
  const newConversation = vi.fn(async () => results.created ?? true);
  const renameConversation = vi.fn(async () => results.renamed ?? true);
  const deleteConversation = vi.fn(async () => results.removed ?? true);
  const actions = useAiConversationActions({
    newConversation,
    renameConversation,
    deleteConversation
  });
  return { actions, newConversation, renameConversation, deleteConversation };
};

describe("useAiConversationActions 会话操作提示", () => {
  beforeEach(() => {
    mocks.message.mockReset();
  });

  it("新建成功提示，失败不提示（失败文案由会话域给出）", async () => {
    const ok = build({ created: true });
    await ok.actions.onNewConversation();
    expect(mocks.message).toHaveBeenCalledWith("ai.newConversationDone", {
      type: "success"
    });

    mocks.message.mockReset();
    const failed = build({ created: false });
    await failed.actions.onNewConversation();
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it("重命名把 id 与新标题透传，成功才提示", async () => {
    const ok = build({ renamed: true });
    await ok.actions.onRenameConversation("c-1", "新标题");
    expect(ok.renameConversation).toHaveBeenCalledWith("c-1", "新标题");
    expect(mocks.message).toHaveBeenCalledWith("ai.renameDone", {
      type: "success"
    });

    mocks.message.mockReset();
    const failed = build({ renamed: false });
    await failed.actions.onRenameConversation("c-1", "新标题");
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it("删除成功提示，失败不提示", async () => {
    const ok = build({ removed: true });
    await ok.actions.onRemoveConversation("c-1");
    expect(ok.deleteConversation).toHaveBeenCalledWith("c-1");
    expect(mocks.message).toHaveBeenCalledWith("ai.deleteConversationDone", {
      type: "success"
    });

    mocks.message.mockReset();
    const failed = build({ removed: false });
    await failed.actions.onRemoveConversation("c-1");
    expect(mocks.message).not.toHaveBeenCalled();
  });
});
