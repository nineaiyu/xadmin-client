// 必须位于首行：先登记模块替身，再加载导入弹窗组件
import "./importDataMocks";
import { flushPromises, mount } from "@vue/test-utils";
import type { Component } from "vue";
import { ElButton, ElCheckbox, ElCol, ElLink, ElTag } from "element-plus";
import { vi, type Mock } from "vitest";
import ImportData from "../ImportData.vue";
import { i18n } from "@/plugins/i18n";
import { importDataEnv } from "./importDataMocks";
import {
  loadingDirective,
  StubIconify,
  StubInput,
  StubOption,
  StubPlusForm,
  StubSelect,
  StubTable,
  StubTableColumn,
  StubTooltip,
  StubUpload
} from "./importDataStubs";

/**
 * ImportData 挂载夹具 + 各 spec 共用的夹具与断言辅助。
 * 守护对象是「表单态 → 接口调用 / 提示 / 映射面板」这条链路，全部经组件边界观察。
 */

/** 导入链路用到的 api 方法（页面 api 实例的相关成员） */
export interface ImportApi {
  exportData?: Mock;
  importHeaders?: Mock;
  importTemplates?: Mock;
  createImportTemplate?: Mock;
}

/** 四个方法俱全的 api（夹具缺省形态） */
export type FullImportApi = Required<ImportApi>;

/** 模板相关方法缺省返回「成功的空结果」（真实接口恒返回 Promise） */
export const createImportApi = (): FullImportApi => ({
  exportData: vi.fn(),
  importHeaders: vi.fn(),
  importTemplates: vi
    .fn()
    .mockResolvedValue({ code: 1000, data: { results: [] } }),
  createImportTemplate: vi.fn().mockResolvedValue({ code: 1000, data: {} })
});

/** 映射模板列表的权限位 */
export const TEMPLATE_LIST_AUTH = "list:SystemImportTemplate";
export const TEMPLATE_CREATE_AUTH = "create:SystemImportTemplate";

/** 目标字段候选（importHeaders 响应里的 fields） */
export const FIELDS = [
  { label: "用户名", value: "username" },
  { label: "昵称", value: "nickname" }
];

type Fields = typeof FIELDS;

/** 表头解析成功响应 */
export const headersResponse = (
  headers: string[],
  candidates: string[],
  fields: Fields = FIELDS,
  model = "system.user"
) => ({
  code: 1000,
  detail: "ok",
  data: { headers, candidates, fields, model }
});

/** 上传组件文件项（UploadUserFile 形态） */
export const uploadFile = (name = "a.xlsx") => {
  const uid = nextUid;
  nextUid += 1;
  return {
    uid,
    name,
    status: "ready",
    size: 12,
    raw: new File(["x"], name)
  };
};
let nextUid = 100;

/** 复位替身：提示清空，默认无任何映射模板权限 */
export function resetImportDataEnv() {
  importDataEnv().message.mockReset();
  importDataEnv().hasAuth.mockReset();
  importDataEnv().hasAuth.mockImplementation(() => false);
}

const mounted: Array<{ unmount: () => void }> = [];

export function unmountImportData() {
  while (mounted.length > 0) mounted.pop()?.unmount();
}

export interface MountImportOptions {
  /** 页面 api 实例的相关方法；null = 不传 formInline（走组件缺省表单态） */
  api?: ImportApi | null;
  /** 覆盖表单初值；与 api:null 同时缺省时整体不传 formInline（走组件缺省表单态） */
  formInline?: Record<string, unknown>;
  /** 当前账号拥有的映射模板权限位 */
  auth?: string[];
  /** 其余透传给组件的 props（formProps / columns …） */
  props?: Record<string, unknown>;
}

/**
 * 弹窗收到的表单初值（与 handleImportData 传入的 rawRow 同形）：
 * 组件对传入的 formInline 不补默认值，缺字段即按缺字段的语义走
 */
export const dialogFormInline = (api?: ImportApi) => ({
  type: "xlsx",
  action: "create",
  ignore_error: false,
  mode: "import",
  async: false,
  ...(api ? { api } : {})
});

/** 挂载导入弹窗；api 缺省四个方法俱全，表单初值同真实弹窗 */
export async function mountImportData(options: MountImportOptions = {}) {
  const { api = createImportApi(), auth = [], props = {} } = options;
  const omitFormInline = api === null && options.formInline === undefined;
  const formInline = omitFormInline
    ? {}
    : {
        ...dialogFormInline(api === null ? undefined : api),
        ...options.formInline
      };
  importDataEnv().hasAuth.mockImplementation((code: string) =>
    auth.includes(code)
  );
  const wrapper = mount(ImportData as Component, {
    props: {
      ...(omitFormInline ? {} : { formInline }),
      ...props
    },
    global: {
      plugins: [i18n],
      components: {
        ElButton,
        ElCheckbox,
        ElCol,
        ElLink,
        ElTag,
        IconifyIconOffline: StubIconify
      },
      stubs: {
        "el-upload": StubUpload,
        "el-select": StubSelect,
        "el-option": StubOption,
        "el-input": StubInput,
        "el-tooltip": StubTooltip,
        "el-table": StubTable,
        "el-table-column": StubTableColumn
      },
      directives: { loading: loadingDirective }
    },
    attachTo: document.body
  });
  mounted.push(wrapper);
  await flushPromises();

  const form = () => wrapper.findComponent(StubPlusForm);
  return {
    wrapper,
    /** 组件表单态（经 PlusForm 的 v-model 观察；可直接改写） */
    state: () => form().props("modelValue") as Record<string, unknown>,
    form,
    stub: (name: string) => wrapper.find(`[data-stub="${name}"]`),
    all: (name: string) => wrapper.findAll(`[data-stub="${name}"]`),
    field: (name: string) => wrapper.find(`[data-stub="field:${name}"]`),
    upload: () => wrapper.findComponent(StubUpload),
    /** 模拟上传组件回写文件列表 */
    setFiles: async (files: Array<Record<string, unknown>>) => {
      wrapper.findComponent(StubUpload).vm.$emit("update:fileList", files);
      await flushPromises();
    },
    /** 下拉组件序列：模板下拉（有权限时）在前，其后为每行的目标字段下拉 */
    selects: () => wrapper.findAllComponents(StubSelect)
  };
}

export { flushPromises };
