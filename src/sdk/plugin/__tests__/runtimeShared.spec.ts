import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as echarts from "echarts";
import * as elementPlusIcons from "@element-plus/icons-vue";
import * as elementPlus from "element-plus";
import * as pinia from "pinia";
import * as vue from "vue";
import * as vueRouter from "vue-router";
import * as sdk from "../index";
import {
  RUNTIME_SHARED_DEV_DIR,
  RUNTIME_SHARED_MODULES,
  RUNTIME_SHARED_RUNTIME_DIR,
  RUNTIME_SHARED_SPECIFIERS,
  buildRuntimeSharedImportMap,
  resolveRuntimeSharedModule,
  runtimeSharedShimUrl
} from "../runtimeShared";
import * as echartsShim from "../../runtimeShims/echarts";
import * as elementPlusIconsShim from "../../runtimeShims/element-plus-icons-vue";
import * as elementPlusShim from "../../runtimeShims/element-plus";
import * as piniaShim from "../../runtimeShims/pinia";
import * as sdkShim from "../../runtimeShims/xadmin-sdk";
import * as vueShim from "../../runtimeShims/vue";
import * as vueRouterShim from "../../runtimeShims/vue-router";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../.."
);

/** 每个 shim 对应的宿主源模块（与 RUNTIME_SHARED_MODULES 的 specifier 一一对应） */
const SHIM_SOURCES: Record<string, string> = {
  vue: "vue",
  "vue-router": "vue-router",
  pinia: "pinia",
  "element-plus": "element-plus",
  "@element-plus/icons-vue": "@element-plus/icons-vue",
  echarts: "echarts",
  "@xadmin-io/sdk": "@/sdk/plugin"
};

describe("runtime 扩展共享运行时清单", () => {
  it("支持的裸说明符与安全模型约定一致且冻结", () => {
    expect(RUNTIME_SHARED_SPECIFIERS).toEqual([
      "vue",
      "vue-router",
      "pinia",
      "element-plus",
      "@element-plus/icons-vue",
      "echarts",
      "@xadmin-io/sdk"
    ]);
    expect(Object.isFrozen(RUNTIME_SHARED_MODULES)).toBe(true);
    expect(RUNTIME_SHARED_MODULES.map(item => item.specifier)).toEqual([
      ...RUNTIME_SHARED_SPECIFIERS
    ]);
    for (const item of RUNTIME_SHARED_MODULES) {
      expect(Object.isFrozen(item)).toBe(true);
      expect(path.posix.extname(item.shim)).toBe(".ts");
      expect(path.posix.extname(item.buildFile)).toBe(".js");
    }
    expect(
      new Set(RUNTIME_SHARED_MODULES.map(item => item.buildFile)).size
    ).toBe(RUNTIME_SHARED_MODULES.length);
  });

  it("每个 shim 文件存在且仅做同源再导出（不复制实现）", () => {
    for (const item of RUNTIME_SHARED_MODULES) {
      const shimPath = path.join(
        CLIENT_ROOT,
        RUNTIME_SHARED_DEV_DIR,
        item.shim
      );
      expect(existsSync(shimPath)).toBe(true);
      const source = readFileSync(shimPath, "utf-8");
      const exportLine = `export * from "${SHIM_SOURCES[item.specifier]}";`;
      expect(source).toContain(exportLine);
    }
  });

  it("运行时 shim 与宿主源模块是同一引用（共享实例）", () => {
    expect(vueShim.h).toBe(vue.h);
    expect(vueShim.ref).toBe(vue.ref);
    expect(vueShim.defineComponent).toBe(vue.defineComponent);
    expect(vueRouterShim.createRouter).toBe(vueRouter.createRouter);
    expect(piniaShim.defineStore).toBe(pinia.defineStore);
    expect(piniaShim.createPinia).toBe(pinia.createPinia);
    expect(elementPlusShim.ElButton).toBe(elementPlus.ElButton);
    expect(elementPlusShim.ElInput).toBe(elementPlus.ElInput);
    expect(elementPlusIconsShim.MagicStick).toBe(elementPlusIcons.MagicStick);
    expect(elementPlusIconsShim.Search).toBe(elementPlusIcons.Search);
    expect(echartsShim.init).toBe(echarts.init);
    expect(sdkShim.transformI18n).toBe(sdk.transformI18n);
    expect(sdkShim.defineExtension).toBe(sdk.defineExtension);
    expect(sdkShim.loadRuntimeExtension).toBe(sdk.loadRuntimeExtension);
  });

  it("resolveRuntimeSharedModule 命中白名单，未知说明符返回 undefined", () => {
    expect(resolveRuntimeSharedModule("vue")?.buildFile).toBe("vue.js");
    expect(resolveRuntimeSharedModule("@xadmin-io/sdk")?.shim).toBe(
      "xadmin-sdk.ts"
    );
    expect(resolveRuntimeSharedModule("lodash-es")).toBeUndefined();
    expect(resolveRuntimeSharedModule("vue/dist/vue.esm")).toBeUndefined();
  });

  it("shim URL 按 dev/build 模式与基路径解析，未知说明符抛错", () => {
    expect(runtimeSharedShimUrl("vue", { mode: "dev" })).toBe(
      "/src/sdk/runtimeShims/vue.ts"
    );
    expect(runtimeSharedShimUrl("vue", { mode: "build" })).toBe(
      "/static/runtime/vue.js"
    );
    expect(
      runtimeSharedShimUrl("@xadmin-io/sdk", { mode: "build", base: "/admin" })
    ).toBe("/admin/static/runtime/xadmin-sdk.js");
    expect(
      runtimeSharedShimUrl("element-plus", { mode: "dev", base: "/admin/" })
    ).toBe("/admin/src/sdk/runtimeShims/element-plus.ts");
    expect(runtimeSharedShimUrl("pinia", { mode: "build", base: "./" })).toBe(
      "/static/runtime/pinia.js"
    );
    expect(() =>
      runtimeSharedShimUrl(
        "not-shared" as (typeof RUNTIME_SHARED_SPECIFIERS)[number]
      )
    ).toThrow(/不支持的共享运行时模块/);
  });

  it("buildRuntimeSharedImportMap 覆盖全部共享说明符并保持基路径归一", () => {
    const devMap = buildRuntimeSharedImportMap({ mode: "dev", base: "/" });
    expect(Object.keys(devMap.imports)).toEqual([...RUNTIME_SHARED_SPECIFIERS]);
    expect(devMap.imports.vue).toBe(`/${RUNTIME_SHARED_DEV_DIR}/vue.ts`);
    expect(devMap.imports["@xadmin-io/sdk"]).toBe(
      `/${RUNTIME_SHARED_DEV_DIR}/xadmin-sdk.ts`
    );

    const buildMap = buildRuntimeSharedImportMap({
      mode: "build",
      base: "/admin/"
    });
    expect(buildMap.imports).toEqual({
      vue: "/admin/static/runtime/vue.js",
      "vue-router": "/admin/static/runtime/vue-router.js",
      pinia: "/admin/static/runtime/pinia.js",
      "element-plus": "/admin/static/runtime/element-plus.js",
      "@element-plus/icons-vue":
        "/admin/static/runtime/element-plus-icons-vue.js",
      echarts: "/admin/static/runtime/echarts.js",
      "@xadmin-io/sdk": "/admin/static/runtime/xadmin-sdk.js"
    });
    expect(RUNTIME_SHARED_RUNTIME_DIR).toBe("static/runtime");
  });
});
