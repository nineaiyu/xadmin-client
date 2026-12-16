<script lang="ts" setup>
import { computed, onMounted, ref } from "vue";

import {
  SystemMsgSubscriptionApi,
  type MsgBackendItem,
  type MsgSubscriptionCategory
} from "@/api/system/notifications";
import { isSuccess } from "@/api/types";
import { notificationActionVisibility } from "./notificationPermissions";
import { handleOperation, openDialogDrawer } from "@/components/RePlusPage";
import { dialogSize } from "@/components/ReDialog/size";
import { useI18n } from "vue-i18n";
import { mergeBackendChecks } from "./messageNotifications";
import SearchDialog from "./SearchDialog.vue";
import type { RecordType } from "plus-pro-components";
import { TABLE_HEADER_CELL_STYLE } from "@/utils/tableHeader";

/** el-table 行作用域类型（element-plus 的 DefaultRow 结构；模板侧按 RecordType 接收） */
type DefaultRow = RecordType;

defineOptions({
  name: "MessageNotifications"
});

interface NotificationsProps {
  api?: SystemMsgSubscriptionApi;
  auth?: {
    list: boolean;
    partialUpdate: boolean;
    backends: boolean;
    test?: boolean;
  };
  hasReceivers?: boolean;
  hasOperations?: boolean;
}

const props = withDefaults(defineProps<NotificationsProps>(), {
  api: undefined,
  auth: () => ({
    list: false,
    partialUpdate: false,
    backends: false,
    test: false
  }),
  hasReceivers: false,
  hasOperations: false
});

/** 表格订阅行（接口分类数据格式化后用于表格展示） */
type SubscriptionItem = {
  pk: string;
  value: string;
  receivers: { pk: number | string; label: string }[];
  receiveBackends: Record<string, boolean>;
};

/** 表格分类行（children 为订阅行） */
type SubscriptionCategory = {
  pk: string;
  value: string;
  children?: SubscriptionItem[];
};

const { t } = useI18n();
const tableData = ref<SubscriptionCategory[]>([]);
const receiveBackends = ref<MsgBackendItem[]>([]);
const loading = ref(false);
/** 列表加载失败（业务码或网络）：给出可见失败态与重试，而不是一张空表 */
const loadFailed = ref(false);
const visibility = computed(() =>
  notificationActionVisibility(props.auth ?? {}, props.hasOperations)
);

const formatCategory = (subscriptions: MsgSubscriptionCategory[]) => {
  tableData.value = [];
  for (const category of subscriptions) {
    const subItems: SubscriptionItem[] = [];
    const item: SubscriptionCategory = {
      pk: category["category"],
      value: category["category_label"],
      children: subItems
    };

    for (const item of category["children"]) {
      // 停用渠道不在 backends 清单里，但历史订阅必须保留，
      // 否则下次勾选其它渠道时会被当作未订阅而静默清掉
      const backendsChecked = mergeBackendChecks(
        item["receive_backends"],
        receiveBackends.value.map(backend => backend.value)
      );

      const subItem: SubscriptionItem = {
        pk: item["message_type"],
        value: item["message_type_label"],
        receivers: item.receivers,
        receiveBackends: backendsChecked
      };
      subItems.push(subItem);
    }
    tableData.value.push(item);
  }
};

const getInitData = () => {
  if (props.auth.backends) {
    props.api
      ?.backends()
      .then(res => {
        // 200 + 业务码失败同样是失败：不能把 undefined 渠道清单当成功渲染
        if (isSuccess(res)) receiveBackends.value = res.data ?? [];
      })
      .catch(() => {
        // http 层已统一提示；渠道列缺失属于可见的降级态，这里收尾防止 unhandled rejection
      });
  }
  if (props.auth.list) {
    loading.value = true;
    loadFailed.value = false;
    props.api
      ?.list()
      .then(res => {
        // 200 信封里的业务失败（如字段权限/数据权限拒绝）必须走失败态，
        // 否则 formatCategory(undefined) 抛错、页面只剩空表且没有原因
        if (isSuccess(res)) {
          formatCategory(res.data ?? []);
        } else {
          loadFailed.value = true;
        }
      })
      .catch(() => {
        // http 层已统一提示，列表保持空态
        loadFailed.value = true;
      })
      .finally(() => {
        loading.value = false;
      });
  }
};

onMounted(() => {
  getInitData();
});

// 模板中 el-table 行作用域为 DefaultRow（Record<PropertyKey, any>），
// 三个行操作按该类型接收后再使用，避免与订阅行类型在模板侧冲突
const backendSnapshots = new Map<string, Record<string, boolean>>();
const backendWriteSeq = new Map<string, number>();
const onCheckReceiveBackend = (row: DefaultRow) => {
  const backends = [];
  for (const [name, checked] of Object.entries(row.receiveBackends)) {
    if (checked) {
      backends.push(name);
    }
  }
  const key = String(row.pk);
  if (!backendSnapshots.has(key)) {
    backendSnapshots.set(key, { ...row.receiveBackends });
  }
  const seq = (backendWriteSeq.get(key) ?? 0) + 1;
  backendWriteSeq.set(key, seq);
  const settle = () => {
    if (backendWriteSeq.get(key) === seq) {
      backendSnapshots.delete(key);
      backendWriteSeq.delete(key);
    }
  };
  const rollback = () => {
    if (backendWriteSeq.get(key) !== seq) return;
    const snapshot = backendSnapshots.get(key);
    if (snapshot) {
      for (const name of Object.keys(row.receiveBackends)) {
        row.receiveBackends[name] = snapshot[name] ?? false;
      }
    }
    settle();
  };
  handleOperation({
    t,
    apiReq: props.api?.partialUpdate(row.pk, {
      receive_backends: backends
    }),
    success: settle,
    failed: rollback,
    exception: rollback
  });
};

