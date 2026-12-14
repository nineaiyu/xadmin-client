<script lang="ts" setup>
import { isSuccess } from "@/api/types";
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  type FormInstance,
  type FormItemRule,
  type FormRules
} from "element-plus";
import {
  approvalFlowApi,
  approvalInstanceApi
} from "@/api/approval/approvalFlow";
import { searchUserApi } from "@/api/system/search";
import { getDictItems, type DictItem } from "@/utils/dict";
import { message } from "@/utils/message";
import { createRequestSeqGuard } from "@/utils/requestSeq";
import { scrollToFirstError } from "@/hooks/useFormScrollToError";
import ApproverPicker from "../../components/ApproverPicker.vue";
import FlowFormField from "./FlowFormField.vue";

/**
 * 发起申请弹窗：选择启用中的流程 → 按 form_schema 渲染动态表单 → 提交。
 *
 * 流程选项走 `available-flows` 轻量接口（申请人无需流程定义管理权限）；
 * 动态字段统一按字符串收集（number 类型在提交前转数值，与后端条件运算口径一致）。
 */

defineOptions({ name: "ApprovalInstanceStart" });

type FormField = {
  key: string;
  label?: string;
  type?: string;
  required?: boolean;
  options?: string[];
  dict?: string;
  placeholder?: string;
  max_length?: number;
  min?: number;
  max?: number;
  multiple?: boolean;
  columns?: Array<{ key: string; label: string; type: string }>;
};
/** 发起人自选审批人的节点（available-flows 下发） */
type SelectNode = { order: number; name: string; pool?: string };
type FlowOption = {
  pk: string;
  name: string;
  code: string;
  form_schema?: FormField[];
  select_nodes?: SelectNode[];
};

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

const loading = ref(false);
const submitting = ref(false);
const flows = ref<FlowOption[]>([]);
const formRef = ref<FormInstance>();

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

/* ---------------- 抄送人选择（用户名远程搜索，与流程设计器同口径） ---------------- */
const userOptions = ref<Array<{ username: string; label: string }>>([]);
const userLoading = ref(false);

/** 已选用户并入选项：未搜索时也能看到已选人员（后端只存用户名，无法反查昵称） */
function ensureUserOption(username: string) {
  if (!username) return;
  if (!userOptions.value.some(item => item.username === username)) {
    userOptions.value.push({ username, label: username });
  }
}

// 请求序号守卫：快速输入时旧响应后到不得覆盖新选项（防抖只降频不消乱序）
const userSearchSeq = createRequestSeqGuard();

async function searchUsers(query: string) {
  if (!query) return;
  const ticket = userSearchSeq.start();
  userLoading.value = true;
  try {
    // http 层失败已统一提示，归一为 null：搜索静默收尾即可
    const res = await searchUserApi
      .list({
        page: 1,
        size: 20,
        username: query
      })
      .catch(() => null);
    if (!userSearchSeq.isLatest(ticket)) return; // 过期响应：更新的搜索已发起
    if (res && isSuccess(res) && res.data) {
      const rows =
        (
          res.data as {
            results?: Array<{ username: string; nickname?: string }>;
          }
        ).results ?? [];
      const fetched = rows.map(user => ({
        username: user.username,
        label: user.nickname
          ? `${user.nickname}(${user.username})`
          : user.username
      }));
      const fetchedNames = new Set(fetched.map(item => item.username));
      userOptions.value = [
        ...fetched,
        ...userOptions.value.filter(item => !fetchedNames.has(item.username))
      ];
    }
  } finally {
    // 仅最新一次请求负责收口 loading：过期响应后到不得提前关掉新请求的加载态
    if (userSearchSeq.isLatest(ticket)) userLoading.value = false;
  }
}

const currentFlow = computed(() =>
  flows.value.find(item => item.pk === form.flow)
);
const fields = computed(() => currentFlow.value?.form_schema ?? []);
const selectNodes = computed(() => currentFlow.value?.select_nodes ?? []);

/* ---------------- 字典选项（选项类控件的 dict 绑定） ---------------- */
const dictOptions = reactive<Record<string, DictItem[]>>({});

async function loadDicts(rows: FormField[]) {
  for (const field of rows) {
    const code = (field.dict ?? "").trim();
    if (code && !dictOptions[code]) {
      // 字典拉取失败降级为空候选（选择器仍可手填其余字段），不让单条失败中断后续字段
      dictOptions[code] = await getDictItems(code).catch(() => []);
    }
  }
}

watch(
  fields,
  rows => {
    void loadDicts(rows);
  },
  { immediate: true }
);

/** 各控件的空值形态（切换流程/初始化时统一重建） */
function emptyValueFor(field: FormField): unknown {
  if (["checkbox", "daterange", "upload", "table"].includes(field.type ?? "")) {
    return [];
  }
  if (field.type === "switch") return false;
  if (field.type === "number") return undefined;
  if (field.type === "user") return field.multiple ? [] : "";
  return "";
}

