import "./circled.css";
import type Cropper from "cropperjs";
import type { CSSProperties, Ref } from "vue";
import {
  computed,
  defineComponent,
  onMounted,
  onUnmounted,
  ref,
  unref
} from "vue";
import { useResizeObserver } from "@pureadmin/utils";
import { useI18n } from "vue-i18n";
import { createContextMenuToolbar } from "./ContextMenuToolbar";
import { useContextMenu } from "./useContextMenu";
import { useCropperEngine } from "./useCropperEngine";
import { useCroppedOutput } from "./useCroppedOutput";
import { useImageSource } from "./useImageSource";
import { buildImageStyle, buildWrapperStyle, cropperProps } from "./utils";

/** 视图派生的输入：props 与透传属性的读取器 */
interface CropperViewSource {
  attrsClass: () => unknown;
  circled: () => boolean;
  height: () => string | number;
  imageStyle: () => CSSProperties;
}

/** 视图派生：根容器类名 / 样式、图片样式与工具栏图标类名（纯计算） */
function useCropperView(source: CropperViewSource) {
  const getClass = computed(() => [
    source.attrsClass(),
    { ["re-circled"]: source.circled() }
  ]);
  const iconClass = computed(() => [
    "p-1.5",
    "size-7.5",
    "rounded-sm",
    "outline-hidden",
    "cursor-pointer",
    "hover:bg-fill"
  ]);
  const getWrapperStyle = computed((): CSSProperties =>
    buildWrapperStyle(source.height())
  );
  const getImageStyle = computed((): CSSProperties =>
    buildImageStyle(source.height(), source.imageStyle())
  );
  return { getClass, iconClass, getWrapperStyle, getImageStyle };
}

/**
 * 图片裁剪器：cropperjs 实例之上的一层——图片来源（初始 / 兜底 / 上传）、
 * 裁剪产出（cropper / error / readied 事件）与右键菜单工具栏。
 *
 * 引擎、产出、图片来源、菜单的实现见同目录 useXxx 模块，工具栏见
 * ContextMenuToolbar；本文件只做装配与渲染。
 */
export default defineComponent({
  name: "ReCropper",
  props: cropperProps,
  setup(props, { attrs, emit }) {
    // tippy 挂载容器（模板最外层 div），非 img
    const tippyElRef = ref<ElRef<HTMLDivElement>>();
    const imgElRef = ref<ElRef<HTMLImageElement>>();
    /** 当前引擎实例：裁剪产出与命令分发的共同依赖 */
    const cropper = ref<Nullable<Cropper>>();
    const inCircled = ref(props.circled);
    const isInClose = ref(props.isClose);
    const { t } = useI18n();
    const view = useCropperView({
      attrsClass: () => attrs.class,
      circled: () => inCircled.value,
      height: () => props.height,
      imageStyle: () => props.imageStyle
    });

    const output = useCroppedOutput(
      cropper,
      {
        circled: () => inCircled.value,
        canvasOption: () => props.canvasOption,
        quality: () => props.quality,
        type: () => props.type,
        realTimePreview: () => props.realTimePreview
      },
      {
        cropper: result => emit("cropper", result),
        error: () => emit("error")
      }
    );

    const engine = useCropperEngine(cropper, () => props.options, {
      onReady: output.realTimeCroppered,
      onReadied: instance => emit("readied", instance),
      onCropChange: output.realTimeCroppered
    });

    /** 以当前图片元素（重新）建引擎实例 */
    const init = () => engine.mount(unref(imgElRef));

    const source = useImageSource(
      { src: props.src, errSrc: () => props.errSrc },
      {
        onLoadError: () => cropper.value?.destroy(),
        onRebuild: init
      }
    );

    const toolbar = createContextMenuToolbar({
      t,
      iconClass: view.iconClass.value,
      imageBase64: () => output.imgBase64.value,
      toggleCircle: () => {
        inCircled.value = !inCircled.value;
        output.realTimeCroppered();
      },
      command: engine.handCropper,
      beforeUpload: source.beforeUpload
    });
    const menu = useContextMenu({
      anchor: tippyElRef,
      content: toolbar,
      closeOnClick: () => isInClose.value
    });

    onMounted(init);

    onUnmounted(() => {
      engine.teardown();
      menu.destroy();
      output.reset();
    });

    // useResizeObserver 的 ElementRef 声明为非空 value：容器 ref 的可空性在此收窄
    useResizeObserver(tippyElRef as Ref<HTMLDivElement>, () =>
      engine.handCropper("reset")
    );

    return {
      inSrc: source.inSrc,
      props,
      imgElRef,
      tippyElRef,
      getClass: view.getClass,
      getWrapperStyle: view.getWrapperStyle,
      getImageStyle: view.getImageStyle,
      isReady: engine.isReady,
      onImageError: source.onImageError,
      croppered: output.croppered,
      onContextmenu: menu.onContextmenu
    };
  },

  render() {
    const {
      inSrc,
      isReady,
      onImageError,
      getClass,
      getImageStyle,
      onContextmenu,
      getWrapperStyle
    } = this;
    const { alt, crossorigin } = this.props;

    return inSrc ? (
      <div
        ref="tippyElRef"
        class={getClass}
        style={getWrapperStyle}
        onContextmenu={event => onContextmenu(event)}
      >
        <img
          v-show={isReady}
          ref="imgElRef"
          style={getImageStyle}
          src={inSrc}
          alt={alt}
          onError={onImageError}
          crossorigin={crossorigin}
        />
      </div>
    ) : null;
  }
});
