import { computed, defineComponent } from "vue";
import { useI18n } from "vue-i18n";

import Fullscreen from "~icons/ri/fullscreen-fill";
import ExitFullscreen from "~icons/ri/fullscreen-exit-fill";
import ExpandIcon from "@/assets/table-bar/expand.svg?component";
import RefreshIcon from "@/assets/table-bar/refresh.svg?component";

import { buildRenderClass, createRefreshState, tableBarProps } from "./utils";
import { useTablePrefs } from "./useTablePrefs";
import DensityDropdown from "./dropdown";
import { useTableBarColumns } from "./useTableBarColumns";
import { useToolbarToggles } from "./useToolbarToggles";
import ColumnSettingsPopover from "./ColumnSettingsPopover";
import TableBarIcon from "./TableBarIcon";

/**
 * 表格工具栏（配合 @pureadmin/table）：标题、扩展按钮、展开 / 刷新 / 密度 /
 * 列设置 / 全屏，以及承载表格的默认插槽。
 *
 * 只做装配与布局：列状态与偏好在 useTableBarColumns，展开 / 全屏在
 * useToolbarToggles，密度下拉在 dropdown，列设置弹层与其拖拽排序在
 * ColumnSettingsPopover。
 */
export default defineComponent({
  name: "PureTableBar",
  props: tableBarProps,
  emits: ["refresh", "fullscreen", "change"],
  setup(props, { emit, slots, attrs }) {
    const { t } = useI18n();
    const tablePrefs = useTablePrefs();
    const hasDefaultSlot = () => Boolean(slots?.default);

    const { isExpandAll, isFullscreen, onExpand, onFullscreen } =
      useToolbarToggles({
        tableRef: () => props.tableRef,
        initialExpandAll: () => props.isExpandAll,
        emitFullscreen: value => emit("fullscreen", value)
      });
    const renderClass = computed(() => buildRenderClass(isFullscreen.value));

    const { size, dynamicColumns, setSize, settings } = useTableBarColumns({
      columns: () => props.columns,
      tablePrefs,
      renderClass: () => renderClass.value,
      hasDefaultSlot,
      emitChange: payload => emit("change", payload)
    });

    /** 刷新 loading：优先跟随父级回传的请求状态，缺省时 500ms 兜底 */
    const { loading, onReFresh } = createRefreshState(
      computed(() => props.refreshLoading),
      () => emit("refresh")
    );

    /** 展开图标仅在传入树形表格实例（且带 size）时出现 */
    const expandable = computed(() => Boolean(props.tableRef?.size));

    return () => (
      <>
        <div
          {...attrs}
          class={[attrs.class, slots?.default ? renderClass.value : ""]}
        >
          <div class="flex-bc w-full h-13.5 px-6">
            {slots?.title ? (
              slots.title()
            ) : (
              <p class="font-semibold truncate">{props.title}</p>
            )}
            <div class="flex-ac">
              {slots?.buttons ? (
                <div class="flex mr-4" data-testid="table-bar-buttons">
                  {slots.buttons()}
                </div>
              ) : null}
              {expandable.value ? (
                <TableBarIcon
                  icon={ExpandIcon}
                  label={t(
                    isExpandAll.value ? "tableBar.fold" : "tableBar.unfold"
                  )}
                  style={{
                    transform: isExpandAll.value ? "none" : "rotate(-90deg)"
                  }}
                  onClick={onExpand}
                />
              ) : null}
              <TableBarIcon
                icon={RefreshIcon}
                label={t("tableBar.refresh")}
                spin={loading.value}
                onClick={() => onReFresh()}
              />
              {/* 密度选中后由列状态 hook 写 size、同步父组件并持久化 */}
              <DensityDropdown size={size} onSizeChange={setSize} />

              <ColumnSettingsPopover controller={settings} />

              <TableBarIcon
                icon={isFullscreen.value ? ExitFullscreen : Fullscreen}
                label={t(
                  isFullscreen.value
                    ? "tableBar.exitFullscreen"
                    : "tableBar.fullscreen"
                )}
                onClick={onFullscreen}
              />
            </div>
          </div>
          {slots?.default &&
            slots?.default({
              size: size.value,
              dynamicColumns: dynamicColumns.value
            })}
        </div>
      </>
    );
  }
});
