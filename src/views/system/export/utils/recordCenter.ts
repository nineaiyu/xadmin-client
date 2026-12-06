import { reactive, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { hasAuth, usePageAuth } from "@/router/utils";
import type { TaskCenterKind } from "@/api/task/task";
import { createRecordButtons, type RecordCenterApi } from "./recordButtons";
import { createRecordColumnsFormat } from "./recordColumns";
import { useRecordProgressPolling } from "./recordPolling";

export { normalizeProgress } from "./recordShared";

export interface RecordCenterOptions {
  /** i18n 前缀：systemExportRecord / systemImportRecord */
  localePrefix: string;
  /** 权限码组件名（页签无独立菜单，权限码挂下载中心菜单的组件名下） */
  componentName: string;
  /** 记录 API：exportRecordApi / importRecordApi */
  api: RecordCenterApi;
  /** 文件大小字段键：导出记录 filesize / 导入记录 report_filesize */
  sizeKey: "filesize" | "report_filesize";
  /**
   * 页面 RePlusPage 实例引用：轮询经它读取当前行数据并复用 handleGetData
   * （同一取数入口，搜索/分页参数不旁路）
   */
  tableRef?: Ref;
}

/**
 * 下载中心记录页签公共装配：状态/进度列渲染、下载与日志操作按钮。
 * 导出记录与导入记录的列表行为完全同构，唯一差异是 i18n 前缀、
 * 权限组件名、API 实例与文件大小字段——统一收口防止两侧样式漂移。
 *
 * 三块职责各自的实现见同目录：进度轮询 recordPolling、操作按钮 recordButtons、
 * 列渲染 recordColumns；行状态判定与进度归一化在 recordShared。
 */
export function useRecordCenter(options: RecordCenterOptions) {
  const { localePrefix, componentName, sizeKey, tableRef } = options;
  const api = reactive(options.api);
  const auth = usePageAuth(componentName, ["download", "log"]);
  const { t, te } = useI18n();
  /** 重跑走任务中心聚合端点：类型按当前记录页签推导 */
  const taskKind: TaskCenterKind =
    localePrefix === "systemImportRecord" ? "import" : "export";

  useRecordProgressPolling(tableRef);

  const operationButtonsProps = createRecordButtons({
    t,
    localePrefix,
    taskKind,
    canRerun: hasAuth("rerun:SystemTaskExecution"),
    auth,
    api,
    tableRef
  });
  const listColumnsFormat = createRecordColumnsFormat({
    t,
    te,
    localePrefix,
    sizeKey
  });

  return {
    api,
    auth,
    listColumnsFormat,
    operationButtonsProps
  };
}