const handleSendTestMsg = (row: DefaultRow) => {
  handleOperation({
    t,
    apiReq: props.api?.testMsg({ message_type: row.pk })
  });
};

const handleSaveReceivers = (row: DefaultRow) => {
  openDialogDrawer({
    t,
    title: t("messageNotifications.editRecipientTitle", { title: row.value }),
    rawRow: {
      component: "SearchUser",
      data: row.receivers
    },
    dialogDrawerOptions: { width: dialogSize("md") },
    form: SearchDialog,
    saveCallback: ({ formData, done, closeLoading }) => {
      handleOperation({
        t,
        apiReq: props.api?.partialUpdate(row.pk, {
          users: formData.data.map((r: { pk: number | string }) => r.pk)
        }),
        success(res) {
          const data = res?.data;
          done();
          tableData.value.forEach(i => {
            for (const item of i.children ?? []) {
              if (item.pk === data?.message_type) {
                item.receivers = data?.receivers ?? item.receivers;
                break;
              }
            }
          });
        },
        requestEnd() {
          closeLoading();
        }
      });
    }
  });
};

/** 订阅行接收人标签（模板行作用域为 DefaultRow，内部按订阅行接收人数组收窄） */
const receiverLabels = (row: DefaultRow) => {
  const receivers = row.receivers as SubscriptionItem["receivers"];
  return receivers.map(item => item.label).join(", ");
};
</script>

<template>
  <div v-if="loadFailed" class="mb-2" data-testid="notifications-load-failed">
    <el-alert type="warning" :closable="false" show-icon>
      <template #title>
        <span>{{ t("setting.loadFailed") }}</span>
        <el-button link type="primary" class="ml-2" @click="getInitData">
          {{ t("buttons.reload") }}
        </el-button>
      </template>
    </el-alert>
  </div>
  <el-table
    v-loading="loading"
    :data="tableData"
    :stripe="true"
    default-expand-all
    row-key="pk"
    :header-cell-style="TABLE_HEADER_CELL_STYLE"
    :aria-label="t('tableA11y.dataTable')"
  >
    <el-table-column
      :label="t('messageNotifications.messageType')"
      min-width="200"
    >
      <template #default="{ row }">
        <span>{{ row.value }}</span>
      </template>
    </el-table-column>
    <el-table-column
      v-for="header in receiveBackends"
      :key="header.value"
      :label="header.label"
      width="80"
    >
      <template #default="{ row }">
        <span v-if="!row.children">
          <el-checkbox
            v-if="header.value !== 'site_msg'"
            v-model="row.receiveBackends[header.value]"
            :disabled="!auth.partialUpdate"
            :aria-label="
              t('messageNotifications.channelCheckbox', {
                type: row.value,
                channel: header.label
              })
            "
            @change="onCheckReceiveBackend(row)"
          />
          <el-checkbox
            v-else
            :disabled="true"
            :model-value="true"
            :aria-label="
              t('messageNotifications.channelCheckbox', {
                type: row.value,
                channel: header.label
              })
            "
          />
        </span>
      </template>
    </el-table-column>
    <el-table-column
      v-if="hasReceivers"
      :label="t('messageNotifications.receivers')"
      show-overflow-tooltip
    >
      <template #default="{ row }">
        <span v-if="!row.children">
          {{ receiverLabels(row) }}
        </span>
      </template>
    </el-table-column>
    <!-- 操作列：与列表页操作列同口径的链接按钮，同一行排布（宽度按两枚按钮的自然宽收住） -->
    <el-table-column
      v-if="visibility.column"
      :label="t('commonLabels.operation')"
      width="250"
    >
      <template v-slot="{ row }">
        <template v-if="!row.children">
          <div class="notification-actions">
            <!-- 发送测试：按订阅行真实下发一条测试消息（系统订阅发超管 / 个人订阅发自己） -->
            <el-button
              v-if="visibility.test"
              link
              type="primary"
              @click="handleSendTestMsg(row)"
            >
              {{ t("messageNotifications.sendTestMessage") }}
            </el-button>
            <el-button
              v-if="visibility.receivers"
              link
              type="primary"
              @click="handleSaveReceivers(row)"
            >
              {{ t("messageNotifications.editRecipient") }}
            </el-button>
          </div>
        </template>
      </template>
    </el-table-column>
  </el-table>
</template>

<style lang="scss" scoped>
/* 行内操作按钮同行排布：默认的块级间距会让两枚按钮各占一行、把行高撑到两倍 */
.notification-actions {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  justify-content: center;
}

.notification-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
