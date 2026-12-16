<script lang="ts" setup>
import { isSuccess } from "@/api/types";
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { FormInstance } from "element-plus";
import {
  approvalFlowApi,
  approvalInstanceApi
} from "@/api/approval/approvalFlow";
import { message } from "@/utils/message";
import { scrollToFirstError } from "@/hooks/useFormScrollToError";
import ApproverPicker from "../../components/ApproverPicker.vue";
import FlowFormField from "./FlowFormField.vue";
import {
  buildNodeAssignees,
  buildRules,
  buildValues,
  collectNodeAssignees,
  normalizeFormData
} from "../utils/startInstanceForm";
import { useStartInstanceFlows } from "../utils/useStartInstanceFlows";
import { useCcUserSearch } from "../utils/useCcUserSearch";

/**
 * 发起申请弹窗：选择启用中的流程 → 按 form_schema 渲染动态表单 → 提交。
 *
 * 流程选项与字典候选项由 useStartInstanceFlows 加载；动态表单值 / 审批人节点 /
 * 提交载荷的表单口径（空值形态、必填规则、数值归一）见 startInstanceForm；
 * 抄送人远程搜索见 useCcUserSearch。
 */

defineOptions({ name: "ApprovalInstanceStart" });

const props = defineProps<{
  /** 预填（「重新提交」场景）：预选流程 + 回填标题与表单内容 */
  initial?: {
    flow?: string;
    title?: string;
    formData?: Record<string, unknown>;
    /** 驳回重提的原实例 pk（随创建请求提交，用于追溯迭代链） */
    sourceInstance?: string;
  } | null;
}>();

const emit = defineEmits<{ submitted: [] }>();
const { t } = useI18n();

const submitting = ref(false);
const formRef = ref<FormInstance>();
const { loading, flows, dictOptions, loadDicts, loadFlows } =
  useStartInstanceFlows();
const { userOptions, userLoading, ensureUserOption, searchUsers } =
  useCcUserSearch();

const form = reactive<{
  flow: string;
  title: string;
  /** 动态表单值：按控件类型存标量 / 数组 / 布尔 / 行数组 */
  values: Record<string, unknown>;
  /** 发起人自选审批人：{节点 order: 用户名数组} */
  nodeAssignees: Record<string, string[]>;
  /** 发起时追加抄送人（用户名；与节点级抄送合并去重） */
  ccUsers: string[];
}>({
  flow: "",
  title: "",
  values: {},
  nodeAssignees: {},
  ccUsers: []
});

const currentFlow = computed(() =>
  flows.value.find(item => item.pk === form.flow)
);
const fields = computed(() => currentFlow.value?.form_schema ?? []);
const selectNodes = computed(() => currentFlow.value?.select_nodes ?? []);
const rules = computed(() => buildRules(fields.value, t));

/* ---------------- 字典选项（选项类控件的 dict 绑定） ---------------- */
watch(
  fields,
  rows => {
    void loadDicts(rows);
  },
  { immediate: true }
);

/** 切换流程：重建动态字段值（清空旧流程残留，避免误提交） */
function onFlowChange() {
  form.values = buildValues(fields.value);
  form.nodeAssignees = buildNodeAssignees(selectNodes.value);
  formRef.value?.clearValidate();
}

/** 预填（重新提交）：流程须仍可发起（available-flows 内），表单值按字段原样回填 */
function applyInitial() {
  const initial = props.initial;
  if (!initial?.flow) return;
  const flow = flows.value.find(item => item.pk === initial.flow);
  if (!flow) {
    message(t("systemApprovalInstance.flowUnavailable"), { type: "warning" });
    return;
  }
  form.flow = initial.flow;
  form.title = initial.title ?? "";
  form.values = buildValues(flow.form_schema ?? [], initial.formData);
  form.nodeAssignees = buildNodeAssignees(flow.select_nodes ?? []);
}

