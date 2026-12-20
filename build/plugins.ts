import vue from "@vitejs/plugin-vue";
import svgLoader from "vite-svg-loader";
import Icons from "unplugin-icons/vite";
import type { Plugin, PluginOption } from "vite";
import { parse as parseYaml } from "yaml";
import { viteBuildInfo } from "./info.ts";
import vueJsx from "@vitejs/plugin-vue-jsx";
import tailwindcss from "@tailwindcss/vite";
import removeNoMatch from "vite-plugin-router-warn";
import { configCompressPlugin } from "./compress.ts";
import { viteCssLayerPlugin } from "./cssLayer.ts";
import { visualizer } from "rollup-plugin-visualizer";
import viteRemove from "unplugin-remove/vite";
import { codeInspectorPlugin } from "code-inspector-plugin";
import { vitePluginFakeServer } from "vite-plugin-fake-server";
import { modulePrunePlugin } from "./modulePrune.ts";
import { runtimeExtensionSharedPlugin } from "./runtimeExtensionShared.ts";

/** YAML 语言包 → 普通 JS 对象（Vite 原生不解析 YAML；语言包由应用自己 createI18n）。 */
const yamlLoader: Plugin = {
  name: "xadmin:yaml-loader",
  transform(code, id) {
    if (!id.endsWith(".yaml") && !id.endsWith(".yml")) return;
    return {
      code: `export default ${JSON.stringify(parseYaml(code))}`,
      map: null
    };
  }
};

export async function getPluginsList(
  VITE_CDN: boolean,
  VITE_COMPRESSION: ViteCompression,
  moduleEnv: Record<string, string | undefined> = process.env
): Promise<PluginOption[]> {
  const lifecycle = process.env.npm_lifecycle_event;
  return [
    // runtime 扩展共享运行时：默认开启，仅 VITE_RUNTIME_EXTENSIONS 显式为 0 / false 时关闭注入与 shim chunk
    runtimeExtensionSharedPlugin(),
    // 构建期模块裁剪：按 VITE_MODULE_PRESET / ENABLE / DISABLE 生成视图与路由声明虚拟模块
    modulePrunePlugin({ env: moduleEnv }),
    yamlLoader,
    // 把 Element Plus 的 CSS 包进 `@layer el`（层顺序见 src/style/tailwind.css 首行），
    // 使 Tailwind 工具类可覆盖其组件样式；自身样式无层，覆写行为不受影响。
    viteCssLayerPlugin({ packageName: "element-plus", layerName: "el" }),
    tailwindcss(),
    vue(),
    // jsx、tsx语法支持
    vueJsx(),
    /**
     * 在页面上按住组合键时，鼠标在页面移动即会在 DOM 上出现遮罩层并显示相关信息，点击一下将自动打开 IDE 并将光标定位到元素对应的代码位置
     * Mac 默认组合键 Option + Shift
     * Windows 默认组合键 Alt + Shift
     * 更多用法看 https://inspector.fe-dev.cn/guide/start.html
     */
    codeInspectorPlugin({
      bundler: "vite",
      hideConsole: true
    }),
    viteBuildInfo(),
    /**
     * 开发环境下移除非必要的vue-router动态路由警告No match found for location with path
     * 非必要具体看 https://github.com/vuejs/router/issues/521 和 https://github.com/vuejs/router/issues/359
     * vite-plugin-router-warn只在开发环境下启用，只处理vue-router文件并且只在服务启动或重启时运行一次，性能消耗可忽略不计
     */
    removeNoMatch(),
    // mock支持：仅剩 version.json 的开发环境兜底（App.vue 的更新检查只在生产运行，
    // 生产由 `generate-version-file` 生成真实 dist/version.json，故不打包假服务）
    vitePluginFakeServer({
      logger: false,
      include: "mock",
      infixName: false,
      enableProd: false
    }),
    // svg组件化支持
    svgLoader(),
    // 自动按需加载图标
    Icons({
      compiler: "vue3",
      scale: 1
    }),
    VITE_CDN ? (await import("./cdn.ts")).cdn : null,
    configCompressPlugin(VITE_COMPRESSION),
    // 线上环境删除 console（unplugin-remove 自带 apply:'build'，仅打包时生效；dev 不受影响）。
    // 保留 error：启动链/线上诊断依赖 console.error，全部删除会让故障只剩白屏
    viteRemove({
      external: ["src/assets/iconfont/iconfont.js"],
      consoleType: ["log", "warn", "info", "debug"]
    }),
    // 打包分析
    ...(lifecycle === "report"
      ? [visualizer({ open: true, brotliSize: true, filename: "report.html" })]
      : [])
  ];
}
