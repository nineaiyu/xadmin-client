import { afterEach, describe, expect, it } from "vitest";
import { nextTick, toRaw } from "vue";
import { ExportImportFormatOptions } from "../../utils/constants";
import {
  createImportApi,
  flushPromises,
  headersResponse,
  mountImportData,
  resetImportDataEnv,
  TEMPLATE_LIST_AUTH,
  unmountImportData,
  uploadFile
} from "./importDataHarness";
import { importDataEnv } from "./importDataMocks";
import { FORM_INSTANCE } from "./importDataStubs";

afterEach(() => {
  unmountImportData();
  resetImportDataEnv();
});

type FormState = Record<string, unknown> & {
  action: string;
  type: string;
  ignore_error: boolean;
  mapping: Record<string, string>;
  upload: unknown[];
};

describe("ImportData 表单态与外壳", () => {
  it("未传 formInline 时的缺省表单态", async () => {
    const dialog = await mountImportData({ api: null });
    expect(dialog.state()).toEqual({
      type: "xlsx",
      action: "create",
      ignore_error: false,
      mode: "import",
      async: false,
      upload: [],
      mapping: {},
      template_id: "",
      ignore_unknown: true,
      api: { exportData: undefined }
    });
  });

  it("传入 formInline 时沿用该对象本身，不补默认值（缺 action 即按非「创建」语义走）", async () => {
    const api = createImportApi();
    // 经 props 原样传入（不走夹具与真实初值的合并）
    const inline = { api, action: "update" };
    const dialog = await mountImportData({
      api: null,
      props: { formInline: inline }
    });

    expect(toRaw(dialog.state())).toBe(inline);
    expect(dialog.field("tips").text()).toContain("下载更新模板");
  });

  it("PlusForm 接线：无页脚、栅格与标签口径；三个字段插槽；getRef 返回表单实例", async () => {
    const dialog = await mountImportData();
    const form = dialog.form();

    expect(form.props("hasFooter")).toBe(false);
    expect(form.props("rowProps")).toEqual({ gutter: 24 });
    expect(form.props("labelPosition")).toBe("left");
    expect(form.props("labelWidth")).toBe("100px");
    expect(dialog.stub("plus-form").classes()).toContain("m-5");
    expect(dialog.stub("plus-form").attributes("data-fields")).toBe(
      "tips|upload|mapping"
    );
    expect(dialog.wrapper.vm.$.exposed.getRef()).toBe(FORM_INSTANCE);
  });

  it("表单列定义：八个字段的标签、控件类型与选项", async () => {
    const dialog = await mountImportData();
    const columns = dialog.form().props("columns") as Array<
      Record<string, unknown>
    >;
    const byProp = (prop: string) =>
      columns.find(column => column.prop === prop);

    expect(columns.map(column => column.prop)).toEqual([
      "type",
      "action",
      "mode",
      "async",
      "ignore_error",
      "tips",
      "upload",
      "mapping"
    ]);
    expect(byProp("type")).toMatchObject({
      label: "文件类型",
      valueType: "radio",
      options: ExportImportFormatOptions
    });
    expect(byProp("action")).toMatchObject({
      label: "导入",
      valueType: "radio",
      options: [
        { label: "创建", value: "create" },
        { label: "更新", value: "update" }
      ]
    });
    expect(byProp("mode")).toMatchObject({
      label: "执行方式",
      valueType: "radio",
      options: [
        { label: "导入", value: "import" },
        { label: "仅校验", value: "validate" }
      ]
    });
    expect(byProp("async")).toMatchObject({
      label: "异步导入",
      valueType: "switch",
      tooltip:
        "数据量大时开启：提交后台任务，进度与错误报告在「下载中心 - 导入记录」查看",
      fieldProps: { activeValue: true, inactiveValue: false }
    });
    expect(byProp("ignore_error")).toMatchObject({
      label: "忽略错误",
      renderField: "boolean-segmented-renderer",
      tooltip: "异步导入无需此选项：失败行逐行隔离并生成错误报告"
    });
    expect(byProp("tips")).toEqual({ prop: "tips", hasLabel: false });
    expect(byProp("upload")).toMatchObject({
      label: "上传",
      formItemProps: {
        rules: [{ required: true, message: "文件不能为空" }]
      }
    });
    expect(byProp("mapping")).toMatchObject({
      label: "列映射",
      hasLabel: false
    });
  });

  it("formProps / columns 两个 prop 目前未接线：表单口径与列定义固定", async () => {
    const dialog = await mountImportData({
      props: {
        formProps: { labelWidth: "80px" },
        columns: [{ prop: "only", label: "唯一字段" }]
      }
    });
    // 仅文案断言：列定义的 prop 顺序与内容见上一用例
    expect(dialog.form().props("labelWidth")).toBe("100px");
    expect(dialog.form().props("columns")).toHaveLength(8);
  });
});

