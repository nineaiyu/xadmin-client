import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, nextTick } from "vue";
import type { Component } from "vue";
import type { RouteMeta, RouteRecordRaw } from "vue-router";
import {
  registerExtension,
  resetExtensions,
  unregisterExtension
} from "@/sdk/plugin/extension";
import { addAsyncRoutes } from "../async-routes";

const MISSING_TEXT = "页面组件未找到，请联系管理员检查菜单配置。";

const pageComponent = (name: string) =>
  defineComponent({
    name,
    render: () => h("div", { class: "runtime-page" }, name)
  });

function leaf(path: string, name: string, component: unknown): RouteRecordRaw {
  return {
    path,
    name,
    component,
    meta: { title: name }
  } as RouteRecordRaw;
}

function componentName(component: unknown): string | undefined {
  return (component as { name?: string } | undefined)?.name;
}

function mountRouteComponent(component: unknown) {
  return mount(component as Component);
}

afterEach(() => {
  resetExtensions();
  vi.restoreAllMocks();
});

describe("addAsyncRoutes runtime 扩展页面回退", () => {
  it("静态 keys 未命中时命中已注册的同步页面组件并渲染，且不输出未匹配日志", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const page = pageComponent("RuntimeSyncPage");
    registerExtension({
      id: "rt-sync",
      pages: { "extensions/rt-spec/page": page }
    });

    const routes = addAsyncRoutes([
      leaf("/rt-spec", "RtSpec", "extensions/rt-spec/page")
    ]);

    expect(errorSpy).not.toHaveBeenCalled();
    const wrapper = mountRouteComponent(routes?.[0].component);
    await nextTick();
    expect(wrapper.text()).toBe("RuntimeSyncPage");
    wrapper.unmount();
  });

  it("加载器解包 `{ default }` 模块并渲染真实组件（含 /src 与 .vue 归一化）", async () => {
    const loadedPage = pageComponent("RuntimeLoadedPage");
    let calls = 0;
    registerExtension({
      id: "rt-loader",
      pages: {
        "extensions/rt-loader/view": async () => {
          calls += 1;
          return { default: loadedPage };
        }
      }
    });

    const routes = addAsyncRoutes([
      leaf("/rt-loader", "RtLoader", "/src/extensions/rt-loader/view.vue")
    ]);
    const wrapper = mountRouteComponent(routes?.[0].component);
    await flushPromises();

    expect(calls).toBe(1);
    expect(wrapper.text()).toBe("RuntimeLoadedPage");
    wrapper.unmount();
  });

  it("加载器直接返回组件时同样可用", async () => {
    const directPage = pageComponent("RuntimeDirectPage");
    registerExtension({
      id: "rt-direct",
      pages: {
        "runtime:rt-direct/direct": async () => directPage
      }
    });

    const routes = addAsyncRoutes([
      leaf("/rt-direct", "RtDirect", "runtime:rt-direct/direct")
    ]);
    const wrapper = mountRouteComponent(routes?.[0].component);
    await flushPromises();

    expect(wrapper.text()).toBe("RuntimeDirectPage");
    wrapper.unmount();
  });

  it("未注册的 runtime 页面仍输出错误日志并渲染兜底提示", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const routes = addAsyncRoutes([
      leaf("/rt-missing", "RtMissing", "extensions/rt-missing/page")
    ]);

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const wrapper = mountRouteComponent(routes?.[0].component);
    await nextTick();
    expect(wrapper.text()).toBe(MISSING_TEXT);
    wrapper.unmount();
  });

  it("路由构建后才注册的 runtime 页面自动渲染，卸载后回退兜底提示", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const page = pageComponent("LateRegisteredPage");
    const routes = addAsyncRoutes([
      leaf(
        "/rt-late-register",
        "RtLateRegister",
        "extensions/rt-late-register/page"
      )
    ]);
    expect(errorSpy).toHaveBeenCalledTimes(1);

    const wrapper = mountRouteComponent(routes?.[0].component);
    await nextTick();
    expect(wrapper.text()).toBe(MISSING_TEXT);

    registerExtension({
      id: "rt-late-register",
      pages: { "extensions/rt-late-register/page": page }
    });
    await nextTick();
    expect(wrapper.text()).toBe("LateRegisteredPage");

    unregisterExtension("rt-late-register");
    await nextTick();
    expect(wrapper.text()).toBe(MISSING_TEXT);
    wrapper.unmount();
  });

  it("重载 runtime 扩展后已生成路由切换到新页面", async () => {
    const v1Page = pageComponent("RuntimePageV1");
    const v2Page = pageComponent("RuntimePageV2");
    registerExtension({
      id: "rt-reload",
      pages: { "extensions/rt-reload/page": v1Page }
    });
    const routes = addAsyncRoutes([
      leaf("/rt-reload", "RtReload", "extensions/rt-reload/page")
    ]);
    const wrapper = mountRouteComponent(routes?.[0].component);
    await nextTick();
    expect(wrapper.text()).toBe("RuntimePageV1");

    unregisterExtension("rt-reload");
    registerExtension({
      id: "rt-reload",
      pages: { "extensions/rt-reload/page": v2Page }
    });
    await nextTick();
    expect(wrapper.text()).toBe("RuntimePageV2");
    wrapper.unmount();
  });

  it("异步 loader 重载后旧 loader 迟到不覆盖新页面", async () => {
    let resolveOld: ((value: { default: Component }) => void) | undefined;
    const oldPage = pageComponent("OldPage");
    const newPage = pageComponent("NewPage");
    const oldLoader = () =>
      new Promise<{ default: Component }>(resolve => {
        resolveOld = resolve;
      });
    registerExtension({
      id: "rt-late",
      pages: { "extensions/rt-late/page": oldLoader }
    });
    const routes = addAsyncRoutes([
      leaf("/rt-late", "RtLate", "extensions/rt-late/page")
    ]);
    const wrapper = mountRouteComponent(routes?.[0].component);
    await nextTick();

    unregisterExtension("rt-late");
    registerExtension({
      id: "rt-late",
      pages: { "extensions/rt-late/page": newPage }
    });
    await nextTick();
    expect(wrapper.text()).toBe("NewPage");

    resolveOld?.({ default: oldPage });
    await flushPromises();
    expect(wrapper.text()).toBe("NewPage");
    wrapper.unmount();
  });

  it("异步 loader 失败时回退提示且不抛未捕获异常", async () => {
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    registerExtension({
      id: "rt-reject",
      pages: {
        "extensions/rt-reject/page": async () => {
          throw new Error("loader failed");
        }
      }
    });

    const routes = addAsyncRoutes([
      leaf("/rt-reject", "RtReject", "extensions/rt-reject/page")
    ]);
    const wrapper = mountRouteComponent(routes?.[0].component);
    await flushPromises();

    expect(warnSpy).toHaveBeenCalled();
    expect(wrapper.text()).toBe(MISSING_TEXT);
    wrapper.unmount();
  });

  it("静态页面命中优先于 runtime 页面注册", () => {
    const override = pageComponent("RuntimeOverride");
    registerExtension({
      id: "rt-override",
      pages: { "system/user": override }
    });

    const routes = addAsyncRoutes([
      leaf("/system/user", "SystemUser", "system/user")
    ]);

    expect(routes?.[0].component).not.toBe(override);
    expect(typeof routes?.[0].component).toBe("function");
  });

  it("目录节点自身不解析页面，子路由按 runtime 页面解析", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const childPage = pageComponent("RuntimeDirChild");
    registerExtension({
      id: "rt-dir",
      pages: { "extensions/rt-dir/page": childPage }
    });

    const routes = addAsyncRoutes([
      {
        path: "/rt-dir",
        meta: { title: "目录" },
        children: [leaf("/rt-dir/page", "RtDirPage", "extensions/rt-dir/page")]
      } as RouteRecordRaw
    ]);

    expect(routes?.[0].component).toBeUndefined();
    expect(errorSpy).not.toHaveBeenCalled();
    const wrapper = mountRouteComponent(routes?.[0].children?.[0].component);
    await nextTick();
    expect(wrapper.text()).toBe("RuntimeDirChild");
    wrapper.unmount();
  });

  it("空目录（无子路由且无 component）行为不变：隐藏菜单并走兜底页", () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const routes = addAsyncRoutes([
      {
        path: "/rt-empty",
        name: "RtEmpty",
        meta: { title: "空目录" }
      } as RouteRecordRaw
    ]);

    expect((routes?.[0].meta as RouteMeta).showLink).toBe(false);
    expect(componentName(routes?.[0].component)).toBe("MissingRoutePage");
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
