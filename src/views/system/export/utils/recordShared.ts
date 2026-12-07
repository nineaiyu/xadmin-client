import type { RecordType } from "plus-pro-components";
import type { StatusTagType } from "@/utils/dict";

/** 进行中的任务状态：存在这些状态的行时列表需要轮询驱动进度（其余为终态） */
const IN_FLIGHT_STATUSES = new Set(["RUNNING", "PENDING"]);

/** 可重跑的终态：失败 / 已撤销（重跑由任务中心统一白名单校验） */
const RERUNNABLE_STATUSES = new Set(["FAILURE", "FAILED", "REVOKED"]);

/**
 * 导入动作的 tag 类型兜底映射（字典项未配置 color 时使用）。
 * 键与后端 ImportRecord.Action 取值（小写 create/update）一致，未命中回退 info。
 */
export const ACTION_TAG_TYPE: Record<string, StatusTagType> = {
  create: "success",
  update: "primary"
};

/** 进度归一化：兼容 0~1 比值与 0~100 百分比两种后端口径 */
export function normalizeProgress(value: unknown): number {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num <= 0) return 0;
  // 仅 (0,1) 的小数按比值处理：整数 1 视为 1%（后端下发 0~100 整数）
  const percent = num > 0 && num < 1 ? num * 100 : num;
  return Math.min(100, Math.round(percent));
}

/** 行状态取值：兼容 { value } 形态与历史纯字符串，缺失为空串 */
export function statusOf(row: RecordType): string {
  return String(
    (row?.status as { value?: string } | undefined)?.value ?? row?.status ?? ""
  );
}

/** 行是否进行中（RUNNING / PENDING） */
export const isInProgress = (row: RecordType) =>
  IN_FLIGHT_STATUSES.has(statusOf(row));

/** 行是否为可重跑的终态（失败 / 已撤销） */
export const isRerunnable = (row: RecordType) =>
  RERUNNABLE_STATUSES.has(statusOf(row));