describe("ImportData 下载模板", () => {
  it("提示随导入方式变化；点击下载按当前表单态调用 exportData", async () => {
    const api = createImportApi();
    const dialog = await mountImportData({ api });
    const link = () => dialog.field("tips").find("a.el-link");

    expect(dialog.field("tips").text()).toContain("下载创建模板");
    expect(link().text()).toBe("下载模板");
    await link().trigger("click");
    expect(api.exportData).toHaveBeenCalledWith({
      type: "xlsx",
      template: "import",
      action: "create",
      ignore_error: false
    });

    const state = dialog.state() as FormState;
    state.action = "update";
    state.type = "csv";
    state.ignore_error = true;
    await nextTick();
    expect(dialog.field("tips").text()).toContain("下载更新模板");
    await link().trigger("click");
    expect(api.exportData).toHaveBeenLastCalledWith({
      type: "csv",
      template: "update",
      action: "update",
      ignore_error: true
    });
  });

  it("页面 api 未提供 exportData 时点击下载不报错", async () => {
    const dialog = await mountImportData({ api: {} });
    await dialog.field("tips").find("a.el-link").trigger("click");
    expect(importDataEnv().message).not.toHaveBeenCalled();
  });
});

describe("ImportData 上传区", () => {
  it("上传组件：手动上传、限定表格文件、拖拽区、提示文案与图标", async () => {
    const dialog = await mountImportData();
    const upload = dialog.stub("upload");

    expect(upload.attributes("data-accept")).toBe(".xls,.xlsx,.csv");
    expect(upload.attributes("data-auto-upload")).toBe("false");
    expect(upload.attributes("data-action")).toBe("#");
    expect(upload.attributes("data-drag")).toBe("true");
    expect(upload.classes()).toContain("w-75!");
    expect(upload.text()).toContain("可点击或拖拽上传");
    expect(upload.find("[data-stub='iconify']").exists()).toBe(true);
  });
});

