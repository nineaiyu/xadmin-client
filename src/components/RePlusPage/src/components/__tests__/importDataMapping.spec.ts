import { afterEach, describe, expect, it } from "vitest";
import {
  createImportApi,
  FIELDS,
  type ImportApi,
  flushPromises,
  headersResponse,
  mountImportData,
  resetImportDataEnv,
  TEMPLATE_CREATE_AUTH,
  TEMPLATE_LIST_AUTH,
  unmountImportData,
  uploadFile
} from "./importDataHarness";
import { importDataEnv } from "./importDataMocks";

afterEach(() => {
  unmountImportData();
  resetImportDataEnv();
});

type Mapping = Record<string, string>;
type State = Record<string, unknown> & {
  mapping: Mapping;
  template_id: string;
  ignore_unknown: boolean;
};

/** 已解析表头的弹窗：姓名 → username、手机号无候选、备注 → nickname */
const mountParsed = async (
  options: Parameters<typeof mountImportData>[0] = {}
) => {
  const api = createImportApi();
  api.importHeaders.mockResolvedValue(
    headersResponse(["姓名", "手机号", "备注"], ["username", "", "nickname"])
  );
  const dialog = await mountImportData({ api, ...options });
  await dialog.setFiles([uploadFile()]);
  return { api, dialog };
};

const BOTH_AUTH = [TEMPLATE_LIST_AUTH, TEMPLATE_CREATE_AUTH];

describe("ImportData 列映射面板", () => {
  it("说明文案与表格口径：小尺寸、带边框、限高 240", async () => {
    const { dialog } = await mountParsed();
    expect(dialog.field("mapping").text()).toContain(
      "文件表头与字段名不一致时，按列映射导入；未映射列默认忽略"
    );
    const table = dialog.stub("table");
    expect(table.attributes("data-size")).toBe("small");
    expect(table.attributes("data-border")).toBe("true");
    expect(table.attributes("data-max-height")).toBe("240");
  });

  it("映射表三列：文件列（定宽、溢出提示）、目标字段、候选说明", async () => {
    const { dialog } = await mountParsed();
    const columns = dialog.all("table-column");
    expect(columns.map(column => column.attributes("data-label"))).toEqual([
      "文件列",
      "目标字段",
      ""
    ]);
    expect(columns[0].attributes("data-width")).toBe("180");
    expect(columns[0].attributes("data-overflow-tooltip")).toBe("true");
    expect(columns[2].attributes("data-width")).toBe("200");
    expect(
      columns[0].findAll("[data-stub='cell']").map(cell => cell.text())
    ).toEqual(["姓名", "手机号", "备注"]);
  });

  it("候选说明：等名候选显示字段名，无候选显示未匹配", async () => {
    const { dialog } = await mountParsed();
    const cells = dialog.all("table-column")[2].findAll("[data-stub='cell']");
    expect(cells[0].text()).toBe("等名候选：username");
    expect(cells[1].text()).toBe("未匹配到字段");
    expect(cells[2].text()).toBe("等名候选：nickname");
  });

  it("目标字段下拉：含「忽略」与全部候选字段，当前值跟随映射", async () => {
    const { dialog } = await mountParsed();
    const rowSelects = dialog.selects();
    expect(rowSelects).toHaveLength(3);
    expect(rowSelects.map(select => select.attributes("data-value"))).toEqual([
      "username",
      "",
      "nickname"
    ]);
    const options = rowSelects[0].findAll("[data-stub='option']");
    expect(options.map(option => option.attributes("data-value"))).toEqual([
      "",
      "username",
      "nickname"
    ]);
    expect(options[0].attributes("data-label")).toBe("忽略该列");
    expect(options.map(option => option.attributes("data-label"))).toEqual([
      "忽略该列",
      ...FIELDS.map(field => field.label)
    ]);
  });

  it("手改映射：写入表单态并解除模板绑定", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(
      headersResponse(["姓名", "手机号", "备注"], ["username", "", "nickname"])
    );
    api.importTemplates.mockResolvedValue({
      code: 1000,
      data: {
        results: [{ pk: "t1", name: "通讯录", mapping: { 姓名: "nickname" } }]
      }
    });
    const dialog = await mountImportData({ api, auth: BOTH_AUTH });
    await dialog.setFiles([uploadFile()]);

    // 套用模板：姓名 → nickname
    const template = dialog.selects()[0];
    template.vm.$emit("update:modelValue", "t1");
    template.vm.$emit("change", "t1");
    await flushPromises();
    expect((dialog.state() as State).mapping).toEqual({
      姓名: "nickname",
      手机号: "",
      备注: "nickname"
    });
    expect((dialog.state() as State).template_id).toBe("t1");

    // 手改姓名行的目标字段
    const rowSelect = dialog.selects()[1];
    rowSelect.vm.$emit("update:modelValue", "username");
    await flushPromises();
    const state = dialog.state() as State;
    expect(state.mapping.姓名).toBe("username");
    expect(state.template_id).toBe("");
    expect(dialog.selects()[0].attributes("data-value")).toBe("");
  });

  it("目标字段选「忽略」：映射置为空串", async () => {
    const { dialog } = await mountParsed();
    dialog.selects()[0].vm.$emit("update:modelValue", "");
    await flushPromises();
    expect((dialog.state() as State).mapping.姓名).toBe("");
  });

  it("保留未映射列：勾选态与 ignore_unknown 取反联动，气泡说明随行", async () => {
    const { dialog } = await mountParsed();
    const checkbox = () => dialog.field("mapping").find(".el-checkbox");
    expect(dialog.stub("tooltip").attributes("data-content")).toBe(
      "勾选后未映射列保留原表头并再尝试等名匹配；不勾选则直接忽略"
    );
    expect(checkbox().text()).toBe("保留未映射列");
    expect(checkbox().classes()).not.toContain("is-checked");

    await checkbox().trigger("click");
    expect((dialog.state() as State).ignore_unknown).toBe(false);
    expect(checkbox().classes()).toContain("is-checked");

    await checkbox().trigger("click");
    expect((dialog.state() as State).ignore_unknown).toBe(true);
  });

  it("模板下拉与另存为模板按权限位渲染", async () => {
    const none = await mountParsed();
    // 无 list 权限：只有每行的目标字段下拉
    expect(none.dialog.selects()).toHaveLength(3);
    expect(none.dialog.stub("input").exists()).toBe(false);
    expect(none.dialog.field("mapping").text()).not.toContain("另存为模板");

    const listOnly = await mountParsed({ auth: [TEMPLATE_LIST_AUTH] });
    expect(listOnly.dialog.selects()).toHaveLength(4);
    expect(listOnly.dialog.selects()[0].attributes("data-placeholder")).toBe(
      "选择映射模板（可选）"
    );
    expect(listOnly.dialog.stub("input").exists()).toBe(false);

    const both = await mountParsed({ auth: BOTH_AUTH });
    expect(both.dialog.selects()[0].attributes("data-placeholder")).toBe(
      "选择映射模板（可选）"
    );
    const input = both.dialog.stub("input");
    expect(input.attributes("data-placeholder")).toBe("模板名称");
    expect(input.attributes("data-maxlength")).toBe("64");
    expect(
      both.dialog
        .field("mapping")
        .findAll("button")
        .map(button => button.text())
    ).toEqual(["另存为模板"]);
  });
});

