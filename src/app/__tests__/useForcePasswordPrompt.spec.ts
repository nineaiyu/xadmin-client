// 强制改密提示的守护测试：每会话只提示一次、已在个人配置页不提示、
// 确认后跳转个人配置页、取消不跳转。用户/路由/确认框全部注入替身。
import { effectScope, reactive } from "vue";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import {
  useForcePasswordPrompt,
  type ForcePasswordRouter,
  type ForcePasswordRoute,
  type ForcePasswordUser
} from "@/app/useForcePasswordPrompt";

function createPrompt(options: {
  mustChangePassword?: boolean;
  path?: string;
  confirmed?: boolean;
}) {
  const scope = effectScope();
  const user = reactive<ForcePasswordUser>({
    mustChangePassword: options.mustChangePassword ?? false
  });
  const route = reactive<ForcePasswordRoute>({
    path: options.path ?? "/dashboard"
  });
  const router: ForcePasswordRouter = { push: vi.fn() };
  const confirm = vi.fn((_message?: string, _dialog?: unknown) =>
    Promise.resolve(options.confirmed ?? true)
  );
  scope.run(() => useForcePasswordPrompt({ user, route, router, confirm }));
  return { scope, user, route, router, confirm };
}

describe("useForcePasswordPrompt", () => {
  it("标记为需改密时立即提示，确认后跳转个人配置页", async () => {
    const { confirm, router } = createPrompt({ mustChangePassword: true });
    await flushPromises();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith("/settings/basic");
  });

  it("取消提示不跳转", async () => {
    const { confirm, router } = createPrompt({
      mustChangePassword: true,
      confirmed: false
    });
    await flushPromises();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("已在个人配置页时不提示", async () => {
    const { confirm } = createPrompt({
      mustChangePassword: true,
      path: "/settings/basic"
    });
    await flushPromises();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("未标记需改密时不提示", async () => {
    const { confirm } = createPrompt({ mustChangePassword: false });
    await flushPromises();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("同一会话内只提示一次：标记先清除再置位不会重复弹窗", async () => {
    const { confirm, user } = createPrompt({ mustChangePassword: true });
    await flushPromises();
    expect(confirm).toHaveBeenCalledTimes(1);

    user.mustChangePassword = false;
    await flushPromises();
    user.mustChangePassword = true;
    await flushPromises();
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});
