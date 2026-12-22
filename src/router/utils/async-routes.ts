import {
  computed,
  defineComponent,
  h,
  onBeforeUnmount,
  shallowRef,
  watch
} from "vue";
import type { Component } from "vue";
import type { RouteMeta, RouteRecordRaw, Router } from "vue-router";
import { cloneDeep, storageLocal } from "@pureadmin/utils";
import {
  getRegisteredPage,
  type ExtensionPageComponent
} from "@/sdk/plugin/extensionRegistry";
import { isExternalRoute } from "@/utils/rules/url";
import { getConfig } from "@/config";
import { type RouteConfigs, routerArrays } from "@/layout/types";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import { usePermissionStoreHook } from "@/store/modules/permission";
// 动态路由
import { getAsyncRoutes } from "@/api/routes";
import { useUserStoreHook } from "@/store/modules/user";
import { useSiteConfigStoreHook } from "@/store/modules/siteConfig";
import { clearRouteSnapshot } from "@/utils/routeSnapshot";

import { router } from "../router";
import { reconcileRoutesVersionOnce } from "./routeSnapshotReconcile";
import { isEmptyDirectory, resolveComponentKey } from "./resolve-component";
import { ascending, formatFlatteningRoutes } from "./route-tree";
// 视图懒加载映射由模块裁剪插件按清单生成（键名口径 /src/views/... 与 /src/extensions/...）
import modulesRoutes from "virtual:xadmin-module-view-loaders";

const IFrame = () => import("@/layout/frame.vue");
/** 组件未匹配的兜底页：不再渲染空白（后端脏数据 / 二开页面缺失时给出可读提示） */
const MissingRoutePage = defineComponent({
  name: "MissingRoutePage",
  setup() {
    return () =>
      h("div", { class: "p-6" }, "页面组件未找到，请联系管理员检查菜单配置。");
  }
});

function addPathMatch() {
  // 动态路由就绪后，用 redirect 版本替换 router/index.ts 中预注册的无组件兜底
  // （同名 addRoute 会替换旧记录），保证未匹配路径仍能跳转 404 页
  router.addRoute({
    path: "/:pathMatch(.*)",
    name: "pathMatch",
    redirect: "/error/404"
  });
}

/** 处理动态路由（后端返回的路由） */
function handleAsyncRoutes(routeList: RouteRecordRaw[], authList: string[]) {
  usePermissionStoreHook().handleWholeAuths(authList);
  if (routeList.length === 0) {
    usePermissionStoreHook().handleWholeMenus(routeList);
  } else {
    // 根路由（constantRoutes 首条 Layout 记录）的 children 由构造期保证存在；
    // 原地 splice 保持数组引用不变（options.routes 的消费方按引用读取）
    const rootChildren = router.options.routes[0].children as RouteRecordRaw[];
    const existingPaths = new Set(rootChildren.map(value => value.path));
    const fresh = formatFlatteningRoutes(
      addAsyncRoutes(routeList) ?? []
    ).filter((v: RouteRecordRaw) => !existingPaths.has(v.path));
    // 批量注册（原实现逐条 push + 每条全量 ascending 重排 + 每条重注册 "/"，O(n²) 双写）：
    // 追加 → 单次排序 → 逐条 addRoute 匹配记录 → "/" 末尾重注册一次。
    // 排序在同步循环内完成、中间态无观察者，options.routes 与 matcher 的最终状态等价
    rootChildren.splice(rootChildren.length, 0, ...fresh);
    ascending(rootChildren);
    fresh.forEach((v: RouteRecordRaw) => {
      // 后端目录型路由（含 children、子级为绝对 path）若连同 children 一起注册，
      // 会与拍平后的同级子记录产生同 path 的嵌套/扁平双 matcher，最终命中哪条
      // 取决于注册顺序；目录被命中时其组件无 <router-view>，子路由渲染被整体
      // 遮蔽（页面白屏）。matcher 只注册拍平记录，目录访问由 redirect 兜底；
      // options.routes 中保留完整父子树供面包屑/菜单查找。
      const matcherRecord: RouteRecordRaw =
        (v.children?.length ?? 0) > 0
          ? ({ ...v, children: undefined } as RouteRecordRaw)
          : v;
      if (!matcherRecord.name || !router.hasRoute(matcherRecord.name))
        router.addRoute(matcherRecord);
    });
    const flattenRouters = router.getRoutes().find(n => n.path === "/");
    // 保持router.options.routes[0].children与path为"/"的children一致，防止数据不一致导致异常
    if (flattenRouters) {
      flattenRouters.children = rootChildren.map(c =>
        (c.children?.length ?? 0) > 0
          ? ({ ...c, children: undefined } as RouteRecordRaw)
          : c
      );
      router.addRoute(flattenRouters);
    }
    usePermissionStoreHook().handleWholeMenus(routeList);
  }
  if (!useMultiTagsStoreHook().getMultiTagsCache) {
    useMultiTagsStoreHook().handleTags("equal", [
      ...routerArrays,
      ...usePermissionStoreHook().flatteningRoutes.filter(
        v => v?.meta?.fixedTag
      )
    ] as RouteConfigs[]);
  }
  addPathMatch();
}