describe("ImportData 表头解析", () => {
  it("选中文件后解析表头：映射面板出现，默认映射取等名候选", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(
      headersResponse(["姓名", "手机号", "备注"], ["username", "", "nickname"])
    );
    const dialog = await mountImportData({ api });
    const file = uploadFile();
    expect(dialog.stub("table").exists()).toBe(false);

    await dialog.setFiles([file]);

    expect(api.importHeaders).toHaveBeenCalledTimes(1);
    expect(api.importHeaders.mock.calls[0][0]).toEqual({});
    expect(api.importHeaders.mock.calls[0][1]).toBe(file.raw);
    expect(dialog.stub("table").exists()).toBe(true);
    expect((dialog.state() as FormState).mapping).toEqual({
      姓名: "username",
      手机号: "",
      备注: "nickname"
    });
  });

  it("同时选中多个文件时只保留最后一个，且只解析它一次", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    const dialog = await mountImportData({ api });
    const first = uploadFile("a.xlsx");
    const last = uploadFile("b.xlsx");

    await dialog.setFiles([first, last]);

    // 裁掉多余文件发生在 watcher 回调内，首项 uid 随之变化会再触发一次回调：
    // 去重标记必须记「实际解析的那个文件」，不能记回调入参（被裁掉那个文件的 uid）
    expect(api.importHeaders).toHaveBeenCalledTimes(1);
    expect(api.importHeaders.mock.calls[0][1]).toBe(last.raw);
    expect(dialog.state().upload).toEqual([last]);
  });

  it("多选后模板列表也只拉取一次（随表头解析各一次，不重复请求）", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    const dialog = await mountImportData({
      api,
      auth: [TEMPLATE_LIST_AUTH]
    });

    await dialog.setFiles([uploadFile("a.xlsx"), uploadFile("b.xlsx")]);

    expect(api.importHeaders).toHaveBeenCalledTimes(1);
    expect(api.importTemplates).toHaveBeenCalledTimes(1);
  });

  it("移除文件：映射面板收起；再次选中同一文件会重新解析", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    const dialog = await mountImportData({ api });
    const file = uploadFile();

    await dialog.setFiles([file]);
    expect(dialog.stub("table").exists()).toBe(true);

    await dialog.setFiles([]);
    expect(dialog.stub("table").exists()).toBe(false);

    await dialog.setFiles([file]);
    expect(api.importHeaders).toHaveBeenCalledTimes(2);
  });

  it("文件列表变化但仍是同一文件（uid 不变）时不重复解析", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    const dialog = await mountImportData({ api });
    const file = uploadFile("a.xlsx");

    await dialog.setFiles([file]);
    await dialog.setFiles([{ ...file, name: "renamed.xlsx" }]);

    expect(api.importHeaders).toHaveBeenCalledTimes(1);
  });

  it("解析进行中面板带 loading，结束后撤掉", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    const dialog = await mountImportData({ api });
    await dialog.setFiles([uploadFile("a.xlsx")]);

    let finish: (value: unknown) => void = () => undefined;
    api.importHeaders.mockImplementation(
      () => new Promise(resolve => (finish = resolve))
    );
    await dialog.setFiles([uploadFile("b.xlsx")]);
    const panel = () => dialog.field("mapping").find(".el-col");
    expect(panel().attributes("data-loading")).toBe("true");

    finish(headersResponse(["年龄"], [""]));
    await flushPromises();
    expect(panel().attributes("data-loading")).toBe("false");
  });

  it("业务码失败：以 detail 提示，缺省回落通用文案；面板不出现", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue({ code: 1001, detail: "表头为空" });
    const dialog = await mountImportData({ api });

    await dialog.setFiles([uploadFile()]);
    expect(importDataEnv().message).toHaveBeenLastCalledWith("表头为空", {
      type: "warning"
    });

    api.importHeaders.mockResolvedValue({ code: 1001, detail: "" });
    await dialog.setFiles([uploadFile("b.xlsx")]);
    expect(importDataEnv().message).toHaveBeenLastCalledWith(
      "表头解析失败，请检查文件格式",
      { type: "warning" }
    );
    expect(dialog.stub("table").exists()).toBe(false);
  });

  it("HTTP 异常：静默处理，不提示、不抛出，面板不出现", async () => {
    const api = createImportApi();
    api.importHeaders.mockRejectedValue(new Error("500"));
    const dialog = await mountImportData({ api });

    await dialog.setFiles([uploadFile()]);

    expect(importDataEnv().message).not.toHaveBeenCalled();
    expect(dialog.stub("table").exists()).toBe(false);
  });

  it("页面 api 未提供 importHeaders：不发请求，面板不出现", async () => {
    const dialog = await mountImportData({ api: {} });
    await dialog.setFiles([uploadFile()]);
    expect(dialog.stub("table").exists()).toBe(false);
  });

  it("表头为空时面板不出现", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse([], []));
    const dialog = await mountImportData({ api });
    await dialog.setFiles([uploadFile()]);
    expect(dialog.stub("table").exists()).toBe(false);
  });
});
