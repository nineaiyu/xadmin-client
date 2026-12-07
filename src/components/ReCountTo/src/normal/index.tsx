import { defineComponent, onMounted, onUnmounted, watch } from "vue";
import { countToProps } from "./props";
import { formatNumber } from "./format";
import { useCountAnimation } from "./useCountAnimation";

export default defineComponent({
  name: "ReNormalCountTo",
  props: countToProps,
  emits: ["mounted", "callback", "started", "finished"],
  setup(props, { emit, slots }) {
    const { state, start, cancel } = useCountAnimation(
      props,
      value =>
        formatNumber(value, {
          decimals: props.decimals,
          decimal: props.decimal,
          separator: props.separator,
          prefix: props.prefix,
          suffix: props.suffix
        }),
      {
        onStarted: () => emit("started"),
        onFinished: () => {
          emit("callback");
          emit("finished");
        }
      }
    );

    watch([() => props.startVal, () => props.endVal], () => {
      if (props.autoplay) {
        start();
      }
    });

    onMounted(() => {
      if (props.autoplay) {
        start();
      }
      emit("mounted");
    });

    onUnmounted(cancel);

    return () => (
      <span
        style={{
          color: props.color,
          fontSize: props.fontSize,
          fontVariantNumeric: "tabular-nums" // 等宽数字：计数动画位宽不跳动
        }}
      >
        {slots.prefix?.()}
        {state.displayValue}
        {slots.suffix?.()}
      </span>
    );
  }
});
