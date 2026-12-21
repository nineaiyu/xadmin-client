import { ref, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { waitChartSized } from "@/utils/chart";
import type { UtilsEChartsOption } from "@pureadmin/utils";
import type {
  AggregateResult,
  DashboardCard
} from "@/extensions/dataset/api/dataset/datasets";
import type { EChartsLike } from "@/utils/imageExport";
import { useChartDrill } from "../components/useChartDrill";
import { useChartCardFetch } from "./useChartCardFetch";
import type { CardRequestFilter } from "./chartCardRequest";

/**
 * 卡片数据状态（自 ChartCard 拆分，行为不变）：聚合渲染 + 取数 / 推送帧注入。
 * 图表渲染与 HTTP 拉取、WS 注入共用同一路径，失败统一收敛为可读错误态。
 */
export function useChartCardData(deps: {
  /** 当前卡片配置（父级不可变替换） */
  card: () => DashboardCard;
  /** 请求级联动过滤（非空时本次取数带 filters） */
  filters: () => CardRequestFilter[] | undefined;
  buildOptions: (result: AggregateResult) => UtilsEChartsOption;
  resolveEl: () => HTMLElement | undefined;
  resize: () => void;
  setOptions: (option: UtilsEChartsOption) => void;
  getInstance: () => EChartsLike | null;
  theme: Ref<string>;
  drillable: () => boolean;
  emitDrill: (point: { name: string; raw?: unknown } | null) => void;
  runWithLoading: <T>(task: () => Promise<T>) => Promise<T>;
}) {
  const { t } = useI18n();
  const total = ref(0);
  const errorMsg = ref("");
  /** 最近一次聚合序列（下钻点击时按维度名反查 raw 原始值） */
  const lastSeries = ref<AggregateResult["series"]>([]);
  /** 图表点击下钻（实例重建后的重绑见 useChartDrill） */
  const { bindDrillClick } = useChartDrill({
    isDrillable: deps.drillable,
    getInstance: deps.getInstance,
    series: lastSeries,
    theme: deps.theme,
    emitDrill: deps.emitDrill
  });

  /** 渲染聚合数据（HTTP 拉取与 WS 注入共用同一渲染路径） */
  const renderAggregate = async (result: AggregateResult) => {
    if (await waitChartSized(deps.resolveEl)) {
      // 尺寸可能因卡片高度/宽度配置变化而与上次渲染不同，先重算再 set
      deps.resize();
      deps.setOptions(deps.buildOptions(result));
      lastSeries.value = result.series;
      bindDrillClick();
      return;
    }
    // 30 帧内仍拿不到非 0 尺寸（容器隐藏 / 布局未落定）：不再静默留白，
    // 落到与取数失败同一条可读兜底分支（带重试入口），尺寸恢复后点重试即可渲染
    errorMsg.value = String(t("dashboard.loadFailed"));
  };

  const { refreshingCount, loadData, applyData } = useChartCardFetch({
    card: deps.card,
    filters: deps.filters,
    total,
    errorMsg,
    renderAggregate,
    runWithLoading: deps.runWithLoading
  });

  return {
    total,
    errorMsg,
    refreshingCount,
    loadData,
    applyData,
    bindDrillClick
  };
}
