<script lang="ts" setup>
import { computed, h, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { approvalInstanceApi } from "@/api/approval/approvalFlow";
import { addDialog } from "@/components/ReDialog";
import ReApiSelect from "@/components/ReApiSelect";
import { dialogSize } from "@/components/ReDialog/size";
import { useConfirm } from "@/hooks/useConfirm";
import type {
  DynamicFormItem,
  FillableFormItem,
  FormField,
  FormLinkage,
  FormSchema
} from "@/extensions/dataset/api/dataset/dform";
import {
  assertFormulaAcyclic,
  FormulaError
} from "@/extensions/dataset/form/utils/formula";
import SubmissionForm from "@/extensions/dataset/form/my/components/SubmissionForm.vue";
import FormFieldDialog from "./FormFieldDialog.vue";
import FormFieldTable from "./FormFieldTable.vue";
import FormLinkageSection from "./FormLinkageSection.vue";
import { moveItem } from "../utils/fieldOrder";
import { findFieldError } from "../utils/fieldValidate";
import { linkageBroken } from "../utils/linkageMeta";

/**
 * 动态表单定义表单（弹窗体系收敛到 ReDialog 的 content 组件形态）。
 *
 * 组件负责「表单数据 + 字段设计器（字段表/属性弹窗/联动规则）+ 载荷生成」，
 * 提交与列表刷新由页面在 `beforeSure` 中处理；字段表与拖动排序在
 * FormFieldTable（排序数据路径 moveItem 与上移/下移按钮共用）。
 */
defineOptions({ name: "DynamicFormDefinitionForm" });

const props = defineProps<{
  /** 编辑时的原始行（null / 缺省 = 新建） */
  row?: DynamicFormItem | null;
  /** 新建预填（如「从模板新建」）：仅填充名称/描述/字段与联动，不携带主键 */
  prefill?: {
    name?: string;
    description?: string;
    schema?: FormSchema;
  } | null;
}>();

const { t } = useI18n();
const confirm = useConfirm();

const form = reactive({
  name: props.row?.name ?? props.prefill?.name ?? "",
  description: props.row?.description ?? props.prefill?.description ?? "",
  is_active: props.row?.is_active ?? true,
  approval_required: Boolean(props.row?.approval_required),
  approval_flow: props.row?.approval_flow?.pk ?? ""
});
const fields = ref<FormField[]>(
  structuredClone(
    props.row?.schema?.fields ?? props.prefill?.schema?.fields ?? []
  )
);
const linkages = ref<FormLinkage[]>(
  structuredClone(
    props.row?.schema?.linkages ?? props.prefill?.schema?.linkages ?? []
  )
);

/** 设计器页签：设计 / 实时预览（预览直接消费当前未保存的 schema） */
const activeTab = ref<"design" | "preview">("design");

/**
 * 预览用伪表单：主键仅占位（预览不提交），schema 绑定当前编辑中的字段与联动；
 * 字段顺序 / 选项 / 联动规则变更即时反映到填写控件。
 */
const previewForm = computed<FillableFormItem>(() => ({
  pk: props.row?.pk ?? "preview",
  name: form.name || t("dform.designerTitle"),
  description: form.description,
  schema: { fields: fields.value, linkages: linkages.value },
  approval_required: form.approval_required,
  approval_flow: form.approval_flow || null
}));

/** 设计器脏状态：弹窗关闭前据此决定是否二次确认（保存成功后弹窗直接关闭） */
const initialSnapshot = JSON.stringify({
  form,
  fields: fields.value,
  linkages: linkages.value
});
const isDirty = computed(
  () =>
    JSON.stringify({ form, fields: fields.value, linkages: linkages.value }) !==
    initialSnapshot
);

/**
 * 可绑定的审批流程取数：走 available-flows 轻量目录（无需流程定义 list 权限），
 * 失败时给出可读提示，不再静默空下拉。
 */
const flowOptionsFailed = ref(false);
const loadFlowOptions = async () => {
  const res = await approvalInstanceApi.availableFlows().catch(() => null);
  if (res && isSuccess(res) && Array.isArray(res.data)) {
    flowOptionsFailed.value = false;
    return res.data;
  }
  flowOptionsFailed.value = true;
  message(t("dform.flowOptionsLoadFailed"), { type: "warning" });
  return [];
};

const addField = () => {
  // 快速连点会命中同一毫秒时间戳：与既有 key 冲突时追加递增序号防撞
  const base = `field_${Date.now().toString(36)}`;
  let key = base;
  let seq = 1;
  while (fields.value.some(item => item.key === key)) {
    key = `${base}_${seq++}`;
  }
  fields.value.push({
    key,
    label: "",
    type: "input"
  });
};

const removeField = async (index: number) => {
  const field = fields.value[index];
  const ok = await confirm(
    t("dform.removeFieldConfirm", {
      name: field?.label || field?.key || ""
    }),
    { danger: true }
  );
  if (ok) fields.value.splice(index, 1);
};

/** 字段排序（拖拽与上移/下移同一路径）：字段顺序即渲染顺序，保存时按数组顺序落 schema */
const moveFieldTo = (from: number, to: number) => {
  const next = moveItem(fields.value, from, to);
  if (next !== fields.value) fields.value = next;
};

/* ---------------- 字段属性弹窗（完整校验/展示属性 + 数据字典绑定） ---------------- */
const fieldDialogRef = ref<InstanceType<typeof FormFieldDialog>>();

const openFieldDialog = (index: number) => {
  fieldDialogRef.value = undefined;
  addDialog({
    title: t("dform.fieldProps"),
    width: dialogSize("sm"),
    draggable: true,
    destroyOnClose: true,
    closeOnClickModal: false,
    contentRenderer: () =>
      h(FormFieldDialog, {
        ref: fieldDialogRef,
        field: fields.value[index],
        fields: fields.value
      }),
    beforeSure: (done, { closeLoading }) => {
      const next = fieldDialogRef.value?.getField();
      if (!next) {
        closeLoading();
        return;
      }
      // 直接替换数组元素：保持整体顺序不变，仅该字段属性变更
      fields.value[index] = next;
      done();
    }
  });
};

/** 校验并生成提交载荷；校验失败返回 null（调用方保持弹窗打开） */
const getPayload = (): Record<string, unknown> | null => {
  if (!form.name || fields.value.length === 0) {
    message(t("dform.required"), { type: "warning" });
    return null;
  }
  // 行内编辑兜底校验（与属性弹窗同口径）：标识格式 / 全表唯一 / 标签必填；
  // 非法行在字段表内即时标红，这里拦截提交并给出首个错误的原因
  const fieldError = findFieldError(fields.value);
  if (fieldError) {
    const { error, index } = fieldError;
    const key = String(fields.value[index]?.key ?? "");
    let errorText = t("dform.fieldLabelRequired");
    if (error === "keyInvalid") errorText = t("dform.fieldKeyInvalid");
    else if (error === "keyDuplicated")
      errorText = t("dform.fieldKeyDuplicated", { key });
    message(errorText, { type: "warning" });
    return null;
  }
  const tableField = fields.value.find(
    field => field.type === "table" && !(field.columns ?? []).length
  );
  if (tableField) {
    message(t("dform.tableColumnsRequired"), { type: "warning" });
    return null;
  }
  // 公式字段循环引用检测（字段级语法/引用错误在属性弹窗拦截，此处兜全图）
  try {
    assertFormulaAcyclic(fields.value);
  } catch (error) {
    const code = error instanceof FormulaError ? error.code : "invalid";
    const params = error instanceof FormulaError ? error.params : {};
    message(t(`dform.formula.errors.${code}`, params), { type: "warning" });
    return null;
  }
  // 字段被删除/改 key 后，引用失效的联动规则在保存前剔除（服务端会拒绝未知字段）
  const valid = linkages.value.filter(
    rule => !linkageBroken(rule, fields.value)
  );
  const dropped = linkages.value.length - valid.length;
  if (dropped > 0) {
    message(t("dform.linkageDropped", { count: dropped }), {
      type: "warning"
    });
    linkages.value = valid;
  }
  const schema: FormSchema = { fields: fields.value, linkages: valid };
  return {
    name: form.name,
    description: form.description,
    is_active: form.is_active,
    approval_required: form.approval_required,
    // 绑定流程后提交进入流程引擎，操作审批开关被忽略
    approval_flow: form.approval_flow || null,
    // 乐观锁基线：编辑时带上打开抽屉的 updated_time，并发后写被服务端拒绝
    ...(props.row ? { base_updated_time: props.row.updated_time } : {}),
    schema
  };
};

defineExpose({ getPayload, isDirty });
</script>

<template>
  <div>
    <el-tabs v-model="activeTab">
      <el-tab-pane :label="t('dform.designTab')" name="design">
        <el-form label-width="90px">
          <el-form-item :label="t('dform.name')" required>
            <el-input v-model="form.name" />
          </el-form-item>
          <el-form-item :label="t('dform.description')">
            <el-input v-model="form.description" />
          </el-form-item>
          <el-form-item :label="t('dform.approvalFlow')">
            <ReApiSelect
              v-model="form.approval_flow"
              :api="loadFlowOptions"
              label-field="name"
              value-field="pk"
              clearable
              :placeholder="t('dform.noApprovalFlow')"
              :style="{ width: '100%' }"
            />
            <div class="text-xs text-(--el-text-color-regular)">
              {{ t("dform.approvalFlowTip") }}
            </div>
            <div
              v-if="flowOptionsFailed"
              class="text-xs text-(--el-color-warning)"
            >
              {{ t("dform.flowOptionsLoadFailed") }}
            </div>
          </el-form-item>
          <el-form-item :label="t('dform.formEnabled')">
            <div class="flex items-center gap-2">
              <el-switch
                v-model="form.is_active"
                data-testid="form-active-switch"
              />
              <span class="text-xs text-(--el-text-color-regular)">{{
                t("dform.formEnabledTip")
              }}</span>
            </div>
          </el-form-item>
          <el-form-item :label="t('dform.approvalRequired')">
            <div class="flex items-center gap-2">
              <el-switch
                v-model="form.approval_required"
                data-testid="form-approval-switch"
              />
              <span class="text-xs text-(--el-text-color-regular)">{{
                t("dform.approvalTip")
              }}</span>
            </div>
          </el-form-item>
        </el-form>
        <div class="mb-2 flex items-center gap-2">
          <span class="text-sm font-medium">{{ t("dform.fields") }}</span>
          <div class="flex-1" />
          <el-button size="small" type="primary" plain @click="addField">
            {{ t("dform.addField") }}
          </el-button>
        </div>
        <FormFieldTable
          :fields="fields"
          @move="moveFieldTo"
          @configure="openFieldDialog"
          @remove="removeField"
        />
        <div class="mt-4">
          <FormLinkageSection v-model="linkages" :fields="fields" />
        </div>
      </el-tab-pane>
      <el-tab-pane :label="t('dform.previewTab')" name="preview" lazy>
        <div data-testid="designer-preview-pane">
          <el-alert
            type="info"
            :closable="false"
            show-icon
            class="mb-3"
            :title="t('dform.previewHint')"
          />
          <SubmissionForm v-if="fields.length" :form="previewForm" />
          <el-empty v-else :description="t('dform.previewEmpty')" />
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>
