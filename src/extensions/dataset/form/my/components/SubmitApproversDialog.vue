<script lang="ts" setup>
import { reactive } from "vue";
import { useI18n } from "vue-i18n";
import { useDebounceFn } from "@vueuse/core";
import { createKeyedRequestSeqGuard } from "@/utils/requestSeq";
import {
  submissionApi,
  type FormUserOption
} from "@/extensions/dataset/api/dataset/dform";
import { message } from "@/utils/message";

/**
 * 提交草稿 / 驳回重提时的「发起人自选」审批人弹窗。
 *
 * 仅在绑定流程含 select 节点时打开：逐节点选择审批人（候选池由流程定义约束），
 * 候选走填报链路同源的 user-options 端点（普通填报人无需审批管理权限）。
 */
defineOptions({ name: "FormSubmitApproversDialog" });

type SelectNode = { order: number; name: string; pool?: string };

const props = defineProps<{ selectNodes: SelectNode[] }>();
const { t } = useI18n();

const assignees = reactive<Record<string, string[]>>({});
for (const node of props.selectNodes) {
  assignees[String(node.order)] = [];
}

const nodeOptions = reactive<Record<string, FormUserOption[]>>({});
const searchSeq = createKeyedRequestSeqGuard<string>();

const searchUsers = useDebounceFn((key: string, keyword: string) => {
  const value = (keyword ?? "").trim();
  const ticket = searchSeq.start(key);
  if (!value) {
    nodeOptions[key] = [];
    return;
  }
  submissionApi
    .userOptions({ keyword: value })
    .then(res => {
      if (!searchSeq.isLatest(key, ticket)) return;
      nodeOptions[key] = res?.data ?? [];
    })
    .catch(() => {
      if (!searchSeq.isLatest(key, ticket)) return;
      nodeOptions[key] = [];
    });
}, 300);

/** 已选用户并入候选（未搜索时也能回显已选人员） */
function ensureOption(key: string, username: string) {
  if (!username) return;
  const options = nodeOptions[key] ?? (nodeOptions[key] = []);
  if (!options.some(item => item.username === username)) {
    options.push({ pk: 0, username, nickname: username });
  }
}

function onChange(key: string, value: unknown) {
  assignees[key] = (Array.isArray(value) ? value : []).map(String);
}

/** 校验并返回 {节点 order: 用户名数组}；任一节点未选则提示并返回 null */
function getNodeAssignees(): Record<string, string[]> | null {
  const payload: Record<string, string[]> = {};
  for (const node of props.selectNodes) {
    const picked = assignees[String(node.order)] ?? [];
    if (!picked.length) {
      message(
        t("systemApprovalInstance.selectApproverRequired", { name: node.name }),
        { type: "warning" }
      );
      return null;
    }
    payload[String(node.order)] = picked;
  }
  return payload;
}

defineExpose({ getNodeAssignees });
</script>

<template>
  <div>
    <el-form label-width="130px">
      <el-form-item
        v-for="node in selectNodes"
        :key="node.order"
        :label="
          t('systemApprovalInstance.selectApproverLabel', { name: node.name })
        "
        required
      >
        <el-select
          :model-value="assignees[String(node.order)] ?? []"
          multiple
          filterable
          remote
          allow-create
          default-first-option
          reserve-keyword
          clearable
          :remote-method="
            (keyword: string) => searchUsers(`node-${node.order}`, keyword)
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
            (assignees[String(node.order)] ?? []).forEach(username =>
              ensureOption(`node-${node.order}`, username)
            )
          "
          @update:model-value="
            (value: unknown) => onChange(String(node.order), value)
          "
        >
          <el-option
            v-for="user in nodeOptions[`node-${node.order}`] ?? []"
            :key="user.username"
            :label="user.nickname || user.username"
            :value="user.username"
          />
        </el-select>
      </el-form-item>
    </el-form>
  </div>
</template>
