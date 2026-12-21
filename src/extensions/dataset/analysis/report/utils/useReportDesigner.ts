import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { useDesignerGuard } from "@/hooks/useDesignerGuard";
import { useSaveShortcut } from "@/hooks/useSaveShortcut";
import { hasAuth } from "@/router/utils";
import type {
  ReportDesign,
  ReportItem
} from "@/extensions/dataset/api/dataset/analysis";
import type { DatasetItem } from "@/extensions/dataset/api/dataset/datasets";
import { REPORT_TABLE_LIMIT, designColumns, designTableLimit } from "./design";
import { useDesignMutations } from "./useDesignMutations";
import { useReportBootstrap } from "./useReportBootstrap";
import { useReportPersistence } from "./useReportPersistence";

/**
 * 报表设计器的设计态状态与页面动作（自 designer.vue 抽出，行数门禁）。
 *
 * 装载时序见 useReportBootstrap，落库与「立即运行」见 useReportPersistence，
 * 组件卡句柄见 useReportDesignerCards，历史版本见 useReportVersions。
 */
export function useReportDesigner() {
  const router = useRouter();
  const { t } = useI18n();
  const canRun = hasAuth("run:DataReport");
  const canEditDesign = hasAuth("partialUpdate:DataReport");

  const report = ref<ReportItem | null>(null);
  const dataset = ref<DatasetItem | null>(null);
  /** 数据集不可见/已删除：进入显式空态（报表绑定的数据集对当前用户无可见行） */
  const datasetMissing = ref(false);
  const design = ref<ReportDesign>({
    columns: [],
    table_limit: REPORT_TABLE_LIMIT.default,
    components: []
  });
  const selectedId = ref("");
  const preview = ref(false);
  const saving = ref(false);
  const dirty = ref(false);
  const loading = ref(true);

  /** 只读态：非创建者记录后端会拒绝一切写入（含「立即运行」），前端进入即置只读，
   *  属 UX 层守卫——写权威始终在后端，详情接口未返回 is_owner 时按可编辑放行 */
  const readonly = computed(
    () => !canEditDesign || report.value?.is_owner === false
  );
  /** 保存/运行禁用态的悬浮说明：数据集不可见优先于只读提示 */
  const disabledTitle = computed(() =>
    datasetMissing.value
      ? t("dataReport.datasetUnavailable")
      : readonly.value
        ? t("dataReport.readonlyHint")
        : undefined
  );

  /* 设计变更（模板 / 明细列 / 行数上限 / 组件增删改排复）：独立 composable（控制页面体积） */
  const mutations = useDesignMutations({
    design,
    selectedId,
    dataset,
    markDirty: () => {
      dirty.value = true;
    },
    t
  });
  const { components } = mutations;
  /** 明细列：空 = 全部列（勾选态按解析后的列展示） */
  const columns = computed(() => designColumns(design.value, dataset.value));
  const tableLimit = computed(() => designTableLimit(design.value));
  const selected = computed(() =>
    components.value.find(item => item.id === selectedId.value)
  );

  /** 装载时序（进场校验 / 详情与数据集清单 / design 回填，见 useReportBootstrap.ts） */
  useReportBootstrap({ t, report, dataset, datasetMissing, design, loading });
  /** 保存 / 立即运行（校验与落库口径见 useReportPersistence.ts） */
  const persistence = useReportPersistence({
    t,
    report,
    dataset,
    design,
    saving,
    dirty,
    readonly,
    datasetMissing,
    columns,
    components
  });

  /* 未保存守卫 / Ctrl-Cmd+S 保存（与大屏设计器共用 composable；页面守卫在 save 内收敛） */
  useDesignerGuard({ dirty, namespace: "dataReport" });
  useSaveShortcut(() => void persistence.save());
  const back = () => router.push("/analysis/report/index");

  return {
    canRun,
    report,
    dataset,
    datasetMissing,
    design,
    selectedId,
    preview,
    saving,
    dirty,
    loading,
    readonly,
    disabledTitle,
    columns,
    tableLimit,
    selected,
    back,
    ...mutations,
    ...persistence
  };
}