/**
 * 注册异步路由（站点配置就绪后才执行）。
 *
 * 拉取失败（后端 5xx/网络异常）必须向调用方抛出而非吞掉：否则返回的 Promise
 * 永不 settle，登录按钮永久 loading、刷新后停留在无菜单的兜底路由。兜底在调用方：
 * 登录/注册态跳 /error/500（静态路由，返回按钮重新触发 initRouter 即重试）。
 */
function resolveRoutes(): Promise<Router> {
  const fetchRoutes = () =>
    getAsyncRoutes()
      .then(({ data, auths, version }) => {
        handleAsyncRoutes(cloneDeep(data), auths);
        return { data, auths, version };
      })
      .catch(error => {
        console.error("get async routes failed", error);
        throw error;
      });

  if (getConfig()?.CachingAsyncRoutes) {
    // 开启动态路由缓存本地localStorage
    const key = "async-routes";
    const authKey = "async-auths";
    const versionKey = "async-routes-version";
    const asyncRouteList = storageLocal().getItem<RouteRecordRaw[]>(key);
    const asyncAuthList = storageLocal().getItem<string[]>(authKey);
    const cachedVersion = storageLocal().getItem<string>(versionKey);
    if (asyncRouteList && asyncRouteList?.length > 0 && cachedVersion) {
      // 快照即时渲染（保持零等待体验）；版本号后台比对自愈：收权/菜单变更后旧快照
      // 若继续沿用，已收权限会一直可用到登出——靠响应内容指纹（/api/system/routes 的
      // version）校验并整页刷新；缺少版本号的旧快照直接丢弃重拉。
      reconcileRoutesVersion(cachedVersion);
      return new Promise(resolve => {
        handleAsyncRoutes(asyncRouteList, asyncAuthList ?? []);
        resolve(router);
      });
    }
    if (asyncRouteList && asyncRouteList?.length > 0) {
      clearRouteSnapshot();
    }
    return fetchRoutes().then(({ data, auths, version }) => {
      handleAsyncRoutes(cloneDeep(data), auths);
      storageLocal().setItem(key, data);
      storageLocal().setItem(authKey, auths);
      storageLocal().setItem(versionKey, version);
      return router;
    });
  }
  return fetchRoutes().then(() => router);
}

/** 初始化路由（`new Promise` 写法防止在异步请求中造成无限循环）*/
function initRouter(loadConfig: boolean = false): Promise<Router> {
  // 站点配置严格先于路由注册：fire-and-forget 的整包 GET 会晚于用户登录后的偏好
  // 改动落盘，路由先渲染也会让设置面板短暂显示服务端旧值。此处串行等待
  // （失败仅告警，不阻断路由），并在 store 侧保留「在途改动不被回写」的保护。
  const siteConfigReady = loadConfig
    ? useSiteConfigStoreHook()
        .getSiteConfig()
        .catch(error => console.warn("Failed to refresh site config:", error))
    : Promise.resolve();
  return siteConfigReady.then(() => {
    void useUserStoreHook()
      .getUserInfo()
      .then(() => {
        useUserStoreHook().messageHandler();
      })
      .catch(error => {
        // 用户信息拉取失败（凭证失效/网络异常）：不建立 WS，避免半登录态下无谓的重连风暴
        console.error("get user info failed", error);
      });
    return resolveRoutes();
  });
}

/** 每次页面会话仅做一次快照版本校验（失败按退避重试覆盖） */
let routesVersionChecked = false;

