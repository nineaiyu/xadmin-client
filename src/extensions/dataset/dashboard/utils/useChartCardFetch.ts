import { ref, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { normalizeError } from "@/utils/apiError";
import type {
  AggregateResult,
  DashboardCard,
  ExecuteResult
} from "@/extensions/dataset/api/dataset/datasets";
import { requestCardData, type CardRequestFilter } from "./chartCardRequest";

/**
 * 卡片取数入口（自 ChartCard 拆分）：请求序号竞态守卫 + 加载态包裹，
 * HTTP 重拉与 WS 推送帧注入共用同一序号（早发晚到的响应不得覆盖更新的数据）。
 */
export function useChartCardFetch(deps: {
  /** 当前卡片配置（父级不可变替换） */
  card: () => DashboardCard;
  /** 请求级联动过滤（非空时本次取数带 filters） */
  filters: () => CardRequestFilter[] | undefined;
  total: Ref<number>;
  /** 失败原因：图表/数字区域改为可读提示 + 重试（业务码非 1000 与网络异常统一收敛） */
  errorMsg: Ref<string>;
  renderAggregate: (result: AggregateResult) => Promise<void>;
  runWithLoading: <T>(task: () => Promise<T>) => Promise<T>;
}) {
  const { t } = useI18n();
  /** 联动过滤期间的静默重拉计数：仅显示轻量指示，不闪整卡骨架 */
  const refreshingCount = ref(0);
  /** 数据加载请求序号：竞态防护（自动刷新 / 手动刷新 / 草稿变动并发时丢弃过期响应） */
  let loadSeq = 0;

  /**
   * 取数核心（不含 loading 包裹）：失败就地转可读错误态（errorMsg），不外抛。
   * 与 ``loadData`` 分离是为了让「实时推送期间的静默重拉」复用同一取数与竞态守卫，
   * 又不闪加载骨架。
   */
  const fetchData = async () => {
    // 请求序号：自动刷新（10s 档）与手动刷新 / 编辑草稿变动 / 推送帧竞态时，
    // 丢弃过期响应，防旧数据后到覆盖新数据或把已恢复的错误态又打成错误
    const seq = ++loadSeq;
    /** 本次请求是否仍是最新（过期响应直接丢弃，不触碰共享状态） */
    const fresh = () => seq === loadSeq;
    deps.errorMsg.value = "";
    try {
      const res = await requestCardData(deps.card(), deps.filters());
      if (!fresh()) return;
      if (res.kind === "total") {
        deps.total.value = res.total;
        return;
      }
      if (res.kind === "error") {
        // 200 + 业务码非 1000（字段权限/数值字段校验等）：显式提示，避免图表空白无解释
        deps.errorMsg.value = String(res.detail ?? t("dashboard.loadFailed"));
        return;
      }
      await deps.renderAggregate(res.result);
    } catch (error) {
      if (!fresh()) return;
      deps.errorMsg.value =
        normalizeError(error).detail || String(t("dashboard.loadFailed"));
    }
  };

  /**
   * 卡片加载：首次挂载 / 手动刷新 / 重试入口（整卡闪骨架）。
   * `silent` 只给自动刷新 / 轮询这类无需用户等待的路径——与实时推送帧的免拉直渲
   * 同一观感，避免每个刷新周期都把卡片闪成骨架。
   */
  const loadData = (options?: { silent?: boolean }) =>
    options?.silent ? fetchData() : deps.runWithLoading(fetchData);

  /**
   * 注入服务端聚合帧数据（screen_data），免拉直渲——投屏页 WS 推送通道用。
   * kind=execute 渲染数字；kind=aggregate 渲染图表；带 detail（服务端单卡失败进
   * errors，与 HTTP 业务码非 1000 同语义）时显示可读错误。数据非本卡时由调用方过滤。
   */
  const applyData = async (entry: {
    kind?: string;
    data?: unknown;
    detail?: string;
  }) => {
    if (typeof entry?.detail === "string" && entry.detail) {
      deps.errorMsg.value = entry.detail;
      return;
    }
    if (deps.filters()?.length) {
      // 联动过滤生效期间：推送帧由服务端按卡片定义聚合，载荷不含请求级 filters，
      // 直接落盘会把已过滤的结果覆盖成全量（chip 还在、数据已错）。此处丢弃帧，
      // 按当前 filters 静默重拉——与 HTTP 路径同一取数口径，服务端再校验一次。
      refreshingCount.value += 1;
      void fetchData().finally(() => {
        refreshingCount.value = Math.max(0, refreshingCount.value - 1);
      });
      return;
    }
    // 推送帧与在途 HTTP 请求互斥：先作废在途序号，避免早发晚到的响应覆盖更新的帧
    loadSeq++;
    deps.errorMsg.value = "";
    if (deps.card().chart_type === "metric" && entry.kind === "aggregate") {
      // 服务端对 metric 卡统一走聚合（count 也是单桶 Total 帧），取首值渲染大数字
      deps.total.value = Number(
        (entry.data as AggregateResult)?.series?.[0]?.value ?? 0
      );
      return;
    }
    if (entry.kind === "execute") {
      deps.total.value = Number((entry.data as ExecuteResult)?.total ?? 0);
      return;
    }
    await deps.renderAggregate(entry.data as AggregateResult);
  };

  return { refreshingCount, loadData, applyData };
}