async function submit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) {
    // 长表单（动态字段多）校验失败时滚动到首个错误字段并聚焦
    scrollToFirstError(formRef.value);
    return;
  }
  const { missing, nodeAssignees } = collectNodeAssignees(
    selectNodes.value,
    form.nodeAssignees
  );
  if (missing) {
    message(
      t("systemApprovalInstance.selectApproverRequired", {
        name: missing.name
      }),
      { type: "error" }
    );
    return;
  }
  submitting.value = true;
  try {
    const res = await approvalInstanceApi.create({
      flow: form.flow,
      title: form.title,
      form_data: normalizeFormData(fields.value, form.values),
      // 发起人自选审批人（select 节点）：{"<order>": [username, ...]}
      node_assignees: nodeAssignees,
      // 抄送人：与流程节点级默认抄送合并（后端去重、不含申请人）
      cc_users: form.ccUsers,
      source_instance: props.initial?.sourceInstance
    });
    if (isSuccess(res)) {
      message(t("systemApprovalInstance.submitSuccess"), { type: "success" });
      emit("submitted");
      return;
    }
    // 200 + 业务码非 1000（未配置流程 / 校验拒绝等）：全局拦截器只处理 HTTP 层错误，
    // 业务失败必须显式提示
    message(String(res.detail || t("results.failed")), { type: "error" });
  } catch {
    // HTTP 层错误提示由拦截器统一处理
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  await loadFlows();
  applyInitial();
});
</script>
<template>
  <div>
    <!-- 单根包裹：ReDialog 会透传 change/close 监听器，fragment 根无法继承会告警 -->
    <el-form
      ref="formRef"
      v-loading="loading"
      :model="form"
      :rules="rules"
      label-width="90px"
    >
      <el-form-item :label="t('systemApprovalInstance.formFlow')" prop="flow">
        <el-select
          v-model="form.flow"
          class="w-full"
          filterable
          :placeholder="t('systemApprovalInstance.flowPlaceholder')"
          @change="onFlowChange"
        >
          <el-option
            v-for="item in flows"
            :key="item.pk"
            :label="item.name"
            :value="item.pk"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('systemApprovalInstance.formTitle')" prop="title">
        <el-input
          v-model="form.title"
          class="w-full"
          maxlength="128"
          :placeholder="t('systemApprovalInstance.titlePlaceholder')"
        />
      </el-form-item>
      <!-- 抄送人：可选，留空则仅按流程节点配置的默认抄送 -->
      <el-form-item :label="t('approvalDiscussion.cc')">
        <el-select
          v-model="form.ccUsers"
          class="w-full"
          multiple
          filterable
          remote
          allow-create
          default-first-option
          reserve-keyword
          clearable
          :remote-method="searchUsers"
          :loading="userLoading"
          :placeholder="t('approvalDiscussion.ccPlaceholder')"
          @focus="form.ccUsers.forEach(ensureUserOption)"
        >
          <!-- 竞态守卫：搜索在 useCcUserSearch.searchUsers（createRequestSeqGuard） -->
          <el-option
            v-for="user in userOptions"
            :key="user.username"
            :label="user.label"
            :value="user.username"
          />
        </el-select>
      </el-form-item>
      <el-form-item
        v-for="field in fields"
        :key="field.key"
        :label="field.label ?? field.key"
        :prop="`values.${field.key}`"
        :required="field.required"
      >
        <FlowFormField
          :field="field"
          :model-value="form.values[field.key]"
          :dict-options="dictOptions[(field.dict ?? '').trim()]"
          @update:model-value="value => (form.values[field.key] = value)"
        />
      </el-form-item>
      <!-- 发起人自选审批人节点：发起时按节点逐个选择（候选池由流程定义约束） -->
      <el-form-item
        v-for="node in selectNodes"
        :key="`select-node-${node.order}`"
        :label="
          t('systemApprovalInstance.selectApproverLabel', { name: node.name })
        "
        required
      >
        <ApproverPicker
          :model-value="form.nodeAssignees[String(node.order)] ?? []"
          type="user"
          :fetcher="approvalFlowApi.candidateOptions"
          truncated-hint
          :placeholder="
            node.pool
              ? t('systemApprovalInstance.selectApproverPool', {
                  pool: node.pool
                })
              : t('systemApprovalInstance.selectApproverHint')
          "
          @update:model-value="
            value =>
              (form.nodeAssignees[String(node.order)] = Array.isArray(value)
                ? value.map(String)
                : [])
          "
        />
      </el-form-item>
    </el-form>
    <div class="flex justify-end mt-2">
      <el-button type="primary" :loading="submitting" @click="submit">
        {{ t("systemApprovalInstance.submit") }}
      </el-button>
    </div>
  </div>
</template>
