import {
  formatPageColumns,
  type PageTableColumn
} from "@/components/RePlusPage";

/**
 * 定时任务列表列宽档位（px）。
 *
 * 背景：任务名称 / 任务路径是行与行之间的主要区分信息，默认 120px 在
 * 1440 视口下两列同步截断成 `approval.tas…`，无法快速定位任务；而
 * 「单次执行 / 累计执行次数 / 变更时间」等辅助列同样占 120px 以上。
 * 本表列多、横向滚动本就存在（操作列 6 个按钮不折叠，见
 * useTaskRowActions 的说明），因此把宽度预算向识别列倾斜：
 * - 识别列调宽：任务名称 220 / 任务路径 180 / cron 表达式 170（都带
 *   showOverflowTooltip，悬停可看全文）；
 * - 时间列保持一行完整（在 datetime 渲染器默认 width=180 上收窄，
 *   19 字符时间串 + 单元格内边距实测约 165px）；
 * - 低价值列（单次执行 / 累计执行次数 / 间隔调度 / 主键）收窄。
 */
const COLUMN_WIDTHS: Record<string, { minWidth?: number; width?: number }> = {
  pk: { minWidth: 60 },
  name: { minWidth: 220 },
  // 布尔列渲染器写固定 width=120（renderers-form 的 radio 档），覆盖 width 才生效
  enabled: { width: 100 },
  task: { minWidth: 180 },
  crontab: { minWidth: 170 },
  interval: { minWidth: 110 },
  one_off: { width: 90 },
  last_run_at: { width: 165 },
  total_run_count: { minWidth: 90 },
  date_changed: { width: 165 },
  description: { minWidth: 140 }
};

/** 按列宽档位改写定时任务列表列（未登记的列原样保留） */
export function applyTaskColumnWidths(
  columns: PageTableColumn[]
): PageTableColumn[] {
  return formatPageColumns(
    columns,
    Object.fromEntries(
      Object.entries(COLUMN_WIDTHS).map(([key, size]) => [
        key,
        (column: PageTableColumn) => {
          if (size.minWidth !== undefined) column["minWidth"] = size.minWidth;
          if (size.width !== undefined) column["width"] = size.width;
        }
      ])
    )
  );
}