/**
 * 后台比对快照版本：不一致（菜单/授权已变更）、或校验请求重试耗尽，都丢弃
 * 快照并整页刷新重走全量拉取注册链路——收权不再被旧快照遮蔽到下次刷新。
 *
 * 调度与 fail-closed 语义见 `routeSnapshotReconcile`（重试耗尽同样丢弃快照，
 * 而非沿用旧快照等到下次启动）；刷新后拉取失败的兜底在调用方（/error/500 可重试）。
 */
function reconcileRoutesVersion(cachedVersion: string) {
  if (routesVersionChecked) return;
  routesVersionChecked = true;
  reconcileRoutesVersionOnce(cachedVersion, {
    fetchVersion: () => getAsyncRoutes().then(({ version }) => version),
    clearSnapshot: clearRouteSnapshot,
    reload: () => window.location.reload()
  });
}

/** 解包异步 loader 结果：兼容组件对象、函数组件与 `{ default: 组件 }` 模块 */
function unwrapLoadedPage(loaded: unknown): Component | undefined {
  if (
    loaded === undefined ||
    loaded === null ||
    (typeof loaded !== "object" && typeof loaded !== "function")
  ) {
    return undefined;
  }
  if (
    typeof loaded === "object" &&
    "default" in loaded &&
    !("render" in loaded) &&
    !("setup" in loaded) &&
    !("template" in loaded)
  ) {
    return (loaded as { default: Component }).default;
  }
  return loaded as Component;
}

/** 动态宿主组件缓存：同一 component 片段复用同一组件类型，路由重建不换壳 */
const runtimePageHosts = new Map<string, Component>();

/**
 * runtime 扩展页面动态宿主：响应式读取注册表，命中同步组件直接渲染，
 * 命中加载器则异步解析（代次守卫防止旧 loader 迟到覆盖新页面）；
 * 未注册 / 已卸载 / 加载失败时回退到 MissingRoutePage 同款提示。
 */
function createRuntimePageHost(target: string): Component {
  const cached = runtimePageHosts.get(target);
  if (cached) return cached;
  const host = defineComponent({
    name: "RuntimePageHost",
    inheritAttrs: false,
    setup(_, { attrs }) {
      const page = computed(() => getRegisteredPage(target));
      const resolved = shallowRef<Component | null>(null);
      const loading = shallowRef(false);
      let generation = 0;

      const applyPage = (next: ExtensionPageComponent | undefined) => {
        const token = ++generation;
        loading.value = false;
        resolved.value = null;
        if (!next) return;
        if (typeof next !== "function") {
          resolved.value = next as Component;
          return;
        }
        const loader = next as () => Promise<
          Component | { default: Component }
        >;
        loading.value = true;
        Promise.resolve()
          .then(() => loader())
          .then(loaded => {
            if (token !== generation) return;
            loading.value = false;
            resolved.value = unwrapLoadedPage(loaded) ?? null;
          })
          .catch(error => {
            if (token !== generation) return;
            loading.value = false;
            resolved.value = null;
            console.warn(`[xadmin] runtime 扩展页面加载失败：${target}`, error);
          });
      };

      watch(page, next => applyPage(next), { immediate: true });
      onBeforeUnmount(() => {
        generation += 1;
      });

      return () => {
        if (resolved.value) return h(resolved.value, attrs);
        if (loading.value) return h("div", { class: "p-6" });
        return h(MissingRoutePage);
      };
    }
  });
  runtimePageHosts.set(target, host);
  return host;
}

/** 一轮初始化窗口内已排队等待判定的路由片段（同一片段只排队一次） */
const pendingMissingRouteReports = new Set<string>();

/**
 * 「组件未匹配」的判定推迟到 runtime 扩展初始化结束之后。
 *
 * 运行时扩展页面在路由构建时尚未加载（初始化在 `app.mount()` 之后），此时未命中不是
 * 「缺页面文件」；立即报错会让每个运行时扩展页在整页加载时都留下一条必现的误报，
 * 排查「后端装了、前端没进索引」时被带偏。初始化结束后仍未命中才报错，
 * 保留真正缺页面文件时的诊断线索；等待过程本身失败也同样报错，不吞掉提示。
 */
function reportUnmatchedRouteLater(
  target: string,
  rawComponent: unknown,
  routePath: unknown
): void {
  if (pendingMissingRouteReports.has(target)) return;
  pendingMissingRouteReports.add(target);
  import("@/plugins/runtimeExtensions")
    .then(module => module.whenRuntimeExtensionsSettled())
    .catch(() => undefined)
    .then(() => {
      pendingMissingRouteReports.delete(target);
      if (getRegisteredPage(target)) return;
      console.error(
        `[xadmin] 动态路由组件未匹配：component=${String(rawComponent ?? "")} path=${String(routePath ?? "")}——` +
          "请确认 src/views 或 src/extensions 下存在对应页面文件（后端下发的 component 需为文件路径片段）。"
      );
    });
}

