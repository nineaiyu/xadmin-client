# src/extensions/ —— 二开页面扩展区

> 插件页面优先从 `@/sdk/plugin` 导入稳定面（`RePlusPage` / `DataTable` /
> `ReStateContainer` / `addDialog` / `addDrawer` / `BaseApi` / `usePageAuth` /
> `useDict` 等字典读取 / 契约类型），不要直接依赖组件与接口层的内部实现路径。
>
> 二开（含插件）的前端页面放这里，不污染 `src/views/`。
> 路由是**菜单驱动**的：本目录已被动态路由 glob 覆盖
> （`src/router/utils/async-routes.ts` 的 `import.meta.glob` 同时扫
> `/src/views/**` 与 `/src/extensions/**`），**新增页面不需要改任何前端路由文件**。

## 接线三步（以 demo-plugin 为例）

活示例：`src/extensions/demo-plugin/`（配套后端插件
`xadmin-server/examples/plugins/xadmin-demo-plugin`）。

1. **写页面组件**：`extensions/<module>/index.vue`。
   `defineOptions({ name })` 是路由匹配键，**必须定义且与后端菜单种子的
   `name` 一致**（也是权限点 `<动作>:<组件名>` 的后缀）——改名即断路由，
   且无编译期报错（守护门禁：`pnpm check:menu-components`）。
2. **登记菜单种子（后端）**：在所属应用 / 插件包的 `seeds/menu.json` 写
   页面菜单（`menu_type=1`、`component="extensions/<module>/index"`）与
   权限点（`menu_type=2`、`name="<动作>:<组件名>"`）。`component` 片段以
   `extensions/` 开头时由 `resolve-component.ts` 定位到本目录（见其候选链）。
3. **灌种子**：宿主侧 `python manage.py load_init_json`（应用需在
   `XADMIN_APPS` 中，插件同理——装了才收集，未装不残留菜单）。

## 扩展骨架生成

扩展页面与扩展词条可用脚手架生成（不写 `src/views/` 与 `src/api/`）：

```bash
pnpm gen:module <module> [page] --extension [--force]
```

- `page` 省略时与 `module` 同名；命名规则与普通 `gen:module` 一致（组件名即菜单 `name` 与权限点后缀）。
- 产物：
  - `src/extensions/<module>/<page>/index.vue`：仅从 `@/sdk/plugin` 导入
    `BaseApi` / `RePlusPage` / `defineListPage` 的最小元数据列表页；
  - `src/extensions/<module>/locales/{zh-CN,en}.yaml`：顶层键为扩展词条命名空间，zh/en 对称的最小词条；
  - `scaffold/<module>/menu.json`：待合入后端种子的菜单与权限点片段
    （`component="extensions/<module>/<page>/index"`、`path="/<module>/<page>/index"`）。
- 生成后按提示把 `menu.json` 合入所属应用 / 插件包的 `seeds/menu.json` 与 `seeds/menumeta.json` 并做权限点对账；
  `pnpm check:extension-boundary` 校验导入边界，`pnpm check:i18n` 校验扩展词条对称，
  `pnpm check:menu-components` 校验菜单组件片段可解析。

## 扩展贡献运行时（SDK）

`@/sdk/plugin` 导出 `defineExtension` / `registerExtension` 等扩展贡献 API，
可声明元数据 `inputType` 渲染器贡献（`inputRenderers`，注册时写入 RePlusPage
既有 search / form / detail 渲染器表）与宿主壳层插槽贡献（`shellSlots`，排序
按 `order` 升序、缺省 0）。最小用法：

```ts
import { defineExtension, registerExtension } from "@/sdk/plugin";

const ext = defineExtension({
  id: "my-plugin",
  contributions: {
    shellSlots: [{ slot: "navbar-actions", component: MyButton, order: 10 }]
  }
});
registerExtension(ext);
```

`defineExtension` 只校验并返回冻结副本；`registerExtension` 先做完整校验
（含 id 重复），失败不留下半注册状态。

## Shell 槽位

宿主壳层通过 `ExtensionSlot`（`@/sdk/plugin` 同名导出，与
`@/components/ExtensionSlot` 同一引用）预留扩展注入点：

```vue
<template>
  <ExtensionSlot name="navbar-actions" />
</template>

<script setup lang="ts">
import { ExtensionSlot } from "@/sdk/plugin";
</script>
```

- **宿主槽位名**：`navbar-actions`，挂载在顶栏右侧动作区（纵向 / 混合 / 横向布局共用，
  `NavbarActions` 内）；扩展用 `shellSlots: [{ slot: "navbar-actions", component, order? }]`
  贡献组件，按 `order` 升序（缺省 0，同 order 保持注册顺序）渲染，每个贡献平铺直出、无额外包裹。
- **无贡献零 DOM**：槽位没有任何贡献时不渲染元素 / 文本 / 注释占位，默认顶栏视觉与布局零变化。
- **响应式**：已挂载的 `ExtensionSlot` 会随 `registerExtension` / `resetExtensions` 自动更新，
  不要求在页面加载期一次性注册。

## 导入边界

扩展代码只能从三类来源导入，越界会被 `pnpm check:extension-boundary` 拦下：

- 同一扩展根目录内的相对路径（`./` / `../` 不得越出 `src/extensions/<ext>/`）；
- SDK 门面 `@/sdk/plugin`（精确匹配，禁止 `@/components/*`、`@/views/*` 等内部路径）；
- 白名单共享依赖：`vue`、`vue-router`、`pinia`、`element-plus`、`@element-plus/icons-vue`。

本地复跑：`pnpm check:extension-boundary`（加 `--report` 仅报告不失败）。

## 扩展词条（i18n）

- 词条目录：`src/extensions/<ext>/locales/zh-CN.yaml` 与 `en.yaml`（可选；存在时必须成对，兼容 `.yml`）。
- 顶层键即扩展词条命名空间（如 `pluginNote:`），不得与宿主 `locales/*.yaml` 或其它扩展的顶层键重名；
  冲突会在模块初始化与 `pnpm check:i18n` 双侧 fail-fast（报错含冲突键与扩展目录）。
- 运行时由 `src/plugins/i18n.ts` 自动合并：zh-CN 随首屏 eager 合并，en 在 `ensureLocale("en")`
  懒加载时与宿主 en 合并；`RePlusPage` 的 `locale-name="<命名空间>"` 自动翻译对扩展词条同样生效。
- 每个语言内部沿用宿主词条规则（zh/en 键集合与占位符对称、禁止 HTML 标签与裸 `|` / `@`）；
  校验入口：`pnpm check:i18n`。

## 约定与边界

- 页面形态与 `views/` 完全同构：列表页用 `RePlusPage`（列 / 表单 / 按钮可全部
  来自后端元数据，见 demo-plugin 的最小形态），API 走 `BaseApi` 家族。
- 词条照常登记 `locales/{zh-CN,en}.yaml`（zh/en 对称，`pnpm check:i18n` 会拦）。
- 菜单种子引用的每个 `component` 都必须能在本目录或 `views/` 解析到真实文件
  （`pnpm check:menu-components`，与后端 `sync_menu_permissions --dry-run`
  的「缺口 0 条」共同构成断链守护）。
- 插件页面的存活周期跟随插件：插件卸载后请同步移除对应 extensions 页面，
  避免种子已删、页面残留的孤儿组件。
