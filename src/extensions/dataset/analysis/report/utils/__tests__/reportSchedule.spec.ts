import { describe, expect, it } from "vitest";

import { formatScheduleTime, summarizeSchedule } from "../reportSchedule";
import type { ReportSchedulePlan } from "@/extensions/dataset/api/dataset/analysis";

const PLAN: ReportSchedulePlan = {
  mode: "frequency",
  cron_expression: "",
  frequency: "daily",
  send_time: "08:00",
  weekday: 0,
  month_day: 1,
  is_active: true,
  valid: true,
  next_run_at: "2026-12-14T08:00:00+08:00",
  last_run_at: "",
  last_status: "SUCCESS",
  channels: ["email", "dingtalk"],
  recipients_count: 1,
  im_recipients_count: 2
};

describe("formatScheduleTime", () => {
  it("带时区 ISO 转本地 YYYY-MM-DD HH:mm", () => {
    const formatted = formatScheduleTime("2026-12-14T08:00:00+08:00");
    // 展示串随运行环境时区解析：只断言形态与「解析自服务端时刻」
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(formatted.length).toBe(16);
  });

  it("空值与非法值返回空串（不猜时间）", () => {
    expect(formatScheduleTime("")).toBe("");
    expect(formatScheduleTime(null)).toBe("");
    expect(formatScheduleTime("not-a-time")).toBe("");
  });
});

describe("summarizeSchedule", () => {
  it("归一快照：有效标记 / 下次时刻 / 渠道与收件人总数", () => {
    const summary = summarizeSchedule(PLAN);

    expect(summary).not.toBeNull();
    expect(summary?.valid).toBe(true);
    expect(summary?.nextRunAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(summary?.channelCount).toBe(2);
    expect(summary?.recipientCount).toBe(3);
  });

  it("调度不可解析时保留 valid=false 且不给时刻", () => {
    const summary = summarizeSchedule({
      ...PLAN,
      valid: false,
      next_run_at: "",
      cron_expression: "not a cron",
      mode: "cron"
    });

    expect(summary?.valid).toBe(false);
    expect(summary?.nextRunAt).toBe("");
  });

  it("缺计划返回 null（读取失败不当成「无投递」）", () => {
    expect(summarizeSchedule(null)).toBeNull();
    expect(summarizeSchedule(undefined)).toBeNull();
  });
});
