import { shallowRef, type Ref } from "vue";
import type {
  OperationButtonsRow,
  OperationProps
} from "@/components/RePlusPage";
import { taskCenterApi, type TaskCenterKind } from "@/api/task/task";
import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { normalizeError } from "@/utils/apiError";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { openTaskLogDialog } from "@/components/ReTaskLogDialog/taskLogDialog";
import ArrowDown from "~icons/ri/arrow-down-line";
import FileList from "~icons/ri/file-list-3-line";
import { isRerunnable } from "./recordShared";

/** 记录 API 最小契约：exportRecordApi / importRecordApi 均实现 */
export interface RecordCenterApi {
  download: (pk: string | number) => Promise<unknown>;
}

/** 装配操作按钮所需的页面上下文 */
export interface RecordButtonsDeps {
  t: (key: string) => string;
  /** i18n 前缀：systemExportRecord / systemImportRecord */
  localePrefix: string;
  /** 重跑走任务中心聚合端点：类型按当前记录页签推导 */
  taskKind: TaskCenterKind;
  /** 任务重跑权限（rerun:SystemTaskExecution） */
  canRerun: boolean;
  /** 下载 / 日志按钮的权限位 */
  auth: { download: boolean; log: boolean };
  api: RecordCenterApi;
  /** 页面列表实例引用：重跑成功后经它刷新 */
  tableRef?: Ref;
}

/** 重跑按钮：只对可重跑的终态行显示；成功提示并刷新，被拒或异常都转成错误提示 */
function createRerunButton(deps: RecordButtonsDeps): OperationButtonsRow {
  const { t, taskKind, canRerun, tableRef } = deps;
  return {
    text: t("taskCenter.rerun"),
    code: "rerun",
    props: { type: "primary", link: true },
    show: row => canRerun && isRerunnable(row),
    onClick: async ({ row, loading }) => {
      loading.value = true;
      try {
        const res = await taskCenterApi
          .rerun(taskKind, String(row?.pk ?? row?.id ?? ""))
          .catch(normalizeError);
        if (isSuccess(res)) {
          message(t("taskCenter.rerunDone"), { type: "success" });
          tableRef?.value?.handleGetData?.();
        } else {
          message(String(res.detail || t("results.failed")), { type: "error" });
        }
      } finally {
        loading.value = false;
      }
    },
    index: 3
  };
}

/** 下载按钮：失败提示由 http 拦截器统一处理，这里显式 catch 避免未处理拒绝 */
function createDownloadButton(deps: RecordButtonsDeps): OperationButtonsRow {
  const { t, localePrefix, auth, api } = deps;
  return {
    text: t(`${localePrefix}.download`),
    code: "download",
    props: {
      type: "primary",
      icon: useRenderIcon(ArrowDown),
      link: true
    },
    onClick: async ({ row, loading }) => {
      // 大文件流下载可能持续数十秒：按钮转圈到下载结束（失败由拦截器 toast）
      loading.value = true;
      try {
        await api.download(row?.pk ?? row?.id);
      } catch {
        // 失败提示由 http 拦截器统一处理
      } finally {
        loading.value = false;
      }
    },
    show: auth.download,
    index: 4
  };
}

/** 日志按钮：复用任务执行日志弹窗（WS 增量消费） */
function createLogButton(deps: RecordButtonsDeps): OperationButtonsRow {
  const { t, localePrefix, auth } = deps;
  return {
    text: t(`${localePrefix}.log`),
    code: "log",
    props: {
      type: "info",
      icon: useRenderIcon(FileList),
      link: true
    },
    onClick: ({ row }) => {
      openTaskLogDialog(
        row?.pk ?? row?.id,
        `${row.name} ${t(`${localePrefix}.logTitle`)}`
      );
    },
    show: auth.log,
    index: 5
  };
}

/** 操作列按钮：重跑 / 下载 / 日志，排在列表默认操作之后 */
export function createRecordButtons(deps: RecordButtonsDeps) {
  return shallowRef<OperationProps>({
    showNumber: 4,
    width: 280,
    buttons: [
      createRerunButton(deps),
      createDownloadButton(deps),
      createLogButton(deps)
    ]
  });
}
