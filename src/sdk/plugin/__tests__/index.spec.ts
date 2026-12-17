import { describe, expect, expectTypeOf, it } from "vitest";
import * as sdk from "../index";
import * as extension from "../extension";
import * as runtime from "../runtime";
import * as runtimeManifest from "../runtimeManifest";
import * as apiBase from "@/api/base";
import * as apiTypes from "@/api/types";
import * as rePlusPage from "@/components/RePlusPage";
import * as reDialog from "@/components/ReDialog";
import * as reDrawer from "@/components/ReDrawer";
import * as reStateContainer from "@/components/ReStateContainer";
import * as extensionSlot from "@/components/ExtensionSlot";
import * as routerUtils from "@/router/utils";
import * as dictUtils from "@/utils/dict";
import * as i18nModule from "@/plugins/i18n";
import dataTable from "@/components/DataTable";

/**
 * 插件 SDK 稳定面守护（`src/sdk/plugin/index.ts`）。
 *
 * 锁三件事：导出名清单不被悄悄增删、每个运行时导出与源模块**同一引用**
 * （再导出不得复制实现）、契约类型可被插件消费（类型面由 typecheck 覆盖）。
 */
const RUNTIME_EXPORTS = [
  "BaseApi",
  "DataTable",
  "ExtensionSlot",
  "PLUGIN_SDK_VERSION",
  "RePlusPage",
  "ReStateContainer",
  "SUCCESS_CODE",
  "addDialog",
  "addDrawer",
  "clearDictCache",
  "defineExtension",
  "defineExtensionPoint",
  "defineListPage",
  "getDictItem",
  "getDictItems",
  "getExtension",
  "getExtensionPointContributions",
  "getLoadedRuntimeExtension",
  "getShellSlotContributions",
  "invokeExtensionPoint",
  "isRuntimeExtensionLoaded",
  "isSuccess",
  "listExtensions",
  "listLoadedRuntimeExtensions",
  "listRows",
  "listRuntimeExtensions",
  "loadRuntimeExtension",
  "parseRuntimeExtensionManifest",
  "registerExtension",
  "registerExtensionPoint",
  "reloadRuntimeExtension",
  "resetExtensions",
  "resetRuntimeExtensions",
  "transformI18n",
  "unloadRuntimeExtension",
  "unregisterExtension",
  "unregisterExtensionPoint",
  "useDict",
  "usePageAuth"
];

