import { isSuccess } from "@/api/types";
import {
  reportSchedulePreview,
  type ReportSchedulePlan
} from "@/extensions/dataset/api/dataset/analysis";

/**
 * 报表投递计划的展示层数据准备（纯逻辑，便于单测）。
 *
 * 服务端快照已经是「可直接展示」的口径（`valid` / `next_run_at` / 渠道与收件人数），
 * 这里只做归一与兜底：读取失败返回 null、时间统一成 `YYYY-MM-DD HH:mm`、计数合并成
 * 展示用的收件人总数。真正的投递判定在服务端（`dataset/utils/report_schedule.py`），
 * 前端不复制阈值或 cron 语义。
 */

export type ReportScheduleSummary = {
  /** 调度配置可解析（false = 该报表不会投递，需要在管理端提示） */
  valid: boolean;
  /** 下次投递时刻（本地时间 `YYYY-MM-DD HH:mm`；无有效计划时为空串） */
  nextRunAt: string;
  /** 投递渠道数（含邮件） */
  channelCount: number;
  /** 收件人总数（邮件 + IM） */
  recipientCount: number;
};

/** ISO / 带时区时间戳 → `YYYY-MM-DD HH:mm`；不可解析返回空串（不猜时间） */
export function formatScheduleTime(value?: string | null): string {
  const text = String(value || "").trim();
  if (!text) return "";
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** 快照 → 摘要；缺计划（读取失败 / 无权限）返回 null */
export function summarizeSchedule(
  plan?: ReportSchedulePlan | null
): ReportScheduleSummary | null {
  if (!plan) return null;
  return {
    valid: Boolean(plan.valid),
    nextRunAt: formatScheduleTime(plan.next_run_at),
    channelCount: (plan.channels ?? []).length,
    recipientCount:
      (plan.recipients_count ?? 0) + (plan.im_recipients_count ?? 0)
  };
}

/** 读取报表投递计划并归一；失败返回 null（不抛错，调用方按「无计划」处理） */
export async function loadReportSchedule(
  pk: string | number
): Promise<ReportScheduleSummary | null> {
  const res = await reportSchedulePreview(pk).catch(() => null);
  if (!res || !isSuccess(res)) return null;
  return summarizeSchedule(res.data);
}
