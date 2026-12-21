<script lang="ts" setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useDebounceFn } from "@vueuse/core";
import { createKeyedRequestSeqGuard } from "@/utils/requestSeq";
import { getDictItems, type DictItem } from "@/utils/dict";
import {
  submissionApi,
  type FillableFormItem,
  type FormField,
  type FormUserOption,
  type SubmissionItem
} from "@/extensions/dataset/api/dataset/dform";
import {
  evaluateLinkages,
  isFieldRequired,
  visibleFields
} from "../utils/linkage";
import {
  evaluateFormulaFields,
  formatFormulaValue
} from "@/extensions/dataset/form/utils/formulaEval";
import { useHiddenStash } from "../composables/useHiddenStash";
import SubmissionFieldControl from "./SubmissionFieldControl.vue";

/**
 * 动态填报表单（弹窗体系收敛到 ReDialog 的 content 组件形态）。
 *
 * 组件负责「动态字段渲染 + 表单数据」，提交与列表刷新由页面在 `beforeSure` 中处理；
 * 字段校验沿用后端口径（按 schema 校验），原实现同此约定。
 */
defineOptions({ name: "FormSubmissionForm" });

const props = defineProps<{
  /** 表单定义（决定动态字段） */
  form: FillableFormItem;
  /** 编辑既有提交（null / 缺省 = 新建填报） */
  submission?: SubmissionItem | null;
}>();

const { t } = useI18n();
const isEdit = !!props.submission;

const schemaFields = computed<FormField[]>(
  () => props.form?.schema?.fields ?? []
);

// 编辑既有提交：按当前 schema 裁剪历史键——schema 演进（字段删除/改名）
// 后旧 data 的已删字段键渲染不出、用户无法清理，不裁剪会随载荷提交被后端拒绝
const knownFieldKeys = new Set(schemaFields.value.map(field => field.key));
const initialData = props.submission
  ? JSON.parse(JSON.stringify(props.submission.data ?? {}))
  : {};

const formData = reactive<Record<string, unknown>>(
  Object.fromEntries(
    Object.entries(initialData).filter(([key]) => knownFieldKeys.has(key))
  )
);

/** 联动：按当前填写内容求值（隐藏字段不渲染、必填动态覆盖） */
const controls = computed(() =>
  evaluateLinkages(
    schemaFields.value,
    props.form?.schema?.linkages,
    formData as Record<string, unknown>
  )
);
const shownFields = computed(() =>
  visibleFields(schemaFields.value, controls.value)
);
const requiredOf = (field: FormField) => isFieldRequired(field, controls.value);

// 被联动隐藏的字段暂存取值：提交载荷仍不含隐藏值，但切回显示时恢复用户输入
useHiddenStash(controls, formData as Record<string, unknown>);

// 明细子表行数组在渲染前初始化（渲染路径只读，不在渲染期写 formData）：
// 被联动隐藏又恢复的字段其行数组可能被清理，新增行时按需重建后写回
for (const field of schemaFields.value) {
  if (field.type === "table" && !Array.isArray(formData[field.key])) {
    formData[field.key] = [];
  }
}

/** 明细子表行数组（只读视图：不存在时返回临时空数组，不写入 formData） */
const rowsOf = (field: FormField): Record<string, unknown>[] => {
  const rows = formData[field.key];
  return Array.isArray(rows) ? rows : [];
};

const addRow = (field: FormField) => {
  const row: Record<string, unknown> = {};
  for (const column of field.columns ?? []) row[column.key] = "";
  const rows = rowsOf(field);
  rows.push(row);
  formData[field.key] = rows;
};

const removeRow = (field: FormField, index: number) => {
  const rows = rowsOf(field);
  rows.splice(index, 1);
  formData[field.key] = rows;
};

/** 选人控件候选缓存：key → 候选列表（远程搜索与编辑回显共用） */
const userOptionCache = reactive<Record<string, FormUserOption[]>>({});
const userOptionsOf = (field: FormField) => userOptionCache[field.key] ?? [];
/** 选人搜索请求序号（按字段键隔离）：同一表单多个选人字段可并发搜索，
 * A 字段的新请求不作废 B 字段的在途响应；同键内仅最新一次可写（防抖只
 * 降低并发窗口、不消除网络乱序，见 utils/requestSeq） */
const userSearchSeq = createKeyedRequestSeqGuard<string>();
/** 选人远程搜索（300ms 防抖）：避免逐键打请求；空关键字立即清空候选 */
const searchUsers = useDebounceFn((field: FormField, keyword: string) => {
  const value = (keyword ?? "").trim();
  const ticket = userSearchSeq.start(field.key);
  if (!value) {
    userOptionCache[field.key] = [];
    return;
  }
  submissionApi
    .userOptions({ keyword: value })
    .then(res => {
      if (!userSearchSeq.isLatest(field.key, ticket)) return;
      userOptionCache[field.key] = res?.data ?? [];
    })
    .catch(() => {
      if (!userSearchSeq.isLatest(field.key, ticket)) return;
      userOptionCache[field.key] = [];
    });
}, 300);