const rules = computed<FormRules>(() => {
  const base: FormRules = {
    flow: [
      {
        required: true,
        message: t("systemApprovalInstance.flowRequired"),
        trigger: "change"
      }
    ],
    title: [
      {
        required: true,
        message: t("systemApprovalInstance.titleRequired"),
        trigger: "blur"
      }
    ]
  };
  fields.value.forEach(field => {
    const fieldRules: FormRules[string] = [];
    if (field.required && field.type !== "switch") {
      const rule: FormItemRule = {
        required: true,
        message: t("systemApprovalInstance.fieldRequired", {
          label: field.label ?? field.key
        }),
        trigger: "blur"
      };
      const arrayType =
        (field.type === "user" && field.multiple) ||
        ["checkbox", "daterange", "upload", "table"].includes(field.type ?? "");
      if (arrayType) rule.type = "array";
      fieldRules.push(rule);
    }
    // number 字段前置拦截非数值输入：Number("abc") 为 NaN，提交后端必 400
    if (field.type === "number") {
      fieldRules.push({
        validator: (
          _rule: unknown,
          value: unknown,
          callback: (_error?: Error) => void
        ) => {
          const raw = String(value ?? "").trim();
          if (raw !== "" && Number.isNaN(Number(raw))) {
            callback(
              new Error(
                t("systemApprovalInstance.numberInvalid", {
                  label: field.label ?? field.key
                })
              )
            );
            return;
          }
          callback();
        },
        trigger: "blur"
      });
    }
    if (fieldRules.length) {
      base[`values.${field.key}`] = fieldRules;
    }
  });
  return base;
});

/** 切换流程：重建动态字段值（清空旧流程残留，避免误提交） */
function onFlowChange() {
  const next: Record<string, unknown> = {};
  fields.value.forEach(field => {
    next[field.key] = emptyValueFor(field);
  });
  form.values = next;
  const assignees: Record<string, string[]> = {};
  selectNodes.value.forEach(node => {
    assignees[String(node.order)] = [];
  });
  form.nodeAssignees = assignees;
  formRef.value?.clearValidate();
}

/** 预填（重新提交）：流程须仍可发起（available-flows 内），表单值按字段原样回填为字符串 */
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
  const next: Record<string, unknown> = {};
  for (const field of flow.form_schema ?? []) {
    const raw = initial.formData?.[field.key];
    next[field.key] =
      raw === null || raw === undefined ? emptyValueFor(field) : raw;
  }
  form.values = next;
  const assignees: Record<string, string[]> = {};
  (flow.select_nodes ?? []).forEach(node => {
    assignees[String(node.order)] = [];
  });
  form.nodeAssignees = assignees;
}

async function loadFlows() {
  loading.value = true;
  try {
    // http 层失败已统一提示，归一为 null：流程列表保持空态
    const res = await approvalInstanceApi.availableFlows().catch(() => null);
    // DataListResult 的行类型为通用 RecordType：按本接口契约收窄为 FlowOption
    flows.value =
      res && Array.isArray(res.data) ? (res.data as FlowOption[]) : [];
    applyInitial();
  } finally {
    loading.value = false;
  }
}

async function submit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) {
    // 长表单（动态字段多）校验失败时滚动到首个错误字段并聚焦
    scrollToFirstError(formRef.value);
    return;
  }
  const nodeAssignees: Record<string, string[]> = {};
  for (const node of selectNodes.value) {
    const picked = form.nodeAssignees[String(node.order)] ?? [];
    if (!picked.length) {
      message(
        t("systemApprovalInstance.selectApproverRequired", { name: node.name }),
        { type: "error" }
      );
      return;
    }
    nodeAssignees[String(node.order)] = picked;
  }
  submitting.value = true;
  try {
    const formData: Record<string, unknown> = {};
    fields.value.forEach(field => {
      const raw = form.values[field.key];
      switch (field.type) {
        case "number":
          formData[field.key] =
            raw === "" || raw === null || raw === undefined
              ? null
              : Number(raw);
          break;
        case "checkbox":
        case "daterange":
        case "upload":
        case "table":
          formData[field.key] = Array.isArray(raw) ? raw : [];
          break;
        case "switch":
          formData[field.key] = !!raw;
          break;
        case "user":
          formData[field.key] = field.multiple
            ? Array.isArray(raw)
              ? raw
              : []
            : (raw ?? "");
          break;
        default:
          formData[field.key] = raw ?? "";
      }
    });
    const res = await approvalInstanceApi.create({
      flow: form.flow,
      title: form.title,
      form_data: formData,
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

onMounted(loadFlows);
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
          <!-- 竞态守卫：搜索在 useAssigneeCandidates.searchUsers（createRequestSeqGuard） -->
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
