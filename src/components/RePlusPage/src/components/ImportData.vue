<script lang="ts" setup>
import { ref, watch } from "vue";
import { PlusColumn, PlusForm } from "plus-pro-components";
import UploadIcon from "~icons/ep/upload";
import { useI18n } from "vue-i18n";
import type { ImportFormState } from "../utils/importDataTypes";
import { useImportHeaders } from "../utils/useImportHeaders";
import { useImportTemplates } from "../utils/useImportTemplates";
import ImportMappingPanel from "./ImportMappingPanel.vue";
import { createImportFormColumns } from "./importFormColumns";

const formRef = ref();

defineOptions({ name: "ImportData" });

interface FormProps {
  formInline?: ImportFormState;
  formProps?: object;
  columns?: PlusColumn[];
}

type FormInline = ImportFormState;

const props = withDefaults(defineProps<FormProps>(), {
  formInline: () =>
    ({
      type: "xlsx",
      action: "create",
      ignore_error: false,
      mode: "import",
      async: false,
      upload: [],
      mapping: {},
      template_id: "",
      ignore_unknown: true,
      api: {
        exportData: undefined
      }
    }) as FormInline
});
const { t } = useI18n();

// 非 undefined 泛型：表单态恒有值（默认值兜底），避免全文件 state.value 可空告警
const state = ref<FormInline>(props.formInline ?? {});

const {
  headers,
  candidates,
  modelLabel,
  headersReady,
  parsing,
  keepUnknown,
  mappingRows,
  fieldOptions,
  applyMapping,
  parseHeaders
} = useImportHeaders({ state, t });

const {
  templateAuth,
  templates,
  selectedTemplate,
  newTemplateName,
  loadTemplates,
  onSelectTemplate,
  saveTemplate
} = useImportTemplates({
  state,
  t,
  headers,
  candidates,
  modelLabel,
  applyMapping
});

/** 用户手改映射：清空模板绑定，提交时改走 mapping 明文 */
const updateMapping = (header: string, value: string) => {
  applyMapping({ ...(state.value.mapping ?? {}), [header]: value ?? "" });
  selectedTemplate.value = "";
  state.value.template_id = "";
};

/** 表头重新解析后：清空模板选择并拉取该模型的映射模板列表 */
const handleHeadersParsed = async () => {
  selectedTemplate.value = "";
  newTemplateName.value = "";
  await loadTemplates();
};

function getRef() {
  return formRef.value?.formInstance;
}

const goDownloadXlsx = (type: string) => {
  let template = "import";
  if (state.value.action === "update") {
    template = "update";
  }
  state.value.api?.exportData?.({
    type: type,
    template: template,
    action: state.value.action,
    ignore_error: state.value.ignore_error
  });
};
/** 按所选格式下载模板（与导出弹窗的格式 radio 联动） */
const goDownloadTemplate = () => goDownloadXlsx(state.value.type ?? "xlsx");

/** 已解析表头的文件标识：避免裁剪/重渲染触发重复解析 */
const parsedUid = ref<number | string>("");
watch(
  () => state.value.upload?.[0]?.uid,
  () => {
    const files = state.value.upload ?? [];
    if (files.length > 1) {
      files.shift();
    }
    // 去重标记记裁剪后保留的那个文件：裁剪会让首项 uid 再变一次并重入本回调，
    // 若记的是回调入参（被裁掉那个文件的 uid），保留的文件会被解析两次
    const current = files?.[0];
    if (!current?.raw) {
      headersReady.value = false;
      parsedUid.value = "";
      return;
    }
    if (current.uid !== parsedUid.value) {
      parsedUid.value = current.uid ?? "";
      parseHeaders(current.raw, handleHeadersParsed);
    }
  }
);

const formColumns = createImportFormColumns(t);

defineExpose({ getRef });
</script>

<template>
  <PlusForm
    ref="formRef"
    v-model="state"
    :columns="formColumns"
    :hasFooter="false"
    :row-props="{ gutter: 24 }"
    class="m-5"
    label-position="left"
    label-width="100px"
  >
    <template #plus-field-tips>
      <el-col :span="24">
        <div class="ml-35">
          {{
            t("exportImport.downloadTip", {
              action:
                state.action == "create"
                  ? t("exportImport.create")
                  : t("exportImport.update")
            })
          }}
          <el-link class="ml-2" type="primary" @click="goDownloadTemplate">
            {{ t("exportImport.downloadTemplate") }}
          </el-link>
        </div>
      </el-col>
    </template>
    <template #plus-field-upload>
      <el-upload
        ref="uploadRef"
        v-model:file-list="state.upload"
        :auto-upload="false"
        accept=".xls,.xlsx,.csv"
        action="#"
        class="w-75!"
        drag
      >
        <div class="el-upload__text">
          <IconifyIconOffline
            :icon="UploadIcon"
            class="m-auto mb-2"
            width="26"
          />
          {{ t("exportImport.uploadTip") }}
        </div>
      </el-upload>
    </template>
    <template #plus-field-mapping>
      <ImportMappingPanel
        v-if="headersReady"
        v-model:selected-template="selectedTemplate"
        v-model:new-template-name="newTemplateName"
        v-model:keep-unknown="keepUnknown"
        :parsing="parsing"
        :mapping-rows="mappingRows"
        :field-options="fieldOptions"
        :template-auth="templateAuth"
        :templates="templates"
        @select-template="onSelectTemplate"
        @save-template="saveTemplate"
        @update-mapping="updateMapping"
      />
    </template>
  </PlusForm>
</template>
