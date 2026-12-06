import type { PlusColumn } from "plus-pro-components";
import type { useI18n } from "vue-i18n";
import { ExportImportFormatOptions } from "../utils/constants";
import { renderBooleanSegmentedOption } from "../utils/renders";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 导入表单的字段定义（自 ImportData.vue 抽出，行数门禁）。
 * 文案在创建时按当前语言解析，随弹窗一并重建。
 */
export const createImportFormColumns = (t: TFunction): PlusColumn[] => [
  {
    // 模板格式与导出弹窗的「文件类型」同构（ExportImportFormatOptions 同源）
    label: t("exportImport.type"),
    prop: "type",
    valueType: "radio",
    options: ExportImportFormatOptions
  },
  {
    label: t("exportImport.import"),
    prop: "action",
    valueType: "radio",
    options: [
      { label: t("exportImport.create"), value: "create" },
      { label: t("exportImport.update"), value: "update" }
    ]
  },
  {
    label: t("exportImport.mode"),
    prop: "mode",
    valueType: "radio",
    options: [
      { label: t("exportImport.modeImport"), value: "import" },
      { label: t("exportImport.modeValidate"), value: "validate" }
    ]
  },
  {
    label: t("exportImport.async"),
    prop: "async",
    valueType: "switch",
    tooltip: t("exportImport.asyncImportTip"),
    // 仅校验不落库，无异步一说（saveCallback 在校验分支忽略该值）
    fieldProps: {
      activeValue: true,
      inactiveValue: false
    }
  },
  {
    label: t("exportImport.ignoreError"),
    prop: "ignore_error",
    renderField: renderBooleanSegmentedOption() as never,
    tooltip: t("exportImport.ignoreErrorAsyncTip")
  },
  {
    prop: "tips",
    hasLabel: false
  },
  {
    label: t("exportImport.upload"),
    prop: "upload",
    formItemProps: {
      rules: [{ required: true, message: t("exportImport.uploadRuleTip") }]
    }
  },
  {
    label: t("exportImport.mappingStep"),
    prop: "mapping",
    hasLabel: false
  }
];
