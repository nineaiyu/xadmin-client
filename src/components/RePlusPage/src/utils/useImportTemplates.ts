import { ref, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess, type ImportTemplateItem } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";
import { hasAuth } from "@/router/utils";
import type { ImportFormState } from "./importDataTypes";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 导入的映射模板（自 ImportData.vue 抽出，行数门禁）：按目标模型加载模板、
 * 套用到列映射、把当前映射另存为模板。表头解析与列映射状态见 useImportHeaders；
 * 下拉选项的展示标签（共享模板带后缀）由映射面板自行派生。
 */
export function useImportTemplates({
  state,
  t,
  headers,
  candidates,
  modelLabel,
  applyMapping
}: {
  state: Ref<ImportFormState>;
  t: TFunction;
  headers: Ref<string[]>;
  candidates: Ref<string[]>;
  modelLabel: Ref<string>;
  applyMapping: (mapping: Record<string, string>) => void;
}) {
  const templates = ref<ImportTemplateItem[]>([]);
  const selectedTemplate = ref("");
  const newTemplateName = ref("");
  // 列映射模板是独立全局资源（/api/task/import-templates），与页面导入按钮
  // （importData:<Page>）权限不同：无对应权限位时不请求、不渲染模板 UI，
  // 列映射本身不受影响
  const templateAuth = {
    list: hasAuth("list:SystemImportTemplate"),
    create: hasAuth("create:SystemImportTemplate")
  };

  const loadTemplates = async () => {
    if (!templateAuth.list) return;
    if (!state.value.api?.importTemplates || !modelLabel.value) return;
    const res = await state.value.api
      .importTemplates({ model: modelLabel.value, size: 100 })
      .catch(normalizeError);
    if (isSuccess(res)) {
      templates.value = res.data?.results ?? [];
    }
  };

  const onSelectTemplate = (pk: string) => {
    selectedTemplate.value = pk;
    state.value.template_id = pk;
    const template = templates.value.find(item => item.pk === pk);
    if (!template) {
      state.value.template_id = "";
      return;
    }
    // 模板映射按表头键匹配：缺失的列回落到等名候选，避免套用后丢列
    const mapping: Record<string, string> = {};
    headers.value.forEach((header, index) => {
      mapping[header] =
        template.mapping?.[header] ?? candidates.value[index] ?? "";
    });
    applyMapping(mapping);
  };

  const saveTemplate = async () => {
    if (!templateAuth.create) return;
    if (!state.value.api?.createImportTemplate) return;
    const name = newTemplateName.value.trim();
    if (!name) {
      message(t("exportImport.templateNameRequired"), { type: "warning" });
      return;
    }
    const res = await state.value.api
      .createImportTemplate({
        model: modelLabel.value,
        name,
        mapping: state.value.mapping ?? {},
        options: { ignore_unknown: state.value.ignore_unknown !== false },
        is_shared: false
      })
      .catch(normalizeError);
    if (isSuccess(res)) {
      message(t("exportImport.templateSaved"), { type: "success" });
      newTemplateName.value = "";
      await loadTemplates();
      const created = templates.value.find(item => item.name === name);
      if (created) {
        onSelectTemplate(created.pk);
      }
      return;
    }
    // 200 + 业务码非 1000（同名模板等）：全局拦截器只处理 HTTP 层错误，必须显式提示
    message(String(res.detail || t("results.failed")), { type: "error" });
  };

  return {
    selectedTemplate,
    newTemplateName,
    templateAuth,
    templates,
    loadTemplates,
    onSelectTemplate,
    saveTemplate
  };
}
