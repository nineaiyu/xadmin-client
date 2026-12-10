<script lang="ts" setup>
import { computed, type PropType, ref, watch } from "vue";
import { useDark, useECharts } from "@pureadmin/utils";
import { epColor } from "@/utils/chartTheme";

const props = defineProps({
  data: {
    type: Array as PropType<Array<number>>,
    default: () => []
  },
  /** 趋势线颜色；留空取主题主色（跟随自定义主题色/暗色模式） */
  color: {
    type: String,
    default: ""
  }
});

const { isDark } = useDark();

const theme = computed(() => (isDark.value ? "dark" : "light"));

const chartRef = ref();
const { setOptions } = useECharts(chartRef, {
  theme,
  renderer: "svg"
});

/** 折线：颜色在调用时解析（主题切换后重设即跟随） */
const applyOptions = () => {
  const color = props.color || epColor("primary");
  // 常量序列（如统计窗口内无变化）会被 ECharts 贴在绘图区底边、视觉上等于“消失”：
  // 给 y 轴显式留出上下浮动区间，让平线居中可见；非常量序列沿用自动刻度
  const first = props.data[0] ?? 0;
  const isFlat =
    props.data.length > 1 && props.data.every(value => value === first);
  const flatPad = Math.max(Math.abs(first) * 0.1, 1);
  setOptions({
    container: ".line-card",
    xAxis: {
      type: "category",
      show: false,
      data: props.data
    },
    grid: {
      top: "15px",
      bottom: 0,
      left: 0,
      right: 0
    },
    yAxis: {
      show: false,
      type: "value",
      ...(isFlat ? { min: first - flatPad, max: first + flatPad } : {})
    },
    series: [
      {
        data: props.data,
        type: "line",
        symbol: "none",
        smooth: true,
        color: color,
        // 平线不挂发光阴影：SVG 渲染器把它实现为 feDropShadow，零高度包围盒会让
        // 滤镜区域坍缩为 0，整条线连同阴影一起被裁掉（常量序列“消失”的直接原因）
        lineStyle: isFlat
          ? {}
          : {
              shadowOffsetY: 3,
              shadowBlur: 7,
              shadowColor: color
            }
      }
    ]
  });
};

applyOptions();
watch(isDark, applyOptions);
</script>

<template>
  <div ref="chartRef" class="w-full h-15" />
</template>