/** 编辑既有提交：按主键批量回显已选用户（避免无边界的通讯录枚举） */
const loadPickedUsers = () => {
  for (const field of schemaFields.value) {
    if (field.type !== "user") continue;
    const raw = formData[field.key];
    const pks = (Array.isArray(raw) ? raw : [raw])
      .map(item => Number(item))
      .filter(item => Number.isInteger(item) && item > 0);
    if (!pks.length) continue;
    submissionApi
      .userOptions({ pks })
      .then(res => {
        userOptionCache[field.key] = res?.data ?? [];
      })
      .catch(() => undefined);
  }
};
onMounted(loadPickedUsers);

/** 平铺控件的字符串选项（select/radio/checkbox；忽略树形节点等非字符串项） */
const flatOptionsOf = (field: FormField): string[] =>
  (field.options ?? []).filter(
    (item): item is string => typeof item === "string"
  );

/** 数据字典字段的选项缓存：key → 字典项（label 展示 / value 提交） */
const dictItemCache = reactive<Record<string, DictItem[]>>({});

/** 选项型字段的 label/value 对：绑定字典时读字典项，否则内联选项（值即标签） */
const optionEntries = (
  field: FormField
): { label: string; value: string }[] => {
  if (field.dict) {
    return (dictItemCache[field.key] ?? []).map(item => ({
      label: item.label,
      value: String(item.value ?? "")
    }));
  }
  return flatOptionsOf(field).map(value => ({ label: value, value }));
};

/** 加载所有绑定字典字段的选项（字典接口已带缓存且对登录用户开放） */
const loadDictOptions = () => {
  for (const field of schemaFields.value) {
    if (!field.dict) continue;
    getDictItems(field.dict)
      .then(items => {
        dictItemCache[field.key] = items;
      })
      .catch(() => {
        // 字典项拉取失败：占位提示由 dictPlaceholder 按"字典为空"口径给出
        dictItemCache[field.key] = [];
      });
  }
};
onMounted(loadDictOptions);

/**
 * 公式字段计算值（只读派生：不写入 formData，避免被当作用户输入）。
 *
 * 与后端提交时的求值同口径（隐藏字段为 null）；服务端会在提交时按落库数据
 * 重算并覆盖，前端计算仅用于即时展示与载荷完整。
 */
const formulaValues = computed<Record<string, number | null>>(() => {
  if (!schemaFields.value.some(field => field.type === "formula")) return {};
  const hiddenKeys = new Set(
    Object.entries(controls.value)
      .filter(([, control]) => control.hidden)
      .map(([key]) => key)
  );
  return evaluateFormulaFields(
    schemaFields.value,
    formData as Record<string, unknown>,
    hiddenKeys
  );
});

const formatFormula = (field: FormField) =>
  formatFormulaValue(formulaValues.value[field.key], field.precision);

/* ---------------- 客户端必填预检（仅拦截必填为空，规则仍以服务端为准） ---------------- */
const requiredEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

/** 首个「必填但为空」的可见字段（行内 :error 定位展示），通过预检后清空 */
const missingFieldKey = ref("");

/**
 * 提交前的必填预检：按联动求值后的可见字段 + isFieldRequired 判定，
 * 返回首个缺失字段（label 供提示文案），全部已填返回 null。草稿保存不预检。
 */
const validateRequired = (): { key: string; label: string } | null => {
  missingFieldKey.value = "";
  for (const field of shownFields.value) {
    if (!requiredOf(field)) continue;
    if (requiredEmpty(formData[field.key])) {
      missingFieldKey.value = field.key;
      return { key: field.key, label: field.label };
    }
  }
  return null;
};

// 缺失字段的值被补上后即清除行内错误标记（再次提交会重新预检）
watch(
  () => (missingFieldKey.value ? formData[missingFieldKey.value] : undefined),
  () => {
    if (
      missingFieldKey.value &&
      !requiredEmpty(formData[missingFieldKey.value])
    ) {
      missingFieldKey.value = "";
    }
  }
);

/* ---------------- 发起人自选审批人（绑定流程的 select 节点） ---------------- */

const selectNodes = computed(() => props.form?.select_nodes ?? []);
/** 节点 order → 已选用户名数组 */
const nodeAssignees = reactive<Record<string, string[]>>({});
for (const node of selectNodes.value) nodeAssignees[String(node.order)] = [];

/** 节点选人候选缓存（远程搜索；与表单字段选人同源 user-options 端点） */
const nodeUserOptions = reactive<Record<string, FormUserOption[]>>({});
const nodeSearchSeq = createKeyedRequestSeqGuard<string>();