describe("ImportData 映射模板", () => {
  it("解析成功后按模型拉取模板列表；共享模板带后缀", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    api.importTemplates.mockResolvedValue({
      code: 1000,
      data: {
        results: [
          { pk: "t1", name: "通讯录" },
          { pk: "t2", name: "共享版", is_shared: true }
        ]
      }
    });
    const dialog = await mountImportData({ api, auth: [TEMPLATE_LIST_AUTH] });
    await dialog.setFiles([uploadFile()]);

    expect(api.importTemplates).toHaveBeenCalledWith({
      model: "system.user",
      size: 100
    });
    const options = dialog.selects()[0].findAll("[data-stub='option']");
    expect(options.map(option => option.attributes("data-label"))).toEqual([
      "通讯录",
      "共享版（共享）"
    ]);
  });

  it("无 list 权限或页面未提供 importTemplates 时不请求", async () => {
    const noAuth = createImportApi();
    noAuth.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    const first = await mountImportData({ api: noAuth });
    await first.setFiles([uploadFile()]);
    expect(noAuth.importTemplates).not.toHaveBeenCalled();

    // 页面 api 未提供 importTemplates
    const full = createImportApi();
    full.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    const partial: ImportApi = { ...full, importTemplates: undefined };
    const second = await mountImportData({ api: partial, auth: BOTH_AUTH });
    await second.setFiles([uploadFile()]);
    expect(partial.importTemplates).toBeUndefined();
  });

  it("模板列表请求失败：保持为空，不提示", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    api.importTemplates.mockRejectedValue(new Error("500"));
    const dialog = await mountImportData({ api, auth: [TEMPLATE_LIST_AUTH] });
    await dialog.setFiles([uploadFile()]);

    expect(dialog.selects()[0].findAll("[data-stub='option']")).toHaveLength(0);
    expect(importDataEnv().message).not.toHaveBeenCalled();
  });

  it("套用模板：模板映射优先，缺失的列回落等名候选", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(
      headersResponse(["姓名", "手机号", "备注"], ["username", "", "nickname"])
    );
    api.importTemplates.mockResolvedValue({
      code: 1000,
      data: {
        results: [{ pk: "t1", name: "通讯录", mapping: { 姓名: "nickname" } }]
      }
    });
    const dialog = await mountImportData({ api, auth: [TEMPLATE_LIST_AUTH] });
    await dialog.setFiles([uploadFile()]);

    const template = dialog.selects()[0];
    template.vm.$emit("update:modelValue", "t1");
    template.vm.$emit("change", "t1");
    await flushPromises();

    expect((dialog.state() as State).mapping).toEqual({
      姓名: "nickname",
      手机号: "",
      备注: "nickname"
    });
    expect((dialog.state() as State).template_id).toBe("t1");
  });

  it("清空模板选择：解除模板绑定", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    api.importTemplates.mockResolvedValue({
      code: 1000,
      data: {
        results: [{ pk: "t1", name: "通讯录", mapping: { 姓名: "nickname" } }]
      }
    });
    const dialog = await mountImportData({ api, auth: [TEMPLATE_LIST_AUTH] });
    await dialog.setFiles([uploadFile()]);

    const template = dialog.selects()[0];
    template.vm.$emit("update:modelValue", "t1");
    template.vm.$emit("change", "t1");
    await flushPromises();
    expect((dialog.state() as State).template_id).toBe("t1");

    template.vm.$emit("update:modelValue", "");
    template.vm.$emit("change", "");
    await flushPromises();
    expect((dialog.state() as State).template_id).toBe("");
  });

  it("另存为模板：名称为空时提示，不发请求", async () => {
    const { api, dialog } = await mountParsed({ auth: BOTH_AUTH });
    await dialog.field("mapping").find("button").trigger("click");

    expect(importDataEnv().message).toHaveBeenCalledWith("请先填写模板名称", {
      type: "warning"
    });
    expect(api.createImportTemplate).not.toHaveBeenCalled();
  });

  it("另存为模板：成功后提示、重载列表并选中新模板", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(
      headersResponse(["姓名", "手机号"], ["username", ""])
    );
    api.importTemplates.mockResolvedValueOnce({
      code: 1000,
      data: { results: [] }
    });
    api.importTemplates.mockResolvedValue({
      code: 1000,
      data: { results: [{ pk: "t9", name: "通讯录模板", mapping: {} }] }
    });
    api.createImportTemplate.mockResolvedValue({
      code: 1000,
      data: { pk: "t9" }
    });
    const dialog = await mountImportData({ api, auth: BOTH_AUTH });
    await dialog.setFiles([uploadFile()]);

    dialog.stub("input").setValue("通讯录模板");
    await dialog.field("mapping").find("button").trigger("click");
    await flushPromises();

    expect(api.createImportTemplate).toHaveBeenCalledWith({
      model: "system.user",
      name: "通讯录模板",
      mapping: { 姓名: "username", 手机号: "" },
      options: { ignore_unknown: true },
      is_shared: false
    });
    expect(importDataEnv().message).toHaveBeenCalledWith("映射模板已保存", {
      type: "success"
    });
    expect(api.importTemplates).toHaveBeenCalledTimes(2);
    expect((dialog.state() as State).template_id).toBe("t9");
    expect(dialog.stub("input").element).toHaveProperty("value", "");
  });

  it("另存为模板：业务码失败时以 detail 提示", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    api.createImportTemplate.mockResolvedValue({
      code: 1001,
      detail: "同名模板已存在"
    });
    const dialog = await mountImportData({ api, auth: BOTH_AUTH });
    await dialog.setFiles([uploadFile()]);

    dialog.stub("input").setValue("重名");
    await dialog.field("mapping").find("button").trigger("click");
    await flushPromises();

    expect(importDataEnv().message).toHaveBeenCalledWith("同名模板已存在", {
      type: "error"
    });
    expect((dialog.state() as State).template_id).toBe("");
  });

  it("另存为模板的 ignore_unknown 跟随「保留未映射列」（未勾选 = 丢弃）", async () => {
    const api = createImportApi();
    api.importHeaders.mockResolvedValue(headersResponse(["姓名"], [""]));
    api.createImportTemplate.mockResolvedValue({ code: 1000, data: {} });
    const dialog = await mountImportData({ api, auth: BOTH_AUTH });
    await dialog.setFiles([uploadFile()]);

    // 勾选「保留未映射列」= ignore_unknown 为 false
    await dialog.field("mapping").find(".el-checkbox").trigger("click");
    dialog.stub("input").setValue("保留版");
    await dialog.field("mapping").find("button").trigger("click");
    await flushPromises();

    expect(api.createImportTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ options: { ignore_unknown: false } })
    );
  });
});
