import { shallowRef } from "vue";
import {
  createOnlineOperationButtons,
  type OnlineButtonsOptions
} from "./onlineOperationButtons";
import { createOnlineTableBarButtons } from "./onlineTableBarButtons";

export type { OnlineButtonsOptions } from "./onlineOperationButtons";

/**
 * 在线会话页按钮装配（自 hook.tsx 抽出）：行内强制下线（按用户主键踢其全部
 * 会话）与工具栏批量下线（勾选行会话 pk，后端按用户去重）。
 * 按钮定义见 onlineOperationButtons / onlineTableBarButtons。
 */
export function createOnlineButtons(options: OnlineButtonsOptions) {
  return {
    operationButtonsProps: shallowRef(createOnlineOperationButtons(options)),
    tableBarButtonsProps: shallowRef(createOnlineTableBarButtons(options))
  };
}