describe("src/sdk/plugin 稳定面", () => {
  it("运行时导出名与稳定面清单一致", () => {
    expect(Object.keys(sdk).sort()).toEqual(RUNTIME_EXPORTS);
  });

  it("组件与源模块是同一引用", () => {
    expect(sdk.RePlusPage).toBe(rePlusPage.RePlusPage);
    expect(sdk.DataTable).toBe(dataTable);
  });

  it("弹层命令式 API 与源模块是同一引用", () => {
    expect(sdk.addDialog).toBe(reDialog.addDialog);
    expect(sdk.addDrawer).toBe(reDrawer.addDrawer);
  });

  it("接口基座与响应工具与源模块是同一引用", () => {
    expect(sdk.BaseApi).toBe(apiBase.BaseApi);
    expect(sdk.listRows).toBe(apiBase.listRows);
    expect(sdk.SUCCESS_CODE).toBe(apiTypes.SUCCESS_CODE);
    expect(sdk.isSuccess).toBe(apiTypes.isSuccess);
  });

  it("页面装配函数与源模块是同一引用", () => {
    expect(sdk.defineListPage).toBe(rePlusPage.defineListPage);
  });

  it("状态容器与源模块是同一引用", () => {
    expect(sdk.ReStateContainer).toBe(reStateContainer.ReStateContainer);
  });

  it("宿主扩展槽位与源模块是同一引用", () => {
    expect(sdk.ExtensionSlot).toBe(extensionSlot.ExtensionSlot);
  });

  it("页面权限位与源模块是同一引用", () => {
    expect(sdk.usePageAuth).toBe(routerUtils.usePageAuth);
  });

  it("国际化翻译能力与宿主源模块是同一引用", () => {
    expect(sdk.transformI18n).toBe(i18nModule.transformI18n);
  });

  it("字典读取能力与源模块是同一引用", () => {
    expect(sdk.useDict).toBe(dictUtils.useDict);
    expect(sdk.getDictItems).toBe(dictUtils.getDictItems);
    expect(sdk.getDictItem).toBe(dictUtils.getDictItem);
    expect(sdk.clearDictCache).toBe(dictUtils.clearDictCache);
  });

  it("扩展贡献运行时与源模块是同一引用", () => {
    expect(sdk.PLUGIN_SDK_VERSION).toBe("1");
    expect(sdk.PLUGIN_SDK_VERSION).toBe(extension.PLUGIN_SDK_VERSION);
    expect(sdk.defineExtension).toBe(extension.defineExtension);
    expect(sdk.registerExtension).toBe(extension.registerExtension);
    expect(sdk.getExtension).toBe(extension.getExtension);
    expect(sdk.listExtensions).toBe(extension.listExtensions);
    expect(sdk.getShellSlotContributions).toBe(
      extension.getShellSlotContributions
    );
    expect(sdk.resetExtensions).toBe(extension.resetExtensions);
    expect(sdk.unregisterExtension).toBe(extension.unregisterExtension);
  });

  it("runtime 扩展加载器与源模块是同一引用", () => {
    expect(sdk.parseRuntimeExtensionManifest).toBe(
      runtimeManifest.parseRuntimeExtensionManifest
    );
    expect(sdk.parseRuntimeExtensionManifest).toBe(
      runtime.parseRuntimeExtensionManifest
    );
    expect(sdk.loadRuntimeExtension).toBe(runtime.loadRuntimeExtension);
    expect(sdk.unloadRuntimeExtension).toBe(runtime.unloadRuntimeExtension);
    expect(sdk.listRuntimeExtensions).toBe(runtime.listRuntimeExtensions);
    expect(sdk.reloadRuntimeExtension).toBe(runtime.reloadRuntimeExtension);
    expect(sdk.resetRuntimeExtensions).toBe(runtime.resetRuntimeExtensions);
    expect(sdk.getLoadedRuntimeExtension).toBe(
      runtime.getLoadedRuntimeExtension
    );
    expect(sdk.listLoadedRuntimeExtensions).toBe(
      runtime.listLoadedRuntimeExtensions
    );
    expect(sdk.isRuntimeExtensionLoaded).toBe(runtime.isRuntimeExtensionLoaded);
  });

  it("动态扩展点 API 与源模块是同一引用", () => {
    expect(sdk.defineExtensionPoint).toBe(extension.defineExtensionPoint);
    expect(sdk.registerExtensionPoint).toBe(extension.registerExtensionPoint);
    expect(sdk.unregisterExtensionPoint).toBe(
      extension.unregisterExtensionPoint
    );
    expect(sdk.getExtensionPointContributions).toBe(
      extension.getExtensionPointContributions
    );
    expect(sdk.invokeExtensionPoint).toBe(extension.invokeExtensionPoint);
  });

  it("契约类型可被插件页面直接消费（与源模块结构一致）", () => {
    expectTypeOf<sdk.ListResult>().toMatchTypeOf<apiTypes.ListResult>();
    expectTypeOf<sdk.DetailResult>().toMatchTypeOf<apiTypes.DetailResult>();
    expectTypeOf<sdk.BaseResult>().toMatchTypeOf<apiTypes.BaseResult>();
    expectTypeOf<sdk.Envelope>().toMatchTypeOf<apiTypes.Envelope>();
    expectTypeOf<sdk.SearchColumnsResult>().toMatchTypeOf<apiTypes.SearchColumnsResult>();
    expectTypeOf<sdk.SearchFieldsResult>().toMatchTypeOf<apiTypes.SearchFieldsResult>();
    expectTypeOf<sdk.SearchColumnsItem>().toMatchTypeOf<apiTypes.SearchColumnsItem>();
    expectTypeOf<sdk.SearchFieldsItem>().toMatchTypeOf<apiTypes.SearchFieldsItem>();
    expectTypeOf<sdk.DefineListPageOptions<sdk.BaseApi>>().not.toBeAny();
    expectTypeOf<sdk.PageColumn>().toMatchTypeOf<rePlusPage.PageColumn>();
    expectTypeOf<sdk.DialogOptions>().toMatchTypeOf<reDialog.DialogOptions>();
    expectTypeOf<sdk.DrawerOptions>().toMatchTypeOf<reDrawer.DrawerOptions>();
    expectTypeOf<sdk.Auths>().toMatchTypeOf<routerUtils.Auths>();
    expectTypeOf<sdk.Auths>().not.toBeAny();
    expectTypeOf<sdk.DictItem>().toMatchTypeOf<dictUtils.DictItem>();
    expectTypeOf<sdk.DictItem>().not.toBeAny();
    expectTypeOf<sdk.DictTypeItem>().toMatchTypeOf<dictUtils.DictTypeItem>();
    expectTypeOf<sdk.DictTypeItem>().not.toBeAny();
  });

  it("扩展贡献类型可被插件页面直接消费（与源模块结构一致）", () => {
    expectTypeOf<sdk.InputRendererContribution>().toMatchTypeOf<extension.InputRendererContribution>();
    expectTypeOf<sdk.InputRendererContribution>().not.toBeAny();
    expectTypeOf<sdk.ShellSlotContribution>().toMatchTypeOf<extension.ShellSlotContribution>();
    expectTypeOf<sdk.ShellSlotContribution>().not.toBeAny();
    expectTypeOf<sdk.ExtensionContributions>().toMatchTypeOf<extension.ExtensionContributions>();
    expectTypeOf<sdk.ExtensionContributions>().not.toBeAny();
    expectTypeOf<sdk.ExtensionPageComponent>().toMatchTypeOf<extension.ExtensionPageComponent>();
    expectTypeOf<sdk.ExtensionPageComponent>().not.toBeAny();
    expectTypeOf<sdk.ExtensionPages>().toMatchTypeOf<extension.ExtensionPages>();
    expectTypeOf<sdk.ExtensionPages>().not.toBeAny();
    expectTypeOf<sdk.ExtensionDefinition>().toMatchTypeOf<extension.ExtensionDefinition>();
    expectTypeOf<sdk.ExtensionDefinition>().not.toBeAny();
  });

  it("runtime 扩展类型可被插件页面直接消费（与源模块结构一致）", () => {
    expectTypeOf<sdk.RuntimeExtensionManifest>().toMatchTypeOf<runtimeManifest.RuntimeExtensionManifest>();
    expectTypeOf<sdk.RuntimeExtensionManifest>().not.toBeAny();
    expectTypeOf<sdk.RuntimeExtensionLoadOptions>().toMatchTypeOf<runtimeManifest.RuntimeExtensionLoadOptions>();
    expectTypeOf<sdk.RuntimeExtensionLoadResult>().toMatchTypeOf<runtimeManifest.RuntimeExtensionLoadResult>();
    expectTypeOf<sdk.LoadedRuntimeExtension>().toMatchTypeOf<runtimeManifest.LoadedRuntimeExtension>();
    expectTypeOf<sdk.LoadedRuntimeExtension>().not.toBeAny();
    expectTypeOf<sdk.RuntimeExtensionReloadOptions>().toMatchTypeOf<runtime.RuntimeExtensionReloadOptions>();
    expectTypeOf<sdk.RuntimeExtensionReloadOptions>().not.toBeAny();
  });

  it("动态扩展点类型可被插件页面直接消费（与源模块结构一致）", () => {
    expectTypeOf<sdk.ExtensionPointContribution>().toMatchTypeOf<extension.ExtensionPointContribution>();
    expectTypeOf<sdk.ExtensionPointContribution>().not.toBeAny();
    expectTypeOf<sdk.ResolvedExtensionPointContribution>().toMatchTypeOf<extension.ResolvedExtensionPointContribution>();
    expectTypeOf<sdk.ExtensionPointDefinition>().toMatchTypeOf<extension.ExtensionPointDefinition>();
    expectTypeOf<sdk.ExtensionPointDefinition>().not.toBeAny();
    expectTypeOf<sdk.ExtensionPointHandler>().toMatchTypeOf<extension.ExtensionPointHandler>();
    expectTypeOf<sdk.ExtensionPointAdapter>().toMatchTypeOf<extension.ExtensionPointAdapter>();
    expectTypeOf<sdk.ExtensionPointInvokeResult>().toMatchTypeOf<extension.ExtensionPointInvokeResult>();
    expectTypeOf<sdk.ExtensionPointInvokeError>().toMatchTypeOf<extension.ExtensionPointInvokeError>();
  });
});
