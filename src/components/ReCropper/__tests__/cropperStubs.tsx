import {
  h,
  type DirectiveBinding,
  type ObjectDirective,
  type SetupContext,
  type VNode
} from "vue";
import type { PropType } from "vue";

/**
 * ReCropper 挂载夹具的替身组件与指令，经 cropperMocks 顶替真实依赖。
 * 根节点带 `data-icon` / `data-stub` 标记，便于断言工具栏结构。
 */

type TippyValue = string | { content?: string; placement?: string };

const writeTippy = (el: HTMLElement, binding: DirectiveBinding<TippyValue>) => {
  el.dataset.tippy =
    typeof binding.value === "string"
      ? binding.value
      : (binding.value?.content ?? "");
  el.dataset.placement =
    typeof binding.value === "object" ? (binding.value?.placement ?? "") : "";
};

/** v-tippy 替身：提示文案写到 data-tippy，供断言可访问提示 */
export const tippyDirective: ObjectDirective<HTMLElement, TippyValue> = {
  mounted: writeTippy,
  updated: writeTippy
};

/** 上传：渲染触发区插槽，before-upload 经 prop 交由用例调用 */
export const StubUpload = defineStub({
  name: "ElUpload",
  props: {
    accept: { type: String, default: undefined },
    showFileList: { type: Boolean, default: true },
    beforeUpload: {
      type: Function as PropType<(file: File) => unknown>,
      default: undefined
    }
  },
  render(props, slot) {
    return h(
      "div",
      {
        class: "el-upload",
        "data-stub": "upload",
        "data-accept": String(props.accept ?? ""),
        "data-show-file-list": String(props.showFileList)
      },
      slot()
    );
  }
});

/** 工具栏图标：以 data-icon 标识，属性（class / aria / 事件）透传到根节点 */
const icon = (name: string) =>
  defineStub({
    name: "StubCropperIcon",
    render: () => h("i", { "data-icon": name })
  });

/** src/svg 的同名导出替身 */
export const cropperIconStubs = {
  Upload: icon("upload"),
  DownloadIcon: icon("download"),
  ChangeIcon: icon("change"),
  Reload: icon("reload"),
  ArrowUp: icon("arrow-up"),
  ArrowDown: icon("arrow-down"),
  ArrowLeft: icon("arrow-left"),
  ArrowRight: icon("arrow-right"),
  ArrowH: icon("arrow-h"),
  ArrowV: icon("arrow-v"),
  RotateLeft: icon("rotate-left"),
  RotateRight: icon("rotate-right"),
  SearchPlus: icon("search-plus"),
  SearchMinus: icon("search-minus")
};

type StubDefinition = {
  name: string;
  props?: Record<string, unknown>;
  render: (props: Record<string, unknown>, slot: () => VNode[]) => VNode;
};

/** 属性透传的组件替身（插槽内容原样渲染在根节点内） */
function defineStub(definition: StubDefinition) {
  return {
    name: definition.name,
    props: definition.props,
    setup(props: Record<string, unknown>, { slots }: SetupContext) {
      return () => definition.render(props, () => slots.default?.() ?? []);
    }
  };
}
