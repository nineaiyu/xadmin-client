import { computed, defineComponent, type PropType } from "vue";
import { useI18n } from "vue-i18n";
import { $t, transformI18n } from "@/plugins/i18n";
import PinAngle from "~icons/bi/pin-angle";
import PinAngleFill from "~icons/bi/pin-angle-fill";
import DragIcon from "@/assets/table-bar/drag.svg?component";
import SettingIcon from "@/assets/table-bar/settings.svg?component";
import { TOP_CLASS, iconKeydown } from "./utils";
import TableBarIcon from "./TableBarIcon";
import { useColumnSort } from "./useColumnSort";
import type { ColumnSettingsController } from "./types";

type PinSide = "left" | "right";

/** 钉列图标：左 / 右共用；固定后高亮，提示与可访问名变为「取消固定」 */
const PinToggle = defineComponent({
  name: "TableBarPinToggle",
  props: {
    side: { type: String as PropType<PinSide>, required: true },
    pinned: { type: Boolean, default: false }
  },
  emits: ["toggle"],
  setup(props, { emit }) {
    const label = computed(() =>
      transformI18n(
        $t(
          props.pinned
            ? "tableBar.unpin"
            : props.side === "left"
              ? "tableBar.pinLeft"
              : "tableBar.pinRight"
        )
      )
    );
    return () => (
      <iconify-icon-offline
        class={[
          "ml-2",
          "size-4",
          "hover:text-primary",
          ...(props.side === "right" ? ["scale-x-[-1]"] : []),
          "cursor-pointer",
          props.pinned ? "text-primary" : ""
        ]}
        icon={props.pinned ? PinAngleFill : PinAngle}
        v-tippy={label.value}
        aria-label={label.value}
        aria-hidden={false}
        role="button"
        tabindex={0}
        onClick={() => emit("toggle")}
        onKeydown={iconKeydown(() => emit("toggle"))}
      />
    );
  }
});

/** 列设置面板中的一行：拖拽手柄、显隐勾选框、左 / 右固定 */
const ColumnRow = defineComponent({
  name: "TableBarColumnRow",
  props: {
    label: { type: String, required: true },
    controller: {
      type: Object as PropType<ColumnSettingsController>,
      required: true
    }
  },
  /** 拖拽手柄被悬停 / 按下 / 触摸：交由宿主初始化拖拽实例 */
  emits: ["drag"],
  setup(props, { emit }) {
    const onDrag = (event: { preventDefault: () => void }) =>
      emit("drag", event);
    return () => {
      const { label } = props;
      const controller = props.controller;
      const { fixed, left, right } = controller.isFixedColumn(label);
      return (
        <div class="flex items-center">
          <DragIcon
            class={[
              "drag-btn w-4 mr-2",
              fixed ? "cursor-no-drop!" : "cursor-grab!"
            ]}
            onMouseenter={onDrag}
            onMousedown={onDrag}
            onTouchstart={onDrag}
          />
          <el-checkbox
            label={label}
            value={label}
            onChange={value =>
              controller.handleCheckColumnListChange(value, label)
            }
          >
            <span
              title={transformI18n(label)}
              class="inline-block w-30 truncate hover:text-fg"
            >
              {transformI18n(label)}
            </span>
          </el-checkbox>
          <PinToggle
            side="left"
            pinned={left}
            onToggle={() =>
              controller.handleToggleColumnFixed(left ? false : "left", label)
            }
          />
          <PinToggle
            side="right"
            pinned={right}
            onToggle={() =>
              controller.handleToggleColumnFixed(right ? false : "right", label)
            }
          />
        </div>
      );
    };
  }
});

/**
 * 列设置弹层：列展示全选、重置，与逐列的拖拽手柄 / 显隐 / 左右固定。
 * 状态与处理函数由宿主的列状态 hook 提供（controller），本组件只做展示与接线。
 */
export default defineComponent({
  name: "ColumnSettingsPopover",
  props: {
    controller: {
      type: Object as PropType<ColumnSettingsController>,
      required: true
    }
  },
  setup(props) {
    const { t } = useI18n();
    // 控制器随宿主组件生命周期创建一次，不会替换
    const controller = props.controller;
    const { registerGroup, rowDrop } = useColumnSort({
      dynamicColumns: controller.dynamicColumns,
      persistPrefs: controller.persistPrefs
    });

    const reference = {
      reference: () => (
        <TableBarIcon
          icon={SettingIcon}
          label={t("tableBar.columnSettings")}
          trigger
        />
      )
    };

    return () => (
      <el-popover
        v-slots={reference}
        placement="bottom-start"
        popper-style={{ padding: 0 }}
        width="245"
        trigger="click"
      >
        <div class={[TOP_CLASS]}>
          <el-checkbox
            class="-mr-1!"
            label={t("tableBar.columnDisplay")}
            v-model={controller.checkAll.value}
            indeterminate={controller.isIndeterminate.value}
            onChange={value => controller.handleCheckAllChange(value)}
          />
          <el-button
            type="primary"
            link
            onClick={() => controller.resetToDefault()}
          >
            {t("buttons.reset")}
          </el-button>
        </div>

        <div class="pt-1.5 pl-2.75">
          <el-scrollbar max-height="36vh">
            <el-checkbox-group
              ref={registerGroup}
              modelValue={controller.checkedColumns.value}
              onChange={value => controller.handleCheckedColumnsChange(value)}
            >
              <el-space direction="vertical" alignment="flex-start" size={0}>
                {controller.checkColumnList.value.map((item, index) => (
                  <ColumnRow
                    key={index}
                    label={item}
                    controller={controller}
                    onDrag={rowDrop}
                  />
                ))}
              </el-space>
            </el-checkbox-group>
          </el-scrollbar>
        </div>
      </el-popover>
    );
  }
});