/** 过滤后端传来的动态路由 重新生成规范路由 */
function addAsyncRoutes(
  arrRoutes: Array<RouteRecordRaw>
): Array<RouteRecordRaw> | undefined {
  if (!arrRoutes || !arrRoutes.length) return;
  const modulesRoutesKeys = Object.keys(modulesRoutes);
  arrRoutes.forEach((v: RouteRecordRaw) => {
    // 将backstage属性加入meta，标识此路由为后端返回路由（后端返回记录的 meta 由接口保证存在）
    (v.meta as RouteMeta).backstage = true;
    // 父级的redirect属性取值：如果子级存在且父级的redirect属性不存在，默认取第一个子级的path；如果子级存在且父级的redirect属性存在，取存在的redirect属性，会覆盖默认值
    if (v?.children && v.children.length && !v.redirect)
      v.redirect = v.children[0].path;
    // 父级的name属性取值：如果子级存在且父级的name属性不存在，默认取第一个子级的name；如果子级存在且父级的name属性存在，取存在的name属性，会覆盖默认值（注意：测试中发现父级的name不能和子级name重复，如果重复会造成重定向无效（跳转404），所以这里给父级的name起名的时候后面会自动加上`Parent`，避免重复）
    if (v?.children && v.children.length && !v.name) {
      if (isExternalRoute(v.children[0].name as string)) {
        v.name = v.children[0].name as string;
        v.children[0].name = v.name + "Child";
      } else {
        v.name = (v.children[0].name as string) + "Parent";
      }
    }
    if (v.meta?.frameSrc) {
      v.component = IFrame;
    } else {
      // 对后端传component组件路径和不传做兼容（如果后端传component组件路径，那么path可以随便写，如果不传，组件路径会跟path保持一致）
      // 后端下发的 `component` 实际是组件路径字符串，先退化为 `unknown` 再按类型收窄
      const rawComponent = v.component as unknown;
      const target =
        typeof rawComponent === "string" && rawComponent
          ? rawComponent
          : String(v.path ?? "");
      // 目录/分组节点（有子菜单）自身不带页面，页面完全由子路由渲染：
      // 后端对这类节点可能不下发 component，也可能残留历史脏值（如 /system/notice/ 上
      // 挂着 system/notify/index），两种情况都不是「组件漏配」，且不应参与路径解析
      // （空 component 会退化为 path，被包含匹配误绑到目录内第一个文件）
      const hasChildren = Boolean(v.children?.length);
      // 无子页面且无 component：角色只被授予了空目录（没有任何可访问子页面），
      // 不是页面。绝不能按 path 猜组件（会渲染成同名前缀的任意页面：演示角色的
      // 「通知公告」曾因此变成 Markdown 编辑器）；隐藏入口，直达地址走安全兜底页。
      const emptyDirectory = isEmptyDirectory(rawComponent, hasChildren);
      const index = emptyDirectory
        ? -1
        : resolveComponentKey(target, modulesRoutesKeys, hasChildren);
      let runtimeTarget: string | undefined;
      if (emptyDirectory) {
        (v.meta as RouteMeta).showLink = false;
      } else if (index === -1 && !hasChildren) {
        // 静态 src/views 与 src/extensions 均未命中时，挂动态宿主组件：
        // 路由构建后再注册 / 重载 / 卸载 runtime 扩展页面也能自动切换与回退
        runtimeTarget = target;
        if (!getRegisteredPage(target)) {
          // 叶子菜单组件未匹配：等 runtime 扩展初始化结束后仍未命中才留痕
          // （生产态同样要留痕，否则用户只看到空白页，无任何诊断线索）
          reportUnmatchedRouteLater(target, rawComponent, v.path);
        }
      }
      v.component =
        index !== -1
          ? modulesRoutes[modulesRoutesKeys[index]]
          : hasChildren
            ? undefined
            : runtimeTarget !== undefined
              ? createRuntimePageHost(runtimeTarget)
              : MissingRoutePage;
    }
    if (v?.children && v.children.length) {
      addAsyncRoutes(v.children);
    }
  });
  return arrRoutes;
}

export { addPathMatch, addAsyncRoutes, initRouter };
