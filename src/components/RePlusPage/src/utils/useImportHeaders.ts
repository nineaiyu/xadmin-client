import { computed, ref, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import type { ImportHeadersResult } from "@/api/types";
import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import type { ImportFormState, ImportMappingRow } from "./importDataTypes";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 导入的表头解析与列映射状态（自 ImportData.vue 抽出，行数门禁）：选中文件后解析
 * 首行表头，得到目标模型、目标字段候选与列映射的默认值；映射本身写在表单态上，
 * 面板的数据源（mappingRows）由此派生。映射模板见 useImportTemplates。
 */
export function useImportHeaders({
  state,
  t
}: {
  state: Ref<ImportFormState>;
  t: TFunction;
}) {
  /** 表头解析结果（列映射面板数据源） */
  const headers = ref<string[]>([]);
  const candidates = ref<string[]>([]);
  const fieldOptions = ref<ImportHeadersResult["data"]["fields"]>([]);
  const modelLabel = ref("");
  const headersReady = ref(false);
  const parsing = ref(false);

  /** 保留未映射列（未勾选 = 丢弃，与后端 ignore_unknown 默认一致） */
  const keepUnknown = computed({
    get: () => state.value.ignore_unknown === false,
    set: (value: boolean) => {
      state.value.ignore_unknown = !value;
    }
  });

  const mappingRows = computed<ImportMappingRow[]>(() =>
    headers.value.map((header, index) => ({
      header,
      candidate: candidates.value[index] ?? "",
      field: state.value.mapping?.[header] ?? ""
    }))
  );

  const applyMapping = (mapping: Record<string, string>) => {
    state.value.mapping = mapping;
  };

  /** 归一化等名候选填默认值：无候选的列留空（= 忽略），由用户手动选择 */
  const buildDefaultMapping = () => {
    const mapping: Record<string, string> = {};
    headers.value.forEach((header, index) => {
      mapping[header] = candidates.value[index] ?? "";
    });
    return mapping;
  };

  /**
   * 选中文件后解析首行表头：拿到目标模型、目标字段候选与模板列表。
   * onParsed 在解析成功后调用（导入弹窗以此清空并重新拉取映射模板）。
   */
  const parseHeaders = async (
    file: File,
    onParsed: () => Promise<unknown> | unknown
  ) => {
    if (!state.value.api?.importHeaders) return;
    parsing.value = true;
    try {
      const res = await state.value.api.importHeaders({}, file);
      if (!isSuccess(res)) {
        message(res.detail || t("exportImport.mappingParseFailed"), {
          type: "warning"
        });
        return;
      }
      headers.value = res.data.headers ?? [];
      candidates.value = res.data.candidates ?? [];
      fieldOptions.value = res.data.fields ?? [];
      modelLabel.value = res.data.model ?? "";
      headersReady.value = headers.value.length > 0;
      applyMapping(buildDefaultMapping());
      state.value.template_id = "";
      await onParsed();
    } catch {
      // HTTP 异常（拦截器已 toast）：不阻塞上传，按旧行为（无映射）继续
      headersReady.value = false;
    } finally {
      parsing.value = false;
    }
  };

  return {
    headers,
    candidates,
    fieldOptions,
    modelLabel,
    headersReady,
    parsing,
    keepUnknown,
    mappingRows,
    applyMapping,
    parseHeaders
  };
}