const searchNodeUsers = useDebounceFn((key: string, keyword: string) => {
  const value = (keyword ?? "").trim();
  const ticket = nodeSearchSeq.start(key);
  if (!value) {
    nodeUserOptions[key] = [];
    return;
  }
  submissionApi
    .userOptions({ keyword: value })
    .then(res => {
      if (!nodeSearchSeq.isLatest(key, ticket)) return;
      nodeUserOptions[key] = res?.data ?? [];
    })
    .catch(() => {
      if (!nodeSearchSeq.isLatest(key, ticket)) return;
      nodeUserOptions[key] = [];
    });
}, 300);

/** 已选用户并入候选（未搜索时也能回显已选人员；后端存用户名） */
function ensureNodeUserOption(key: string, username: string) {
  if (!username) return;
  const options =
    nodeUserOptions[key] ?? (nodeUserOptions[key] = [] as FormUserOption[]);
  if (!options.some(item => item.username === username)) {
    options.push({ pk: 0, username, nickname: username });
  }
}

function onNodeAssigneesChange(key: string, value: unknown) {
  nodeAssignees[key] = (Array.isArray(value) ? value : []).map(String);
}

/** 提交前预检：每个自选节点至少选择一名审批人（草稿保存不预检） */
function validateSelectNodes(): { name: string } | null {
  for (const node of selectNodes.value) {
    if (!(nodeAssignees[String(node.order)] ?? []).length) {
      return { name: node.name };
    }
  }
  return null;
}

/** 生成提交载荷（字段校验由后端按 schema 执行；公式值随载荷提交，服务端重算覆盖） */
const getPayload = () => {
  const payload: Record<string, unknown> = {
    form: props.form.pk,
    data: { ...formData, ...formulaValues.value }
  };
  if (selectNodes.value.length) {
    payload.node_assignees = Object.fromEntries(
      Object.entries(nodeAssignees).filter(([, users]) => users.length > 0)
    );
  }
  return payload;
};

defineExpose({ getPayload, validateRequired, validateSelectNodes });
</script>

<template>
  <div>
    <el-alert
      v-if="!isEdit && form?.approval_flow"
      type="info"
      :closable="false"
      class="mb-3"
      :title="t('dform.approvalFlowHint')"
    />
    <el-alert
      v-else-if="!isEdit && form?.approval_required"
      type="warning"
      :closable="false"
      class="mb-3"
      :title="t('dform.approvalHint')"
    />
    <el-form label-width="110px">
      <el-form-item
        v-for="field in shownFields"
        :key="field.key"
        :label="field.label"
        :required="requiredOf(field)"
        :error="missingFieldKey === field.key ? t('dform.requiredItemTip') : ''"
      >
        <SubmissionFieldControl
          :field="field"
          :model-value="formData[field.key]"
          :formula-text="formatFormula(field)"
          :user-options="userOptionsOf(field)"
          :option-entries="optionEntries(field)"
          :dict-empty="
            Boolean(field.dict && !(dictItemCache[field.key] ?? []).length)
          "
          :rows="rowsOf(field)"
          @update:model-value="
            (value: unknown) => (formData[field.key] = value)
          "
          @search-users="(keyword: string) => searchUsers(field, keyword)"
          @add-row="addRow(field)"
          @remove-row="(index: number) => removeRow(field, index)"
        />
      </el-form-item>
      <!-- 绑定流程的「发起人自选」节点：逐个节点选择审批人（候选池由流程定义约束） -->
      <el-form-item
        v-for="node in selectNodes"
        :key="`select-node-${node.order}`"
        :label="
          t('systemApprovalInstance.selectApproverLabel', { name: node.name })
        "
        required
      >
        <el-select
          :model-value="nodeAssignees[String(node.order)] ?? []"
          multiple
          filterable
          remote
          allow-create
          default-first-option
          reserve-keyword
          clearable
          :remote-method="
            (keyword: string) => searchNodeUsers(`node-${node.order}`, keyword)
          "
          :placeholder="
            node.pool
              ? t('systemApprovalInstance.selectApproverPool', {
                  pool: node.pool
                })
              : t('systemApprovalInstance.selectApproverHint')
          "
          class="w-full"
          @focus="
            (nodeAssignees[String(node.order)] ?? []).forEach(username =>
              ensureNodeUserOption(`node-${node.order}`, username)
            )
          "
          @update:model-value="
            (value: unknown) => onNodeAssigneesChange(String(node.order), value)
          "
        >
          <el-option
            v-for="user in nodeUserOptions[`node-${node.order}`] ?? []"
            :key="user.username"
            :label="user.nickname || user.username"
            :value="user.username"
          />
        </el-select>
      </el-form-item>
    </el-form>
  </div>
</template>
