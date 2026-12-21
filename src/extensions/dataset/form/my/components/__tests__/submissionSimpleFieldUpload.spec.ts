import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

import SubmissionSimpleField from "../SubmissionSimpleField.vue";
import type { FormField } from "@/extensions/dataset/api/dataset/dform";

/**
 * 动态填报表单的附件控件回写。
 *
 * 核心回归：附件上传组件以 `change` 事件（而非 `update:modelValue`）回传条目，
 * 之前的绑定让上传/删除后的取值从未写回表单，提交载荷里附件恒为空。
 */

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/RePlusPage/src/components/UploadFiles.vue", () => ({
  default: { name: "UploadFiles", template: "<div />" }
}));

const UPLOAD_FIELD: FormField = {
  key: "files",
  label: "附件",
  type: "upload"
};

const mountField = (modelValue: unknown) =>
  mount(SubmissionSimpleField, {
    props: { field: UPLOAD_FIELD, modelValue, formulaText: "" },
    global: {
      stubs: {
        "el-input": true,
        "el-input-number": true,
        "el-date-picker": true,
        "el-switch": true
      }
    }
  });

const changeUpload = (
  wrapper: ReturnType<typeof mountField>,
  payload: unknown
) => {
  wrapper.findComponent({ name: "UploadFiles" }).vm.$emit("change", payload);
};

const lastEmitted = (wrapper: ReturnType<typeof mountField>) =>
  wrapper.emitted("update:modelValue")?.at(-1)?.[0];

describe("填报附件字段回写", () => {
  it("上传组件的 change 事件写回表单值（文件条目数组）", () => {
    const wrapper = mountField([]);
    changeUpload(wrapper, [{ pk: 7 }]);
    expect(lastEmitted(wrapper)).toEqual([{ pk: 7 }]);
  });

  it("已上传附件按 pk 合并附加信息：编辑一次后 filename 不丢", () => {
    const wrapper = mountField([
      { pk: 7, filename: "合同.pdf", filesize: 12, filepath: "/media/a.pdf" }
    ]);
    changeUpload(wrapper, [{ pk: 7 }, { pk: 9 }]);
    expect(lastEmitted(wrapper)).toEqual([
      { pk: 7, filename: "合同.pdf", filesize: 12, filepath: "/media/a.pdf" },
      { pk: 9 }
    ]);
  });

  it("删除全部附件：写回空数组而非残留旧值", () => {
    const wrapper = mountField([{ pk: 7, filename: "合同.pdf" }]);
    changeUpload(wrapper, []);
    expect(lastEmitted(wrapper)).toEqual([]);
  });
});
