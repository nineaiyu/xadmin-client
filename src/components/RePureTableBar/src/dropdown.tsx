import { computed, defineComponent, type PropType, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { useEpThemeStoreHook } from "@/store/modules/epTheme";
import CollapseIcon from "@/assets/table-bar/collapse.svg?component";
import { buildDropdownItemStyle, rendTippyProps } from "./utils";
import TableBarIcon from "./TableBarIcon";

/**
 * 表格密度下拉（触发图标 + 菜单）：选中项用主题色高亮，
 * 选中后回调宿主（由宿主写入 size 并同步父组件 / 持久化偏好）。
 */
export default defineComponent({
  name: "TableBarDensityDropdown",
  props: {
    /** 当前密度（宿主持有的响应式引用，用于高亮当前项） */
    size: { type: Object as PropType<Ref<string>>, required: true }
  },
  emits: ["sizeChange"],
  setup(props, { emit }) {
    const { t } = useI18n();
    const themeColor = computed(() => useEpThemeStoreHook().epThemeColor);
    const itemStyle = computed(() =>
      buildDropdownItemStyle(props.size, themeColor)
    );

    const selectSize = (event: MouseEvent, val: string) => {
      event.stopPropagation();
      emit("sizeChange", val);
    };

    /** el-dropdown 的 v-slots 形态 */
    const dropdown = {
      dropdown: () => (
        <el-dropdown-menu class="translation">
          <el-dropdown-item
            style={itemStyle.value("large")}
            onClick={event => selectSize(event, "large")}
          >
            {t("tableBar.loose")}
          </el-dropdown-item>
          <el-dropdown-item
            style={itemStyle.value("default")}
            onClick={event => selectSize(event, "default")}
          >
            {t("tableBar.default")}
          </el-dropdown-item>
          <el-dropdown-item
            style={itemStyle.value("small")}
            onClick={event => selectSize(event, "small")}
          >
            {t("tableBar.compact")}
          </el-dropdown-item>
        </el-dropdown-menu>
      )
    };

    return () => (
      <el-dropdown
        v-slots={dropdown}
        trigger="click"
        v-tippy={rendTippyProps(t("tableBar.density"))}
      >
        <TableBarIcon
          icon={CollapseIcon}
          label={t("tableBar.density")}
          trigger
        />
      </el-dropdown>
    );
  }
});
