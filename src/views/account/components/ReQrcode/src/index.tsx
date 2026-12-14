import {
  computed,
  defineComponent,
  nextTick,
  type PropType,
  ref,
  unref,
  watch
} from "vue";
import "./index.scss";
import propTypes from "@/utils/propTypes";
import { createRequestSeqGuard } from "@/utils/requestSeq";
import type { QRCodeRenderersOptions } from "qrcode";
import RefreshRight from "~icons/ep/refresh-right";
import { renderQrcode } from "./qrcodeRenderer";
import type { QrcodeLogo } from "./qrcodeLogo";

const props = {
  // img 或者 canvas,img不支持logo嵌套
  tag: propTypes.string
    .validate((v: string) => ["canvas", "img"].includes(v))
    .def("canvas"),
  // 二维码内容
  text: {
    type: [String, Array] as PropType<string | Recordable[]>,
    default: null
  },
  // qrcode.js配置项
  options: {
    type: Object as PropType<QRCodeRenderersOptions>,
    default: (): QRCodeRenderersOptions => ({})
  },
  // 宽度
  width: propTypes.number.def(200),
  // logo
  logo: {
    type: [String, Object] as PropType<Partial<QrcodeLogo> | string>,
    default: (): QrcodeLogo | string => ""
  },
  // 是否过期
  disabled: propTypes.bool.def(false),
  // 过期提示内容
  disabledText: propTypes.string.def("")
};

export default defineComponent({
  name: "ReQrcode",
  props,
  emits: ["done", "click", "disabled-click"],
  setup(props, { emit }) {
    const loading = ref(true);
    const wrapRef = ref<Nullable<HTMLCanvasElement | HTMLImageElement>>(null);
    /** 未传文本按空串处理：否则 `String(null)` 会画出内容为 "null" 的二维码 */
    const renderText = computed(() => {
      const text = props.text;
      return text === null || text === undefined ? "" : String(text);
    });
    /** 渲染序号：文本快速变化时只采纳最后一次渲染的结果 */
    const renderSeq = createRequestSeqGuard();
    const wrapStyle = computed(() => {
      return {
        width: props.width + "px",
        height: props.width + "px"
      };
    });

    /** 渲染二维码：完成后把图片 data URL 交给调用方，并结束加载态 */
    const initQrcode = async () => {
      const ticket = renderSeq.start();
      await nextTick();
      // 等待 DOM 期间文本又变了：本次渲染已过期，交给更新的那一次
      if (!renderSeq.isLatest(ticket)) return;
      try {
        const url = await renderQrcode(unref(wrapRef), {
          tag: props.tag,
          text: renderText.value,
          width: props.width,
          options: props.options,
          logo: props.logo
        });
        if (!renderSeq.isLatest(ticket)) return;
        emit("done", url);
      } catch {
        // 渲染失败（内容超出二维码容量等）只收加载态：否则遮罩与转圈永久留在二维码上
      } finally {
        // 过期渲染不碰加载态：否则后到的旧渲染会提前掀掉最新一次的遮罩
        if (renderSeq.isLatest(ticket)) loading.value = false;
      }
    };
    watch(
      () => renderText.value,
      val => {
        if (!val) return;
        initQrcode();
      },
      {
        deep: true,
        immediate: true
      }
    );
    const clickCode = () => {
      emit("click");
    };
    const disabledClick = () => {
      emit("disabled-click");
    };
    return () => (
      <>
        <div
          v-loading={unref(loading)}
          class="qrcode relative inline-block"
          style={unref(wrapStyle)}
        >
          {props.tag === "canvas" ? (
            <canvas ref={wrapRef} onClick={clickCode}></canvas>
          ) : (
            <img ref={wrapRef} onClick={clickCode}></img>
          )}
          {props.disabled && (
            <div
              class="qrcode--disabled absolute top-0 left-0 flex-c size-full"
              onClick={disabledClick}
            >
              <div class="absolute top-[50%] left-[50%] font-bold">
                <iconify-icon-offline
                  class="cursor-pointer"
                  icon={RefreshRight}
                  width={30}
                  color={"var(--el-color-primary)"}
                />
                <div>{props.disabledText}</div>
              </div>
            </div>
          )}
        </div>
      </>
    );
  }
});
